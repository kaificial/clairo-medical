import "server-only";

import { createGuard, createRateLimiter, withFallback } from "@/lib/guard";
import { redis } from "@/lib/redis/client";
import { createRedisRateLimiter, upstashLimiter } from "@/lib/redis/rate-limit";

const memory = createRateLimiter();

/**
 * With Redis, every server instance shares one count, so a limit means the
 * same thing however many copies of the site are running. Without it (a
 * laptop, CI) each instance counts on its own.
 */
export const limitRequest = createGuard(
  redis
    ? withFallback(createRedisRateLimiter(upstashLimiter(redis)), memory, {
        onFallback: (cause) =>
          console.warn(
            `[limits] Redis unavailable, counting in memory. ${cause instanceof Error ? cause.message : String(cause)}`,
          ),
      })
    : memory,
);
