import { groupSeries, toLabResults, type LabResult } from "@/lib/labs";

import type { SavedReading } from "./contract";

export type SavedResult = LabResult &
  Pick<SavedReading, "reportId" | "reportTitle" | "savedAt">;

/**
 * Readings from the reader's other saved reports, grouped with the same keys
 * the lab panel uses, so "ALT" here finds "ALT" there. Readings from this very
 * file are left out, since they are already on screen.
 */
export function savedReadingsByTest(
  history: readonly SavedReading[],
  thisSourceKey: string | null,
): Map<string, SavedResult[]> {
  const others = history.filter((row) => row.sourceKey !== thisSourceKey);
  const series = groupSeries(toLabResults(others));
  return new Map(
    series.map((entry) => [entry.key, entry.results as SavedResult[]]),
  );
}
