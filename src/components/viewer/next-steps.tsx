"use client";

import {
  ArrowRight,
  CalendarPlus,
  ListChecks,
  Loader2,
  Printer,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  buildBrief,
  buildCalendar,
  type ActionItem,
  type ActionKind,
  type DueWindow,
} from "@/lib/actions";
import { formatDate, type LabRow } from "@/lib/labs";
import { cn } from "@/lib/utils";

import { cascade, HOVER_ARROW, RISE_IN } from "./list-motion";
import type { NextStepsState } from "./use-next-steps";
import { VisitBrief } from "./visit-brief";

const KIND_LABEL: Readonly<Record<ActionKind, string>> = {
  "return-precaution": "When to get help",
  "follow-up": "Follow-up",
  referral: "Referral",
  medication: "Medicine change",
};

const CHANGE_LABEL = {
  start: "Start",
  stop: "Stop",
  change: "Change",
  continue: "Keep taking",
} as const;

function describeDue(due: DueWindow | null, timingText: string | null) {
  if (due) {
    const from = formatDate(due.from);
    return due.from === due.to
      ? `Due around ${from}`
      : `Due between ${from} and ${formatDate(due.to)}`;
  }
  if (timingText) return `Timing in the report: ${timingText}`;
  return null;
}

function downloadCalendar(items: readonly ActionItem[], title: string) {
  const calendar = buildCalendar(items, { reportTitle: title });
  const url = URL.createObjectURL(
    new Blob([calendar], { type: "text/calendar;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "clairo-next-steps.ics";
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * What the report asks for next: follow-ups, referrals, medicine changes and
 * when to get help. Each item shows the sentence it came from and its page.
 * Follow-ups are found without a model; the AI read adds medicine changes and
 * shorter summaries, and is checked against the page before it is shown.
 */
export function NextSteps({
  steps,
  ready,
  labRows,
  title,
  aiEnabled,
  onJump,
}: {
  steps: NextStepsState;
  /** False until the PDF's text has been read. */
  ready: boolean;
  /** Lab rows for the visit brief's results section. */
  labRows: readonly LabRow[];
  title: string;
  aiEnabled: boolean;
  onJump: (page: number) => void;
}) {
  const { items, model, passageCount, readWithAi, date } = steps;
  const dated = items.filter((item) => item.due);
  const [printing, setPrinting] = useState(false);
  const afterRef = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);

  // The AI button goes away once pressed, so the reader's place moves to the
  // message that takes its spot instead of being lost.
  useEffect(() => {
    if (pressed.current && model.status !== "idle") {
      pressed.current = false;
      afterRef.current?.focus();
    }
  }, [model.status]);
  const brief = useMemo(() => buildBrief(items, labRows), [items, labRows]);

  // The brief is mounted only while printing, so an ordinary print of the
  // page still prints the page.
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(false);
    window.addEventListener("afterprint", done);
    window.print();
    return () => window.removeEventListener("afterprint", done);
  }, [printing]);

  if (!ready) {
    return (
      <p role="status" className="eyebrow shimmer px-4 py-5">
        Reading the report...
      </p>
    );
  }

  return (
    <div className="flex flex-col">
      <div className="border-foreground/10 flex flex-col gap-3 border-b px-4 pt-3 pb-4">
        <div>
          <p className="text-xl leading-tight tracking-[-0.03em]">
            {items.length === 0
              ? "No next steps found"
              : `${items.length} next step${items.length === 1 ? "" : "s"}`}
          </p>
          <p className="text-muted-foreground mt-1 text-xs">
            Listed from the report&apos;s own words. Check timing with your care
            team.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            className="home-cta h-8 rounded-[7px]"
            disabled={dated.length === 0}
            onClick={() => downloadCalendar(dated, title)}
          >
            <CalendarPlus />
            Add to calendar
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-8 rounded-[7px]"
            onClick={() => setPrinting(true)}
          >
            <Printer />
            Print visit brief
          </Button>
        </div>
      </div>
      {printing ? (
        <VisitBrief brief={brief} title={title} reportDate={date} />
      ) : null}

      {items.length > 0 ? (
        <ul className="relative flex flex-col overflow-y-auto py-2 lg:max-h-[56vh]">
          <span
            aria-hidden
            className="dot-rule absolute top-5 bottom-5 left-[1.25rem] w-1"
          />
          {items.map((item, index) => (
            <li
              key={`${item.page}-${item.quote}-${item.drug ?? ""}`}
              className={cn("relative", RISE_IN)}
              style={cascade(index)}
            >
              <ActionRow item={item} onJump={onJump} />
            </li>
          ))}
        </ul>
      ) : null}

      {aiEnabled && passageCount > 0 ? (
        <div className="border-foreground/10 border-t px-4 py-3 text-sm">
          {model.status === "idle" ? (
            <Button
              variant="outline"
              size="xs"
              className="h-7 rounded-[6px] px-2.5"
              onClick={() => {
                pressed.current = true;
                void readWithAi();
              }}
            >
              <ListChecks />
              Find medicine changes with AI
            </Button>
          ) : null}
          <div ref={afterRef} tabIndex={-1} className="outline-none">
            <div role="status" className="empty:hidden">
              {model.status === "reading" ? (
                <p className="text-muted-foreground flex items-center gap-2">
                  <Loader2
                    className="size-4 motion-safe:animate-spin"
                    aria-hidden
                  />
                  Reading {passageCount} passage
                  {passageCount === 1 ? "" : "s"}...
                </p>
              ) : null}
              {model.status === "done" ? (
                <p className="text-muted-foreground text-xs">
                  Checked against the report.
                  {model.discarded > 0
                    ? ` ${model.discarded} item${model.discarded === 1 ? " was" : "s were"} not found on the page and left out.`
                    : ""}
                </p>
              ) : null}
              {model.status === "unavailable" ? (
                <p className="text-muted-foreground text-xs">
                  AI reading is not available right now.
                </p>
              ) : null}
            </div>
            {model.status === "error" ? (
              <p role="alert" className="text-destructive text-xs">
                {model.message}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ActionRow({
  item,
  onJump,
}: {
  item: ActionItem;
  onJump: (page: number) => void;
}) {
  const due = describeDue(item.due, item.timingText);
  const heading =
    item.kind === "medication" && item.change && item.drug
      ? `${CHANGE_LABEL[item.change]} ${item.drug}`
      : item.action;

  return (
    <button
      type="button"
      onClick={() => onJump(item.page)}
      className="group/item hover:bg-foreground/[0.03] focus-visible:ring-ring/70 flex w-full gap-3 py-2.5 pr-4 pl-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset"
    >
      <span
        aria-hidden
        className={cn(
          "ring-card relative z-10 mt-1 size-3 shrink-0 rounded-full ring-4 transition-transform duration-300 group-hover/item:scale-125",
          item.urgent
            ? "bg-destructive"
            : item.due
              ? "bg-foreground"
              : "border-foreground/40 bg-card border-2",
        )}
      />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-center gap-2">
          <span
            className={cn(
              "rounded-[5px] px-1.5 py-0.5 font-mono text-[0.6875rem] tracking-[0.06em] uppercase",
              item.urgent
                ? "bg-destructive/10 text-destructive"
                : "bg-foreground/[0.06] text-foreground",
            )}
          >
            {item.urgent ? "Urgent" : KIND_LABEL[item.kind]}
          </span>
          <span className="eyebrow">Page {item.page}</span>
          <ArrowRight
            className={cn("text-muted-foreground ml-auto", HOVER_ARROW)}
            aria-hidden
          />
        </span>
        <span className="text-[0.9375rem] font-medium tracking-[-0.01em]">
          {heading}
        </span>
        {due ? <span className="font-mono text-xs">{due}</span> : null}
        {heading === item.quote ? null : (
          <span className="text-muted-foreground border-foreground/15 border-l-2 pl-2 text-xs italic">
            &ldquo;{item.quote}&rdquo;
          </span>
        )}
      </span>
    </button>
  );
}
