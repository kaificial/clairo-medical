import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { google } from "@ai-sdk/google";
import { generateText } from "ai";
import { afterAll, describe, it } from "vitest";

import { buildChatPrompt, formatPassage } from "@/lib/ai/prompt";
import { TASKS } from "@/lib/ai/tasks";
import { toChunks, type Chunk } from "@/lib/pdf";
import {
  hybridSearch,
  lexicalStrategy,
  sectionStrategy,
} from "@/lib/retrieval";

import { REPORTS } from "./corpus/reports";
import {
  checkAnswer,
  createBudget,
  FAITHFUL_SCORE,
  flagsAnswer,
  geminiModelName,
  interleave,
  judgeAgreement,
  judgeAgrees,
  readCap,
  summarize,
  withRetry,
  type AnswerCheck,
  type Attempted,
  type FaithfulnessSummary,
} from "./lib/faithfulness";
import { JUDGE_VERSION, judgeAnswer, type Verdict } from "./lib/judge";
import { casePassages, JUDGE_CASES, type JudgeCase } from "./lib/judge-cases";
import { percent } from "./lib/metrics";

/**
 * This eval calls Gemini, so it only runs with EVAL_ANSWERS=1 and a Google
 * key. Without both it is skipped and makes no network calls, which keeps
 * `pnpm eval` free for CI and a fresh clone.
 */
const requested = process.env.EVAL_ANSWERS === "1";
// loadEnvFile won't overwrite a key that's already set in the environment.
if (requested && existsSync(".env.local")) process.loadEnvFile(".env.local");
const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY ?? "";
const enabled = requested && apiKey.length > 0;

const TOP_K = 5;
/**
 * Each cap counts every attempt, retries included, so one run can never spend
 * more than this many calls on answers or on judging.
 */
const MAX_GENERATIONS = readCap(process.env.EVAL_ANSWERS_MAX_CALLS, 60);
const MAX_JUDGE_CALLS = readCap(process.env.EVAL_ANSWERS_MAX_JUDGE_CALLS, 60);

const chatModelName = geminiModelName(process.env.AI_CHAT_MODEL);
const judgeModelName = geminiModelName(
  process.env.EVAL_JUDGE_MODEL ?? process.env.AI_CHAT_MODEL,
);

interface GeneratedAnswer {
  reportId: string;
  question: string;
  version: string;
  passages: Chunk[];
  result: Attempted<string>;
  check?: AnswerCheck;
  verdict?: Attempted<Verdict>;
}

interface CalibrationResult {
  testCase: JudgeCase;
  /** Missing when the judge call cap ran out before this case. */
  verdict?: Attempted<Verdict>;
  codeFlags: boolean;
}

const budgets = {
  generation: createBudget(MAX_GENERATIONS),
  judge: createBudget(MAX_JUDGE_CALLS),
};
const generated: GeneratedAnswer[] = [];
/** The code check is free, so it runs on every case, judged or not. */
const calibration: CalibrationResult[] = JUDGE_CASES.map((testCase) => ({
  testCase,
  codeFlags: flagsAnswer(
    checkAnswer(testCase.answer, casePassages(testCase.reportId)),
  ),
}));
let ran = false;

/** Error text goes into a committed file, so make sure the key never does. */
function redact(text: string): string {
  return apiKey.length > 0 ? text.split(apiKey).join("[key]") : text;
}

/**
 * The passages the model actually saw. buildChatPrompt drops the weakest
 * ones when they run over the context budget, and a page the model never saw
 * should not count as provided.
 */
function seenPassages(passages: readonly Chunk[], content: string): Chunk[] {
  return passages.filter((chunk, index) =>
    content.includes(formatPassage(chunk, index)),
  );
}

