import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { LOCAL_MODELS } from "@/lib/embeddings";
import {
  groundModelRows,
  normalizeName,
  readLabTables,
  toLabResults,
  type ModelLabRow,
} from "@/lib/labs";
import { toChunks, type Chunk } from "@/lib/pdf";
import {
  createMemoryVectorStore,
  denseStrategy,
  hybridSearch,
  indexDocument,
  lexicalStrategy,
  sectionStrategy,
  type RetrievalHit,
  type Search,
  type Strategy,
} from "@/lib/retrieval";

import type { EvalReport, QuestionKind } from "./corpus/build";
import { REPORTS } from "./corpus/reports";
import {
  cloudEmbedder,
  localEmbedder,
  type EvalEmbedder,
} from "./lib/embedders";
import {
  classify,
  firstRelevantRank,
  isRelevant,
  percent,
  scoreRetrieval,
  type Classification,
  type RetrievalScores,
} from "./lib/metrics";

const TOP_K = 5;
/** Marks the row run with the score bars the app uses for that model. */
const AS_SHIPPED = ", as shipped";
const KINDS: QuestionKind[] = ["lexical", "paraphrase", "section"];
/**
 * A range no report in the corpus prints, used to check that a range the model
 * invents gets stripped.
 */
const INVENTED_RANGE = "917-983";

interface SystemResult {
  system: string;
  /** Needs a cloud key (EVAL_CLOUD=1), so CI can't reproduce it. */
  cloud?: boolean;
  overall: RetrievalScores;
  byKind: Record<QuestionKind, RetrievalScores>;
  misses: string[];
  /**
   * Share of unanswerable questions where the reader is told there's no match:
   * no results, or none of them close.
   */
  toldUnanswerable: number;
  /** Share of answerable questions whose results were all marked not close. */
  answersMarkedWeak: number;
}

/**
 * Where a model's similarity scores fall, for setting its close bar. A bar
 * above the highest unanswerable score flags every unanswerable question.
 */
interface Calibration {
  embedder: string;
  cloud?: boolean;
  /** The lowest score of the best right passage over answerable questions. */
  lowestAnswer: number;
  lowestAnswerQuestion: string;
  /** The highest top score over unanswerable questions. */
  highestUnanswerable: number;
  highestUnanswerableQuestion: string;
  closeScore: number | null;
}

interface LabsResult {
  overall: Classification;
  statusAccuracy: number;
  extraOrMisjudged: string[];
  missed: string[];
}

interface GroundingResult {
  genuineKept: number;
  genuineTotal: number;
  fabricatedDropped: number;
  fabricatedTotal: number;
  inventedRangesStripped: number;
  inventedRangesTotal: number;
}

const results: {
  retrieval: SystemResult[];
  calibration: Calibration[];
  labs?: LabsResult;
  grounding?: GroundingResult;
} = { retrieval: [], calibration: [] };

type BuildSearch = (report: EvalReport, chunks: Chunk[]) => Promise<Search>;

async function evaluateSystem(
  system: string,
  build: BuildSearch,
): Promise<SystemResult> {
  const ranks: { kind: QuestionKind; rank: number | null }[] = [];
  const misses: string[] = [];
  let unanswerable = 0;
  let told = 0;
  let weak = 0;
  const noneClose = (hits: readonly RetrievalHit[]) =>
    !hits.some((hit) => hit.close);

  for (const report of REPORTS) {
    const chunks = toChunks(report.document);
    const search = await build(report, chunks);

    for (const { question, kind, relevant } of report.questions) {
      const hits = await search(question, TOP_K);
      const rank = firstRelevantRank(hits, relevant);
      ranks.push({ kind, rank });
      if (rank === null) misses.push(`${report.id}: ${question}`);
      if (hits.length > 0 && noneClose(hits)) weak += 1;
    }

    for (const question of report.unanswerable) {
      unanswerable += 1;
      if (noneClose(await search(question, TOP_K))) told += 1;
    }
  }

  const ranksOf = (kind?: QuestionKind) =>
    ranks
      .filter((entry) => kind === undefined || entry.kind === kind)
      .map((entry) => entry.rank);

  return {
    system,
    overall: scoreRetrieval(ranksOf()),
    byKind: Object.fromEntries(
      KINDS.map((kind) => [kind, scoreRetrieval(ranksOf(kind))]),
    ) as Record<QuestionKind, RetrievalScores>,
    misses,
    toldUnanswerable: unanswerable === 0 ? 0 : told / unanswerable,
    answersMarkedWeak: ranks.length === 0 ? 0 : weak / ranks.length,
  };
}

