import { afterEach, describe, expect, it, vi } from "vitest";

// Characterization tests: they pin how the library client reads responses
// today, before its error parsing is shared with the AI client.

vi.mock("@/lib/embeddings", () => ({
  createLocalEmbedder: () => ({
    model: { key: "test-model" },
    passages: async (texts: string[]) => texts.map(() => [0.5]),
    query: async (texts: string[]) => texts.map(() => [0.5]),
  }),
}));

const {
  LibraryError,
  deleteAllSavedReports,
  deleteSavedReport,
  labHistory,
  searchLibrary,
} = await import("./client");

function respond(body: BodyInit | null, init: ResponseInit = {}) {
  const fetch = vi.fn<
    (endpoint: string, init?: RequestInit) => Promise<Response>
  >(async () => new Response(body, init));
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

describe("the library client's error parsing", () => {
  it.each([
    [
      "a body that is not JSON",
      "<html>oops</html>",
      500,
      "The request failed (500).",
    ],
    [
      "JSON without an error field",
      JSON.stringify({ message: "x" }),
      404,
      "The request failed (404).",
    ],
    [
      "an error that is not a string",
      JSON.stringify({ error: 42 }),
      400,
      "The request failed (400).",
    ],
    ["JSON null", "null", 500, "The request failed (500)."],
    [
      "an error string",
      JSON.stringify({ error: "Sign in to use this." }),
      401,
      "Sign in to use this.",
    ],
    // Unlike the AI client, an empty error string is passed through as it is.
    ["an empty error string", JSON.stringify({ error: "" }), 400, ""],
  ])("handles %s", async (_, body, status, message) => {
    respond(body, { status });

    const cause = await failure(labHistory());

    expect(cause).toBeInstanceOf(LibraryError);
    expect(cause).toMatchObject({ name: "LibraryError", message, status });
  });

  it("reads a 503 like any other failure", async () => {
    respond(JSON.stringify({ error: "Down." }), { status: 503 });

    expect(await failure(deleteAllSavedReports())).toMatchObject({
      message: "Down.",
      status: 503,
    });
  });

  it("resolves a 204 with undefined without reading the body", async () => {
    respond(null, { status: 204 });

    await expect(deleteSavedReport("r1")).resolves.toBeUndefined();
  });

  it("rejects a 200 whose body is not JSON with the parser's own error", async () => {
    respond("not json", { status: 200 });

    const cause = await failure(labHistory());

    expect(cause).toBeInstanceOf(SyntaxError);
  });

  it("encodes the analyte and the report id into the URL", async () => {
    const fetch = respond(JSON.stringify({ readings: [] }), { status: 200 });
    await labHistory("a b");
    await labHistory();
    respond(null, { status: 204 });
    const deleting = vi.mocked(globalThis.fetch);
    await deleteSavedReport("x/y");

    expect(fetch.mock.calls.map(([endpoint]) => endpoint)).toEqual([
      "/api/labs/history?analyte=a%20b",
      "/api/labs/history",
    ]);
    expect(deleting.mock.calls[0]?.[0]).toBe("/api/reports/x%2Fy");
    expect(deleting.mock.calls[0]?.[1]).toMatchObject({
      method: "DELETE",
      headers: { "content-type": "application/json" },
    });
  });

  it("posts the query and its vector to library search", async () => {
    const fetch = respond(JSON.stringify({ hits: [] }), { status: 200 });

    await expect(searchLibrary("liver")).resolves.toEqual([]);
    expect(fetch.mock.calls[0]?.[0]).toBe("/api/library/search");
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({
      query: "liver",
      vector: [0.5],
    });
  });
});
