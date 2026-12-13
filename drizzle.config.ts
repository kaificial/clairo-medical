import { defineConfig } from "drizzle-kit";

/**
 * `pnpm db:generate` writes a new migration from changes to the schema.
 * `pnpm db:migrate` applies them to DATABASE_URL, which in production is done
 * by the approved CI job, not from a laptop.
 */
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/lib/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
  strict: true,
  verbose: true,
});
