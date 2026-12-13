"use client";

import { useEffect } from "react";

import "./globals.css";

/**
 * The last resort, when even the site's frame fails to render. It brings its
 * own <html> because the normal layout is what broke.
 */
export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_SENTRY_DSN) return;
    void import("@sentry/nextjs").then((Sentry) =>
      Sentry.captureException(error),
    );
  }, [error]);

  return (
    <html lang="en">
      <body className="flex min-h-screen items-center justify-center p-6">
        <main className="flex max-w-md flex-col gap-4">
          <h1 className="font-serif text-3xl tracking-tight">
            Clairo could not load
          </h1>
          <p className="text-muted-foreground text-sm">
            Something went wrong while starting the page. Try again, and if it
            keeps happening, come back in a few minutes.
          </p>
          <button
            type="button"
            onClick={() => retry()}
            className="bg-primary text-primary-foreground w-fit rounded-md px-4 py-2 text-sm font-medium"
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
