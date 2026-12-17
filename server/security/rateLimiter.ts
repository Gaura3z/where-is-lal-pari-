import type { Request, Response } from 'express';

interface RateLimitBucket {
  timestamps: number[];
}

export interface SlidingWindowLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, RateLimitBucket>();
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly maxBuckets: number;

  constructor(maxRequests: number, windowMs: number, maxBuckets = 5000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.maxBuckets = maxBuckets;
  }

  consume(key: string, nowMs = Date.now()): SlidingWindowLimitResult {
    const windowStart = nowMs - this.windowMs;
    const existing = this.buckets.get(key);
    const active = existing
      ? existing.timestamps.filter((ts) => ts > windowStart)
      : [];

    if (active.length >= this.maxRequests) {
      const oldestInWindow = active[0] ?? nowMs;
      const retryAfterMs = Math.max(1000, oldestInWindow + this.windowMs - nowMs);
      this.buckets.set(key, { timestamps: active });
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }

    active.push(nowMs);
    this.buckets.set(key, { timestamps: active });

    if (this.buckets.size > this.maxBuckets) {
      this.prune(nowMs);
    }

    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - active.length),
      retryAfterSeconds: 0,
    };
  }

  reset(): void {
    this.buckets.clear();
  }

  private prune(nowMs: number): void {
    const windowStart = nowMs - this.windowMs;
    for (const [k, bucket] of this.buckets.entries()) {
      const recent = bucket.timestamps.filter((ts) => ts > windowStart);
      if (recent.length === 0) {
        this.buckets.delete(k);
      } else {
        this.buckets.set(k, { timestamps: recent });
      }
    }
  }
}

export function extractClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim().length > 0) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const remote = req.socket?.remoteAddress ?? req.ip ?? 'unknown';
  return String(remote).slice(0, 64);
}

export function enforceRateLimit(
  limiter: SlidingWindowRateLimiter,
  req: Request,
  res: Response,
  scopeKey: string,
  errorMessage = 'Too many requests. Please wait a moment before trying again.'
): boolean {
  const clientIp = extractClientIp(req);
  const check = limiter.consume(`${scopeKey}:${clientIp}`);
  if (!check.allowed) {
    res.setHeader('Retry-After', String(check.retryAfterSeconds));
    res.status(429).json({
      error: errorMessage,
      code: 'RATE_LIMITED',
      retryAfterSeconds: check.retryAfterSeconds,
    });
    return false;
  }
  return true;
}
