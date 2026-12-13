import { describe, expect, it } from "vitest";

import { describeAiFailure, describeForLogs, isBusy } from "./failure";

// Characterization tests: they pin how failure.ts walks error chains today,
// including the parts it does not walk, so a refactor shows up as a diff.

const RATE_LIMITED =
  "The AI provider is rate limiting requests. Wait a moment and try again.";
const UNKNOWN = "The AI provider could not complete this request. Try again.";
const NOT_AVAILABLE =
  "The AI service isn't available on this site right now. Try again later.";
const CREDENTIALS_HINT =
  "The AI provider rejected this app's credentials. Check GOOGLE_GENERATIVE_AI_API_KEY or the AWS role.";

/** An Error whose cause chain is `depth` plain errors, the last carrying `extra`. */
function chain(depth: number, extra: Record<string, unknown>): Error {
  let error: Error = Object.assign(new Error("innermost"), extra);
  for (let i = 0; i < depth; i += 1) {
    error = new Error(`layer ${i}`, { cause: error });
  }
  return error;
}

describe("describeAiFailure on error chains", () => {
  it("finds a status code several causes deep", () => {
    expect(describeAiFailure(chain(3, { statusCode: 503 }))).toEqual({
      kind: "busy",
      status: 502,
      message: "The AI model is busy right now. Wait a minute and try again.",
    });
  });

  it("reads a status five levels down but not six", () => {
    expect(describeAiFailure(chain(5, { statusCode: 429 })).kind).toBe(
      "rate-limited",
    );
    expect(describeAiFailure(chain(6, { statusCode: 429 })).kind).toBe(
      "unknown",
    );
  });

  it("follows lastError as well as cause", () => {
    const retry = Object.assign(new Error("Failed after 3 attempts"), {
      cause: new Error("first"),
      lastError: { status: 404 },
    });

    expect(describeAiFailure(retry)).toEqual({
      kind: "missing-model",
      status: 502,
      message: NOT_AVAILABLE,
      hint: 'The configured model does not exist. AI_CHAT_MODEL, AI_EXTRACT_MODEL and AI_EMBEDDING_MODEL take "provider/model" ids such as "google/gemini-3.5-flash-lite".',
    });
  });

  it("does not look inside an AggregateError's errors", () => {
    const aggregate = new AggregateError(
      [Object.assign(new Error("Too many requests"), { statusCode: 429 })],
      "All models failed",
    );

    expect(describeAiFailure(aggregate)).toEqual({
      kind: "unknown",
      status: 502,
      message: UNKNOWN,
    });
  });

  it("reads the code and name fields as text", () => {
    expect(describeAiFailure({ code: "RESOURCE_EXHAUSTED" }).kind).toBe(
      "rate-limited",
    );
    // An error's name alone is enough: "TimeoutError" contains "timeout".
    expect(describeAiFailure({ name: "TimeoutError" }).kind).toBe("timeout");
    expect(describeAiFailure({ name: "AI_APICallError" }).kind).toBe("unknown");
  });

  it("reads responseBody text even when the message says nothing", () => {
    const failure = describeAiFailure({
      message: "Bad Request",
      responseBody: '{"error":{"status":"API_KEY_INVALID"}}',
    });

    expect(failure).toEqual({
      kind: "credentials",
      status: 502,
      message: NOT_AVAILABLE,
      hint: CREDENTIALS_HINT,
    });
  });

  it("ignores a status given as a string", () => {
    expect(describeAiFailure({ status: "429" }).kind).toBe("unknown");
  });

  it("lets the kill switch win over a rate limit in the same chain", () => {
    const failure = describeAiFailure(
      chain(1, { statusCode: 429, message: "an explicit deny" }),
    );

    expect(failure).toEqual({
      kind: "paused",
      status: 503,
      message:
        "Cloud AI is paused until next month to stay within this app's budget.",
    });
  });

  it("checks a rate limit before bad credentials", () => {
    expect(describeAiFailure({ status: 403, message: "quota" }).kind).toBe(
      "rate-limited",
    );
  });

  it("checks credentials before a busy model", () => {
    expect(describeAiFailure({ status: 401, message: "overloaded" }).kind).toBe(
      "credentials",
    );
  });

  it("checks a busy model before a timeout and a timeout before a missing model", () => {
    expect(describeAiFailure({ status: 503, message: "timed out" }).kind).toBe(
      "busy",
    );
    expect(describeAiFailure({ status: 404, message: "timeout" }).kind).toBe(
      "timeout",
    );
  });

  it.each([
    ["a string naming a quota", "quota exceeded", "rate-limited"],
    ["a bare number", 429, "unknown"],
    ["a boolean", true, "unknown"],
    ["null", null, "unknown"],
    ["an empty object", {}, "unknown"],
    ["a plain object with a status", { status: 401 }, "credentials"],
  ])("handles %s", (_, value, kind) => {
    expect(describeAiFailure(value).kind).toBe(kind);
  });
});

describe("describeForLogs on error chains", () => {
  it("joins error names from outermost to innermost with their statuses", () => {
    const inner = Object.assign(new Error("Too many requests"), {
      name: "AI_APICallError",
      statusCode: 429,
    });
    const outer = Object.assign(new Error("Failed", { cause: inner }), {
      name: "AI_RetryError",
      status: 500,
    });

    expect(describeForLogs(outer)).toBe(
      `AI_RetryError < AI_APICallError (status 500, 429): ${RATE_LIMITED}`,
    );
  });

  it("lists a repeated name or status once", () => {
    expect(describeForLogs(chain(2, { statusCode: 404 }))).toBe(
      `Error (status 404): The configured model does not exist. AI_CHAT_MODEL, AI_EXTRACT_MODEL and AI_EMBEDDING_MODEL take "provider/model" ids such as "google/gemini-3.5-flash-lite".`,
    );
  });

  it("prefers the hint to the reader's message", () => {
    expect(describeForLogs({ statusCode: 401 })).toBe(
      `object (status 401): ${CREDENTIALS_HINT}`,
    );
  });

  it("names an AggregateError but none of the errors inside it", () => {
    const aggregate = new AggregateError(
      [Object.assign(new Error("x"), { name: "Inner" })],
      "All failed",
    );

    expect(describeForLogs(aggregate)).toBe(`AggregateError: ${UNKNOWN}`);
  });

  it.each([
    ["a string", "rate limit exceeded", `string: ${RATE_LIMITED}`],
    ["a number", 7, `number: ${UNKNOWN}`],
    ["null", null, `object: ${UNKNOWN}`],
    ["undefined", undefined, `undefined: ${UNKNOWN}`],
  ])("falls back to typeof for %s", (_, value, line) => {
    expect(describeForLogs(value)).toBe(line);
  });

  it("stops at a cycle of causes", () => {
    const looped: { name: string; cause?: unknown } = { name: "Loop" };
    looped.cause = looped;

    expect(describeForLogs(looped)).toBe(`Loop: ${UNKNOWN}`);
  });
});

describe("isBusy on each kind of failure", () => {
  it.each([
    ["paused", { message: "explicit deny" }, false],
    ["rate-limited", { status: 429 }, true],
    ["credentials", { status: 401 }, false],
    ["busy", { status: 503 }, true],
    ["timeout", { message: "timeout" }, false],
    ["missing-model", { status: 404 }, false],
    ["unknown", new Error("socket hang up"), false],
  ])("counts %s as busy: %s", (_, cause, busy) => {
    expect(isBusy(cause)).toBe(busy);
  });

  it("finds a busy provider deep in a chain", () => {
    expect(isBusy(chain(4, { message: "high demand" }))).toBe(true);
  });
});
