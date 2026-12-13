import { z } from "zod";

import { buildSimplifyPrompt } from "@/lib/ai/prompt";
import { aiRoute, streamPrompt } from "@/lib/ai/server";
import { answerStyleSchema } from "@/lib/ai/style";

/**
 * Rewrites an answer already on screen at a sixth grade reading level. The
 * model only ever sees that text, never the report itself.
 */
export const POST = aiRoute({
  route: "simplify",
  maxBytes: 16_000,
  shape: "{ text, style? }",
  schema: z.object({
    text: z.string().trim().min(1).max(4_000),
    style: answerStyleSchema.optional(),
  }),
  handle: ({ text, style }, request) =>
    streamPrompt(buildSimplifyPrompt(text, style), { signal: request.signal }),
});
