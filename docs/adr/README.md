# Architecture decision records

An architecture decision record (ADR) is a one page note about one important
choice: what the situation was, what we decided, and what that costs us. They
are written so someone new can see why the code looks the way it does, and
can tell when a reason no longer holds.

Each record is short and never edited after the fact. If a decision changes,
a new record replaces the old one and says so.

| Number                                             | Decision                                                |
| -------------------------------------------------- | ------------------------------------------------------- |
| [0001](0001-local-first-never-store-the-pdf.md)    | Read on the device, and never store the PDF             |
| [0002](0002-neon-over-rds.md)                      | Neon for Postgres, not Amazon RDS                       |
| [0003](0003-upstash-redis-for-rate-limits.md)      | Upstash Redis for shared rate limits, not DynamoDB      |
| [0004](0004-better-auth-oauth-only.md)             | Better Auth with Google and GitHub sign-in only         |
| [0005](0005-gemini-first-bedrock-backup.md)        | Gemini first, with Claude on Bedrock as a paid backup   |
| [0006](0006-pglite-for-local-and-tests.md)         | PGlite for local development and tests, not Docker      |
| [0007](0007-no-own-backups.md)                     | No backups of our own                                   |
| [0008](0008-monitoring-that-cannot-see-reports.md) | Error reports and analytics that cannot see report text |
| [0009](0009-hand-written-service-worker.md)        | A hand written service worker, not a library            |
| [0010](0010-next-steps-rules-first.md)             | Next steps: rules first, the model only adds            |

## Writing a new one

Copy the shape of an existing record: a title that states the decision, then
**Context** (the problem and the options), **Decision** (what we chose, with
file references), and **Consequences** (good and bad). Give it the next
number, and add it to the table above.
