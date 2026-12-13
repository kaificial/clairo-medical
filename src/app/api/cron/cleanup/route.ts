import { timingSafeEqual } from "node:crypto";

import { env } from "@/env";
import { database, databaseConfigured } from "@/lib/db/client";
import { cleanUp } from "@/lib/db/usage";
import { jsonError } from "@/lib/guard";

export const dynamic = "force-dynamic";

function authorized(request: Request): boolean {
  const secret = env.CRON_SECRET;
  const sent = request.headers.get("authorization") ?? "";
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(sent);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * The daily tidy up, called by Vercel Cron with CRON_SECRET: expired sessions
 * and sign-in codes go, and usage records older than 90 days. Nobody else can
 * trigger it.
 */
export async function GET(request: Request): Promise<Response> {
  if (!authorized(request)) return jsonError("Not allowed.", 401);
  if (!databaseConfigured) return Response.json({ skipped: "no database" });

  try {
    const removed = await cleanUp(await database());
    console.info(`[cron] cleanup ${JSON.stringify(removed)}`);
    return Response.json(removed);
  } catch (cause) {
    console.error(`[cron] cleanup failed. ${String(cause)}`);
    return jsonError("Cleanup failed.", 500);
  }
}
