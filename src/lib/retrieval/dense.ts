import type { Chunk } from "@/lib/pdf";

import type { Strategy } from "./search";
import { toVector, type VectorRecord, type VectorStore } from "./vectors";

/**
 * Turns texts into vectors, one per text and in the same order. The local model
 * and the cloud route both fit this shape.
 */
export type Embedder = (values: readonly string[]) => Promise<number[][]>;

/**
 * What we embed for a chunk: its heading trail, then the text. A bare row like
 * "ALT | 90 | IU/L" means a lot more to the model with "Investigations" in
 * front of it.
 */
export function embeddingText(chunk: Chunk): string {
  return [...chunk.headings, chunk.text].join("\n");
}

/**
 * A short fingerprint of exactly what gets embedded and returned for a
 * document. It goes in the store key, so when the PDF reader or the chunker
 * changes, old vectors and old chunk text are never served for the new chunks.
 * FNV-1a is enough here: it only has to tell apart versions of one file.
 */
export function indexFingerprint(chunks: readonly Chunk[]): string {
  let hash = 0x811c9dc5;
  for (const chunk of chunks) {
    const line = `${chunk.id}\u0000${chunk.page}-${chunk.endPage}\u0000${embeddingText(chunk)}\u0001`;
    for (let i = 0; i < line.length; i += 1) {
      hash ^= line.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Wraps an embedder so large inputs go out in several smaller calls, one after
 * another. A long report is more chunks than one request to the embed route
 * may carry, and smaller calls also let the caller show progress.
 */
export function batched(
  embed: Embedder,
  limits: { values: number; chars: number },
  onProgress?: (done: number, total: number) => void,
): Embedder {
  return async (values) => {
    const vectors: number[][] = [];
    let batch: string[] = [];
    let chars = 0;

    async function send() {
      if (batch.length === 0) return;
      vectors.push(...(await embed(batch)));
      onProgress?.(vectors.length, values.length);
      batch = [];
      chars = 0;
    }

    for (const value of values) {
      if (
        batch.length >= limits.values ||
        (batch.length > 0 && chars + value.length > limits.chars)
      ) {
        await send();
      }
      batch.push(value);
      chars += value.length;
    }
    await send();
    return vectors;
  };
}

/**
 * Embeds a document's chunks and saves them. Returns how many were written, so
 * an empty document can be told apart from an indexed one.
 */
export async function indexDocument({
  store,
  documentId,
  chunks,
  embed,
}: {
  store: VectorStore;
  documentId: string;
  chunks: readonly Chunk[];
  embed: Embedder;
}): Promise<number> {
  if (chunks.length === 0) return 0;

  const vectors = await embed(chunks.map(embeddingText));
  const records: VectorRecord[] = chunks.flatMap((chunk, index) => {
    const vector = vectors[index];
    return vector ? [{ chunk, vector: toVector(vector) }] : [];
  });

  await store.put(documentId, records);
  return records.length;
}

/** How many query vectors a strategy remembers. */
const QUERY_CACHE = 64;

/**
 * Nearest neighbour search over an indexed document. Some models embed a
 * question differently from a passage, so questions get their own embedder.
 *
 * Query vectors are remembered, so a query typed again, or a term the explain
 * popover and the chat both look up, costs no second model or network call.
 * A query already being embedded is shared rather than sent twice.
 *
 * Nearest neighbour search always has a nearest passage, even for a question
 * the report can't answer. So passages are never dropped for a low score, which
 * on the eval always cost real answers too; instead those scoring at least
 * `closeScore` are marked as close matches. The bar is per model, since each
 * spreads its similarities differently. Without one every passage counts as
 * close, which is how a model nobody has measured behaves.
 */
export function denseStrategy({
  store,
  documentId,
  embedQuery,
  closeScore = -Infinity,
}: {
  store: VectorStore;
  documentId: string;
  embedQuery: Embedder;
  closeScore?: number;
}): Strategy {
  const cache = new Map<string, Promise<Float32Array | null>>();

  function queryVector(query: string): Promise<Float32Array | null> {
    const key = query.trim();
    const cached = cache.get(key);
    if (cached) {
      // Refresh its place, so the cache drops the least recently used.
      cache.delete(key);
      cache.set(key, cached);
      return cached;
    }

    const pending = embedQuery([key]).then(([vector]) =>
      vector ? toVector(vector) : null,
    );
    pending.catch(() => {
      if (cache.get(key) === pending) cache.delete(key);
    });
    cache.set(key, pending);
    if (cache.size > QUERY_CACHE) {
      cache.delete(cache.keys().next().value as string);
    }
    return pending;
  }

  return async (query, limit) => {
    const vector = await queryVector(query);
    if (!vector) return [];
    const hits = await store.search(documentId, vector, limit);
    return hits.map((hit) => ({ ...hit, close: hit.score >= closeScore }));
  };
}
