# 9. A hand written service worker, not a library

- Status: accepted
- Date: 2026-10-23

## Context

Clairo can be installed to a home screen (`src/app/manifest.ts`), and since
the reading happens on the device, it can work offline. That needs a service
worker: a small script the browser runs in the background to answer requests
from a cache.

Libraries such as Workbox or next-pwa generate one from the build. They are
powerful, but they add a build plugin, generate rules that are hard to read,
and make it easy to cache something by accident. Here an accidental cache is a
privacy bug: an account page or an API answer sitting in the browser's cache
would hold personal data.

## Decision

Write the worker by hand as a short string in
`src/lib/offline/worker-source.ts`, served from `/sw.js` by a route handler.
Its rules fit on one screen:

- App code under `/_next/static/` has a hash in its name and never changes, so
  it is served from the cache first.
- The landing page, viewer, privacy and terms pages try the network first and
  fall back to the last copy (or the viewer) when offline.
- The sample PDF is kept so the example opens offline.
- Nothing under `/api/`, `/monitoring`, `/account`, `/admin` or `/sign-in` is
  ever cached, and only same origin GET requests are touched at all.
- The cache name includes the version and commit, so a new deploy clears the
  old copies, and `/sw.js` is served with `no-cache` so browsers always check
  for a new worker.

## Consequences

- Anyone can read the whole worker and check what it caches. A unit test
  checks the never cache list.
- No build plugin, so nothing to keep in step with Next.js upgrades.
- Features a library would give for free (background sync, precache manifests,
  expiry rules) are not there. Clairo does not need them.
