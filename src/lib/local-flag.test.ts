import { afterEach, describe, expect, it, vi } from "vitest";

import { localFlag } from "./local-flag";

function fakeWindow(storage: Map<string, string> | null) {
  const events = new EventTarget();
  const blocked = () => {
    throw new Error("blocked");
  };
  vi.stubGlobal("window", {
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
    localStorage: storage
      ? {
          getItem: (key: string) => storage.get(key) ?? null,
          setItem: (key: string, value: string) => storage.set(key, value),
          removeItem: (key: string) => storage.delete(key),
        }
      : { getItem: blocked, setItem: blocked, removeItem: blocked },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("localFlag", () => {
  it("saves the setting and tells subscribers", () => {
    const storage = new Map<string, string>();
    fakeWindow(storage);
    const flag = localFlag("test:flag");
    const changed = vi.fn();
    const stop = flag.subscribe(changed);

    expect(flag.get()).toBe(false);
    flag.set(true);
    expect(flag.get()).toBe(true);
    expect(storage.get("test:flag")).toBe("1");
    expect(changed).toHaveBeenCalledTimes(1);

    stop();
    flag.set(false);
    expect(flag.get()).toBe(false);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("keeps the setting in memory when storage is blocked", () => {
    fakeWindow(null);
    const flag = localFlag("test:flag");

    expect(flag.get()).toBe(false);
    expect(() => flag.set(true)).not.toThrow();
    expect(flag.get()).toBe(true);
  });
});
