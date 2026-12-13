import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";

import { accountsEnabled } from "@/lib/auth/config";
import { currentUser, isAdmin } from "@/lib/auth/server";
import { database } from "@/lib/db/client";
import { usageSummary } from "@/lib/db/usage";

export const metadata: Metadata = {
  title: "Admin · Clairo",
  robots: { index: false },
};

const DAYS = 14;

function dollars(micros: number): string {
  return `$${(micros / 1_000_000).toFixed(micros < 10_000 ? 4 : 2)}`;
}

function percent(share: number): string {
  return `${Math.round(share * 100)}%`;
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-card rounded-xl border p-4">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="mt-1 font-serif text-2xl tracking-tight">{value}</dd>
    </div>
  );
}

const TH = "px-3 py-2 font-normal";
const TD = "px-3 py-2 tabular-nums";

/**
 * How the AI features are doing: calls, estimated cost, failures, latency and
 * reader ratings. Built from the usage records, which never contain anyone's
 * questions or answers. Only emails in ADMIN_EMAILS can open it; for anyone
 * else it does not exist.
 */
export default async function AdminPage() {
  // The switch is read per request, not frozen in at build time.
  await connection();
  if (!accountsEnabled) notFound();
  const user = await currentUser(await headers());
  if (!isAdmin(user)) notFound();

  const summary = await usageSummary(await database(), DAYS);
  const failures = summary.perDay.reduce((sum, day) => sum + day.failures, 0);
  const cached = summary.perDay.reduce((sum, day) => sum + day.cached, 0);
  const calls = summary.totals.calls;

  return (
    <main
      id="main"
      tabIndex={-1}
      className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-10 px-4 py-12 outline-none"
    >
      <header className="space-y-1">
        <h1 className="font-serif text-3xl tracking-tight">Usage</h1>
        <p className="text-muted-foreground text-sm">
          The last {DAYS} days. Costs are estimates from token counts; the
          provider&apos;s bill is the real number.
        </p>
      </header>

      <dl aria-label="Totals" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile label="Model calls" value={calls.toLocaleString()} />
        <Tile
          label="Estimated cost"
          value={dollars(summary.totals.costMicros)}
        />
        <Tile
          label="Failed or busy"
          value={calls > 0 ? percent(failures / calls) : "0%"}
        />
        <Tile
          label="Served from cache"
          value={calls > 0 ? percent(cached / calls) : "0%"}
        />
      </dl>

      <section aria-labelledby="days-heading" className="space-y-3">
        <h2 id="days-heading" className="font-medium">
          By day
        </h2>
        <div
          tabIndex={0}
          role="region"
          aria-label="Usage by day"
          className="focus-visible:ring-ring/70 overflow-x-auto rounded-xl border outline-none focus-visible:ring-[3px]"
        >
          <table className="w-full text-left text-sm">
            <thead className="text-muted-foreground text-xs">
              <tr className="border-b">
                <th className={TH}>Day</th>
                <th className={TH}>Calls</th>
                <th className={TH}>Cost</th>
                <th className={TH}>Failed</th>
                <th className={TH}>Backup used</th>
                <th className={TH}>Cached</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {summary.perDay.map((day) => (
                <tr key={day.day}>
                  <td className={TD}>{day.day}</td>
                  <td className={TD}>{day.calls}</td>
                  <td className={TD}>{dollars(day.costMicros)}</td>
                  <td className={TD}>{day.failures}</td>
                  <td className={TD}>{day.fallbacks}</td>
                  <td className={TD}>{day.cached}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {summary.perDay.length === 0 ? (
          <p className="text-muted-foreground text-sm">No calls yet.</p>
        ) : null}
      </section>

      <section aria-labelledby="models-heading" className="space-y-3">
        <h2 id="models-heading" className="font-medium">
          By model
        </h2>
        <div
          tabIndex={0}
          role="region"
          aria-label="Usage by model"
          className="focus-visible:ring-ring/70 overflow-x-auto rounded-xl border outline-none focus-visible:ring-[3px]"
        >
          <table className="w-full text-left text-sm">
            <thead className="text-muted-foreground text-xs">
              <tr className="border-b">
                <th className={TH}>Model</th>
                <th className={TH}>Calls</th>
                <th className={TH}>Median first word</th>
                <th className={TH}>Median time</th>
                <th className={TH}>Slowest 5%</th>
                <th className={TH}>Failure rate</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {summary.perModel.map((row) => (
                <tr key={row.model}>
                  <td className="px-3 py-2 font-mono text-xs">{row.model}</td>
                  <td className={TD}>{row.calls}</td>
                  <td className={TD}>
                    {row.firstWordP50 === null
                      ? "n/a"
                      : `${(row.firstWordP50 / 1000).toFixed(1)}s`}
                  </td>
                  <td className={TD}>{(row.p50 / 1000).toFixed(1)}s</td>
                  <td className={TD}>{(row.p95 / 1000).toFixed(1)}s</td>
                  <td className={TD}>{percent(row.failureRate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="prompts-heading" className="space-y-3">
        <h2 id="prompts-heading" className="font-medium">
          Reader ratings by prompt version
        </h2>
        {summary.perPrompt.length === 0 ? (
          <p className="text-muted-foreground text-sm">No ratings yet.</p>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-label="Ratings by prompt version"
            className="focus-visible:ring-ring/70 overflow-x-auto rounded-xl border outline-none focus-visible:ring-[3px]"
          >
            <table className="w-full text-left text-sm">
              <thead className="text-muted-foreground text-xs">
                <tr className="border-b">
                  <th className={TH}>Prompt</th>
                  <th className={TH}>Ratings</th>
                  <th className={TH}>Helpful</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {summary.perPrompt.map((row) => (
                  <tr key={row.promptVersion}>
                    <td className="px-3 py-2 font-mono text-xs">
                      {row.promptVersion}
                    </td>
                    <td className={TD}>{row.ratings}</td>
                    <td className={TD}>{percent(row.upRate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
