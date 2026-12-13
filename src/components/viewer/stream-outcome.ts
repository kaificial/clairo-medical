import { AiUnavailableError, failureMessage } from "@/lib/ai/client";

export type StreamOutcome =
  | { kind: "done" }
  | { kind: "error"; message: string }
  /** The server has no model to answer with, so the feature should hide. */
  | { kind: "unavailable" }
  /** The reader left before the answer finished. Nothing should change. */
  | { kind: "cancelled" };

export interface StreamCallbacks {
  signal: AbortSignal;
  onAnswerId: (answerId: string) => void;
  onDelta: (delta: string) => void;
}

/**
 * Runs one streamed AI request and says how it ended. Once `signal` is
 * aborted no callback fires again, so a closed panel is never updated.
 */
export async function runStream(
  { signal, onAnswerId, onDelta }: StreamCallbacks,
  fallback: string,
  start: (callbacks: StreamCallbacks) => Promise<unknown>,
): Promise<StreamOutcome> {
  try {
    await start({
      signal,
      onAnswerId: (answerId) => {
        if (!signal.aborted) onAnswerId(answerId);
      },
      onDelta: (delta) => {
        if (!signal.aborted) onDelta(delta);
      },
    });
    return signal.aborted ? { kind: "cancelled" } : { kind: "done" };
  } catch (cause) {
    if (signal.aborted) return { kind: "cancelled" };
    if (cause instanceof AiUnavailableError) return { kind: "unavailable" };
    return { kind: "error", message: failureMessage(cause, fallback) };
  }
}
