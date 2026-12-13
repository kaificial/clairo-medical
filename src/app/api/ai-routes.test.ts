import { simulateReadableStream, type LanguageModel } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { answerEvents, request, useEnv } from "@/test/routes";

// Restores the console spies even when an assertion fails partway.
afterEach(() => {
  vi.restoreAllMocks();
});

// Characterization tests: these pin what the AI routes do today, so a
// refactor of aiRoute, readJson or the route limits shows up as a diff here.

const provider = vi.hoisted(() => ({
  model: null as LanguageModel | null,
}));
vi.mock("@/lib/ai/providers", () => ({
  languageModel: (choice: { id: string }) => ({
    id: choice.id,
    model: provider.model,
  }),
}));

function says(text: string) {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "text-start", id: "t" },
          { type: "text-delta", id: "t", delta: text },
          { type: "text-end", id: "t" },
          {
            type: "finish",
            finishReason: { unified: "stop", raw: undefined },
            usage: {
              inputTokens: {
                total: 1,
                noCache: 1,
                cacheRead: undefined,
                cacheWrite: undefined,
              },
              outputTokens: { total: 1, text: 1, reasoning: undefined },
            },
          },
        ],
      }),
    }),
  });
}

const passage = {
  id: "p1#0",
  text: "ALT 90 IU/L (7-56) H",
  page: 1,
  endPage: 1,
  headings: ["RESULTS"],
  kind: "table" as const,
};

type RouteModule = { POST: (request: Request) => Promise<Response> };

interface AiRouteCase {
  name: string;
  path: string;
  load: () => Promise<RouteModule>;
  valid: unknown;
  shape: string;
  maxBytes: number;
  perMinute: number;
}

const ROUTES: AiRouteCase[] = [
  {
    name: "chat",
    path: "/api/chat",
    load: () => import("@/app/api/chat/route"),
    valid: { question: "What is high?", passages: [passage] },
    shape: "{ question, passages, history?, style? }",
    maxBytes: 512_000,
    perMinute: 20,
  },
  {
    name: "define",
    path: "/api/define",
    load: () => import("@/app/api/define/route"),
    valid: { term: "ALT", passages: [passage] },
    shape: "{ term, passages, mode?, style? }",
    maxBytes: 64_000,
    perMinute: 40,
  },
  {
    name: "simplify",
    path: "/api/simplify",
    load: () => import("@/app/api/simplify/route"),
    valid: { text: "ALT is high." },
    shape: "{ text, style? }",
    maxBytes: 16_000,
    perMinute: 40,
  },
  {
    name: "labs",
    path: "/api/labs",
    load: () => import("@/app/api/labs/route"),
    valid: { passages: [passage] },
    shape: "{ passages }",
    maxBytes: 256_000,
    perMinute: 6,
  },
  {
    name: "actions",
    path: "/api/actions",
    load: () => import("@/app/api/actions/route"),
    valid: { passages: [passage], reportDate: "2026-03-03" },
    shape: "{ passages, reportDate }",
    maxBytes: 256_000,
    perMinute: 6,
  },
  {
    name: "embed",
    path: "/api/embed",
    load: () => import("@/app/api/embed/route"),
    valid: { values: ["ALT 90 IU/L"] },
    shape:
      '{ values: string[], task?: "query" | "passage" } with at most 400000 characters in total',
    maxBytes: 1_200_000,
    perMinute: 10,
  },
];

/** A JSON object padded with spaces to exactly `bytes` bytes. */
function paddedJson(bytes: number): string {
  const body = '{"pad":""}';
  return body.slice(0, -1) + " ".repeat(bytes - body.length) + "}";
}

const SLOW_IMPORTS = { timeout: 20_000 };

