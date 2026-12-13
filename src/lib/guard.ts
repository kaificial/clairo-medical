import { ipAddress } from "@vercel/functions";
import type { z } from "zod";

import { withTimeout } from "./timeout";

const MINUTE = 60_000;

export interface RateLimitRule {
  limit: number;
  windowMs: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
}

export type RateLimiter = (
  key: string,
  rule: RateLimitRule,
) => RateLimitDecision | Promise<RateLimitDecision>;

/**
 * Every AI route spends our provider quota, so each gets its own per minute
 * limit and all of them share one daily budget per caller. Definitions are
 * quick and frequent; lab extraction is the expensive one.
 */
export const ROUTE_LIMITS = {
  actions: { limit: 6, windowMs: MINUTE },
  chat: { limit: 20, windowMs: MINUTE },
  define: { limit: 40, windowMs: MINUTE },
  embed: { limit: 10, windowMs: MINUTE },
  labs: { limit: 6, windowMs: MINUTE },
  simplify: { limit: 40, windowMs: MINUTE },
  // Account routes cost a database query, not a model call, so they have a
  // per minute limit but don't touch the daily AI budget.
  save: { limit: 10, windowMs: MINUTE },
  library: { limit: 60, windowMs: MINUTE },
  feedback: { limit: 30, windowMs: MINUTE },
  // Looking up a session cookie costs a database query, so it is limited per
  // address before it happens. Generous, because several signed-in readers
  // can share one office address.
  session: { limit: 240, windowMs: MINUTE },
} as const satisfies Record<string, RateLimitRule>;

const SPENDS_AI_BUDGET: ReadonlySet<LimitedRoute> = new Set([
  "actions",
  "chat",
  "define",
  "embed",
  "labs",
  "simplify",
]);

export const DAILY_LIMIT: RateLimitRule = {
  limit: 400,
  windowMs: 24 * 60 * MINUTE,
};

/**
 * Someone signed in is one known person rather than an address many people
 * might share, so they get a larger daily budget.
 */
export const DAILY_LIMIT_USER: RateLimitRule = {
  limit: 1_000,
  windowMs: 24 * 60 * MINUTE,
};

export type LimitedRoute = keyof typeof ROUTE_LIMITS;

/**
 * Simple fixed window counters kept in memory. Each server instance counts on
 * its own, so with several instances this limits abuse per instance rather than
 * globally. Used on a laptop, in tests, and whenever Redis can't be reached.
 */
export function createRateLimiter({
  now = Date.now,
  maxKeys = 10_000,
}: { now?: () => number; maxKeys?: number } = {}): (
  key: string,
  rule: RateLimitRule,
) => RateLimitDecision {
  const windows = new Map<string, { count: number; resetAt: number }>();

  function makeRoom(time: number) {
    for (const [key, window] of windows) {
      if (window.resetAt <= time) windows.delete(key);
    }
    while (windows.size >= maxKeys) {
      const oldest = windows.keys().next();
      if (oldest.done) break;
      windows.delete(oldest.value);
    }
  }

  return (key, { limit, windowMs }) => {
    const time = now();
    let window = windows.get(key);

    if (!window || window.resetAt <= time) {
      if (!window && windows.size >= maxKeys) makeRoom(time);
      window = { count: 0, resetAt: time + windowMs };
      windows.set(key, window);
    }

    window.count += 1;
    return {
      allowed: window.count <= limit,
      limit,
      remaining: Math.max(0, limit - window.count),
      resetAt: window.resetAt,
    };
  };
}

/**
 * Asks `primary` (Redis) first. If it throws or takes longer than `timeoutMs`,
 * `backup` (memory) counts the request instead. A shared store that is down
 * should make limits a little looser for a while, never take the site down
 * with it.
 */
export function withFallback(
  primary: RateLimiter,
  backup: RateLimiter,
  {
    timeoutMs = 1_500,
    onFallback = () => {},
  }: { timeoutMs?: number; onFallback?: (cause: unknown) => void } = {},
): RateLimiter {
  return async (key, rule) => {
    try {
      return await withTimeout(primary(key, rule), timeoutMs);
    } catch (cause) {
      onFallback(cause);
      return backup(key, rule);
    }
  };
}

