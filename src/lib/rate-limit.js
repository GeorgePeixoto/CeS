// Attempt limiter shared by the admin login, the enrollment lookup and the public enrollment.

/**
 * In-memory attempt counter (resets on restart). Two buckets per attempt: a key such as
 * e-mail+IP or a phone (`max`) and the IP alone (`ipMax`). `tryAcquire` counts the attempt
 * up front, so concurrent requests cannot all slip past the check while the work runs;
 * `release` gives it back when the caller decides a success should not count. Expired
 * entries are swept every `sweepMs`, and the map never holds more than `maxEntries`.
 */
export function createAttemptLimiter({
  max = 5, ipMax = 20, windowMs = 15 * 60_000, maxEntries = 10_000, sweepMs = 60_000, now = Date.now,
} = {}) {
  const buckets = new Map(); // bucket -> { count, firstAt }; insertion order = oldest first

  const current = (bucket) => {
    const entry = buckets.get(bucket);
    if (entry && now() - entry.firstAt > windowMs) {
      buckets.delete(bucket);
      return undefined;
    }
    return entry;
  };

  const sweep = () => {
    for (const bucket of buckets.keys()) current(bucket);
  };

  const add = (bucket) => {
    const entry = current(bucket);
    if (entry) { entry.count += 1; return; }
    if (buckets.size >= maxEntries) sweep();
    while (buckets.size >= maxEntries) buckets.delete(buckets.keys().next().value);
    buckets.set(bucket, { count: 1, firstAt: now() });
  };

  const timer = setInterval(sweep, sweepMs);
  timer.unref();

  return {
    /** Counts an attempt for the key and IP. Returns false (and counts nothing) if either is over its limit. */
    tryAcquire(key, ip) {
      const keyBucket = `key:${key}`;
      const ipBucket = `ip:${ip}`;
      if ((current(keyBucket)?.count ?? 0) >= max || (current(ipBucket)?.count ?? 0) >= ipMax) return false;
      add(keyBucket);
      add(ipBucket);
      return true;
    },
    /** After a success that should not count: clears the key and returns the attempt to the IP. */
    release(key, ip) {
      buckets.delete(`key:${key}`);
      const entry = current(`ip:${ip}`);
      if (entry && --entry.count <= 0) buckets.delete(`ip:${ip}`);
    },
    sweep,
    get size() { return buckets.size; },
    stop: () => clearInterval(timer),
  };
}
