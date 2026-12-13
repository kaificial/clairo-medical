"use client";

import { Analytics } from "@vercel/analytics/next";

/**
 * Page views only, with no cookies. The query string is dropped before the
 * view is counted, so nothing a reader typed or opened ends up in analytics.
 * Off the Vercel platform this does nothing.
 */
export function SiteAnalytics() {
  return (
    <Analytics
      beforeSend={(event) => ({ ...event, url: event.url.split("?")[0] ?? "" })}
    />
  );
}
