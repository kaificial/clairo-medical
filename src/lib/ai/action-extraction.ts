import { generateText, Output, type LanguageModel } from "ai";
import { z } from "zod";

import {
  ACTION_KINDS,
  groundModelActions,
  MEDICATION_CHANGES,
  type GroundedActions,
} from "@/lib/actions";
import type { Chunk } from "@/lib/pdf";

import type { TokenUsage } from "./lab-extraction";
import { buildActionPrompt } from "./prompt";
import { TASKS } from "./tasks";

const actionExtractionSchema = z.object({
  items: z.array(
    z.object({
      kind: z.enum(ACTION_KINDS),
      action: z.string().describe("A short plain-language summary."),
      quote: z.string().describe("The full sentence, exactly as printed."),
      page: z.number().int().describe("Page of the passage it came from."),
      timingText: z
        .string()
        .nullable()
        .describe("Timing words exactly as printed in the quote, or null."),
      drug: z.string().nullable(),
      change: z.enum(MEDICATION_CHANGES).nullable(),
    }),
  ),
});

/**
 * Asks the model what the report asks for, then keeps only items whose quote
 * really is on the page. Due dates are worked out afterwards in our code, from
 * the printed timing and the report date.
 */
export async function extractActions({
  model,
  passages,
  reportDate,
  signal,
  onUsage,
}: {
  model: LanguageModel;
  passages: readonly Chunk[];
  reportDate: string | null;
  signal?: AbortSignal;
  onUsage?: (usage: TokenUsage) => void;
}): Promise<GroundedActions> {
  if (passages.length === 0) return { items: [], discarded: 0 };

  const { instructions, messages } = buildActionPrompt(passages);
  const { output, usage } = await generateText({
    model,
    instructions,
    messages,
    output: Output.object({ schema: actionExtractionSchema }),
    maxRetries: 1,
    // Past this a backup model gets its turn, see TASKS.
    timeout: { totalMs: TASKS.actions.totalMs },
    reasoning: TASKS.actions.reasoning,
    abortSignal: signal,
  });

  onUsage?.({
    inputTokens: usage.inputTokens ?? null,
    outputTokens: usage.outputTokens ?? null,
  });
  return groundModelActions(output.items, passages, reportDate);
}
