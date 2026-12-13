# Restoring from Neon's history

Clairo keeps no backups of its own ([ADR 0007](../adr/0007-no-own-backups.md)).
Neon keeps a short history of every change instead, and can restore the
database to a point in time inside that window. Use this after a bad
migration, a mistaken delete, or anything else that damaged data.

Everything saved can also be rebuilt by readers from their own PDFs, so a
restore is about convenience, not about losing the only copy.

## Before you start

- **Check the history window.** Neon's console shows how far back this
  project can restore. On the free plan it is short, so act quickly.
- **Find the moment to go back to.** A deploy time from Vercel, a migration
  run from GitHub Actions, or a timestamp from the logs.
- **Know what will be lost.** Restoring the main branch undoes everything
  after that moment, including reports saved since and new accounts.

## Steps

1. **Look before you leap.** In the Neon console, create a new branch from
   the point in time you want. A branch is a full copy that shares storage
   with the original, so it is quick and free. Connect to it and check the
   data looks right:

   ```bash
   DATABASE_URL="<the branch connection string>" pnpm db:studio
   ```

2. **Pause writes, if you can.** For a full restore, consider removing
   `DATABASE_URL` from production for a few minutes and redeploying. Accounts
   switch off cleanly, and reading keeps working (see
   [Neon or Upstash down](database-or-redis-down.md)).
3. **Restore.** Either restore the main branch to that point in time from the
   Neon console, or, if only a few rows are wrong, copy them across from the
   branch by hand.
4. **Check the migrations match.** If you restored to before a migration ran,
   the schema is now older than the code. Run the production migrations job
   again (see [Running production migrations](production-migrations.md)).
5. **Put `DATABASE_URL` back** if you removed it, and redeploy.
6. **Confirm** `/api/health` says `ok`, sign in, and open a saved report.
7. **Delete the inspection branch** when you are done.

## Afterwards

If the damage came from a migration, add a test or a `pnpm db:check` style
guard that would have caught it.
