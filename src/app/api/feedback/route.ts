import { z } from "zod";

import { FEEDBACK_REASONS, RATINGS } from "@/lib/api-contract";
import { database, databaseConfigured } from "@/lib/db/client";
import { recordFeedback } from "@/lib/db/usage";
import { isSameOrigin, jsonError, readJson } from "@/lib/guard";
import { limitRequest } from "@/lib/limits";

const schema = z.object({
  answerId: z.uuid(),
  rating: z.enum(RATINGS),
  reason: z.enum(FEEDBACK_REASONS).nullable().default(null),
});

/**
 * A thumbs up or down on one answer. Only the rating and a reason picked from
 * a fixed list are stored, never free text, so nothing from a report can end
 * up here.
 */
export async function POST(request: Request): Promise<Response> {
  if (!databaseConfigured) {
    return jsonError("Feedback is not enabled on this site.", 404);
  }
  if (!isSameOrigin(request)) {
    return jsonError("That request did not come from this site.", 403);
  }

  const limited = await limitRequest(request, "feedback");
  if (limited) return limited;

  const body = await readJson(request, schema, {
    maxBytes: 2_000,
    shape: "{ answerId, rating, reason? }",
  });
  if (!body.ok) return body.response;

  try {
    const found = await recordFeedback(await database(), {
      aiCallId: body.data.answerId,
      rating: body.data.rating,
      reason: body.data.reason,
    });
    return found
      ? new Response(null, { status: 204 })
      : jsonError("No answer with that id.", 404);
  } catch (cause) {
    console.error(`[feedback] could not record. ${String(cause)}`);
    return jsonError("Something went wrong on our side. Try again.", 500);
  }
}
