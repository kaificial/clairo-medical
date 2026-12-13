import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";

import type { Chunk } from "@/lib/pdf";

import { createIndexedDbVectorStore } from "./indexeddb";
import {
  DimensionMismatchError,
  toVector,
  type VectorRecord,
  type VectorStore,
} from "./vectors";

function chunk(id: string): Chunk {
  return { id, text: id, page: 1, endPage: 1, headings: [], kind: "prose" };
}

function record(id: string, vector: number[]): VectorRecord {
  return { chunk: chunk(id), vector: toVector(vector) };
}

const RECORDS = [
  record("p1#1", [1, 0, 0]),
  record("p1#2", [0, 1, 0]),
  record("p2#1", [0.9, 0.1, 0]),
];

let store: VectorStore;

beforeEach(() => {
  store = createIndexedDbVectorStore({
    factory: new IDBFactory(),
    databaseName: "test-vectors",
  });
});

describe("createIndexedDbVectorStore", () => {
  it("returns nothing for a document it has never seen", async () => {
    expect(await store.search("missing", toVector([1, 0, 0]))).toEqual([]);
    expect(await store.has("missing")).toBe(false);
  });

  it("stores a document and reports that it holds it", async () => {
    await store.put("doc", RECORDS);
    expect(await store.has("doc")).toBe(true);
  });

  it("ranks the nearest vector first, with its chunk", async () => {
    await store.put("doc", RECORDS);
    const hits = await store.search("doc", toVector([1, 0, 0]));

    expect(hits.map((h) => h.chunk.id)).toEqual(["p1#1", "p2#1", "p1#2"]);
    expect(hits[0]?.score).toBeCloseTo(1);
    expect(hits[0]?.chunk.text).toBe("p1#1");
  });

  it("honours the limit", async () => {
    await store.put("doc", RECORDS);
    expect(await store.search("doc", toVector([1, 0, 0]), 2)).toHaveLength(2);
  });

  it("keeps documents apart", async () => {
    await store.put("a", [record("p1#1", [1, 0, 0])]);
    await store.put("b", [record("p9#9", [1, 0, 0])]);

    const hits = await store.search("b", toVector([1, 0, 0]));
    expect(hits.map((h) => h.chunk.id)).toEqual(["p9#9"]);
  });

  it("replaces a document rather than appending to it", async () => {
    await store.put("doc", RECORDS);
    await store.put("doc", [record("fresh", [1, 0, 0])]);

    const hits = await store.search("doc", toVector([1, 0, 0]), 10);
    expect(hits.map((h) => h.chunk.id)).toEqual(["fresh"]);
  });

  it("rejects a query embedded by a different model", async () => {
    await store.put("doc", RECORDS);

    await expect(store.search("doc", toVector([1, 0]))).rejects.toThrow(
      DimensionMismatchError,
    );
  });

  it("survives a reopen of the same database", async () => {
    const factory = new IDBFactory();
    const first = createIndexedDbVectorStore({ factory, databaseName: "keep" });
    await first.put("doc", RECORDS);

    const second = createIndexedDbVectorStore({
      factory,
      databaseName: "keep",
    });
    expect(await second.has("doc")).toBe(true);
  });

  it("can be created where IndexedDB does not exist, failing only on use", async () => {
    const detached = createIndexedDbVectorStore({ factory: undefined });

    await expect(detached.has("doc")).rejects.toThrow(/not available/);
  });

  it("searches a recently read document from memory", async () => {
    const factory = new IDBFactory();
    const reader = createIndexedDbVectorStore({ factory, databaseName: "mem" });
    const writer = createIndexedDbVectorStore({ factory, databaseName: "mem" });
    await writer.put("doc", RECORDS);
    await reader.search("doc", toVector([1, 0, 0]));

    // Another tab replaces it on disk. The reader still holds what it read,
    // which is the same vectors for the same key in real use.
    await writer.put("doc", [record("elsewhere", [1, 0, 0])]);
    const hits = await reader.search("doc", toVector([1, 0, 0]), 1);
    expect(hits[0]?.chunk.id).toBe("p1#1");
  });

  it("finds a document saved after a search that found nothing", async () => {
    expect(await store.search("doc", toVector([1, 0, 0]))).toEqual([]);
    await store.put("doc", RECORDS);
    expect(await store.search("doc", toVector([1, 0, 0]))).toHaveLength(3);
  });

  it("stores an empty document without breaking search", async () => {
    await store.put("doc", []);
    expect(await store.search("doc", toVector([1, 0, 0]))).toEqual([]);
  });
});

