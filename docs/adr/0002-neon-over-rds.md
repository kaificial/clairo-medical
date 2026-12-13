# 2. Neon for Postgres, not Amazon RDS

- Status: accepted
- Date: 2026-10-23

## Context

Accounts and saved reports need a relational database, and search across
saved reports needs vectors next to the text. Postgres with the pgvector
extension does both in one place: a full-text index and a vector index on the
same table, filtered by the same user id.

The project already uses AWS for Bedrock, budgets and the kill switch, so
Amazon RDS was the obvious first choice. But the smallest RDS instance runs
(and bills) around the clock, needs a VPC and security groups, and the site is
on Vercel, so every request would cross the public internet into AWS anyway.

## Decision

Use Neon, a hosted serverless Postgres, on its free plan, connected through
the standard `pg` driver with a small pool per server instance (five
connections, closed when idle). `attachDatabasePool` from `@vercel/functions`
closes idle connections before Vercel freezes an instance. The code only
speaks plain Postgres through Drizzle, so the host can change by changing
`DATABASE_URL`.

## Consequences

- No standing cost. Neon scales to zero when nobody is using the site.
- pgvector is available as an extension, enabled by the first migration
  (`drizzle/0000_enable_pgvector.sql`).
- The first query after a quiet spell is slower while Neon wakes up. The health
  check allows two seconds per dependency.
- Neon's history and restore stand in for our own backups
  ([ADR 0007](0007-no-own-backups.md)).
- The database sits outside the AWS account, so the AWS budget and kill switch
  don't cover it. The free plan has no bill to run up; moving to a paid plan
  would need its own spending limit.
