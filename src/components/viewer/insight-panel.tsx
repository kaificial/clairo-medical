"use client";

import { FlaskConical, ListChecks } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useId, type KeyboardEvent } from "react";

import { IsoLogo } from "@/components/logo";
import type { LabRow } from "@/lib/labs";
import type { SavedResult } from "@/lib/library/history";
import type { Chunk } from "@/lib/pdf";
import type { Search } from "@/lib/retrieval";
import { cn } from "@/lib/utils";

import { ChatPanel } from "./chat-panel";
import { LabResults } from "./lab-results";
import { NextSteps } from "./next-steps";
import type { NextStepsState } from "./use-next-steps";

const TABS = [
  { value: "results", label: "Lab results", Icon: FlaskConical },
  { value: "steps", label: "Next steps", Icon: ListChecks },
  { value: "ask", label: "Ask", Icon: IsoLogo },
] as const;

export type Tab = (typeof TABS)[number]["value"];

/**
 * The side panel: tabs for lab results, next steps, and questions about the
 * report. Every tab stays mounted and is only hidden, so flipping to lab
 * results and back doesn't wipe the conversation.
 */
export function InsightPanel({
  tableRows,
  saved,
  chunks,
  steps,
  title,
  search,
  aiEnabled,
  onJump,
  chosen,
  onChoose,
  unreadable = false,
  className,
}: {
  /** Null until the PDF has been read. */
  tableRows: readonly LabRow[] | null;
  /** Readings from the reader's other saved reports, when signed in. */
  saved: ReadonlyMap<string, readonly SavedResult[]> | null;
  chunks: readonly Chunk[] | null;
  steps: NextStepsState;
  /** The file name, used to label calendar reminders. */
  title: string;
  search: Search | null;
  aiEnabled: boolean;
  onJump: (page: number) => void;
  /** The tab the reader picked, or null before they pick one. */
  chosen: Tab | null;
  onChoose: (tab: Tab) => void;
  /** The PDF or its text could not be read, so there is nothing to show. */
  unreadable?: boolean;
  className?: string;
}) {
  const id = useId();
  const tabId = (tab: Tab) => `${id}-${tab}-tab`;
  const panelId = (tab: Tab) => `${id}-${tab}`;

  const noLabs = tableRows !== null && tableRows.length === 0;
  const tab: Tab = chosen ?? (aiEnabled && noLabs ? "ask" : "results");

  const tabs = TABS.filter((entry) => aiEnabled || entry.value !== "ask");
  const reduce = useReducedMotion();

  // The arrow keys move between tabs and open the one they land on, the way
  // tabs work everywhere else. Tab itself then goes straight to the panel.
  function onTabKey(event: KeyboardEvent<HTMLDivElement>) {
    const at = tabs.findIndex((entry) => entry.value === tab);
    const next =
      event.key === "ArrowRight"
        ? (at + 1) % tabs.length
        : event.key === "ArrowLeft"
          ? (at - 1 + tabs.length) % tabs.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? tabs.length - 1
              : null;
    if (next === null) return;
    event.preventDefault();
    const value = tabs[next]!.value;
    onChoose(value);
    document.getElementById(tabId(value))?.focus();
  }

  if (unreadable) {
    return (
      <aside
        className={cn("paper-card flex flex-col overflow-hidden", className)}
        aria-label="About this report"
      >
        <p role="alert" className="px-4 py-5 text-sm text-pretty">
          This report&apos;s text could not be read, so there are no results,
          next steps or answers for it. Try opening it again, or another copy of
          it.
        </p>
      </aside>
    );
  }

  return (
    <aside
      className={cn("paper-card flex flex-col overflow-hidden", className)}
      aria-label="About this report"
    >
      <div className="flex items-center justify-between px-4 pt-5 pb-2">
        <span className="eyebrow">Report tools</span>
      </div>

      <div className="p-3">
        <div
          role="tablist"
          aria-label="Report tools"
          className="segmented flex gap-0.5 p-1"
          onKeyDown={onTabKey}
        >
          {tabs.map(({ value, label, Icon }) => (
            <button
              key={value}
              type="button"
              role="tab"
              id={tabId(value)}
              aria-selected={tab === value}
              aria-controls={panelId(value)}
              tabIndex={tab === value ? 0 : -1}
              onClick={() => onChoose(value)}
              className={cn(
                "group/tab focus-visible:ring-ring/70 relative isolate flex min-w-0 flex-auto items-center justify-center gap-1.5 rounded-[8px] px-2 py-1.5 text-[0.8125rem] whitespace-nowrap transition-colors outline-none focus-visible:ring-2 active:scale-[0.97] motion-reduce:active:scale-100",
                tab === value
                  ? "text-foreground font-medium"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {/* One pill slides between the tabs instead of each tab
                  switching its own background on and off. */}
              {tab === value ? (
                <motion.span
                  layoutId={`${id}-tab-pill`}
                  aria-hidden
                  className="segment-pill absolute inset-0 -z-10"
                  transition={
                    reduce
                      ? { duration: 0 }
                      : { type: "spring", stiffness: 480, damping: 36 }
                  }
                />
              ) : null}
              <Icon
                className={cn(
                  "shrink-0",
                  value === "ask"
                    ? "size-4"
                    : "size-3.5 transition-transform duration-300 group-hover/tab:-rotate-12",
                )}
              />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="border-foreground/10 border-t" />

      <div
        role="tabpanel"
        id={panelId("results")}
        aria-labelledby={tabId("results")}
        hidden={tab !== "results"}
      >
        <LabResults
          tableRows={tableRows}
          saved={saved}
          chunks={chunks}
          aiEnabled={aiEnabled}
          onJump={onJump}
        />
      </div>

      <div
        role="tabpanel"
        id={panelId("steps")}
        aria-labelledby={tabId("steps")}
        hidden={tab !== "steps"}
      >
        <NextSteps
          steps={steps}
          ready={chunks !== null}
          labRows={tableRows ?? []}
          title={title}
          aiEnabled={aiEnabled}
          onJump={onJump}
        />
      </div>

      {aiEnabled ? (
        <div
          role="tabpanel"
          id={panelId("ask")}
          aria-labelledby={tabId("ask")}
          hidden={tab !== "ask"}
        >
          <ChatPanel search={search} onJump={onJump} />
        </div>
      ) : null}
    </aside>
  );
}
