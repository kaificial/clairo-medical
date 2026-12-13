import { afterEach, describe, expect, it, vi } from "vitest";

import { TimeoutError, withTimeout } from "./timeout";

afterEach(() => {
  vi.useRealTimers();
});

describe("withTimeout", () => {
  it("returns the value when the promise is quick enough", async () => {
    await expect(withTimeout(Promise.resolve("done"), 1_000)).resolves.toBe(
      "done",
    );
  });

  it("passes the promise's own error through", async () => {
    const failure = new Error("broke");
    await expect(withTimeout(Promise.reject(failure), 1_000)).rejects.toBe(
      failure,
    );
  });

  it("gives up with a TimeoutError when the promise is too slow", async () => {
    vi.useFakeTimers();
    const waiting = withTimeout(new Promise(() => {}), 50);
    const settled = expect(waiting).rejects.toBeInstanceOf(TimeoutError);
    await vi.advanceTimersByTimeAsync(50);
    await settled;
  });

  it("clears its timer once the promise settles", async () => {
    vi.useFakeTimers();
    await withTimeout(Promise.resolve(1), 10_000);
    await withTimeout(Promise.reject(new Error("no")), 10_000).catch(() => {});
    expect(vi.getTimerCount()).toBe(0);
  });
});
