"use client";

import Link from "next/link";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";

/**
 * Shown when a page breaks. Anything already open in the viewer lives in
 * this browser tab, so trying again is usually all it takes.
 */
export default function Error({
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
    <main
      id="main"
      tabIndex={-1}
      className="mx-auto flex w-full max-w-md flex-1 flex-col items-start justify-center gap-4 px-4 py-24 outline-none"
    >
      <h1 className="font-serif text-3xl tracking-tight">
        Something went wrong
      </h1>
      <p className="text-muted-foreground text-sm">
        This page ran into a problem. Nothing from your report was sent anywhere
        because of it.
        {error.digest ? ` Reference: ${error.digest}.` : ""}
      </p>
      <div className="flex gap-2">
        <Button onClick={() => retry()}>Try again</Button>
        <Button asChild variant="ghost">
          <Link href="/">Home</Link>
        </Button>
      </div>
    </main>
  );
}
