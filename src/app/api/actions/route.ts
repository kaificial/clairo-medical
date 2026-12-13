import { z } from "zod";

import { MAX_ACTION_PASSAGES } from "@/lib/actions";
import { extractActions } from "@/lib/ai/action-extraction";
import { firstThatAnswers } from "@/lib/ai/fallback";
import { aiRoute, chunkSchema, modelsFor, noteUsage } from "@/lib/ai/server";
import { TASKS } from "@/lib/ai/tasks";

/**
 * Lists what a report asks for: follow-ups, referrals, medicine changes and
 * when to seek care. The browser picks the passages that ask for something
 * and works out the report date; everything else stays on the device. Items
 * the model reports are checked against the passages before they go back.
 */
export const POST = aiRoute({
  route: "actions",
  maxBytes: 256_000,
  shape: "{ passages, reportDate }",
  schema: z.object({
    passages: z.array(chunkSchema).min(1).max(MAX_ACTION_PASSAGES),
    reportDate: z.iso.date().nullable(),
  }),
  handle: async ({ passages, reportDate }, request) =>
    Response.json(
      await firstThatAnswers(
        modelsFor("actions"),
        ({ id, model }) =>
          extractActions({
            model,
            passages,
            reportDate,
            signal: request.signal,
            onUsage: (usage) =>
              noteUsage({
                model: id,
                promptVersion: TASKS.actions.version,
                ...usage,
              }),
          }),
        request.signal,
      ),
      { headers: { "cache-control": "no-store" } },
    ),
});