describe.skipIf(!enabled)("answer faithfulness (EVAL_ANSWERS=1)", () => {
  it(
    "generates answers with the real chat prompt",
    async () => {
      ran = true;
      const model = google(chatModelName);
      const questions = interleave(
        REPORTS.map((report) => {
          const chunks = toChunks(report.document);
          const search = hybridSearch([
            lexicalStrategy(chunks),
            sectionStrategy(chunks),
          ]);
          return report.questions.map((question) => ({
            report,
            search,
            ...question,
          }));
        }),
      );

      for (const { report, search, question } of questions) {
        if (budgets.generation.used >= MAX_GENERATIONS) break;

        const hits = await search(question, TOP_K);
        const retrieved = hits.map((hit) => hit.chunk);
        const prompt = buildChatPrompt({ question, passages: retrieved });
        const content = prompt.messages.at(-1)?.content ?? "";

        const result = await withRetry(
          async () => {
            const { text } = await generateText({
              model,
              instructions: prompt.instructions,
              messages: prompt.messages,
              maxRetries: 0,
            });
            return text;
          },
          { budget: budgets.generation },
        );

        const passages = seenPassages(retrieved, content);
        generated.push({
          reportId: report.id,
          question,
          version: TASKS[prompt.task].version,
          passages,
          result: result.ok
            ? result
            : { ...result, error: redact(result.error) },
          check: result.ok ? checkAnswer(result.value, passages) : undefined,
        });
      }
    },
    60 * 60 * 1000,
  );

  it(
    "agrees with the hand labelled judge cases",
    async () => {
      const model = google(judgeModelName);

      for (const entry of calibration) {
        if (budgets.judge.used >= MAX_JUDGE_CALLS) break;
        const { testCase } = entry;
        const passages = casePassages(testCase.reportId);
        const verdict = await withRetry(
          () =>
            judgeAnswer(model, {
              question: testCase.question,
              passages,
              answer: testCase.answer,
            }),
          { budget: budgets.judge },
        );
        entry.verdict = verdict.ok
          ? verdict
          : { ...verdict, error: redact(verdict.error) };
      }
    },
    30 * 60 * 1000,
  );

  it(
    "judges the generated answers",
    async () => {
      const model = google(judgeModelName);

      for (const answer of generated) {
        if (budgets.judge.used >= MAX_JUDGE_CALLS) break;
        if (!answer.result.ok) continue;
        const text = answer.result.value;
        const verdict = await withRetry(
          () =>
            judgeAnswer(model, {
              question: answer.question,
              passages: answer.passages,
              answer: text,
            }),
          { budget: budgets.judge },
        );
        answer.verdict = verdict.ok
          ? verdict
          : { ...verdict, error: redact(verdict.error) };
      }
    },
    60 * 60 * 1000,
  );

  afterAll(() => {
    if (!ran) return;
    writeFileSync(join(process.cwd(), "evals", "answers.md"), report());
  });
});

const show = (value: number | null) =>
  value === null ? "n/a" : percent(value);

function table(header: string[], align: string[], rows: string[][]): string {
  return [header, align, ...rows]
    .map((cells) => `| ${cells.join(" | ")} |`)
    .join("\n");
}

function scores(answers: readonly GeneratedAnswer[]): number[] {
  return answers.flatMap((answer) =>
    answer.verdict?.ok ? [answer.verdict.value.score] : [],
  );
}

function versionRow(version: string, answers: GeneratedAnswer[]): string[] {
  const answered = answers.filter((answer) => answer.result.ok);
  const summary: FaithfulnessSummary = summarize(
    answered.flatMap((answer) => (answer.check ? [answer.check] : [])),
  );
  const judged = scores(answered);
  const mean =
    judged.length === 0
      ? "n/a"
      : (judged.reduce((sum, score) => sum + score, 0) / judged.length).toFixed(
          2,
        );
  const faithful =
    judged.length === 0
      ? "n/a"
      : percent(
          judged.filter((score) => score >= FAITHFUL_SCORE).length /
            judged.length,
        );

  return [
    version,
    `${answered.length}/${answers.length}`,
    `${summary.checkable}/${summary.claims}`,
    show(summary.citedShare),
    show(summary.providedShare),
    show(summary.supportedShare),
    `${judged.length}`,
    mean,
    faithful,
  ];
}

