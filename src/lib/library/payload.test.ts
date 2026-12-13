import { describe, expect, it } from "vitest";

import type { ActionItem } from "@/lib/actions";
import { MAX_SAVED_LAB_ROWS, MAX_SAVED_PASSAGES } from "@/lib/api-contract";
import type { LabRow } from "@/lib/labs/types";
import type { Chunk } from "@/lib/pdf";

import { buildSavePayload, roundVector, sourceKey } from "./payload";

function chunk(index: number): Chunk {
  return {
    id: `c${index}`,
    text: `Passage ${index}`,
    page: 1,
    endPage: 1,
    headings: ["RESULTS", "Liver"],
    kind: "prose",
  };
}

describe("roundVector", () => {
  it("keeps four decimals", () => {
    expect(roundVector([0.123456, -0.98766, 1])).toEqual([0.1235, -0.9877, 1]);
  });
});

describe("sourceKey", () => {
  it("is a stable SHA-256 hash that hides the file name", async () => {
    const key = await sourceKey("file:blood-test.pdf:12345");
    expect(key).toMatch(/^[a-f0-9]{64}$/);
    expect(key).toBe(await sourceKey("file:blood-test.pdf:12345"));
    expect(key).not.toBe(await sourceKey("file:blood-test.pdf:12346"));
  });
});

describe("buildSavePayload", () => {
  const base = {
    title: "Report",
    key: "k",
    pageCount: 2,
    embeddingModel: "local:minilm",
    labRows: [],
  };

  it("pairs passages with their vectors and joins headings", () => {
    const { payload, dropped } = buildSavePayload({
      ...base,
      chunks: [chunk(0), chunk(1)],
      vectors: [[0.11111], [0.22222]],
    });

    expect(dropped).toBe(0);
    expect(payload.chunks).toEqual([
      expect.objectContaining({
        ordinal: 0,
        heading: "RESULTS > Liver",
        vector: [0.1111],
      }),
      expect.objectContaining({ ordinal: 1, vector: [0.2222] }),
    ]);
  });

  it("keeps a long report to the passage limit and says how many it left out", () => {
    const chunks = Array.from({ length: MAX_SAVED_PASSAGES + 5 }, (_, i) =>
      chunk(i),
    );
    const { payload, dropped } = buildSavePayload({
      ...base,
      chunks,
      vectors: chunks.map(() => [0]),
    });

    expect(payload.chunks).toHaveLength(MAX_SAVED_PASSAGES);
    expect(dropped).toBe(5);
  });

  it("leaves out lab results the server would refuse, so the save still goes through", () => {
    const misread = { ...row("ALT"), valueText: "9".repeat(80) };
    const rows = [
      row("ALT"),
      misread,
      ...Array.from({ length: MAX_SAVED_LAB_ROWS + 3 }, () => row("AST")),
    ];
    const { payload } = buildSavePayload({
      ...base,
      labRows: rows,
      chunks: [],
      vectors: [],
    });

    expect(payload.labRows).toHaveLength(MAX_SAVED_LAB_ROWS);
    expect(payload.labRows).not.toContain(misread);
    expect(payload.labRows[0]?.name).toBe("ALT");
  });

  it("leaves out next steps with no words in them", () => {
    const step: ActionItem = {
      kind: "follow-up",
      action: "See urology",
      quote: "Follow up with urology",
      page: 1,
      timingText: null,
      due: null,
      drug: null,
      change: null,
      urgent: false,
      source: "rules",
    };
    const { payload } = buildSavePayload({
      ...base,
      actions: [step, { ...step, action: "  " }],
      chunks: [],
      vectors: [],
    });

    expect(payload.actions).toHaveLength(1);
  });
});

function row(name: string): LabRow {
  return {
    name,
    value: 40,
    valueText: "40",
    comparator: null,
    unit: "IU/L",
    date: null,
    printedRange: null,
    printedRangeText: null,
    printedFlag: null,
    page: 1,
    source: "table",
  };
}
