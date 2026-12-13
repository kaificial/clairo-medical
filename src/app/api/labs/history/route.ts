import { signedInRoute } from "@/lib/auth/route";
import { database } from "@/lib/db/client";
import { labHistory } from "@/lib/db/reports";
import { jsonError } from "@/lib/guard";

/**
 * Every saved reading of one test, or of all tests, across a reader's saved
 * reports, so the lab panel can draw a trend that spans several reports.
 */
export const GET = signedInRoute("library", async (request, user) => {
  const analyte = new URL(request.url).searchParams.get("analyte") ?? undefined;
  if (analyte !== undefined && !/^[a-z0-9-]{1,40}$/.test(analyte)) {
    return jsonError("Expected ?analyte= to be a test key such as alt.", 400);
  }

  return Response.json(
    { readings: await labHistory(await database(), user.id, analyte) },
    { headers: { "cache-control": "no-store" } },
  );
});
