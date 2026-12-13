import { isUrgent } from "./cues";
import { dueWindow, parseInterval } from "./interval";
import type { ActionItem, ActionKind, MedicationChange } from "./types";

/** An item as the model reports it, every field copied from the page as text. */
export interface ModelActionItem {
  kind: ActionKind;
  action: string;
  quote: string;
  page: number;
  timingText: string | null;
  drug: string | null;
  change: MedicationChange | null;
}

interface SourcePassage {
  text: string;
  page: number;
  endPage: number;
}

export interface GroundedActions {
  items: ActionItem[];
  /** How many items the model reported that the report doesn't contain. */
  discarded: number;
}

/**
 * A quote this short could be found almost anywhere, so it proves nothing.
 */
const MIN_QUOTE_CHARS = 12;

/**
 * Lowercases and evens out spacing, quote marks and dashes, which PDFs and
 * models write in different ways.
 */
function forMatching(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐-―]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

function pageText(passages: readonly SourcePassage[], page: number): string {
  return forMatching(
    passages
      .filter((passage) => passage.page <= page && page <= passage.endPage)
      .map((passage) => passage.text)
      .join(" "),
  );
}

function grounded(item: ModelActionItem, page: string): boolean {
  const quote = forMatching(item.quote);
  if (quote.length < MIN_QUOTE_CHARS || !page.includes(quote)) return false;
  if (item.drug && !quote.includes(forMatching(item.drug))) return false;
  if (item.timingText && !quote.includes(forMatching(item.timingText))) {
    return false;
  }
  if (item.kind === "medication" && (!item.drug || !item.change)) return false;
  return true;
}

/**
 * Keeps only the items whose quote is really on the page the model named, with
 * the drug and timing inside that quote. Due dates are then worked out here,
 * from the printed timing and the report date, so a model never decides when
 * something is due.
 */
export function groundModelActions(
  items: readonly ModelActionItem[],
  passages: readonly SourcePassage[],
  reportDate: string | null,
): GroundedActions {
  const kept: ActionItem[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    if (!grounded(item, pageText(passages, item.page))) continue;

    const key = `${item.kind}|${forMatching(item.quote)}|${item.drug ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const interval = item.timingText ? parseInterval(item.timingText) : null;
    kept.push({
      kind: item.kind,
      action: item.action.trim(),
      quote: item.quote.trim(),
      page: item.page,
      timingText: item.timingText,
      due:
        interval && reportDate && item.kind !== "medication"
          ? dueWindow(reportDate, interval)
          : null,
      drug: item.drug,
      change: item.kind === "medication" ? item.change : null,
      urgent: isUrgent(item.quote),
      source: "model",
    });
  }

  return { items: kept, discarded: items.length - kept.length };
}
