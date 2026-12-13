import type { ActionItem } from "@/lib/actions";
import { createLocalEmbedder } from "@/lib/embeddings";
import type { LabRow } from "@/lib/labs/types";
import type { Chunk } from "@/lib/pdf";
import { embeddingText } from "@/lib/retrieval/dense";

import type { LibraryHit, SavedReading } from "./contract";
import { buildSavePayload, savedPassages, sourceKey } from "./payload";

const local = createLocalEmbedder();

/** A library request that reached the server and was refused or failed. */
export class LibraryError extends Error {
  override name = "LibraryError";

  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/**
 * Prefers the server's explanation. Anything else, a dropped connection or the
 * on-device model failing for instance, gets the component's own wording.
 */
export function libraryFailureMessage(
  cause: unknown,
  fallback: string,
): string {
  return cause instanceof LibraryError ? cause.message : fallback;
}

async function call<T>(endpoint: string, init?: RequestInit): Promise<T> {
  const response = await fetch(endpoint, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  if (!response.ok) {
    let message = `The request failed (${response.status}).`;
    try {
      const { error } = (await response.json()) as { error?: unknown };
      if (typeof error === "string") message = error;
    } catch {
      // Not every failure has a JSON body. The status code still helps.
    }
    throw new LibraryError(message, response.status);
  }
  return response.status === 204
    ? (undefined as T)
    : ((await response.json()) as T);
}

export type SaveStage =
  | { stage: "downloading"; loaded: number; total: number }
  | { stage: "embedding"; done: number; total: number }
  | { stage: "sending" };

/**
 * Embeds the passages on this device, then sends the lab rows, passages and
 * vectors to the reader's account. The PDF never leaves the browser.
 */
export async function saveToLibrary({
  title,
  documentId,
  pageCount,
  labRows,
  actions = [],
  chunks,
  onStage,
}: {
  title: string;
  documentId: string;
  pageCount: number;
  labRows: readonly LabRow[];
  actions?: readonly ActionItem[];
  chunks: readonly Chunk[];
  onStage?: (stage: SaveStage) => void;
}): Promise<{ id: string; dropped: number }> {
  const kept = savedPassages(chunks);
  const vectors = await local.passages(kept.map(embeddingText), (progress) =>
    onStage?.(
      progress.stage === "download"
        ? {
            stage: "downloading",
            loaded: progress.loaded,
            total: progress.total,
          }
        : { stage: "embedding", done: progress.done, total: progress.total },
    ),
  );

  const { payload, dropped } = buildSavePayload({
    title,
    key: await sourceKey(documentId),
    pageCount,
    embeddingModel: `local:${local.model.key}`,
    labRows,
    actions,
    chunks,
    vectors,
  });

  onStage?.({ stage: "sending" });
  const { id } = await call<{ id: string }>("/api/reports", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return { id, dropped };
}

/** Searches every saved report, turning the query into a vector on device. */
export async function searchLibrary(query: string): Promise<LibraryHit[]> {
  const [vector] = await local.query([query]);
  if (!vector) return [];
  const { hits } = await call<{ hits: LibraryHit[] }>("/api/library/search", {
    method: "POST",
    body: JSON.stringify({ query, vector: [...vector] }),
  });
  return hits;
}

export async function labHistory(analyte?: string): Promise<SavedReading[]> {
  const query = analyte ? `?analyte=${encodeURIComponent(analyte)}` : "";
  const { readings } = await call<{ readings: SavedReading[] }>(
    `/api/labs/history${query}`,
  );
  return readings;
}

export function deleteSavedReport(id: string): Promise<void> {
  return call<void>(`/api/reports/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function deleteAllSavedReports(): Promise<{ deleted: number }> {
  return call<{ deleted: number }>("/api/reports", { method: "DELETE" });
}

export function markStepDone(id: string, done: boolean): Promise<void> {
  return call<void>(`/api/steps/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ done }),
  });
}
