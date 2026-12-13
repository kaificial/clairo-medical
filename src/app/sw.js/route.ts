import { version } from "../../../package.json";
import { workerSource } from "@/lib/offline/worker-source";

export const dynamic = "force-static";

/**
 * The service worker that lets Clairo open offline. Served from the site root
 * so it can look after every page. A new deploy changes the cache name, which
 * clears the old copies.
 */
export function GET(): Response {
  const build = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local";
  return new Response(workerSource(`${version}-${build}`), {
    headers: {
      "content-type": "text/javascript; charset=utf-8",
      // Browsers must always check for a newer worker.
      "cache-control": "no-cache",
    },
  });
}
