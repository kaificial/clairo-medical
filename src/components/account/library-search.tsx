"use client";

import { Loader2, Search } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { libraryFailureMessage, searchLibrary } from "@/lib/library/client";
import type { LibraryHit } from "@/lib/library/contract";

/**
 * Search across every saved report. The query is turned into a vector by the
 * same on-device model that indexed the passages, so only the words and that
 * vector go to the server.
 */
export function LibrarySearch() {
  const [hits, setHits] = useState<LibraryHit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Counts searches, so the same "No matches" twice in a row is still read
  // out the second time.
  const [runs, setRuns] = useState(0);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = String(new FormData(event.currentTarget).get("q") ?? "");
    if (!query.trim()) return;

    setBusy(true);
    setError(null);
    try {
      setHits(await searchLibrary(query));
      setRuns((count) => count + 1);
    } catch (cause) {
      setError(
        libraryFailureMessage(
          cause,
          "Search could not run. The on-device model may still be downloading, so try again in a moment.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  // Only how many were found is read out, not every result. Screen readers
  // ignore a message that didn't change, so every other search adds an
  // invisible character to make a repeat count as new.
  const count =
    hits === null
      ? ""
      : (hits.length === 0
          ? "No matches."
          : `${hits.length} match${hits.length === 1 ? "" : "es"}.`) +
        (runs % 2 === 0 ? "" : "\u200b");

  return (
    <section aria-labelledby="search-heading" className="space-y-4">
      <h2 id="search-heading" className="font-medium">
        Search all my reports
      </h2>
      <form
        role="search"
        aria-labelledby="search-heading"
        onSubmit={(event) => void submit(event)}
        className="flex gap-2"
      >
        <label className="sr-only" htmlFor="library-query">
          Search your saved reports
        </label>
        <input
          id="library-query"
          name="q"
          type="search"
          placeholder="liver, medications, what changed..."
          className="bg-background flex-1 rounded-md border px-3 py-2 text-sm"
        />
        <Button type="submit" disabled={busy}>
          {busy ? <Loader2 className="motion-safe:animate-spin" /> : <Search />}
          Search
        </Button>
      </form>

      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}

      <p role="status" className="sr-only">
        {count}
      </p>

      <div>
        {hits?.length === 0 ? (
          <p className="text-muted-foreground text-sm">No matches.</p>
        ) : null}
        {hits && hits.length > 0 ? (
          <ul className="space-y-2">
            {hits.map((hit, index) => (
              <li key={index} className="bg-card rounded-xl border p-4">
                <Link
                  href={`/account/reports/${hit.reportId}#p${hit.page}`}
                  className="text-sm font-medium hover:underline"
                >
                  {hit.reportTitle}, page {hit.page}
                </Link>
                {hit.heading ? (
                  <p className="text-muted-foreground text-xs">{hit.heading}</p>
                ) : null}
                <p className="mt-1 line-clamp-3 text-sm">{hit.text}</p>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
