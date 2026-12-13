import type { ReactNode } from "react";

import { PageTransition } from "@/components/page-transition";

/** The shared frame for the privacy notice and the terms. */
export function LegalPage({
  title,
  updated,
  children,
}: {
  title: string;
  updated: string;
  children: ReactNode;
}) {
  return (
    <PageTransition>
      <main
        id="main"
        tabIndex={-1}
        className="mx-auto w-full max-w-2xl flex-1 px-4 py-16 outline-none"
      >
        <h1 className="font-serif text-4xl tracking-tight">{title}</h1>
        <p className="text-muted-foreground mt-2 text-sm">Updated {updated}</p>
        <div className="mt-10 space-y-8 text-[0.95rem] leading-relaxed [&_h2]:mb-2 [&_h2]:font-serif [&_h2]:text-xl [&_h2]:tracking-tight [&_li]:ml-5 [&_li]:list-disc [&_p+p]:mt-3 [&_ul]:mt-2 [&_ul]:space-y-1.5">
          {children}
        </div>
      </main>
    </PageTransition>
  );
}
