/*
 * Small in-memory fixed-window limiter. Enough for one Node process on Hostinger (ADR-030);
 * counts reset on restart, which is fine for abuse guards like /api/events.
 */
export function createRateLimiter({ limit, windowMs, maxKeys = 10_000 }: { limit: number; windowMs: number; maxKeys?: number }) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return function allow(key: string, now = Date.now()): boolean {
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      if (hits.size >= maxKeys) {
        for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
        // Still full (a flood of new keys): refuse new keys rather than forget everyone's counts (P8-T05).
        if (hits.size >= maxKeys) return false;
      }
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    entry.count += 1;
    return entry.count <= limit;
  };
}
