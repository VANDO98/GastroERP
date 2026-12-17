import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Server } from 'socket.io';
import cors from 'cors';
import dotenv from 'dotenv';
import {
  closeDatabase,
  getDb,
  isDatabaseUnlocked,
  openEncryptedDatabase,
  setupOrMigrateVaultDatabase
} from './db/database.js';
import { seedDatabaseIfEmpty } from './db/seed.js';
import {
  createApiRouter,
  extractRequestToken,
  getClientIp,
  isAuthRequired,
  isSecureRequest
} from './routes/api.js';
import {
  AUTH_COOKIE_NAME,
  buildClearSessionCookieHeader,
  hashPin,
  parseCookies,
  resetAuthSecretInMemory,
  verifyActiveSessionToken
} from './auth/authService.js';
import {
  getDatabasePath,
  getVaultLockoutRemainingSeconds,
  isCloudSyncedPath,
  isPlainSqliteFile,
  isVaultInitialized,
  rotateMasterPassword,
  unwrapVaultDek
} from './security/vaultService.js';
import { evaluateFiscalEnvironmentWarning } from './routes/billing.js';
import { recordAuditEvent } from './security/auditLogger.js';
import { isValidWsKdsDispatch, isValidWsOrderPayload } from './security/validators.js';
import { startBillingQueueWorker } from './billing/BillingQueueWorker.js';

dotenv.config();

function resolveTrustProxy(raw: string | undefined): boolean | number | string {
  const val = String(raw ?? '').trim();
  if (!val) return 'loopback';
  if (val === 'false' || val === '0') return false;
  if (val === 'true') return 1;
  if (/^\d+$/.test(val)) return Number(val);
  return val;
}

function logFiscalEnvironmentCheck(): void {
  if (!isDatabaseUnlocked()) return;
  try {
    const cfg = getDb()
      .prepare("SELECT provider_code, environment FROM fiscal_config WHERE id = 'current'")
      .get() as { provider_code?: string; environment?: string } | undefined;
    const warning = evaluateFiscalEnvironmentWarning(cfg);
    if (warning) {
      console.error(`🚨 ${warning}`);
    }
  } catch {
    // ignorar si fiscal_config aún no existe
  }
}

const app = express();
app.disable('x-powered-by');
const trustProxySetting = resolveTrustProxy(process.env.TRUST_PROXY);
app.set('trust proxy', trustProxySetting);
const server = http.createServer(app);

const allowedOriginsRaw = (process.env.ALLOWED_ORIGINS || '').trim();
const allowedOriginsList = allowedOriginsRaw
  ? allowedOriginsRaw.split(',').map(o => o.trim()).filter(Boolean)
  : null;

const corsOriginValidator: cors.CorsOptions['origin'] = (origin, callback) => {
  if (!origin) return callback(null, true);
  if (!allowedOriginsList || allowedOriginsList.includes(origin)) {
    return callback(null, true);
  }
  return callback(new Error('Origen no permitido por CORS'));
};

function isLocalhostRequest(req: express.Request): boolean {
  if (process.env.ALLOW_REMOTE_VAULT_UNLOCK === 'true') return true;
  const ip = req.ip || req.socket.remoteAddress || '';
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

// Cabeceras HTTP endurecidas (OWASP ASVS)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob:; font-src 'self' data: https://fonts.gstatic.com; worker-src 'self' blob:; connect-src 'self' ws: wss: http: https:; object-src 'none'; frame-ancestors 'none'"
  );
  if (isSecureRequest(req)) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

app.use(cors({ origin: corsOriginValidator, credentials: true }));

// Límites JSON diferenciados por ruta (anti-DoS)
const smallJson = express.json({ limit: '64kb' });
const mediumJson = express.json({ limit: '1mb' });
const largeJson = express.json({ limit: '5mb' });

app.use('/api/auth', smallJson);
app.use('/api/vault', smallJson);
app.use('/api/menu-config', largeJson);
app.use('/api/ingredients', largeJson);
app.use(mediumJson);

// Protección CSRF para mutaciones bajo /api/*
app.use('/api', (req, res, next) => {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next();
  }
  if (req.headers['x-requested-with'] !== 'GastroERP') {
    return res.status(403).json({
      error: 'Petición rechazada por protección CSRF (cabecera X-Requested-With requerida).'
    });
  }
  const reqOrigin = req.headers.origin;
  if (reqOrigin && allowedOriginsList && !allowedOriginsList.includes(reqOrigin)) {
    return res.status(403).json({ error: 'Origen no autorizado.' });
  }
  return next();
});

