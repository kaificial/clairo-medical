import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

import { google } from "@ai-sdk/google";
import { waitUntil } from "@vercel/functions";
import { embedMany } from "ai";
import { z } from "zod";

import {
  MAX_PAGE,
  MAX_PASSAGE_CHARS,
  type EmbedTask,
} from "@/lib/api-contract";
import { identify } from "@/lib/auth/route";
import { database, databaseConfigured } from "@/lib/db/client";
import {
  finishCall,
  recordCall,
  startCall,
  type CallRecord,
} from "@/lib/db/usage";
import { jsonError, readJson, type LimitedRoute } from "@/lib/guard";
import { limitRequest } from "@/lib/limits";
import {
  createMemoryAnswerStore,
  readCached,
  recording,
  replay,
  writeCached,
} from "@/lib/redis/answer-cache";
import { redis } from "@/lib/redis/client";
import { overTokenBudget, spendTokens } from "@/lib/redis/token-budget";
import { withTimeout } from "@/lib/timeout";

import { chatEnabled, embeddingChoice, modelChoicesFor } from "./config";
import { describeAiFailure, describeForLogs, isBusy } from "./failure";
import { streamFirstThatAnswers, type NamedModel } from "./fallback";
import {
  createTracker,
  streamOutcome,
  whenDone,
  type CallTracker,
} from "./ledger";
import type { ChatPrompt } from "./prompt";
import { languageModel } from "./providers";
import { TASKS, type AiTask, type StreamedAiTask } from "./tasks";
import { ANSWER_CONTENT_TYPE, toEventStream } from "./transport";

/**
 * No provider this server can sign in to: GOOGLE_GENERATIVE_AI_API_KEY for
 * "google/*" models, or AWS_ROLE_ARN (Vercel) or AWS_PROFILE (a laptop) for
 * "bedrock/*" models. The message goes to the public, so it names no settings.
 */
class AiNotConfiguredError extends Error {
  override name = "AiNotConfiguredError";

  constructor() {
    super("Cloud AI is not set up on this site.");
  }
}

/**
 * Real chunks are about 1,200 characters. These caps leave plenty of room while
 * stopping anyone from posting a novel to a route that spends money.
 */
export const chunkSchema = z.object({
  id: z.string().max(64),
  text: z.string().max(MAX_PASSAGE_CHARS),
  page: z.number().int().positive().max(MAX_PAGE),
  endPage: z.number().int().positive().max(MAX_PAGE),
  headings: z.array(z.string().max(300)).max(12),
  kind: z.enum(["prose", "table"]),
});

export const historySchema = z.array(
  z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().max(8_000),
  }),
);

/** A task's models in the order to try them: the main one, then backups. */
export function modelsFor(task: AiTask): NamedModel[] {
  const choices = modelChoicesFor(task);
  if (choices.length === 0) throw new AiNotConfiguredError();
  return choices.map(languageModel);
}

const GOOGLE_TASK_TYPES = {
  query: "RETRIEVAL_QUERY",
  passage: "RETRIEVAL_DOCUMENT",
} as const satisfies Record<EmbedTask, string>;

/**
 * Embeds with the cloud model. Without a task the texts are embedded the plain
 * way, which is how clients from before task types still get vectors that
 * match the ones they stored.
 */
export async function embedValues(
  values: string[],
  task?: EmbedTask,
): Promise<number[][]> {
  if (embeddingChoice === null) throw new AiNotConfiguredError();

  const { embeddings, usage } = await embedMany({
    model: google.embeddingModel(embeddingChoice.name),
    values,
    ...(task
      ? { providerOptions: { google: { taskType: GOOGLE_TASK_TYPES[task] } } }
      : {}),
  });
  noteUsage({
    model: embeddingChoice.id,
    inputTokens: usage.tokens,
    outputTokens: 0,
  });
  return embeddings;
}

/** Answers cached here when there is no Redis to share them through. */
const localAnswers = createMemoryAnswerStore();

/**
 * Streams the reply as answer events, from a backup model if the main one
 * fails or is slow to start, and ends with an error event if the answer
 * breaks off halfway.
 *
 * `signal` is the request's. When the reader goes away, by closing the
 * tooltip or the page, the model stops writing, so an answer nobody reads
 * doesn't use up the provider's rate limit for the next one.
 */
export async function streamPrompt(
  prompt: ChatPrompt<StreamedAiTask>,
  { cacheKey, signal }: { cacheKey?: string; signal?: AbortSignal } = {},
): Promise<Response> {
  const describe = (cause: unknown) => describeAiFailure(cause).message;
  const respond = (stream: ReadableStream<Uint8Array>, cache: string) =>
    new Response(stream, {
      headers: {
        "content-type": ANSWER_CONTENT_TYPE,
        "cache-control": "no-store",
        "x-answer-cache": cache,
      },
    });

  const tracker = calls.getStore();
  tracker?.set({ promptVersion: TASKS[prompt.task].version });
  if (tracker) tracker.deferred = true;

  const store = cacheKey ? (redis ?? localAnswers) : null;
  if (store && cacheKey) {
    const hit = await readCached(store, cacheKey);
    if (hit !== null) {
      tracker?.firstWord();
      tracker?.finish({ cached: true, outcome: "ok" });
      return respond(toEventStream({ deltas: replay(hit), describe }), "hit");
    }
  }

  // Next aborts the request's signal when the reader disconnects, and cancels
  // the response stream. Either one stops the model.
  const stop = new AbortController();
  const answer = await streamFirstThatAnswers(modelsFor(prompt.task), prompt, {
    signal: signal ? AbortSignal.any([signal, stop.signal]) : stop.signal,
  });
  tracker?.set({ model: answer.model });

  const cached =
    store && cacheKey
      ? recording(answer.deltas, (text) => {
          if (answer.failure() == null && text.trim().length > 0) {
            waitUntil(writeCached(store, cacheKey, text));
          }
        })
      : answer.deltas;

  const deltas = tracker
    ? whenDone(firstWordNoted(cached, tracker), (completed) => {
        const failure = answer.failure();
        waitUntil(
          withTimeout(answer.usage(), USAGE_WAIT_MS)
            .catch(() => null)
            .then((usage) =>
              tracker.finish({
                outcome: streamOutcome({
                  failure,
                  busy: failure != null && isBusy(failure),
                  completed,
                  fellBack: answer.fellBack,
                }),
                inputTokens: usage?.inputTokens ?? null,
                outputTokens: usage?.outputTokens ?? null,
              }),
            ),
        );
      })
    : cached;

  return respond(
    toEventStream({
      deltas,
      describe,
      failure: answer.failure,
      onCancel: () => stop.abort(),
    }),
    store ? "miss" : "off",
  );
}

