import { z } from "zod";

import { modelIdsFor } from "@/lib/ai/config";
import {
  buildDefinitionPrompt,
  buildExactDefinitionPrompt,
} from "@/lib/ai/prompt";
import { aiRoute, chunkSchema, streamPrompt } from "@/lib/ai/server";
import { answerStyleSchema, styleTag } from "@/lib/ai/style";
import { TASKS } from "@/lib/ai/tasks";
import { MAX_DEFINE_PASSAGES, MAX_TERM_CHARS } from "@/lib/api-contract";
import { definitionKey } from "@/lib/redis/answer-cache";

/**
 * Called when someone highlights a word in their report and asks what it means.
 * "explain" grounds the answer in the report passages that mention it. "exact"
 * skips the report entirely and gives the plain dictionary definition, which
 * is the same for everyone, so it is cached.
 */
export const POST = aiRoute({
  route: "define",
  maxBytes: 64_000,
  shape: "{ term, passages, mode?, style? }",
  schema: z.object({
    term: z.string().trim().min(1).max(MAX_TERM_CHARS),
    passages: z.array(chunkSchema).max(MAX_DEFINE_PASSAGES),
    mode: z.enum(["explain", "exact"]).default("explain"),
    style: answerStyleSchema.optional(),
  }),
  handle: ({ term, passages, mode, style }, request) =>
    mode === "exact"
      ? streamPrompt(buildExactDefinitionPrompt(term, style), {
          signal: request.signal,
          cacheKey: definitionKey({
            term,
            models: modelIdsFor("exact"),
            promptVersion: `${TASKS.exact.version}:${styleTag(style)}`,
          }),
        })
      : streamPrompt(buildDefinitionPrompt({ term, passages, style }), {
          signal: request.signal,
        }),
});
