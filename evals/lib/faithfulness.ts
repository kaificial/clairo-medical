import { parseCitations } from "@/lib/ai/citations";
import type { Chunk } from "@/lib/pdf";

export interface Citation {
  /** As written in the answer, such as [p.2] or [p.2-3]. */
  text: string;
  pages: number[];
}

export interface KeyTerms {
  numbers: number[];
  /** Test names, abbreviations and units, lowercased. */
  words: string[];
}

export interface Claim {
  /** The sentence with its citations taken out. */
  text: string;
  citations: Citation[];
  terms: KeyTerms;
}

/** A range wider than this is a typo, not a citation worth expanding. */
const MAX_RANGE = 20;

/**
 * The app's own parser decides what counts as a citation, so the eval scores
 * exactly the citations a reader would see as page buttons. It only keeps the
 * first page of a range, so the range is read again here.
 */
export function citationPages(text: string): number[] {
  const match = /(\d+)(?:\s*-\s*(\d+))?/.exec(text);
  if (!match) return [];

  const start = Number(match[1]);
  const end = match[2] === undefined ? start : Number(match[2]);
  if (start < 1) return [];
  if (end <= start || end - start > MAX_RANGE) return [start];

  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

/**
 * Digits glued to a letter are part of a name (A1c, L4, CO2, SpO2) rather than
 * a value, so they are skipped. Thousands separators only count when followed
 * by exactly three digits, so 1,240 reads as one number.
 */
const NUMBER = /(?<![\p{L}\d.,])(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?/gu;

export function extractNumbers(text: string): number[] {
  return [...text.matchAll(NUMBER)].map((match) =>
    Number(match[0].replace(/,/g, "")),
  );
}

/** Words that get bolded but say nothing about which result is meant. */
const STOPWORDS = new Set([
  "the",
  "and",
  "your",
  "you",
  "was",
  "were",
  "are",
  "high",
  "low",
  "normal",
  "abnormal",
  "level",
  "levels",
  "result",
  "results",
  "value",
  "values",
  "range",
  "test",
  "count",
  "not",
  "flagged",
  "ok",
]);

const EDGE_PUNCTUATION = /^[\s"'([{<>=~*]+|[\s"')\]}.,;:!?*]+$/g;

function tokens(text: string): string[] {
  return text
    .split(/[\s-]+/)
    .map((token) => token.replace(EDGE_PUNCTUATION, ""))
    .filter((token) => token.length > 0);
}

/** WBC, eGFR, HbA1c, CO2, L4: two capitals, or a letter followed by digits. */
function isAbbreviation(token: string): boolean {
  const capitals = token.match(/\p{Lu}/gu)?.length ?? 0;
  if (!/^[\p{L}\d]+$/u.test(token)) return false;
  return capitals >= 2 || /^\p{L}+\d+\p{L}*$/u.test(token);
}

/** mg/dL, mmol/L, x10^9/L, mL/min/1.73m2. A leading value is trimmed off. */
function asUnit(token: string): string | null {
  const unit = token.replace(/^[\d.,<>=]+/, "");
  if (!unit.includes("/") || !/\p{L}/u.test(unit)) return null;
  if (unit.toLowerCase() === "and/or") return null;
  return unit;
}

/**
 * The parts of a sentence that pin it to something in the report: numbers,
 * units, abbreviations, and whatever the model put in bold. The chat prompt
 * asks for bold only on test names and key values, so bold is a good signal
 * for which words matter.
 */
export function keyTerms(text: string): KeyTerms {
  const words = new Set<string>();

  for (const [, inner = ""] of text.matchAll(/\*\*([^*]+)\*\*/g)) {
    for (const word of inner.match(/\p{L}{3,}/gu) ?? []) {
      const lower = word.toLowerCase();
      if (!STOPWORDS.has(lower)) words.add(lower);
    }
  }

  for (const token of tokens(text.replace(/\*\*/g, ""))) {
    const unit = asUnit(token);
    const lower = token.toLowerCase();
    if (unit) words.add(unit.toLowerCase());
    else if (isAbbreviation(token) && !STOPWORDS.has(lower)) words.add(lower);
  }

  return {
    numbers: [...new Set(extractNumbers(text.replace(/\*\*/g, "")))],
    words: [...words],
  };
}

/** Titles and initials end in a full stop without ending the sentence. */
const NO_BREAK_AFTER =
  /(?:\b(?:Dr|Mr|Mrs|Ms|Prof|St|vs|approx|e\.g|i\.e)\.(?:\s+\p{Lu}\.)*|\[p\.)$/u;

export function splitSentences(line: string): string[] {
  const sentences: string[] = [];
  for (const piece of line.split(/(?<=[.!?]["')]*)\s+/)) {
    const previous = sentences.at(-1);
    if (previous !== undefined && NO_BREAK_AFTER.test(previous)) {
      sentences[sentences.length - 1] = `${previous} ${piece}`;
    } else {
      sentences.push(piece);
    }
  }
  return sentences.map((sentence) => sentence.trim()).filter(Boolean);
}

const LIST_MARKER = /^\s*(?:[-*+•]|\d+[.)]|#{1,6})\s+/;

/**
 * Splits an answer into sentences and gives each one its citations. Models
 * often put the citation after the full stop ("...is high. [p.2]"), so a
 * citation that opens a sentence belongs to the one before it.
 */
export function splitClaims(answer: string): Claim[] {
  const claims: Claim[] = [];

  for (const rawLine of answer.split(/\r?\n/)) {
    const line = rawLine.replace(LIST_MARKER, "");

    for (const sentence of splitSentences(line)) {
      let text = "";
      const own: Citation[] = [];
      const leading: Citation[] = [];

      for (const part of parseCitations(sentence)) {
        if (part.kind === "text") {
          text += part.text;
          continue;
        }
        const citation = { text: part.text, pages: citationPages(part.text) };
        if (/[\p{L}\d]/u.test(text)) own.push(citation);
        else leading.push(citation);
      }

      const previous = claims.at(-1);
      if (previous) previous.citations.push(...leading);
      else own.unshift(...leading);

      const clean = text.replace(/\s+([.,;:!?])/g, "$1").replace(/\s+/g, " ");
      if (!/[\p{L}\d]/u.test(clean)) {
        if (previous) previous.citations.push(...own);
        continue;
      }
      claims.push({
        text: clean.replace(/\*\*/g, "").trim(),
        citations: own,
        terms: keyTerms(text),
      });
    }
  }

  return claims;
}

function pagesOf(chunk: Chunk): number[] {
  return citationPages(`${chunk.page}-${chunk.endPage}`);
}

export interface ClaimCheck {
  claim: Claim;
  /** Has at least one number, unit, abbreviation or bolded term. */
  checkable: boolean;
  cited: boolean;
  /**
   * Whether the passages on the cited pages hold the claim's key terms. Null
   * when the claim has nothing to check or no citation to check it against.
   */
  supported: boolean | null;
  /** Key terms that are not on any cited page. */
  missing: string[];
}

export interface AnswerCheck {
  claims: ClaimCheck[];
  citations: number;
  /** Citations whose every page is a page of some passage the model saw. */
  citationsProvided: number;
}

/**
 * A cited claim counts as supported when every number in it appears on a
 * cited page and at least half its other key terms do. Numbers are held to a
 * stricter standard because an invented value is the failure that matters
 * most, while words get slack for plain language rewording ("hemoglobin A1c"
 * written out where the passage says "HbA1c").
 */
export function checkClaim(
  claim: Claim,
  passages: readonly Chunk[],
): ClaimCheck {
  const { numbers, words } = claim.terms;
  const checkable = numbers.length + words.length > 0;
  const cited = claim.citations.length > 0;
  if (!checkable || !cited) {
    return { claim, checkable, cited, supported: null, missing: [] };
  }

  const pages = new Set(claim.citations.flatMap((citation) => citation.pages));
  const onPage = passages.filter((chunk) =>
    pagesOf(chunk).some((page) => pages.has(page)),
  );
  const haystack = onPage
    .map((chunk) => [...chunk.headings, chunk.text].join(" "))
    .join("\n");
  const printed = new Set(extractNumbers(haystack));
  const lower = haystack.toLowerCase();

  const missingNumbers = numbers.filter((value) => !printed.has(value));
  const missingWords = words.filter((word) => !lower.includes(word));
  const wordsFound = words.length - missingWords.length;

  return {
    claim,
    checkable,
    cited,
    supported: missingNumbers.length === 0 && wordsFound * 2 >= words.length,
    missing: [...missingNumbers.map(String), ...missingWords],
  };
}

export function checkAnswer(
  answer: string,
  passages: readonly Chunk[],
): AnswerCheck {
  const provided = new Set(passages.flatMap(pagesOf));
  const claims = splitClaims(answer).map((claim) =>
    checkClaim(claim, passages),
  );
  const citations = claims.flatMap(({ claim }) => claim.citations);

  return {
    claims,
    citations: citations.length,
    citationsProvided: citations.filter(
      (citation) =>
        citation.pages.length > 0 &&
        citation.pages.every((page) => provided.has(page)),
    ).length,
  };
}

/** Whether the code check found a citation or a claim it could not back up. */
export function flagsAnswer(check: AnswerCheck): boolean {
  return (
    check.citationsProvided < check.citations ||
    check.claims.some((claim) => claim.supported === false)
  );
}

export interface FaithfulnessSummary {
  answers: number;
  claims: number;
  checkable: number;
  /** Checkable claims with at least one citation. */
  cited: number;
  citations: number;
  citationsProvided: number;
  /** Cited checkable claims whose key terms are on the cited page. */
  supported: number;
  /** cited / checkable, or null with nothing to divide by. */
  citedShare: number | null;
  /** citationsProvided / citations. */
  providedShare: number | null;
  /** supported / cited. */
  supportedShare: number | null;
}

const share = (part: number, whole: number) =>
  whole === 0 ? null : part / whole;

/**
 * Pools every claim across the answers before dividing, so a long answer
 * counts for more than a one line one.
 */
export function summarize(checks: readonly AnswerCheck[]): FaithfulnessSummary {
  const claims = checks.flatMap((check) => check.claims);
  const checkable = claims.filter((claim) => claim.checkable);
  const cited = checkable.filter((claim) => claim.cited);
  const supported = cited.filter((claim) => claim.supported === true).length;
  const citations = checks.reduce((sum, check) => sum + check.citations, 0);
  const citationsProvided = checks.reduce(
    (sum, check) => sum + check.citationsProvided,
    0,
  );

  return {
    answers: checks.length,
    claims: claims.length,
    checkable: checkable.length,
    cited: cited.length,
    citations,
    citationsProvided,
    supported,
    citedShare: share(cited.length, checkable.length),
    providedShare: share(citationsProvided, citations),
    supportedShare: share(supported, cited.length),
  };
}

export type FaithfulnessLabel = "faithful" | "unfaithful";

/** The lowest judge score that still counts as a faithful answer. */
export const FAITHFUL_SCORE = 4;

export function judgeAgrees(label: FaithfulnessLabel, score: number): boolean {
  return score >= FAITHFUL_SCORE === (label === "faithful");
}

export function judgeAgreement(
  results: readonly { label: FaithfulnessLabel; score: number | null }[],
): { judged: number; agreed: number; rate: number | null } {
  const judged = results.filter(
    (result): result is { label: FaithfulnessLabel; score: number } =>
      result.score !== null,
  );
  const agreed = judged.filter((result) =>
    judgeAgrees(result.label, result.score),
  ).length;
  return { judged: judged.length, agreed, rate: share(agreed, judged.length) };
}

/** The first model AI_CHAT_MODEL defaults to, see src/env.ts. */
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

/**
 * AI_CHAT_MODEL can be a chain like "google/a,bedrock/b". The eval only talks
 * to Gemini, so it takes the first Google model, and also accepts a bare name.
 */
export function geminiModelName(chain: string | undefined): string {
  for (const entry of (chain ?? "").split(",").map((part) => part.trim())) {
    if (entry.startsWith("google/")) return entry.slice("google/".length);
    if (entry.length > 0 && !entry.includes("/")) return entry;
  }
  return DEFAULT_GEMINI_MODEL;
}

export function readCap(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

/**
 * Takes items from each list in turn, so a small call cap still covers every
 * report instead of spending it all on the first one.
 */
export function interleave<T>(lists: readonly (readonly T[])[]): T[] {
  const longest = Math.max(0, ...lists.map((list) => list.length));
  const out: T[] = [];
  for (let index = 0; index < longest; index += 1) {
    for (const list of lists) {
      const item = list[index];
      if (item !== undefined) out.push(item);
    }
  }
  return out;
}

export interface CallBudget {
  /** Spends one call, or returns false when none are left. */
  take(): boolean;
  readonly used: number;
}

export function createBudget(max: number): CallBudget {
  let used = 0;
  return {
    take() {
      if (used >= max) return false;
      used += 1;
      return true;
    },
    get used() {
      return used;
    },
  };
}

const RETRYABLE = new Set([408, 429, 500, 502, 503, 504]);
const MAX_DEPTH = 5;

/**
 * The AI SDK wraps provider errors, and a retry error keeps the real one in
 * lastError, so this looks a few layers down for an HTTP status.
 */
export function errorStatus(error: unknown, depth = 0): number | null {
  if (typeof error !== "object" || error === null || depth > MAX_DEPTH) {
    return null;
  }
  const record = error as Record<string, unknown>;
  for (const key of ["statusCode", "status"]) {
    const value = record[key];
    if (typeof value === "number") return value;
  }
  return (
    errorStatus(record.lastError, depth + 1) ??
    errorStatus(record.cause, depth + 1)
  );
}

export type Attempted<T> =
  | { ok: true; value: T; attempts: number }
  | { ok: false; error: string; status: number | null; attempts: number };

/**
 * Retries an overloaded or rate limited model with growing waits. A request
 * the model rejected outright (a bad key, a bad request) is not retried, and
 * every attempt spends one call from the budget.
 */
export async function withRetry<T>(
  run: () => Promise<T>,
  {
    budget,
    attempts = 4,
    baseDelayMs = 2_000,
    sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
  }: {
    budget: CallBudget;
    attempts?: number;
    baseDelayMs?: number;
    sleep?: (ms: number) => Promise<void>;
  },
): Promise<Attempted<T>> {
  let status: number | null = null;
  let error = "no attempts allowed";

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (!budget.take()) {
      return {
        ok: false,
        error:
          attempt === 1
            ? "call budget used up"
            : `${error}, then the call budget ran out`,
        status,
        attempts: attempt - 1,
      };
    }
    try {
      return { ok: true, value: await run(), attempts: attempt };
    } catch (cause) {
      status = errorStatus(cause);
      const message = cause instanceof Error ? cause.message : String(cause);
      error = message.split("\n")[0] ?? "";

      const retryable = status === null || RETRYABLE.has(status);
      if (!retryable) return { ok: false, error, status, attempts: attempt };
      if (attempt < attempts) await sleep(baseDelayMs * 2 ** (attempt - 1));
    }
  }
  return { ok: false, error, status, attempts };
}
