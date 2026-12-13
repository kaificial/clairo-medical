"use client";

import { Pencil, X } from "lucide-react";
import { useCallback, useEffect, useRef, type RefObject } from "react";

import { Logo, LogoLoader } from "@/components/logo";
import { Button } from "@/components/ui/button";
import type { Chunk } from "@/lib/pdf";
import type { Search } from "@/lib/retrieval";
import { cn } from "@/lib/utils";

import { AnswerFeedback } from "./answer-feedback";
import { AnswerText } from "./answer-text";
import { useExplanation } from "./use-explanation";
import { useRangePlace, useTextSelection } from "./use-text-selection";

const PANEL_WIDTH = 320;
const PILL_WIDTH = 220;
const GAP = 8;
const EDGE = 12;
/**
 * While its words are scrolled out of sight the tooltip fades away with them,
 * rather than hanging over the toolbar, and comes back when they return.
 */
const TUCKED =
  "transition-opacity data-[hidden]:pointer-events-none data-[hidden]:opacity-0";

/**
 * A mousedown would normally clear the reader's selection, and the pill's
 * buttons would disappear before their click landed.
 */
function keepSelection(event: React.MouseEvent) {
  event.preventDefault();
}

/**
 * Places a panel just under the highlight and centred on it, nudged in from the
 * window edge when the highlight sits near a side.
 */
function anchor(rect: DOMRect, width: number): { top: number; left: number } {
  const centre = rect.left + rect.width / 2 - width / 2;
  const limit = Math.max(EDGE, window.innerWidth - width - EDGE);

  return {
    top: rect.bottom + GAP,
    left: Math.min(Math.max(EDGE, centre), limit),
  };
}

/**
 * Highlight any word in the report and a small pill appears next to it, offering
 * a report-grounded explanation or the plain dictionary definition. The answer
 * shows up right by the word rather than off in a sidebar, so the reader
 * doesn't lose their place, and it can be reworded at a sixth grade level with
 * one more click.
 *
 * Picking out words needs a pointer or a touch, so keyboard readers get the
 * same answers through the Ask tab and search instead.
 */
