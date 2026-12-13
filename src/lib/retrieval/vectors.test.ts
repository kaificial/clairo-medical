import { describe, expect, it } from "vitest";

import type { Chunk } from "@/lib/pdf";

import {
  cosineSimilarity,
  createMemoryVectorStore,
  DimensionMismatchError,
  toVector,
  withFallback,
  type VectorStore,
} from "./vectors";

describe("cosineSimilarity", () => {
  it("scores identical directions as 1", () => {
    expect(cosineSimilarity([1, 0, 1], [1, 0, 1])).toBeCloseTo(1);
  });

  it("ignores magnitude", () => {
    expect(cosineSimilarity([1, 2, 3], [10, 20, 30])).toBeCloseTo(1);
  });

  it("scores orthogonal vectors as 0 and opposites as -1", () => {
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosineSimilarity([1, 1], [-1, -1])).toBeCloseTo(-1);
  });

  it("ranks a closer vector higher", () => {
    const query = [1, 0];
    expect(cosineSimilarity(query, [0.9, 0.1])).toBeGreaterThan(
      cosineSimilarity(query, [0.2, 0.9]),
    );
  });

  it("treats a zero vector as unrelated rather than dividing by zero", () => {
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
  });

  it("rejects a dimension mismatch", () => {
    expect(() => cosineSimilarity([1, 2], [1, 2, 3])).toThrow(
      DimensionMismatchError,
    );
  });

  it("works on the float32 vectors the store holds", () => {
    const vector = toVector([1, 0]);

    expect(vector).toBeInstanceOf(Float32Array);
    expect(cosineSimilarity(vector, toVector([1, 0]))).toBeCloseTo(1);
  });
});

describe("createMemoryVectorStore", () => {
  const chunk = (id: string): Chunk => ({
    id,
    text: id,
    page: 1,
    endPage: 1,
    headings: [],
    kind: "prose",
  });

  it("ranks the nearest record first, per document", async () => {
    const store = createMemoryVectorStore();
    await store.put("doc", [
      { chunk: chunk("far"), vector: toVector([0, 1]) },
      { chunk: chunk("near"), vector: toVector([1, 0]) },
    ]);

    const hits = await store.search("doc", toVector([1, 0]));
    expect(hits.map((hit) => hit.chunk.id)).toEqual(["near", "far"]);
    expect(await store.has("doc")).toBe(true);
    expect(await store.search("other", toVector([1, 0]))).toEqual([]);
  });
});

describe("withFallback", () => {
  const chunk = (id: string): Chunk => ({
    id,
    text: id,
    page: 1,
    endPage: 1,
    headings: [],
    kind: "prose",
  });
  const records = [{ chunk: chunk("p1#1"), vector: toVector([1, 0]) }];

  const broken: VectorStore = {
    put: () => Promise.reject(new Error("QuotaExceededError")),
    search: () => Promise.reject(new Error("IndexedDB is not available")),
    has: () => Promise.reject(new Error("IndexedDB is not available")),
  };

  it("uses the first store while it works", async () => {
    const primary = createMemoryVectorStore();
    const backup = createMemoryVectorStore();
    const store = withFallback(primary, backup);

    await store.put("doc", records);

    expect(await primary.has("doc")).toBe(true);
    expect(await backup.has("doc")).toBe(false);
    expect((await store.search("doc", toVector([1, 0])))[0]?.chunk.id).toBe(
      "p1#1",
    );
  });

  it("keeps working in the backup when the first store fails", async () => {
    const store = withFallback(broken, createMemoryVectorStore());

    expect(await store.has("doc")).toBe(false);
    await store.put("doc", records);

    expect(await store.has("doc")).toBe(true);
    expect((await store.search("doc", toVector([1, 0])))[0]?.chunk.id).toBe(
      "p1#1",
    );
  });

  it("still reports a query from a different model", async () => {
    const store = withFallback(broken, createMemoryVectorStore());
    await store.put("doc", records);

    await expect(store.search("doc", toVector([1, 0, 0]))).rejects.toThrow(
      DimensionMismatchError,
    );
  });
});
