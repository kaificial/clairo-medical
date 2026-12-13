import "server-only";

import { env } from "@/env";

import { openDatabase, type Database } from "./connect";

export const databaseConfigured = Boolean(env.DATABASE_URL);

/**
 * Next.js bundles pages and API routes separately, and each bundle gets its
 * own copy of this module. Keeping the connection on globalThis means the
 * whole server process shares one pool, and one in-memory database in tests,
 * instead of each bundle opening its own.
 */
const shared = globalThis as typeof globalThis & {
  clairoDatabase?: Promise<Database>;
};

/**
 * The database, opened on first use. Throws when DATABASE_URL isn't set, so
 * callers check `databaseConfigured` (or that accounts are on) first.
 */
export function database(): Promise<Database> {
  if (!env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not set, so there is no database.");
  }
  shared.clairoDatabase ??= openDatabase(env.DATABASE_URL).catch(
    (cause: unknown) => {
      shared.clairoDatabase = undefined;
      throw cause;
    },
  );
  return shared.clairoDatabase;
}
