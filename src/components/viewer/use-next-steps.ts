"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import {
  actionPassages,
  mergeActions,
  reportDate,
  rulesOnlyActions,
  type ActionItem,
} from "@/lib/actions";
import {
  AiUnavailableError,
  failureMessage,
  readActionsWithAi,
} from "@/lib/ai/client";
import type { Chunk } from "@/lib/pdf";

export type ModelRead =
  | { status: "idle" }
  | { status: "reading" }
  | { status: "done"; items: ActionItem[]; discarded: number }
  | { status: "unavailable" }
  | { status: "error"; message: string };

export interface NextStepsState {
  items: ActionItem[];
  /** How many passages the AI read would send. */
  passageCount: number;
  model: ModelRead;
  /** The date the report was written, if it says, as YYYY-MM-DD. */
  date: string | null;
  readWithAi: () => Promise<void>;
}

/**
 * The report's next steps, shared by the panel and the Save button so both
 * see the same list. The rules run as soon as the text is read; the AI read
 * only adds to them when the reader asks.
 */
export function useNextSteps(chunks: readonly Chunk[] | null): NextStepsState {
  const [read, setRead] = useState<{
    chunks: readonly Chunk[] | null;
    model: ModelRead;
  }>({ chunks, model: { status: "idle" } });
  // A new report starts over instead of keeping the last one's AI items.
  const model = useMemo<ModelRead>(
    () => (read.chunks === chunks ? read.model : { status: "idle" }),
    [read, chunks],
  );

  const rules = useMemo(() => rulesOnlyActions(chunks ?? []), [chunks]);
  const passages = useMemo(() => actionPassages(chunks ?? []), [chunks]);
  const date = useMemo(() => reportDate(chunks ?? []), [chunks]);
  const items = useMemo(
    () => mergeActions(rules, model.status === "done" ? model.items : []),
    [rules, model],
  );

  const requestRef = useRef<AbortController | null>(null);

  // A read nobody will see, for a report that's closed, stops at once.
  useEffect(() => () => requestRef.current?.abort(), [chunks]);

  async function readWithAi() {
    requestRef.current?.abort();
    const request = new AbortController();
    requestRef.current = request;
    const forChunks = chunks;
    const settle = (next: ModelRead) =>
      setRead({ chunks: forChunks, model: next });
    settle({ status: "reading" });
    try {
      const { items: found, discarded } = await readActionsWithAi(
        passages,
        date,
        request.signal,
      );
      settle({ status: "done", items: found, discarded });
    } catch (cause) {
      if (request.signal.aborted) return;
      settle(
        cause instanceof AiUnavailableError
          ? { status: "unavailable" }
          : {
              status: "error",
              message: failureMessage(
                cause,
                "Could not read the next steps. Try again.",
              ),
            },
      );
    }
  }

  return { items, passageCount: passages.length, model, date, readWithAi };
}
