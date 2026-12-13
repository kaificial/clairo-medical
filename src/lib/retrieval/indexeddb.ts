import { nearest, type VectorRecord, type VectorStore } from "./vectors";

const DATABASE = "clairo-vectors";
const STORE = "documents";
/**
 * When each document was last opened. Kept apart from the vectors so marking
 * a document as used is a tiny write, not a rewrite of every vector.
 */
const USAGE = "usage";
const BY_USE = "usedAt";

/**
 * A document's vectors take about a megabyte. This many of the most recently
 * used are kept; older ones are deleted, and are simply made again if that
 * file is opened later.
 */
const KEEP_DOCUMENTS = 20;

/**
 * How many documents' vectors stay in memory after a search. Searching runs on
 * every pause in typing, and reading a document back from IndexedDB means
 * copying all of its vectors each time.
 */
const KEEP_IN_MEMORY = 2;

interface StoredDocument {
  documentId: string;
  records: VectorRecord[];
}

interface Usage {
  documentId: string;
  usedAt: number;
}

function settle<T>(source: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    source.onsuccess = () => resolve(source.result);
    source.onerror = () => reject(source.error ?? new Error("IndexedDB error"));
  });
}

function committed(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error("Transaction aborted"));
    tx.onerror = () => reject(tx.error ?? new Error("Transaction failed"));
  });
}

/**
 * Keeps vectors in the browser's IndexedDB, so reopening a file reuses the
 * embeddings computed last time. Each document is read back whole and scanned
 * in memory, which is quick at a few hundred chunks; the last few searched
 * stay in memory between searches. Only the most recently used documents are
 * kept on disk, so the store can't grow without end.
 */
export function createIndexedDbVectorStore(
  options: {
    factory?: IDBFactory;
    databaseName?: string;
    keep?: number;
    now?: () => number;
    /**
     * Ids that can never be asked for again (an older id format, say). They
     * are deleted the next time anything is saved.
     */
    isStale?: (documentId: string) => boolean;
  } = {},
): VectorStore {
  const keep = options.keep ?? KEEP_DOCUMENTS;
  const now = options.now ?? Date.now;
  let open: Promise<IDBDatabase> | null = null;
  const loaded = new Map<string, readonly VectorRecord[]>();

  function remember(documentId: string, records: readonly VectorRecord[]) {
    loaded.delete(documentId);
    loaded.set(documentId, records);
    if (loaded.size > KEEP_IN_MEMORY) {
      loaded.delete(loaded.keys().next().value as string);
    }
  }

  function database(): Promise<IDBDatabase> {
    // Look up IndexedDB on first use rather than here. Client components still
    // render once on the server, where there's no IndexedDB.
    const factory = options.factory ?? globalThis.indexedDB;
    if (!factory) {
      return Promise.reject(
        new Error("IndexedDB is not available in this environment."),
      );
    }

    if (open) return open;

    const attempt = new Promise<IDBDatabase>((resolve, reject) => {
      // Version 2 added the usage store. A browser holding version 1 keeps its
      // vectors; they count as least recently used until opened again.
      const opening = factory.open(options.databaseName ?? DATABASE, 2);
      opening.onupgradeneeded = () => {
        const db = opening.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: "documentId" });
        }
        if (!db.objectStoreNames.contains(USAGE)) {
          db.createObjectStore(USAGE, { keyPath: "documentId" }).createIndex(
            BY_USE,
            "usedAt",
          );
        }
      };
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () =>
        reject(opening.error ?? new Error("Could not open IndexedDB"));
    });
    // Forget a failed open so the next search tries again, instead of one
    // hiccup breaking search until the page reloads.
    attempt.catch(() => {
      if (open === attempt) open = null;
    });
    open = attempt;
    return open;
  }

  /**
   * A document's records, from memory when it was searched or saved lately.
   * A document that isn't stored is not remembered, so it is looked for again
   * once something saves it.
   */
  async function read(documentId: string): Promise<readonly VectorRecord[]> {
    const cached = loaded.get(documentId);
    if (cached) {
      remember(documentId, cached);
      return cached;
    }

    const tx = (await database()).transaction(STORE, "readonly");
    const stored = await settle<StoredDocument | undefined>(
      tx.objectStore(STORE).get(documentId),
    );
    if (!stored) return [];
    remember(documentId, stored.records);
    return stored.records;
  }

  /**
   * Deletes stale documents, then the least recently used beyond `keep`.
   * Documents saved before usage was tracked have no usage entry and go
   * first. Reads keys only, never the vectors themselves.
   */
  async function prune(tx: IDBTransaction): Promise<void> {
    const documents = tx.objectStore(STORE);
    const usage = tx.objectStore(USAGE);

    const all = (await settle(documents.getAllKeys())).map(String);
    const byUse = (await settle(usage.index(BY_USE).getAllKeys())).map(String);
    const tracked = new Set(byUse);
    const oldestFirst = [...all.filter((id) => !tracked.has(id)), ...byUse];

    const doomed = new Set(all.filter((id) => options.isStale?.(id)));
    const remaining = oldestFirst.filter((id) => !doomed.has(id));
    for (const id of remaining.slice(0, Math.max(0, remaining.length - keep))) {
      doomed.add(id);
    }

    for (const id of doomed) {
      documents.delete(id);
      usage.delete(id);
      loaded.delete(id);
    }
  }

  return {
    async put(documentId, records) {
      const tx = (await database()).transaction([STORE, USAGE], "readwrite");
      const done = committed(tx);
      const entry: StoredDocument = { documentId, records: [...records] };
      const used: Usage = { documentId, usedAt: now() };
      tx.objectStore(STORE).put(entry);
      tx.objectStore(USAGE).put(used);
      // Remembered before pruning, so a document pruned straight away (a stale
      // id) is forgotten again rather than served from memory.
      remember(documentId, entry.records);
      try {
        await prune(tx);
        await done;
      } catch (cause) {
        loaded.delete(documentId);
        throw cause;
      }
    },

    async search(documentId, query, limit) {
      return nearest(await read(documentId), query, limit);
    },

    /** Also marks the document as just used, since it is about to be. */
    async has(documentId) {
      const tx = (await database()).transaction([STORE, USAGE], "readwrite");
      const done = committed(tx);
      const key = await settle(tx.objectStore(STORE).getKey(documentId));
      if (key !== undefined) {
        const used: Usage = { documentId, usedAt: now() };
        tx.objectStore(USAGE).put(used);
      }
      await done;
      return key !== undefined;
    },
  };
}
