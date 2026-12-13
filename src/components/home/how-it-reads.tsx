import type { CSSProperties } from "react";

const STAGES = [
  {
    title: "Open a report",
    body: "A lab, imaging or discharge PDF. It is read on your device and never uploaded.",
  },
  {
    title: "Every result checked",
    body: "Each test is compared with its range, and you can see which way it moved since last time.",
  },
  {
    title: "Explained in plain words",
    body: "What each result means, what the hard words mean, and what to do next.",
  },
] as const;

/**
 * How Clairo reads a report, in three short steps. On a first visit the
 * heading and cards play in one after another after the hero, at the times
 * home.css reads from --d.
 */
export function HowItReads({ className }: { className?: string }) {
  return (
    <section aria-labelledby="how-heading" className={className}>
      <h2
        id="how-heading"
        data-step
        style={{ "--d": 2200 } as CSSProperties}
        className="text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.08] tracking-[-0.03em] text-balance"
      >
        From a PDF to a plain answer
      </h2>

      <ol className="mt-8 grid gap-3 sm:grid-cols-3">
        {STAGES.map(({ title, body }, index) => (
          <li
            key={title}
            data-step
            style={{ "--d": 2400 + index * 350 } as CSSProperties}
            className="step-card rounded-[10px] px-5 py-4"
          >
            <span className="step-card-number font-mono text-xs">
              {String(index + 1).padStart(2, "0")}
            </span>
            <h3 className="mt-1.5 text-lg tracking-tight">{title}</h3>
            <p className="text-muted-foreground mt-1 max-w-xs text-sm leading-relaxed">
              {body}
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}
