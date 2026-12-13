import { describe, expect, it } from "vitest";

import { mergeActions } from "./merge";
import type { ActionItem } from "./types";

function item(overrides: Partial<ActionItem>): ActionItem {
  return {
    kind: "follow-up",
    action: "Follow-up CT",
    quote: "Recommend follow-up CT in 6 months.",
    page: 1,
    timingText: null,
    due: null,
    drug: null,
    change: null,
    urgent: false,
    source: "rules",
    ...overrides,
  };
}

describe("mergeActions", () => {
  it("prefers the model's version of the same sentence", () => {
    const rules = [item({ action: "Recommend follow-up CT in 6 months." })];
    const model = [
      item({ quote: "Recommend follow-up  CT in 6 months.", source: "model" }),
    ];
    expect(mergeActions(rules, model)).toEqual(model);
  });

  it("keeps what the rules found and the model missed", () => {
    const rules = [
      item({ kind: "referral", quote: "Referral to ENT.", page: 2 }),
    ];
    expect(mergeActions(rules, [])).toEqual(rules);
  });

  it("puts urgent items first, then kinds in order, then pages", () => {
    const sorted = mergeActions(
      [
        item({ kind: "medication", quote: "Stop aspirin.", page: 1 }),
        item({ kind: "follow-up", quote: "Repeat CBC.", page: 3 }),
        item({ kind: "follow-up", quote: "Repeat CT.", page: 2 }),
        item({
          kind: "return-precaution",
          quote: "Go now.",
          urgent: true,
          page: 4,
        }),
      ],
      [],
    );
    expect(sorted.map((entry) => entry.quote)).toEqual([
      "Go now.",
      "Repeat CT.",
      "Repeat CBC.",
      "Stop aspirin.",
    ]);
  });
});
