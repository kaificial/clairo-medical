import type { DueWindow } from "./types";

type Unit = "day" | "week" | "month" | "year";

interface Duration {
  amount: number;
  unit: Unit;
}

export interface Interval {
  /** The words the timing was read from, as printed. */
  text: string;
  shortest: Duration;
  longest: Duration;
}

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

const NUMBER = `(\\d{1,3}|${Object.keys(WORD_NUMBERS).join("|")})`;
const UNIT = "(days?|weeks?|wks?|months?|mos?|years?|yrs?)\\b";
const SPAN = new RegExp(
  `\\b${NUMBER}(?:\\s*(?:-|–|—|to|or)\\s*${NUMBER})?[\\s-]*${UNIT}`,
  "gi",
);
const YEARLY = /\b(annual(?:ly)?|yearly|every year)\b/i;

/**
 * "Take it for 7 days" or "pain for 2 weeks" is how long something lasts, not
 * when to come back, so a span right after these words doesn't count.
 */
const DURATION_BEFORE = /\b(?:for|x|over|past|last|since)\s*$/i;
const DURATION_AFTER = /^[\s-]*(?:ago|old|of age|history|duration)\b/i;

function toNumber(raw: string): number {
  return WORD_NUMBERS[raw.toLowerCase()] ?? Number(raw);
}

function toUnit(raw: string): Unit {
  const word = raw.toLowerCase();
  if (word.startsWith("d")) return "day";
  if (word.startsWith("w")) return "week";
  if (word.startsWith("m")) return "month";
  return "year";
}

/**
 * Reads when something should happen, from words like "in 6 to 12 months",
 * "6-12 mo", "within one year" or "annually". Returns null when the sentence
 * gives no timing we can read with confidence.
 */
export function parseInterval(sentence: string): Interval | null {
  for (const match of sentence.matchAll(SPAN)) {
    const start = match.index ?? 0;
    const before = sentence.slice(0, start);
    const after = sentence.slice(start + match[0].length);
    if (DURATION_BEFORE.test(before) || DURATION_AFTER.test(after)) continue;

    const [text, first = "", second, unitWord = ""] = match;
    const unit = toUnit(unitWord);
    const low = toNumber(first);
    const high = second ? toNumber(second) : low;
    if (!(low > 0) || high < low) continue;

    return {
      text: text.trim(),
      shortest: { amount: low, unit },
      longest: { amount: high, unit },
    };
  }

  const yearly = YEARLY.exec(sentence);
  if (yearly) {
    const year: Duration = { amount: 1, unit: "year" };
    return { text: yearly[0], shortest: year, longest: year };
  }
  return null;
}

function addDuration(isoDate: string, { amount, unit }: Duration): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (unit === "day" || unit === "week") {
    date.setUTCDate(date.getUTCDate() + amount * (unit === "week" ? 7 : 1));
    return date.toISOString().slice(0, 10);
  }

  const months = unit === "year" ? amount * 12 : amount;
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  // 31 January plus one month is the end of February, not 3 March.
  const lastDay = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
  ).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString().slice(0, 10);
}

/** The days something falls due, counted from the date of the report. */
export function dueWindow(reportDate: string, interval: Interval): DueWindow {
  return {
    from: addDuration(reportDate, interval.shortest),
    to: addDuration(reportDate, interval.longest),
  };
}