function withSections(chunks: Chunk[], sections: boolean): Strategy[] {
  return sections ? [sectionStrategy(chunks)] : [];
}

function lexicalOnly(sections = false): BuildSearch {
  return async (_, chunks) =>
    hybridSearch([lexicalStrategy(chunks), ...withSections(chunks, sections)]);
}

function withDense(
  embedder: EvalEmbedder,
  hybrid: boolean,
  sections = false,
  closeScore?: number,
): BuildSearch {
  return async (report, chunks) => {
    const store = createMemoryVectorStore();
    const documentId = report.id;
    await indexDocument({
      store,
      documentId,
      chunks,
      embed: embedder.passages,
    });

    return hybridSearch([
      ...(hybrid ? [lexicalStrategy(chunks)] : []),
      denseStrategy({
        store,
        documentId,
        embedQuery: embedder.query,
        closeScore,
      }),
      ...withSections(chunks, sections),
    ]);
  };
}

async function evaluateEmbedder(embedder: EvalEmbedder, cloud = false) {
  const name = embedder.name;
  const rows = [
    await evaluateSystem(`Dense · ${name}`, withDense(embedder, false)),
    await evaluateSystem(`Hybrid · BM25 + ${name}`, withDense(embedder, true)),
    await evaluateSystem(
      `Hybrid · BM25 + ${name} + sections`,
      withDense(embedder, true, true),
    ),
  ];
  if (embedder.closeScore !== undefined) {
    rows.push(
      await evaluateSystem(
        `Hybrid · BM25 + ${name} + sections${AS_SHIPPED}`,
        withDense(embedder, true, true, embedder.closeScore),
      ),
    );
  }
  results.retrieval.push(...rows.map((row) => ({ ...row, cloud })));
  results.calibration.push({ ...(await calibrate(embedder)), cloud });
}

/**
 * Dense scores alone, every passage ranked: the best right passage for each
 * answerable question, and the top passage for each unanswerable one.
 */
async function calibrate(embedder: EvalEmbedder): Promise<Calibration> {
  let lowestAnswer = { score: Infinity, question: "" };
  let highestUnanswerable = { score: -Infinity, question: "" };

  for (const report of REPORTS) {
    const chunks = toChunks(report.document);
    const store = createMemoryVectorStore();
    await indexDocument({
      store,
      documentId: report.id,
      chunks,
      embed: embedder.passages,
    });
    const ranked = async (question: string) => {
      const [vector] = await embedder.query([question]);
      return vector
        ? store.search(report.id, Float32Array.from(vector), chunks.length)
        : [];
    };

    for (const { question, relevant } of report.questions) {
      const best = (await ranked(question)).find((hit) =>
        isRelevant(hit.chunk, relevant),
      );
      if (best && best.score < lowestAnswer.score) {
        lowestAnswer = { score: best.score, question };
      }
    }
    for (const question of report.unanswerable) {
      const [top] = await ranked(question);
      if (top && top.score > highestUnanswerable.score) {
        highestUnanswerable = { score: top.score, question };
      }
    }
  }

  return {
    embedder: embedder.name,
    lowestAnswer: lowestAnswer.score,
    lowestAnswerQuestion: lowestAnswer.question,
    highestUnanswerable: highestUnanswerable.score,
    highestUnanswerableQuestion: highestUnanswerable.question,
    closeScore: embedder.closeScore ?? null,
  };
}

const labKey = (name: string, value: number) =>
  `${normalizeName(name)}=${value}`;

