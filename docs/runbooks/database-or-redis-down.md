# Neon or Upstash is down

Clairo uses two hosted services that can fail on their own: Neon (Postgres,
for accounts, saved reports and the usage ledger) and Upstash (Redis, for
shared rate limits, the definition cache and the token budget). The site is
built so that neither can take down reading.

## How it shows up

- **`/api/health`** returns `"status": "degraded"`, with `"database": "down"`
  or `"redis": "down"` under `checks`. Each check gives up after two seconds.
- **The uptime workflow** fails and GitHub emails the repository's watchers.
- **Logs** show `[limits] Redis unavailable` for Redis. For the database
  they show `[auth] could not read the session` and
  `[ledger] could not record a call`.

## What still works

| Feature                                 | Neon down                 | Upstash down                    |
| --------------------------------------- | ------------------------- | ------------------------------- |
| Reading, OCR, search, lab results       | Works                     | Works                           |
| Chat, explain, AI lab extraction        | Works                     | Works                           |
| Rate limits                             | Work                      | Counted in memory, per instance |
| Definition cache                        | Not affected              | Every request is a miss         |
| Token budget for signed-in readers      | Not affected              | Not enforced                    |
| Signing in, saved reports, account page | Unavailable               | Works                           |
| Usage ledger, `/admin`, answer feedback | Not recorded, unavailable | Works                           |

Why: `withFallback` in `src/lib/guard.ts` falls back to the memory limiter
when Redis throws or takes longer than 1.5 seconds. A failing cache read is
treated as a miss, and a failing token budget never blocks anyone.
`currentUser` in `src/lib/auth/server.ts` treats a database it can't reach as
"signed out", so AI routes keep answering as if the reader were anonymous.

## What to do

1. **Check the provider's status page** (Neon or Upstash). If they report an
   incident, there is nothing to fix on our side; wait for it to clear.
2. **Check our credentials haven't changed.** A rotated or deleted token looks
   exactly like an outage. Compare `DATABASE_URL` and the Upstash variables
   in Vercel (`vercel env ls production`) with the provider consoles.
3. **Check usage limits on the free plans.** Both providers pause or throttle
   a free database that goes over its monthly allowance. Their consoles show
   it.
4. **While Redis is down,** limits are looser (each instance counts on its
   own). Keep an eye on `/admin` (if the database is up) and on the AWS
   budget emails.
5. **Once it is back,** confirm `/api/health` says `ok`, and run the uptime
   workflow by hand (Actions, Uptime, Run workflow) to clear the failure.
