import { simulateReadableStream, type LanguageModel } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { answerEvents, request, useEnv } from "@/test/routes";

// The route code builds real provider clients. Swap in a scripted model so
// no test ever reaches Google or AWS.
const provider = vi.hoisted(() => ({
  model: null as LanguageModel | null,
}));
vi.mock("@/lib/ai/providers", () => ({
  languageModel: (choice: { id: string }) => ({
    id: choice.id,
    model: provider.model,
  }),
}));

const usage = {
  inputTokens: {
    total: 10,
    noCache: 10,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

function says(...words: string[]): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "text-start", id: "t" },
          ...words.map((delta) => ({
            type: "text-delta" as const,
            id: "t",
            delta,
          })),
          { type: "text-end", id: "t" },
          {
            type: "finish",
            finishReason: { unified: "stop", raw: undefined },
            usage,
          },
        ],
      }),
    }),
  });
}

function refuses(error: unknown): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    doStream: async () => {
      throw error;
    },
  });
}

/** A route shaped like /api/simplify, built with the shared wrapper. */
async function simplifyRoute() {
  const { aiRoute, streamPrompt } = await import("./server");
  const { buildSimplifyPrompt } = await import("./prompt");
  return aiRoute({
    route: "simplify",
    maxBytes: 1_000,
    shape: "{ text }",
    schema: z.object({ text: z.string().min(1).max(200) }),
    handle: ({ text }) => streamPrompt(buildSimplifyPrompt(text)),
  });
}

// Tests here load the route and its AI and auth libraries afresh. Under
// coverage, with every file running at once, that can pass 5 seconds.
const SLOW_IMPORTS = { timeout: 20_000 };

beforeEach(() => {
  provider.model = null;
});

describe("aiRoute without a configured provider", SLOW_IMPORTS, () => {
  beforeEach(() => useEnv());

  it("answers 503, which tells the browser to hide the feature", async () => {
    const POST = await simplifyRoute();
    const response = await POST(
      request("/api/simplify", { body: { text: "Hi" } }),
    );

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      error: "Cloud AI is not set up on this site.",
    });
  });
});

describe("aiRoute with a model", SLOW_IMPORTS, () => {
  beforeEach(() => {
    useEnv({ GOOGLE_GENERATIVE_AI_API_KEY: "test-key" });
    provider.model = says("Plain ", "words [p.1]");
  });

  it("streams the answer as NDJSON delta events", async () => {
    const POST = await simplifyRoute();
    const response = await POST(
      request("/api/simplify", { body: { text: "Hepatic steatosis" } }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/x-ndjson");
    expect(response.headers.get("cache-control")).toBe("no-store");
    // No Redis in tests, so no cache, and no database, so nothing to rate.
    expect(response.headers.get("x-answer-cache")).toBe("off");
    expect(response.headers.get("x-answer-id")).toBeNull();
    expect(await answerEvents(response)).toEqual([
      { type: "delta", text: "Plain " },
      { type: "delta", text: "words [p.1]" },
    ]);
  });

  it("caches an exact definition in memory when there is no Redis", async () => {
    const { POST } = await import("@/app/api/define/route");
    const ask = () =>
      POST(
        request("/api/define", {
          body: { term: "Steatosis", passages: [], mode: "exact" },
        }),
      );

    const first = await ask();
    expect(first.headers.get("x-answer-cache")).toBe("miss");
    expect(await answerEvents(first)).toHaveLength(2);

    provider.model = refuses(new Error("should not be asked again"));
    const second = await ask();
    expect(second.headers.get("x-answer-cache")).toBe("hit");
    expect(await answerEvents(second)).toEqual([
      { type: "delta", text: "Plain words [p.1]" },
    ]);
  });

  it("turns a provider failure into an error event the reader can see", async () => {
    provider.model = refuses(
      Object.assign(new Error("Too Many Requests"), { statusCode: 429 }),
    );
    const POST = await simplifyRoute();
    const response = await POST(
      request("/api/simplify", { body: { text: "Hepatic steatosis" } }),
    );

    expect(await answerEvents(response)).toEqual([
      {
        type: "error",
        message: expect.stringContaining("rate limiting"),
      },
    ]);
  });

  it("refuses a body that is not JSON", async () => {
    const POST = await simplifyRoute();
    const response = await POST(request("/api/simplify", { body: "{nope" }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Expected a JSON body." });
    expect(provider.model).toBeInstanceOf(MockLanguageModelV4);
    expect((provider.model as MockLanguageModelV4).doStreamCalls).toHaveLength(
      0,
    );
  });

  it("refuses a body that does not match the schema, naming the shape", async () => {
    const POST = await simplifyRoute();
    const response = await POST(
      request("/api/simplify", { body: { text: "" } }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Expected { text }." });
  });

  it("refuses a body over the size cap before reading it", async () => {
    const POST = await simplifyRoute();
    const response = await POST(
      request("/api/simplify", { body: { text: "x".repeat(2_000) } }),
    );

    expect(response.status).toBe(413);
  });

  it("rate limits per caller, and counts requests before checking the body", async () => {
    const POST = await simplifyRoute();
    // simplify allows 40 a minute. Bad bodies still count, so a flood of
    // junk can't slip past the limit.
    for (let i = 0; i < 40; i += 1) {
      const response = await POST(request("/api/simplify", { body: "{nope" }));
      expect(response.status).toBe(400);
    }

    const limited = await POST(
      request("/api/simplify", { body: { text: "Hi" } }),
    );
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);

    const otherCaller = await POST(
      request("/api/simplify", {
        body: { text: "Hi" },
        headers: { "x-real-ip": "198.51.100.9" },
      }),
    );
    expect(otherCaller.status).toBe(200);
  });
});
