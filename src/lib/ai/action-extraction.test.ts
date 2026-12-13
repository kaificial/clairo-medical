import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it, vi } from "vitest";

import type { Chunk } from "@/lib/pdf";

import { extractActions } from "./action-extraction";

const passages: Chunk[] = [
  {
    id: "p2#1",
    text: "IMPRESSION: Recommend follow-up CT in 6 to 12 months. Stop lisinopril.",
    page: 2,
    endPage: 2,
    headings: ["IMPRESSION"],
    kind: "prose",
  },
];

function modelReturning(items: unknown[]) {
  const calls: unknown[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      calls.push(options.prompt);
      return {
        content: [{ type: "text", text: JSON.stringify({ items }) }],
        finishReason: { unified: "stop", raw: undefined },
        usage: {
          inputTokens: {
            total: 10,
            noCache: 10,
            cacheRead: undefined,
            cacheWrite: undefined,
          },
          outputTokens: { total: 20, text: 20, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
  return { model, calls };
}

const followUp = {
  kind: "follow-up",
  action: "Get a follow-up CT scan",
  quote: "Recommend follow-up CT in 6 to 12 months.",
  page: 2,
  timingText: "in 6 to 12 months",
  drug: null,
  change: null,
};

describe("extractActions", () => {
  it("keeps grounded items, drops invented ones and dates them in code", async () => {
    const { model } = modelReturning([
      followUp,
      {
        kind: "medication",
        action: "Stop lisinopril",
        quote: "Stop lisinopril.",
        page: 2,
        timingText: null,
        drug: "lisinopril",
        change: "stop",
      },
      { ...followUp, quote: "Recommend a PET scan in 2 weeks." },
    ]);
    const onUsage = vi.fn();

    const result = await extractActions({
      model,
      passages,
      reportDate: "2026-03-03",
      onUsage,
    });

    expect(result.discarded).toBe(1);
    expect(result.items).toEqual([
      expect.objectContaining({
        kind: "follow-up",
        due: { from: "2026-09-03", to: "2027-03-03" },
        source: "model",
      }),
      expect.objectContaining({
        kind: "medication",
        drug: "lisinopril",
        change: "stop",
        due: null,
      }),
    ]);
    expect(onUsage).toHaveBeenCalledWith({ inputTokens: 10, outputTokens: 20 });
  });

  it("asks nothing when there are no passages", async () => {
    const { model, calls } = modelReturning([followUp]);
    expect(
      await extractActions({ model, passages: [], reportDate: null }),
    ).toEqual({ items: [], discarded: 0 });
    expect(calls).toHaveLength(0);
  });

  it("leaves the due date empty without a report date", async () => {
    const { model } = modelReturning([followUp]);
    const { items } = await extractActions({
      model,
      passages,
      reportDate: null,
    });
    expect(items[0]?.due).toBeNull();
    expect(items[0]?.timingText).toBe("in 6 to 12 months");
  });
});
