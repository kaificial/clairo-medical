import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";

import {
  DataControls,
  SavedReports,
  SignedInDevices,
} from "@/components/account/account-sections";
import { LibrarySearch } from "@/components/account/library-search";
import { UpcomingSteps } from "@/components/account/upcoming-steps";
import { PageTransition } from "@/components/page-transition";
import { accountsEnabled } from "@/lib/auth/config";
import { currentUser } from "@/lib/auth/server";
import { database } from "@/lib/db/client";
import { listReports, openSteps } from "@/lib/db/reports";

export const metadata: Metadata = { title: "Your account · Clairo" };

export default async function AccountPage() {
  // The switch is read per request, not frozen in at build time.
  await connection();
  if (!accountsEnabled) notFound();
  const user = await currentUser(await headers());
  if (!user) redirect("/sign-in?next=/account");

  const db = await database();
  const [reports, steps] = await Promise.all([
    listReports(db, user.id),
    openSteps(db, user.id),
  ]);

  return (
    <PageTransition>
      <main
        id="main"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-10 px-4 py-12 outline-none"
      >
        <header className="space-y-1">
          <h1 className="font-serif text-3xl tracking-tight">Your account</h1>
          <p className="text-muted-foreground text-sm">
            Signed in as {user.name} ({user.email})
          </p>
        </header>

        <section
          aria-labelledby="stored-heading"
          className="bg-card space-y-2 rounded-xl border p-5"
        >
          <h2 id="stored-heading" className="font-medium">
            What we keep about you
          </h2>
          <ul className="text-muted-foreground list-disc space-y-1 pl-5 text-sm">
            <li>Your name and email, from the account you signed in with.</li>
            <li>
              For each report you chose to save: its title, the lab results, the
              next steps it lists, the text passages, and numbers that make them
              searchable. Never the PDF itself.
            </li>
            <li>The devices you are signed in on, so you can sign them out.</li>
            <li>
              A record of each AI answer you asked for: when, which feature, how
              long it was, and any thumbs up or down you gave. Never the
              question, the passages or the answer. Kept for 90 days.
            </li>
          </ul>
          <p className="text-muted-foreground text-sm">
            You can download all of it or delete all of it below, at any time.
          </p>
        </section>

        {/* Both lists keep their own copy to update as the reader works.
            Keyed by what they hold, so a refresh after "Delete all" starts
            them again from the fresh data. */}
        <UpcomingSteps
          key={steps.map((step) => step.id).join()}
          initial={steps}
          serverToday={new Date().toISOString().slice(0, 10)}
        />
        <SavedReports
          key={reports.map((report) => report.id).join()}
          initial={reports}
        />
        {reports.length > 0 ? <LibrarySearch /> : null}
        <SignedInDevices />
        <DataControls />
      </main>
    </PageTransition>
  );
}
