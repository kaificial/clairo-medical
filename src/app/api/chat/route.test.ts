import { simulateReadableStream, type LanguageModel } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { answerEvents, request, useEnv } from "@/test/routes";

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

/** `turns` finished question and answer pairs, as the chat panel sends them. */
function history(turns: number) {
  return Array.from({ length: turns }, (_, index) => [
    { role: "user" as const, content: `Question ${index + 1}` },
    { role: "assistant" as const, content: `Answer ${index + 1} [p.1]` },
  ]).flat();
}

// Tests here load the route and its AI and auth libraries afresh. Under
// coverage, with every file running at once, that can pass 5 seconds.
const SLOW_IMPORTS = { timeout: 20_000 };

describe("POST /api/chat", SLOW_IMPORTS, () => {
  beforeEach(() => {
    useEnv({ GOOGLE_GENERATIVE_AI_API_KEY: "test-key" });
    provider.model = says("ALT is high [p.1]");
  });

  it("answers from the passages it was sent", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      request("/api/chat", {
        body: { question: "What is high?", passages: [passage] },
      }),
    );

    expect(response.status).toBe(200);
    expect(await answerEvents(response)).toEqual([
      { type: "delta", text: "ALT is high [p.1]" },
    ]);
  });

  it("puts the passages in the newest question, not the instructions", async () => {
    const { POST } = await import("./route");
    await POST(
      request("/api/chat", {
        body: {
          question: "What is high?",
          passages: [passage],
          history: history(1),
        },
      }),
    );

    const [call] = (provider.model as MockLanguageModelV4).doStreamCalls;
    const prompt = JSON.stringify(call?.prompt);
    expect(prompt).toContain("ALT 90 IU/L");
    expect(prompt).toContain("Question 1");
  });

  it("accepts up to 20 earlier messages (10 turns)", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      request("/api/chat", {
        body: {
          question: "And now?",
          passages: [passage],
          history: history(10),
        },
      }),
    );

    expect(response.status).toBe(200);
  });

  // The chat panel trims its history to this cap (chat-history.ts). This
  // pins down the server side of that agreement.
  it("refuses more than 20 earlier messages", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      request("/api/chat", {
        body: {
          question: "And now?",
          passages: [passage],
          history: history(11),
        },
      }),
    );

    expect(response.status).toBe(400);
  });
});
