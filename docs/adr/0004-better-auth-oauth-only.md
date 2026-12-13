# 4. Better Auth with Google and GitHub sign-in only

- Status: accepted
- Date: 2026-10-23

## Context

Saving reports needs accounts. The options were a hosted identity service
(Clerk, Auth0, Cognito) or a library that keeps users in our own database.

A hosted service adds another company that holds data about our readers, and
most charge once usage grows. Email and password sign-in brings its own work:
an email provider for verification and password resets, and password storage
to get right.

## Decision

Use Better Auth, an open source library, with its tables in our own Postgres
(`src/lib/db/schema.ts`), configured in `src/lib/auth/server.ts`:

- Sign-in with Google or GitHub only. No email provider, so no verification
  or reset emails to send.
- Email and password exists only for local development and the end to end
  tests (`AUTH_EMAIL_PASSWORD=1`). `src/env.ts` refuses it when `VERCEL_ENV`
  is `production`.
- No session cookie cache. Every check reads the session from the database,
  so signing out a device or deleting an account takes effect at once.
- Visitors without a session cookie never cause a database lookup.
- Account deletion is enabled and cascades to every saved report.
- The header shows the reader's initials, not their provider photo, so no
  image is loaded from Google or GitHub.

## Consequences

- No extra vendor and no cost. Users, sessions and saved data live in one
  database, which makes export and deletion one query each.
- Every session check costs a database query for signed-in readers. That is
  the price of immediate revocation.
- Readers without a Google or GitHub account cannot sign in. Reading never
  needs an account, so this only limits saving.
- OAuth callback URLs are fixed per app, so sign-in works on the production
  domain and on localhost, but not on Vercel preview URLs.