// Configurar WebSockets para tiempo real (KDS de cocina, Mesas y Bóveda)
const io = new Server(server, {
  cors: {
    origin: corsOriginValidator,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
    credentials: true
  }
});

// Middleware de autenticación para Socket.io
io.use((socket, next) => {
  try {
    if (!isDatabaseUnlocked()) {
      // Modo solo escucha mientras la bóveda está sellada para recibir vault:unlocked
      (socket.data as any).vaultOnly = true;
      return next();
    }
    if (!isAuthRequired()) return next();

    const cookies = parseCookies(socket.handshake.headers.cookie);
    const token = String(cookies[AUTH_COOKIE_NAME] || socket.handshake.auth?.token || '').trim();
    const user = token ? verifyActiveSessionToken(getDb(), token) : null;
    if (!user) {
      return next(new Error('No autorizado'));
    }
    (socket.data as any).user = user;
    return next();
  } catch (err: any) {
    return next(err);
  }
});

app.set('io', io);

// ================= RUTAS DE BÓVEDA EN MEMORIA (/api/vault/*) =================

app.get('/api/vault/status', (req, res) => {
  const initialized = isVaultInitialized();
  const unlocked = isDatabaseUnlocked();
  res.json({
    initialized,
    unlocked,
    hasPlainDb: !initialized && isPlainSqliteFile(getDatabasePath()),
    lockedOutSeconds: getVaultLockoutRemainingSeconds(),
    isLocalClient: isLocalhostRequest(req)
  });
});

app.post('/api/vault/setup', (req, res) => {
  try {
    if (!isLocalhostRequest(req)) {
      return res.status(403).json({
        error: 'La configuración inicial de la bóveda solo puede hacerse desde la PC principal (localhost).'
      });
    }
    if (isVaultInitialized()) {
      return res.status(409).json({ error: 'La bóveda ya fue inicializada previamente.' });
    }
    const masterPassword = String(req.body?.masterPassword || '');
    const result = setupOrMigrateVaultDatabase(masterPassword);
    seedDatabaseIfEmpty();
    resetAuthSecretInMemory();
    logFiscalEnvironmentCheck();

    recordAuditEvent(getDb(), {
      eventType: 'VAULT_SETUP',
      ip: getClientIp(req),
      outcome: 'OK',
      metadata: { migratedFromPlain: result.migratedFromPlain }
    });

    io.emit('vault:unlocked');
    res.json({
      success: true,
      recoveryCode: result.recoveryCode,
      migratedFromPlain: result.migratedFromPlain,
      backupFolder: result.backupFolder
    });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'No se pudo inicializar la bóveda.' });
  }
});

app.post('/api/vault/unlock', (req, res) => {
  try {
    if (!isLocalhostRequest(req)) {
      return res.status(403).json({
        error: 'El desbloqueo de la bóveda debe realizarse desde la PC principal (localhost) mientras no haya HTTPS.'
      });
    }
    if (!isVaultInitialized()) {
      return res.status(409).json({ error: 'La bóveda aún no ha sido configurada.' });
    }
    if (isDatabaseUnlocked()) {
      return res.json({ success: true, alreadyUnlocked: true });
    }

    const secret = String(req.body?.secret || '');
    const mode = req.body?.mode === 'recovery' ? 'recovery' : 'master';
    const dekHex = unwrapVaultDek(secret, mode);

    openEncryptedDatabase(dekHex);
    seedDatabaseIfEmpty();
    resetAuthSecretInMemory();
    logFiscalEnvironmentCheck();

    recordAuditEvent(getDb(), {
      eventType: 'VAULT_UNLOCK',
      ip: getClientIp(req),
      outcome: 'OK',
      metadata: { mode }
    });

    io.emit('vault:unlocked');
    res.json({ success: true });
  } catch (error: any) {
    const msg = String(error?.message || 'Error al desbloquear la bóveda.');
    if (msg.startsWith('VAULT_LOCKOUT:')) {
      const retryAfterSeconds = Number(msg.split(':')[1] || 30);
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        error: `Demasiados intentos fallidos. Bóveda bloqueada por ${retryAfterSeconds}s.`,
        retryAfterSeconds
      });
    }
    return res.status(401).json({ error: msg });
  }
});

