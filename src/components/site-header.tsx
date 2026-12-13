"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { UserMenu } from "@/components/account/user-menu";
import { Logo, LOGO_HOVER } from "@/components/logo";
import { GITHUB_URL, NAV_LINKS } from "@/components/nav-links";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const LINK =
  "site-link focus-visible:ring-ring/70 outline-none focus-visible:ring-[3px]";

/**
 * The letterhead: a raised bar as wide as the page it sits on. Each page sets
 * --site-width, so on the analysis workspace it widens to line up with the
 * report and its panel.
 */
export function SiteHeader({ accounts = false }: { accounts?: boolean }) {
  const pathname = usePathname();

  return (
    // Named so it can be held still while the page under it changes.
    <header className="site-header sticky top-0 isolate z-50 [view-transition-name:site-header]">
      <div className="relative mx-auto flex h-14 w-[calc(100%-3rem)] max-w-[calc(var(--site-width)-3rem)] items-center justify-between gap-4 px-4 sm:grid sm:grid-cols-[1fr_auto_1fr] sm:px-5">
        <div aria-hidden className="site-bar absolute -z-10" />
        <Link
          href="/"
          transitionTypes={["nav-back"]}
          className="group focus-visible:ring-ring/70 flex items-center gap-2 rounded-sm outline-none focus-visible:ring-[3px]"
        >
          <Logo className={cn("logo-enter size-5", LOGO_HOVER)} />
          <span className="text-lg font-bold tracking-tight lowercase">
            Clairo
          </span>
        </Link>

        <nav className="hidden items-center gap-8 sm:flex">
          {NAV_LINKS.map((item) =>
            item.href.includes("?") ? (
              // Reading the query string needs a Suspense boundary, or every
              // static page would have to be drawn in the browser instead.
              <Suspense
                key={item.href}
                fallback={<NavLink href={item.href} label={item.label} />}
              >
                <QueryNavLink href={item.href} label={item.label} />
              </Suspense>
            ) : (
              <NavLink
                key={item.href}
                href={item.href}
                label={item.label}
                current={pathname === item.href}
              />
            ),
          )}
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noreferrer"
            className={LINK}
          >
            GitHub
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </nav>

        <div className="flex items-center gap-1.5 justify-self-end">
          {/* On a phone the sign-in button needs this room, and the footer
              links to GitHub too. */}
          {accounts ? null : (
            <Button
              asChild
              variant="ghost"
              size="icon"
              className="sm:hidden"
              aria-label="Clairo on GitHub (opens in a new tab)"
            >
              <a href={GITHUB_URL} target="_blank" rel="noreferrer">
                <GithubIcon />
              </a>
            </Button>
          )}
          <ThemeToggle />
          {accounts ? <UserMenu /> : null}
          <Button
            asChild
            variant="outline"
            size="sm"
            className="pill-face h-8 gap-0.5 rounded-[7px]"
          >
            <Link href="/viewer" transitionTypes={["nav-forward"]}>
              {/* Shortened on the narrowest phones so the bar never runs past
                  the screen. Screen readers still hear the whole name. */}
              Open<span className="max-[399px]:sr-only"> a report</span>
              <ChevronRight aria-hidden className="size-3.5" />
            </Link>
          </Button>
        </div>
      </div>
    </header>
  );
}

function NavLink({
  href,
  label,
  current = false,
}: {
  href: string;
  label: string;
  current?: boolean;
}) {
  return (
    <Link
      href={href}
      transitionTypes={["nav-forward"]}
      aria-current={current ? "page" : undefined}
      className={LINK}
    >
      {label}
    </Link>
  );
}

/** A link with a query string, such as the example report, marked current only when the query matches too. */
function QueryNavLink({ href, label }: { href: string; label: string }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const target = new URL(href, "http://clairo.local");
  const current =
    pathname === target.pathname &&
    [...target.searchParams].every(([key, value]) => params.get(key) === value);

  return <NavLink href={href} label={label} current={current} />;
}

function GithubIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
}
