import { describe, expect, it, vi } from "vitest";

import type { Chunk } from "@/lib/pdf";

import {
  batched,
  denseStrategy,
  embeddingText,
  indexDocument,
  indexFingerprint,
} from "./dense";
import { createMemoryVectorStore } from "./vectors";

function chunk(id: string, text: string, headings: string[] = []): Chunk {
  return { id, text, page: 1, endPage: 1, headings, kind: "prose" };
}

const CHUNKS = [
  chunk("p1#1", "Creatinine 170 umol/L.", ["Investigations"]),
  chunk("p1#2", "Ciprofloxacin 500 mg."),
];

/**
 * Stands in for a real model: two axes, one for lab values and one for
 * medicines, so the nearest chunk is obvious.
 */
const VECTORS: Record<string, number[]> = {
  "Investigations\nCreatinine 170 umol/L.": [1, 0],
  "Ciprofloxacin 500 mg.": [0, 1],
  labs: [1, 0],
  antibiotics: [0, 1],
};

const embed = (values: readonly string[]) =>
  Promise.resolve(values.map((value) => VECTORS[value] ?? [0, 0]));

async function indexed() {
  const store = createMemoryVectorStore();
  await indexDocument({ store, documentId: "doc", chunks: CHUNKS, embed });
  return denseStrategy({ store, documentId: "doc", embedQuery: embed });
}

describe("embeddingText", () => {
  it("puts the heading trail in front of the body", () => {
    expect(embeddingText(CHUNKS[0]!)).toBe(
      "Investigations\nCreatinine 170 umol/L.",
    );
  });

  it("is just the body when there is no heading", () => {
    expect(embeddingText(CHUNKS[1]!)).toBe("Ciprofloxacin 500 mg.");
  });
});

describe("indexDocument", () => {
  it("writes one record per chunk", async () => {
    const store = createMemoryVectorStore();
    const written = await indexDocument({
      store,
      documentId: "doc",
      chunks: CHUNKS,
      embed,
    });

    expect(written).toBe(2);
    expect(await store.has("doc")).toBe(true);
  });

  it("does not call the model for an empty document", async () => {
    const spy = vi.fn();
    const written = await indexDocument({
      store: createMemoryVectorStore(),
      documentId: "doc",
      chunks: [],
      embed: spy,
    });

    expect(written).toBe(0);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("denseStrategy", () => {
  it("finds the chunk nearest the query", async () => {
    const hits = await (await indexed())("labs", 5);
    expect(hits[0]?.chunk.id).toBe("p1#1");
  });

  it("matches a query that shares no words with the chunk", async () => {
    const hits = await (await indexed())("antibiotics", 1);
    expect(hits[0]?.chunk.id).toBe("p1#2");
  });

  it("marks passages at or above the bar as close, and keeps the rest", async () => {
    const store = createMemoryVectorStore();
    await indexDocument({ store, documentId: "doc", chunks: CHUNKS, embed });
    const strategy = denseStrategy({
      store,
      documentId: "doc",
      embedQuery: embed,
      closeScore: 0.5,
    });

    const hits = await strategy("labs", 5);
    expect(hits.map((hit) => [hit.chunk.id, hit.close])).toEqual([
      ["p1#1", true],
      ["p1#2", false],
    ]);
  });

  it("counts every passage as close without a bar", async () => {
    const hits = await (await indexed())("labs", 5);
    expect(hits.every((hit) => hit.close)).toBe(true);
  });

  it("returns nothing when the document was never indexed", async () => {
    const strategy = denseStrategy({
      store: createMemoryVectorStore(),
      documentId: "absent",
      embedQuery: embed,
    });

    expect(await strategy("labs", 5)).toEqual([]);
  });
});

describe("denseStrategy query cache", () => {
  it("embeds a repeated query once", async () => {
    const store = createMemoryVectorStore();
    await indexDocument({ store, documentId: "doc", chunks: CHUNKS, embed });
    const embedQuery = vi.fn(embed);
    const strategy = denseStrategy({ store, documentId: "doc", embedQuery });

    await strategy("labs", 5);
    await strategy("labs ", 5);
    await Promise.all([strategy("antibiotics", 5), strategy("antibiotics", 5)]);

    expect(embedQuery).toHaveBeenCalledTimes(2);
  });

  it("tries again after a failed embedding", async () => {
    const embedQuery = vi
      .fn<typeof embed>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockImplementation(embed);
    const strategy = denseStrategy({
      store: createMemoryVectorStore(),
      documentId: "doc",
      embedQuery,
    });

    await expect(strategy("labs", 5)).rejects.toThrow("offline");
    await expect(strategy("labs", 5)).resolves.toEqual([]);
    expect(embedQuery).toHaveBeenCalledTimes(2);
  });
});

describe("indexFingerprint", () => {
  it("is the same for the same chunks", () => {
    expect(indexFingerprint(CHUNKS)).toBe(indexFingerprint([...CHUNKS]));
    expect(indexFingerprint(CHUNKS)).toMatch(/^[0-9a-f]{8}$/);
  });

  it("changes when text, headings, pages or ids change", () => {
    const base = indexFingerprint(CHUNKS);
    const first = CHUNKS[0]!;
    const changed = [
      { ...first, text: "Creatinine 171 umol/L." },
      { ...first, headings: ["Results"] },
      { ...first, endPage: 2 },
      { ...first, id: "p1#9" },
    ];

    for (const variant of changed) {
      expect(indexFingerprint([variant, CHUNKS[1]!])).not.toBe(base);
    }
  });
});

describe("batched", () => {
  const echo = (values: readonly string[]) =>
    Promise.resolve(values.map((value) => [value.length]));

  it("splits by count and by characters, keeping order", async () => {
    const inner = vi.fn(echo);
    const progress = vi.fn();
    const embedAll = batched(inner, { values: 2, chars: 5 }, progress);

    const vectors = await embedAll(["a", "bb", "ccc", "dddd", "e"]);

    expect(vectors).toEqual([[1], [2], [3], [4], [1]]);
    expect(inner.mock.calls.map(([values]) => values)).toEqual([
      ["a", "bb"],
      ["ccc"],
      ["dddd", "e"],
    ]);
    expect(progress).toHaveBeenLastCalledWith(5, 5);
  });

  it("sends a value longer than the character limit on its own", async () => {
    const inner = vi.fn(echo);
    await batched(inner, { values: 10, chars: 3 })(["a", "toolong", "b"]);

    expect(inner.mock.calls.map(([values]) => values)).toEqual([
      ["a"],
      ["toolong"],
      ["b"],
    ]);
  });

  it("makes no call for nothing", async () => {
    const inner = vi.fn(echo);
    expect(await batched(inner, { values: 2, chars: 5 })([])).toEqual([]);
    expect(inner).not.toHaveBeenCalled();
  });
});
