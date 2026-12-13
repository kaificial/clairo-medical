import { z } from "zod";

import { buildChatPrompt } from "@/lib/ai/prompt";
import { MAX_HISTORY_MESSAGES, MAX_QUESTION_CHARS } from "@/lib/api-contract";
import {
  aiRoute,
  chunkSchema,
  historySchema,
  streamPrompt,
} from "@/lib/ai/server";
import { answerStyleSchema } from "@/lib/ai/style";

/**
 * Answers a reader's question about their report. The browser has already
 * searched the document and sends only the passages it found, so the file
 * itself never reaches this server.
 */
export const POST = aiRoute({
  route: "chat",
  maxBytes: 512_000,
  shape: "{ question, passages, history?, style? }",
  schema: z.object({
    question: z.string().trim().min(1).max(MAX_QUESTION_CHARS),
    passages: z.array(chunkSchema).max(12),
    history: historySchema.max(MAX_HISTORY_MESSAGES).optional(),
    style: answerStyleSchema.optional(),
  }),
  handle: (body, request) =>
    streamPrompt(buildChatPrompt(body), { signal: request.signal }),
});
