import type { CallOutcome, CallRecord } from "@/lib/db/usage";

/**
 * Dollars per million tokens, matched against the configured model id. Only a
 * rough guide for the admin page: the bill from the provider is the truth.
 * Gemini is on Google's free tier here, so it costs nothing until that changes.
 */
const PRICES: { match: RegExp; input: number; output: number }[] = [
  { match: /claude-haiku-4-5/, input: 1, output: 5 },
  { match: /^google\//, input: 0, output: 0 },
];

/** In millionths of a dollar, or null for a model we have no price for. */
export function estimateCostMicros(
  model: string | null,
  inputTokens: number | null,
  outputTokens: number | null,
): number | null {
  if (!model) return null;
  const price = PRICES.find(({ match }) => match.test(model));
  if (!price) return null;
  return Math.round(
    (inputTokens ?? 0) * price.input + (outputTokens ?? 0) * price.output,
  );
}

export interface CallTracker {
  readonly id: string;
  /**
   * Set by a streaming answer, which finishes the record itself once the
   * stream ends, rather than when the response headers go out.
   */
  deferred: boolean;
  set(details: Partial<CallRecord>): void;
  /** Notes when the first word reached the reader. Later calls do nothing. */
  firstWord(): void;
  finish(details?: Partial<CallRecord>): void;
}

/**
 * Collects what one model call cost and how it went, and hands it to `sink`
 * exactly once. Calling finish again (an aborted stream racing a completed
 * one, say) does nothing.
 */
export function createTracker({
  id,
  route,
  userId,
  sink,
  now = Date.now,
}: {
  id: string;
  route: string;
  userId: string | null;
  sink: (record: CallRecord, id: string) => void;
  now?: () => number;
}): CallTracker {
  const started = now();
  const elapsed = () => Math.max(0, Math.round(now() - started));
  let details: Partial<CallRecord> = {};
  let firstWordMs: number | null = null;
  let done = false;

  return {
    id,
    deferred: false,
    set(more) {
      details = { ...details, ...more };
    },
    firstWord() {
      firstWordMs ??= elapsed();
    },
    finish(more = {}) {
      if (done) return;
      done = true;
      const all = { ...details, ...more };
      const inputTokens = all.inputTokens ?? null;
      const outputTokens = all.outputTokens ?? null;
      const model = all.model ?? null;
      sink(
        {
          route,
          userId,
          model,
          promptVersion: all.promptVersion ?? null,
          inputTokens,
          outputTokens,
          costMicros:
            all.costMicros ??
            (all.cached
              ? 0
              : estimateCostMicros(model, inputTokens, outputTokens)),
          latencyMs: elapsed(),
          firstWordMs,
          outcome: all.outcome ?? "ok",
          cached: all.cached ?? false,
        },
        id,
      );
    },
  };
}

/** How a streamed answer ended, for the outcome column. */
export function streamOutcome({
  failure,
  busy,
  completed,
  fellBack,
}: {
  failure: unknown;
  /** The failure was an overloaded or rate limiting provider. */
  busy: boolean;
  completed: boolean;
  fellBack: boolean;
}): CallOutcome {
  if (failure != null) return busy ? "busy" : "error";
  if (!completed) return "aborted";
  return fellBack ? "fallback" : "ok";
}

/**
 * Passes the answer through and calls `onDone` when it stops, whether it ran
 * to the end (true) or the reader went away first (false).
 */
export async function* whenDone(
  deltas: AsyncIterable<string>,
  onDone: (completed: boolean) => void,
): AsyncGenerator<string> {
  let completed = false;
  try {
    for await (const delta of deltas) yield delta;
    completed = true;
  } finally {
    onDone(completed);
  }
}
