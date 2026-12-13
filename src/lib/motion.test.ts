import { afterEach, describe, expect, it, vi } from "vitest";

import { motionPaused, motionStill, setMotionPaused } from "./motion";

function fakeWindow({
  reduce = false,
  storage = new Map<string, string>() as Map<string, string> | null,
} = {}) {
  const events = new EventTarget();
  const query = Object.assign(new EventTarget(), { matches: reduce });
  vi.stubGlobal("window", {
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
    matchMedia: () => query,
    localStorage: storage
      ? {
          getItem: (key: string) => storage.get(key) ?? null,
          setItem: (key: string, value: string) => storage.set(key, value),
          removeItem: (key: string) => storage.delete(key),
        }
      : {
          getItem: () => {
            throw new Error("blocked");
          },
          setItem: () => {
            throw new Error("blocked");
          },
          removeItem: () => {
            throw new Error("blocked");
          },
        },
  });
  return query;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("motionStill", () => {
  it("moves by default", () => {
    fakeWindow();
    expect(motionPaused()).toBe(false);
    expect(motionStill().matches).toBe(false);
  });

  it("holds still when the system asks for less motion", () => {
    fakeWindow({ reduce: true });
    expect(motionStill().matches).toBe(true);
  });

  it("holds still once the reader pauses, and tells its listeners", () => {
    fakeWindow();
    const still = motionStill();
    const changed = vi.fn();
    still.addEventListener("change", changed);

    setMotionPaused(true);
    expect(still.matches).toBe(true);
    expect(changed).toHaveBeenCalledTimes(1);

    setMotionPaused(false);
    expect(still.matches).toBe(false);
    expect(changed).toHaveBeenCalledTimes(2);

    still.removeEventListener("change", changed);
    setMotionPaused(true);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it("passes on a change to the system setting", () => {
    const query = fakeWindow();
    const still = motionStill();
    const changed = vi.fn();
    still.addEventListener("change", changed);
    query.dispatchEvent(new Event("change"));
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("still pauses when storage is blocked, until the page is left", () => {
    fakeWindow({ storage: null });
    expect(() => setMotionPaused(true)).not.toThrow();
    expect(motionStill().matches).toBe(true);
    setMotionPaused(false);
    expect(motionStill().matches).toBe(false);
  });
});
