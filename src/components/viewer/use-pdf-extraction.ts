"use client";

import { useEffect, useRef, useState } from "react";

import type { ExtractedDocument, OcrProgress, TextItem } from "@/lib/pdf";

import { ocrPass, readTextPass, type PdfSource } from "./pdf-extraction";

/**
 * Where we are in reading the PDF's text. This runs alongside rendering, so the
 * page shows up right away while lab results and search catch up.
 */
export type Extraction =
  | { status: "idle" }
  | { status: "reading"; page: number; total: number }
  | {
      status: "ready";
      /**
       * Pages that turned out to be images with no text layer. They wait until
       * the reader opts in to OCR.
       */
      scanned: number[];
      /**
       * Pages we read with OCR, so the banner can warn that values might be
       * misread.
       */
      recognised: number[];
    }
  | { status: "ocr"; scanned: number[]; progress: OcrProgress | null }
  | { status: "ocr-error"; scanned: number[] }
  | { status: "error" };

/**
 * Reads the open PDF's text, and its scanned pages with OCR once the reader
 * asks. Only one pass runs at a time; a new one, or closing the viewer,
 * cancels the last, so an older pass never overwrites what a newer one finds.
 */
export function usePdfExtraction(
  onExtracted: (document: ExtractedDocument) => void,
) {
  const [extraction, setExtraction] = useState<Extraction>({ status: "idle" });
  const controllerRef = useRef<AbortController | null>(null);
  const pdfRef = useRef<PdfSource | null>(null);
  const itemsRef = useRef<TextItem[][]>([]);

  useEffect(() => () => controllerRef.current?.abort(), []);

  function restart(): AbortSignal {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    return controller.signal;
  }

  async function readText(pdf: PdfSource) {
    const signal = restart();
    pdfRef.current = pdf;
    setExtraction({ status: "reading", page: 0, total: pdf.numPages });

    const result = await readTextPass(pdf, {
      signal,
      onProgress: (page, total) =>
        setExtraction({ status: "reading", page, total }),
    });
    if (result.kind === "cancelled") return;
    if (result.kind === "failed") {
      setExtraction({ status: "error" });
      return;
    }

    itemsRef.current = result.items;
    setExtraction({
      status: "ready",
      scanned: result.scanned,
      recognised: [],
    });
    onExtracted(result.document);
  }

  async function recognise(scanned: number[]) {
    const pdf = pdfRef.current;
    if (!pdf) return;

    const signal = restart();
    setExtraction({ status: "ocr", scanned, progress: null });

    const result = await ocrPass(pdf, itemsRef.current, scanned, {
      signal,
      onProgress: (progress) =>
        setExtraction({ status: "ocr", scanned, progress }),
    });
    if (result.kind === "cancelled") return;
    if (result.kind === "failed") {
      setExtraction({ status: "ocr-error", scanned });
      return;
    }

    itemsRef.current = result.items;
    setExtraction({
      status: "ready",
      scanned: [],
      recognised: result.recognised,
    });
    onExtracted(result.document);
  }

  return { extraction, readText, recognise };
}
