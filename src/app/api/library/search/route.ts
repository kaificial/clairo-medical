import { signedInRoute } from "@/lib/auth/route";
import { database } from "@/lib/db/client";
import { librarySearchSchema } from "@/lib/db/inputs";
import { searchLibrary } from "@/lib/db/reports";
import { readJson } from "@/lib/guard";

/**
 * Search across every saved report. The browser turns the query into a vector
 * with the same on-device model it used for the passages, so the server never
 * calls an embedding API.
 */
export const POST = signedInRoute("library", async (request, user) => {
  const body = await readJson(request, librarySearchSchema, {
    maxBytes: 32_000,
    shape: "{ query, vector }",
  });
  if (!body.ok) return body.response;

  const hits = await searchLibrary(
    await database(),
    user.id,
    body.data.query,
    body.data.vector,
  );
  return Response.json({ hits }, { headers: { "cache-control": "no-store" } });
});
