import { sql } from "drizzle-orm";

import { chatEnabled, embeddingsEnabled } from "@/lib/ai/config";
import { accountsEnabled } from "@/lib/auth/config";
import { database, databaseConfigured } from "@/lib/db/client";
import { redis } from "@/lib/redis/client";
import { withTimeout } from "@/lib/timeout";

import { version } from "../../../../package.json";

// Answer fresh every time; a cached "ok" would hide a server that is down.
export const dynamic = "force-dynamic";

type Check = "ok" | "down" | "off";

const CHECK_TIMEOUT_MS = 2_000;
/**
 * Opening the database on a fresh server instance is slower than a query: a
 * pglite database runs its migrations, and Neon may be waking from sleep.
 * That gets its own, longer allowance, so a server that has only just
 * started isn't reported as down.
 */
const OPEN_TIMEOUT_MS = 15_000;

async function check(run: () => Promise<unknown>): Promise<Check> {
  try {
    await withTimeout(run(), CHECK_TIMEOUT_MS);
    return "ok";
  } catch {
    return "down";
  }
}

async function checkDatabase(): Promise<Check> {
  let db: Awaited<ReturnType<typeof database>>;
  try {
    db = await withTimeout(database(), OPEN_TIMEOUT_MS);
  } catch {
    return "down";
  }
  return check(() => db.execute(sql`select 1`));
}

/**
 * A quick "are you alive?" check for uptime monitors and deploy smoke tests.
 * It says which features are switched on and whether the database and Redis
 * answer, never which keys or models are behind them. Status is "degraded"
 * when something configured is down, which the uptime workflow treats as a
 * failure, while the parts of the site that need neither keep working.
 */
export async function GET(): Promise<Response> {
  const cacheClient = redis;
  const [db, cache] = await Promise.all([
    databaseConfigured ? checkDatabase() : Promise.resolve<Check>("off"),
    cacheClient
      ? check(() => cacheClient.ping())
      : Promise.resolve<Check>("off"),
  ]);

  return Response.json(
    {
      status: db === "down" || cache === "down" ? "degraded" : "ok",
      version,
      commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
      features: {
        chat: chatEnabled,
        cloudSearch: embeddingsEnabled,
        accounts: accountsEnabled,
      },
      checks: { database: db, redis: cache },
    },
    { headers: { "cache-control": "no-store" } },
  );
}
