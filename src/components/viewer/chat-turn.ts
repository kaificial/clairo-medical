import { askQuestion } from "@/lib/ai/client";
import type { ChatMessage } from "@/lib/ai/prompt";
import type { AnswerStyle } from "@/lib/ai/style";
import type { Search } from "@/lib/retrieval";

import {
  runStream,
  type StreamCallbacks,
  type StreamOutcome,
} from "./stream-outcome";

const PASSAGE_COUNT = 6;

/**
 * One question and its answer: finds the passages, streams the answer, and
 * says how it ended.
 */
export function runTurn({
  question,
  history,
  style,
  search,
  ask = askQuestion,
  ...callbacks
}: StreamCallbacks & {
  question: string;
  history: readonly ChatMessage[];
  style: AnswerStyle;
  search: Search;
  ask?: typeof askQuestion;
}): Promise<StreamOutcome> {
  return runStream(
    callbacks,
    "That answer did not come through. Try asking again.",
    async (guarded) => {
      const passages = (await search(question, PASSAGE_COUNT)).map(
        (hit) => hit.chunk,
      );
      if (guarded.signal.aborted) return;
      await ask({ question, passages, history, style, ...guarded });
    },
  );
}
