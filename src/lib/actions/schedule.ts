import type { DueWindow } from "./types";

export type Timing = "overdue" | "due-now" | "coming-up";

/**
 * Where a due window sits against today, all as ISO dates so it is a plain
 * string comparison. Overdue only once the whole window has passed.
 */
export function timingOf(due: DueWindow, today: string): Timing {
  if (due.to < today) return "overdue";
  if (due.from <= today) return "due-now";
  return "coming-up";
}

/** Splits dated steps into overdue and the rest, each kept in order. */
export function splitByTiming<T extends { due: DueWindow | null }>(
  steps: readonly T[],
  today: string,
): { overdue: T[]; upcoming: T[] } {
  const overdue: T[] = [];
  const upcoming: T[] = [];
  for (const step of steps) {
    if (!step.due) continue;
    (timingOf(step.due, today) === "overdue" ? overdue : upcoming).push(step);
  }
  return { overdue, upcoming };
}

/** Today's date where the reader is, as YYYY-MM-DD. */
export function localToday(now = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}
