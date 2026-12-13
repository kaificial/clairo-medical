import {
  formatRange,
  groupSeries,
  isOutOfRange,
  STATUS_LABEL,
  toLabResults,
  withUnit,
} from "@/lib/labs";
import type { LabRow } from "@/lib/labs/types";

import type { ActionItem } from "./types";

export interface FlaggedResult {
  name: string;
  value: string;
  range: string | null;
  status: string;
  page: number;
}

export interface Brief {
  steps: ActionItem[];
  flagged: FlaggedResult[];
  questions: string[];
}

const MOST_QUESTIONS = 8;

/**
 * What goes on the printed visit brief: the next steps, the results outside
 * their range, and questions written from both. Everything comes from the
 * report; the questions only ask, they never suggest an answer.
 */
export function buildBrief(
  steps: readonly ActionItem[],
  labRows: readonly LabRow[],
): Brief {
  const flagged = groupSeries(toLabResults(labRows))
    .filter(isOutOfRange)
    .map(({ latest }) => ({
      name: latest.name,
      value: withUnit(latest.valueText, latest.unit),
      range: latest.range ? formatRange(latest.range, latest.unit) : null,
      status: STATUS_LABEL[latest.status],
      page: latest.page,
    }));

  const questions = [
    ...flagged.map(
      (result) =>
        `My ${result.name} was ${result.status.toLowerCase()} (${result.value}). What does that mean for me?`,
    ),
    ...steps
      .filter((step) => step.kind === "medication")
      .map(
        (step) => `${step.action}: for how long, and what should I watch for?`,
      ),
    ...steps
      .filter((step) => step.kind !== "medication" && !step.due && !step.urgent)
      .map(
        (step) =>
          `Who arranges this, and when should it happen: ${step.action}?`,
      ),
  ].slice(0, MOST_QUESTIONS);

  return { steps: [...steps], flagged, questions };
}
