import "server-only";

import path from "node:path";

import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";

import * as schema from "./schema";

export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;

const MIGRATIONS = path.join(process.cwd(), "drizzle");

/**
 * A postgres:// URL connects to a real server (Neon in production). A
 * pglite: URL runs Postgres, pgvector included, inside this process: in
 * memory for tests, or in a folder for local development. That database is
 * brought up to date with the migrations as soon as it opens, so there is
 * nothing to install or start by hand.
 */
export async function openDatabase(url: string): Promise<Database> {
  if (url.startsWith("pglite:")) {
    const { PGlite } = await import("@electric-sql/pglite");
    const { vector } = await import("@electric-sql/pglite-pgvector");
    const { drizzle } = await import("drizzle-orm/pglite");
    const { migrate } = await import("drizzle-orm/pglite/migrator");

    const location = url.slice("pglite:".length);
    const client = await PGlite.create(
      location === "memory" ? undefined : location,
      { extensions: { vector } },
    );
    const db = drizzle({ client, schema });
    await migrate(db, { migrationsFolder: MIGRATIONS });
    return db;
  }

  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const { attachDatabasePool } = await import("@vercel/functions");

  // A small pool per server instance. Vercel reuses instances across
  // requests, and attachDatabasePool closes idle connections before an
  // instance is frozen, so none are left hanging on Neon's side.
  const pool = new Pool({
    connectionString: url,
    max: 5,
    idleTimeoutMillis: 5_000,
  });
  attachDatabasePool(pool);
  return drizzle({ client: pool, schema });
}
