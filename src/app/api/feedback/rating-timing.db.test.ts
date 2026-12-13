import { simulateReadableStream, type LanguageModel } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it, vi } from "vitest";

import { request, useEnv } from "@/test/routes";

const provider = vi.hoisted(() => ({
  model: null as LanguageModel | null,
}));
vi.mock("@/lib/ai/providers", () => ({
  languageModel: (choice: { id: string }) => ({
    id: choice.id,
    model: provider.model,
  }),
}));

/** An answer that takes a while to finish, like a real one. */
function slowAnswer() {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        initialDelayInMs: 0,
        chunkDelayInMs: 100,
        chunks: [
          { type: "text-start", id: "t" },
          { type: "text-delta", id: "t", delta: "ALT is " },
          { type: "text-delta", id: "t", delta: "high [p.1]" },
          { type: "text-end", id: "t" },
          {
            type: "finish",
            finishReason: { unified: "stop", raw: undefined },
            usage: {
              inputTokens: {
                total: 40,
                noCache: 40,
                cacheRead: undefined,
                cacheWrite: undefined,
              },
              outputTokens: { total: 8, text: 8, reasoning: undefined },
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

async function ledgerRow(id: string) {
  const { database } = await import("@/lib/db/client");
  const { aiCall } = await import("@/lib/db/schema");
  const { eq } = await import("drizzle-orm");
  const [row] = await (
    await database()
  )
    .select()
    .from(aiCall)
    .where(eq(aiCall.id, id));
  return row;
}

describe("rating an answer", () => {
  it("works the moment the answer starts, before it has finished", async () => {
    useEnv({
      GOOGLE_GENERATIVE_AI_API_KEY: "test-key",
      DATABASE_URL: "pglite:memory",
    });
    provider.model = slowAnswer();
    const chat = await import("@/app/api/chat/route");
    const feedback = await import("./route");

    const answer = await chat.POST(
      request("/api/chat", {
        body: { question: "What is high?", passages: [passage] },
      }),
    );
    const answerId = answer.headers.get("x-answer-id");
    expect(answerId).toBeTruthy();

    // The answer is still streaming at this point.
    const rated = await feedback.POST(
      request("/api/feedback", { body: { answerId, rating: "up" } }),
    );
    expect(rated.status).toBe(204);

    // Once the answer finishes, the same row is filled in, not duplicated.
    await answer.text();
    let row = await ledgerRow(answerId ?? "");
    for (
      let attempt = 0;
      attempt < 40 && row?.outcome === "pending";
      attempt += 1
    ) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      row = await ledgerRow(answerId ?? "");
    }
    expect(row).toMatchObject({
      route: "chat",
      outcome: "ok",
      model: "google/gemini-3.5-flash-lite",
      inputTokens: 40,
      outputTokens: 8,
    });
    expect(row?.firstWordMs).toBeGreaterThanOrEqual(0);
    expect(row?.firstWordMs).toBeLessThanOrEqual(row?.latencyMs ?? 0);
  });
});
