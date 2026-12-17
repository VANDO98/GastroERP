import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { Server } from 'socket.io';
import { getDb } from '../db/database.js';
import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  hashPin,
  signToken,
  verifyActiveSessionToken,
  verifyPin,
  type AuthUserPayload,
  type StaffRole
} from '../auth/authService.js';
import { getDataDir } from '../security/vaultService.js';
import { createEncryptedSqliteBackup } from '../security/backupService.js';
import { checkRateLimit, recordRateFailure, resetRateLimit } from '../security/rateLimiter.js';
import { queryAuditLogs, recordAuditEvent } from '../security/auditLogger.js';
import { validateStaffUserInput } from '../security/validators.js';
import {
  DEMO_PINS,
  disconnectRevokedSockets,
  extractRequestToken,
  getClientIp,
  isAuthRequired,
  isSecureRequest,
  requireRoles
} from './httpHelpers.js';

/**
 * Rutas públicas de autenticación (montadas antes de requireSessionMiddleware).
 */
export function createPublicSecurityRouter(io: Server) {
  const router = express.Router();

  router.get('/auth/status', (req, res) => {
    try {
      const db = getDb();
      const requireAuth = isAuthRequired();
      const token = extractRequestToken(req);
      const user = token ? verifyActiveSessionToken(db, token) : null;

      const activeUsers = db
        .prepare(
          `SELECT id, name, role, pin_hash
           FROM staff_users
           WHERE is_active = 1
           ORDER BY CASE role WHEN 'master_tech' THEN 0 WHEN 'admin' THEN 1 WHEN 'caja' THEN 2 WHEN 'barra' THEN 3 ELSE 4 END, name ASC`
        )
        .all() as Array<{ id: string; name: string; role: StaffRole; pin_hash: string }>;

      const hasDefaultDemoPins = activeUsers.some(u => DEMO_PINS.some(dp => verifyPin(dp, u.pin_hash)));
      const loginUsers = activeUsers.map(u => ({ id: u.id, name: u.name, role: u.role }));

      res.json({
        requireAuth,
        authenticated: Boolean(user),
        user: user ? { id: user.id, name: user.name, role: user.role } : null,
        hasDefaultDemoPins,
        loginUsers
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.post('/auth/login', (req, res) => {
    try {
      const db = getDb();
      const ip = getClientIp(req);
      const userId = String(req.body?.userId || '').trim();
      const pin = String(req.body?.pin || '').trim();
      if (!userId || !pin) {
        return res.status(400).json({ error: 'Selecciona tu usuario e ingresa tu PIN de acceso.' });
      }

      const accountRateKey = `login:${ip}:${userId}`;
      const ipRateKey = `login-ip:${ip}`;
      const accountLimitCheck = checkRateLimit(accountRateKey);
      const ipLimitCheck = checkRateLimit(ipRateKey);

      if (!accountLimitCheck.allowed || !ipLimitCheck.allowed) {
        const retryAfterSeconds = Math.max(
          accountLimitCheck.allowed ? 0 : accountLimitCheck.retryAfterSeconds,
          ipLimitCheck.allowed ? 0 : ipLimitCheck.retryAfterSeconds
        );
        recordAuditEvent(db, {
          eventType: 'AUTH_LOCKOUT',
          ip,
          targetId: userId,
          outcome: 'DENIED',
          metadata: { retryAfterSeconds }
        });
        res.setHeader('Retry-After', String(retryAfterSeconds));
        return res.status(429).json({
          error: `Demasiados intentos fallidos. Espera ${retryAfterSeconds}s antes de volver a intentar.`,
          retryAfterSeconds
        });
      }

      const targetUser = db
        .prepare('SELECT id, name, role, pin_hash FROM staff_users WHERE id = ? AND is_active = 1')
        .get(userId) as { id: string; name: string; role: StaffRole; pin_hash: string } | undefined;

      const matched = targetUser && verifyPin(pin, targetUser.pin_hash) ? targetUser : null;
      if (!matched) {
        const accountFail = recordRateFailure(accountRateKey, 5, 10 * 60_000, [60, 300, 900]);
        const ipFail = recordRateFailure(ipRateKey, 15, 10 * 60_000, [60, 300, 900]);
        if (accountFail.locked || ipFail.locked) {
          const retryAfterSeconds = Math.max(
            accountFail.locked ? accountFail.retryAfterSeconds : 0,
            ipFail.locked ? ipFail.retryAfterSeconds : 0
          );
          recordAuditEvent(db, {
            eventType: 'AUTH_LOCKOUT',
            ip,
            targetId: userId,
            outcome: 'DENIED',
            metadata: { retryAfterSeconds }
          });
          res.setHeader('Retry-After', String(retryAfterSeconds));
          return res.status(429).json({
            error: `Demasiados intentos fallidos. Bloqueo temporal de ${retryAfterSeconds}s.`,
            retryAfterSeconds
          });
        }
        recordAuditEvent(db, {
          eventType: 'AUTH_LOGIN_FAILED',
          ip,
          targetId: userId,
          outcome: 'DENIED',
          metadata: { failures: accountFail.failures }
        });
        return res.status(401).json({ error: 'PIN incorrecto o usuario desactivado.' });
      }

      resetRateLimit(accountRateKey);
      resetRateLimit(ipRateKey);
      const ttlSeconds = 12 * 3600;
      const { token, jti, exp } = signToken({ id: matched.id, name: matched.name, role: matched.role }, ttlSeconds);
      const userAgent = String(req.headers['user-agent'] || '').slice(0, 200);

      db.prepare(`
        INSERT INTO auth_sessions (jti, user_id, role, ip, user_agent, expires_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(jti, matched.id, matched.role, ip, userAgent, exp);

      recordAuditEvent(db, {
        eventType: 'AUTH_LOGIN_OK',
        actorId: matched.id,
        actorName: matched.name,
        actorRole: matched.role,
        ip,
        outcome: 'OK'
      });

      res.setHeader('Set-Cookie', buildSessionCookieHeader(token, ttlSeconds, isSecureRequest(req)));
      io.emit('auth:sessions-changed');
      res.json({
        authenticated: true,
        user: { id: matched.id, name: matched.name, role: matched.role },
        isDemoPin: DEMO_PINS.includes(pin)
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.post('/auth/logout', (req, res) => {
    try {
      const db = getDb();
      const token = extractRequestToken(req);
      const user = token ? verifyActiveSessionToken(db, token) : null;
      if (user) {
        db.prepare('UPDATE auth_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE jti = ?').run(user.jti);
        recordAuditEvent(db, {
          eventType: 'AUTH_LOGOUT',
          actorId: user.id,
          actorName: user.name,
          actorRole: user.role,
          ip: getClientIp(req),
          outcome: 'OK'
        });
        io.emit('auth:sessions-changed');
      }
      res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  return router;
}

/**
 * Rutas protegidas de sesiones, personal, configuración de seguridad, auditoría y respaldos.
 */
export function createProtectedSecurityRouter(io: Server) {
  const router = express.Router();

  router.get('/auth/sessions', (req, res) => {
    try {
      const db = getDb();
      const user = (req as any).user as AuthUserPayload | undefined;
      if (isAuthRequired() && !user) {
        return res.status(401).json({ error: 'No autorizado.' });
      }
      const isAdmin = !user || user.role === 'admin';
      const nowSec = Math.floor(Date.now() / 1000);
      const rows = isAdmin
        ? (db
            .prepare(
              `SELECT s.jti, s.user_id, s.role, s.ip, s.user_agent, s.created_at, s.last_seen_at, s.expires_at, u.name
               FROM auth_sessions s
               LEFT JOIN staff_users u ON u.id = s.user_id
               WHERE s.revoked_at IS NULL AND s.expires_at > ?
               ORDER BY s.last_seen_at DESC`
            )
            .all(nowSec) as any[])
        : (db
            .prepare(
              `SELECT s.jti, s.user_id, s.role, s.ip, s.user_agent, s.created_at, s.last_seen_at, s.expires_at, u.name
               FROM auth_sessions s
               LEFT JOIN staff_users u ON u.id = s.user_id
               WHERE s.user_id = ? AND s.revoked_at IS NULL AND s.expires_at > ?
               ORDER BY s.last_seen_at DESC`
            )
            .all(user!.id, nowSec) as any[]);

      res.json(
        rows.map(r => ({
          jti: r.jti,
          userId: r.user_id,
          userName: r.name || r.user_id,
          role: r.role,
          ip: r.ip,
          userAgent: r.user_agent,
          createdAt: r.created_at,
          lastSeenAt: r.last_seen_at,
          isCurrent: user ? r.jti === user.jti : false
        }))
      );
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.post('/auth/sessions/revoke-all', (req, res) => {
    try {
      const db = getDb();
      const user = (req as any).user as AuthUserPayload | undefined;
      if (isAuthRequired() && !user) {
        return res.status(401).json({ error: 'No autorizado.' });
      }
      const isAdmin = !user || user.role === 'admin';
      const keepCurrent = Boolean(req.body?.keepCurrent) && Boolean(user?.jti);

      if (isAdmin) {
        if (keepCurrent && user) {
          db.prepare('UPDATE auth_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE revoked_at IS NULL AND jti != ?').run(
            user.jti
          );
          disconnectRevokedSockets(io, u => u.jti !== user.jti);
        } else {
          db.prepare('UPDATE auth_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE revoked_at IS NULL').run();
          disconnectRevokedSockets(io, () => true);
        }
      } else if (user) {
        db.prepare('UPDATE auth_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL').run(
          user.id
        );
        disconnectRevokedSockets(io, u => u.id === user.id);
      }

      recordAuditEvent(db, {
        eventType: 'AUTH_SESSION_REVOKED',
        actorId: user?.id,
        actorName: user?.name,
        actorRole: user?.role,
        ip: getClientIp(req),
        outcome: 'OK',
        metadata: { keepCurrent }
      });

      io.emit('auth:sessions-changed');

      if (!keepCurrent) {
        res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
      }
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.post('/auth/sessions/:jti/revoke', (req, res) => {
    try {
      const db = getDb();
      const user = (req as any).user as AuthUserPayload | undefined;
      if (isAuthRequired() && !user) {
        return res.status(401).json({ error: 'No autorizado.' });
      }
      const jti = String(req.params.jti || '').trim();
      if (!jti) {
        return res.status(400).json({ error: 'Identificador de sesión inválido.' });
      }
      const row = db
        .prepare('SELECT jti, user_id FROM auth_sessions WHERE jti = ? AND revoked_at IS NULL')
        .get(jti) as { jti: string; user_id: string } | undefined;
      if (!row) {
        return res.status(404).json({ error: 'Sesión no encontrada o ya revocada.' });
      }
      const isAdmin = !user || user.role === 'admin';
      if (!isAdmin && row.user_id !== user?.id) {
        return res.status(403).json({ error: 'No puedes revocar sesiones de otros usuarios.' });
      }

      db.prepare('UPDATE auth_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE jti = ?').run(jti);
      recordAuditEvent(db, {
        eventType: 'AUTH_SESSION_REVOKED',
        actorId: user?.id,
        actorName: user?.name,
        actorRole: user?.role,
        ip: getClientIp(req),
        targetId: jti,
        outcome: 'OK',
        metadata: { single: true }
      });

      disconnectRevokedSockets(io, u => u.jti === jti);
      io.emit('auth:sessions-changed');

      const revokedCurrent = Boolean(user?.jti === jti);
      if (revokedCurrent) {
        res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
      }
      res.json({ success: true, revokedCurrent });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.get('/auth/users', requireRoles(['admin']), (_req, res) => {
    try {
      const db = getDb();
      const rows = db
        .prepare('SELECT id, name, role, is_active, created_at FROM staff_users ORDER BY created_at ASC')
        .all() as any[];
      res.json(
        rows.map(r => ({
          id: r.id,
          name: r.name,
          role: r.role,
          isActive: Boolean(r.is_active),
          createdAt: r.created_at
        }))
      );
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.post('/auth/users', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
      const validated = validateStaffUserInput(req.body);
      if (!validated.ok) {
        return res.status(400).json({ error: validated.error });
      }
      const { id, name, role, pin, isActive } = validated.data;
      const actor = (req as any).user as AuthUserPayload | undefined;

      if (role === 'master_tech' && actor?.role !== 'master_tech') {
        return res.status(403).json({
          error: 'Solo un usuario MASTER_TECH puede asignar o gestionar cuentas técnicas.'
        });
      }

      if (id) {
        const existing = db.prepare('SELECT id, role, pin_hash FROM staff_users WHERE id = ?').get(id) as
          | { id: string; role: StaffRole; pin_hash: string }
          | undefined;
        if (existing) {
          if (existing.role === 'master_tech' && actor?.role !== 'master_tech') {
            return res.status(403).json({
              error: 'Solo un usuario MASTER_TECH puede modificar una cuenta técnica.'
            });
          }
          const nextHash = pin ? hashPin(pin) : existing.pin_hash;
          db.prepare('UPDATE staff_users SET name = ?, role = ?, pin_hash = ?, is_active = ? WHERE id = ?').run(
            name,
            role,
            nextHash,
            isActive ? 1 : 0,
            id
          );
          if (pin || !isActive) {
            db.prepare('UPDATE auth_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL').run(
              id
            );
            disconnectRevokedSockets(io, u => u.id === id);
            io.emit('auth:sessions-changed');
          }
          recordAuditEvent(db, {
            eventType: 'STAFF_PIN_CHANGED',
            actorId: actor?.id,
            actorName: actor?.name,
            actorRole: actor?.role,
            ip: getClientIp(req),
            targetId: String(id || ''),
            outcome: 'OK',
            metadata: { role, pinChanged: Boolean(pin), isActive }
          });
          return res.json({ success: true, id });
        }
      }

      if (!pin || !/^\d{4,8}$/.test(pin)) {
        return res.status(400).json({ error: 'Para crear un usuario, ingresa un PIN de 4 a 8 dígitos.' });
      }

      const newId = id || `usr-${Date.now()}`;
      db.prepare('INSERT INTO staff_users (id, name, role, pin_hash, is_active) VALUES (?, ?, ?, ?, ?)').run(
        newId,
        name,
        role,
        hashPin(pin),
        isActive ? 1 : 0
      );
      recordAuditEvent(db, {
        eventType: 'STAFF_PIN_CHANGED',
        actorId: actor?.id,
        actorName: actor?.name,
        actorRole: actor?.role,
        ip: getClientIp(req),
        targetId: newId,
        outcome: 'OK',
        metadata: { action: 'create', role }
      });
      return res.json({ success: true, id: newId });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.delete('/auth/users/:id', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
      const { id } = req.params;
      const target = db.prepare('SELECT id, role, is_active FROM staff_users WHERE id = ?').get(id) as
        | { id: string; role: string; is_active: number }
        | undefined;
      if (!target) {
        return res.status(404).json({ error: 'Usuario no encontrado.' });
      }
      const actor = (req as any).user as AuthUserPayload | undefined;
      if (target.role === 'master_tech') {
        if (actor?.role !== 'master_tech') {
          return res.status(403).json({ error: 'Solo un usuario MASTER_TECH puede eliminar cuentas técnicas.' });
        }
        const masters = db
          .prepare("SELECT COUNT(*) as count FROM staff_users WHERE role = 'master_tech' AND is_active = 1 AND id != ?")
          .get(id) as { count: number };
        if (!masters || masters.count === 0) {
          return res.status(400).json({ error: 'Debe quedar al menos un usuario MASTER_TECH activo.' });
        }
      }
      if (target.role === 'admin') {
        const admins = db
          .prepare("SELECT COUNT(*) as count FROM staff_users WHERE role = 'admin' AND is_active = 1 AND id != ?")
          .get(id) as { count: number };
        if (!admins || admins.count === 0) {
          return res.status(400).json({ error: 'Debe quedar al menos un Administrador activo.' });
        }
      }
      db.prepare('DELETE FROM staff_users WHERE id = ?').run(id);
      db.prepare('UPDATE auth_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL').run(
        id
      );
      disconnectRevokedSockets(io, u => u.id === id);
      io.emit('auth:sessions-changed');
      recordAuditEvent(db, {
        eventType: 'STAFF_USER_DELETED',
        actorId: actor?.id,
        actorName: actor?.name,
        actorRole: actor?.role,
        ip: getClientIp(req),
        targetId: String(id || ''),
        outcome: 'OK'
      });
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.post('/auth/config', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
      const requireAuth = Boolean(req.body?.requireAuth);
      db.prepare('INSERT OR REPLACE INTO security_config (id, require_auth, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)').run(
        'current',
        requireAuth ? 1 : 0
      );
      const actor = (req as any).user as AuthUserPayload | undefined;
      recordAuditEvent(db, {
        eventType: 'SECURITY_CONFIG_CHANGED',
        actorId: actor?.id,
        actorName: actor?.name,
        actorRole: actor?.role,
        ip: getClientIp(req),
        outcome: 'OK',
        metadata: { requireAuth }
      });
      res.json({ success: true, requireAuth });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.get('/security/audit-logs', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
      const logs = queryAuditLogs(db, {
        limit: Number(req.query.limit) || 50,
        offset: Number(req.query.offset) || 0,
        eventType: typeof req.query.eventType === 'string' ? req.query.eventType : undefined
      });
      res.json(logs);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.post('/backup', requireRoles(['admin']), async (req, res) => {
    try {
      const db = getDb();
      const backup = createEncryptedSqliteBackup(db, { prefix: 'erp_backup' });
      const actor = (req as any).user as AuthUserPayload | undefined;
      recordAuditEvent(db, {
        eventType: 'BACKUP_CREATED',
        actorId: actor?.id,
        actorName: actor?.name,
        actorRole: actor?.role,
        ip: getClientIp(req),
        targetId: backup.fileName,
        outcome: 'OK'
      });

      res.json({
        success: true,
        fileName: backup.fileName,
        sizeBytes: backup.sizeBytes,
        createdAt: backup.createdAt,
        includesVaultKey: backup.includesVaultKey
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.get('/backup/list', requireRoles(['admin']), (_req, res) => {
    try {
      const backupsDir = path.resolve(getDataDir(), 'backups');
      if (!fs.existsSync(backupsDir)) {
        return res.json([]);
      }
      const files = fs
        .readdirSync(backupsDir)
        .filter(f => f.endsWith('.sqlite'))
        .map(fileName => {
          const stat = fs.statSync(path.join(backupsDir, fileName));
          return {
            fileName,
            sizeBytes: stat.size,
            createdAt: stat.mtime.toISOString()
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 20);
      res.json(files);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  return router;
}
