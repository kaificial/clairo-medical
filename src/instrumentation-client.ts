/**
 * Error reporting in the browser. The Sentry code is only downloaded when a
 * DSN is configured, so a site without Sentry ships none of it.
 */
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) {
  void Promise.all([
    import("@sentry/nextjs"),
    import("@/lib/observability/sentry-options"),
  ]).then(([Sentry, { sentryOptions }]) => Sentry.init(sentryOptions(dsn)));
}
