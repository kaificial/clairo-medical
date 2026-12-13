import type { Metadata } from "next";
import {
  Atkinson_Hyperlegible_Mono,
  Atkinson_Hyperlegible_Next,
  Newsreader,
} from "next/font/google";
import { ThemeProvider } from "next-themes";
import "./globals.css";

import { OfflineSupport } from "@/components/offline-support";
import { SiteAnalytics } from "@/components/site-analytics";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { accountsEnabled } from "@/lib/auth/config";

// One family in two voices. The mono face is the report talking, the
// plain face is Clairo. It was drawn to be easy to read, which is the point
// of the whole product.
// Next has no size data for these two newer Atkinson fonts, so it can't build
// a matched fallback and would warn on every start. The plain system fonts
// listed in globals.css stand in while they load instead.
const plain = Atkinson_Hyperlegible_Next({
  variable: "--font-plain",
  subsets: ["latin"],
  display: "swap",
  adjustFontFallback: false,
});

const typed = Atkinson_Hyperlegible_Mono({
  variable: "--font-typed",
  subsets: ["latin"],
  display: "swap",
  adjustFontFallback: false,
});

// A book face for the big headline on the home page only, so the first thing
// you read feels like a printed page. Everything else stays in Atkinson.
const display = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
  display: "swap",
  axes: ["opsz"],
});

export const metadata: Metadata = {
  title: "Clairo",
  description:
    "Understand your medical report. Clairo turns a lab or imaging PDF into plain language.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${plain.variable} ${typed.variable} ${display.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        {/* The first stop for keyboard and screen reader users, so they can
            jump past the header to the page itself. */}
        <a
          href="#main"
          className="bg-background text-foreground focus-visible:ring-ring sr-only z-[200] rounded-md px-4 py-2 text-sm font-medium outline-none focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus-visible:ring-[3px]"
        >
          Skip to content
        </a>
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <SiteHeader accounts={accountsEnabled} />
          {children}
          <SiteFooter />
        </ThemeProvider>
        <SiteAnalytics />
        <OfflineSupport />
      </body>
    </html>
  );
}