export function SelectionExplainer({
  containerRef,
  chunks,
  search,
  onJump,
}: {
  containerRef: RefObject<HTMLElement | null>;
  chunks: readonly Chunk[] | null;
  search: Search | null;
  onJump: (page: number) => void;
}) {
  const selection = useTextSelection(containerRef);
  const { explanation, unavailable, explain, simplify, toggle, close } =
    useExplanation(chunks, search);
  // Whatever is on screen follows its words: the open explanation if there is
  // one, otherwise the Explain pill for the current selection.
  const place = useRangePlace(explanation?.range ?? selection?.range ?? null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const openTerm = explanation?.term ?? null;

  // Pressing Explain removes the pill, so focus goes into the explanation
  // that replaces it rather than falling back to the top of the page.
  useEffect(() => {
    if (openTerm !== null) dialogRef.current?.focus({ preventScroll: true });
  }, [openTerm]);

  // Closing hands focus back to the report the reader was in, but only when
  // focus was inside the explanation. A click elsewhere keeps its own focus.
  const dismiss = useCallback(() => {
    const inside = dialogRef.current?.contains(document.activeElement);
    close();
    if (inside) {
      containerRef.current
        ?.querySelector<HTMLElement>('[role="region"]')
        ?.focus({ preventScroll: true });
    }
  }, [close, containerRef]);

  // Highlighting something else means the reader has moved on, so drop the old
  // explanation.
  useEffect(() => {
    if (selection && explanation && selection.text !== explanation.term) {
      close();
    }
  }, [selection, explanation, close]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") dismiss();
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [dismiss]);

  if (unavailable) return null;

  if (explanation) {
    if (!place) return null;
    const { top, left } = anchor(place.rect, PANEL_WIDTH);
    const shown =
      explanation.showing === "simple" && explanation.simple !== null
        ? explanation.simple
        : explanation.text;
    const canSimplify =
      explanation.status === "done" && explanation.text.length > 0;

    return (
      <div
        ref={dialogRef}
        role="dialog"
        aria-label={`What ${explanation.term} means`}
        tabIndex={-1}
        style={{ top, left, width: PANEL_WIDTH }}
        onMouseDown={keepSelection}
        data-hidden={place.visible ? undefined : ""}
        inert={!place.visible}
        className={cn(
          "paper-card motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95 motion-safe:slide-in-from-top-1 fixed z-40 flex origin-top flex-col gap-3 p-4 shadow-[0_24px_48px_-20px_rgb(20_20_20/0.35)] duration-150 outline-none",
          TUCKED,
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="eyebrow flex items-center gap-1.5">
              <Logo className="size-3 shrink-0" />
              {explanation.simple !== null && explanation.showing === "simple"
                ? "In simpler words"
                : "In plain words"}
            </p>
            <p className="mt-1 truncate text-lg leading-tight tracking-[-0.02em]">
              {explanation.term}
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon-xs"
            className="shrink-0 rounded-[6px]"
            aria-label="Close explanation"
            onClick={dismiss}
          >
            <X />
          </Button>
        </div>

        <div className="text-sm leading-relaxed" aria-live="polite">
          <AnswerText text={shown} onJump={onJump} />
          {(explanation.status === "streaming" && shown.length === 0) ||
          explanation.simplifying ? (
            <LogoLoader className="size-4" />
          ) : null}
        </div>

        {explanation.status === "error" ? (
          <p className="text-destructive text-xs" role="alert">
            {explanation.error}
          </p>
        ) : null}

        {canSimplify ? (
          <div className="border-foreground/10 flex flex-wrap items-center justify-between gap-2 border-t pt-2.5">
            {explanation.simple === null ? (
              <button
                type="button"
                onClick={() =>
                  void simplify(
                    explanation.term,
                    explanation.mode,
                    explanation.text,
                  )
                }
                disabled={explanation.simplifying}
                className="hover:bg-foreground/[0.06] border-foreground/15 flex items-center gap-1 rounded-[6px] border px-2 py-1 text-xs transition-colors disabled:opacity-60"
              >
                <Pencil className="size-3" />
                Simplify
              </button>
            ) : (
              <button
                type="button"
                disabled={explanation.simplifying}
                onClick={() => toggle(explanation.term)}
                className="hover:bg-foreground/[0.06] border-foreground/15 flex items-center gap-1 rounded-[6px] border px-2 py-1 text-xs transition-colors disabled:opacity-60"
              >
                <Pencil className="size-3" />
                {explanation.simplifying
                  ? "Simplifying..."
                  : explanation.showing === "simple"
                    ? "Show original"
                    : "Simplify again"}
              </button>
            )}
            {explanation.answerId ? (
              <AnswerFeedback answerId={explanation.answerId} />
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  if (!selection || !chunks || !place) return null;

  const { top, left } = anchor(place.rect, PILL_WIDTH);

  return (
    <div
      role="group"
      aria-label={`Explain or define "${selection.text}"`}
      style={{ top, left, width: PILL_WIDTH }}
      onMouseDown={keepSelection}
      data-hidden={place.visible ? undefined : ""}
      inert={!place.visible}
      className={cn(
        "slab motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95 fixed z-40 flex items-stretch gap-0.5 rounded-[10px] p-1 duration-100",
        TUCKED,
      )}
    >
      <button
        type="button"
        onClick={() => void explain(selection, "explain")}
        className="hover:bg-foreground/[0.07] flex flex-1 items-center justify-center gap-1.5 rounded-[7px] px-3 py-1.5 text-xs font-medium transition-colors"
      >
        <Logo className="size-3.5" />
        Explain
      </button>
      <div className="bg-foreground/15 my-1 w-px shrink-0" aria-hidden />
      <button
        type="button"
        onClick={() => void explain(selection, "exact")}
        className="hover:bg-foreground/[0.07] flex flex-1 items-center justify-center gap-1.5 rounded-[7px] px-3 py-1.5 text-xs font-medium transition-colors"
      >
        Definition
      </button>
    </div>
  );
}
