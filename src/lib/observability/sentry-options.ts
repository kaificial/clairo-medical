import type { init } from "@sentry/nextjs";

import { scrubEvent } from "./scrub";

/**
 * Shared by the browser and the server. Errors only, no performance tracing
 * and no session replay: both would record far more about what a reader does
 * than fixing a crash needs.
 */
export function sentryOptions(
  dsn: string | undefined,
): NonNullable<Parameters<typeof init>[0]> {
  return {
    dsn,
    enabled: Boolean(dsn),
    environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.NODE_ENV,
    // Sentry collects all of these by default, AI prompts and answers and
    // database values included. Here they could hold a reader's report, so
    // every one is off, and scrubEvent strips anything that slips through.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
      frameContextLines: 0,
    },
    tracesSampleRate: 0,
    beforeBreadcrumb: () => null,
    beforeSend: scrubEvent,
  };
}
