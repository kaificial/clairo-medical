import { toNextJsHandler } from "better-auth/next-js";

import { jsonError } from "@/lib/guard";
import { getAuth } from "@/lib/auth/server";

/**
 * Sign-in, sign-out and session endpoints, all handled by Better Auth. When
 * accounts are switched off they simply don't exist.
 */
async function handle(request: Request): Promise<Response> {
  const auth = getAuth();
  if (!auth) return jsonError("Accounts are not enabled on this site.", 404);
  return (await auth).handler(request);
}

export const { GET, POST, PATCH, PUT, DELETE } = toNextJsHandler(handle);
