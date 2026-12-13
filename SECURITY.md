# Security policy

Clairo handles medical reports, so security problems matter here even though
it is a personal project. Thank you for taking the time to report one.

## How to report

Please report privately, through GitHub's private vulnerability reporting:

**<https://github.com/kaificial/clairo-medical/security/advisories/new>**

Don't open a public issue or pull request for a security problem, and don't
post details anywhere public until a fix is out.

A useful report says what you found, where (a route, a page or a file), how
to reproduce it, and what an attacker could do with it. A short proof of
concept helps.

The same address is published at `/.well-known/security.txt` on the live site.

## What's in scope

- The web app in this repository: its pages, API routes, sign-in and sessions,
  saved reports, and the service worker.
- Anything that lets one reader see, change or delete another reader's data.
- Anything that sends report text somewhere the
  [privacy section of the README](README.md#privacy) says it doesn't go,
  including error reports, analytics, logs and caches.
- Ways around the rate limits or budgets that could run up provider costs.
- The Terraform in `infra/` and the GitHub Actions workflows.

## What's out of scope

- Problems in Google, GitHub, Vercel, Neon, Upstash, Sentry or AWS
  themselves. Please report those to the provider.
- The AI model saying something wrong or unhelpful. That is a quality issue;
  open a normal issue.
- Denial of service by sheer volume, and findings that need a compromised
  device or browser.
- Reports from automated scanners without a demonstrated impact.
- The risks already listed as accepted in the
  [threat model](docs/security/threat-model.md), unless you have found a way
  to make one worse than described.

## What to expect

This is maintained by one person in their spare time, so these are goals, not
guarantees:

- An acknowledgement within a week.
- An assessment, and a plan or a reason why not, within two weeks.
- A fix for anything serious as soon as possible, and credit in the advisory
  if you want it.

There is no bug bounty.

## Testing

Please test only against your own account and your own data, or a local copy
(`pnpm dev` with `DATABASE_URL=pglite:memory` gives you a full setup in a
minute; see the README). Never use real medical records, never access other
people's data, and stop as soon as you have shown the problem.
