import { AppError } from '../utils/AppError.js';

/**
 * Creates a lightweight sliding-window rate limiter middleware.
 */
export function createRateLimiter({ windowMs = 15 * 60 * 1000, max = 10, message } = {}) {
  const buckets = new Map();

  return (req, res, next) => {
    const key = req.user?._id?.toString() || req.ip || req.headers['x-forwarded-for'] || 'anon';
    const now = Date.now();
    const windowStart = now - windowMs;

    const timestamps = (buckets.get(key) || []).filter((ts) => ts > windowStart);

    if (timestamps.length >= max) {
      const oldest = timestamps[0];
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return next(
        new AppError(
          message ||
            `Too many AI triage requests. Please try again in ${Math.ceil(retryAfterSec / 60)} minute(s).`,
          429
        )
      );
    }

    timestamps.push(now);
    buckets.set(key, timestamps);

    // Prevent unbounded memory growth across long-lived processes
    if (buckets.size > 5000) {
      for (const [k, list] of buckets.entries()) {
        if (!list.some((ts) => ts > windowStart)) {
          buckets.delete(k);
        }
      }
    }

    next();
  };
}
