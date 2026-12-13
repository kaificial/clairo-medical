import { describe, expect, it } from "vitest";

import { problemWith, readPickedFile } from "./open-file";

function pdf(name = "labs.pdf", bytes = "%PDF-1.7", type = "application/pdf") {
  return new File([bytes], name, { type });
}

describe("problemWith", () => {
  it("accepts a PDF by type or by name", () => {
    expect(problemWith(pdf())).toBeNull();
    expect(problemWith(pdf("LABS.PDF", "%PDF", ""))).toBeNull();
  });

  it("refuses a file that is not a PDF", () => {
    expect(
      problemWith(
        pdf(
          "notes.docx",
          "PK",
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ),
      ),
    ).toBe("That file is not a PDF.");
  });

  it("refuses an empty file", () => {
    expect(problemWith(pdf("empty.pdf", ""))).toBe("That file is empty.");
  });

  it("refuses a file over the size limit", () => {
    const big = pdf();
    Object.defineProperty(big, "size", { value: 26 * 1024 * 1024 });
    expect(problemWith(big)).toBe("That PDF is larger than 25 MB.");
  });
});

describe("readPickedFile", () => {
  it("names and fingerprints a good file", async () => {
    const picked = await readPickedFile(pdf());
    expect(picked).toEqual({
      ok: true,
      name: "labs.pdf",
      id: expect.stringMatching(/^file:[0-9a-f]{64}$/),
    });
  });

  it("gives two files with the same name and size different ids", async () => {
    const first = await readPickedFile(pdf("labs.pdf", "%PDF-A"));
    const second = await readPickedFile(pdf("labs.pdf", "%PDF-B"));
    expect(first.ok && second.ok && first.id !== second.id).toBe(true);
  });

  it("says why a bad file was refused, without reading it", async () => {
    let read = false;
    const picked = await readPickedFile(
      pdf("notes.txt", "hi", "text/plain"),
      async () => {
        read = true;
        return "never";
      },
    );
    expect(picked).toEqual({ ok: false, error: "That file is not a PDF." });
    expect(read).toBe(false);
  });

  it("reports a file that could not be read", async () => {
    const picked = await readPickedFile(pdf(), async () => {
      throw new Error("NotReadableError");
    });
    expect(picked).toEqual({
      ok: false,
      error: "That file could not be read.",
    });
  });
});