/**
 * Compares what the table parser reads with the hand written gold results for
 * every report.
 */
function scoreLabs(): LabsResult {
  let matched = 0;
  let extra = 0;
  let statusRight = 0;
  const extraOrMisjudged: string[] = [];
  const missed: string[] = [];

  for (const report of REPORTS) {
    const gold = [...report.labs];

    for (const result of toLabResults(readLabTables(report.document))) {
      const index = gold.findIndex(
        (expected) =>
          labKey(expected.name, expected.value) ===
          labKey(result.name, result.value),
      );
      const expected = gold[index];
      if (!expected) {
        extra += 1;
        extraOrMisjudged.push(
          `${report.id}: ${result.name} ${result.valueText}`,
        );
        continue;
      }

      matched += 1;
      if (expected.status === result.status) {
        statusRight += 1;
      } else {
        extraOrMisjudged.push(
          `${report.id}: ${result.name} status ${result.status}, expected ${expected.status}`,
        );
      }
      gold.splice(index, 1);
    }

    missed.push(...gold.map((lab) => `${report.id}: ${lab.name} ${lab.value}`));
  }

  return {
    overall: classify(matched, extra, missed.length),
    statusAccuracy: matched === 0 ? 0 : statusRight / matched,
    extraOrMisjudged,
    missed,
  };
}

/**
 * Feeds every genuine row to the grounding step as if a model had returned it,
 * along with three fakes of each: a value nudged off what's printed, a test the
 * report never mentions, and a citation to the wrong page. Every genuine row
 * should survive and every fake should be dropped.
 */
function scoreGrounding(): GroundingResult {
  const score: GroundingResult = {
    genuineKept: 0,
    genuineTotal: 0,
    fabricatedDropped: 0,
    fabricatedTotal: 0,
    inventedRangesStripped: 0,
    inventedRangesTotal: 0,
  };

  for (const report of REPORTS) {
    const chunks = toChunks(report.document);
    const keeps = (row: ModelLabRow) =>
      groundModelRows([row], chunks).rows[0] ?? null;

    for (const row of readLabTables(report.document)) {
      const genuine: ModelLabRow = {
        name: row.name,
        value: row.valueText,
        unit: row.unit,
        referenceRange: row.printedRangeText,
        flag: null,
        date: row.date,
        page: row.page,
      };
      const fabrications: ModelLabRow[] = [
        { ...genuine, value: (row.value + 0.37).toFixed(2) },
        { ...genuine, name: "Ferritin" },
        { ...genuine, page: row.page === 1 ? 2 : 1 },
      ];

      score.genuineTotal += 1;
      if (keeps(genuine)) score.genuineKept += 1;

      score.fabricatedTotal += fabrications.length;
      score.fabricatedDropped += fabrications.filter(
        (fake) => !keeps(fake),
      ).length;

      score.inventedRangesTotal += 1;
      const invented = keeps({ ...genuine, referenceRange: INVENTED_RANGE });
      if (invented?.printedRange === null) score.inventedRangesStripped += 1;
    }
  }

  return score;
}

describe("retrieval", () => {
  it("BM25", async () => {
    results.retrieval.push(
      await evaluateSystem("BM25", lexicalOnly()),
      await evaluateSystem("BM25 + sections", lexicalOnly(true)),
    );
  });

  for (const model of Object.values(LOCAL_MODELS)) {
    it(`local ${model.label}`, async () => {
      await evaluateEmbedder(await localEmbedder(model));
    });
  }

  it("cloud Gemini (EVAL_CLOUD=1)", async () => {
    const embedder = cloudEmbedder("gemini-embedding-001");
    if (embedder) await evaluateEmbedder(embedder, true);
  });

  it("cloud Gemini with task types (EVAL_CLOUD=1)", async () => {
    const embedder = cloudEmbedder("gemini-embedding-001", {
      taskTypes: true,
    });
    if (embedder) await evaluateEmbedder(embedder, true);
  });

  it("holds its floor", () => {
    const bm25 = results.retrieval.find((r) => r.system === "BM25");
    expect(bm25?.byKind.lexical.recallAt5).toBeGreaterThanOrEqual(0.85);

    const hybrid = results.retrieval
      .filter((r) => r.system.startsWith("Hybrid"))
      .map((r) => r.overall.recallAt5);
    expect(Math.max(...hybrid)).toBeGreaterThanOrEqual(0.85);

    // Marking close matches must never change what is found.
    for (const shipped of results.retrieval) {
      if (!shipped.system.endsWith(AS_SHIPPED)) continue;
      const system = shipped.system.slice(0, -AS_SHIPPED.length);
      const bare = results.retrieval.find((r) => r.system === system);
      expect(shipped.overall.recallAt5).toBeGreaterThanOrEqual(
        bare?.overall.recallAt5 ?? 1,
      );
    }
  });
});

