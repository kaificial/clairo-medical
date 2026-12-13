"use client";

import { FlaskConical, Highlighter, MessageCircle, X } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { localFlag } from "@/lib/local-flag";

const dismissed = localFlag("clairo:tips-dismissed");

const TIPS = [
  {
    Icon: FlaskConical,
    title: "Lab results",
    text: "Out of range tests are listed first. Select one to jump to its page.",
  },
  {
    Icon: Highlighter,
    title: "Highlight to explain",
    text: "Select any word in the report for a plain language definition.",
  },
  {
    Icon: MessageCircle,
    title: "Ask with citations",
    text: "Every answer points to the page it came from, so you can check it.",
  },
] as const;

/**
 * Three short tips on a reader's first visit to the viewer, in a card in the
 * corner. Closing them hides them for good on this device. When storage is
 * blocked they stay closed until the page is left, then come back.
 */
export function FirstVisitTips() {
  const hidden = useSyncExternalStore(
    dismissed.subscribe,
    dismissed.get,
    () => true,
  );

  // While the card floats over the bottom of a phone screen, the page keeps
  // focused items clear of it (see .tips-open in globals.css).
  useEffect(() => {
    if (hidden) return;
    const root = document.documentElement;
    root.classList.add("tips-open");
    return () => root.classList.remove("tips-open");
  }, [hidden]);

  if (hidden) return null;

  function close() {
    dismissed.set(true);
    // The close button goes away with the card, so focus moves to the page.
    document.getElementById("main")?.focus({ preventScroll: true });
  }

  return (
    <aside
      aria-label="Getting started"
      onKeyDown={(event) => {
        if (event.key === "Escape") close();
      }}
      // Floating, so appearing after the page loads never pushes the report
      // down (a layout shift).
      className="slab motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 fixed inset-x-4 bottom-4 z-30 flex flex-col gap-4 p-4 sm:left-auto sm:w-[22rem]"
    >
      <div className="flex items-center justify-between">
        <p className="eyebrow">Three things to try</p>
        <Button
          variant="ghost"
          size="icon-xs"
          className="-my-1 rounded-[6px]"
          aria-label="Hide these tips"
          onClick={close}
        >
          <X />
        </Button>
      </div>
      <ol className="grid gap-3.5">
        {TIPS.map(({ Icon, title, text }, index) => (
          <li key={title} className="flex gap-3">
            <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
            <div className="min-w-0">
              <p className="flex items-baseline gap-2 text-sm font-medium">
                <span aria-hidden className="eyebrow tabular-nums">
                  {String(index + 1).padStart(2, "0")}
                </span>
                {title}
              </p>
              <p className="text-muted-foreground mt-0.5 text-xs leading-relaxed">
                {text}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </aside>
  );
}
