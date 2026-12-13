import Link from "next/link";

import { ForestField } from "@/components/home/forest-field";
import { Logo, LOGO_HOVER } from "@/components/logo";
import { GITHUB_URL } from "@/components/nav-links";
import { PauseMotionToggle } from "@/components/pause-motion-toggle";
import { cn } from "@/lib/utils";

const LINK =
  "site-link focus-visible:ring-ring/70 outline-none focus-visible:ring-[3px]";

const COLUMNS = [
  {
    title: "Clairo",
    links: [
      { href: "/viewer", label: "Open a report" },
      { href: "/viewer?example=1", label: "Example report" },
    ],
  },
  {
    title: "Project",
    links: [{ href: GITHUB_URL, label: "GitHub" }],
  },
  {
    title: "Legal",
    links: [
      { href: "/privacy", label: "Privacy notice" },
      { href: "/terms", label: "Terms" },
    ],
  },
] as const;

/** The small print at the foot of the page, as on any printed form. */
export function SiteFooter() {
  return (
    <footer className="border-foreground/15 mt-24 border-t">
      <div className="mx-auto grid max-w-(--site-width) gap-10 px-6 py-12 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] md:gap-16">
        <div>
          <div className="group flex items-center gap-2">
            <Logo className={cn("size-5", LOGO_HOVER)} />
            <span className="text-lg font-bold tracking-tight lowercase">
              Clairo
            </span>
          </div>
          <p className="text-muted-foreground mt-4 max-w-sm text-sm leading-relaxed">
            Clairo helps you understand your document. It is not a medical
            device, does not give a diagnosis, and does not replace your doctor.
          </p>
        </div>

        <nav
          aria-label="Footer"
          className="grid grid-cols-2 gap-8 text-sm sm:grid-cols-3"
        >
          {COLUMNS.map(({ title, links }) => (
            <div key={title}>
              <p className="font-medium">{title}</p>
              <ul className="mt-4 space-y-3">
                {links.map(({ href, label }) => (
                  <li key={href}>
                    {href.startsWith("/") && !href.startsWith("/.") ? (
                      <Link href={href} className={LINK}>
                        {label}
                      </Link>
                    ) : (
                      <a
                        href={href}
                        className={LINK}
                        {...(href.startsWith("http")
                          ? { target: "_blank", rel: "noreferrer" }
                          : {})}
                      >
                        {label}
                        {href.startsWith("http") ? (
                          <span className="sr-only"> (opens in a new tab)</span>
                        ) : null}
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>
      <div className="border-foreground/15 border-t">
        <div className="text-muted-foreground mx-auto flex max-w-(--site-width) flex-wrap items-center justify-between gap-3 px-6 py-5 font-mono text-xs">
          <p>© {new Date().getFullYear()} Clairo</p>
          <PauseMotionToggle />
        </div>
      </div>
      <ForestField className="h-[clamp(11rem,22vw,19rem)]" />
    </footer>
  );
}