app.post('/api/vault/lock', (req, res) => {
  try {
    if (!isDatabaseUnlocked()) {
      return res.json({ success: true, alreadyLocked: true });
    }
    const db = getDb();
    let actor: any = null;
    if (isAuthRequired()) {
      const token = extractRequestToken(req);
      actor = token ? verifyActiveSessionToken(db, token) : null;
      if (!actor) {
        return res.status(401).json({ error: 'Debes iniciar sesión con PIN de Administrador para sellar la bóveda.' });
      }
      if (!['admin', 'master_tech'].includes(actor.role)) {
        recordAuditEvent(db, {
          eventType: 'ROLE_DENIED',
          actorId: actor.id,
          actorName: actor.name,
          actorRole: actor.role,
          ip: getClientIp(req),
          targetId: '/api/vault/lock',
          outcome: 'DENIED'
        });
        return res.status(403).json({ error: 'Solo Administrador o Master Tech puede sellar la bóveda.' });
      }
    }

    db.prepare('UPDATE auth_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE revoked_at IS NULL').run();
    recordAuditEvent(db, {
      eventType: 'VAULT_LOCK',
      actorId: actor?.id,
      actorName: actor?.name,
      actorRole: actor?.role,
      ip: getClientIp(req),
      outcome: 'OK'
    });

    closeDatabase();
    resetAuthSecretInMemory();
    res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
    io.emit('vault:locked');
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/vault/rotate-password', (req, res) => {
  try {
    if (!isLocalhostRequest(req)) {
      return res.status(403).json({ error: 'La rotación de contraseña maestra solo se permite desde localhost.' });
    }
    if (!isDatabaseUnlocked()) {
      return res.status(503).json({ error: 'Desbloquea la bóveda primero.', code: 'VAULT_LOCKED' });
    }
    const db = getDb();
    let actor: any = null;
    if (isAuthRequired()) {
      const token = extractRequestToken(req);
      actor = token ? verifyActiveSessionToken(db, token) : null;
      if (!actor) return res.status(401).json({ error: 'Sesión requerida.' });
      if (!['admin', 'master_tech'].includes(actor.role)) {
        return res.status(403).json({ error: 'Solo Administrador o Master Tech puede rotar la contraseña maestra.' });
      }
    }

    const currentSecret = String(req.body?.currentSecret || '');
    const mode = req.body?.mode === 'recovery' ? 'recovery' : 'master';
    const newPassword = String(req.body?.newPassword || '');
    rotateMasterPassword(currentSecret, mode, newPassword);

    recordAuditEvent(db, {
      eventType: 'VAULT_PASSWORD_ROTATED',
      actorId: actor?.id,
      actorName: actor?.name,
      actorRole: actor?.role,
      ip: getClientIp(req),
      outcome: 'OK',
      metadata: { mode }
    });

    res.json({ success: true });
  } catch (error: any) {
    const msg = String(error?.message || 'No se pudo cambiar la contraseña maestra.');
    if (msg.startsWith('VAULT_LOCKOUT:')) {
      const retryAfterSeconds = Number(msg.split(':')[1] || 30);
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({ error: `Demasiados intentos. Espera ${retryAfterSeconds}s.`, retryAfterSeconds });
    }
    return res.status(400).json({ error: msg });
  }
});

app.post('/api/vault/reset-admin-pin', (req, res) => {
  try {
    if (!isLocalhostRequest(req)) {
      return res.status(403).json({ error: 'El restablecimiento de PIN con Contraseña Maestra solo está permitido desde localhost.' });
    }
    if (!isDatabaseUnlocked()) {
      return res.status(503).json({ error: 'Bóveda sellada.', code: 'VAULT_LOCKED' });
    }
    const masterPassword = String(req.body?.masterPassword || '');
    const newPin = String(req.body?.newPin || '').trim();
    if (!/^\d{4,8}$/.test(newPin)) {
      return res.status(400).json({ error: 'El nuevo PIN debe tener entre 4 y 8 dígitos numéricos.' });
    }

    // Verificar Contraseña Maestra contra vault.key.json antes de tocar staff_users
    unwrapVaultDek(masterPassword, 'master');

    const db = getDb();
    const adminUser = db
      .prepare("SELECT id, name FROM staff_users WHERE role = 'admin' AND is_active = 1 ORDER BY created_at ASC LIMIT 1")
      .get() as { id: string; name: string } | undefined;

    if (!adminUser) {
      return res.status(404).json({ error: 'No existe un usuario Administrador activo.' });
    }

    db.prepare('UPDATE staff_users SET pin_hash = ?, must_change_pin = 0 WHERE id = ?').run(
      hashPin(newPin),
      adminUser.id
    );
    db.prepare('UPDATE auth_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL').run(
      adminUser.id
    );

    recordAuditEvent(db, {
      eventType: 'STAFF_PIN_CHANGED',
      actorId: 'vault-recovery',
      actorName: 'Recuperación con Contraseña Maestra',
      actorRole: 'admin',
      ip: getClientIp(req),
      targetId: adminUser.id,
      outcome: 'OK'
    });

    res.json({ success: true, adminName: adminUser.name });
  } catch (error: any) {
    const msg = String(error?.message || 'No se pudo restablecer el PIN.');
    if (msg.startsWith('VAULT_LOCKOUT:')) {
      const retryAfterSeconds = Number(msg.split(':')[1] || 30);
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({ error: `Demasiados intentos. Espera ${retryAfterSeconds}s.`, retryAfterSeconds });
    }
    return res.status(401).json({ error: msg });
  }
});

// Guardián de bóveda: bloquear /api/* con 503 mientras la base de datos no esté abierta en RAM
app.use('/api', (req, res, next) => {
  if (req.path.startsWith('/vault/')) return next();
  if (!isDatabaseUnlocked()) {
    return res.status(503).json({
      error: 'La bóveda del sistema está sellada. Desbloquéala desde la PC principal.',
      code: 'VAULT_LOCKED'
    });
  }
  return next();
});

// Montar rutas operativas de la API REST
app.use('/api', createApiRouter(io));

// Servir frontend compilado (dist/) cuando existe, con fallback SPA para /movil y otras rutas GET
const clientDistDir = path.resolve(process.cwd(), 'dist');
const clientIndexHtml = path.join(clientDistDir, 'index.html');
const serveStaticDist = process.env.SERVE_STATIC !== 'false' && fs.existsSync(clientIndexHtml);
if (serveStaticDist) {
  app.use(
    express.static(clientDistDir, {
      setHeaders: (res, filePath) => {
        if (filePath.toLowerCase().endsWith('.apk')) {
          res.setHeader('Content-Type', 'application/vnd.android.package-archive');
          res.setHeader('Content-Disposition', `attachment; filename="${path.basename(filePath)}"`);
          res.setHeader('X-Content-Type-Options', 'nosniff');
        }
      }
    })
  );
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
      return next();
    }
    return res.sendFile(clientIndexHtml);
  });
}

