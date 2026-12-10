import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { Server } from 'socket.io';
import { getDb } from '../db/database.js';
import {
  AUTH_COOKIE_NAME,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  hashPin,
  parseCookies,
  signToken,
  verifyActiveSessionToken,
  verifyPin,
  type AuthUserPayload,
  type StaffRole
} from '../auth/authService.js';
import { getDataDir, getVaultKeyPath } from '../security/vaultService.js';
import { checkRateLimit, recordRateFailure, resetRateLimit } from '../security/rateLimiter.js';
import { queryAuditLogs, recordAuditEvent } from '../security/auditLogger.js';
import {
  validateCashShiftPayload,
  validateIngredientsArray,
  validateInvoicePayload,
  validateOrderPayload,
  validateStaffUserInput,
  validateTablePatchPayload,
  validateWastePayload
} from '../security/validators.js';

const DEMO_PINS = ['1234', '2222', '3333', '4444'];

export function isAuthRequired(): boolean {
  const db = getDb();
  const row = db.prepare('SELECT require_auth FROM security_config WHERE id = ?').get('current') as
    | { require_auth: number }
    | undefined;
  return Boolean(row?.require_auth);
}

export function isSecureRequest(req: express.Request): boolean {
  return (
    process.env.HTTPS_ENABLED === 'true' ||
    req.secure === true ||
    String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https'
  );
}

export function extractRequestToken(req: express.Request): string {
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[AUTH_COOKIE_NAME]) {
    return cookies[AUTH_COOKIE_NAME];
  }
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

