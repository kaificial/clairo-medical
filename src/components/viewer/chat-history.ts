import type { ChatMessage } from "@/lib/ai/prompt";
import { MAX_HISTORY_MESSAGES } from "@/lib/api-contract";

export interface FinishedTurn {
  question: string;
  answer: string;
  /** "stopped" means the reader cut the answer short, so it is left out. */
  status: "streaming" | "done" | "error" | "stopped";
}

/**
 * The earlier conversation to send with a new question: finished turns only,
 * and only the most recent ones. The server refuses more than
 * MAX_HISTORY_MESSAGES, so without the trim a long chat would stop working.
 */
export function toHistory(turns: readonly FinishedTurn[]): ChatMessage[] {
  return turns
    .filter((turn) => turn.status === "done")
    .flatMap((turn): ChatMessage[] => [
      { role: "user", content: turn.question },
      { role: "assistant", content: turn.answer },
    ])
    .slice(-MAX_HISTORY_MESSAGES);
}
