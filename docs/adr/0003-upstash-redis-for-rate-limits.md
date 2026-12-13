# 3. Upstash Redis for shared rate limits, not DynamoDB

- Status: accepted
- Date: 2026-10-23

## Context

Every AI route spends provider quota, so each has a per minute limit and the
AI routes share a daily budget per caller (`src/lib/guard.ts`). Until v1 those
counts lived in memory. On Vercel the site runs as many instances, each with
its own memory, so a limit of 20 a minute really meant 20 a minute per
instance.

The counts need a store that every instance shares and that answers in a few
milliseconds. DynamoDB would work and is in the AWS account already, but it
would need AWS credentials on every request path, a table design for sliding
windows, and code we would write and test ourselves.

## Decision

Use Upstash Redis over its HTTP API, with `@upstash/ratelimit` for sliding
window limits (`src/lib/redis/rate-limit.ts`). The same store holds two more
small things:

- a 30 day cache for plain definitions, which never see the report, keyed by
  a hash of the term, the models, the prompt version and the reading style
  (`answer-cache.ts`);
- a daily token budget of 300,000 tokens per signed-in reader
  (`token-budget.ts`).

Redis must never take the site down. `withFallback` in `src/lib/guard.ts`
counts a request in memory when Redis throws or takes longer than 1.5 seconds.
A broken cache is a miss, and a broken token budget never blocks a reader.

## Consequences

- Limits mean the same thing however many instances are running.
- HTTP means no connection to hold open and nothing billed while idle. The
  free plan is enough for a personal project's traffic.
- When Redis is down, limits quietly become per instance again until it comes
  back. That is a deliberate trade: slightly looser limits for a while rather
  than an outage. It is logged as `[limits] Redis unavailable` and the health
  check reports `degraded`.
- The token budget is only enforced when Redis is configured.