function answersSection(): string {
  const versions = [...new Set(generated.map((answer) => answer.version))];
  const rows = versions.map((version) =>
    versionRow(
      version,
      generated.filter((answer) => answer.version === version),
    ),
  );

  const failures = generated.flatMap((answer) =>
    answer.result.ok
      ? []
      : [
          `${answer.reportId}: ${answer.question} (${answer.result.status ?? "no status"} after ${answer.result.attempts} attempts) ${answer.result.error}`,
        ],
  );
  const judgeFailures = generated.flatMap((answer) =>
    answer.verdict && !answer.verdict.ok
      ? [
          `${answer.reportId}: ${answer.question} (${answer.verdict.status ?? "no status"}) ${answer.verdict.error}`,
        ]
      : [],
  );
  const unsupported = generated.flatMap((answer) =>
    (answer.check?.claims ?? [])
      .filter((claim) => claim.supported === false)
      .map(
        (claim) =>
          `${answer.reportId}: "${claim.claim.text}" cites ${claim.claim.citations.map((citation) => citation.text).join(" ")}, missing ${claim.missing.join(", ")}`,
      ),
  );
  const lowScores = generated.flatMap((answer) =>
    answer.verdict?.ok && answer.verdict.value.score < FAITHFUL_SCORE
      ? [
          `${answer.reportId}: ${answer.question} scored ${answer.verdict.value.score}. ${answer.verdict.value.reasoning}`,
        ]
      : [],
  );
  const bullets = (items: string[]) =>
    items.length === 0 ? "- none" : items.map((item) => `- ${item}`).join("\n");

  return [
    `Answers from \`${chatModelName}\`, judged by \`${judgeModelName}\` with rubric ${JUDGE_VERSION}. Passages come from BM25 + sections, top ${TOP_K}. Calls used: ${budgets.generation.used} generation, ${budgets.judge.used} judge.`,
    "",
    "A checkable claim is a sentence with a number, unit, abbreviation or bold term. Cited is the share of those with a citation. On a provided page is the share of citations pointing at a page the model was shown. Terms on cited page is the share of cited claims whose numbers all appear on the cited page, along with at least half their other key terms.",
    "",
    table(
      [
        "Prompt",
        "Answered",
        "Checkable claims",
        "Cited",
        "On a provided page",
        "Terms on cited page",
        "Judged",
        "Judge mean",
        `Judge ${FAITHFUL_SCORE}+`,
      ],
      ["---", "--:", "--:", "--:", "--:", "--:", "--:", "--:", "--:"],
      rows,
    ),
    "",
    `Failed generations:\n\n${bullets(failures)}`,
    "",
    `Failed judge calls:\n\n${bullets(judgeFailures)}`,
    "",
    `Claims the code check could not find on the cited page:\n\n${bullets(unsupported)}`,
    "",
    `Answers the judge scored below ${FAITHFUL_SCORE}:\n\n${bullets(lowScores)}`,
  ].join("\n");
}

function calibrationSection(): string {
  const agreement = judgeAgreement(
    calibration.map(({ testCase, verdict }) => ({
      label: testCase.label,
      score: verdict?.ok ? verdict.value.score : null,
    })),
  );
  const codeAgreed = calibration.filter(
    ({ testCase, codeFlags }) =>
      codeFlags === (testCase.label === "unfaithful"),
  ).length;

  const judgeCell = (verdict: Attempted<Verdict> | undefined) => {
    if (!verdict) return "not run";
    if (!verdict.ok) return `failed (${verdict.status ?? "no status"})`;
    return String(verdict.value.score);
  };
  const rows = calibration.map(({ testCase, verdict, codeFlags }) => [
    testCase.id,
    testCase.flaw,
    testCase.label,
    judgeCell(verdict),
    verdict?.ok
      ? judgeAgrees(testCase.label, verdict.value.score)
        ? "yes"
        : "**no**"
      : "n/a",
    codeFlags ? "flagged" : "passed",
  ]);

  return [
    `${JUDGE_CASES.length} hand labelled answers. The judge agrees when it scores a faithful answer ${FAITHFUL_SCORE} or more and an unfaithful one below ${FAITHFUL_SCORE}.`,
    "",
    `Judge agreement: **${agreement.agreed}/${agreement.judged}** (${show(agreement.rate)}). The code check alone gets ${codeAgreed}/${calibration.length}, since it cannot see invented facts that carry no number or test name.`,
    "",
    table(
      ["Case", "Flaw", "Label", "Judge score", "Agrees", "Code check"],
      ["---", "---", "---", "--:", "---", "---"],
      rows,
    ),
  ].join("\n");
}

function report(): string {
  return [
    "# Answer faithfulness",
    "",
    "Generated by `EVAL_ANSWERS=1` on `evals/answers.eval.ts` from the synthetic reports in `evals/corpus`. Do not edit by hand.",
    "",
    "## Answers by prompt version",
    "",
    answersSection(),
    "",
    "## Judge calibration",
    "",
    calibrationSection(),
    "",
  ].join("\n");
}
