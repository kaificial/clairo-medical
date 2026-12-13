import { describe, expect, it } from "vitest";

import { groupSeries, toLabResults } from "@/lib/labs";

import type { SavedReading } from "./contract";
import { savedReadingsByTest } from "./history";

function reading(
  name: string,
  value: number,
  sourceKey: string,
  date: string,
): SavedReading {
  return {
    name,
    value,
    valueText: String(value),
    comparator: null,
    unit: "IU/L",
    date,
    printedRange: null,
    printedRangeText: null,
    printedFlag: null,
    page: 1,
    source: "table",
    reportId: `report-${sourceKey}`,
    reportTitle: `Report ${sourceKey}`,
    sourceKey,
    savedAt: "2026-10-01T00:00:00.000Z",
  };
}

describe("savedReadingsByTest", () => {
  it("groups other reports' readings under the key this report uses", () => {
    const history = [
      reading("ALT (SGPT)", 120, "october", "2026-10-01"),
      reading("ALT", 70, "november", "2026-11-01"),
      reading("AST", 40, "october", "2026-10-01"),
    ];
    const [current] = groupSeries(
      toLabResults([
        { ...history[1]!, name: "ALT", value: 45, date: "2026-12-01" },
      ]),
    );

    const saved = savedReadingsByTest(history, null);
    const alt = saved.get(current!.key);

    expect(alt?.map((result) => [result.value, result.reportTitle])).toEqual([
      [120, "Report october"],
      [70, "Report november"],
    ]);
  });

  it("leaves out readings from the file that is open", () => {
    const history = [
      reading("ALT", 120, "october", "2026-10-01"),
      reading("ALT", 90, "this-file", "2026-12-01"),
    ];

    const values = [...savedReadingsByTest(history, "this-file").values()]
      .flat()
      .map((result) => result.value);
    expect(values).toEqual([120]);
  });
});
