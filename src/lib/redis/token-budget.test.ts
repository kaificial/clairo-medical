import { describe, expect, it, vi } from "vitest";

import {
  DAILY_TOKEN_BUDGET,
  overTokenBudget,
  spendTokens,
  type CounterStore,
} from "./token-budget";

function memoryStore(): CounterStore {
  const data = new Map<string, number>();
  return {
    get: async <T>(name: string) => (data.get(name) ?? null) as T | null,
    incrby: async (name, amount) => {
      const next = (data.get(name) ?? 0) + amount;
      data.set(name, next);
      return next;
    },
    expire: async () => 1,
  };
}

describe("token budget", () => {
  const day = new Date("2026-10-23T12:00:00Z");

  it("allows use until the day's budget is spent, then refuses", async () => {
    const store = memoryStore();
    expect(await overTokenBudget(store, "u1", day)).toBe(false);

    await spendTokens(store, "u1", DAILY_TOKEN_BUDGET - 1, day);
    expect(await overTokenBudget(store, "u1", day)).toBe(false);

    await spendTokens(store, "u1", 1, day);
    expect(await overTokenBudget(store, "u1", day)).toBe(true);

    // Someone else, and the next day, start fresh.
    expect(await overTokenBudget(store, "u2", day)).toBe(false);
    expect(
      await overTokenBudget(store, "u1", new Date("2026-10-24T12:00:00Z")),
    ).toBe(false);
  });

  it("never blocks a reader because Redis is down", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const broken: CounterStore = {
      get: () => Promise.reject(new Error("down")),
      incrby: () => Promise.reject(new Error("down")),
      expire: () => Promise.reject(new Error("down")),
    };
    expect(await overTokenBudget(broken, "u1", day)).toBe(false);
    await expect(spendTokens(broken, "u1", 10, day)).resolves.toBeUndefined();
  });
});
