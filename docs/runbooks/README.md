# Runbooks

A runbook is a short, step by step guide for one thing that can go wrong in
production. Each says how the problem shows up, what still works, and what to
do, in order. They are written to be followed at 2 a.m. by someone who has
never seen the problem before.

| Runbook                                                         | When to use it                                                        |
| --------------------------------------------------------------- | --------------------------------------------------------------------- |
| [Gemini is overloaded](gemini-overloaded.md)                    | Answers fail with "The AI model is busy right now". Check this first. |
| [The AWS budget kill switch tripped](aws-budget-kill-switch.md) | A budget email arrived, or the backup model is refused.               |
| [Neon or Upstash is down](database-or-redis-down.md)            | `/api/health` says `degraded`, or the uptime workflow failed.         |
| [A secret leaked](leaked-secret.md)                             | Any key, token or secret may have been exposed.                       |
| [Restoring from Neon's history](restore-from-neon-history.md)   | Data was damaged or deleted by mistake.                               |
| [Running production migrations](production-migrations.md)       | A pull request changes the database schema.                           |

## Where to look

- **Health:** `GET /api/health` on the live site. `status` is `ok` or
  `degraded`, with a `checks` entry for the database and Redis.
- **Uptime history:** the Uptime workflow in GitHub Actions, which runs every
  30 minutes.
- **Logs:** the Vercel project, Logs. Lines are tagged by area, such as
  `[ai]`, `[limits]`, `[auth]`, `[ledger]`, `[cache]`, `[budget]` and
  `[cron]`.
- **AI usage, cost and failures:** `/admin`, for the emails in `ADMIN_EMAILS`.
- **Errors:** Sentry, if `NEXT_PUBLIC_SENTRY_DSN` is set. Messages that could
  quote a report are removed before they are sent, so expect to see error
  types and stacks rather than full messages.
- **AWS spend:** AWS Budgets, and the alert emails.
