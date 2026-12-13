/**
 * Request limits count calls, but one long chat can cost as much as fifty
 * definitions. This caps how many tokens one signed-in reader can use in a
 * day, so a single heavy user can't run up the bill.
 */
export const DAILY_TOKEN_BUDGET = 300_000;

/** The part of a Redis client this needs, so tests can pass a fake. */
export interface CounterStore {
  get<T>(key: string): Promise<T | null>;
  incrby(key: string, amount: number): Promise<number>;
  expire(key: string, seconds: number): Promise<unknown>;
}

function key(userId: string, now: Date): string {
  return `clairo:tokens:${userId}:${now.toISOString().slice(0, 10)}`;
}

/** True when today's budget is spent. A store that fails never blocks. */
export async function overTokenBudget(
  store: CounterStore,
  userId: string,
  now = new Date(),
): Promise<boolean> {
  try {
    const used = Number((await store.get<number>(key(userId, now))) ?? 0);
    return used >= DAILY_TOKEN_BUDGET;
  } catch {
    return false;
  }
}

export async function spendTokens(
  store: CounterStore,
  userId: string,
  tokens: number,
  now = new Date(),
): Promise<void> {
  if (tokens <= 0) return;
  try {
    const name = key(userId, now);
    await store.incrby(name, Math.round(tokens));
    // Two days, so the key outlives the day it counts even across time zones.
    await store.expire(name, 2 * 24 * 60 * 60);
  } catch (cause) {
    console.warn(`[budget] could not count tokens. ${String(cause)}`);
  }
}
