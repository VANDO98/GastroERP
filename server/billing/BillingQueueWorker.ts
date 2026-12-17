import type { Server } from 'socket.io';
import { getDb, isDatabaseUnlocked } from '../db/database.js';
import { retryOrSyncDocument } from './BillingOrchestrator.js';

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
    const pendingRows = db
      .prepare(
        `SELECT id FROM electronic_documents
         WHERE status = 'PENDING_SEND'
           AND retry_count < 8
           AND (next_retry_at IS NULL OR next_retry_at <= ?)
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
