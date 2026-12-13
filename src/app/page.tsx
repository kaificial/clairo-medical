import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";

import { BloomField } from "@/components/home/bloom-field";
import { HowItReads } from "@/components/home/how-it-reads";
import { PlainSwitch } from "@/components/home/plain-switch";
import { PageTransition } from "@/components/page-transition";
import { Button } from "@/components/ui/button";

// The order things arrive in on a first visit, in milliseconds. home.css
// plays each piece in from a soft blur at its time.
const step = (ms: number) => ({ "--d": ms }) as CSSProperties;

export default function Home() {
  return (
    <PageTransition>
      <main
        data-home
        id="main"
        tabIndex={-1}
        className="flex flex-1 flex-col overflow-x-clip outline-none"
      >
        <div aria-hidden className="home-rule mt-2" />
        <div className="home-frame mx-auto w-full max-w-(--site-width) flex-1 px-3 pt-3 pb-24 sm:px-4 sm:pt-4">
          <BloomField className="home-plate w-full" />

          <section className="mt-5 grid grid-cols-1 gap-x-12 lg:grid-cols-[1fr_minmax(0,23rem)]">
            <div
              data-step
              style={step(1000)}
              className="flex flex-wrap gap-3 lg:col-start-1 lg:row-start-1"
            >
              <Button
                asChild
                className="home-cta h-10 gap-0.5 rounded-[7px] pr-3 pl-4"
              >
                <Link
                  href="/viewer?example=1"
                  transitionTypes={["nav-forward"]}
                >
                  Try the example
                  <ChevronRight aria-hidden className="size-3.5" />
                </Link>
              </Button>
              <Button
                asChild
                variant="outline"
                className="pill-face h-10 gap-0.5 rounded-[7px] pr-3 pl-4"
              >
                <Link href="/viewer" transitionTypes={["nav-forward"]}>
                  Use your own report
                  <ChevronRight aria-hidden className="size-3.5" />
                </Link>
              </Button>
            </div>

            <h1
              data-step
              style={step(1400)}
              className="font-display mt-8 self-start text-[clamp(2.25rem,4.4vw,3.75rem)] leading-[1.02] font-normal tracking-[-0.025em] text-balance lg:col-start-1 lg:row-start-2"
            >
              Your medical report,
              <br className="max-sm:hidden" /> read back in plain words
            </h1>

            {/* On a wide screen the card starts level with the buttons. */}
            <PlainSwitch className="mt-8 self-start sm:max-w-md lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0 lg:max-w-none" />
          </section>

          <HowItReads className="mt-16 sm:mt-20" />
        </div>
      </main>
    </PageTransition>
  );
}
