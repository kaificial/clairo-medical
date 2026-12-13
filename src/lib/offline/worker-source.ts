/**
 * Pages worth keeping for offline use. The account pages are left out on
 * purpose: they show personal data, which should never sit in a cache.
 */
export const OFFLINE_PAGES = ["/", "/viewer", "/privacy", "/terms"] as const;

/** Never cached: the API, sign-in, error reports and the account pages. */
export const NEVER_CACHE = [
  "/api/",
  "/monitoring",
  "/account",
  "/admin",
  "/sign-in",
] as const;

/**
 * The service worker, as text. It is small enough to read in one go:
 *
 * - App code under /_next/static has a hash in its name and never changes,
 *   so it is served from the cache first.
 * - Pages try the network first, and fall back to the last copy (or the
 *   viewer) when offline.
 * - The sample PDF is kept so the example opens offline.
 * - Everything else, the API above all, goes straight to the network.
 */
export function workerSource(version: string): string {
  return `
const CACHE = "clairo-${version}";
const PAGES = ${JSON.stringify(OFFLINE_PAGES)};
const NEVER = ${JSON.stringify(NEVER_CACHE)};

// Each one is added on its own, so one that fails to load is skipped and the
// rest still work offline.
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.allSettled([...PAGES, "/example-medical.pdf"].map((url) => cache.add(url))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("clairo-") && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (NEVER.some((prefix) => url.pathname.startsWith(prefix))) return;

  if (url.pathname.startsWith("/_next/static/") || url.pathname === "/example-medical.pdf") {
    event.respondWith(
      caches.match(request).then((hit) => hit || fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })),
    );
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).then((response) => {
        if (response.ok && PAGES.includes(url.pathname)) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(url.pathname, copy));
        }
        return response;
      }).catch(() =>
        caches.match(url.pathname).then((hit) => hit || caches.match("/viewer")),
      ),
    );
  }
});
`.trimStart();
}
