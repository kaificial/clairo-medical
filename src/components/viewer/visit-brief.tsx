"use client";

import { createPortal } from "react-dom";

import { formatDate } from "@/lib/labs";
import type { Brief } from "@/lib/actions";

function dueText(step: Brief["steps"][number]): string {
  if (step.due) {
    return step.due.from === step.due.to
      ? `Around ${formatDate(step.due.from)}`
      : `${formatDate(step.due.from)} to ${formatDate(step.due.to)}`;
  }
  return step.timingText ?? "Not stated";
}

/**
 * A one-page summary to take to an appointment, printed from the browser. It
 * sits outside the app while printing and is hidden on screen, so the PDF and
 * its text never leave the device to make it.
 */
export function VisitBrief({
  brief,
  title,
  reportDate,
}: {
  brief: Brief;
  title: string;
  reportDate: string | null;
}) {
  return createPortal(
    <article
      aria-hidden
      data-testid="visit-brief"
      className="visit-brief hidden space-y-5 bg-white p-8 text-sm text-black print:block"
    >
      <header className="space-y-1 border-b pb-3">
        <h1 className="font-serif text-2xl">Visit brief</h1>
        <p>
          {title}
          {reportDate ? `, dated ${formatDate(reportDate)}` : ""}
        </p>
        <p className="text-xs">
          Made by Clairo from the report&apos;s own words. It is not medical
          advice; your care team has the final say.
        </p>
      </header>

      <section className="space-y-2">
        <h2 className="font-medium">Next steps</h2>
        {brief.steps.length === 0 ? (
          <p>None found in the report.</p>
        ) : (
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b">
                <th className="py-1 pr-3">Step</th>
                <th className="py-1 pr-3">When</th>
                <th className="py-1">Page</th>
              </tr>
            </thead>
            <tbody>
              {brief.steps.map((step) => (
                <tr
                  key={`${step.page}-${step.quote}`}
                  className="border-b align-top"
                >
                  <td className="py-1 pr-3">
                    {step.urgent ? "Urgent: " : ""}
                    {step.action}
                  </td>
                  <td className="py-1 pr-3">{dueText(step)}</td>
                  <td className="py-1">{step.page}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {brief.flagged.length > 0 ? (
        <section className="space-y-2">
          <h2 className="font-medium">Results outside the range</h2>
          <ul className="list-disc pl-5">
            {brief.flagged.map((result) => (
              <li key={`${result.name}-${result.page}`}>
                {result.name}: {result.value} ({result.status}
                {result.range ? `, range ${result.range}` : ""}), page{" "}
                {result.page}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {brief.questions.length > 0 ? (
        <section className="space-y-2">
          <h2 className="font-medium">Questions to ask</h2>
          <ol className="list-decimal space-y-1 pl-5">
            {brief.questions.map((question) => (
              <li key={question}>{question}</li>
            ))}
          </ol>
        </section>
      ) : null}

      <section className="space-y-2">
        <h2 className="font-medium">Notes</h2>
        {[0, 1, 2, 3].map((line) => (
          <div key={line} className="h-7 border-b" />
        ))}
      </section>
    </article>,
    document.body,
  );
}
