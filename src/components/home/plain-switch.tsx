"use client";

import { ArrowUp, FileText, TrendingDown } from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";

import { Logo } from "@/components/logo";
import {
  formatDate,
  formatRange,
  rangeScale,
  STATUS_LABEL,
} from "@/lib/labs/display";
import { motionStill } from "@/lib/motion";
import { cn } from "@/lib/utils";

// ALT from the example report's page 2, with the later reading shown as
// 100 here (the report itself prints 90). The report gives no ranges, so
// Clairo compares it with the typical adult range, as the workspace does.
const ALT = {
  label: "ALT",
  name: "Alanine aminotransferase",
  unit: "IU/L",
  range: { low: 4, high: 56 },
  now: { value: 100, date: "14-Oct-2015" },
  before: { value: 1001, date: "08-Oct-2015" },
};

const GAUGE_DOTS = 36;

// The card loads on the line as the report prints it, then the switch slides
// over by itself so the reader sees it turn into Clairo's reading. On the
// first visit the card fades in at about 2.8 seconds, so it waits until the
// printed line has been on screen for a moment. Later visits, and readers who
// asked for less motion, see the card straight away, so it flips sooner.
const FIRST_FLIP_MS = 3800;
const LATER_FLIP_MS = 1400;

const percent = (fraction: number) => `${fraction * 100}%`;

/**
 * One result from the example report. It opens on the line the report
 * printed, then turns into the way the workspace shows it, and a switch in
 * its corner flips between the two.
 */
export function PlainSwitch({ className }: { className?: string }) {
  const [plain, setPlain] = useState(false);
  const [touched, setTouched] = useState(false);
  const touchedRef = useRef(false);

  useEffect(() => {
    const quick =
      document.documentElement.hasAttribute("data-intro-seen") ||
      motionStill().matches;
    const on = window.setTimeout(
      () => {
        if (!touchedRef.current) setPlain(true);
      },
      quick ? LATER_FLIP_MS : FIRST_FLIP_MS,
    );
    return () => window.clearTimeout(on);
  }, []);

  const flip = () => {
    touchedRef.current = true;
    setTouched(true);
    setPlain((on) => !on);
  };

  return (
    <div
      data-step
      style={{ "--d": 2000 } as CSSProperties}
      className={cn("paper-card flex flex-col overflow-hidden", className)}
    >
      <div className="p-2">
        <ReadSwitch plain={plain} onFlip={flip} />
      </div>
      <div className="border-foreground/10 border-t" />

      {/* Both faces sit in one cell, so the card keeps its height when it
          flips. Only the face showing can be read or reached. */}
      <div className="grid [grid-template-areas:'face']">
        <Printed shown={!plain} />
        <Reading shown={plain} />
      </div>

      <p className="sr-only" aria-live={touched ? "polite" : "off"}>
        {touched
          ? plain
            ? "Showing Clairo's reading"
            : "Showing the line as the report prints it"
          : ""}
      </p>
    </div>
  );
}

// Two faces with a pill that slides to the one showing, cut from the same
// material as the workspace's tabs. It is one switch to assistive tech:
// "Plain words", on or off.
function ReadSwitch({ plain, onFlip }: { plain: boolean; onFlip: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={plain}
      aria-label="Plain words"
      onClick={onFlip}
      className="read-switch segmented focus-visible:ring-ring/70 relative isolate grid w-full grid-cols-2 p-1 text-xs outline-none focus-visible:ring-[3px]"
    >
      <span
        aria-hidden
        className="read-switch-pill segment-pill absolute -z-10"
      />
      <span
        aria-hidden
        className="read-switch-face flex items-center justify-center gap-1 px-2.5 py-1 whitespace-nowrap"
        data-on={!plain || undefined}
      >
        <FileText className="size-3" />
        Printed
      </span>
      <span
        aria-hidden
        className="read-switch-face flex items-center justify-center gap-1 px-2.5 py-1 whitespace-nowrap"
        data-on={plain || undefined}
      >
        <Logo className="read-switch-logo size-3" />
        Plain words
      </span>
    </button>
  );
}

