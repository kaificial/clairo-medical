import "server-only";

import { getSessionCookie } from "better-auth/cookies";

import { isSameOrigin, jsonError, type LimitedRoute } from "@/lib/guard";
import { limitRequest } from "@/lib/limits";

import { accountsEnabled } from "./config";
import { currentUser, type SignedInUser } from "./server";

/**
 * Who sent this request, or a ready to send 429. A session cookie can only be
 * checked by asking the database, and anyone can make one up, so cookie
 * lookups are limited per address before they happen. Requests without a
 * cookie never touch the database and don't count.
 */
export async function identify(
  request: Request,
): Promise<{ user: SignedInUser | null } | { limited: Response }> {
  if (!accountsEnabled || !getSessionCookie(request.headers)) {
    return { user: null };
  }
  const limited = await limitRequest(request, "session");
  if (limited) return { limited };
  return { user: await currentUser(request.headers) };
}

/**
 * Wraps a route that only makes sense for a signed-in reader. In order: is
 * the feature on (404), is someone signed in (401, after the per address
 * limit on session lookups), did the request come from our own pages if it
 * changes anything (403), and is it within its rate limit (429). Only then
 * does the handler run, with the user it is for.
 */
export function signedInRoute<Context = unknown>(
  route: LimitedRoute,
  handle: (
    request: Request,
    user: SignedInUser,
    context: Context,
  ) => Promise<Response>,
) {
  return async (request: Request, context: Context): Promise<Response> => {
    if (!accountsEnabled) {
      return jsonError("Accounts are not enabled on this site.", 404);
    }

    const caller = await identify(request);
    if ("limited" in caller) return caller.limited;
    const { user } = caller;
    if (!user) return jsonError("Sign in to use this.", 401);

    if (request.method !== "GET" && !isSameOrigin(request)) {
      return jsonError("That request did not come from this site.", 403);
    }

    const limited = await limitRequest(request, route, user.id);
    if (limited) return limited;

    try {
      return await handle(request, user, context);
    } catch (cause) {
      console.error(`[${route}] request failed. ${String(cause)}`);
      return jsonError("Something went wrong on our side. Try again.", 500);
    }
  };
}
