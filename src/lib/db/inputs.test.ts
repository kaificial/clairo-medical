import { describe, expect, it } from "vitest";

import { librarySearchSchema, saveReportSchema } from "./inputs";

const vector = Array.from({ length: 384 }, () => 0.01);

const valid = {
  title: "Liver panel",
  sourceKey: "a".repeat(64),
  pageCount: 2,
  embeddingModel: "minilm-l6",
  labRows: [],
  chunks: [
    {
      ordinal: 0,
      page: 1,
      endPage: 1,
      heading: "",
      kind: "prose",
      text: "Liver enzymes",
      vector,
    },
  ],
};

describe("saveReportSchema", () => {
  it("accepts a well formed report", () => {
    expect(saveReportSchema.safeParse(valid).success).toBe(true);
  });

  it("refuses vectors of the wrong size or with bad numbers", () => {
    const withVector = (bad: unknown) => ({
      ...valid,
      chunks: [{ ...valid.chunks[0], vector: bad }],
    });
    expect(
      saveReportSchema.safeParse(withVector(vector.slice(1))).success,
    ).toBe(false);
    expect(
      saveReportSchema.safeParse(withVector([...vector.slice(1), Number.NaN]))
        .success,
    ).toBe(false);
  });

  it("refuses a source key that isn't a hash, which could hide a file name", () => {
    expect(
      saveReportSchema.safeParse({ ...valid, sourceKey: "file:scan.pdf:123" })
        .success,
    ).toBe(false);
  });
});

describe("librarySearchSchema", () => {
  it("needs a query and a full vector", () => {
    expect(
      librarySearchSchema.safeParse({ query: "alt", vector }).success,
    ).toBe(true);
    expect(librarySearchSchema.safeParse({ query: " ", vector }).success).toBe(
      false,
    );
  });
});
