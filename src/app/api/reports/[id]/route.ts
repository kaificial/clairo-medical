import { z } from "zod";

import { signedInRoute } from "@/lib/auth/route";
import { database } from "@/lib/db/client";
import { deleteReport, getReport } from "@/lib/db/reports";
import { jsonError } from "@/lib/guard";

const idSchema = z.uuid();

type Context = RouteContext<"/api/reports/[id]">;

async function reportId(context: Context): Promise<string | null> {
  const parsed = idSchema.safeParse((await context.params).id);
  return parsed.success ? parsed.data : null;
}

export const GET = signedInRoute<Context>(
  "library",
  async (_request, user, context) => {
    const id = await reportId(context);
    const saved = id ? await getReport(await database(), user.id, id) : null;
    // Someone else's report and a missing one look the same from outside.
    if (!saved) return jsonError("No saved report with that id.", 404);
    return Response.json(saved, { headers: { "cache-control": "no-store" } });
  },
);

export const DELETE = signedInRoute<Context>(
  "save",
  async (_request, user, context) => {
    const id = await reportId(context);
    const deleted = id
      ? await deleteReport(await database(), user.id, id)
      : false;
    if (!deleted) return jsonError("No saved report with that id.", 404);
    return new Response(null, { status: 204 });
  },
);
