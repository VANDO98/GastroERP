import type express from 'express';
import { getDb } from '../db/database.js';
import type { AuthUserPayload, StaffRole } from './authService.js';
import { recordAuditEvent } from '../security/auditLogger.js';
import { getClientIp, isAuthRequired } from '../routes/httpHelpers.js';

export type Permission =
  | 'pos:operate'
  | 'cash:manage_shift'
  | 'inventory:manage'
  | 'recipes:manage'
  | 'reports:view_all'
  | 'billing:emit_cpe'
  | 'billing:view_module'
  | 'billing:credit_note'
  | 'billing:retry_queue'
  | 'backup:create'
  | 'backup:restore'
  | 'settings:business_profile'
  | 'settings:fiscal_core'
  | 'settings:technical_api'
  | 'security:vault_admin';

export const ROLE_PERMISSIONS: Record<StaffRole, Permission[]> = {
  mozo: ['pos:operate'],
  barra: ['pos:operate'],
  caja: ['pos:operate', 'cash:manage_shift', 'billing:emit_cpe'],
  admin: [
    'pos:operate',
    'cash:manage_shift',
    'inventory:manage',
    'recipes:manage',
    'reports:view_all',
    'billing:emit_cpe',
    'billing:view_module',
    'billing:credit_note',
    'billing:retry_queue',
    'backup:create',
    'settings:business_profile'
  ],
  master_tech: [
    'pos:operate',
    'cash:manage_shift',
    'inventory:manage',
    'recipes:manage',
    'reports:view_all',
    'billing:emit_cpe',
    'billing:view_module',
    'billing:credit_note',
    'billing:retry_queue',
    'backup:create',
    'backup:restore',
    'settings:business_profile',
    'settings:fiscal_core',
    'settings:technical_api',
    'security:vault_admin'
  ]
};

export function hasPermission(role: StaffRole | undefined | null, permission: Permission): boolean {
  if (!role) return false;
  const list = ROLE_PERMISSIONS[role];
  return Array.isArray(list) && list.includes(permission);
}

/**
 * Middleware granular por permiso.
 * Cuando `alwaysEnforceAuth: true` (ej. rutas fiscales críticas o restauración),
 * exige sesión autenticada válida incluso si el local opera con `require_auth = 0`.
 */
export function requirePermission(
  permission: Permission,
  options?: { alwaysEnforceAuth?: boolean }
): express.RequestHandler {
  const alwaysEnforce = Boolean(options?.alwaysEnforceAuth);
  return (req, res, next) => {
    const user = (req as express.Request & { user?: AuthUserPayload }).user;
    if (!alwaysEnforce && !isAuthRequired()) {
      return next();
    }
    if (!user) {
      return res.status(401).json({
        error: 'Se requiere una sesión autenticada para realizar esta operación.'
      });
    }
    if (!hasPermission(user.role, permission)) {
      recordAuditEvent(getDb(), {
        eventType: 'ROLE_DENIED',
        actorId: user.id,
        actorName: user.name,
        actorRole: user.role,
        ip: getClientIp(req),
        targetId: req.originalUrl,
        outcome: 'DENIED',
        metadata: { requiredPermission: permission }
      });
      return res.status(403).json({
        error: 'Tu rol actual no tiene permisos suficientes para esta acción.'
      });
    }
    return next();
  };
}
