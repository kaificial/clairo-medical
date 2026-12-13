import { Ratelimit } from "@upstash/ratelimit";
import type { Redis } from "@upstash/redis";

import type { RateLimiter, RateLimitRule } from "@/lib/guard";

interface WindowLimiter {
  limit(key: string): Promise<{
    success: boolean;
    limit: number;
    remaining: number;
    reset: number;
  }>;
}

/**
 * Upstash builds one limiter per rule, so we keep one for each distinct rule
 * and reuse it.
 */
export function createRedisRateLimiter(
  makeLimiter: (rule: RateLimitRule) => WindowLimiter,
): RateLimiter {
  const limiters = new Map<string, WindowLimiter>();

  return async (key, rule) => {
    const id = `${rule.limit}/${rule.windowMs}`;
    let limiter = limiters.get(id);
    if (!limiter) {
      limiter = makeLimiter(rule);
      limiters.set(id, limiter);
    }

    const result = await limiter.limit(key);
    return {
      allowed: result.success,
      limit: result.limit,
      remaining: result.remaining,
      resetAt: result.reset,
    };
  };
}

/**
 * A sliding window rather than fixed minutes, so nobody can fit two minutes'
 * worth of requests into the seconds either side of a boundary.
 */
export function upstashLimiter(redis: Redis) {
  return ({ limit, windowMs }: RateLimitRule): WindowLimiter =>
    new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(limit, `${windowMs} ms`),
      prefix: "clairo:rl",
      // withFallback in lib/guard owns timeouts. Upstash's own would let the
      // request through uncounted.
      timeout: 0,
      analytics: false,
    });
}
