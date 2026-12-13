import { describe, expect, it } from "vitest";

import type { LabRow } from "@/lib/labs/types";

import { buildBrief } from "./brief";
import type { ActionItem } from "./types";

function lab(name: string, value: number, high: number): LabRow {
  return {
    name,
    value,
    valueText: String(value),
    comparator: null,
    unit: "IU/L",
    date: null,
    printedRange: { low: 0, high },
    printedRangeText: `0-${high}`,
    printedFlag: null,
    page: 2,
    source: "table",
  };
}

function step(overrides: Partial<ActionItem>): ActionItem {
  return {
    kind: "follow-up",
    action: "Repeat liver tests",
    quote: "Repeat these tests in 2 weeks.",
    page: 2,
    timingText: "in 2 weeks",
    due: { from: "2015-10-28", to: "2015-10-28" },
    drug: null,
    change: null,
    urgent: false,
    source: "rules",
    ...overrides,
  };
}

describe("buildBrief", () => {
  it("lists only results outside their range, with value and range", () => {
    const { flagged } = buildBrief(
      [],
      [lab("ALT", 90, 56), lab("AST", 20, 40)],
    );
    expect(flagged).toEqual([
      {
        name: "ALT",
        value: "90 IU/L",
        range: "0–56 IU/L",
        status: "High",
        page: 2,
      },
    ]);
  });

  it("asks about flagged results, medicine changes and undated steps only", () => {
    const { questions } = buildBrief(
      [
        step({}),
        step({ kind: "referral", action: "See urology", due: null }),
        step({ kind: "medication", action: "Start tamsulosin", due: null }),
        step({
          kind: "return-precaution",
          action: "Go to the ED",
          urgent: true,
          due: null,
        }),
      ],
      [lab("ALT", 90, 56)],
    );
    expect(questions).toEqual([
      "My ALT was high (90 IU/L). What does that mean for me?",
      "Start tamsulosin: for how long, and what should I watch for?",
      "Who arranges this, and when should it happen: See urology?",
    ]);
  });
});