async function* firstWordNoted(
  deltas: AsyncIterable<string>,
  tracker: CallTracker,
): AsyncGenerator<string> {
  for await (const delta of deltas) {
    tracker.firstWord();
    yield delta;
  }
}

/** A stream the reader abandoned may never report its usage. */
const USAGE_WAIT_MS = 5_000;

/** The current request's usage record, so streamPrompt can fill it in. */
const calls = new AsyncLocalStorage<CallTracker>();

/**
 * For model calls that don't stream (lab extraction, embeddings): adds what
 * the call used to this request's usage record, so its tokens count against
 * the reader's daily budget like any answer's.
 */
export function noteUsage(
  details: Pick<CallRecord, "model" | "inputTokens" | "outputTokens"> &
    Partial<Pick<CallRecord, "promptVersion">>,
): void {
  calls.getStore()?.set(details);
}

/**
 * Answers the reader can rate get an id in a header, which they send back
 * with a thumbs up or down.
 */
const RATED_ROUTES: ReadonlySet<LimitedRoute> = new Set([
  "chat",
  "define",
  "simplify",
]);

/**
 * Starts the usage record of an answer that can be rated as soon as the
 * request arrives, without waiting for it, so the row is there by the time
 * the reader can press thumbs up. A failure here is not fatal: keepRecord
 * writes the whole row at the end instead.
 */
function startRecord(
  id: string,
  route: LimitedRoute,
  userId: string | null,
): Promise<void> {
  const started = database()
    .then((db) => startCall(db, id, { route, userId }))
    .catch((cause: unknown) =>
      console.warn(`[ledger] could not start a record. ${String(cause)}`),
    );
  waitUntil(started);
  return started;
}

/**
 * Writes the usage record after the response has gone, and counts a
 * signed-in reader's tokens against their daily budget. Neither ever slows
 * down or breaks an answer.
 */
function keepRecord(
  record: CallRecord,
  id: string,
  started: Promise<void> | null,
) {
  const tokens = (record.inputTokens ?? 0) + (record.outputTokens ?? 0);
  if (redis && record.userId && tokens > 0) {
    waitUntil(spendTokens(redis, record.userId, tokens));
  }
  if (!databaseConfigured) return;
  waitUntil(
    (started ?? Promise.resolve())
      .then(() => database())
      .then(async (db) => {
        if (started) await finishCall(db, id, record);
        else await recordCall(db, record, id);
      })
      .catch((cause: unknown) =>
        console.warn(`[ledger] could not record a call. ${String(cause)}`),
      ),
  );
}

/**
 * Builds the POST handler every AI route shares. The rate limit, size cap and
 * schema check all happen before the provider sees anything, and a failure
 * turns into a message the reader can act on. A 503 always means "not
 * configured", which is how the browser knows to hide a feature rather than
 * show an error.
 */
export function aiRoute<T>({
  route,
  schema,
  maxBytes,
  shape,
  handle,
}: {
  route: LimitedRoute;
  schema: z.ZodType<T>;
  maxBytes: number;
  shape: string;
  handle: (
    body: T,
    request: Request,
    userId: string | null,
  ) => Response | Promise<Response>;
}) {
  return async function POST(request: Request): Promise<Response> {
    const caller = await identify(request);
    if ("limited" in caller) return caller.limited;
    const userId = caller.user?.id ?? null;
    const limited = await limitRequest(request, route, userId);
    if (limited) return limited;

    const body = await readJson(request, schema, { maxBytes, shape });
    if (!body.ok) return body.response;

    if (userId && redis && (await overTokenBudget(redis, userId))) {
      return jsonError(
        "You have used today's AI allowance. It starts again at midnight UTC.",
        429,
      );
    }

    const id = randomUUID();
    const started =
      databaseConfigured && chatEnabled && RATED_ROUTES.has(route)
        ? startRecord(id, route, userId)
        : null;
    const tracker = createTracker({
      id,
      route,
      userId,
      sink: (record) => keepRecord(record, id, started),
    });

    try {
      const response = await calls.run(tracker, () =>
        handle(body.data, request, userId),
      );
      if (!tracker.deferred) {
        tracker.finish({ outcome: response.ok ? "ok" : "error" });
      }
      if (databaseConfigured && RATED_ROUTES.has(route)) {
        response.headers.set("x-answer-id", tracker.id);
      }
      return response;
    } catch (cause) {
      if (cause instanceof AiNotConfiguredError) {
        return jsonError(cause.message, 503);
      }

      console.error(`[${route}] request failed. ${describeForLogs(cause)}`);
      const failure = describeAiFailure(cause);
      tracker.finish({ outcome: isBusy(cause) ? "busy" : "error" });
      return jsonError(failure.message, failure.status);
    }
  };
}
