"use client";

import { Check, Loader2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { localToday, splitByTiming, timingOf } from "@/lib/actions";
import { formatDate } from "@/lib/labs";
import { libraryFailureMessage, markStepDone } from "@/lib/library/client";
import type { SavedStep } from "@/lib/library/contract";

const noChanges = () => () => {};

function describeDue(step: SavedStep, today: string): string {
  if (!step.due) return "";
  const { from, to } = step.due;
  const timing = timingOf(step.due, today);
  if (timing === "overdue") return `Was due by ${formatDate(to)}`;
  if (timing === "due-now") return `Due now, by ${formatDate(to)}`;
  return from === to
    ? `Due around ${formatDate(from)}`
    : `Due between ${formatDate(from)} and ${formatDate(to)}`;
}

/**
 * Dated next steps from every saved report, split into overdue and coming up
 * against the reader's own today. Ticking one off removes it from the list.
 */
export function UpcomingSteps({
  initial,
  serverToday,
}: {
  initial: SavedStep[];
  /** Today on the server, used until the browser can say its own. */
  serverToday: string;
}) {
  const today = useSyncExternalStore(
    noChanges,
    () => localToday(),
    () => serverToday,
  );
  const [steps, setSteps] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState("");

  // A ticked step leaves the list and takes its button with it, so focus moves
  // to the next step's button, or the heading when none are left.
  const sectionRef = useRef<HTMLElement>(null);
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    if (focusNext.current === null) return;
    const section = sectionRef.current;
    const target =
      section?.querySelector<HTMLElement>(
        `[data-step="${focusNext.current}"]`,
      ) ?? section?.querySelector<HTMLElement>("h2");
    focusNext.current = null;
    target?.focus();
  });

  if (initial.length === 0) return null;

  const { overdue, upcoming } = splitByTiming(steps, today);

  async function finish(step: SavedStep) {
    if (busy) return;
    setBusy(step.id);
    setError(null);
    try {
      await markStepDone(step.id, true);
      const order = [...overdue, ...upcoming];
      const at = order.findIndex(({ id }) => id === step.id);
      const next = order[at + 1] ?? order[at - 1];
      setSteps((current) => current.filter(({ id }) => id !== step.id));
      setDone(`Marked done: ${step.action}`);
      focusNext.current = next ? next.id : "heading";
    } catch (cause) {
      setError(
        libraryFailureMessage(cause, "Could not update that step. Try again."),
      );
    } finally {
      setBusy(null);
    }
  }

  function list(label: string, entries: SavedStep[], id: string) {
    if (entries.length === 0) return null;
    return (
      <div className="space-y-2">
        <h3 id={id} className="text-muted-foreground text-xs font-medium">
          {label} ({entries.length})
        </h3>
        <ul aria-labelledby={id} className="divide-y rounded-xl border">
          {entries.map((step) => (
            <li
              key={step.id}
              className="flex items-start justify-between gap-4 px-4 py-3"
            >
              <span className="min-w-0 space-y-0.5">
                <span className="block text-sm font-medium">{step.action}</span>
                <span className="block text-sm">
                  {describeDue(step, today)}
                </span>
                <Link
                  href={`/account/reports/${step.reportId}`}
                  className="text-muted-foreground block truncate text-xs hover:underline"
                >
                  {step.reportTitle} (page {step.page})
                </Link>
              </span>
              <Button
                variant="outline"
                size="sm"
                aria-label={`Mark done: ${step.action}`}
                data-step={step.id}
                aria-disabled={busy !== null}
                className="aria-disabled:opacity-60"
                onClick={() => void finish(step)}
              >
                {busy === step.id ? (
                  <Loader2 className="motion-safe:animate-spin" />
                ) : (
                  <Check />
                )}
                Done
              </Button>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <section
      ref={sectionRef}
      aria-labelledby="steps-heading"
      className="space-y-4"
    >
      <div className="space-y-1">
        <h2
          id="steps-heading"
          tabIndex={-1}
          className="font-medium outline-none"
        >
          Next steps
        </h2>
        <p className="text-muted-foreground text-sm">
          From your saved reports, in their own words. Due dates are worked out
          from the report&apos;s wording; check them with your care team.
        </p>
      </div>
      {overdue.length + upcoming.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Everything is ticked off.
        </p>
      ) : null}
      {list("Overdue", overdue, "steps-overdue")}
      {list("Coming up", upcoming, "steps-upcoming")}
      <p role="status" className="sr-only">
        {done}
      </p>
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
    </section>
  );
}
