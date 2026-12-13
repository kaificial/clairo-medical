import { parseDate } from "@/lib/labs/values";
import type { Chunk } from "@/lib/pdf";

import { dueWindow, parseInterval } from "./interval";
import type { ActionItem, ActionKind } from "./types";

export const MAX_ACTION_PASSAGES = 12;
const MAX_ACTION_CHARS = 240;

const FOLLOW_UP =
  /\b(recommend(?:s|ed|ation|ations)?|follow[- ]?up|repeat|re-?imag(?:e|ing)|reassess(?:ment)?|surveillance|re-?check)\b/i;
const REFERRAL =
  /\b(referr(?:al|ed)\b|refer(?:red)? to|consult(?:ation)? with|see (?:a|an|the|your) \w*(?:ist|ian|eon)\b)/i;
const RETURN =
  /\b(return to (?:the )?(?:er|ed|emergency)|(?:go|come|head) (?:back )?to (?:the |your )?(?:nearest )?(?:er|ed|emergency)|visit (?:the |your )?(?:nearest )?(?:er|ed|emergency)|return if|seek (?:immediate |urgent |emergency )?(?:medical )?(?:care|attention)|call 911|(?:call|contact) your (?:family )?(?:doctor|provider|physician|care team))\b/i;
const MEDICATION =
  /\b(start(?:ed)?|begin|stop(?:ped)?|discontinue[ds]?|increase[ds]?|decrease[ds]?|resume[ds]?|continue[ds]?|switch(?:ed)? to|changed? to|new medications?|hold)\b/i;
const URGENT =
  /\b(urgent(?:ly)?|emergen(?:t|cy)|immediately|critical(?:ly)?|stat|call 911|go to the (?:nearest )?(?:er|ed|emergency))\b/i;

/**
 * Sentences that use action words without asking for anything: "no follow-up
 * is needed", or the stock line "clinical correlation is recommended".
 */
const NOT_AN_ACTION =
  /\b(?:no (?:further |additional )?(?:follow[- ]?up|imaging|action|treatment)|not (?:needed|required|necessary|indicated)|clinical(?:ly)? correlat\w*)\b/i;
/** "Return if your fever comes back" is a precaution, not an emergency now. */
const CONDITIONAL = /\b(?:if|should you|in case|unless|whenever)\b/i;

/**
 * Labels for the date a report was written, best first. A discharge summary
 * also prints the admission date, and follow-ups count from discharge.
 */
const DATE_LABELS = [
  /\bdischarge date\s*[:#]?\s*/i,
  /\bdate of (?:discharge|service|exam|study|report)\s*[:#]?\s*/i,
  /\b(?:exam|report(?:ed)?) date\s*[:#]?\s*/i,
  /\bcollected\s*[:#]?\s*/i,
  /\bdate\s*[:#]\s*/i,
];
const DATE_TEXT =
  /\b(?:\d{1,2}[-/ ][A-Za-z]{3,9}[-/ ]\d{4}|[A-Za-z]{3,9}\.? \d{1,2},? \d{4}|\d{4}-\d{2}-\d{2})\b/g;

const SENTENCE_BREAK =
  /(?<=[.!?])(?<!\b(?:Dr|Mr|Mrs|Ms|St|vs|approx|No)\.)\s+(?=[A-Z0-9"(])|\n+/;

/**
 * Splits a passage into sentences. Common abbreviations like "Dr." don't end
 * one; rarer ones may split a sentence in two, which only costs a little
 * context.
 */
export function sentences(text: string): string[] {
  return text
    .split(SENTENCE_BREAK)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);
}

/** Which kind of action a sentence asks for, if any. */
export function actionKindOf(sentence: string): ActionKind | null {
  if (NOT_AN_ACTION.test(sentence)) return null;
  if (RETURN.test(sentence)) return "return-precaution";
  if (REFERRAL.test(sentence)) return "referral";
  if (FOLLOW_UP.test(sentence)) return "follow-up";
  if (MEDICATION.test(sentence)) return "medication";
  return null;
}

export function isUrgent(text: string): boolean {
  return URGENT.test(text) && !CONDITIONAL.test(text);
}

function actionSignal(chunk: Chunk): number {
  return sentences(chunk.text).filter((sentence) => actionKindOf(sentence))
    .length;
}

/**
 * Picks the passages worth sending for AI extraction: the ones that ask for
 * something. Everything else, names and addresses included, stays on the
 * device. Kept in reading order, like the lab passages.
 */
export function actionPassages(
  chunks: readonly Chunk[],
  limit = MAX_ACTION_PASSAGES,
): Chunk[] {
  return chunks
    .map((chunk, index) => ({ chunk, index, signal: actionSignal(chunk) }))
    .filter((entry) => entry.signal > 0)
    .sort((a, b) => b.signal - a.signal || a.index - b.index)
    .slice(0, limit)
    .sort((a, b) => a.index - b.index)
    .map((entry) => entry.chunk);
}

/**
 * The date the report was written, which every due date counts from. A
 * labelled date ("Exam date: 3 Mar 2026") wins over the first date on the
 * first page.
 */
export function reportDate(chunks: readonly Chunk[]): string | null {
  const firstPage = chunks.filter((chunk) => chunk.page === 1);
  const searchIn = firstPage.length > 0 ? firstPage : chunks.slice(0, 3);

  for (const label of DATE_LABELS) {
    for (const chunk of searchIn) {
      const found = label.exec(chunk.text);
      if (!found) continue;
      const after = chunk.text.slice(found.index + found[0].length);
      const [first] = after.match(DATE_TEXT) ?? [];
      const date = first ? parseDate(first) : null;
      if (date) return date;
    }
  }

  for (const chunk of searchIn) {
    for (const candidate of chunk.text.match(DATE_TEXT) ?? []) {
      const date = parseDate(candidate);
      if (date) return date;
    }
  }
  return null;
}

/**
 * Follow-ups read straight from the sentences, with no model. This is what
 * the reader gets when no AI key is set. Medication changes need a model to
 * tell "start" the verb from "start" in a drug's instructions, so rules leave
 * them out.
 */
/**
 * Longer than this and a "sentence" is almost always table cells or a margin
 * note run together by the PDF, not an instruction anyone wrote.
 */
const MAX_SENTENCE_CHARS = 240;

/** "Referrals and Appointments:" or "Follow-Up Plan for Providers: 1." */
const LABEL = /^[^.!?]*:\s*(?:[\w-]+\s+)?(?:\d+[.)])?$/;

/**
 * Whether a sentence reads as an instruction rather than a section heading or
 * text the PDF ran together. Only the rules need this; the model's quotes are
 * already checked against the page and are short by design.
 */
export function isInstruction(sentence: string): boolean {
  return sentence.length <= MAX_SENTENCE_CHARS && !LABEL.test(sentence);
}

export function rulesOnlyActions(chunks: readonly Chunk[]): ActionItem[] {
  const date = reportDate(chunks);
  const seen = new Set<string>();
  const items: ActionItem[] = [];

  for (const chunk of chunks) {
    for (const sentence of sentences(chunk.text)) {
      const kind = actionKindOf(sentence);
      if (!kind || kind === "medication" || !isInstruction(sentence)) continue;

      const key = sentence.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      const interval = parseInterval(sentence);
      items.push({
        kind,
        action: sentence.slice(0, MAX_ACTION_CHARS),
        quote: sentence,
        page: chunk.page,
        timingText: interval?.text ?? null,
        due: interval && date ? dueWindow(date, interval) : null,
        drug: null,
        change: null,
        urgent: isUrgent(sentence),
        source: "rules",
      });
    }
  }
  return items;
}
