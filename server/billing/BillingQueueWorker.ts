import type { Server } from 'socket.io';
import { getDb, isDatabaseUnlocked } from '../db/database.js';
import { retryOrSyncDocument, STATUS_CHECK_BACKOFF_MINUTES } from './BillingOrchestrator.js';

let workerTimer: NodeJS.Timeout | null = null;
let workerRunning = false;

export async function runBillingQueuePass(io?: Server): Promise<{ processed: number }> {
  if (workerRunning || !isDatabaseUnlocked()) {
    return { processed: 0 };
  }
  workerRunning = true;
  let processed = 0;

  try {
    const db = getDb();
    const cfg = db.prepare("SELECT provider_code FROM fiscal_config WHERE id = 'current'").get() as
      | { provider_code: string }
      | undefined;
    if (!cfg || cfg.provider_code === 'NULL') {
      return { processed: 0 };
    }

    const nowIso = new Date().toISOString();

    // 1. Cola de emisión pendiente (errores de red/timeout/5xx)
    const pendingRows = db
      .prepare(
        `SELECT id FROM electronic_documents
         WHERE status = 'PENDING_SEND'
           AND retry_count < 8
           AND (
             next_retry_at <= ?
             OR (next_retry_at IS NULL AND last_error NOT LIKE '%401/403%')
           )
         ORDER BY created_at ASC
         LIMIT 10`
      )
      .all(nowIso) as Array<{ id: string }>;

    for (const row of pendingRows) {
      if (!isDatabaseUnlocked()) break;
      try {
        await retryOrSyncDocument({ db, io, documentId: row.id, forceResend: true });
        processed++;
      } catch {
        // continuar con el siguiente documento en cola
      }
    }

    // 2. Cola de reconciliación para comprobantes en SENT_PSE (PENDIENTE en SUNAT sin CDR):
    // solo consulta /api/v3/status (forceResend: false) con backoff [2m, 5m, 15m, 60m] y tope de intentos.
    const maxStatusChecks = STATUS_CHECK_BACKOFF_MINUTES.length;
    const sentPseRows = db
      .prepare(
        `SELECT id FROM electronic_documents
         WHERE status = 'SENT_PSE'
           AND retry_count < ?
           AND (next_retry_at IS NULL OR next_retry_at <= ?)
         ORDER BY updated_at ASC
         LIMIT 15`
      )
      .all(maxStatusChecks, nowIso) as Array<{ id: string }>;

    for (const row of sentPseRows) {
      if (!isDatabaseUnlocked()) break;
      try {
        await retryOrSyncDocument({ db, io, documentId: row.id, forceResend: false });
        processed++;
      } catch {
        // continuar con el siguiente documento en reconciliación
      }
    }
  } finally {
    workerRunning = false;
  }

  return { processed };
}

export function startBillingQueueWorker(io: Server, intervalMs = 60_000): NodeJS.Timeout {
  if (workerTimer) return workerTimer;
  workerTimer = setInterval(() => {
    void runBillingQueuePass(io);
  }, intervalMs);
  workerTimer.unref();
  return workerTimer;
}

export function stopBillingQueueWorker(): void {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
}
