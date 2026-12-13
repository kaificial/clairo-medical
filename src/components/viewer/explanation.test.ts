import { describe, expect, it, vi } from "vitest";

import { AiRequestFailedError } from "@/lib/ai/client";
import { DEFAULT_STYLE } from "@/lib/ai/style";
import { MAX_DEFINE_PASSAGES } from "@/lib/api-contract";
import type { Chunk } from "@/lib/pdf";
import type { Search } from "@/lib/retrieval";

import { orderPassages, runExplanation, runSimplify } from "./explanation";

function chunk(id: string, text: string): Chunk {
  return { id, text, page: 1, endPage: 1, headings: [], kind: "prose" };
}

const onPage = chunk("p", "ALT  was\nraised at 88 U/L");
const elsewhere = chunk("e", "Liver enzymes are listed below");

function callbacks() {
  return {
    signal: new AbortController().signal,
    onAnswerId: vi.fn(),
    onDelta: vi.fn(),
  };
}

describe("orderPassages", () => {
  it("puts passages containing the words first, ignoring line breaks", () => {
    expect(
      orderPassages("alt was raised", [elsewhere, onPage], [elsewhere]),
    ).toEqual([onPage, elsewhere]);
  });

  it("drops duplicates and stays within the limit", () => {
    const many = Array.from({ length: MAX_DEFINE_PASSAGES + 3 }, (_, index) =>
      chunk(`c${index}`, "ALT"),
    );
    const ordered = orderPassages("ALT", many, many);
    expect(ordered).toHaveLength(MAX_DEFINE_PASSAGES);
    expect(new Set(ordered.map((c) => c.id)).size).toBe(ordered.length);
  });
});

describe("runExplanation", () => {
  it("sends the report's passages when explaining", async () => {
    const search: Search = vi.fn(async () => [{ chunk: elsewhere, score: 1 }]);
    const explain = vi.fn(async () => "An enzyme made in the liver.");

    const outcome = await runExplanation({
      term: "ALT was raised",
      mode: "explain",
      chunks: [elsewhere, onPage],
      search,
      style: DEFAULT_STYLE,
      explain,
      ...callbacks(),
    });

    expect(outcome).toEqual({ kind: "done" });
    expect(explain).toHaveBeenCalledWith(
      expect.objectContaining({ passages: [onPage, elsewhere] }),
    );
  });

  it("sends nothing from the report for a dictionary definition", async () => {
    const search: Search = vi.fn(async () => []);
    const explain = vi.fn(async () => "A liver enzyme.");

    await runExplanation({
      term: "ALT",
      mode: "exact",
      chunks: [onPage],
      search,
      style: DEFAULT_STYLE,
      explain,
      ...callbacks(),
    });

    expect(search).not.toHaveBeenCalled();
    expect(explain).toHaveBeenCalledWith(
      expect.objectContaining({ passages: [], mode: "exact" }),
    );
  });

  it("stops before asking the model when closed during the search", async () => {
    const controller = new AbortController();
    const search: Search = async () => {
      controller.abort();
      return [];
    };
    const explain = vi.fn(async () => "never");

    const outcome = await runExplanation({
      term: "ALT",
      mode: "explain",
      chunks: [],
      search,
      style: DEFAULT_STYLE,
      explain,
      ...callbacks(),
      signal: controller.signal,
    });

    expect(outcome).toEqual({ kind: "cancelled" });
    expect(explain).not.toHaveBeenCalled();
  });

  it("turns a failed request into a message for the reader", async () => {
    const outcome = await runExplanation({
      term: "ALT",
      mode: "exact",
      chunks: [],
      search: null,
      style: DEFAULT_STYLE,
      explain: async () => {
        throw new TypeError("Failed to fetch");
      },
      ...callbacks(),
    });

    expect(outcome).toEqual({
      kind: "error",
      message: "That explanation did not come through. Try again.",
    });
  });
});

describe("runSimplify", () => {
  it("passes the cancel signal to the request", async () => {
    const controller = new AbortController();
    const simplify = vi.fn(async () => "Simpler.");

    await runSimplify({
      text: "Alanine aminotransferase is elevated.",
      style: DEFAULT_STYLE,
      simplify,
      ...callbacks(),
      signal: controller.signal,
    });

    expect(simplify).toHaveBeenCalledWith(
      expect.objectContaining({ signal: controller.signal }),
    );
  });

  it("reports a failure so the original can stay on screen", async () => {
    const outcome = await runSimplify({
      text: "Elevated.",
      style: DEFAULT_STYLE,
      simplify: async () => {
        throw new AiRequestFailedError("Busy.");
      },
      ...callbacks(),
    });

    expect(outcome).toEqual({ kind: "error", message: "Busy." });
  });
});
