"use client";

import { useEffect, useRef, useState } from "react";

import type { LanguageCode } from "@/lib/ai/style";
import type { Search } from "@/lib/retrieval";

import { toHistory } from "./chat-history";
import { runTurn } from "./chat-turn";
import { useAnswerStyle } from "./use-answer-style";

export interface Turn {
  id: string;
  question: string;
  answer: string;
  status: "streaming" | "done" | "error" | "stopped";
  error?: string;
  /** The language the answer was asked for, so it can be read aloud right. */
  language: LanguageCode;
  /** Set when the server keeps usage records, so the answer can be rated. */
  answerId?: string;
}

/**
 * The conversation about the open report. An answer still on its way is
 * cancelled when the chat closes, so it stops using the reader's quota, and
 * the reader can stop one themselves.
 */
export function useChat(search: Search | null) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [unavailable, setUnavailable] = useState(false);
  const [style] = useAnswerStyle();

  const turnCounter = useRef(0);
  const requestRef = useRef<AbortController | null>(null);
  const stoppedRef = useRef(false);
  const busy = turns.some((turn) => turn.status === "streaming");
  const ready = search !== null && !busy;

  useEffect(() => () => requestRef.current?.abort(), []);

  function update(id: string, change: (turn: Turn) => Turn) {
    setTurns((current) =>
      current.map((turn) => (turn.id === id ? change(turn) : turn)),
    );
  }

  async function ask(question: string) {
    if (!search || busy) return;

    turnCounter.current += 1;
    const id = `turn-${turnCounter.current}`;
    const controller = new AbortController();
    requestRef.current = controller;
    stoppedRef.current = false;

    setTurns((current) => [
      ...current,
      {
        id,
        question,
        answer: "",
        status: "streaming",
        language: style.language,
      },
    ]);

    const outcome = await runTurn({
      question,
      history: toHistory(turns),
      style,
      search,
      signal: controller.signal,
      onAnswerId: (answerId) => update(id, (turn) => ({ ...turn, answerId })),
      onDelta: (delta) =>
        update(id, (turn) => ({ ...turn, answer: turn.answer + delta })),
    });

    switch (outcome.kind) {
      case "cancelled":
        // Closing the chat cancels too, and then there is nothing to update.
        if (stoppedRef.current) {
          update(id, (turn) => ({ ...turn, status: "stopped" }));
        }
        return;
      case "unavailable":
        setUnavailable(true);
        setTurns((current) => current.filter((turn) => turn.id !== id));
        return;
      case "error":
        update(id, (turn) => ({
          ...turn,
          status: "error",
          error: outcome.message,
        }));
        return;
      case "done":
        update(id, (turn) => ({ ...turn, status: "done" }));
    }
  }

  function stop() {
    stoppedRef.current = true;
    requestRef.current?.abort();
  }

  return { turns, busy, ready, unavailable, ask, stop };
}
