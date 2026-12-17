import express from 'express';
import type { Server } from 'socket.io';
import { getDb } from '../db/database.js';
import {
  AUTH_COOKIE_NAME,
  parseCookies,
  verifyActiveSessionToken,
  type AuthUserPayload,
  type StaffRole
} from '../auth/authService.js';
import { recordAuditEvent } from '../security/auditLogger.js';
import { normalizeRateLimitIp } from '../security/rateLimiter.js';

export const DEMO_PINS = ['1234', '2222', '3333', '4444'];

export function isAuthRequired(): boolean {
  const db = getDb();
  const row = db.prepare('SELECT require_auth FROM security_config WHERE id = ?').get('current') as
    | { require_auth: number }
    | undefined;
  return Boolean(row?.require_auth);
}

export function isSecureRequest(req: express.Request): boolean {
  const protoHeader = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return (
    process.env.HTTPS_ENABLED === 'true' ||
    req.secure === true ||
    protoHeader === 'https'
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
  const trustProxyEnabled = Boolean(req.app?.get('trust proxy'));
  const cfConnectingIp = trustProxyEnabled ? req.headers['cf-connecting-ip'] : undefined;
  const rawCandidate =
    typeof cfConnectingIp === 'string' && cfConnectingIp.trim()
      ? cfConnectingIp
      : req.ip || req.socket.remoteAddress || 'unknown';
  return normalizeRateLimitIp(rawCandidate).slice(0, 64);
}

export function requireRoles(roles: StaffRole[]): express.RequestHandler {
  return (req, res, next) => {
    if (!isAuthRequired()) return next();
    const user = (req as any).user as AuthUserPayload | undefined;
    if (!user) {
      return res.status(401).json({ error: 'Sesión expirada o PIN requerido.' });
    }
    if (user.role !== 'master_tech' && !roles.includes(user.role)) {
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
      return res
        .status(403)
        .json({ error: 'Tu rol actual no tiene permisos para esta acción administrativa.' });
    }
    return next();
  };
}

/**
 * Middleware de protección global sobre /api/* cuando require_auth está activo.
 */
export const requireSessionMiddleware: express.RequestHandler = (req, res, next) => {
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
};

export function disconnectRevokedSockets(
  io: Server,
  predicate: (user: AuthUserPayload) => boolean
): void {
  for (const sock of io.sockets.sockets.values()) {
    const sockUser = (sock.data as any)?.user as AuthUserPayload | undefined;
    if (sockUser && predicate(sockUser)) {
      sock.emit('auth:session-revoked');
      sock.disconnect(true);
    }
  }
}

export function parseNullablePositiveNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

export function mapIngredientCategoryRow(c: any) {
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

export function parseIngredientMetadata(raw: unknown): Record<string, any> {
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function serializeIngredientMetadata(ing: any): string {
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
  if (ing.densityKgPerL !== undefined && ing.densityKgPerL !== null && Number(ing.densityKgPerL) > 0) {
    payload.densityKgPerL = Number(ing.densityKgPerL);
  }
  if (
    ing.purchasePresentation &&
    typeof ing.purchasePresentation === 'object' &&
    ing.purchasePresentation.label &&
    Number(ing.purchasePresentation.baseUnitsPerPack) > 0
  ) {
    payload.purchasePresentation = {
      label: String(ing.purchasePresentation.label).trim().slice(0, 80),
      baseUnitsPerPack: Number(ing.purchasePresentation.baseUnitsPerPack)
    };
  }
  return JSON.stringify(payload);
}

export function mapActiveTableRow(row: any, configuredIds: Set<string>) {
  const validChildren: string[] = JSON.parse(row.merged_children || '[]').filter((cid: string) =>
    configuredIds.has(cid)
  );
  const validParent =
    row.merged_parent_id && configuredIds.has(row.merged_parent_id)
      ? row.merged_parent_id
      : undefined;

  return {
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
    mergedParentId: validParent,
    mergedChildren: validChildren
  };
}
