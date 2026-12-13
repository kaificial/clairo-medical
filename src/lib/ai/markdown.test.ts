import { describe, expect, it } from "vitest";

import { parseBlocks, parseInline } from "./markdown";

describe("parseBlocks", () => {
  it("splits paragraphs on blank lines", () => {
    expect(parseBlocks("First line.\nStill first.\n\nSecond.")).toEqual([
      { kind: "paragraph", text: "First line. Still first." },
      { kind: "paragraph", text: "Second." },
    ]);
  });

  it("groups bullets and numbered items into lists", () => {
    expect(
      parseBlocks("Results:\n- ALT high [p.2]\n* AST high\n1. Ask\n2. Wait"),
    ).toEqual([
      { kind: "paragraph", text: "Results:" },
      { kind: "list", ordered: false, items: ["ALT high [p.2]", "AST high"] },
      { kind: "list", ordered: true, items: ["Ask", "Wait"] },
    ]);
  });

  it("reads a heading", () => {
    expect(parseBlocks("## Summary")).toEqual([
      { kind: "heading", text: "Summary" },
    ]);
  });

  it("handles an empty answer", () => {
    expect(parseBlocks("")).toEqual([]);
  });
});

describe("parseInline", () => {
  it("pulls out bold and italic", () => {
    expect(parseInline("Your **ALT** was *high*.")).toEqual([
      { kind: "text", text: "Your " },
      { kind: "bold", text: "ALT" },
      { kind: "text", text: " was " },
      { kind: "italic", text: "high" },
      { kind: "text", text: "." },
    ]);
  });

  it("leaves unclosed markup from a streaming answer as text", () => {
    expect(parseInline("Your **AL")).toEqual([
      { kind: "text", text: "Your **AL" },
    ]);
  });

  it("does not treat a lone multiplication sign as italic", () => {
    expect(parseInline("2 * 3 and 4 * 5")).toEqual([
      { kind: "text", text: "2 * 3 and 4 * 5" },
    ]);
  });
});