export function getClientIp(req: express.Request): string {
  return String(req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

export function requireRoles(roles: StaffRole[]): express.RequestHandler {
  return (req, res, next) => {
    if (!isAuthRequired()) return next();
    const user = (req as any).user as AuthUserPayload | undefined;
    if (!user) {
      return res.status(401).json({ error: 'Sesión expirada o PIN requerido.' });
    }
    if (!roles.includes(user.role)) {
      recordAuditEvent(getDb(), {
        eventType: 'ROLE_DENIED',
        actorId: user.id,
        actorName: user.name,
        actorRole: user.role,
        ip: getClientIp(req),
        targetId: req.originalUrl,
        outcome: 'DENIED',
        metadata: { requiredRoles: roles.join(',') }
      });
      return res.status(403).json({ error: 'Tu rol actual no tiene permisos para esta acción administrativa.' });
    }
    return next();
  };
}

function parseNullablePositiveNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function mapIngredientCategoryRow(c: any) {
  return {
    id: c.id,
    name: c.name,
    label: c.label,
    icon: c.icon || '🏷️',
    defaultUnit: c.default_unit || 'und',
    defaultQty: Number(c.default_qty) || 1,
    isSlotCategory: Boolean(c.is_slot_category),
    defaultLeadTimeDays:
      c.default_lead_time_days !== null && c.default_lead_time_days !== undefined
        ? Number(c.default_lead_time_days)
        : null,
    defaultShelfLifeDays:
      c.default_shelf_life_days !== null && c.default_shelf_life_days !== undefined
        ? Number(c.default_shelf_life_days)
        : null
  };
}

function parseIngredientMetadata(raw: unknown): Record<string, any> {
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function serializeIngredientMetadata(ing: any): string {
  const payload: Record<string, any> = {};
  if (ing.internalCode) payload.internalCode = String(ing.internalCode);
  if (ing.maxStock !== undefined && ing.maxStock !== null && ing.maxStock !== '') {
    payload.maxStock = Number(ing.maxStock);
  }
  if (ing.leadTimeDays !== undefined && ing.leadTimeDays !== null && ing.leadTimeDays !== '') {
    payload.leadTimeDays = Number(ing.leadTimeDays);
  }
  if (ing.shelfLifeDays !== undefined && ing.shelfLifeDays !== null && ing.shelfLifeDays !== '') {
    payload.shelfLifeDays = Number(ing.shelfLifeDays);
  }
  if (ing.purchaseWastePercent !== undefined && ing.purchaseWastePercent !== null) {
    payload.purchaseWastePercent = Number(ing.purchaseWastePercent);
  }
  if (ing.defaultSupplierId) payload.defaultSupplierId = String(ing.defaultSupplierId);
  if (ing.abcClass === 'A' || ing.abcClass === 'B' || ing.abcClass === 'C') {
    payload.abcClass = ing.abcClass;
  }
  if (Array.isArray(ing.presentations) && ing.presentations.length > 0) {
    payload.presentations = ing.presentations;
  }
  return JSON.stringify(payload);
}

export function createApiRouter(io: Server) {
  const router = express.Router();

  const disconnectRevokedSockets = (predicate: (user: AuthUserPayload) => boolean) => {
    for (const sock of io.sockets.sockets.values()) {
      const sockUser = (sock.data as any)?.user as AuthUserPayload | undefined;
      if (sockUser && predicate(sockUser)) {
        sock.emit('auth:session-revoked');
        sock.disconnect(true);
      }
    }
  };

  // 0. Rutas públicas de autenticación con PIN (bóveda debe estar desbloqueada)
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
           ORDER BY CASE role WHEN 'admin' THEN 0 WHEN 'caja' THEN 1 WHEN 'barra' THEN 2 ELSE 3 END, name ASC`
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

  // Middleware de protección global sobre /api/* cuando require_auth está activo
  router.use((req, res, next) => {
    const db = getDb();
    const token = extractRequestToken(req);
    const user = token ? verifyActiveSessionToken(db, token) : null;
    if (user) {
      (req as any).user = user;
    }
    if (!isAuthRequired()) {
      return next();
    }
    if (!user) {
      return res.status(401).json({ error: 'No autorizado. Ingresa tu PIN para continuar.' });
    }
    return next();
  });

  // Sesiones activas & revocación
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
          disconnectRevokedSockets(u => u.jti !== user.jti);
        } else {
          db.prepare('UPDATE auth_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE revoked_at IS NULL').run();
          disconnectRevokedSockets(() => true);
        }
      } else if (user) {
        db.prepare('UPDATE auth_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL').run(
          user.id
        );
        disconnectRevokedSockets(u => u.id === user.id);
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

      disconnectRevokedSockets(u => u.jti === jti);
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

  // 1. Obtener estado inicial consolidado para la aplicación
  router.get('/bootstrap', (_req, res) => {
    try {
      const db = getDb();
      const companyConfigRow = db.prepare('SELECT data FROM company_config WHERE id = ?').get('current') as { data: string } | undefined;
      const tablesConfigRow = db.prepare('SELECT data FROM tables_config WHERE id = ?').get('current') as { data: string } | undefined;
      const menuConfigRow = db.prepare('SELECT data FROM menu_config WHERE id = ?').get('current') as { data: string } | undefined;
      const tablesConfig: any[] = tablesConfigRow ? JSON.parse(tablesConfigRow.data) : [];

      const ingredientsRows = db.prepare('SELECT * FROM ingredients').all() as any[];
      const ingredients = ingredientsRows.map(row => {
        const meta = parseIngredientMetadata(row.metadata);
        return {
          id: row.id,
          code: row.code,
          internalCode: meta.internalCode || undefined,
          name: row.name,
          itemType: row.item_type,
          category: row.category,
          icon: row.icon || undefined,
          unit: row.unit,
          stock: row.stock,
          minStock: row.min_stock,
          maxStock: meta.maxStock ?? null,
          leadTimeDays: meta.leadTimeDays ?? null,
          shelfLifeDays: meta.shelfLifeDays ?? null,
          purchaseWastePercent: meta.purchaseWastePercent ?? undefined,
          defaultSupplierId: meta.defaultSupplierId || undefined,
          abcClass: meta.abcClass || undefined,
          presentations: Array.isArray(meta.presentations) ? meta.presentations : undefined,
          costPerUnit: row.cost_per_unit,
          isTaxAffected: Boolean(row.is_tax_affected),
          batches: JSON.parse(row.batches || '[]'),
          isIntermediateRecipe: Boolean(row.is_intermediate_recipe),
          recipeId: row.recipe_id
        };
      });

      const activeTablesRows = db.prepare('SELECT * FROM active_tables').all() as any[];
      const configuredIds = new Set<string>(tablesConfig.map(t => t.id));
      const delOrphanStmt = db.prepare('DELETE FROM active_tables WHERE table_id = ?');
      const insertMissingStmt = db.prepare(`
        INSERT OR IGNORE INTO active_tables
        (table_id, table_name, status, order_id, total, customer_name, enable_disposables, manual_disposables, items, sent_to_kitchen_at, merged_parent_id, merged_children, updated_at)
        VALUES (?, ?, 'libre', NULL, 0, '', ?, '[]', '[]', NULL, NULL, '[]', CURRENT_TIMESTAMP)
      `);

      const configNameById = new Map<string, string>(tablesConfig.map(t => [t.id, t.numberName]));
      const activeById = new Map<string, any>();
      activeTablesRows.forEach(row => {
        const parsedItems = JSON.parse(row.items || '[]');
        const isConfigured = configuredIds.has(row.table_id);
        const isDynamicTakeout = String(row.table_id).startsWith('llevar-');
        if (!isConfigured && !isDynamicTakeout && row.status === 'libre' && parsedItems.length === 0) {
          delOrphanStmt.run(row.table_id);
          return;
        }
        const parsedChildren: string[] = JSON.parse(row.merged_children || '[]').filter((cid: string) =>
          configuredIds.has(cid)
        );
        activeById.set(row.table_id, {
          tableId: row.table_id,
          tableName: row.table_name,
          status: row.status,
          orderId: row.order_id,
          total: row.total,
          customerName: row.customer_name,
          enableDisposables: Boolean(row.enable_disposables),
          manualDisposables: JSON.parse(row.manual_disposables || '[]'),
          items: parsedItems,
          sentToKitchenAt: row.sent_to_kitchen_at,
          mergedParentId: row.merged_parent_id && configuredIds.has(row.merged_parent_id) ? row.merged_parent_id : undefined,
          mergedChildren: parsedChildren
        });
      });

      const activeTables: any[] = [];
      tablesConfig.forEach(tc => {
        const existing = activeById.get(tc.id);
        if (existing) {
          const validChildren: string[] = Array.isArray(existing.mergedChildren) ? existing.mergedChildren : [];
          const resolvedName =
            validChildren.length > 0
              ? [tc.numberName, ...validChildren.map(cid => configNameById.get(cid) || cid)].join(' + ')
              : tc.numberName;
          activeTables.push({ ...existing, tableName: resolvedName });
          activeById.delete(tc.id);
        } else {
          const isTakeoutZone = tc.zone === 'llevar';
          insertMissingStmt.run(tc.id, tc.numberName, isTakeoutZone ? 1 : 0);
          activeTables.push({
            tableId: tc.id,
            tableName: tc.numberName,
            status: 'libre',
            orderId: null,
            total: 0,
            customerName: '',
            enableDisposables: isTakeoutZone,
            manualDisposables: [],
            items: [],
            sentToKitchenAt: null,
            mergedParentId: undefined,
            mergedChildren: []
          });
        }
      });

      activeById.forEach(rem => {
        if (String(rem.tableId).startsWith('llevar-') || rem.status !== 'libre' || rem.items.length > 0) {
          activeTables.push(rem);
        }
      });

      const ordersRows = db.prepare('SELECT data FROM sales_orders ORDER BY created_at DESC LIMIT 500').all() as { data: string }[];
      const orders = ordersRows.map(r => JSON.parse(r.data));

      const invoicesRows = db.prepare('SELECT data FROM purchase_invoices ORDER BY register_date DESC').all() as { data: string }[];
      const detailedInvoices = invoicesRows.map(r => JSON.parse(r.data));

      const poRows = db.prepare('SELECT data FROM purchase_orders ORDER BY created_at DESC').all() as { data: string }[];
      const purchaseOrders = poRows.map(r => JSON.parse(r.data));

      const toppingsRows = db.prepare('SELECT data FROM toppings_master').all() as { data: string }[];
      const toppingsMaster = toppingsRows.map(r => JSON.parse(r.data));

      const combosRows = db.prepare('SELECT data FROM combos WHERE is_active = 1').all() as { data: string }[];
      const combos = combosRows.map(r => JSON.parse(r.data));

      const suppliersRows = db.prepare('SELECT * FROM suppliers').all() as any[];
      const suppliers = suppliersRows.map(r => ({
        id: r.id,
        ruc: r.ruc,
        name: r.name,
        category: r.category,
        contact: r.contact,
        phone: r.phone,
        email: r.email,
        address: r.address,
        paymentCondition: r.payment_condition,
        isActive: Boolean(r.is_active)
      }));

      const wastesRows = db.prepare('SELECT * FROM wastes ORDER BY date DESC').all() as any[];
      const wastes = wastesRows.map(r => ({
        id: r.id,
        date: r.date,
        ingredientId: r.ingredient_id,
        ingredientName: r.ingredient_name,
        quantity: r.quantity,
        unit: r.unit,
        cost: r.cost,
        reason: r.reason,
        responsible: r.responsible,
        notes: r.notes
      }));

      const prodRows = db.prepare('SELECT data FROM production_orders ORDER BY created_at DESC').all() as { data: string }[];
      const productionOrders = prodRows.map(r => JSON.parse(r.data));

      const categoriesRows = db.prepare('SELECT name FROM custom_categories').all() as { name: string }[];
      const customCategories = categoriesRows.map(c => c.name);

      const ingCatRows = db.prepare('SELECT * FROM ingredient_categories ORDER BY label ASC').all() as any[];
      const ingredientCategories = ingCatRows.map(mapIngredientCategoryRow);

      const cashShiftsRows = db.prepare('SELECT data FROM cash_shifts ORDER BY opened_at DESC').all() as { data: string }[];
      const cashShifts = cashShiftsRows.map(r => JSON.parse(r.data));

      res.json({
        companyConfig: companyConfigRow ? JSON.parse(companyConfigRow.data) : null,
        tablesConfig,
        menuConfig: menuConfigRow ? JSON.parse(menuConfigRow.data) : null,
        ingredients,
        activeTables,
        orders,
        detailedInvoices,
        purchaseOrders,
        toppingsMaster,
        combos,
        suppliers,
        wastes,
        productionOrders,
        customCategories,
        ingredientCategories,
        cashShifts
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 2. Actualizar configuración de la empresa
  router.post('/company-config', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
      const config = req.body;
      if (!config || typeof config !== 'object' || Array.isArray(config)) {
        return res.status(400).json({ error: 'Configuración de empresa inválida.' });
      }
      db.prepare('INSERT OR REPLACE INTO company_config (id, data, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)').run(
        'current',
        JSON.stringify(config)
      );
      io.emit('company_config:updated', config);
      res.json({ success: true, config });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 3. Guardar menú / recetas
  router.post('/menu-config', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
      const menu = req.body;
      if (!menu || typeof menu !== 'object' || !Array.isArray(menu.lines)) {
        return res.status(400).json({ error: 'Estructura de menú inválida.' });
      }
      db.prepare('INSERT OR REPLACE INTO menu_config (id, data, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)').run(
        'current',
        JSON.stringify(menu)
      );
      io.emit('menu:updated', menu);
      res.json({ success: true, menu });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 3b. Modo 86 dedicado: pausar o reactivar un producto específico sin sobrescribir toda la carta
  router.patch('/menu-config/products/:productId/active', requireRoles(['admin', 'caja', 'barra']), (req, res) => {
    try {
      const db = getDb();
      const productId = String(req.params.productId || '').trim();
      if (!productId || typeof req.body?.isActive !== 'boolean') {
        return res.status(400).json({ error: 'Se requiere productId válido y estado booleano isActive.' });
      }
      const isActive = req.body.isActive;
      const row = db.prepare('SELECT data FROM menu_config WHERE id = ?').get('current') as { data: string } | undefined;
      if (!row) {
        return res.status(404).json({ error: 'No se encontró configuración de menú.' });
      }
      const menu = JSON.parse(row.data);
      let found = false;
      const nextMenu = {
        ...menu,
        lines: Array.isArray(menu.lines)
          ? menu.lines.map((line: any) => ({
              ...line,
              categories: Array.isArray(line.categories)
                ? line.categories.map((cat: any) => ({
                    ...cat,
                    products: Array.isArray(cat.products)
                      ? cat.products.map((p: any) => {
                          if (p.id === productId) {
                            found = true;
                            return { ...p, isActive };
                          }
                          return p;
                        })
                      : []
                  }))
                : []
            }))
          : []
      };
      if (!found) {
        return res.status(404).json({ error: 'Producto no encontrado en el menú.' });
      }

      db.prepare('INSERT OR REPLACE INTO menu_config (id, data, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)').run(
        'current',
        JSON.stringify(nextMenu)
      );
      io.emit('menu:updated', nextMenu);
      res.json({ success: true, productId, isActive });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 4. Actualizar insumos completos o lote (persistencia estricta en SQLite)
  router.post('/ingredients', requireRoles(['admin', 'caja', 'barra']), (req, res) => {
    try {
      const db = getDb();
      const validated = validateIngredientsArray(req.body);
      if (!validated.ok) {
        return res.status(400).json({ error: validated.error });
      }
      const ingredients = validated.data;
      const stmt = db.prepare(`
        INSERT OR REPLACE INTO ingredients 
        (id, code, name, item_type, category, icon, unit, stock, min_stock, cost_per_unit, is_tax_affected, batches, is_intermediate_recipe, recipe_id, metadata, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      `);

      const tx = db.transaction(() => {
        const currentIds = ingredients.map(i => i.id);
        if (currentIds.length > 0) {
          const placeholders = currentIds.map(() => '?').join(',');
          db.prepare(`DELETE FROM ingredients WHERE id NOT IN (${placeholders})`).run(...currentIds);
        } else {
          db.prepare('DELETE FROM ingredients').run();
        }
        ingredients.forEach(ing => {
          stmt.run(
            ing.id,
            ing.code || '',
            ing.name,
            ing.itemType,
            ing.category || '',
            ing.icon || null,
            ing.unit,
            ing.stock,
            ing.minStock,
            ing.costPerUnit,
            ing.isTaxAffected ? 1 : 0,
            JSON.stringify(ing.batches || []),
            ing.isIntermediateRecipe ? 1 : 0,
            ing.recipeId || null,
            serializeIngredientMetadata(ing)
          );
        });
      });

      tx();
      io.emit('ingredients:updated', ingredients);
      res.json({ success: true, count: ingredients.length });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 5. Mesas y pedidos en vivo (Sincronización KDS y Salón)
  router.post('/tables', requireRoles(['admin', 'caja', 'mozo', 'barra']), (req, res) => {
    try {
      const db = getDb();
      if (!Array.isArray(req.body)) {
        return res.status(400).json({ error: 'Se esperaba un arreglo válido de mesas.' });
      }
      const tables = req.body as any[];
      const senderSocketId = req.headers['x-socket-id'] as string | undefined;

      const stmt = db.prepare(`
        INSERT OR REPLACE INTO active_tables 
        (table_id, table_name, status, order_id, total, customer_name, enable_disposables, manual_disposables, items, sent_to_kitchen_at, merged_parent_id, merged_children, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      `);

      const tx = db.transaction(() => {
        const currentIds = tables.map(t => t.tableId);
        if (currentIds.length > 0) {
          const placeholders = currentIds.map(() => '?').join(',');
          db.prepare(`DELETE FROM active_tables WHERE table_id NOT IN (${placeholders})`).run(...currentIds);
        } else {
          db.prepare('DELETE FROM active_tables').run();
        }
        tables.forEach(t => {
          stmt.run(
            t.tableId,
            t.tableName,
            t.status,
            t.orderId || null,
            Number(t.total) || 0,
            t.customerName || '',
            t.enableDisposables ? 1 : 0,
            JSON.stringify(t.manualDisposables || []),
            JSON.stringify(t.items || []),
            t.sentToKitchenAt || null,
            t.mergedParentId || null,
            JSON.stringify(t.mergedChildren || [])
          );
        });
      });

      tx();

      if (senderSocketId && io.sockets.sockets.has(senderSocketId)) {
        io.sockets.sockets.get(senderSocketId)?.broadcast.emit('tables:updated', tables);
      } else {
        io.emit('tables:updated', tables);
      }

      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 5b. Actualización atómica de una sola mesa (evita colisiones entre tablets concurrentes)
  router.patch('/tables/:tableId', requireRoles(['admin', 'caja', 'mozo', 'barra']), (req, res) => {
    try {
      const db = getDb();
      const { tableId } = req.params;
      const validated = validateTablePatchPayload(req.body);
      if (!validated.ok) {
        return res.status(400).json({ error: validated.error });
      }
      const t = validated.data;
      const senderSocketId = req.headers['x-socket-id'] as string | undefined;

      const prevRow = db.prepare('SELECT status, items FROM active_tables WHERE table_id = ?').get(tableId) as
        | { status: string; items: string }
        | undefined;
      const prevItems = prevRow ? JSON.parse(prevRow.items || '[]') : [];

      let orderedTables: any[] = [];
      const tx = db.transaction(() => {
        db.prepare(`
          INSERT OR REPLACE INTO active_tables
          (table_id, table_name, status, order_id, total, customer_name, enable_disposables, manual_disposables, items, sent_to_kitchen_at, merged_parent_id, merged_children, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        `).run(
          tableId,
          t.tableName || tableId,
          t.status || 'libre',
          t.orderId || null,
          t.total,
          t.customerName || '',
          t.enableDisposables ? 1 : 0,
          JSON.stringify(t.manualDisposables || []),
          JSON.stringify(t.items || []),
          t.sentToKitchenAt || null,
          t.mergedParentId || null,
          JSON.stringify(t.mergedChildren || [])
        );

        const tablesConfigRow = db.prepare('SELECT data FROM tables_config WHERE id = ?').get('current') as
          | { data: string }
          | undefined;
        const tablesConfig: any[] = tablesConfigRow ? JSON.parse(tablesConfigRow.data) : [];
        const configuredIds = new Set<string>(tablesConfig.map(tc => tc.id));
        const configNameById = new Map<string, string>(tablesConfig.map(tc => [tc.id, tc.numberName]));

        const rows = db.prepare('SELECT * FROM active_tables').all() as any[];
        const rowMap = new Map<string, any>();
        rows.forEach(row => {
          const validChildren: string[] = JSON.parse(row.merged_children || '[]').filter((cid: string) =>
            configuredIds.has(cid)
          );
          rowMap.set(row.table_id, {
            tableId: row.table_id,
            tableName: row.table_name,
            status: row.status,
            orderId: row.order_id,
            total: row.total,
            customerName: row.customer_name,
            enableDisposables: Boolean(row.enable_disposables),
            manualDisposables: JSON.parse(row.manual_disposables || '[]'),
            items: JSON.parse(row.items || '[]'),
            sentToKitchenAt: row.sent_to_kitchen_at,
            mergedParentId: row.merged_parent_id && configuredIds.has(row.merged_parent_id) ? row.merged_parent_id : undefined,
            mergedChildren: validChildren
          });
        });

        tablesConfig.forEach(tc => {
          const existing = rowMap.get(tc.id);
          if (existing) {
            const validChildren: string[] = existing.mergedChildren || [];
            const resolvedName =
              validChildren.length > 0
                ? [tc.numberName, ...validChildren.map(cid => configNameById.get(cid) || cid)].join(' + ')
                : tc.numberName;
            orderedTables.push({ ...existing, tableName: resolvedName });
            rowMap.delete(tc.id);
          }
        });

        rowMap.forEach(rem => {
          if (String(rem.tableId).startsWith('llevar-') || rem.status !== 'libre' || rem.items.length > 0) {
            orderedTables.push(rem);
          }
        });
      });

      tx();

      // Registrar auditoría si una mesa ocupada pasó a libre sin ítems
      if (prevItems.length > 0 && t.status === 'libre' && (!t.items || t.items.length === 0)) {
        const actor = (req as any).user as AuthUserPayload | undefined;
        recordAuditEvent(db, {
          eventType: 'TABLE_CANCELLED',
          actorId: actor?.id,
          actorName: actor?.name,
          actorRole: actor?.role,
          ip: getClientIp(req),
          targetId: tableId,
          outcome: 'OK',
          metadata: { previousItemsCount: prevItems.length }
        });
      }

      if (senderSocketId && io.sockets.sockets.has(senderSocketId)) {
        io.sockets.sockets.get(senderSocketId)?.broadcast.emit('tables:updated', orderedTables);
      } else {
        io.emit('tables:updated', orderedTables);
      }

      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 6. Registro de ventas / cobro de comanda
  router.post('/orders', requireRoles(['admin', 'caja']), (req, res) => {
    try {
      const db = getDb();
      const validated = validateOrderPayload(req.body);
      if (!validated.ok) {
        return res.status(400).json({ error: validated.error });
      }
      const openShift = db
        .prepare("SELECT id FROM cash_shifts WHERE status = 'abierto' LIMIT 1")
        .get() as { id: string } | undefined;
      if (!openShift) {
        return res.status(400).json({
          error: 'Caja cerrada: abre un turno de caja antes de emitir órdenes o cobrar.',
          code: 'CASH_SHIFT_CLOSED'
        });
      }
      const order = validated.data;
      db.prepare(`
        INSERT OR REPLACE INTO sales_orders 
        (id, ticket_number, table_id, table_name, created_at, total, subtotal, tax, total_food_cost, payment_method, customer_name, order_type, status, data)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        order.id,
        order.ticketNumber,
        order.tableId || null,
        order.tableName || null,
        order.createdAt,
        order.total,
        order.subtotal,
        order.tax,
        order.totalFoodCost,
        order.paymentMethod,
        order.customerName || '',
        order.orderType,
        order.status || 'completado',
        JSON.stringify(order)
      );

      io.emit('order:created', order);
      res.json({ success: true, order });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 7. Registro de compras / facturas de proveedores
  router.post('/invoices', requireRoles(['admin', 'caja']), (req, res) => {
    try {
      const db = getDb();
      const validated = validateInvoicePayload(req.body);
      if (!validated.ok) {
        return res.status(400).json({ error: validated.error });
      }
      const inv = validated.data;
      db.prepare(`
        INSERT OR REPLACE INTO purchase_invoices 
        (id, code_number, register_date, purchase_date, document_type, series, number, supplier, subtotal, taxable_operation, unaffected_operation, taxes, total, status, data)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        inv.id,
        inv.codeNumber,
        inv.registerDate,
        inv.purchaseDate,
        inv.documentType,
        inv.series,
        inv.number,
        inv.supplier,
        inv.subtotal,
        inv.taxableOperation,
        inv.unaffectedOperation,
        inv.taxes,
        inv.total,
        inv.status,
        JSON.stringify(inv)
      );

      io.emit('invoice:created', inv);
      res.json({ success: true, invoice: inv });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 8. Proveedores
  router.post('/suppliers', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
      if (!Array.isArray(req.body)) {
        return res.status(400).json({ error: 'Se esperaba un arreglo válido de proveedores.' });
      }
      const suppliers = req.body as any[];
      const stmt = db.prepare(`
        INSERT OR REPLACE INTO suppliers 
        (id, ruc, name, category, contact, phone, email, address, payment_condition, is_active)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const tx = db.transaction(() => {
        suppliers.forEach(s => {
          stmt.run(
            s.id,
            s.ruc || '',
            s.name,
            s.category || '',
            s.contact || '',
            s.phone || '',
            s.email || '',
            s.address || '',
            s.paymentCondition || '',
            s.isActive ? 1 : 0
          );
        });
      });

      tx();
      io.emit('suppliers:updated', suppliers);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 9. Mermas
  router.post('/wastes', requireRoles(['admin', 'caja', 'barra']), (req, res) => {
    try {
      const db = getDb();
      const validated = validateWastePayload(req.body);
      if (!validated.ok) {
        return res.status(400).json({ error: validated.error });
      }
      const w = validated.data;
      db.prepare(`
        INSERT OR REPLACE INTO wastes 
        (id, date, ingredient_id, ingredient_name, quantity, unit, cost, reason, responsible, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        w.id,
        w.date,
        w.ingredientId,
        w.ingredientName,
        w.quantity,
        w.unit,
        w.costLost,
        w.reason,
        w.responsible,
        w.notes || ''
      );

      io.emit('waste:created', w);
      res.json({ success: true, waste: w });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 10. Órdenes de Producción (Mise en Place / Subrecetas)
  router.post('/production-orders', requireRoles(['admin', 'caja', 'barra']), (req, res) => {
    try {
      const db = getDb();
      const op = req.body;
      if (!op || typeof op !== 'object' || !op.id) {
        return res.status(400).json({ error: 'Orden de producción inválida.' });
      }
      db.prepare(`
        INSERT OR REPLACE INTO production_orders 
        (id, data, created_at)
        VALUES (?, ?, CURRENT_TIMESTAMP)
      `).run(op.id, JSON.stringify(op));

      io.emit('production_order:created', op);
      res.json({ success: true, order: op });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.delete('/production-orders/:id', requireRoles(['admin', 'caja', 'barra']), (req, res) => {
    try {
      const db = getDb();
      const { id } = req.params;
      db.prepare('DELETE FROM production_orders WHERE id = ?').run(id);
      io.emit('production_order:deleted', id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 11. Configuración de Mesas del Local
  router.post('/tables-config', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
      if (!Array.isArray(req.body)) {
        return res.status(400).json({ error: 'Se esperaba un arreglo válido de configuración de mesas.' });
      }
      const tablesConfig = req.body as any[];
      const configuredIds = new Set<string>(tablesConfig.map(t => t.id));
      let syncedActiveTables: any[] = [];

      const tx = db.transaction(() => {
        db.prepare('INSERT OR REPLACE INTO tables_config (id, data, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)').run(
          'current',
          JSON.stringify(tablesConfig)
        );

        const existingRows = db.prepare('SELECT * FROM active_tables').all() as any[];
        const configNameById = new Map<string, string>(tablesConfig.map(t => [t.id, t.numberName]));
        const existingMap = new Map<string, any>();
        const delStmt = db.prepare('DELETE FROM active_tables WHERE table_id = ?');

        existingRows.forEach(row => {
          const parsedItems = JSON.parse(row.items || '[]');
          const isConfigured = configuredIds.has(row.table_id);
          const isDynamic = String(row.table_id).startsWith('llevar-');
          if (!isConfigured && !isDynamic && row.status === 'libre' && parsedItems.length === 0) {
            delStmt.run(row.table_id);
            return;
          }
          const validChildren: string[] = JSON.parse(row.merged_children || '[]').filter((cid: string) =>
            configuredIds.has(cid)
          );
          const validParent = row.merged_parent_id && configuredIds.has(row.merged_parent_id) ? row.merged_parent_id : undefined;
          existingMap.set(row.table_id, {
            tableId: row.table_id,
            tableName: row.table_name,
            status: row.status,
            orderId: row.order_id,
            total: row.total,
            customerName: row.customer_name,
            enableDisposables: Boolean(row.enable_disposables),
            manualDisposables: JSON.parse(row.manual_disposables || '[]'),
            items: parsedItems,
            sentToKitchenAt: row.sent_to_kitchen_at,
            mergedParentId: validParent,
            mergedChildren: validChildren
          });
        });

        const updMergeStmt = db.prepare(
          'UPDATE active_tables SET table_name = ?, merged_parent_id = ?, merged_children = ?, updated_at = CURRENT_TIMESTAMP WHERE table_id = ?'
        );
        const insStmt = db.prepare(`
          INSERT OR REPLACE INTO active_tables
          (table_id, table_name, status, order_id, total, customer_name, enable_disposables, manual_disposables, items, sent_to_kitchen_at, merged_parent_id, merged_children, updated_at)
          VALUES (?, ?, 'libre', NULL, 0, '', ?, '[]', '[]', NULL, NULL, '[]', CURRENT_TIMESTAMP)
        `);

        const ordered: any[] = [];
        tablesConfig.forEach(tc => {
          const ex = existingMap.get(tc.id);
          if (ex) {
            const validChildren: string[] = Array.isArray(ex.mergedChildren) ? ex.mergedChildren : [];
            const resolvedName =
              validChildren.length > 0
                ? [tc.numberName, ...validChildren.map(cid => configNameById.get(cid) || cid)].join(' + ')
                : tc.numberName;
            updMergeStmt.run(resolvedName, ex.mergedParentId || null, JSON.stringify(validChildren), tc.id);
            ex.tableName = resolvedName;
            ordered.push(ex);
            existingMap.delete(tc.id);
          } else {
            const isTakeoutZone = tc.zone === 'llevar';
            insStmt.run(tc.id, tc.numberName, isTakeoutZone ? 1 : 0);
            ordered.push({
              tableId: tc.id,
              tableName: tc.numberName,
              status: 'libre',
              orderId: null,
              total: 0,
              customerName: '',
              enableDisposables: isTakeoutZone,
              manualDisposables: [],
              items: [],
              sentToKitchenAt: null,
              mergedParentId: undefined,
              mergedChildren: []
            });
          }
        });

        existingMap.forEach(rem => ordered.push(rem));
        syncedActiveTables = ordered;
      });

      tx();
      io.emit('tables_config:updated', tablesConfig);
      io.emit('tables:updated', syncedActiveTables);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 12. Maestro de Toppings y Adicionales
  router.post('/toppings-master', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
      if (!Array.isArray(req.body)) {
        return res.status(400).json({ error: 'Se esperaba un arreglo válido de toppings.' });
      }
      const toppings = req.body as any[];
      const stmt = db.prepare(`
        INSERT OR REPLACE INTO toppings_master 
        (id, name, category, price, cost, data, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      `);
      const tx = db.transaction(() => {
        const ids = toppings.map(t => t.id);
        if (ids.length > 0) {
          const ph = ids.map(() => '?').join(',');
          db.prepare(`DELETE FROM toppings_master WHERE id NOT IN (${ph})`).run(...ids);
        } else {
          db.prepare('DELETE FROM toppings_master').run();
        }
        toppings.forEach(t => {
          stmt.run(t.id, t.name, t.category || '', t.price || 0, t.cost || 0, JSON.stringify(t));
        });
      });
      tx();
      io.emit('toppings:updated', toppings);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 13. Órdenes de Compra (OC)
  router.post('/purchase-orders', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
      if (!Array.isArray(req.body)) {
        return res.status(400).json({ error: 'Se esperaba un arreglo válido de órdenes de compra.' });
      }
      const orders = req.body as any[];
      const stmt = db.prepare(`
        INSERT OR REPLACE INTO purchase_orders 
        (id, order_number, supplier_id, supplier_name, status, total, data, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const tx = db.transaction(() => {
        orders.forEach(po => {
          stmt.run(
            po.id,
            po.poNumber || po.orderNumber || '',
            po.supplierId || '',
            po.supplierName || '',
            po.status || 'borrador',
            po.total || 0,
            JSON.stringify(po),
            po.createdAt || new Date().toISOString()
          );
        });
      });
      tx();
      io.emit('purchase_orders:updated', orders);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 14. Combos y Promociones
  router.post('/combos', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
      if (!Array.isArray(req.body)) {
        return res.status(400).json({ error: 'Se esperaba un arreglo válido de combos.' });
      }
      const combos = req.body as any[];
      const stmt = db.prepare(`
        INSERT OR REPLACE INTO combos 
        (id, sku, name, short_name, price, data, is_active, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const tx = db.transaction(() => {
        combos.forEach(c => {
          stmt.run(
            c.id,
            c.sku || '',
            c.name,
            c.shortName || '',
            c.price,
            JSON.stringify(c),
            c.isActive ? 1 : 0,
            c.createdAt || new Date().toISOString()
          );
        });
      });
      tx();
      io.emit('combos:updated', combos);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 15. Categorías personalizadas
  router.post('/custom-categories', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
      if (!Array.isArray(req.body)) {
        return res.status(400).json({ error: 'Se esperaba un arreglo válido de categorías.' });
      }
      const categories = req.body as string[];
      const stmt = db.prepare('INSERT OR REPLACE INTO custom_categories (id, name) VALUES (?, ?)');
      const tx = db.transaction(() => {
        db.prepare('DELETE FROM custom_categories').run();
        categories.forEach(name => {
          const cleanName = String(name).trim();
          if (!cleanName) return;
          const catId = cleanName.toLowerCase().replace(/[^a-z0-9_-]/g, '_');
          stmt.run(catId, cleanName);
        });
      });
      tx();
      io.emit('custom_categories:updated', categories);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 16. Maestro Central de Categorías de Insumos
  router.get('/ingredient-categories', (_req, res) => {
    try {
      const db = getDb();
      const rows = db.prepare('SELECT * FROM ingredient_categories ORDER BY label ASC').all() as any[];
      res.json(rows.map(mapIngredientCategoryRow));
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.post('/ingredient-categories', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
      const { id, name, label, icon, defaultUnit, defaultQty, isSlotCategory, defaultLeadTimeDays, defaultShelfLifeDays } = req.body;
      const cleanName = (name || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
      const catId = id || cleanName || `cat_${Date.now()}`;
      const catLabel = label || name || 'Nueva Categoría';
      const parsedLead = parseNullablePositiveNumber(defaultLeadTimeDays);
      const parsedShelf = parseNullablePositiveNumber(defaultShelfLifeDays);

      db.prepare(`
        INSERT INTO ingredient_categories (id, name, label, icon, default_unit, default_qty, is_slot_category, default_lead_time_days, default_shelf_life_days, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          label = excluded.label,
          icon = excluded.icon,
          default_unit = excluded.default_unit,
          default_qty = excluded.default_qty,
          is_slot_category = excluded.is_slot_category,
          default_lead_time_days = excluded.default_lead_time_days,
          default_shelf_life_days = excluded.default_shelf_life_days,
          updated_at = CURRENT_TIMESTAMP
      `).run(
        catId,
        cleanName || catId,
        catLabel,
        icon || '🏷️',
        defaultUnit || 'und',
        Number(defaultQty) || 1,
        isSlotCategory ? 1 : 0,
        parsedLead,
        parsedShelf
      );

      const allRows = db.prepare('SELECT * FROM ingredient_categories ORDER BY label ASC').all() as any[];
      const categories = allRows.map(mapIngredientCategoryRow);

      io.emit('ingredient_categories:updated', categories);
      res.json({
        success: true,
        category: {
          id: catId,
          name: cleanName,
          label: catLabel,
          icon,
          defaultUnit,
          defaultQty,
          isSlotCategory: Boolean(isSlotCategory),
          defaultLeadTimeDays: parsedLead,
          defaultShelfLifeDays: parsedShelf
        }
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.put('/ingredient-categories/:id', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
      const { id } = req.params;
      const { name, label, icon, defaultUnit, defaultQty, isSlotCategory, defaultLeadTimeDays, defaultShelfLifeDays } = req.body;

      db.prepare(`
        UPDATE ingredient_categories
        SET name = COALESCE(?, name),
            label = COALESCE(?, label),
            icon = COALESCE(?, icon),
            default_unit = COALESCE(?, default_unit),
            default_qty = COALESCE(?, default_qty),
            is_slot_category = COALESCE(?, is_slot_category),
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(
        name ? name.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_') : null,
        label ? label.trim() : null,
        icon ?? null,
        defaultUnit ?? null,
        defaultQty !== undefined ? Number(defaultQty) : null,
        isSlotCategory !== undefined ? (isSlotCategory ? 1 : 0) : null,
        id
      );

      if ('defaultLeadTimeDays' in req.body) {
        db.prepare('UPDATE ingredient_categories SET default_lead_time_days = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
          parseNullablePositiveNumber(defaultLeadTimeDays),
          id
        );
      }
      if ('defaultShelfLifeDays' in req.body) {
        db.prepare('UPDATE ingredient_categories SET default_shelf_life_days = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
          parseNullablePositiveNumber(defaultShelfLifeDays),
          id
        );
      }

      const allRows = db.prepare('SELECT * FROM ingredient_categories ORDER BY label ASC').all() as any[];
      const categories = allRows.map(mapIngredientCategoryRow);

      io.emit('ingredient_categories:updated', categories);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.delete('/ingredient-categories/:id', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
      const { id } = req.params;
      const inUse = db.prepare('SELECT count(*) as count FROM ingredients WHERE category = ?').get(id) as { count: number };
      if (inUse && inUse.count > 0) {
        return res.status(400).json({ error: `No se puede eliminar la categoría porque tiene ${inUse.count} insumo(s) asignado(s).` });
      }

      db.prepare('DELETE FROM ingredient_categories WHERE id = ?').run(id);
      const allRows = db.prepare('SELECT * FROM ingredient_categories ORDER BY label ASC').all() as any[];
      const categories = allRows.map(mapIngredientCategoryRow);

      io.emit('ingredient_categories:updated', categories);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 17. Gestión de Usuarios / PINs y Seguridad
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

      if (id) {
        const existing = db.prepare('SELECT id, pin_hash FROM staff_users WHERE id = ?').get(id) as
          | { id: string; pin_hash: string }
          | undefined;
        if (existing) {
          const nextHash = pin ? hashPin(pin) : existing.pin_hash;
          db.prepare('UPDATE staff_users SET name = ?, role = ?, pin_hash = ?, is_active = ? WHERE id = ?').run(
            name,
            role,
            nextHash,
            isActive ? 1 : 0,
            id
          );
          if (pin || !isActive) {
            db.prepare('UPDATE auth_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL').run(id);
            disconnectRevokedSockets(u => u.id === id);
            io.emit('auth:sessions-changed');
          }
          recordAuditEvent(db, {
            eventType: 'STAFF_PIN_CHANGED',
            actorId: actor?.id,
            actorName: actor?.name,
            actorRole: actor?.role,
            ip: getClientIp(req),
            targetId: id,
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
      if (target.role === 'admin') {
        const admins = db
          .prepare("SELECT COUNT(*) as count FROM staff_users WHERE role = 'admin' AND is_active = 1 AND id != ?")
          .get(id) as { count: number };
        if (!admins || admins.count === 0) {
          return res.status(400).json({ error: 'Debe quedar al menos un Administrador activo.' });
        }
      }
      db.prepare('DELETE FROM staff_users WHERE id = ?').run(id);
      db.prepare('UPDATE auth_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL').run(id);
      disconnectRevokedSockets(u => u.id === id);
      io.emit('auth:sessions-changed');
      const actor = (req as any).user as AuthUserPayload | undefined;
      recordAuditEvent(db, {
        eventType: 'STAFF_USER_DELETED',
        actorId: actor?.id,
        actorName: actor?.name,
        actorRole: actor?.role,
        ip: getClientIp(req),
        targetId: id,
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

  // Bitácora inmutable de auditoría (solo lectura para Admin)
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

  // 18. Respaldo seguro en vivo de SQLite cifrada (data/backups/)
  router.post('/backup', requireRoles(['admin']), async (req, res) => {
    try {
      const db = getDb();
      const backupsDir = path.resolve(getDataDir(), 'backups');
      fs.mkdirSync(backupsDir, { recursive: true });
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      const fileName = `erp_backup_${stamp}.sqlite`;
      const targetPath = path.join(backupsDir, fileName);

      if (fs.existsSync(targetPath)) {
        fs.unlinkSync(targetPath);
      }
      const escapedTargetPath = targetPath.replace(/'/g, "''");
      db.exec(`VACUUM INTO '${escapedTargetPath}'`);

      const vaultKeySrc = getVaultKeyPath();
      if (fs.existsSync(vaultKeySrc)) {
        fs.copyFileSync(vaultKeySrc, path.join(backupsDir, 'vault.key.json'));
      }

      const actor = (req as any).user as AuthUserPayload | undefined;
      recordAuditEvent(db, {
        eventType: 'BACKUP_CREATED',
        actorId: actor?.id,
        actorName: actor?.name,
        actorRole: actor?.role,
        ip: getClientIp(req),
        targetId: fileName,
        outcome: 'OK'
      });

      const stat = fs.statSync(targetPath);
      res.json({
        success: true,
        fileName,
        sizeBytes: stat.size,
        createdAt: now.toISOString(),
        includesVaultKey: fs.existsSync(vaultKeySrc)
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

  // 19. Turnos de Caja y Arqueo Z
  router.post('/cash-shifts', requireRoles(['admin', 'caja']), (req, res) => {
    try {
      const db = getDb();
      const validated = validateCashShiftPayload(req.body);
      if (!validated.ok || !validated.data.id || !validated.data.openedAt) {
        return res.status(400).json({
          error: !validated.ok ? validated.error : 'Se esperaba un turno válido con id y openedAt.'
        });
      }
      const shift = validated.data;
      db.prepare(`
        INSERT OR REPLACE INTO cash_shifts (id, status, opened_at, closed_at, data, updated_at)
        VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      `).run(
        String(shift.id),
        shift.status === 'cerrado' ? 'cerrado' : 'abierto',
        String(shift.openedAt),
        shift.closedAt || null,
        JSON.stringify(shift)
      );

      const rows = db.prepare('SELECT data FROM cash_shifts ORDER BY opened_at DESC').all() as { data: string }[];
      const allShifts = rows.map(r => JSON.parse(r.data));
      io.emit('cashShifts:updated', allShifts);
      res.json({ success: true, shift });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  return router;
}
