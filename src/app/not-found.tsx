import type { Metadata } from "next";
import Link from "next/link";

import { HalftoneMark } from "@/components/halftone-mark";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Not found · Clairo" };

export default function NotFound() {
  return (
    <main
      id="main"
      tabIndex={-1}
      className="mx-auto flex w-full max-w-md flex-1 flex-col items-start justify-center gap-4 px-4 py-24 outline-none"
    >
      <HalftoneMark className="-mb-8 -ml-16 size-72" />
      <p className="text-muted-foreground font-mono text-xs">404</p>
      <h1 className="font-serif text-3xl tracking-tight">
        There is nothing here
      </h1>
      <p className="text-muted-foreground text-sm">
        The page may have moved, or the link may be missing a part. Your reports
        are not affected.
      </p>
      <div className="flex gap-2">
        <Button asChild>
          <Link href="/viewer">Open a report</Link>
        </Button>
        <Button asChild variant="ghost">
          <Link href="/">Home</Link>
        </Button>
      </div>
    </main>
  );
}
