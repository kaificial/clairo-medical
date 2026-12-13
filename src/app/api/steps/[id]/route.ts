import { z } from "zod";

import { signedInRoute } from "@/lib/auth/route";
import { database } from "@/lib/db/client";
import { stepDoneSchema } from "@/lib/db/inputs";
import { setStepDone } from "@/lib/db/reports";
import { jsonError, readJson } from "@/lib/guard";

const idSchema = z.uuid();

type Context = RouteContext<"/api/steps/[id]">;

/** Ticks a saved next step off, or back on. */
export const PATCH = signedInRoute<Context>(
  "save",
  async (request, user, context) => {
    const body = await readJson(request, stepDoneSchema, {
      maxBytes: 1_000,
      shape: "{ done }",
    });
    if (!body.ok) return body.response;

    const id = idSchema.safeParse((await context.params).id);
    const updated = id.success
      ? await setStepDone(await database(), user.id, id.data, body.data.done)
      : false;
    // Someone else's step and a missing one look the same from outside.
    if (!updated) return jsonError("No saved step with that id.", 404);
    return new Response(null, { status: 204 });
  },
);
