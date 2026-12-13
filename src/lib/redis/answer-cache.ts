import { createHash } from "node:crypto";

/** The part of a Redis client the cache needs, so tests can pass a fake. */
export interface AnswerStore {
  get(key: string): Promise<{ text: string } | null>;
  set(
    key: string,
    value: { text: string },
    options: { ex: number },
  ): Promise<unknown>;
}

const THIRTY_DAYS = 30 * 24 * 60 * 60;

/**
 * Without Redis (a laptop, or a site that never set it up) definitions are
 * kept in this server instance instead. Each instance keeps its own, and they
 * go when it stops, which is fine for a cache.
 */
export function createMemoryAnswerStore({
  capacity = 200,
  now = Date.now,
}: { capacity?: number; now?: () => number } = {}): AnswerStore {
  const entries = new Map<string, { text: string; expires: number }>();

  return {
    async get(key) {
      const entry = entries.get(key);
      if (!entry) return null;
      entries.delete(key);
      if (entry.expires <= now()) return null;
      entries.set(key, entry);
      return { text: entry.text };
    },
    async set(key, { text }, { ex }) {
      entries.delete(key);
      entries.set(key, { text, expires: now() + ex * 1000 });
      for (const oldest of entries.keys()) {
        if (entries.size <= capacity) break;
        entries.delete(oldest);
      }
    },
  };
}

function normalizeTerm(term: string): string {
  return term.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Only exact definitions are cached. They never see the report, just the
 * highlighted term, so nothing from anyone's document can end up in the cache.
 * The models and prompt version are part of the key, so changing either one
 * starts fresh instead of serving answers written under the old rules.
 */
export function definitionKey({
  term,
  models,
  promptVersion,
}: {
  term: string;
  models: string;
  promptVersion: string;
}): string {
  const hash = createHash("sha256")
    .update(JSON.stringify([normalizeTerm(term), models, promptVersion]))
    .digest("hex");
  return `clairo:define:${hash}`;
}

/** A cache that can't be reached is treated as a miss, never as an error. */
export async function readCached(
  store: AnswerStore,
  key: string,
): Promise<string | null> {
  try {
    const hit = await store.get(key);
    return typeof hit?.text === "string" && hit.text.length > 0
      ? hit.text
      : null;
  } catch (cause) {
    console.warn(`[cache] read failed. ${String(cause)}`);
    return null;
  }
}

export async function* replay(text: string): AsyncGenerator<string> {
  yield text;
}

/**
 * Passes the answer through untouched and, once it has finished, hands the
 * whole text to `onComplete`. A stream the reader abandons halfway never
 * reaches that point, so a partial answer is never cached.
 */
export async function* recording(
  deltas: AsyncIterable<string>,
  onComplete: (text: string) => void,
): AsyncGenerator<string> {
  let text = "";
  for await (const delta of deltas) {
    text += delta;
    yield delta;
  }
  onComplete(text);
}

export function writeCached(
  store: AnswerStore,
  key: string,
  text: string,
): Promise<void> {
  return store
    .set(key, { text }, { ex: THIRTY_DAYS })
    .then(() => undefined)
    .catch((cause: unknown) => {
      console.warn(`[cache] write failed. ${String(cause)}`);
    });
}
