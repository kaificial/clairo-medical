# Running production migrations

A migration is a SQL file in `drizzle/` that changes the database's shape:
a new table, a new column, an index. They are generated from
`src/lib/db/schema.ts` and applied in order. Each one runs once per database.

Local and test databases (`pglite:`) apply migrations by themselves when they
open (`src/lib/db/connect.ts`). Neon in production does not. Migrations there
are applied deliberately, by a person.

## Rules

- **Generate, never hand write.** Change `schema.ts`, then run
  `pnpm db:generate`. Review the SQL it writes.
- **Never edit a migration that has been applied anywhere.** Fix it with a new
  one.
- **Only add things** (new tables, new nullable columns, new indexes). The
  migration runs while the previous version of the site is still serving,
  so it must keep working. To remove or rename something, first ship code
  that no longer uses it, then remove it in a later migration.
- **Back out with a new migration**, not by restoring, unless data was
  damaged (see [Restoring from Neon's history](restore-from-neon-history.md)).

## Steps

1. **Try it on a Neon branch first.** In the Neon console, create a branch
   from production. Then, from your machine:

   ```bash
   DATABASE_URL="<the branch connection string>" pnpm db:migrate
   ```

   Open the site locally against that branch, or use `pnpm db:studio`, and
   check the data still looks right. Delete the branch afterwards.

2. **Merge the pull request** that contains the migration. CI has already run
   `pnpm db:check` and the database tests against it.
3. **Approve the production migrations job.** After CI passes on `main`, the
   job "migrate production database" in
   [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) runs
   `pnpm db:migrate` against production. It waits in the `production`
   environment until a person approves it. It only exists once the repository
   variable `MIGRATE_PRODUCTION` is `true` and the secret
   `DATABASE_URL_PRODUCTION` (Neon's direct, unpooled connection string) is
   set.
4. **Watch it finish,** then confirm `/api/health` says `ok` and sign in to
   check a saved report opens.

Run the production migration from your own machine only if the job can't run,
and only against a connection string you have copied for that one task.
