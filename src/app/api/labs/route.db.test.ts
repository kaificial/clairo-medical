import type { LanguageModel } from "ai";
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

const passage = {
  id: "p2#1",
  text: "Serum lactate was elevated at 6.1.",
  page: 2,
  endPage: 2,
  headings: ["COURSE"],
  kind: "prose" as const,
};

/** The usage record is written after the response, so wait for it. */
async function ledgerRows() {
  const { database } = await import("@/lib/db/client");
  const { aiCall } = await import("@/lib/db/schema");
  const db = await database();
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const rows = await db.select().from(aiCall);
    if (rows.length > 0) return rows;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return [];
}

describe("POST /api/labs", () => {
  it("records the tokens lab extraction used, which the daily budget counts", async () => {
    useEnv({
      GOOGLE_GENERATIVE_AI_API_KEY: "test-key",
      DATABASE_URL: "pglite:memory",
    });
    provider.model = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [
          {
            type: "text",
            text: JSON.stringify({
              results: [
                {
                  name: "Serum lactate",
                  value: "6.1",
                  unit: null,
                  referenceRange: null,
                  flag: null,
                  date: null,
                  page: 2,
                },
              ],
            }),
          },
        ],
        finishReason: { unified: "stop", raw: undefined },
        usage: {
          inputTokens: {
            total: 120,
            noCache: 120,
            cacheRead: undefined,
            cacheWrite: undefined,
          },
          outputTokens: { total: 30, text: 30, reasoning: undefined },
        },
        warnings: [],
      }),
    });

    const { POST } = await import("./route");
    const response = await POST(
      request("/api/labs", { body: { passages: [passage] } }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      rows: [expect.objectContaining({ name: "Serum lactate", value: 6.1 })],
      discarded: 0,
    });
    expect(await ledgerRows()).toEqual([
      expect.objectContaining({
        route: "labs",
        model: "google/gemini-3.7-flash",
        promptVersion: "labs-2",
        inputTokens: 120,
        outputTokens: 30,
        outcome: "ok",
      }),
    ]);
  });
});