/**
 * The caller's address, for per address limits. This trusts Vercel, which
 * sets x-real-ip itself and overwrites whatever the caller sent. Off Vercel
 * (local development, tests) the header may be missing, and every caller
 * shares one "unknown" limit. Forwarded-for headers are never read, since a
 * caller can write anything there.
 */
export function clientAddress(request: Request): string {
  return ipAddress(request)?.trim() || "unknown";
}

/**
 * True when a request came from a page on this same site. Browsers always send
 * Origin with a POST or DELETE, so a missing one means a script, not our page.
 * This is what stops another website from making a signed-in reader's
 * browser delete their reports.
 */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;

  const host = request.headers.get("host") ?? new URL(request.url).host;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function jsonError(
  message: string,
  status: number,
  headers?: HeadersInit,
): Response {
  return Response.json({ error: message }, { status, headers });
}

function plural(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

function tooMany(decision: RateLimitDecision, now: number): Response {
  const seconds = Math.max(1, Math.ceil((decision.resetAt - now) / 1000));
  const wait =
    seconds < 120
      ? plural(seconds, "second")
      : seconds < 7200
        ? plural(Math.ceil(seconds / 60), "minute")
        : plural(Math.ceil(seconds / 3600), "hour");

  return jsonError(`Too many requests. Try again in ${wait}.`, 429, {
    "retry-after": String(seconds),
    "ratelimit-limit": String(decision.limit),
    "ratelimit-remaining": "0",
  });
}

/**
 * Returns a ready to send 429 when the caller is over a limit, or null to let
 * the request through. A signed-in reader is counted by their account, so
 * switching networks doesn't reset their budget and a shared office address
 * doesn't eat into it.
 */
export function createGuard(
  limiter: RateLimiter = createRateLimiter(),
  now: () => number = Date.now,
) {
  return async function limitRequest(
    request: Request,
    route: LimitedRoute,
    userId?: string | null,
  ): Promise<Response | null> {
    const caller = userId ? `user:${userId}` : clientAddress(request);
    const checks: [string, RateLimitRule][] = [
      [`${route}:${caller}`, ROUTE_LIMITS[route]],
    ];
    if (SPENDS_AI_BUDGET.has(route)) {
      checks.push([`day:${caller}`, userId ? DAILY_LIMIT_USER : DAILY_LIMIT]);
    }

    for (const [key, rule] of checks) {
      const decision = await limiter(key, rule);
      if (!decision.allowed) return tooMany(decision, now());
    }
    return null;
  };
}

type ReadResult<T> = { ok: true; data: T } | { ok: false; response: Response };

/**
 * Reads the body a piece at a time and gives up as soon as it passes
 * `maxBytes`. Checking the content-length header alone isn't enough, because a
 * sender can leave it out and stream as much as the platform allows.
 */
async function readCapped(
  request: Request,
  maxBytes: number,
): Promise<string | "too large"> {
  if (!request.body) return "";

  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return "too large";
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

/**
 * Reads, size checks, parses and validates the body before anything reaches the
 * provider. A bad request should cost us nothing.
 */
export async function readJson<T>(
  request: Request,
  schema: z.ZodType<T>,
  {
    maxBytes,
    shape,
  }: {
    maxBytes: number;
    /**
     * Goes into the 400 message, so whoever sent a bad request can see what we
     * expected.
     */
    shape: string;
  },
): Promise<ReadResult<T>> {
  const tooLarge = {
    ok: false,
    response: jsonError("That request is too large.", 413),
  } as const;
  const malformed = {
    ok: false,
    response: jsonError("Expected a JSON body.", 400),
  } as const;

  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) return tooLarge;

  let text: string;
  try {
    const body = await readCapped(request, maxBytes);
    if (body === "too large") return tooLarge;
    text = body;
  } catch {
    return malformed;
  }

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return malformed;
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, response: jsonError(`Expected ${shape}.`, 400) };
  }
  return { ok: true, data: parsed.data };
}