// Manejador de eventos WebSocket con validación de bóveda, rol y payload
io.on('connection', (socket) => {
  console.log(`[Socket.io] Dispositivo conectado: ${socket.id}`);

  socket.on('kds:item_dispatched', (data) => {
    if (!isDatabaseUnlocked()) return;
    if (isAuthRequired()) {
      const user = (socket.data as any).user;
      if (!user || !['admin', 'master_tech', 'caja', 'barra'].includes(user.role)) return;
    }
    if (!isValidWsKdsDispatch(data)) return;
    io.emit('kds:item_dispatched', data);
  });

  socket.on('order:new', (order) => {
    if (!isDatabaseUnlocked()) return;
    if (isAuthRequired()) {
      const user = (socket.data as any).user;
      if (!user || !['admin', 'master_tech', 'caja', 'mozo'].includes(user.role)) return;
    }
    if (!isValidWsOrderPayload(order)) return;
    io.emit('order:created', order);
  });

  socket.on('disconnect', () => {
    console.log(`[Socket.io] Dispositivo desconectado: ${socket.id}`);
  });
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    closeDatabase();
    process.exit(0);
  });
}

const PORT = Number(process.env.PORT || process.env.VITE_API_PORT || 3080);
startBillingQueueWorker(io, 60_000);
server.listen(PORT, '0.0.0.0', () => {
  const dbLocation = getDatabasePath();
  console.log(`=======================================================`);
  console.log(`🔒 Servidor GastroERP Activo en Puerto: ${PORT}`);
  console.log(`🗄️  Estado de Bóveda: ${isVaultInitialized() ? 'INICIALIZADA (SELLADA hasta desbloqueo)' : 'PENDIENTE DE CONFIGURACIÓN / MIGRACIÓN'}`);
  console.log(`🌐 Trust Proxy: ${String(trustProxySetting)} | Frontend dist/: ${serveStaticDist ? 'ACTIVO' : 'DESACTIVADO'}`);
  console.log(`📡 Sincronización en tiempo real vía WebSockets: OK`);
  if (isCloudSyncedPath(dbLocation)) {
    console.warn(`⚠️  ADVERTENCIA WAL: BD ubicada en carpeta sincronizada (${dbLocation}). Usa GASTRO_DATA_DIR local en producción.`);
  }
  console.log(`=======================================================`);
});
