"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { styleTag } from "@/lib/ai/style";
import type { Chunk } from "@/lib/pdf";
import type { Search } from "@/lib/retrieval";

import { runExplanation, runSimplify, type Mode } from "./explanation";
import { useAnswerStyle } from "./use-answer-style";
import type { TextSelection } from "./use-text-selection";

export interface Explanation {
  term: string;
  /** The highlighted words, so the panel can stay pinned to them. */
  range: Range;
  mode: Mode;
  text: string;
  status: "streaming" | "done" | "error";
  error?: string;
  /** The plain reading, once asked for. Kept alongside the original so the
   * reader can flip back without asking the model twice. */
  simple: string | null;
  simplifying: boolean;
  /** Which of `text` / `simple` is on screen right now. */
  showing: "original" | "simple";
  /** Set when the server keeps usage records, so the answer can be rated. */
  answerId?: string;
}

type Finished = Pick<Explanation, "text" | "simple" | "answerId">;

/**
 * The explanation open next to highlighted words. Only one request runs at a
 * time, and closing the panel cancels it, so it stops using the reader's
 * quota. Finished answers are kept for the open report, so highlighting the
 * same words again shows them at once, simpler version included.
 */
export function useExplanation(
  chunks: readonly Chunk[] | null,
  search: Search | null,
) {
  const [explanation, setExplanation] = useState<Explanation | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [style] = useAnswerStyle();
  const requestRef = useRef<AbortController | null>(null);
  const finishedRef = useRef({
    chunks,
    answers: new Map<string, Finished>(),
  });

  useEffect(() => () => requestRef.current?.abort(), []);

  /** Finished answers for the open report. A new report starts empty. */
  function finished(): Map<string, Finished> {
    if (finishedRef.current.chunks !== chunks) {
      finishedRef.current = { chunks, answers: new Map() };
    }
    return finishedRef.current.answers;
  }

  /** The same words, explained the same way, at the same level and language. */
  function answerKey(term: string, mode: Mode): string {
    return `${mode}|${styleTag(style)}|${term.trim().toLowerCase()}`;
  }

  function begin(): AbortController {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    return controller;
  }

  // Stable, so effects in the component can depend on it.
  const close = useCallback(() => {
    requestRef.current?.abort();
    requestRef.current = null;
    setExplanation(null);
  }, []);

  function amend(term: string, change: (current: Explanation) => Explanation) {
    setExplanation((current) =>
      current && current.term === term ? change(current) : current,
    );
  }

  async function explain({ text: term, range }: TextSelection, mode: Mode) {
    const key = answerKey(term, mode);
    const earlier = finished().get(key);
    if (earlier) {
      requestRef.current?.abort();
      setExplanation({
        term,
        range,
        mode,
        ...earlier,
        status: "done",
        simplifying: false,
        showing: "original",
      });
      return;
    }

    const { signal } = begin();
    setExplanation({
      term,
      range,
      mode,
      text: "",
      status: "streaming",
      simple: null,
      simplifying: false,
      showing: "original",
    });

    const written: Finished = { text: "", simple: null };
    const outcome = await runExplanation({
      term,
      mode,
      chunks: chunks ?? [],
      search,
      style,
      signal,
      onAnswerId: (answerId) => {
        written.answerId = answerId;
        amend(term, (current) => ({ ...current, answerId }));
      },
      onDelta: (delta) => {
        written.text += delta;
        amend(term, (current) => ({ ...current, text: current.text + delta }));
      },
    });

    switch (outcome.kind) {
      case "cancelled":
        return;
      case "unavailable":
        setUnavailable(true);
        setExplanation(null);
        return;
      case "error":
        amend(term, (current) => ({
          ...current,
          status: "error",
          error: outcome.message,
        }));
        return;
      case "done":
        finished().set(key, written);
        amend(term, (current) => ({ ...current, status: "done" }));
    }
  }

  async function simplify(term: string, mode: Mode, text: string) {
    const { signal } = begin();
    amend(term, (current) => ({ ...current, simplifying: true, simple: "" }));

    let simple = "";
    const outcome = await runSimplify({
      text,
      style,
      signal,
      onAnswerId: () => {},
      onDelta: (delta) => {
        simple += delta;
        amend(term, (current) => ({
          ...current,
          simple: (current.simple ?? "") + delta,
        }));
      },
    });

    if (outcome.kind === "cancelled") return;
    // The original explanation is still on screen, so a failed simplify just
    // quietly leaves it there rather than showing a second error.
    if (outcome.kind === "done") {
      const key = answerKey(term, mode);
      const earlier = finished().get(key);
      if (earlier) finished().set(key, { ...earlier, simple });
    }
    amend(term, (current) =>
      outcome.kind === "done"
        ? { ...current, simplifying: false, showing: "simple" }
        : { ...current, simplifying: false, simple: null },
    );
  }

  function toggle(term: string) {
    amend(term, (current) => ({
      ...current,
      showing: current.showing === "simple" ? "original" : "simple",
    }));
  }

  return { explanation, unavailable, explain, simplify, toggle, close };
}
