# Threat model

This page lists what Clairo protects, who might attack it, and how each part
of the app defends itself, with the file that does the work. It ends with the
risks we know about and have accepted. It describes v1.0; update it whenever a
route or a store is added.

To report a problem, see [SECURITY.md](../../SECURITY.md).

## What we protect

| Asset                                 | Why it matters                                                                                                                         |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| **The promise that PDFs never leave** | The whole product rests on it. Reading, OCR, search and lab checks run in the browser; the server never receives the file.             |
| **Saved reports**                     | Titles, lab results, text passages and vectors for readers who chose to save. Medical data, so the most sensitive thing on the server. |
| **Sessions**                          | A stolen session can read, export or delete a reader's saved reports, or delete the account.                                           |
| **The AI budget**                     | Every model call costs quota or money. Abuse could exhaust the free tier for everyone, or run up the paid backup.                      |
| **Secrets**                           | Provider keys, OAuth secrets, the session secret, the database URL. See the [leaked secret runbook](../runbooks/leaked-secret.md).     |

## Who might attack

- **Anonymous internet users and bots** calling the public API routes
  directly, to use our AI quota for free or to knock the site over.
- **Another signed-in reader** trying to reach someone else's saved reports by
  guessing or swapping ids.
- **A malicious website** a signed-in reader visits, trying to make their
  browser act on Clairo (cross-site request forgery).
- **Someone who gets a secret**, for example from a leaked `.env.local` or a
  log line.
- **A compromised dependency or CDN** serving altered code.
- **Our own monitoring**, by accident: error reports, analytics and logs that
  record report text without anyone meaning them to.

## Defenses everywhere

- **Feature flags by configuration.** Each new piece only exists when its
  variables are set (`src/env.ts`). A route for a switched-off feature answers
  404, and the sign-in button is not rendered.
- **Validated environment.** `src/env.ts` checks every variable at build time.
  `BETTER_AUTH_SECRET` must be 32 or more characters, `CRON_SECRET` 16 or
  more, and email sign-in is refused when `VERCEL_ENV` is `production`.
- **Body caps before parsing.** `readJson` in `src/lib/guard.ts` rejects a
  declared `content-length` over the cap, then reads the body a piece at a
  time and stops as soon as it passes the cap, so a sender who leaves out the
  header can't stream more. Then it parses JSON and validates with a Zod
  schema. A bad request reaches neither a provider nor the database.
- **Rate limits.** Every route in `ROUTE_LIMITS` (`src/lib/guard.ts`) has a
  per minute limit. Signed-in readers are counted by account, others by
  address (`x-real-ip`, set by Vercel). With Redis these are sliding windows
  shared by every instance (`src/lib/redis/rate-limit.ts`).
- **Security headers on every response** (`next.config.ts`): a content
  security policy (`default-src 'self'`, `object-src 'none'`,
  `frame-ancestors 'none'`, `form-action 'self'`, `base-uri 'self'`, with
  scripts only from our origin and jsDelivr, and connections only to our
  origin, Hugging Face and jsDelivr), HSTS for two years,
  `X-Content-Type-Options: nosniff`, a referrer policy of
  `strict-origin-when-cross-origin`, a permissions policy that turns off
  camera, microphone, geolocation and payments, and
  `Cross-Origin-Opener-Policy: same-origin`. `poweredByHeader` is off. An
  end to end test checks the headers on every deploy.
- **Error messages that leak nothing.** `describeAiFailure`
  (`src/lib/ai/failure.ts`) maps provider failures to a short list of fixed
  messages. Unknown failures get a vague one. Signed-in routes return
  "Something went wrong on our side" for anything unexpected.

## Route by route

