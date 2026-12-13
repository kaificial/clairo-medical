import { afterEach, describe, expect, it, vi } from "vitest";

import {
  AiRequestFailedError,
  AiUnavailableError,
  embedViaApi,
  explainTerm,
  rateAnswer,
  readLabsWithAi,
  simplifyText,
} from "./client";

// Characterization tests: they pin how the browser client reads a failed
// response today, before error parsing is shared with the library client.

function respond(body: BodyInit | null, init: ResponseInit = {}) {
  const fetch = vi.fn(async () => new Response(body, init));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

async function failure(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (cause) {
    return cause;
  }
  throw new Error("Expected the call to fail.");
}

describe("the AI client's error parsing", () => {
  it.each([
    [
      "a body that is not JSON",
      "<html>Bad gateway</html>",
      502,
      "The request failed (502).",
    ],
    [
      "JSON without an error field",
      JSON.stringify({ message: "nope" }),
      500,
      "The request failed (500).",
    ],
    [
      "an error that is not a string",
      JSON.stringify({ error: { code: 1 } }),
      500,
      "The request failed (500).",
    ],
    [
      "an empty error string",
      JSON.stringify({ error: "" }),
      400,
      "The request failed (400).",
    ],
    ["a JSON array", JSON.stringify(["x"]), 500, "The request failed (500)."],
    ["JSON null", "null", 500, "The request failed (500)."],
    [
      "an error string",
      JSON.stringify({ error: "Expected { passages }." }),
      400,
      "Expected { passages }.",
    ],
  ])("handles %s", async (_, body, status, message) => {
    respond(body, { status });

    const cause = await failure(readLabsWithAi([]));

    expect(cause).toBeInstanceOf(AiRequestFailedError);
    expect(cause).toMatchObject({ message, partial: "" });
  });

  it("treats every 503 as unavailable, whatever its body says", async () => {
    respond(JSON.stringify({ error: "Cloud AI is paused until next month." }), {
      status: 503,
    });

    const cause = await failure(embedViaApi(["x"]));

    expect(cause).toBeInstanceOf(AiUnavailableError);
    expect(cause).toMatchObject({ message: "Cloud AI is not configured." });
  });

  it("reports a streamed route's 200 with no body by its status", async () => {
    respond(null, { status: 200 });

    await expect(simplifyText({ text: "x" })).rejects.toMatchObject({
      name: "AiRequestFailedError",
      message: "The request failed (200).",
    });
  });

  it("passes the answer id on before reading the stream", async () => {
    respond(null, { status: 200, headers: { "x-answer-id": "a1" } });
    const onAnswerId = vi.fn();

    await expect(
      explainTerm({ term: "ALT", passages: [], onAnswerId }),
    ).rejects.toBeInstanceOf(AiRequestFailedError);
    expect(onAnswerId).toHaveBeenCalledWith("a1");
  });

  it("sends style only when one is given", async () => {
    const fetch = respond(null, { status: 200 });

    await failure(explainTerm({ term: "ALT", passages: [] }));
    await failure(
      explainTerm({
        term: "ALT",
        passages: [],
        mode: "exact",
        style: { level: "simple", language: "en" },
      }),
    );

    const bodies = (fetch.mock.calls as unknown as [string, RequestInit][]).map(
      ([, init]) => JSON.parse(String(init.body)) as unknown,
    );
    expect(bodies).toEqual([
      { term: "ALT", passages: [], mode: "explain" },
      {
        term: "ALT",
        passages: [],
        mode: "exact",
        style: { level: "simple", language: "en" },
      },
    ]);
  });

  it("reads a rating failure the same way", async () => {
    respond("not json", { status: 429 });

    await expect(
      rateAnswer({ answerId: "a1", rating: "up", retryAfterMs: 0 }),
    ).rejects.toMatchObject({
      name: "AiRequestFailedError",
      message: "The request failed (429).",
    });
  });
});