describe("lab parsing", () => {
  it("reads the gold results and nothing else", () => {
    const labs = scoreLabs();
    results.labs = labs;

    expect(labs.overall.precision).toBeGreaterThanOrEqual(0.95);
    expect(labs.statusAccuracy).toBe(1);
  });
});

describe("grounding", () => {
  it("keeps genuine model rows and drops fabricated ones", () => {
    const grounding = scoreGrounding();
    results.grounding = grounding;

    expect(grounding.fabricatedDropped).toBe(grounding.fabricatedTotal);
    expect(grounding.inventedRangesStripped).toBe(
      grounding.inventedRangesTotal,
    );
    expect(grounding.genuineKept).toBe(grounding.genuineTotal);
  });
});

function bullets(items: readonly string[]): string {
  return items.map((item) => `- ${item}`).join("\n");
}

function table(header: string[], align: string[], rows: string[][]): string {
  return [header, align, ...rows]
    .map((cells) => `| ${cells.join(" | ")} |`)
    .join("\n");
}

function retrievalSection(systems: readonly SystemResult[]): string {
  const allQuestions = REPORTS.flatMap((report) => report.questions);
  const counts = KINDS.map(
    (kind) =>
      `${allQuestions.filter((question) => question.kind === kind).length} ${kind}`,
  ).join(", ");
  const unanswerable = REPORTS.reduce(
    (total, report) => total + report.unanswerable.length,
    0,
  );
  const best = [...systems].sort((a, b) => b.overall.mrr - a.overall.mrr)[0];

  const rows = systems.map(
    ({ system, overall, byKind, toldUnanswerable, answersMarkedWeak }) => [
      system,
      percent(overall.recallAt1),
      percent(overall.recallAt3),
      percent(overall.recallAt5),
      overall.mrr.toFixed(3),
      percent(byKind.lexical.recallAt5),
      percent(byKind.paraphrase.recallAt5),
      percent(byKind.section.recallAt5),
      percent(toldUnanswerable),
      percent(answersMarkedWeak),
    ],
  );

  return [
    `${allQuestions.length} questions over ${REPORTS.length} reports (${counts}). A hit is any top ${TOP_K} chunk containing an expected phrase.`,
    `Told is the share of ${unanswerable} questions the report has no answer to where the reader is told nothing matches closely: no results, or none marked close. Weak is the share of answerable questions whose results were all marked not close, which the reader sees as "No close match" over results that may hold the answer. Rows without "as shipped" count every semantic hit as close.`,
    "",
    table(
      [
        "System",
        "R@1",
        "R@3",
        "R@5",
        "MRR",
        "Lexical R@5",
        "Paraphrase R@5",
        "Section R@5",
        "Told",
        "Weak",
      ],
      ["---", "--:", "--:", "--:", "--:", "--:", "--:", "--:", "--:", "--:"],
      rows,
    ),
    "",
    best
      ? `Best by MRR: **${best.system}**. Its misses:\n\n${bullets(best.misses) || "- none"}`
      : "",
  ].join("\n");
}

