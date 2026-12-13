import { describe, expect, it } from "vitest";

import { linesToMark, pageOfPassage, searchKey } from "./search-highlight";

describe("searchKey", () => {
  it("keeps only letters and digits, in lower case", () => {
    expect(searchKey("Tamsulosin 0.4mg PO")).toBe("tamsulosin04mgpo");
  });
});

describe("linesToMark", () => {
  const page = [
    "DIAGNOSIS",
    "Urinary retention secondary to BPH was the likely",
    "underlying mechanism that contributed to the",
    "-",
    "development of pyelonephritis. He was started on",
    "Tamsulosin 0.4mg PO qhs.",
    "Risks: None",
  ];

  it("marks the run of lines that make up the passage", () => {
    const passage =
      "Urinary retention secondary to BPH was the likely underlying mechanism that contributed to the development of pyelonephritis. He was started on Tamsulosin 0.4mg PO qhs.";
    expect(linesToMark(page, passage, "tamsulosin")).toEqual([1, 2, 3, 4, 5]);
  });

  it("marks the lines a snippet starts and ends partway through", () => {
    const passage =
      "…to the development of pyelonephritis. He was started on Tamsulosin 0.4mg…";
    expect(linesToMark(page, passage, "tamsulosin")).toEqual([4, 5]);
  });

  it("keeps the longest run when a stray line also matches", () => {
    const passage =
      "Risks: None. Urinary retention secondary to BPH was the likely underlying mechanism that contributed to the";
    expect(linesToMark(page, passage, "")).toEqual([1, 2]);
  });

  it("falls back to the searched words when no line is in the passage", () => {
    expect(
      linesToMark(page, "something else entirely", "tamsulosin dose"),
    ).toEqual([5]);
  });

  it("marks nothing when neither the passage nor the words are on the page", () => {
    expect(linesToMark(page, "nothing here", "a")).toEqual([]);
  });
});

describe("pageOfPassage", () => {
  const pages = [
    { page: 2, text: "DISCHARGE PLAN Medications at Discharge: Ramipril 10mg" },
    {
      page: 3,
      text: "New Medications: Ciprofloxacin 500 mg, Tamsulosin 0.4mg",
    },
  ];

  it("picks the page that holds most of the passage", () => {
    expect(
      pageOfPassage(
        pages,
        "…Medications: Ciprofloxacin 500 mg Tamsulosin 0.4mg…",
      ),
    ).toBe(3);
  });

  it("gives null when no page shares a word with it", () => {
    expect(pageOfPassage(pages, "nothing alike here")).toBeNull();
  });
});