describe.each(ROUTES)("POST $path", SLOW_IMPORTS, (route) => {
  beforeEach(() => {
    useEnv({ GOOGLE_GENERATIVE_AI_API_KEY: "test-key" });
    provider.model = says("ALT is high [p.1]");
  });

  it("answers 503 for a valid body when no provider key is set", async () => {
    useEnv();
    const { POST } = await route.load();
    const response = await POST(request(route.path, { body: route.valid }));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: "Cloud AI is not set up on this site.",
    });
  });

  // The key check happens inside the handler, after the body is read, so a
  // bad body still gets its 400 on a site with no key.
  it("answers 400, not 503, for a bad body when no provider key is set", async () => {
    useEnv();
    const { POST } = await route.load();
    const response = await POST(request(route.path, { body: "{nope" }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Expected a JSON body." });
  });

  it("answers 400 for a body that is not JSON", async () => {
    const { POST } = await route.load();
    const response = await POST(request(route.path, { body: "{nope" }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Expected a JSON body." });
  });

  it("answers 400 naming the expected shape when the body does not match", async () => {
    const { POST } = await route.load();
    const response = await POST(request(route.path, { body: {} }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: `Expected ${route.shape}.`,
    });
  });

  it("reads a body of exactly its byte cap", async () => {
    const { POST } = await route.load();
    const response = await POST(
      request(route.path, { body: paddedJson(route.maxBytes) }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: `Expected ${route.shape}.`,
    });
  });

  it("answers 413 for a body one byte over its cap", async () => {
    const { POST } = await route.load();
    const response = await POST(
      request(route.path, { body: paddedJson(route.maxBytes + 1) }),
    );

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({
      error: "That request is too large.",
    });
  });

  it("counts bad bodies against the per minute limit and then answers 429", async () => {
    const { POST } = await route.load();
    const send = (ip: string) =>
      POST(
        request(route.path, { body: "{nope", headers: { "x-real-ip": ip } }),
      );

    for (let i = 0; i < route.perMinute; i += 1) {
      expect((await send("198.51.100.1")).status).toBe(400);
    }
    const limited = await send("198.51.100.1");

    expect(limited.status).toBe(429);
    expect(limited.headers.get("ratelimit-limit")).toBe(
      String(route.perMinute),
    );
    expect(limited.headers.get("ratelimit-remaining")).toBe("0");
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThanOrEqual(
      1,
    );
    expect(await limited.json()).toEqual({
      error: expect.stringMatching(/^Too many requests\. Try again in \d+ /),
    });
    expect((await send("198.51.100.2")).status).toBe(400);
  });
});

describe("the daily budget", () => {
  it("is shared by the AI routes and not touched by account routes", async () => {
    useEnv();
    const { createGuard, createRateLimiter, DAILY_LIMIT, ROUTE_LIMITS } =
      await import("@/lib/guard");
    const limiter = vi.fn(createRateLimiter());
    const limitRequest = createGuard(limiter);

    const keys: Record<string, string[]> = {};
    for (const route of Object.keys(
      ROUTE_LIMITS,
    ) as (keyof typeof ROUTE_LIMITS)[]) {
      limiter.mockClear();
      await limitRequest(request(`/api/${route}`), route);
      keys[route] = limiter.mock.calls.map(([key]) => key);
      const daily = limiter.mock.calls.find(([key]) => key.startsWith("day:"));
      if (daily) expect(daily[1]).toBe(DAILY_LIMIT);
    }

    const ip = "203.0.113.7";
    expect(keys).toEqual({
      actions: [`actions:${ip}`, `day:${ip}`],
      chat: [`chat:${ip}`, `day:${ip}`],
      define: [`define:${ip}`, `day:${ip}`],
      embed: [`embed:${ip}`, `day:${ip}`],
      labs: [`labs:${ip}`, `day:${ip}`],
      simplify: [`simplify:${ip}`, `day:${ip}`],
      save: [`save:${ip}`],
      library: [`library:${ip}`],
      feedback: [`feedback:${ip}`],
      session: [`session:${ip}`],
    });
  });
});

describe("streamed AI routes on success", SLOW_IMPORTS, () => {
  beforeEach(() => {
    useEnv({ GOOGLE_GENERATIVE_AI_API_KEY: "test-key" });
    provider.model = says("ALT is high [p.1]");
  });

  it.each(
    ROUTES.filter(
      (route) => !["labs", "embed", "actions"].includes(route.name),
    ),
  )(
    "$path streams NDJSON with no-store and no answer id without a database",
    async (route) => {
      const { POST } = await route.load();
      const response = await POST(request(route.path, { body: route.valid }));

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("application/x-ndjson");
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("x-answer-cache")).toBe("off");
      expect(response.headers.has("x-answer-id")).toBe(false);
      expect(await answerEvents(response)).toEqual([
        { type: "delta", text: "ALT is high [p.1]" },
      ]);
    },
  );
});

describe("POST /api/labs when the provider fails", SLOW_IMPORTS, () => {
  beforeEach(() => {
    useEnv({ GOOGLE_GENERATIVE_AI_API_KEY: "test-key" });
  });

  it("turns a provider rate limit into a 429 with the reader's wording", async () => {
    provider.model = new MockLanguageModelV4({
      doGenerate: async () => {
        throw Object.assign(new Error("Too many requests"), {
          statusCode: 429,
        });
      },
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { POST } = await import("@/app/api/labs/route");
    const response = await POST(
      request("/api/labs", { body: { passages: [passage] } }),
    );

    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({
      error:
        "The AI provider is rate limiting requests. Wait a moment and try again.",
    });
    expect(error).toHaveBeenCalledWith(
      expect.stringMatching(/^\[labs\] request failed\. .*status 429/),
    );
  });

  it("turns an unrecognised provider error into a vague 502", async () => {
    provider.model = new MockLanguageModelV4({
      doGenerate: async () => {
        throw new Error("socket hang up");
      },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { POST } = await import("@/app/api/labs/route");
    const response = await POST(
      request("/api/labs", { body: { passages: [passage] } }),
    );

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: "The AI provider could not complete this request. Try again.",
    });
  });
});
