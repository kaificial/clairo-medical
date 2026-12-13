"use client";

import { Download, FileText, Loader2, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";
import type { ReportSummary } from "@/lib/library/contract";
import {
  deleteAllSavedReports,
  deleteSavedReport,
  libraryFailureMessage,
} from "@/lib/library/client";

const SECTION = "space-y-4";
const HEADING = "font-medium";

const dateFormat = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
});

export function SavedReports({ initial }: { initial: ReportSummary[] }) {
  const [reports, setReports] = useState(initial);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState("");

  // Deleting and backing out both replace the button that had focus, so the
  // next place to be is named here and focused once the list has redrawn.
  const sectionRef = useRef<HTMLElement>(null);
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    if (focusNext.current === null) return;
    const section = sectionRef.current;
    const target =
      section?.querySelector<HTMLElement>(
        `[data-focus="${focusNext.current}"]`,
      ) ?? section?.querySelector<HTMLElement>("h2");
    focusNext.current = null;
    target?.focus();
  });

  async function remove(report: ReportSummary) {
    if (busy) return;
    setBusy(report.id);
    setError(null);
    try {
      await deleteSavedReport(report.id);
      const at = reports.findIndex(({ id }) => id === report.id);
      const next = reports[at + 1] ?? reports[at - 1];
      setReports((current) => current.filter(({ id }) => id !== report.id));
      setDone(`Deleted ${report.title}.`);
      focusNext.current = next ? `delete-${next.id}` : "heading";
    } catch (cause) {
      setError(
        libraryFailureMessage(
          cause,
          "Could not delete that report. Try again.",
        ),
      );
      focusNext.current = `delete-${report.id}`;
    } finally {
      setBusy(null);
      setConfirming(null);
    }
  }

  function cancel(id: string) {
    setConfirming(null);
    focusNext.current = `delete-${id}`;
  }

  return (
    <section
      ref={sectionRef}
      aria-labelledby="reports-heading"
      className={SECTION}
    >
      <h2
        id="reports-heading"
        tabIndex={-1}
        data-focus="heading"
        className={`${HEADING} outline-none`}
      >
        Saved reports
      </h2>

      {reports.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Nothing saved yet. Open a report in the{" "}
          <Link href="/viewer" className="underline">
            viewer
          </Link>{" "}
          and choose <span className="font-medium">Save to my account</span>.
        </p>
      ) : (
        <ul className="divide-y rounded-xl border">
          {reports.map((report) => (
            <li
              key={report.id}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3"
            >
              <Link
                href={`/account/reports/${report.id}`}
                className="group flex min-w-0 items-center gap-3"
              >
                <FileText className="text-muted-foreground size-4 shrink-0" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium group-hover:underline">
                    {report.title}
                  </span>
                  <span className="text-muted-foreground block text-xs">
                    Saved {dateFormat.format(new Date(report.createdAt))} ·{" "}
                    {report.labCount} lab results · {report.pageCount} pages
                  </span>
                </span>
              </Link>
              {confirming === report.id ? (
                <ConfirmDelete
                  title={report.title}
                  busy={busy === report.id}
                  onConfirm={() => void remove(report)}
                  onCancel={() => cancel(report.id)}
                />
              ) : (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Delete ${report.title}`}
                  data-focus={`delete-${report.id}`}
                  disabled={busy !== null}
                  onClick={() => setConfirming(report.id)}
                >
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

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

/**
 * Asks before deleting one report, in its own row. Cancel takes focus first,
 * so pressing Enter twice by accident deletes nothing.
 */
function ConfirmDelete({
  title,
  busy,
  onConfirm,
  onCancel,
}: {
  title: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelRef.current?.focus(), []);

  return (
    <div
      role="group"
      aria-label={`Delete ${title}?`}
      className="flex items-center gap-2"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !busy) onCancel();
      }}
    >
      <span className="text-sm">Delete it?</span>
      <Button
        size="sm"
        variant="default"
        aria-disabled={busy}
        className="aria-disabled:opacity-60"
        onClick={() => {
          if (!busy) onConfirm();
        }}
      >
        {busy ? <Loader2 className="motion-safe:animate-spin" /> : null}
        Yes, delete
      </Button>
      <Button
        ref={cancelRef}
        size="sm"
        variant="ghost"
        disabled={busy}
        onClick={onCancel}
      >
        Cancel
      </Button>
    </div>
  );
}

interface DeviceSession {
  id: string;
  token: string;
  createdAt: Date;
  userAgent?: string | null;
}

/** "Chrome on Windows" from a user agent string, without a parsing library. */
function deviceName(userAgent: string | null | undefined): string {
  if (!userAgent) return "Unknown device";
  const browser =
    ["Edg", "Firefox", "Chrome", "Safari"].find((name) =>
      userAgent.includes(`${name}/`),
    ) ?? "A browser";
  const system =
    ["Windows", "Android", "iPhone", "iPad", "Mac OS", "Linux"].find((name) =>
      userAgent.includes(name),
    ) ?? "an unknown system";
  const label = browser === "Edg" ? "Edge" : browser;
  return `${label} on ${system === "Mac OS" ? "macOS" : system}`;
}

export function SignedInDevices() {
  const { data: current } = authClient.useSession();
  const [sessions, setSessions] = useState<DeviceSession[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Bumped after signing a device out, which loads the list again.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    void authClient.listSessions().then(({ data, error: failed }) => {
      if (!active) return;
      if (failed) setError("Could not load your devices.");
      else setSessions(data);
    });
    return () => {
      active = false;
    };
  }, [version]);

  async function revoke(token: string) {
    setError(null);
    const { error: failed } = await authClient.revokeSession({ token });
    if (failed) setError("Could not sign out that device. Try again.");
    setVersion((current) => current + 1);
  }

  return (
    <section aria-labelledby="devices-heading" className={SECTION}>
      <h2 id="devices-heading" className={HEADING}>
        Signed in devices
      </h2>
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      {sessions === null && !error ? (
        <p role="status" className="text-muted-foreground text-sm">
          Loading...
        </p>
      ) : null}
      {sessions && sessions.length > 0 ? (
        <ul className="divide-y rounded-xl border">
          {sessions.map((session) => {
            const isThis = session.token === current?.session.token;
            return (
              <li
                key={session.id}
                className="flex items-center justify-between gap-4 px-4 py-3 text-sm"
              >
                <span>
                  {deviceName(session.userAgent)}
                  <span className="text-muted-foreground block text-xs">
                    {isThis
                      ? "This device"
                      : `Signed in ${dateFormat.format(new Date(session.createdAt))}`}
                  </span>
                </span>
                {isThis ? null : (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Sign out ${deviceName(session.userAgent)}`}
                    onClick={() => void revoke(session.token)}
                  >
                    Sign out
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}

export function DataControls() {
  const router = useRouter();
  const [confirming, setConfirming] = useState<"reports" | "account" | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // The question takes focus on its Cancel button, and when it goes away focus
  // goes back to the button that asked it.
  const reportsOpener = useRef<HTMLButtonElement>(null);
  const accountOpener = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const lastAsked = useRef<"reports" | "account" | null>(null);
  useEffect(() => {
    if (confirming) {
      lastAsked.current = confirming;
      cancelRef.current?.focus();
    } else if (lastAsked.current) {
      const opener =
        lastAsked.current === "reports" ? reportsOpener : accountOpener;
      opener.current?.focus();
      lastAsked.current = null;
    }
  }, [confirming]);

  async function deleteReports() {
    setBusy(true);
    try {
      const { deleted } = await deleteAllSavedReports();
      setMessage(`Deleted ${deleted} saved report${deleted === 1 ? "" : "s"}.`);
      router.refresh();
    } catch (cause) {
      setMessage(
        libraryFailureMessage(
          cause,
          "Could not delete your reports. Try again.",
        ),
      );
    } finally {
      setBusy(false);
      setConfirming(null);
    }
  }

  async function deleteAccount() {
    setBusy(true);
    let error: Awaited<ReturnType<typeof authClient.deleteUser>>["error"];
    try {
      ({ error } = await authClient.deleteUser({ callbackURL: "/" }));
    } catch {
      setMessage("Could not delete your account. Try again.");
      return;
    } finally {
      setBusy(false);
      setConfirming(null);
    }
    if (error) {
      // Deleting an account needs a recent sign-in, so an old session has to
      // sign in again first.
      setMessage(
        error.code === "SESSION_EXPIRED"
          ? "For your safety, sign out and sign in again, then delete your account."
          : (error.message ?? "Could not delete your account. Try again."),
      );
      return;
    }
    router.push("/");
    router.refresh();
  }

  return (
    <section aria-labelledby="data-heading" className={SECTION}>
      <h2 id="data-heading" className={HEADING}>
        Your data
      </h2>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline">
          <a href="/api/account/export" download>
            <Download />
            Download my data
          </a>
        </Button>
        <Button
          ref={reportsOpener}
          variant="outline"
          disabled={busy}
          onClick={() => setConfirming("reports")}
        >
          Delete all saved reports
        </Button>
        <Button
          ref={accountOpener}
          variant="outline"
          className="text-destructive"
          disabled={busy}
          onClick={() => setConfirming("account")}
        >
          Delete my account and data
        </Button>
      </div>

      {confirming ? (
        <div
          role="alertdialog"
          aria-labelledby="confirm-text"
          className="bg-card space-y-3 rounded-xl border p-4"
          onKeyDown={(event) => {
            if (event.key === "Escape" && !busy) setConfirming(null);
          }}
        >
          <p id="confirm-text" className="text-sm">
            {confirming === "account"
              ? "This deletes your account and everything saved with it. It cannot be undone."
              : "This deletes every saved report. Your account stays. It cannot be undone."}
          </p>
          <div className="flex gap-2">
            <Button
              variant="default"
              disabled={busy}
              onClick={() =>
                void (confirming === "account"
                  ? deleteAccount()
                  : deleteReports())
              }
            >
              {busy ? <Loader2 className="motion-safe:animate-spin" /> : null}
              Yes, delete
            </Button>
            <Button
              ref={cancelRef}
              variant="ghost"
              disabled={busy}
              onClick={() => setConfirming(null)}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      {/* Always there, so a screen reader notices when words appear in it. */}
      <p role="status" className="text-muted-foreground text-sm empty:hidden">
        {message}
      </p>
    </section>
  );
}
