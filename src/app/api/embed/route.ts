import { z } from "zod";

import { aiRoute, embedValues } from "@/lib/ai/server";
import {
  EMBED_TASKS,
  MAX_EMBED_CHARS,
  MAX_EMBED_VALUES,
  MAX_PASSAGE_CHARS,
} from "@/lib/api-contract";

/**
 * Only used when a reader picks cloud semantic search over the on-device model.
 * This is the one place report text is sent in bulk, so it runs because someone
 * clicked for it, never just because a file was opened.
 */
export const POST = aiRoute({
  route: "embed",
  maxBytes: MAX_EMBED_CHARS * 3,
  shape: `{ values: string[], task?: "query" | "passage" } with at most ${MAX_EMBED_CHARS} characters in total`,
  schema: z.object({
    values: z
      .array(z.string().max(MAX_PASSAGE_CHARS))
      .min(1)
      .max(MAX_EMBED_VALUES)
      .refine(
        (values) =>
          values.reduce((total, value) => total + value.length, 0) <=
          MAX_EMBED_CHARS,
      ),
    task: z.enum(EMBED_TASKS).optional(),
  }),
  handle: async ({ values, task }) =>
    Response.json({ embeddings: await embedValues(values, task) }),
});
