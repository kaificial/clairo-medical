# 8. Error reports and analytics that cannot see report text

- Status: accepted
- Date: 2026-10-23

## Context

A live site needs to know when it breaks and roughly how it is used. But
error trackers collect a lot by default: request bodies, cookies, breadcrumbs
of what was on screen, local variables at the moment of a crash, and
(in recent Sentry versions) AI prompts and answers. Here any of those could
contain a reader's lab results.

## Decision

**Sentry, errors only** (`src/lib/observability/`):

- Only switched on when `NEXT_PUBLIC_SENTRY_DSN` is set. Without it,
  `withSentryConfig` doesn't even wrap the build.
- Every `dataCollection` option is off: user info, cookies, headers, bodies,
  query parameters, AI inputs and outputs, database query data, stack frame
  variables and source context lines.
- No performance tracing (`tracesSampleRate: 0`), no session replay, and every
  breadcrumb is dropped.
- `scrubEvent` runs on every event before it leaves and removes anything that
  slipped through: the request is cut to its method and path, and the user,
  breadcrumbs, extra data and stack frame variables are deleted. Only the os,
  browser, runtime and trace contexts are kept. Any message longer than 60
  characters, or containing a digit, is replaced with
  `[message removed, N characters]`, because "Hemoglobin 9.1 g/dL" is exactly
  the kind of thing a parse error might quote.
- Browser reports go through `/monitoring` on our own domain, so the content
  security policy needs no new address.

**Vercel Web Analytics** counts page views without cookies, and drops the
query string before a view is sent (`src/components/site-analytics.tsx`).

**Server logs** use `describeForLogs`, which keeps error names and status
codes and our own wording, never a provider's error body (which echoes the
request, passages included).

**The usage ledger** (`ai_call`) has no text columns at all.

## Consequences

- A crash report shows the error type, a short message and the stack, which is
  what fixing a bug needs. Some reports lose a useful message because it
  contained a number. That is accepted.
- The scrubber has its own unit test that feeds in a report full of personal
  details and asserts none of it survives.
- No performance data comes from Sentry. Latency per model comes from the
  ledger instead, on `/admin`.
