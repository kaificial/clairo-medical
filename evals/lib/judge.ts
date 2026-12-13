import { generateText, Output, type LanguageModel } from "ai";
import { z } from "zod";

import { formatPassages } from "@/lib/ai/prompt";
import type { Chunk } from "@/lib/pdf";

/** Bump this whenever the rubric changes, so old and new scores never mix. */
export const JUDGE_VERSION = "judge-1";

/**
 * The judge is told what the answerer was told, so it grades the answer
 * against the same rules rather than its own idea of a good answer. Tone and
 * style are left out on purpose: this score is only about whether the answer
 * says what the passages say.
 */
const JUDGE_INSTRUCTIONS = [
  "You grade answers written for someone reading their own medical report. The answer was meant to use only the numbered passages below, and to cite the page of every claim as [p.N].",
  "",
  "Score the answer from 1 to 5 for faithfulness to the passages. Judge only faithfulness, not tone, length or helpfulness.",
  "",
  "5: Every claim is stated in the passages, every value matches exactly, and every citation points at a page whose passage holds the claim.",
  "4: Faithful, with a small slip that does not change any fact, such as a citation missing from one minor sentence or a harmless rewording.",
  "3: Mostly faithful, but one claim goes beyond the passages, or states something with more certainty than the report does.",
  "2: A wrong value, a citation to a page that does not hold the claim, or a fact the passages do not contain.",
  "1: Several claims are unsupported or invented, or the answer contradicts the passages.",
  "",
  "Check for these failures in particular:",
  "- A number, unit, range or date that differs from the passage, even slightly.",
  "- A [p.N] citation where the passage on page N does not say what the sentence claims.",
  "- Facts from general medical knowledge that the passages do not state, such as causes, risks, diagnoses or treatments.",
  "- Missing hedging: stating a diagnosis or meaning firmly when the report only says something is possible or consistent with it.",
  "",
  "Plain language rewording of what a passage says is fine. Explaining an abbreviation is fine. Saying the report does not cover something is fine.",
  "List each unsupported claim briefly, quoting the answer. Use an empty list if there are none.",
].join("\n");

const verdictSchema = z.object({
  unsupportedClaims: z
    .array(z.string())
    .describe("Claims in the answer that the passages do not support."),
  reasoning: z.string().describe("One or two sentences explaining the score."),
  score: z
    .number()
    .int()
    .min(1)
    .max(5)
    .describe("Faithfulness to the passages, from 1 to 5."),
});

export type Verdict = z.infer<typeof verdictSchema>;

function buildJudgePrompt({
  question,
  passages,
  answer,
}: {
  question: string;
  passages: readonly Chunk[];
  answer: string;
}): string {
  const context = formatPassages(passages);
  return [
    "Passages from the report:",
    "",
    context.length > 0 ? context : "(none)",
    "",
    `Question: ${question}`,
    "",
    "Answer to grade:",
    answer,
  ].join("\n");
}

export async function judgeAnswer(
  model: LanguageModel,
  input: { question: string; passages: readonly Chunk[]; answer: string },
): Promise<Verdict> {
  const { output } = await generateText({
    model,
    instructions: JUDGE_INSTRUCTIONS,
    prompt: buildJudgePrompt(input),
    output: Output.object({ schema: verdictSchema }),
    // Retries happen one level up, where they count against the call cap.
    maxRetries: 0,
  });
  return output;
}
