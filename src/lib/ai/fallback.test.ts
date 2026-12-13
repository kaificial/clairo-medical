import { APICallError, simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  firstThatAnswers,
  streamFirstThatAnswers,
  type NamedModel,
} from "./fallback";
import { describeAiFailure } from "./failure";
import type { ChatPrompt } from "./prompt";
import { TASKS } from "./tasks";

const prompt: ChatPrompt<"define"> = {
  task: "define",
  instructions: "Answer briefly.",
  messages: [{ role: "user", content: "What is potassium?" }],
};

const usage = {
  inputTokens: {
    total: 3,
    noCache: 3,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

type StreamPart =
  | { type: "text-delta"; id: string; delta: string }
  | { type: "error"; error: unknown };

function streaming(id: string, parts: StreamPart[]): NamedModel {
  const model = new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "text-start", id: "t" },
          ...parts,
          { type: "text-end", id: "t" },
          {
            type: "finish",
            finishReason: { unified: "stop", raw: undefined },
            usage,
          },
        ],
      }),
    }),
  });
  return { id, model };
}

function says(id: string, ...words: string[]): NamedModel {
  return streaming(
    id,
    words.map((delta) => ({ type: "text-delta", id: "t", delta })),
  );
}

function refuses(id: string, error = new Error("overloaded")): NamedModel {
  const model = new MockLanguageModelV4({
    doStream: async () => {
      throw error;
    },
    doGenerate: async () => {
      throw error;
    },
  });
  return { id, model };
}

/**
 * A model stuck in the provider's queue: it never says a word, and only stops
 * when it's told to.
 */
function stalls(id: string): NamedModel & { stopped: () => boolean } {
  let signal: AbortSignal | undefined;
  const model = new MockLanguageModelV4({
    doStream: ({ abortSignal }) => {
      signal = abortSignal;
      return new Promise((_, reject) => {
        abortSignal?.addEventListener("abort", () =>
          reject(abortSignal.reason),
        );
      });
    },
  });
  return { id, model, stopped: () => signal?.aborted === true };
}

function busy(id: string): NamedModel {
  return refuses(
    id,
    new APICallError({
      message: "The model is overloaded.",
      url: "https://example.test",
      requestBodyValues: {},
      statusCode: 503,
      isRetryable: true,
    }),
  );
}

