interface RateEntry {
  failures: number;
  windowStartMs: number;
  lockedUntilMs: number;
  lockoutTier: number;
}

const store = new Map<string, RateEntry>();

function cleanupExpired(nowMs: number, windowMs: number) {
  if (store.size < 250) return;
  for (const [k, v] of store.entries()) {
    if (v.lockedUntilMs <= nowMs && nowMs - v.windowStartMs > windowMs * 2) {
      store.delete(k);
    }
  }
}

export function checkRateLimit(
  key: string,
  windowMs = 10 * 60_000
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  cleanupExpired(now, windowMs);
  const entry = store.get(key);
  if (!entry) return { allowed: true, retryAfterSeconds: 0 };

  if (entry.lockedUntilMs > now) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.lockedUntilMs - now) / 1000))
    };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

export function recordRateFailure(
  key: string,
  maxFailures = 5,
  windowMs = 10 * 60_000,
  lockoutDurationsSec: number[] = [60, 300, 900]
): { locked: boolean; retryAfterSeconds: number; failures: number } {
  const now = Date.now();
  let entry = store.get(key);

  if (!entry || (entry.lockedUntilMs <= now && now - entry.windowStartMs > windowMs)) {
    entry = {
      failures: 0,
      windowStartMs: now,
      lockedUntilMs: 0,
      lockoutTier: entry ? entry.lockoutTier : 0
    };
  }

  entry.failures += 1;

  if (entry.failures >= maxFailures) {
    const tierIndex = Math.min(entry.lockoutTier, lockoutDurationsSec.length - 1);
    const sec = lockoutDurationsSec[tierIndex] || 60;
    entry.lockedUntilMs = now + sec * 1000;
    entry.lockoutTier += 1;
    entry.failures = 0;
    entry.windowStartMs = now;
    store.set(key, entry);
    return { locked: true, retryAfterSeconds: sec, failures: maxFailures };
  }

  store.set(key, entry);
  return { locked: false, retryAfterSeconds: 0, failures: entry.failures };
}

export function normalizeRateLimitIp(rawIp: string | undefined | null): string {
  const first = String(rawIp || '').split(',')[0].trim();
  if (!first) return 'unknown';
  return first.startsWith('::ffff:') ? first.slice(7) : first;
}

export function resetRateLimit(key: string): void {
  store.delete(key);
}
