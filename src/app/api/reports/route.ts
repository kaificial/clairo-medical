import { signedInRoute } from "@/lib/auth/route";
import { database } from "@/lib/db/client";
import { MAX_SAVE_BYTES, saveReportSchema } from "@/lib/db/inputs";
import { deleteAllReports, listReports, saveReport } from "@/lib/db/reports";
import { readJson } from "@/lib/guard";

/**
 * Saving is the one time anything from a report is stored on the server, and
 * only because the reader pressed Save: the lab rows, the text passages and
 * their search vectors. The PDF itself is never sent.
 */
export const POST = signedInRoute("save", async (request, user) => {
  const body = await readJson(request, saveReportSchema, {
    maxBytes: MAX_SAVE_BYTES,
    shape: "{ title, sourceKey, pageCount, embeddingModel, labRows, chunks }",
  });
  if (!body.ok) return body.response;

  const saved = await saveReport(await database(), user.id, body.data);
  return Response.json(saved, { status: 201 });
});

export const GET = signedInRoute("library", async (_request, user) =>
  Response.json(
    { reports: await listReports(await database(), user.id) },
    { headers: { "cache-control": "no-store" } },
  ),
);

export const DELETE = signedInRoute("save", async (_request, user) =>
  Response.json({ deleted: await deleteAllReports(await database(), user.id) }),
);
