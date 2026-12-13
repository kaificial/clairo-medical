import { signedInRoute } from "@/lib/auth/route";
import { database } from "@/lib/db/client";
import { exportForUser } from "@/lib/db/reports";

/** "Download my data": everything we hold about the reader, as one file. */
export const GET = signedInRoute("library", async (_request, user) => {
  const data = await exportForUser(await database(), user.id);
  const day = new Date().toISOString().slice(0, 10);

  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="clairo-data-${day}.json"`,
      "cache-control": "no-store",
    },
  });
});
