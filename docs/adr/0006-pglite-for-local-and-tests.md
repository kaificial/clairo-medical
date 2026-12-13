# 6. PGlite for local development and tests, not Docker

- Status: accepted
- Date: 2026-10-23

## Context

The database code needs real Postgres to test: pgvector distance, a
generated full-text column, transactions, and cascading deletes all behave in
ways a mock would hide. The usual answer is Postgres in a Docker container.
That means installing Docker, starting a service before every test run, and a
service container in CI. On Windows laptops in particular, Docker is heavy.

PGlite is Postgres compiled to WebAssembly. It runs inside a Node process and
supports the pgvector extension.

## Decision

`DATABASE_URL` accepts `pglite:memory` and `pglite:<folder>` alongside real
`postgres://` URLs (`src/lib/db/connect.ts`). A PGlite database applies the
migrations in `drizzle/` as soon as it opens, so there is nothing to install
or start by hand.

- Local development: `pglite:./.data/clairo` keeps data between restarts.
- Database tests (`pnpm test:db`) and the end to end job in CI:
  `pglite:memory`, a fresh database each run.
- Production: Neon over `postgres://`.

The connection is kept on `globalThis`, because Next.js bundles routes
separately and each bundle would otherwise open its own copy.

## Consequences

- `pnpm install && pnpm dev` is all a new contributor needs, accounts
  included.
- Tests run the same SQL and the same migrations as production.
- PGlite is single connection and in process, so it says nothing about
  connection pooling or load. Those are only exercised against Neon.
- PGlite and its pgvector extension load WebAssembly from their package
  folder, so `next.config.ts` keeps them out of the server bundle
  (`serverExternalPackages`).
