import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import {
  clientAddress,
  createGuard,
  createRateLimiter,
  DAILY_LIMIT,
  DAILY_LIMIT_USER,
  isSameOrigin,
  readJson,
  ROUTE_LIMITS,
  withFallback,
} from "./guard";

function request(ip: string, body?: string, headers: HeadersInit = {}) {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "x-real-ip": ip, ...headers },
    body,
  });
}

describe("createRateLimiter", () => {
  it("allows up to the limit in a window, then resets", () => {
    let time = 0;
    const limiter = createRateLimiter({ now: () => time });
    const rule = { limit: 2, windowMs: 1000 };

    expect(limiter("a", rule).allowed).toBe(true);
    expect(limiter("a", rule)).toMatchObject({
      allowed: true,
      remaining: 0,
    });
    expect(limiter("a", rule).allowed).toBe(false);
    expect(limiter("b", rule).allowed).toBe(true);

    time = 1000;
    expect(limiter("a", rule).allowed).toBe(true);
  });

  it("stays within its key budget", () => {
    const limiter = createRateLimiter({ now: () => 0, maxKeys: 2 });
    const rule = { limit: 1, windowMs: 1000 };
    limiter("a", rule);
    limiter("b", rule);
    limiter("c", rule);
    expect(limiter("a", rule).allowed).toBe(true);
  });
});

describe("clientAddress", () => {
  it("uses the address the platform set", () => {
    expect(clientAddress(request("2.2.2.2"))).toBe("2.2.2.2");
  });

  it("never trusts a forwarded-for header the caller wrote", () => {
    const spoofed = new Request("http://localhost/api/chat", {
      headers: { "x-forwarded-for": "1.1.1.1, 10.0.0.1" },
    });
    expect(clientAddress(spoofed)).toBe("unknown");
    expect(clientAddress(new Request("http://localhost"))).toBe("unknown");
  });
});

describe("createGuard", () => {
  it("answers 429 with a retry hint once a caller exceeds a route's limit", async () => {
    const limit = createGuard(createRateLimiter({ now: () => 0 }), () => 0);

    for (let i = 0; i < ROUTE_LIMITS.labs.limit; i += 1) {
      expect(await limit(request("3.3.3.3"), "labs")).toBeNull();
    }

    const refused = await limit(request("3.3.3.3"), "labs");
    expect(refused?.status).toBe(429);
    expect(refused?.headers.get("retry-after")).toBe("60");
    expect(await refused?.json()).toEqual({
      error: "Too many requests. Try again in 60 seconds.",
    });

    expect(await limit(request("4.4.4.4"), "labs")).toBeNull();
    expect(await limit(request("3.3.3.3"), "chat")).toBeNull();
  });

  it("shares one daily budget across routes", async () => {
    let time = 0;
    const limit = createGuard(
      createRateLimiter({ now: () => time }),
      () => time,
    );

    for (let i = 0; i < DAILY_LIMIT.limit; i += 1) {
      time = i * 60_000;
      expect(await limit(request("5.5.5.5"), "define")).toBeNull();
    }

    time += 60_000;
    expect((await limit(request("5.5.5.5"), "chat"))?.status).toBe(429);
  });

  it("counts a signed-in reader by account, with a larger daily budget", async () => {
    let time = 0;
    const limit = createGuard(
      createRateLimiter({ now: () => time }),
      () => time,
    );

    for (let i = 0; i < DAILY_LIMIT.limit; i += 1) {
      time = i * 60_000;
      // A different address each time: the account is what is counted.
      expect(await limit(request(`9.9.${i}.1`), "define", "u1")).toBeNull();
    }
    time += 60_000;
    expect(await limit(request("9.9.9.9"), "chat", "u1")).toBeNull();

    for (let i = DAILY_LIMIT.limit + 1; i < DAILY_LIMIT_USER.limit; i += 1) {
      time = i * 60_000;
      await limit(request("9.9.9.9"), "define", "u1");
    }
    time += 60_000;
    expect((await limit(request("9.9.9.9"), "chat", "u1"))?.status).toBe(429);
    expect(await limit(request("9.9.9.9"), "chat")).toBeNull();
  });
});