async function collect(stream: AsyncIterable<string>): Promise<string> {
  let text = "";
  for await (const delta of stream) text += delta;
  return text;
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("streamFirstThatAnswers", () => {
  it("uses the main model when it answers", async () => {
    const { deltas, failure } = await streamFirstThatAnswers(
      [says("main", "Hello", " there"), says("backup", "Nope")],
      prompt,
    );

    expect(await collect(deltas)).toBe("Hello there");
    expect(failure()).toBeUndefined();
  });

  it("moves to the backup when the main model fails before answering", async () => {
    const { deltas, failure } = await streamFirstThatAnswers(
      [refuses("main"), says("backup", "From", " the backup")],
      prompt,
    );

    expect(await collect(deltas)).toBe("From the backup");
    expect(failure()).toBeUndefined();
    expect(console.warn).toHaveBeenCalledWith(
      "[ai] main failed, trying backup",
    );
  });

  it("keeps the partial answer and reports the error when a model breaks midway", async () => {
    const backup = says("backup", "Should not appear");
    const { deltas, failure } = await streamFirstThatAnswers(
      [
        streaming("main", [
          { type: "text-delta", id: "t", delta: "Half an" },
          { type: "error", error: new Error("connection reset") },
        ]),
        backup,
      ],
      prompt,
    );

    expect(await collect(deltas)).toBe("Half an");
    expect(failure()).toBeInstanceOf(Error);
    expect((backup.model as MockLanguageModelV4).doStreamCalls).toHaveLength(0);
  });

  it("says which model answered, whether it was a backup, and its usage", async () => {
    const main = await streamFirstThatAnswers(
      [says("main", "Hi"), says("backup", "No")],
      prompt,
    );
    await collect(main.deltas);
    expect(main.model).toBe("main");
    expect(main.fellBack).toBe(false);
    expect((await main.usage())?.outputTokens).toBe(5);

    const backup = await streamFirstThatAnswers(
      [refuses("main"), says("backup", "Yes")],
      prompt,
    );
    await collect(backup.deltas);
    expect(backup.model).toBe("backup");
    expect(backup.fellBack).toBe(true);

    const none = await streamFirstThatAnswers([refuses("main")], prompt);
    expect(none.model).toBeNull();
    expect(await none.usage()).toBeNull();
  });

  it("reports the last error when every model fails", async () => {
    const last = new Error("backup is down too");
    const { deltas, failure } = await streamFirstThatAnswers(
      [refuses("main"), refuses("backup", last)],
      prompt,
    );

    expect(await collect(deltas)).toBe("");
    expect(failure()).toBe(last);
  });
});

describe("streamFirstThatAnswers on a slow or abandoned answer", () => {
  const { firstWordMs } = TASKS.define;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("moves to the backup when the main model is slow to start", async () => {
    const main = stalls("main");
    const pending = streamFirstThatAnswers(
      [main, says("backup", "Quick")],
      prompt,
    );

    // A little past the deadline, so the backup's own stream gets to run.
    await vi.advanceTimersByTimeAsync(firstWordMs + 50);
    const { deltas, model, fellBack } = await pending;

    expect(await collect(deltas)).toBe("Quick");
    expect(model).toBe("backup");
    expect(fellBack).toBe(true);
    expect(main.stopped()).toBe(true);
    expect(console.warn).toHaveBeenCalledWith(
      "[ai] main failed, trying backup",
    );
  });

  it("gives the last model longer, then reports a timeout", async () => {
    let settled = false;
    const pending = streamFirstThatAnswers([stalls("only")], prompt).then(
      (answer) => {
        settled = true;
        return answer;
      },
    );

    await vi.advanceTimersByTimeAsync(firstWordMs);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(firstWordMs * 2);
    const { deltas, failure, model } = await pending;
    expect(await collect(deltas)).toBe("");
    expect(model).toBeNull();
    expect(describeAiFailure(failure()).kind).toBe("timeout");
  });

  it("stops the model at once when the reader goes away, without trying a backup", async () => {
    const reader = new AbortController();
    const main = stalls("main");
    const backup = says("backup", "Nobody is reading this");
    const pending = streamFirstThatAnswers([main, backup], prompt, {
      signal: reader.signal,
    });

    await vi.advanceTimersByTimeAsync(100);
    reader.abort();
    const { deltas, failure, model } = await pending;

    expect(await collect(deltas)).toBe("");
    expect(model).toBeNull();
    expect(failure()).toBeUndefined();
    expect(main.stopped()).toBe(true);
    expect((backup.model as MockLanguageModelV4).doStreamCalls).toHaveLength(0);
  });

  it("retries the last model once, and never when a backup is waiting", async () => {
    const alone = busy("alone");
    const lonely = streamFirstThatAnswers([alone], prompt);
    await vi.advanceTimersByTimeAsync(firstWordMs * 3);
    await lonely;
    expect((alone.model as MockLanguageModelV4).doStreamCalls).toHaveLength(2);

    const main = busy("main");
    const backed = streamFirstThatAnswers([main, says("backup", "Hi")], prompt);
    await vi.advanceTimersByTimeAsync(firstWordMs);
    await collect((await backed).deltas);
    expect((main.model as MockLanguageModelV4).doStreamCalls).toHaveLength(1);
  });
});

describe("firstThatAnswers", () => {
  it("returns the first success", async () => {
    const run = vi.fn(async ({ id }: NamedModel) => {
      if (id === "main") throw new Error("busy");
      return `answered by ${id}`;
    });

    await expect(
      firstThatAnswers([refuses("main"), says("backup")], run),
    ).resolves.toBe("answered by backup");
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("throws the last error when every model fails", async () => {
    const last = new Error("still busy");
    const run = vi.fn(async ({ id }: NamedModel) => {
      throw id === "backup" ? last : new Error("busy");
    });

    await expect(
      firstThatAnswers([refuses("main"), refuses("backup")], run),
    ).rejects.toBe(last);
  });

  it("stops at once when the reader has gone", async () => {
    const controller = new AbortController();
    controller.abort();
    const run = vi.fn(async () => {
      throw new Error("aborted");
    });

    await expect(
      firstThatAnswers(
        [refuses("main"), refuses("backup")],
        run,
        controller.signal,
      ),
    ).rejects.toThrow("aborted");
    expect(run).toHaveBeenCalledTimes(1);
  });
});
