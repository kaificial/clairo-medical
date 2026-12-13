import { describe, expect, it, vi } from "vitest";

import {
  createTracker,
  estimateCostMicros,
  streamOutcome,
  whenDone,
} from "./ledger";

describe("estimateCostMicros", () => {
  it("prices Claude Haiku per million tokens", () => {
    // 1,000 in at $1/M and 200 out at $5/M is $0.002, or 2,000 micros.
    expect(
      estimateCostMicros(
        "bedrock/us.anthropic.claude-haiku-4-5-20251001-v1:0",
        1_000,
        200,
      ),
    ).toBe(2_000);
  });

  it("counts Gemini's free tier as free, and an unknown model as unknown", () => {
    expect(estimateCostMicros("google/gemini-3.7-flash", 5_000, 500)).toBe(0);
    expect(estimateCostMicros("other/model", 10, 10)).toBeNull();
    expect(estimateCostMicros(null, 10, 10)).toBeNull();
  });
});

describe("createTracker", () => {
  it("records once, with latency, time to first word and an estimated cost", () => {
    let time = 1_000;
    const sink = vi.fn();
    const tracker = createTracker({
      id: "call-1",
      route: "chat",
      userId: "u1",
      sink,
      now: () => time,
    });

    tracker.set({
      model: "bedrock/us.anthropic.claude-haiku-4-5-20251001-v1:0",
      promptVersion: "chat-2",
    });
    time = 1_200;
    tracker.firstWord();
    time = 1_500;
    tracker.firstWord();
    time = 1_750;
    tracker.finish({ inputTokens: 1_000, outputTokens: 200, outcome: "ok" });
    tracker.finish({ outcome: "error" });

    expect(sink).toHaveBeenCalledTimes(1);
    expect(sink).toHaveBeenCalledWith(
      {
        route: "chat",
        userId: "u1",
        model: "bedrock/us.anthropic.claude-haiku-4-5-20251001-v1:0",
        promptVersion: "chat-2",
        inputTokens: 1_000,
        outputTokens: 200,
        costMicros: 2_000,
        latencyMs: 750,
        firstWordMs: 200,
        outcome: "ok",
        cached: false,
      },
      "call-1",
    );
  });

  it("charges nothing for an answer served from the cache", () => {
    const sink = vi.fn();
    createTracker({ id: "c", route: "define", userId: null, sink }).finish({
      cached: true,
      model: "bedrock/us.anthropic.claude-haiku-4-5-20251001-v1:0",
      inputTokens: 100,
    });
    expect(sink.mock.calls[0]?.[0]).toMatchObject({
      cached: true,
      costMicros: 0,
    });
  });
});

describe("streamOutcome", () => {
  it("names how an answer ended", () => {
    const base = {
      failure: null,
      busy: false,
      completed: true,
      fellBack: false,
    };
    expect(streamOutcome(base)).toBe("ok");
    expect(streamOutcome({ ...base, fellBack: true })).toBe("fallback");
    expect(streamOutcome({ ...base, completed: false })).toBe("aborted");
    expect(
      streamOutcome({ ...base, failure: new Error("x"), busy: true }),
    ).toBe("busy");
    expect(
      streamOutcome({ ...base, failure: new Error("x"), busy: false }),
    ).toBe("error");
  });
});

describe("whenDone", () => {
  async function* parts() {
    yield "a";
    yield "b";
  }

  it("reports a finished stream", async () => {
    const onDone = vi.fn();
    const seen: string[] = [];
    for await (const part of whenDone(parts(), onDone)) seen.push(part);
    expect(seen).toEqual(["a", "b"]);
    expect(onDone).toHaveBeenCalledWith(true);
  });

  it("reports a stream the reader abandoned", async () => {
    const onDone = vi.fn();
    const stream = whenDone(parts(), onDone);
    await stream.next();
    await stream.return(undefined);
    expect(onDone).toHaveBeenCalledWith(false);
  });
});
