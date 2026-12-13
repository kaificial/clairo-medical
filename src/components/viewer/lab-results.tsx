"use client";

import {
  ArrowRight,
  BookMarked,
  FlaskConical,
  Info,
  Loader2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import {
  AiUnavailableError,
  failureMessage,
  readLabsWithAi,
} from "@/lib/ai/client";
import {
  formatDate,
  formatRange,
  groupSeries,
  isOutOfRange,
  labPassages,
  mergeRows,
  rangeScale,
  STATUS_LABEL,
  toLabResults,
  withUnit,
  type LabResult,
  type LabRow,
  type LabSeries,
  type LabStatus,
} from "@/lib/labs";
import type { SavedResult } from "@/lib/library/history";
import type { Chunk } from "@/lib/pdf";
import { cn, pageList } from "@/lib/utils";

import { cascade, cascadeDelay, HOVER_ARROW, RISE_IN } from "./list-motion";

type ModelRead =
  | { status: "idle" }
  | { status: "reading" }
  | { status: "done"; rows: LabRow[]; discarded: number }
  | { status: "unavailable" }
  | { status: "error"; message: string };

// The chip text is the status colour mixed toward the body text, so it stays
// readable (WCAG AA contrast) on its own tinted background.
const TONE: Readonly<Record<LabStatus, string>> = {
  high: "bg-caution/12 text-[color-mix(in_oklab,var(--caution)_60%,var(--foreground))]",
  low: "bg-caution/12 text-[color-mix(in_oklab,var(--caution)_60%,var(--foreground))]",
  abnormal:
    "bg-caution/12 text-[color-mix(in_oklab,var(--caution)_60%,var(--foreground))]",
  normal:
    "bg-success/12 text-[color-mix(in_oklab,var(--success)_60%,var(--foreground))]",
  unknown: "bg-muted text-muted-foreground",
};

const DOT_TONE: Readonly<Record<LabStatus, string>> = {
  high: "bg-caution",
  low: "bg-caution",
  abnormal: "bg-caution",
  normal: "bg-success",
  unknown: "bg-muted-foreground/50",
};

/** How many dots make up the gauge under each result. */
const GAUGE_DOTS = 36;

/**
 * Out of range tests go to the top, since that's usually what someone opens a
 * lab report to find. Within each group we keep the order the report printed
 * them in.
 */
function flaggedFirst(series: readonly LabSeries[]): LabSeries[] {
  return [
    ...series.filter(isOutOfRange),
    ...series.filter((entry) => !isOutOfRange(entry)),
  ];
}

function pagesOf(series: readonly LabSeries[]): string {
  const pages = series.flatMap((entry) =>
    entry.results.map((result) => result.page),
  );
  return pageList([...new Set(pages)].sort((a, b) => a - b));
}

function modelReadSummary(found: number, discarded: number): string {
  const summary =
    found === 0
      ? "AI found no further results in the text."
      : `AI found ${found} result${found === 1 ? "" : "s"} in the text.`;
  if (discarded === 0) return summary;

  const verb = discarded === 1 ? "was" : "were";
  return `${summary} ${discarded} more ${verb} not in the report and ${verb} dropped.`;
}

const percent = (fraction: number) => `${fraction * 100}%`;

/** The gauge dots wait for their row to arrive before they sweep out. */
const GAUGE_WAIT_MS = 250;

export function LabResults({
  tableRows,
  saved = null,
  chunks,
  aiEnabled,
  onJump,
}: {
  /**
   * Null until the PDF's text has been read, so we can say "Reading the report"
   * instead of "no results".
   */
  tableRows: readonly LabRow[] | null;
  /** Readings of each test from the reader's other saved reports. */
  saved?: ReadonlyMap<string, readonly SavedResult[]> | null;
  chunks: readonly Chunk[] | null;
  aiEnabled: boolean;
  onJump: (page: number) => void;
}) {
  const [model, setModel] = useState<ModelRead>({ status: "idle" });

  const series = useMemo(() => {
    const rows = tableRows ?? [];
    const all = model.status === "done" ? mergeRows(rows, model.rows) : rows;
    return flaggedFirst(groupSeries(toLabResults(all)));
  }, [tableRows, model]);

  const flagged = series.filter(isOutOfRange).length;
  const passages = useMemo(() => labPassages(chunks ?? []), [chunks]);
  const requestRef = useRef<AbortController | null>(null);

  // A read nobody will see, for a report that's closed, stops at once.
  useEffect(() => () => requestRef.current?.abort(), [passages]);

  async function readWithAi() {
    requestRef.current?.abort();
    const request = new AbortController();
    requestRef.current = request;
    setModel({ status: "reading" });
    try {
      const { rows, discarded } = await readLabsWithAi(
        passages,
        request.signal,
      );
      setModel({ status: "done", rows, discarded });
    } catch (cause) {
      if (request.signal.aborted) return;
      if (cause instanceof AiUnavailableError) {
        setModel({ status: "unavailable" });
        return;
      }
      setModel({
        status: "error",
        message: failureMessage(
          cause,
          "Could not read results from the text. Try again.",
        ),
      });
    }
  }

  if (!tableRows) {
    return (
      <p role="status" className="eyebrow shimmer px-4 py-5">
        Reading the report...
      </p>
    );
  }

  return (
    <div className="flex flex-col">
      {series.length > 0 ? (
        <>
          <div className="border-foreground/10 border-b px-4 pt-3 pb-4">
            <p className="text-xl leading-tight tracking-[-0.03em] text-balance">
              {flagged === 0
                ? `All ${series.length} tests in range`
                : `${flagged} of ${series.length} tests outside the range`}
            </p>
            <p className="text-muted-foreground mt-1 text-xs">
              From {pagesOf(series)}. Select a test to see it in the report.
            </p>
            <div className="mt-3 flex gap-1" aria-hidden>
              {series.map((entry) => (
                <span
                  key={entry.key}
                  className={cn(
                    "h-1 flex-1 rounded-full",
                    DOT_TONE[entry.latest.status],
                  )}
                />
              ))}
            </div>
          </div>

          <ul className="divide-foreground/10 flex flex-col divide-y overflow-y-auto lg:max-h-[56vh]">
            {series.map((entry, index) => (
              <li key={entry.key} className={RISE_IN} style={cascade(index)}>
                <SeriesRow
                  series={entry}
                  order={index}
                  saved={saved?.get(entry.key) ?? null}
                  onJump={onJump}
                />
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="flex flex-col items-start gap-2 px-4 py-6">
          <span className="slab grid size-9 place-items-center rounded-[9px]">
            <FlaskConical className="size-4" />
          </span>
          <p className="mt-1 text-lg tracking-[-0.02em]">No lab table found</p>
          <p className="text-muted-foreground text-sm text-pretty">
            Clairo reads results from tables on your device. This report has
            none it recognises
            {aiEnabled
              ? ", but results written into sentences can still be found with AI."
              : "."}
          </p>
        </div>
      )}

      <footer className="border-foreground/10 flex flex-col gap-3 border-t px-4 py-3">
        {series.some((entry) => entry.latest.basis === "typical") ? (
          <p className="text-muted-foreground flex gap-2 text-xs leading-relaxed">
            <Info className="mt-0.5 size-3.5 shrink-0" />
            <span>
              This report prints no ranges, so these are broad adult ranges.
              Your lab&apos;s own range always wins. Not a diagnosis.
            </span>
          </p>
        ) : null}

        {aiEnabled && passages.length > 0 ? (
          <ModelReadControl model={model} onRead={() => void readWithAi()} />
        ) : null}
      </footer>
    </div>
  );
}

function ModelReadControl({
  model,
  onRead,
}: {
  model: ModelRead;
  onRead: () => void;
}) {
  if (model.status === "unavailable") return null;

  if (model.status === "done") {
    return (
      <p className="text-muted-foreground flex gap-2 text-xs" role="status">
        <Logo className="mt-0.5 size-3.5 shrink-0" />
        <span>{modelReadSummary(model.rows.length, model.discarded)}</span>
      </p>
    );
  }

  const reading = model.status === "reading";

  return (
    <div className="flex flex-col gap-1.5">
      <Button
        variant="outline"
        size="xs"
        className="h-7 self-start rounded-[6px] px-2.5 aria-disabled:opacity-50"
        // Marked unavailable rather than disabled, so a keyboard user who
        // pressed it keeps their place while it reads.
        aria-disabled={reading}
        onClick={() => {
          if (!reading) onRead();
        }}
      >
        {reading ? <Loader2 className="motion-safe:animate-spin" /> : <Logo />}
        {reading ? "Reading..." : "Find results in the text"}
      </Button>
      <span className="text-muted-foreground text-xs text-pretty">
        Sends passages with numbers to the AI provider. Every value it returns
        is checked against your report before it is shown.
      </span>
      {model.status === "error" ? (
        <p className="text-destructive text-xs" role="alert">
          {model.message}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The latest reading's dot starts in the middle of the normal band and sweeps
 * out to where the value really is, so a result far out of range visibly
 * travels further than one just over the line.
 */
function Gauge({ series, order }: { series: LabSeries; order: number }) {
  const { latest } = series;
  const reduce = useReducedMotion();
  if (!latest.range) return null;

  const scale = rangeScale(latest.value, latest.range);
  if (!scale) return null;

  const earlier = series.results
    .slice(0, -1)
    .flatMap((result) =>
      result.range ? (rangeScale(result.value, result.range) ?? []) : [],
    );
  const [start, end] = scale.band;

  return (
    <div className="relative my-1.5" aria-hidden>
      <div className="dot-track">
        {Array.from({ length: GAUGE_DOTS }, (_, index) => {
          const at = (index + 0.5) / GAUGE_DOTS;
          return (
            <span
              key={index}
              data-band={at >= start && at <= end ? "" : undefined}
            />
          );
        })}
      </div>
      {earlier.map((point, index) => (
        <span
          key={index}
          className="border-muted-foreground/70 bg-card absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full border"
          style={{ left: percent(point.marker) }}
        />
      ))}
      <motion.span
        className={cn(
          "ring-card absolute top-1/2 h-3.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 transition-[scale] duration-300 group-hover/item:scale-125",
          isOutOfRange(series) ? "bg-caution" : "bg-success",
        )}
        initial={reduce ? false : { left: percent((start + end) / 2) }}
        animate={{ left: percent(scale.marker) }}
        transition={{
          type: "spring",
          stiffness: 90,
          damping: 14,
          delay: cascadeDelay(order, GAUGE_WAIT_MS) / 1000,
        }}
      />
    </div>
  );
}

function Trend({ series }: { series: LabSeries }) {
  const [first] = series.results;
  const { latest } = series;
  if (!first || series.results.length < 2) return null;

  const Icon = latest.value < first.value ? TrendingDown : TrendingUp;
  const when = formatDate(first.date);

  return (
    <span className="text-muted-foreground flex items-center gap-1 text-xs">
      <Icon className="size-3" />
      was {withUnit(first.valueText, first.unit)}
      {when ? ` on ${when}` : ""}
    </span>
  );
}

/**
 * The most recent reading of this test in another saved report, so a change
 * across reports is visible ("ALT was 120 in October"). It is shown as text
 * rather than added to the gauge, because page jumps only work within the
 * report that is open.
 */
function SavedTrend({ saved }: { saved: readonly SavedResult[] }) {
  const last = saved.at(-1);
  if (!last) return null;
  const when = formatDate(last.date);
  const earlier = saved.length - 1;

  return (
    <span className="text-muted-foreground flex items-start gap-1 text-xs">
      <BookMarked className="mt-0.5 size-3 shrink-0" />
      <span>
        In your saved reports: {withUnit(last.valueText, last.unit)}
        {when ? ` on ${when}` : ""}, in {last.reportTitle}
        {earlier > 0 ? ` (and ${earlier} earlier)` : ""}
      </span>
    </span>
  );
}

function rangeNote(result: LabResult): string {
  if (!result.range) return "No range to compare with";
  const range = formatRange(result.range, result.unit);
  return result.basis === "report"
    ? `Report's range ${range}`
    : `Typical adult range ${range}`;
}

function SeriesRow({
  series,
  order,
  saved,
  onJump,
}: {
  series: LabSeries;
  order: number;
  saved: readonly SavedResult[] | null;
  onJump: (page: number) => void;
}) {
  const { latest } = series;
  const when = formatDate(latest.date);

  return (
    <button
      type="button"
      onClick={() => onJump(latest.page)}
      className="group/item hover:bg-foreground/[0.03] focus-visible:ring-ring/70 before:bg-foreground active:bg-foreground/[0.05] relative flex w-full flex-col gap-1.5 px-4 py-3.5 text-left transition-colors outline-none before:absolute before:inset-y-3.5 before:left-0 before:w-[3px] before:origin-center before:scale-y-0 before:rounded-r-full before:transition-transform before:duration-300 hover:before:scale-y-100 focus-visible:ring-2 focus-visible:ring-inset"
    >
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-[0.9375rem] font-medium tracking-[-0.01em]">
            {series.label}
          </span>
          {series.name && series.name !== series.label ? (
            <span className="text-muted-foreground block truncate text-xs">
              {series.name}
            </span>
          ) : null}
        </span>
        <span
          className={cn(
            "flex shrink-0 items-center gap-1.5 rounded-[5px] px-1.5 py-0.5 font-mono text-[0.6875rem] tracking-[0.06em] uppercase",
            TONE[latest.status],
          )}
        >
          <span
            aria-hidden
            className={cn("size-1.5 rounded-full", DOT_TONE[latest.status])}
          />
          {STATUS_LABEL[latest.status]}
        </span>
      </span>

      <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <span className="font-mono text-lg leading-none tracking-[-0.02em] tabular-nums">
          {withUnit(latest.valueText, latest.unit)}
          {when ? (
            <span className="text-muted-foreground font-sans text-xs tracking-normal">
              {" "}
              · {when}
            </span>
          ) : null}
        </span>
        <Trend series={series} />
      </span>

      <Gauge series={series} order={order} />

      {saved ? <SavedTrend saved={saved} /> : null}

      <span className="text-muted-foreground flex items-center justify-between gap-3 text-xs">
        <span>{rangeNote(latest)}</span>
        <span className="group-hover/item:text-foreground flex items-center gap-1 font-mono tracking-[0.04em] transition-colors duration-300">
          p.{latest.page}
          <ArrowRight aria-hidden className={HOVER_ARROW} />
        </span>
      </span>

      {latest.conflict ? (
        <span className="text-caution text-xs">
          The report flags this, though its printed range says otherwise.
        </span>
      ) : null}
      {latest.doubtfulRange ? (
        <span className="text-caution text-xs">
          The printed range ({latest.doubtfulRange}) cannot be right for this
          test and was probably misread, so a typical range is shown instead.
          Check it on the page.
        </span>
      ) : null}
      {latest.source === "model" ? (
        <span className="text-muted-foreground flex items-center gap-1 text-xs">
          <Logo className="size-3" />
          Read by AI and found on the page
        </span>
      ) : null}
    </button>
  );
}