| Route                                                                                                  | Who                    | Defenses                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------ | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/chat`, `/api/define`, `/api/simplify`, `/api/labs`, `/api/embed`                                 | anyone                 | Built by `aiRoute` in `src/lib/ai/server.ts`, in this order: per minute limit and a shared daily budget per caller (400 a day anonymous, 1,000 signed in), body cap (16 KB for simplify up to 1.2 MB for embed) and Zod schema with caps on every array and string, then for signed-in readers a 300,000 token daily budget (`src/lib/redis/token-budget.ts`). Lab rows a model returns are dropped unless the name and value appear on the cited page. A 503 always means "not configured", so the browser hides the feature.                                                                                                                  |
| `/api/auth/*`                                                                                          | anyone                 | Better Auth (`src/lib/auth/server.ts`). OAuth only in production. Sessions in the database with no cookie cache, so revoking is immediate. `baseURL` is fixed by `BETTER_AUTH_URL`, or limited to localhost and `*.vercel.app` hosts. Account deletion needs a recent sign-in. After sign-in, `safeNextPath` (`src/lib/auth/next-path.ts`) only accepts a path on this site, so `?next=` can't redirect elsewhere.                                                                                                                                                                                                                              |
| `/api/reports`, `/api/reports/[id]`, `/api/labs/history`, `/api/library/search`, `/api/account/export` | signed in              | `signedInRoute` (`src/lib/auth/route.ts`), in order: feature on (404), signed in (401), same origin for anything but GET (403, `isSameOrigin`), rate limit (429). Then **tenant scoping**: `src/lib/db/reports.ts` is the only module that touches report tables, every function takes the user id first and filters on it, and `src/lib/db/reports.db.test.ts` checks that one reader gets nothing of another's from every function. Ids are validated as UUIDs, and someone else's report answers the same 404 as a missing one. Save is capped at 3 MB and 300 passages (`src/lib/db/inputs.ts`); search at 32 KB. Responses are `no-store`. |
| `/api/feedback`                                                                                        | anyone, from our pages | Off without a database. Same origin check, rate limit, 2 KB cap. Stores only a rating and a reason from a fixed list, never free text, against an answer id that must already exist.                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `/api/cron/cleanup`                                                                                    | Vercel Cron            | `Authorization: Bearer <CRON_SECRET>`, compared in constant time (`timingSafeEqual`). Refuses everyone when the secret is unset. Only deletes expired sessions, expired sign-in codes and usage records older than 90 days.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `/api/health`                                                                                          | anyone                 | Reports features on or off and whether the database and Redis answer, never keys, models or connection strings. An end to end test checks it reveals no secrets.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `/admin`                                                                                               | `ADMIN_EMAILS`         | Server rendered. Answers 404 (not 403) to everyone else, so it doesn't reveal it exists. Shows only aggregates from the usage ledger, which has no text columns.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `/account`, `/account/reports/[id]`                                                                    | signed in              | Server rendered with the same session check, redirecting to sign-in otherwise. Reads go through `reports.ts`, so they are tenant scoped.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `/sw.js`                                                                                               | anyone                 | The service worker (`src/lib/offline/worker-source.ts`) never caches `/api/`, `/monitoring`, `/account`, `/admin` or `/sign-in`, and only handles same origin GET requests. Personal data is never left in the browser's cache.                                                                                                                                                                                                                                                                                                                                                                                                                 |

## Protecting report text from our own tools

- **Saved data is opt in.** Nothing is stored because a file was opened.
  Saving shows a dialog listing what will be sent, vectors are made on the
  device, and the file is identified only by a SHA-256 hash.
- **Readers control it.** The account page downloads everything held about the
  reader (`/api/account/export`), deletes one report or all, signs out other
  devices, and deletes the account; foreign keys cascade so nothing is left
  behind (checked in `reports.db.test.ts`).
- **The definition cache can't hold report text.** Only plain definitions,
  which never see the report, are cached, keyed by a hash of the term
  (`src/lib/redis/answer-cache.ts`). A partial answer is never cached.
- **The usage ledger has no text columns** (`ai_call` in
  `src/lib/db/schema.ts`). Feedback has no free text.
- **Sentry** has every data collection option off, and `scrubEvent`
  (`src/lib/observability/scrub.ts`) strips bodies, cookies, query strings,
  breadcrumbs, user, extra data and stack frame variables, and replaces any
  message over 60 characters or containing a digit. See
  [ADR 0008](../adr/0008-monitoring-that-cannot-see-reports.md).
- **Analytics** drop the query string. **Logs** use `describeForLogs`, which
  keeps error names and status codes but never a provider's error body.

## Supply chain and infrastructure

- GitHub Actions are pinned to full commit hashes, and every workflow starts
  with read only permissions.
- CodeQL scans the TypeScript on every pull request and weekly. CI fails on
  known high severity problems in the packages the site runs
  (`pnpm audit --prod`), and Dependabot proposes updates
  (`.github/dependabot.yml`).
- Production database migrations run from CI only after a person approves
  them in the `production` environment.
- AWS has no stored keys: GitHub and Vercel borrow roles through OIDC, app
  roles carry a permissions boundary, and infrastructure changes need a
  person's approval (see [`infra/README.md`](../../infra/README.md)).
- A $10 monthly AWS budget with a kill switch at $8 caps the cost of abuse
  that gets past the rate limits.

## Known risks we accept

- **Gemini's free tier data terms.** On Google's unpaid tier, submitted
  passages may be used to improve Google's products. The privacy page and
  README say so. A paid tier removes this.
- **OAuth does not work on preview URLs.** Google and GitHub only accept the
  callback URLs registered with them, which are the production domain and
  localhost. Previews can only exercise accounts through the end to end
  suite's email sign-in, which is off in production.
- **The memory fallback is per instance.** When Redis is down or slow, each
  server instance counts on its own, so the effective limit is multiplied by
  the number of instances, and the token budget is not enforced. The AWS
  budget is the backstop.
- **AI routes accept requests from scripts.** They have no same origin check,
  because they hold no user data; rate limits and the daily budgets are the
  defense. Someone can still spend up to the anonymous daily allowance per
  address.
- **Addresses can be shared or rotated.** Anonymous limits key on the client
  address, so many people behind one address share a budget, and an attacker
  with many addresses gets many budgets. The address comes from `x-real-ip`,
  which Vercel sets; on another host it would need a trusted proxy.
- **`'unsafe-inline'` scripts in the content security policy.** Needed by
  Next.js without per request nonces. It weakens the policy against injected
  inline scripts; React's escaping is the main defense against injection.
- **Third party script and model hosts.** OCR loads from jsDelivr, and the
  on-device model from Hugging Face. A compromise there would reach the
  browser. Versions are pinned in `package.json`.
- **Saved passages are readable by whoever holds the database.** They are not
  encrypted per reader. Neon encrypts storage at rest, and the database URL is
  the most important secret we have.
- **Prompt injection from a report.** A passage could contain instructions to
  the model. The model has no tools and only sees that reader's own passages,
  so the worst case is a misleading answer to that reader; citations let them
  check it.
- **No backups of our own.** Loss beyond Neon's history window is permanent
  ([ADR 0007](../adr/0007-no-own-backups.md)).
