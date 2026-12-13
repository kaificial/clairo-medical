"use client";

import { ThumbsDown, ThumbsUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { rateAnswer } from "@/lib/ai/client";
import {
  FEEDBACK_REASONS,
  type FeedbackReason,
  type Rating,
} from "@/lib/api-contract";
import { cn } from "@/lib/utils";

// A Record, so adding a reason to the shared list without a label here fails
// the typecheck.
const LABELS: Record<FeedbackReason, string> = {
  wrong: "Wrong",
  "no-citation": "Missing a page",
  unclear: "Hard to follow",
  other: "Something else",
};

const REASONS = FEEDBACK_REASONS.map((value) => ({
  value,
  label: LABELS[value],
}));

const CHIP =
  "rounded-[6px] border border-foreground/15 px-2 py-1 text-xs transition-colors hover:bg-foreground/[0.06] hover:border-foreground/30 focus-visible:ring-ring/70 outline-none focus-visible:ring-2";

const MESSAGES = {
  thanks: "Thanks for the feedback.",
  failed: "Feedback could not be sent.",
} as const;

/**
 * Was this answer helpful? A thumbs down offers a few fixed reasons. The
 * ratings tell us which wording of the instructions works best.
 *
 * Each step replaces the buttons that were pressed, so focus is carried to
 * whatever takes their place instead of being dropped.
 */
export function AnswerFeedback({ answerId }: { answerId: string }) {
  const [state, setState] = useState<
    "idle" | "asking-why" | "thanks" | "failed"
  >("idle");
  const firstReason = useRef<HTMLButtonElement>(null);
  const message = useRef<HTMLParagraphElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    if (!moved.current) return;
    if (state === "asking-why") firstReason.current?.focus();
    if (state === "thanks" || state === "failed") message.current?.focus();
  }, [state]);

  function go(next: typeof state) {
    moved.current = true;
    setState(next);
  }

  async function send(rating: Rating, reason?: FeedbackReason) {
    try {
      await rateAnswer({ answerId, rating, reason });
      go("thanks");
    } catch {
      go("failed");
    }
  }

  const done = state === "thanks" || state === "failed";

  return (
    <div
      role="group"
      aria-label="Rate this answer"
      className="flex flex-wrap items-center gap-1.5"
    >
      <p
        ref={message}
        role="status"
        tabIndex={-1}
        className="text-muted-foreground text-xs outline-none empty:hidden"
      >
        {done ? MESSAGES[state] : ""}
      </p>
      {state === "idle" ? (
        <>
          <span className="eyebrow" aria-hidden>
            Helpful?
          </span>
          <button
            type="button"
            aria-label="Helpful"
            onClick={() => void send("up")}
            className={cn(CHIP, "px-1.5")}
          >
            <ThumbsUp className="size-3" />
          </button>
          <button
            type="button"
            aria-label="Not helpful"
            onClick={() => go("asking-why")}
            className={cn(CHIP, "px-1.5")}
          >
            <ThumbsDown className="size-3" />
          </button>
        </>
      ) : null}
      {state === "asking-why" ? (
        <>
          <span className="eyebrow">What was wrong?</span>
          {REASONS.map(({ value, label }, index) => (
            <button
              key={value}
              ref={index === 0 ? firstReason : undefined}
              type="button"
              onClick={() => void send("down", value)}
              className={CHIP}
            >
              {label}
            </button>
          ))}
        </>
      ) : null}
    </div>
  );
}