describe("withFallback", () => {
  const rule = { limit: 1, windowMs: 1000 };

  it("uses the primary limiter while it answers", async () => {
    const backup = vi.fn(createRateLimiter({ now: () => 0 }));
    const limiter = withFallback(
      async () => ({ allowed: false, limit: 1, remaining: 0, resetAt: 5 }),
      backup,
    );

    expect((await limiter("a", rule)).allowed).toBe(false);
    expect(backup).not.toHaveBeenCalled();
  });

  it("counts in memory when the primary throws", async () => {
    const onFallback = vi.fn();
    const limiter = withFallback(
      () => Promise.reject(new Error("redis is down")),
      createRateLimiter({ now: () => 0 }),
      { onFallback },
    );

    expect((await limiter("a", rule)).allowed).toBe(true);
    expect((await limiter("a", rule)).allowed).toBe(false);
    expect(onFallback).toHaveBeenCalledTimes(2);
  });

  it("counts in memory when the primary is too slow", async () => {
    const limiter = withFallback(
      () => new Promise(() => {}),
      createRateLimiter({ now: () => 0 }),
      { timeoutMs: 10 },
    );

    expect((await limiter("a", rule)).allowed).toBe(true);
  });
});

describe("readJson", () => {
  const schema = z.object({ question: z.string().max(5) });
  const options = { maxBytes: 64, shape: "{ question }" };

  it("returns the validated body", async () => {
    const result = await readJson(
      request("1.1.1.1", JSON.stringify({ question: "hi" })),
      schema,
      options,
    );
    expect(result).toEqual({ ok: true, data: { question: "hi" } });
  });

  it("refuses oversized, malformed and mis-shaped bodies", async () => {
    const statuses = await Promise.all(
      [
        request("1.1.1.1", JSON.stringify({ question: "x".repeat(100) })),
        request("1.1.1.1", "{"),
        request("1.1.1.1", JSON.stringify({ question: "too long" })),
      ].map(async (input) => {
        const result = await readJson(input, schema, options);
        return result.ok ? 200 : result.response.status;
      }),
    );

    expect(statuses).toEqual([413, 400, 400]);
  });

  it("stops reading a body that hides its size and keeps going", async () => {
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new TextEncoder().encode("x".repeat(32)));
      },
    });
    const input = new Request("http://localhost/api/chat", {
      method: "POST",
      body: endless,
      duplex: "half",
    } as RequestInit);

    const result = await readJson(input, schema, options);

    expect(result.ok ? 200 : result.response.status).toBe(413);
    expect(pulled).toBeLessThan(10);
  });
});

describe("isSameOrigin", () => {
  function from(origin: string | null) {
    return new Request("https://clairo.example/api/reports", {
      method: "DELETE",
      headers: {
        host: "clairo.example",
        ...(origin !== null && { origin }),
      },
    });
  }

  it("accepts this site and refuses anything else", () => {
    expect(isSameOrigin(from("https://clairo.example"))).toBe(true);
    expect(isSameOrigin(from("https://evil.example"))).toBe(false);
    expect(isSameOrigin(from("https://clairo.example.evil.example"))).toBe(
      false,
    );
    expect(isSameOrigin(from(null))).toBe(false);
    expect(isSameOrigin(from("not a url"))).toBe(false);
  });
});

describe("account routes", () => {
  it("have their own limit and leave the AI budget alone", async () => {
    const limit = createGuard(createRateLimiter({ now: () => 0 }), () => 0);

    for (let i = 0; i < ROUTE_LIMITS.library.limit; i += 1) {
      expect(await limit(request("6.6.6.6"), "library", "u2")).toBeNull();
    }
    expect((await limit(request("6.6.6.6"), "library", "u2"))?.status).toBe(
      429,
    );
    // None of that counted towards the daily AI budget.
    expect(await limit(request("6.6.6.6"), "chat", "u2")).toBeNull();
  });
});
