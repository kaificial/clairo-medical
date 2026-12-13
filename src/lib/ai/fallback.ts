import "server-only";

import { streamText, type LanguageModel, type LanguageModelUsage } from "ai";

import { describeForLogs } from "./failure";
import type { ChatPrompt } from "./prompt";
import { TASKS, type StreamedAiTask } from "./tasks";

export interface NamedModel {
  /** The configured id, used in logs so we can tell which provider failed. */
  id: string;
  model: LanguageModel;
}

function announce(failed: NamedModel, next: NamedModel, cause?: unknown) {
  const line = `[ai] ${failed.id} failed, trying ${next.id}`;
  if (cause === undefined) console.warn(line);
  else console.warn(`${line}. ${describeForLogs(cause)}`);
}

/**
 * Runs `run` with each model in turn until one succeeds. If the reader gave up
 * (the request was aborted) we stop at once rather than spend money on an
 * answer nobody is waiting for.
 */
export async function firstThatAnswers<T>(
  models: readonly NamedModel[],
  run: (model: NamedModel) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  for (const [index, current] of models.entries()) {
    const next = models[index + 1];
    try {
      return await run(current);
    } catch (cause) {
      if (next === undefined || signal?.aborted) throw cause;
      announce(current, next, cause);
    }
  }
  throw new Error("No chat model is configured.");
}

export interface AnswerStream {
  deltas: AsyncIterable<string>;
  /** An error the provider raised on the side, read once the text runs out. */
  failure: () => unknown;
  /** The model that answered, or null when none did. */
  model: string | null;
  /** True when the main model failed and a backup answered instead. */
  fellBack: boolean;
  /** Token counts, known once the answer has finished. */
  usage: () => Promise<LanguageModelUsage | null>;
}

const noUsage = () => Promise.resolve(null);

async function firstText(
  iterator: AsyncIterator<string>,
): Promise<string | null> {
  for (;;) {
    const step = await iterator.next();
    if (step.done) return null;
    if (step.value.length > 0) return step.value;
  }
}

/**
 * The last model in the chain has nothing to hand over to, so it gets longer
 * to start before the reader is told to try again.
 */
const LAST_MODEL_PATIENCE = 3;

/**
 * Resolves with the first word, or rejects with a TimeoutError and stops the
 * attempt when none arrives in time.
 */
async function firstTextWithin(
  iterator: AsyncIterator<string>,
  ms: number,
  attempt: AbortController,
): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const timeout = new DOMException(
        `First word timeout of ${ms}ms exceeded`,
        "TimeoutError",
      );
      reject(timeout);
      attempt.abort(timeout);
    }, ms);
  });
  try {
    return await Promise.race([firstText(iterator), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

async function* startingWith(
  first: string,
  rest: AsyncIterator<string>,
): AsyncGenerator<string> {
  yield first;
  for (let step = await rest.next(); !step.done; step = await rest.next()) {
    yield step.value;
  }
}

async function* nothing(): AsyncGenerator<string> {}

/**
 * Streams an answer from the first model that manages to start one in time.
 *
 * A model that fails, or says nothing within the task's firstWordMs, hands
 * over to the next. Waiting on a busy model is what used to make answers take
 * most of a minute.
 *
 * A backup only gets a turn before the first word arrives. After that the
 * reader is already watching an answer appear, and swapping to a different
 * model halfway would glue two unrelated answers together. So a failure
 * midway ends the stream with an error event instead.
 *
 * `signal` is the reader going away. It stops the model at once, so an
 * answer nobody will read doesn't use up the provider's rate limit.
 */
export async function streamFirstThatAnswers(
  models: readonly NamedModel[],
  { task, instructions, messages }: ChatPrompt<StreamedAiTask>,
  { signal }: { signal?: AbortSignal } = {},
): Promise<AnswerStream> {
  const { firstWordMs, maxOutputTokens } = TASKS[task];
  let failure: unknown;
  let tried = 0;

  for (const [index, current] of models.entries()) {
    const next = models[index + 1];
    tried += 1;
    const attempt = new AbortController();
    const abortSignal = signal
      ? AbortSignal.any([signal, attempt.signal])
      : attempt.signal;

    // The AI SDK reports provider errors through onError and quietly ends the
    // text stream, so hold on to the error ourselves. Stopping a stream
    // raises an abort error of its own, which is not the reason it stopped:
    // the deadline is, or the reader leaving, which is not a failure at all.
    let attemptFailure: unknown;
    const fail = (cause: unknown) => {
      if (attemptFailure !== undefined || signal?.aborted) return;
      if (attempt.signal.aborted && cause !== attempt.signal.reason) return;
      attemptFailure = cause;
      console.error(
        `[ai] ${current.id} stream failed. ${describeForLogs(cause)}`,
      );
    };
    const result = streamText({
      model: current.model,
      instructions,
      messages,
      maxOutputTokens,
      // A busy model is often still busy a second later. With a backup
      // waiting it's faster to move on than to retry.
      maxRetries: next === undefined ? 1 : 0,
      abortSignal,
      onError: ({ error }) => fail(error),
    });

    const iterator = result.textStream[Symbol.asyncIterator]();
    let first: string | null = null;
    try {
      first = await firstTextWithin(
        iterator,
        next === undefined ? firstWordMs * LAST_MODEL_PATIENCE : firstWordMs,
        attempt,
      );
    } catch (cause) {
      fail(cause);
    }

    if (first !== null) {
      return {
        deltas: startingWith(first, iterator),
        failure: () => attemptFailure,
        model: current.id,
        fellBack: index > 0,
        usage: () => Promise.resolve(result.usage).catch(() => null),
      };
    }

    failure = attemptFailure;
    void iterator.return?.().catch(() => {});
    if (failure === undefined || next === undefined || signal?.aborted) break;
    announce(current, next);
  }

  return {
    deltas: nothing(),
    failure: () => failure,
    model: null,
    fellBack: tried > 1,
    usage: noUsage,
  };
}