describe("keeping the store small", () => {
  function storeKeeping(keep: number, factory = new IDBFactory()) {
    let time = 0;
    const store = createIndexedDbVectorStore({
      factory,
      databaseName: "small",
      keep,
      now: () => (time += 1),
      isStale: (id) => id.startsWith("old:"),
    });
    return store;
  }

  it("keeps only the most recently used documents", async () => {
    const store = storeKeeping(2);
    await store.put("a", RECORDS);
    await store.put("b", RECORDS);
    await store.put("c", RECORDS);

    expect(await store.has("a")).toBe(false);
    expect(await store.has("b")).toBe(true);
    expect(await store.has("c")).toBe(true);
  });

  it("does not serve a pruned document from memory", async () => {
    const store = storeKeeping(1);
    await store.put("a", RECORDS);
    await store.search("a", toVector([1, 0, 0]));
    await store.put("b", RECORDS);

    expect(await store.search("a", toVector([1, 0, 0]))).toEqual([]);
  });

  it("counts opening a document as using it", async () => {
    const store = storeKeeping(2);
    await store.put("a", RECORDS);
    await store.put("b", RECORDS);
    expect(await store.has("a")).toBe(true);
    await store.put("c", RECORDS);

    expect(await store.has("b")).toBe(false);
    expect(await store.has("a")).toBe(true);
  });

  it("deletes stale ids the next time anything is saved", async () => {
    const store = storeKeeping(10);
    await store.put("old:report", RECORDS);
    await store.put("new", RECORDS);

    expect(await store.has("old:report")).toBe(false);
    expect(await store.has("new")).toBe(true);
  });

  // A browser that used Clairo before usage was tracked holds a version 1
  // database: vectors only, some under ids that are no longer used.
  it("upgrades an older database, keeping its vectors until there are too many", async () => {
    const factory = new IDBFactory();
    await new Promise<void>((resolve, reject) => {
      const opening = factory.open("small", 1);
      opening.onupgradeneeded = () =>
        opening.result.createObjectStore("documents", {
          keyPath: "documentId",
        });
      opening.onsuccess = () => {
        const db = opening.result;
        const tx = db.transaction("documents", "readwrite");
        for (const documentId of ["old:one", "kept-1", "kept-2"]) {
          tx.objectStore("documents").put({ documentId, records: RECORDS });
        }
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
      };
      opening.onerror = () => reject(opening.error);
    });

    const store = storeKeeping(2, factory);
    expect(await store.has("kept-1")).toBe(true);
    await store.put("fresh", RECORDS);

    expect(await store.has("old:one")).toBe(false);
    // kept-1 was opened, so kept-2, never opened since, is the one to go.
    expect(await store.has("kept-2")).toBe(false);
    expect(await store.has("kept-1")).toBe(true);
    expect(await store.has("fresh")).toBe(true);
  });
});

describe("when opening the database fails", () => {
  it("tries again on the next call instead of failing for good", async () => {
    const real = new IDBFactory();
    let attempts = 0;
    const flaky = {
      open(name: string, version?: number) {
        attempts += 1;
        if (attempts === 1) {
          const failed = {} as IDBOpenDBRequest & { error: DOMException };
          Object.defineProperty(failed, "error", {
            value: new DOMException("Blocked for a moment", "UnknownError"),
          });
          queueMicrotask(() => failed.onerror?.(new Event("error")));
          return failed;
        }
        return real.open(name, version);
      },
    } as unknown as IDBFactory;
    const retrying = createIndexedDbVectorStore({
      factory: flaky,
      databaseName: "test-vectors-retry",
    });

    await expect(retrying.has("p1")).rejects.toThrow("Blocked for a moment");
    expect(await retrying.has("p1")).toBe(false);
    expect(attempts).toBe(2);
  });
});