function Face({
  shown,
  className,
  children,
}: {
  shown: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      inert={!shown}
      data-shown={shown || undefined}
      className={cn("read-face [grid-area:face]", className)}
    >
      {children}
    </div>
  );
}

// The report's own table rows, untouched: no range, no flag, no meaning.
function Printed({ shown }: { shown: boolean }) {
  return (
    <Face shown={shown} className="px-4 py-3">
      <table className="w-full font-mono text-[0.8125rem] tabular-nums">
        <thead className="text-muted-foreground text-left text-[0.625rem] tracking-[0.06em] uppercase">
          <tr>
            <th className="pb-1 font-normal">Test</th>
            <th className="pb-1 font-normal">Test date</th>
            <th className="pb-1 text-right font-normal">Results</th>
            <th className="pb-1 pl-3 font-normal">Units</th>
          </tr>
        </thead>
        <tbody className="divide-foreground/10 divide-y">
          {[ALT.before, ALT.now].map((row) => (
            <tr key={row.date}>
              <td className="py-1.5">{ALT.label}</td>
              <td className="py-1.5">{row.date}</td>
              <td className="py-1.5 text-right">{row.value}</td>
              <td className="py-1.5 pl-3">{ALT.unit}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Face>
  );
}

// The same result as a row of the workspace's lab results panel, with
// Clairo's one line about it underneath.
function Reading({ shown }: { shown: boolean }) {
  const now = rangeScale(ALT.now.value, ALT.range);
  const before = rangeScale(ALT.before.value, ALT.range);
  const [start, end] = now?.band ?? [0.3, 0.7];

  return (
    <Face shown={shown} className="flex flex-col gap-1 px-4 py-3">
      <span className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate">
          <span className="text-[0.9375rem] font-medium tracking-[-0.01em]">
            {ALT.label}
          </span>
          <span className="text-muted-foreground text-xs"> · {ALT.name}</span>
        </span>
        {/* Flagged the way a lab prints it: a plain word and an arrow,
            in the caution colour mixed toward the text so it stays
            readable. */}
        <span className="flex shrink-0 items-center gap-0.5 text-xs font-medium text-[color-mix(in_oklab,var(--caution)_70%,var(--foreground))]">
          <ArrowUp aria-hidden className="size-3" />
          {STATUS_LABEL.high}
        </span>
      </span>

      <span className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-mono text-lg leading-tight tracking-[-0.02em] tabular-nums">
          {ALT.now.value} {ALT.unit}
          <span className="text-muted-foreground font-sans text-xs tracking-normal">
            {" "}
            · {formatDate(ALT.now.date)}
          </span>
        </span>
        <span className="text-muted-foreground flex items-center gap-1 text-xs">
          <TrendingDown className="size-3" />
          was {ALT.before.value}
        </span>
      </span>

      <div className="relative my-1" aria-hidden>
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
        {before ? (
          <span
            className="border-muted-foreground/70 bg-card absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full border"
            style={{ left: percent(before.marker) }}
          />
        ) : null}
        {/* Starts in the middle of the range and swings out to the value
            each time this face comes round, as it does in the workspace. */}
        <span
          className="read-gauge-mark bg-caution ring-card absolute top-1/2 h-3.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2"
          style={{
            left: percent(shown && now ? now.marker : (start + end) / 2),
          }}
        />
      </div>

      <p className="text-muted-foreground flex gap-1.5 text-xs leading-snug text-pretty">
        <Logo className="text-foreground mt-px size-3 shrink-0" />
        <span>
          A liver enzyme. Still above the typical {formatRange(ALT.range, null)}
          , but far lower than the {ALT.before.value.toLocaleString("en")} on
          the first test.
        </span>
      </p>
    </Face>
  );
}
