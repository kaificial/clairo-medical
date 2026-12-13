import { describe, expect, it, vi } from "vitest";

import type { TextItem } from "@/lib/pdf";

import { ocrPass, readTextPass, type PdfSource } from "./pdf-extraction";

function line(str: string, y = 700): TextItem[] {
  return [{ str, transform: [10, 0, 0, 10, 40, y], width: 200, height: 10 }];
}

const pdf = { numPages: 2 } as PdfSource;
const textPage = line("Creatinine 1.8 mg/dL high, eGFR 38 low");
const blankPage: TextItem[] = [];

function text(result: Awaited<ReturnType<typeof readTextPass>>): string {
  if (result.kind !== "done") throw new Error(`pass ended ${result.kind}`);
  return JSON.stringify(result.document);
}

describe("readTextPass", () => {
  it("reads every page and lists the ones with no text layer", async () => {
    const onProgress = vi.fn();
    const result = await readTextPass(pdf, {
      signal: new AbortController().signal,
      onProgress,
      read: async (_, options) => {
        options?.onProgress?.(1, 2);
        options?.onProgress?.(2, 2);
        return [textPage, blankPage];
      },
    });

    expect(result).toMatchObject({
      kind: "done",
      scanned: [2],
      recognised: [],
    });
    expect(text(result)).toContain("Creatinine");
    expect(onProgress).toHaveBeenLastCalledWith(2, 2);
  });

  it("says when the PDF could not be read", async () => {
    const result = await readTextPass(pdf, {
      signal: new AbortController().signal,
      onProgress: () => {},
      read: async () => {
        throw new Error("Invalid PDF structure");
      },
    });
    expect(result).toEqual({ kind: "failed" });
  });

  it("reports nothing once a newer pass has taken over", async () => {
    const controller = new AbortController();
    const result = await readTextPass(pdf, {
      signal: controller.signal,
      onProgress: () => {},
      read: async () => {
        controller.abort();
        return [textPage, blankPage];
      },
    });
    expect(result).toEqual({ kind: "cancelled" });
  });
});

describe("ocrPass", () => {
  it("swaps the recognised pages in and keeps the others", async () => {
    const recognise = vi.fn(
      async () => new Map([[2, line("Hemoglobin 9.1 g/dL")]]),
    );
    const result = await ocrPass(pdf, [textPage, blankPage], [2], {
      signal: new AbortController().signal,
      onProgress: () => {},
      recognise,
    });

    expect(recognise).toHaveBeenCalledWith(pdf, [2], expect.anything());
    expect(result).toMatchObject({
      kind: "done",
      scanned: [],
      recognised: [2],
    });
    expect(result.kind === "done" && result.items).toEqual([
      textPage,
      line("Hemoglobin 9.1 g/dL"),
    ]);
    expect(text(result)).toContain("Hemoglobin");
    expect(text(result)).toContain("Creatinine");
  });

  it("says when recognition failed, so the reader can try again", async () => {
    const result = await ocrPass(pdf, [textPage, blankPage], [2], {
      signal: new AbortController().signal,
      onProgress: () => {},
      recognise: async () => {
        throw new Error("worker crashed");
      },
    });
    expect(result).toEqual({ kind: "failed" });
  });

  it("treats a failure after cancelling as a cancel, not an error", async () => {
    const controller = new AbortController();
    const result = await ocrPass(pdf, [textPage, blankPage], [2], {
      signal: controller.signal,
      onProgress: () => {},
      recognise: async () => {
        controller.abort();
        throw new DOMException("aborted", "AbortError");
      },
    });
    expect(result).toEqual({ kind: "cancelled" });
  });
});
