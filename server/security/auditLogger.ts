import type Database from 'better-sqlite3-multiple-ciphers';

export type SecurityAuditEventType =
  | 'VAULT_SETUP'
  | 'VAULT_UNLOCK'
  | 'VAULT_UNLOCK_FAILED'
  | 'VAULT_LOCK'
  | 'VAULT_PASSWORD_ROTATED'
  | 'AUTH_LOGIN_OK'
  | 'AUTH_LOGIN_FAILED'
  | 'AUTH_LOCKOUT'
  | 'AUTH_LOGOUT'
  | 'AUTH_SESSION_REVOKED'
  | 'STAFF_PIN_CHANGED'
  | 'STAFF_USER_DELETED'
  | 'ROLE_DENIED'
  | 'TABLE_CANCELLED'
  | 'BACKUP_CREATED'
  | 'SECURITY_CONFIG_CHANGED'
  | 'CASH_SHIFT_OPENED'
  | 'CASH_SHIFT_CLOSED'
  | 'ORDER_CREATED'
  | 'WASTE_RECORDED'
  | 'INGREDIENTS_SYNCED'
  | 'FISCAL_CONFIG_UPDATED'
  | 'FISCAL_SERIES_UPDATED'
  | 'FISCAL_CORRELATIVE_RESYNCED'
  | 'CPE_EMITTED'
  | 'CPE_CONVERTED_FROM_TICKET'
  | 'CPE_REISSUED'
  | 'CPE_VOIDED_NC'
  | 'BACKUP_AUTO_CASH_CLOSE'
  | 'BACKUP_RESTORED';

export interface AuditEventInput {
  eventType: SecurityAuditEventType;
  actorId?: string | null;
  actorName?: string | null;
  actorRole?: string | null;
  ip?: string | null;
  targetId?: string | null;
  outcome: 'OK' | 'DENIED' | 'ERROR';
  metadata?: Record<string, unknown>;
}

const SENSITIVE_KEY_RE = /pin|password|secret|token|dek|key|cookie|auth/i;

function sanitizeMetadata(meta?: Record<string, unknown>): string {
  if (!meta) return '{}';
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (SENSITIVE_KEY_RE.test(k)) continue;
    if (typeof v === 'string') {
      clean[k] = v.slice(0, 240);
    } else if (typeof v === 'number' || typeof v === 'boolean' || v === null) {
      clean[k] = v;
    } else if (Array.isArray(v)) {
      clean[k] = v.slice(0, 20);
    }
  }
  return JSON.stringify(clean);
}

export function recordAuditEvent(db: Database.Database, event: AuditEventInput): void {
  try {
    db.prepare(`
      INSERT INTO security_audit_logs
      (event_type, actor_id, actor_name, actor_role, ip, target_id, outcome, metadata_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      event.eventType,
      event.actorId ? String(event.actorId).slice(0, 80) : null,
      event.actorName ? String(event.actorName).slice(0, 120) : null,
      event.actorRole ? String(event.actorRole).slice(0, 30) : null,
      event.ip ? String(event.ip).slice(0, 64) : null,
      event.targetId ? String(event.targetId).slice(0, 120) : null,
      event.outcome,
      sanitizeMetadata(event.metadata)
    );
  } catch (err) {
    console.error('[AuditLogger] No se pudo registrar evento de seguridad:', err);
  }
}

export function queryAuditLogs(
  db: Database.Database,
  options: { limit?: number; offset?: number; eventType?: string } = {}
) {
  const limit = Math.min(200, Math.max(1, Number(options.limit) || 50));
  const offset = Math.max(0, Number(options.offset) || 0);
  const eventType = options.eventType ? options.eventType.trim() : '';

  const rows = eventType
    ? (db
        .prepare(
          `SELECT id, created_at, event_type, actor_id, actor_name, actor_role, ip, target_id, outcome, metadata_json
           FROM security_audit_logs
           WHERE event_type = ?
           ORDER BY id DESC
           LIMIT ? OFFSET ?`
        )
        .all(eventType, limit, offset) as any[])
    : (db
        .prepare(
          `SELECT id, created_at, event_type, actor_id, actor_name, actor_role, ip, target_id, outcome, metadata_json
           FROM security_audit_logs
           ORDER BY id DESC
           LIMIT ? OFFSET ?`
        )
        .all(limit, offset) as any[]);

  return rows.map(r => {
    let meta: Record<string, unknown> = {};
    try {
      meta = r.metadata_json ? JSON.parse(r.metadata_json) : {};
    } catch {
      meta = {};
    }
    return {
      id: r.id,
      createdAt: r.created_at,
      eventType: r.event_type,
      actorId: r.actor_id,
      actorName: r.actor_name,
      actorRole: r.actor_role,
      ip: r.ip,
      targetId: r.target_id,
      outcome: r.outcome,
      metadata: meta
    };
  });
}
