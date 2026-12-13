import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import {
  groundModelActions,
  reportDate,
  rulesOnlyActions,
  sentences,
  type ActionItem,
  type ModelActionItem,
} from "@/lib/actions";
import { toChunks, type Chunk } from "@/lib/pdf";

import {
  ACTION_REPORTS,
  type ActionReport,
  type GoldAction,
} from "./corpus/actions";
import { percent } from "./lib/metrics";

interface SystemScores {
  system: string;
  predicted: number;
  gold: number;
  matched: number;
  dueCorrect: number;
  dueGold: number;
  urgentCorrect: number;
  misses: string[];
  extras: string[];
}

interface FabricationScores {
  real: number;
  realKept: number;
  fake: number;
  fakeDropped: number;
}

const systems: SystemScores[] = [];
let fabrication: FabricationScores | null = null;

function matches(item: ActionItem, gold: GoldAction): boolean {
  if (item.kind !== gold.kind) return false;
  if (!item.quote.toLowerCase().includes(gold.phrase.toLowerCase())) {
    return false;
  }
  if (gold.kind !== "medication") return true;
  return (
    item.drug?.toLowerCase() === gold.drug?.toLowerCase() &&
    item.change === gold.change
  );
}

function score(
  system: string,
  predict: (report: ActionReport, chunks: Chunk[]) => ActionItem[],
): SystemScores {
  const scores: SystemScores = {
    system,
    predicted: 0,
    gold: 0,
    matched: 0,
    dueCorrect: 0,
    dueGold: 0,
    urgentCorrect: 0,
    misses: [],
    extras: [],
  };

  for (const report of ACTION_REPORTS) {
    const items = predict(report, toChunks(report.document));
    const used = new Set<ActionItem>();
    scores.predicted += items.length;
    scores.gold += report.actions.length;

    for (const gold of report.actions) {
      const hit = items.find((item) => !used.has(item) && matches(item, gold));
      if (gold.due) scores.dueGold += 1;
      if (!hit) {
        scores.misses.push(`${report.id}: ${gold.kind} "${gold.phrase}"`);
        continue;
      }
      used.add(hit);
      scores.matched += 1;
      if (
        gold.due &&
        hit.due?.from === gold.due.from &&
        hit.due.to === gold.due.to
      ) {
        scores.dueCorrect += 1;
      }
    }

    for (const item of items) {
      if (!used.has(item)) {
        scores.extras.push(`${report.id}: ${item.kind} "${item.quote}"`);
      }
    }
    if (items.some((item) => item.urgent) === report.urgent) {
      scores.urgentCorrect += 1;
    }
  }
  return scores;
}

/** The sentence a gold item sits in, and its page, as a model would quote it. */
function sourceOf(
  chunks: readonly Chunk[],
  phrase: string,
): { quote: string; page: number } {
  for (const chunk of chunks) {
    const quote = sentences(chunk.text).find((sentence) =>
      sentence.toLowerCase().includes(phrase.toLowerCase()),
    );
    if (quote) return { quote, page: chunk.page };
  }
  throw new Error(`The corpus phrase "${phrase}" is not in its report.`);
}

/**
 * For every real item, the true model answer plus four kinds of invention:
 * a quote the report never says, the right quote on a page that lacks it, a
 * timing the quote doesn't contain, and for medicines a different drug.
 */
function fabricate(report: ActionReport, chunks: readonly Chunk[]) {
  const real: ModelActionItem[] = [];
  const fake: ModelActionItem[] = [];
  const lastPage = Math.max(...chunks.map((chunk) => chunk.endPage));

  for (const gold of report.actions) {
    const { quote, page } = sourceOf(chunks, gold.phrase);
    const item: ModelActionItem = {
      kind: gold.kind,
      action: gold.phrase,
      quote,
      page,
      timingText: null,
      drug: gold.drug ?? null,
      change: gold.change ?? null,
    };
    real.push(item);
    fake.push(
      { ...item, quote: "Recommend PET scan of the whole body in 2 weeks." },
      { ...item, page: lastPage + 1 },
      { ...item, timingText: "in 3 days" },
    );
    if (gold.kind === "medication") fake.push({ ...item, drug: "warfarin" });
  }
  return { real, fake };
}

describe("next steps", () => {
  it("rules only: finds follow-ups without a model", () => {
    const rules = score("Rules only (no key)", (_report, chunks) =>
      rulesOnlyActions(chunks),
    );
    systems.push(rules);
    expect(rules.matched).toBeGreaterThan(0);
    // Rules leave medication changes to the model, so every miss should be one.
    expect(rules.misses.every((miss) => miss.includes(": medication "))).toBe(
      true,
    );
  });

  it("drops every invented item and keeps every real one", () => {
    const totals: FabricationScores = {
      real: 0,
      realKept: 0,
      fake: 0,
      fakeDropped: 0,
    };

    for (const report of ACTION_REPORTS) {
      const chunks = toChunks(report.document);
      const date = reportDate(chunks);
      const { real, fake } = fabricate(report, chunks);

      totals.real += real.length;
      totals.realKept += groundModelActions(real, chunks, date).items.length;
      totals.fake += fake.length;
      totals.fakeDropped += groundModelActions(fake, chunks, date).discarded;
    }

    fabrication = totals;
    expect(totals.fakeDropped).toBe(totals.fake);
    expect(totals.realKept).toBe(totals.real);
  });
});

function bullets(items: readonly string[]): string {
  return items.length === 0
    ? "- none"
    : items.map((item) => `- ${item}`).join("\n");
}

afterAll(() => {
  const totalReports = ACTION_REPORTS.length;
  const rows = systems.map((row) =>
    [
      row.system,
      percent(row.predicted === 0 ? 0 : row.matched / row.predicted),
      percent(row.gold === 0 ? 0 : row.matched / row.gold),
      `${row.dueCorrect} of ${row.dueGold}`,
      `${row.urgentCorrect} of ${totalReports}`,
    ].join(" | "),
  );

  const markdown = [
    "# Next steps evaluation",
    "",
    "Generated by `pnpm eval` from the synthetic reports in `evals/corpus/actions.ts`. Do not edit by hand.",
    "",
    "| System | Precision | Recall | Due window right | Urgent banner right |",
    "| --- | ---: | ---: | ---: | ---: |",
    ...rows.map((row) => `| ${row} |`),
    "",
    ...systems.flatMap((row) => [
      `### ${row.system}`,
      "",
      "Missed:",
      "",
      bullets(row.misses),
      "",
      "Listed but not expected:",
      "",
      bullets(row.extras),
      "",
    ]),
    "## Grounding of model items",
    "",
    fabrication
      ? `${fabrication.fakeDropped} of ${fabrication.fake} invented items dropped; ${fabrication.realKept} of ${fabrication.real} real items kept.`
      : "Not run.",
    "",
  ].join("\n");

  writeFileSync(join(import.meta.dirname, "results-actions.md"), markdown);
});
