import type { GroundedActions } from "@/lib/actions";
import type { EmbedTask, FeedbackReason, Rating } from "@/lib/api-contract";
import type { GroundedRows } from "@/lib/labs";
import type { Chunk } from "@/lib/pdf";

import type { ChatMessage } from "./prompt";
import type { AnswerStyle } from "./style";
import { readEventStream } from "./transport";

/**
 * The server answered 503: there's no AI key for this feature. Components catch
 * this and hide the control, since there's nothing the reader can do about it.
 */
export class AiUnavailableError extends Error {
  override name = "AiUnavailableError";
}

/**
 * The request reached the server and failed there, because of a rate limit or a
 * busy model for example. The message is written for the reader, so it's safe
 * to show as it is.
 */
export class AiRequestFailedError extends Error {
  override name = "AiRequestFailedError";

  constructor(
    message: string,
    /**
     * Whatever part of a streamed answer made it through before things broke.
     */
    readonly partial = "",
  ) {
    super(message);
  }
}

/**
 * Prefers the server's explanation. Anything else, a dropped connection for
 * instance, gets the component's own fallback wording.
 */
export function failureMessage(cause: unknown, fallback: string): string {
  return cause instanceof AiRequestFailedError ? cause.message : fallback;
}

async function errorMessage(response: Response): Promise<string> {
  try {
    const { error } = (await response.json()) as { error?: unknown };
    if (typeof error === "string" && error.length > 0) return error;
  } catch {
    // Not every failure comes with a JSON body (a proxy timeout, say), but the
    // status code is still worth reporting.
  }
  return `The request failed (${response.status}).`;
}

/**
 * Every AI call from the browser goes through our own routes, so the provider
 * key stays on the server.
 */
async function post(
  endpoint: string,
  payload: unknown,
  signal?: AbortSignal,
): Promise<Response> {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });

  if (response.status === 503) {
    throw new AiUnavailableError("Cloud AI is not configured.");
  }
  if (!response.ok)
    throw new AiRequestFailedError(await errorMessage(response));
  return response;
}

interface StreamOptions {
  signal?: AbortSignal;
  /**
   * Called with each piece of text as it streams in, so the answer appears
   * while it's being written.
   */
  onDelta?: (delta: string) => void;
  /**
   * Called with the answer's id when the server keeps usage records, so the
   * reader can rate the answer afterwards.
   */
  onAnswerId?: (id: string) => void;
  /** The reader's reading level and language. */
  style?: AnswerStyle;
}

async function streamAnswer(
  endpoint: string,
  payload: unknown,
  { signal, onDelta, onAnswerId, style }: StreamOptions,
): Promise<string> {
  const response = await post(
    endpoint,
    style ? { ...(payload as object), style } : payload,
    signal,
  );
  const answerId = response.headers.get("x-answer-id");
  if (answerId) onAnswerId?.(answerId);
  if (!response.body) {
    throw new AiRequestFailedError(`The request failed (${response.status}).`);
  }

  const { text, failure } = await readEventStream(response.body, onDelta);
  if (failure !== null) throw new AiRequestFailedError(failure, text);
  return text;
}

/**
 * Asks a question about the open report and resolves with the full answer once
 * the stream ends.
 */
export function askQuestion({
  question,
  passages,
  history,
  ...options
}: StreamOptions & {
  question: string;
  passages: readonly Chunk[];
  history?: readonly ChatMessage[];
}): Promise<string> {
  return streamAnswer("/api/chat", { question, passages, history }, options);
}

/**
 * Asks for a plain language definition of highlighted text, sending the
 * passages that show it in this report.
 */
export function explainTerm({
  term,
  passages,
  mode = "explain",
  ...options
}: StreamOptions & {
  term: string;
  passages: readonly Chunk[];
  /**
   * "explain" grounds the answer in the report's own passages. "exact" skips
   * the report and gives the plain dictionary definition of the term.
   */
  mode?: "explain" | "exact";
}): Promise<string> {
  return streamAnswer("/api/define", { term, passages, mode }, options);
}

/**
 * Rewrites an answer already on screen at about a sixth grade reading level.
 */
export function simplifyText({
  text,
  ...options
}: StreamOptions & { text: string }): Promise<string> {
  return streamAnswer("/api/simplify", { text }, options);
}

/**
 * Sends the passages most likely to hold lab results. What comes back has
 * already been checked against those passages on the server.
 */
export async function readLabsWithAi(
  passages: readonly Chunk[],
  signal?: AbortSignal,
): Promise<GroundedRows> {
  const response = await post("/api/labs", { passages }, signal);
  return (await response.json()) as GroundedRows;
}

/**
 * Sends only the passages that ask for something, plus the report date the
 * browser read. Items come back already checked against those passages.
 */
export async function readActionsWithAi(
  passages: readonly Chunk[],
  reportDate: string | null,
  signal?: AbortSignal,
): Promise<GroundedActions> {
  const response = await post("/api/actions", { passages, reportDate }, signal);
  return (await response.json()) as GroundedActions;
}

/**
 * Embeds texts with the cloud model, for readers who chose it over on-device
 * search. Say whether they are questions or passages; the two are embedded
 * differently. Returns one vector per value, in order.
 */
export async function embedViaApi(
  values: readonly string[],
  { task, signal }: { task?: EmbedTask; signal?: AbortSignal } = {},
): Promise<number[][]> {
  const response = await post("/api/embed", { values, task }, signal);
  const { embeddings } = (await response.json()) as { embeddings: number[][] };
  return embeddings;
}

/**
 * A thumbs up or down on one answer, with an optional reason from a fixed
 * list. Nothing the reader typed and nothing from the report is sent.
 */
export async function rateAnswer({
  answerId,
  rating,
  reason = null,
  retryAfterMs = 1_500,
}: {
  answerId: string;
  rating: Rating;
  reason?: FeedbackReason | null;
  /** How long to wait before the one retry. Tests set it to 0. */
  retryAfterMs?: number;
}): Promise<void> {
  const send = () =>
    fetch("/api/feedback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ answerId, rating, reason }),
    });

  let response = await send();
  // The answer's record is written while it streams, so a very quick rating
  // can arrive first. Give it a moment and try once more.
  if (response.status === 404) {
    await new Promise((resolve) => setTimeout(resolve, retryAfterMs));
    response = await send();
  }
  if (!response.ok) {
    throw new AiRequestFailedError(await errorMessage(response));
  }
}