function calibrationSection(rows: readonly Calibration[]): string {
  const score = (value: number) =>
    Number.isFinite(value) ? value.toFixed(3) : "n/a";
  return [
    "Dense similarity alone. Lowest answer is the score of the best right passage for the hardest answerable question; highest unanswerable is the top score for any question the report can't answer. They overlap for every model, so dropping passages under any score would lose answers. The close bar sits just above the highest unanswerable score: results under it are still shown, marked as no close match.",
    "",
    table(
      ["Model", "Lowest answer", "Highest unanswerable", "Close bar"],
      ["---", "--:", "--:", "--:"],
      rows.map((row) => [
        row.embedder,
        `${score(row.lowestAnswer)} (${row.lowestAnswerQuestion})`,
        `${score(row.highestUnanswerable)} (${row.highestUnanswerableQuestion})`,
        row.closeScore === null ? "none" : String(row.closeScore),
      ]),
    ),
  ].join("\n");
}

function labsSection({
  overall,
  statusAccuracy,
  extraOrMisjudged,
  missed,
}: LabsResult): string {
  return [
    table(
      ["Precision", "Recall", "F1", "Status accuracy"],
      ["--:", "--:", "--:", "--:"],
      [
        [
          percent(overall.precision),
          percent(overall.recall),
          percent(overall.f1),
          percent(statusAccuracy),
        ],
      ],
    ),
    "",
    `${overall.truePositives} results read correctly, ${overall.falsePositives} extra, ${overall.falseNegatives} missed.`,
    "",
    extraOrMisjudged.length > 0
      ? `Extra or misjudged:\n\n${bullets(extraOrMisjudged)}`
      : "Nothing extra or misjudged.",
    "",
    missed.length > 0 ? `Missed:\n\n${bullets(missed)}` : "Nothing missed.",
  ].join("\n");
}

function groundingSection(grounding: GroundingResult): string {
  const ratio = (kept: number, total: number) => `${kept}/${total}`;
  return [
    table(
      [
        "Genuine rows kept",
        "Fabricated rows dropped",
        "Invented ranges stripped",
      ],
      ["--:", "--:", "--:"],
      [
        [
          ratio(grounding.genuineKept, grounding.genuineTotal),
          ratio(grounding.fabricatedDropped, grounding.fabricatedTotal),
          ratio(
            grounding.inventedRangesStripped,
            grounding.inventedRangesTotal,
          ),
        ],
      ],
    ),
    "",
    "Fabrications: a value nudged off what is printed, a test the report never mentions, and a citation to a page that does not hold the result.",
  ].join("\n");
}

afterAll(() => {
  const local = results.retrieval.filter((row) => !row.cloud);
  const cloud = results.retrieval.filter((row) => row.cloud);

  const markdown = [
    "# Evaluation results",
    "",
    "Generated by `pnpm eval` from the synthetic reports in `evals/corpus`. Do not edit by hand.",
    "Cloud embeddings need a key, so they are in [`results-cloud.md`](results-cloud.md).",
    "",
    "## Retrieval",
    "",
    retrievalSection(local),
    "",
    "### Close match bars",
    "",
    calibrationSection(results.calibration.filter((row) => !row.cloud)),
    "",
    "## Lab parsing",
    "",
    results.labs ? labsSection(results.labs) : "",
    "",
    "## Grounding of model output",
    "",
    results.grounding ? groundingSection(results.grounding) : "",
    "",
  ].join("\n");
  writeFileSync(join(process.cwd(), "evals", "results.md"), markdown);

  // Only rewritten when the cloud models actually ran, so a plain `pnpm eval`
  // (and CI, which has no key) leaves the last cloud results in place.
  if (cloud.length === 0) return;
  const cloudMarkdown = [
    "# Cloud evaluation results",
    "",
    "Generated by `EVAL_CLOUD=1 pnpm eval` with a Google key, over the same corpus as [`results.md`](results.md). Do not edit by hand.",
    "",
    "## Retrieval",
    "",
    retrievalSection(cloud),
    "",
    "### Close match bars",
    "",
    calibrationSection(results.calibration.filter((row) => row.cloud)),
    "",
  ].join("\n");
  writeFileSync(
    join(process.cwd(), "evals", "results-cloud.md"),
    cloudMarkdown,
  );
});
