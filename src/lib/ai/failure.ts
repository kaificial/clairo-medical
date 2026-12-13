export type AiFailureKind =
  | "paused"
  | "rate-limited"
  | "credentials"
  | "busy"
  | "timeout"
  | "missing-model"
  | "unknown";

/** What went wrong when a provider call failed, and what to say about it. */
interface AiFailure {
  kind: AiFailureKind;
  /** The status our route returns. */
  status: number;
  /** What the reader sees. Never names settings or internals. */
  message: string;
  /**
   * What whoever runs the site should check. Goes to the server logs only,
   * never to the reader.
   */
  hint?: string;
}

/** Shown to readers when the problem is on our side and only we can fix it. */
const NOT_AVAILABLE =
  "The AI service isn't available on this site right now. Try again later.";

const MAX_DEPTH = 5;

/**
 * The AI SDK wraps provider errors, sometimes a few layers deep, and a retry
 * error keeps the real failure in lastError rather than cause. Walk all of it,
 * yielding each value once along the way.
 */
function* causeChain(
  value: unknown,
  seen = new Set<unknown>(),
  depth = 0,
): Generator<unknown> {
  if (value == null || depth > MAX_DEPTH || seen.has(value)) return;
  seen.add(value);
  yield value;
  if (typeof value !== "object") return;

  const record = value as Record<string, unknown>;
  yield* causeChain(record.cause, seen, depth + 1);
  yield* causeChain(record.lastError, seen, depth + 1);
}

function statusesOf(record: Record<string, unknown>): number[] {
  return [record.statusCode, record.status].filter(
    (field): field is number => typeof field === "number",
  );
}

/**
 * A one line account of a failure that is safe to write to the server logs.
 * Provider errors carry the whole request they sent, which here means
 * passages from someone's medical report, so only error names, status codes
 * and our own wording get through.
 */
export function describeForLogs(cause: unknown): string {
  const found = { names: [] as string[], statuses: [] as number[] };
  for (const value of causeChain(cause)) {
    if (typeof value !== "object" || value === null) continue;
    const record = value as Record<string, unknown>;
    // Names only. Messages can quote the reader's report back at us.
    if (typeof record.name === "string") found.names.push(record.name);
    found.statuses.push(...statusesOf(record));
  }

  const names = [...new Set(found.names)].join(" < ") || typeof cause;
  const statuses = [...new Set(found.statuses)];
  const status = statuses.length > 0 ? ` (status ${statuses.join(", ")})` : "";
  const failure = describeAiFailure(cause);
  return `${names}${status}: ${failure.hint ?? failure.message}`;
}

/**
 * Turns whatever the provider threw into a message the reader can act on:
 * wait and try again, or come back later. Problems only whoever runs the site
 * can fix (a bad key, a missing model) carry a hint for the logs instead of
 * naming settings to the reader. Anything we don't recognise gets a vague
 * message rather than leaking internals.
 */
export function describeAiFailure(cause: unknown): AiFailure {
  const found = { text: [] as string[], statuses: [] as number[] };
  for (const value of causeChain(cause)) {
    if (typeof value === "string") {
      found.text.push(value);
      continue;
    }
    if (typeof value !== "object" || value === null) continue;
    const record = value as Record<string, unknown>;
    for (const key of ["message", "responseBody", "code", "name"]) {
      const field = record[key];
      if (typeof field === "string") found.text.push(field);
    }
    found.statuses.push(...statusesOf(record));
  }

  const text = found.text.join(" ").toLowerCase();
  const status = (code: number) => found.statuses.includes(code);
  const says = (...phrases: string[]) =>
    phrases.some((phrase) => text.includes(phrase));

  // The budget kill switch works by denying the site's AWS role. A 503 is how
  // the browser knows to hide the feature instead of showing an error.
  if (says("explicit deny")) {
    return {
      kind: "paused",
      status: 503,
      message:
        "Cloud AI is paused until next month to stay within this app's budget.",
    };
  }

  if (status(429) || says("rate limit", "resource_exhausted", "quota")) {
    return {
      kind: "rate-limited",
      status: 429,
      message:
        "The AI provider is rate limiting requests. Wait a moment and try again.",
    };
  }

  if (
    status(401) ||
    status(403) ||
    says("api key not valid", "api_key_invalid", "invalid api key")
  ) {
    return {
      kind: "credentials",
      status: 502,
      message: NOT_AVAILABLE,
      hint: "The AI provider rejected this app's credentials. Check GOOGLE_GENERATIVE_AI_API_KEY or the AWS role.",
    };
  }

  if (status(503) || says("high demand", "overloaded")) {
    return {
      kind: "busy",
      status: 502,
      message: "The AI model is busy right now. Wait a minute and try again.",
    };
  }

  if (says("timeout", "timed out")) {
    return {
      kind: "timeout",
      status: 504,
      message: "The AI provider took too long to answer. Try again.",
    };
  }

  if (status(404) || says("model identifier is invalid")) {
    return {
      kind: "missing-model",
      status: 502,
      message: NOT_AVAILABLE,
      hint: 'The configured model does not exist. AI_CHAT_MODEL, AI_EXTRACT_MODEL and AI_EMBEDDING_MODEL take "provider/model" ids such as "google/gemini-3.5-flash-lite".',
    };
  }

  return {
    kind: "unknown",
    status: 502,
    message: "The AI provider could not complete this request. Try again.",
  };
}

/**
 * True when the provider was overloaded or rate limiting us, rather than
 * broken. The usage records count these apart, as "busy".
 */
export function isBusy(cause: unknown): boolean {
  const { kind } = describeAiFailure(cause);
  return kind === "busy" || kind === "rate-limited";
}
