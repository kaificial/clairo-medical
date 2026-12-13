import { describe, expect, it, vi } from "vitest";

import { AiRequestFailedError, AiUnavailableError } from "@/lib/ai/client";
import { DEFAULT_STYLE } from "@/lib/ai/style";
import type { Chunk } from "@/lib/pdf/chunk";
import type { Search } from "@/lib/retrieval";

import { runTurn } from "./chat-turn";

const chunk: Chunk = {
  id: "c1",
  text: "Creatinine 1.8 mg/dL",
  page: 2,
  endPage: 2,
  headings: [],
  kind: "prose",
};

const search: Search = async () => [{ chunk, score: 1 }];

function setup(ask: Parameters<typeof runTurn>[0]["ask"]) {
  const controller = new AbortController();
  const onDelta = vi.fn();
  const onAnswerId = vi.fn();
  const turn = runTurn({
    question: "Is my creatinine high?",
    history: [],
    style: DEFAULT_STYLE,
    search,
    signal: controller.signal,
    onDelta,
    onAnswerId,
    ask,
  });
  return { controller, onDelta, onAnswerId, turn };
}

describe("runTurn", () => {
  it("streams the answer and finishes", async () => {
    const ask = vi.fn(async ({ onDelta, onAnswerId }) => {
      onAnswerId?.("a1");
      onDelta?.("Yes, ");
      onDelta?.("slightly.");
      return "Yes, slightly.";
    });
    const { turn, onDelta, onAnswerId } = setup(ask);

    expect(await turn).toEqual({ kind: "done" });
    expect(onAnswerId).toHaveBeenCalledWith("a1");
    expect(onDelta.mock.calls.map(([delta]) => delta)).toEqual([
      "Yes, ",
      "slightly.",
    ]);
    expect(ask.mock.calls[0]?.[0].passages).toEqual([chunk]);
  });

  it("gives the request a signal that aborts when the chat closes", async () => {
    let seen: AbortSignal | undefined;
    const ask = vi.fn(
      ({ signal }: { signal?: AbortSignal }) =>
        new Promise<string>((_, reject) => {
          seen = signal;
          signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );
    const { controller, turn } = setup(ask);
    await vi.waitFor(() => expect(seen).toBeDefined());

    controller.abort();

    expect(seen?.aborted).toBe(true);
    expect(await turn).toEqual({ kind: "cancelled" });
  });

  it("passes nothing on once aborted", async () => {
    let send: ((delta: string) => void) | undefined;
    let finish: ((text: string) => void) | undefined;
    const ask = vi.fn(
      ({ onDelta }: { onDelta?: (delta: string) => void }) =>
        new Promise<string>((resolve) => {
          send = onDelta;
          finish = resolve;
        }),
    );
    const { controller, onDelta, turn } = setup(ask);
    await vi.waitFor(() => expect(send).toBeDefined());

    controller.abort();
    send?.("too late");
    finish?.("too late");

    expect(await turn).toEqual({ kind: "cancelled" });
    expect(onDelta).not.toHaveBeenCalled();
  });

  it("says when no model is available", async () => {
    const { turn } = setup(async () => {
      throw new AiUnavailableError();
    });
    expect(await turn).toEqual({ kind: "unavailable" });
  });

  it("turns a failed request into a message for the reader", async () => {
    const { turn } = setup(async () => {
      throw new AiRequestFailedError("The service is busy. Try again soon.");
    });
    expect(await turn).toEqual({
      kind: "error",
      message: "The service is busy. Try again soon.",
    });
  });
});
