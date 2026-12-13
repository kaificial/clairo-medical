import { describe, expect, it, vi } from "vitest";

import { createRedisRateLimiter } from "./rate-limit";

describe("createRedisRateLimiter", () => {
  it("builds one limiter per rule and maps its answer", async () => {
    const limit = vi.fn(async () => ({
      success: false,
      limit: 2,
      remaining: 0,
      reset: 1234,
    }));
    const make = vi.fn(() => ({ limit }));
    const limiter = createRedisRateLimiter(make);

    const decision = await limiter("chat:1.1.1.1", {
      limit: 2,
      windowMs: 60_000,
    });
    await limiter("chat:2.2.2.2", { limit: 2, windowMs: 60_000 });
    await limiter("day:2.2.2.2", { limit: 400, windowMs: 86_400_000 });

    expect(decision).toEqual({
      allowed: false,
      limit: 2,
      remaining: 0,
      resetAt: 1234,
    });
    expect(make).toHaveBeenCalledTimes(2);
    expect(limit).toHaveBeenCalledWith("chat:2.2.2.2");
  });
});
