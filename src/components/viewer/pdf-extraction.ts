import {
  extractDocument,
  readPageItems,
  recognisePages,
  scannedPages,
  type ExtractedDocument,
  type OcrProgress,
  type RenderableDocument,
  type TextContentSource,
  type TextItem,
} from "@/lib/pdf";

export type PdfSource = TextContentSource & RenderableDocument;

export type PassResult =
  | { kind: "cancelled" }
  | { kind: "failed" }
  | {
      kind: "done";
      /** Every page's positioned text, kept so OCR can swap pages in later. */
      items: TextItem[][];
      document: ExtractedDocument;
      /** Pages with no text layer, waiting for the reader to opt in to OCR. */
      scanned: number[];
      /** Pages read with OCR, so the viewer can warn values may be misread. */
      recognised: number[];
    };

/** Reads the text layer of every page. */
export async function readTextPass(
  pdf: PdfSource,
  {
    signal,
    onProgress,
    read = readPageItems,
  }: {
    signal: AbortSignal;
    onProgress: (page: number, total: number) => void;
    read?: typeof readPageItems;
  },
): Promise<PassResult> {
  try {
    const items = await read(pdf, { signal, onProgress });
    if (signal.aborted) return { kind: "cancelled" };
    return {
      kind: "done",
      items,
      document: extractDocument(items),
      scanned: scannedPages(items),
      recognised: [],
    };
  } catch {
    return signal.aborted ? { kind: "cancelled" } : { kind: "failed" };
  }
}

/**
 * Reads the scanned pages with OCR in the browser, then rebuilds the whole
 * document. Running headers are found by comparing pages, so the recognised
 * pages can't be processed on their own.
 */
export async function ocrPass(
  pdf: PdfSource,
  items: readonly TextItem[][],
  scanned: readonly number[],
  {
    signal,
    onProgress,
    recognise = recognisePages,
  }: {
    signal: AbortSignal;
    onProgress: (progress: OcrProgress) => void;
    recognise?: typeof recognisePages;
  },
): Promise<PassResult> {
  try {
    const recognised = await recognise(pdf, scanned, { signal, onProgress });
    if (signal.aborted) return { kind: "cancelled" };

    const merged = items.map(
      (pageItems, index) => recognised.get(index + 1) ?? pageItems,
    );
    return {
      kind: "done",
      items: merged,
      document: extractDocument(merged),
      scanned: [],
      recognised: [...recognised.keys()],
    };
  } catch {
    return signal.aborted ? { kind: "cancelled" } : { kind: "failed" };
  }
}
