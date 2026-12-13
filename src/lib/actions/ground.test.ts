import { describe, expect, it } from "vitest";

import { groundModelActions, type ModelActionItem } from "./ground";

const PASSAGES = [
  {
    text: "IMPRESSION: Recommend follow-up CT in 6 to 12 months.",
    page: 2,
    endPage: 2,
  },
  {
    text: "DISCHARGE MEDICATIONS: Stop lisinopril. Start losartan 50 mg daily.",
    page: 3,
    endPage: 3,
  },
];

function item(overrides: Partial<ModelActionItem> = {}): ModelActionItem {
  return {
    kind: "follow-up",
    action: "Get a follow-up CT scan",
    quote: "Recommend follow-up CT in 6 to 12 months.",
    page: 2,
    timingText: "in 6 to 12 months",
    drug: null,
    change: null,
    ...overrides,
  };
}

describe("groundModelActions", () => {
  it("keeps a real item and works out its due window in code", () => {
    const { items, discarded } = groundModelActions(
      [item()],
      PASSAGES,
      "2026-03-03",
    );
    expect(discarded).toBe(0);
    expect(items[0]).toMatchObject({
      kind: "follow-up",
      page: 2,
      due: { from: "2026-09-03", to: "2027-03-03" },
      source: "model",
      urgent: false,
    });
  });

  it("matches across curly quotes, dashes and spacing", () => {
    const { items } = groundModelActions(
      [item({ quote: "Recommend  follow‑up CT in 6 to 12 months." })],
      PASSAGES,
      null,
    );
    expect(items).toHaveLength(1);
    expect(items[0]?.due).toBeNull();
  });

  it.each([
    [
      "a quote the report never says",
      { quote: "Recommend MRI of the brain in 3 months." },
    ],
    ["the right quote on the wrong page", { page: 3 }],
    ["a timing that is not in the quote", { timingText: "in 3 months" }],
    ["a quote too short to prove anything", { quote: "follow-up" }],
  ])("drops %s", (_label, overrides) => {
    expect(
      groundModelActions([item(overrides)], PASSAGES, "2026-03-03"),
    ).toEqual({ items: [], discarded: 1 });
  });

  it("keeps a medication change only with its drug inside the quote", () => {
    const start = item({
      kind: "medication",
      action: "Start losartan",
      quote: "Start losartan 50 mg daily.",
      page: 3,
      timingText: null,
      drug: "losartan",
      change: "start",
    });
    const invented = { ...start, drug: "metoprolol" };
    const noChange = { ...start, change: null };

    const result = groundModelActions(
      [start, invented, noChange],
      PASSAGES,
      "2026-03-03",
    );
    expect(result.discarded).toBe(2);
    expect(result.items).toEqual([
      expect.objectContaining({ drug: "losartan", change: "start", due: null }),
    ]);
  });

  it("lists the same item once", () => {
    expect(
      groundModelActions([item(), item()], PASSAGES, null).items,
    ).toHaveLength(1);
  });
});
