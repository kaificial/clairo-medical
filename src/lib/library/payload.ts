import {
  MAX_HEADING_CHARS,
  MAX_LAB_FIELD_CHARS,
  MAX_PASSAGE_CHARS,
  MAX_SAVED_ACTIONS,
  MAX_SAVED_LAB_ROWS,
  MAX_SAVED_PASSAGES,
  MAX_TITLE_CHARS,
} from "@/lib/api-contract";
import type { ActionItem } from "@/lib/actions";
import type { SaveReportInput } from "@/lib/db/inputs";
import { sha256Hex } from "@/lib/hash";
import type { LabRow } from "@/lib/labs/types";
import type { Chunk } from "@/lib/pdf";

/**
 * Four decimals is far more precision than cosine similarity needs, and it
 * makes the request about a third of the size.
 */
export function roundVector(vector: readonly number[]): number[] {
  return vector.map((value) => Math.round(value * 10_000) / 10_000);
}

/**
 * The key the server stores to tell "the same file again". The viewer's id is
 * already a fingerprint of the file's contents (see documentIdFor); hashing it
 * once more gives every id, the bundled sample's included, the same fixed
 * 64 character shape the server expects.
 */
export async function sourceKey(documentId: string): Promise<string> {
  return sha256Hex(new TextEncoder().encode(documentId));
}

/**
 * The passages a report keeps when saved: the first MAX_SAVED_PASSAGES. Only
 * these are embedded, so a long report doesn't make the reader wait for
 * vectors that would be thrown away.
 */
export function savedPassages<T>(chunks: readonly T[]): T[] {
  return chunks.slice(0, MAX_SAVED_PASSAGES);
}

/**
 * Whether a lab result fits what the server stores. One that does not is a
 * misread cell, and sending it would make the server refuse the whole save.
 */
function fitsSave(row: LabRow): boolean {
  return (
    row.name.length > 0 &&
    row.name.length <= MAX_LAB_FIELD_CHARS.name &&
    row.valueText.length <= MAX_LAB_FIELD_CHARS.valueText &&
    (row.unit ?? "").length <= MAX_LAB_FIELD_CHARS.unit &&
    (row.date ?? "").length <= MAX_LAB_FIELD_CHARS.date &&
    (row.printedRangeText ?? "").length <= MAX_LAB_FIELD_CHARS.printedRangeText
  );
}

/**
 * Pairs each passage with its vector. A very long report keeps its first
 * MAX_SAVED_PASSAGES passages, and `dropped` says how many were left out so
 * the reader can be told.
 */
export function buildSavePayload({
  title,
  key,
  pageCount,
  embeddingModel,
  labRows,
  actions = [],
  chunks,
  vectors,
}: {
  title: string;
  key: string;
  pageCount: number;
  embeddingModel: string;
  labRows: readonly LabRow[];
  actions?: readonly ActionItem[];
  chunks: readonly Chunk[];
  vectors: readonly (readonly number[])[];
}): { payload: SaveReportInput; dropped: number } {
  const kept = savedPassages(chunks);
  return {
    payload: {
      title: title.slice(0, MAX_TITLE_CHARS),
      sourceKey: key,
      pageCount,
      embeddingModel,
      labRows: labRows.filter(fitsSave).slice(0, MAX_SAVED_LAB_ROWS),
      actions: actions
        .filter((item) => item.action.trim() && item.quote.trim())
        .slice(0, MAX_SAVED_ACTIONS)
        .map((item) => ({
          kind: item.kind,
          action: item.action.slice(0, MAX_PASSAGE_CHARS),
          quote: item.quote.slice(0, MAX_PASSAGE_CHARS),
          page: item.page,
          due: item.due,
          urgent: item.urgent,
        })),
      chunks: kept.flatMap((chunk, ordinal) => {
        const vector = vectors[ordinal];
        return vector
          ? [
              {
                ordinal,
                page: chunk.page,
                endPage: chunk.endPage,
                heading: chunk.headings.join(" > ").slice(0, MAX_HEADING_CHARS),
                kind: chunk.kind,
                text: chunk.text.slice(0, MAX_PASSAGE_CHARS),
                vector: roundVector(vector),
              },
            ]
          : [];
      }),
    },
    dropped: Math.max(0, chunks.length - kept.length),
  };
}
