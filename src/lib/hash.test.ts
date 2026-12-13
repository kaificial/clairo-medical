import { describe, expect, it } from "vitest";

import { documentIdFor, isRetiredDocumentKey, sha256Hex } from "./hash";

describe("sha256Hex", () => {
  it("matches the standard SHA-256 of a known input", async () => {
    expect(await sha256Hex(new TextEncoder().encode("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("documentIdFor", () => {
  it("gives two different files of the same name and size different ids", async () => {
    const first = new File(["ALT 90 IU/L"], "results.pdf");
    const second = new File(["AST 41 IU/L"], "results.pdf");
    expect(first.size).toBe(second.size);

    expect(await documentIdFor(first)).not.toBe(await documentIdFor(second));
  });

  it("gives the same file the same id, whatever it is called", async () => {
    const original = new File(["ALT 90 IU/L"], "results.pdf");
    const renamed = new File(["ALT 90 IU/L"], "liver-panel-october.pdf");

    expect(await documentIdFor(original)).toBe(await documentIdFor(renamed));
  });

  it("is never mistaken for a retired id", async () => {
    const id = await documentIdFor(new File(["x"], "a.pdf"));

    expect(isRetiredDocumentKey(id)).toBe(false);
    expect(isRetiredDocumentKey(`${id}|local:minilm`)).toBe(false);
  });

  it("never contains the file name", async () => {
    const id = await documentIdFor(new File(["x"], "jane-doe-labs.pdf"));

    expect(id).toMatch(/^file:[0-9a-f]{64}$/);
  });
});

describe("isRetiredDocumentKey", () => {
  it("recognises the old name and size ids, with or without a suffix", () => {
    expect(isRetiredDocumentKey("file:labs.pdf:52133")).toBe(true);
    expect(
      isRetiredDocumentKey("file:my report: final.pdf:9|local:minilm"),
    ).toBe(true);
  });

  it("leaves the bundled sample alone", () => {
    expect(isRetiredDocumentKey("sample:example-medical|local:minilm")).toBe(
      false,
    );
  });
});
