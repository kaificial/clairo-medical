import { explainTerm, simplifyText } from "@/lib/ai/client";
import type { AnswerStyle } from "@/lib/ai/style";
import { MAX_DEFINE_PASSAGES } from "@/lib/api-contract";
import type { Chunk } from "@/lib/pdf";
import type { Search } from "@/lib/retrieval";

import {
  runStream,
  type StreamCallbacks,
  type StreamOutcome,
} from "./stream-outcome";

export type Mode = "explain" | "exact";

/**
 * The text layer and our extracted text break lines in different places, so
 * compare them with whitespace collapsed.
 */
function comparable(text: string): string {
  return text.replace(/\s+/g, " ").toLowerCase();
}

/**
 * Picks the passages sent with a definition. The ones that actually contain the
 * highlighted words come first, because that's the page the reader is looking
 * at and the one worth citing. Search results fill whatever room is left.
 */
export function orderPassages(
  term: string,
  chunks: readonly Chunk[],
  related: readonly Chunk[],
): Chunk[] {
  const needle = comparable(term);
  const containing = chunks.filter((chunk) =>
    comparable(chunk.text).includes(needle),
  );
  const unique = new Map(
    [...containing, ...related].map((chunk) => [chunk.id, chunk]),
  );
  return [...unique.values()].slice(0, MAX_DEFINE_PASSAGES);
}

/**
 * Explains highlighted words. "explain" grounds the answer in the report's
 * own passages; "exact" asks for the plain dictionary definition, so it sends
 * none.
 */
export function runExplanation({
  term,
  mode,
  chunks,
  search,
  style,
  explain = explainTerm,
  ...callbacks
}: StreamCallbacks & {
  term: string;
  mode: Mode;
  chunks: readonly Chunk[];
  search: Search | null;
  style: AnswerStyle;
  explain?: typeof explainTerm;
}): Promise<StreamOutcome> {
  return runStream(
    callbacks,
    "That explanation did not come through. Try again.",
    async (guarded) => {
      let passages: Chunk[] = [];
      if (mode === "explain") {
        const related = search ? await search(term, MAX_DEFINE_PASSAGES) : [];
        if (guarded.signal.aborted) return;
        passages = orderPassages(
          term,
          chunks,
          related.map((hit) => hit.chunk),
        );
      }
      await explain({ term, passages, mode, style, ...guarded });
    },
  );
}

/** Rewords an explanation already on screen in plainer language. */
export function runSimplify({
  text,
  style,
  simplify = simplifyText,
  ...callbacks
}: StreamCallbacks & {
  text: string;
  style: AnswerStyle;
  simplify?: typeof simplifyText;
}): Promise<StreamOutcome> {
  return runStream(callbacks, "", ({ signal, onDelta }) =>
    simplify({ text, style, signal, onDelta }),
  );
}
