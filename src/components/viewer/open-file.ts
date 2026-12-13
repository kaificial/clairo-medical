import { documentIdFor } from "@/lib/hash";

const MAX_MB = 25;

export interface Source {
  name: string;
  url: string;
  /**
   * The same file always gets the same id, so reopening it finds the embeddings
   * saved last time instead of computing them again.
   */
  id: string;
}

export const SAMPLE: Source = {
  name: "Example discharge summary",
  url: "/example-medical.pdf",
  id: "sample:example-medical",
};

/**
 * Checks a file before we try to open it, and returns the message to show when
 * it can't be used.
 */
export function problemWith(file: File): string | null {
  const pdf =
    file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  if (!pdf) return "That file is not a PDF.";
  if (file.size === 0) return "That file is empty.";
  if (file.size > MAX_MB * 1024 * 1024) {
    return `That PDF is larger than ${MAX_MB} MB.`;
  }
  return null;
}

export type PickedFile =
  { ok: true; name: string; id: string } | { ok: false; error: string };

/**
 * Checks a picked or dropped file and fingerprints it. The caller makes the
 * blob URL, so a pick that is overtaken by a later one never creates one.
 */
export async function readPickedFile(
  file: File,
  idFor: (file: File) => Promise<string> = documentIdFor,
): Promise<PickedFile> {
  const problem = problemWith(file);
  if (problem) return { ok: false, error: problem };
  try {
    return { ok: true, name: file.name, id: await idFor(file) };
  } catch {
    return { ok: false, error: "That file could not be read." };
  }
}
