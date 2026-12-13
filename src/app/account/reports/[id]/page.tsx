import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import { PageTransition } from "@/components/page-transition";
import { accountsEnabled } from "@/lib/auth/config";
import { currentUser } from "@/lib/auth/server";
import { database } from "@/lib/db/client";
import { getReport } from "@/lib/db/reports";
import {
  formatDate,
  formatRange,
  STATUS_LABEL,
  toLabResults,
  withUnit,
} from "@/lib/labs";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Saved report · Clairo" };

const STATUS_TONE = {
  low: "text-caution",
  high: "text-destructive",
  abnormal: "text-destructive",
  normal: "text-success",
  unknown: "text-muted-foreground",
} as const;

export default async function SavedReportPage({
  params,
}: PageProps<"/account/reports/[id]">) {
  if (!accountsEnabled) notFound();
  const user = await currentUser(await headers());
  const { id } = await params;
  if (!user) redirect(`/sign-in?next=/account/reports/${id}`);

  const parsed = z.uuid().safeParse(id);
  const saved = parsed.success
    ? await getReport(await database(), user.id, parsed.data)
    : null;
  if (!saved) notFound();

  // Statuses are worked out again here by the same code the viewer uses.
  const results = toLabResults(saved.labRows);

  return (
    <PageTransition>
      <main
        id="main"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-4 py-12 outline-none"
      >
        <Link
          href="/account"
          className="text-muted-foreground hover:text-foreground flex items-center gap-1 text-sm"
        >
          <ArrowLeft className="size-4" />
          Your account
        </Link>

        <header className="space-y-1">
          <h1 className="font-serif text-3xl tracking-tight">{saved.title}</h1>
          <p className="text-muted-foreground text-sm">
            {saved.pageCount} pages. Open the PDF in the viewer to see the pages
            themselves; only the text below was saved.
          </p>
        </header>

        <section aria-labelledby="labs-heading" className="space-y-3">
          <h2 id="labs-heading" className="font-medium">
            Lab results
          </h2>
          {results.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              No lab results were found in this report.
            </p>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-label="Lab results table"
              className="focus-visible:ring-ring/70 overflow-x-auto rounded-xl border outline-none focus-visible:ring-[3px]"
            >
              <table className="w-full text-left text-sm">
                <thead className="text-muted-foreground text-xs">
                  <tr className="border-b">
                    <th className="px-4 py-2 font-normal">Test</th>
                    <th className="px-4 py-2 font-normal">Result</th>
                    <th className="px-4 py-2 font-normal">Range</th>
                    <th className="px-4 py-2 font-normal">Date</th>
                    <th className="px-4 py-2 font-normal">Page</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {results.map((result) => (
                    <tr key={result.id}>
                      <td className="px-4 py-2">
                        {result.analyte?.label ?? result.name}
                      </td>
                      <td className="px-4 py-2">
                        {withUnit(result.valueText, result.unit)}{" "}
                        <span
                          className={cn("text-xs", STATUS_TONE[result.status])}
                        >
                          {STATUS_LABEL[result.status]}
                        </span>
                      </td>
                      <td className="text-muted-foreground px-4 py-2">
                        {result.range
                          ? formatRange(result.range, result.unit)
                          : ""}
                      </td>
                      <td className="text-muted-foreground px-4 py-2">
                        {formatDate(result.date) ?? ""}
                      </td>
                      <td className="text-muted-foreground px-4 py-2">
                        {result.page}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section aria-labelledby="passages-heading" className="space-y-3">
          <h2 id="passages-heading" className="font-medium">
            Saved text
          </h2>
          <ol className="space-y-3">
            {saved.passages.map((passage) => (
              <li
                key={passage.ordinal}
                id={`p${passage.page}`}
                className="bg-card scroll-mt-24 rounded-xl border p-4"
              >
                <p className="text-muted-foreground text-xs">
                  Page {passage.page}
                  {passage.heading ? ` · ${passage.heading}` : ""}
                </p>
                <p className="mt-1 text-sm whitespace-pre-line">
                  {passage.text}
                </p>
              </li>
            ))}
          </ol>
        </section>
      </main>
    </PageTransition>
  );
}
