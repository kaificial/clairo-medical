import { describe, expect, it, vi } from "vitest";

import {
  createMemoryAnswerStore,
  definitionKey,
  readCached,
  recording,
  writeCached,
  type AnswerStore,
} from "./answer-cache";

function memoryStore(): AnswerStore & { data: Map<string, { text: string }> } {
  const data = new Map<string, { text: string }>();
  return {
    data,
    get: async (key) => data.get(key) ?? null,
    set: async (key, value) => data.set(key, value),
  };
}

async function collect(stream: AsyncIterable<string>): Promise<string[]> {
  const parts: string[] = [];
  for await (const part of stream) parts.push(part);
  return parts;
}

async function* parts(...values: string[]) {
  yield* values;
}

describe("definitionKey", () => {
  const base = { term: "ALT", models: "google/a", promptVersion: "exact-1" };

  it("ignores case and spacing in the term", () => {
    expect(definitionKey(base)).toBe(
      definitionKey({ ...base, term: "  alt " }),
    );
  });

  it("changes with the models or the prompt version", () => {
    const key = definitionKey(base);
    expect(definitionKey({ ...base, models: "google/b" })).not.toBe(key);
    expect(definitionKey({ ...base, promptVersion: "exact-2" })).not.toBe(key);
  });

  it("does not contain the term itself", () => {
    expect(definitionKey({ ...base, term: "hemoglobin" })).not.toMatch(
      /hemoglobin/,
    );
  });
});

describe("answer cache", () => {
  it("records a finished answer and replays it", async () => {
    const store = memoryStore();
    const onComplete = vi.fn((text: string) => writeCached(store, "k", text));

    expect(
      await collect(recording(parts("A ", "liver ", "enzyme."), onComplete)),
    ).toEqual(["A ", "liver ", "enzyme."]);
    await onComplete.mock.results[0]?.value;

    expect(await readCached(store, "k")).toBe("A liver enzyme.");
  });

  it("does not record an answer the reader abandoned", async () => {
    const onComplete = vi.fn();
    const stream = recording(parts("A ", "liver"), onComplete);
    await stream.next();
    await stream.return(undefined);

    expect(onComplete).not.toHaveBeenCalled();
  });

  it("treats a broken cache as a miss", async () => {
    const broken: AnswerStore = {
      get: () => Promise.reject(new Error("down")),
      set: () => Promise.reject(new Error("down")),
    };
    vi.spyOn(console, "warn").mockImplementation(() => {});

    expect(await readCached(broken, "k")).toBeNull();
    await expect(writeCached(broken, "k", "text")).resolves.toBeUndefined();
  });
});

describe("createMemoryAnswerStore", () => {
  it("serves what it was given until it expires", async () => {
    let time = 0;
    const store = createMemoryAnswerStore({ now: () => time });
    await store.set("k", { text: "A blood test." }, { ex: 60 });

    expect(await store.get("k")).toEqual({ text: "A blood test." });
    time = 61_000;
    expect(await store.get("k")).toBeNull();
  });

  it("drops the least recently used entry when full", async () => {
    const store = createMemoryAnswerStore({ capacity: 2 });
    await store.set("a", { text: "a" }, { ex: 60 });
    await store.set("b", { text: "b" }, { ex: 60 });
    await store.get("a");
    await store.set("c", { text: "c" }, { ex: 60 });

    expect(await store.get("a")).toEqual({ text: "a" });
    expect(await store.get("b")).toBeNull();
    expect(await store.get("c")).toEqual({ text: "c" });
  });
});
