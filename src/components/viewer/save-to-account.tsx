"use client";

import { BookmarkPlus, Check, Loader2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import type { ActionItem } from "@/lib/actions";
import type { LabRow } from "@/lib/labs";
import {
  libraryFailureMessage,
  saveToLibrary,
  type SaveStage,
} from "@/lib/library/client";
import { MAX_SAVED_PASSAGES, MAX_TITLE_CHARS } from "@/lib/api-contract";
import type { Chunk } from "@/lib/pdf";

type State =
  | { status: "idle" }
  | { status: "confirming" }
  | { status: "saving"; stage: SaveStage | null }
  | { status: "saved"; dropped: number }
  | { status: "error"; message: string };

const MB = 1024 * 1024;

function describeStage(stage: SaveStage | null): string {
  if (!stage) return "Getting ready...";
  if (stage.stage === "downloading") {
    return `Downloading the search model, ${Math.round(stage.loaded / MB)} of ${Math.max(1, Math.round(stage.total / MB))} MB`;
  }
  if (stage.stage === "embedding") {
    return `Indexing passages on this device, ${stage.done} of ${stage.total}`;
  }
  return "Saving to your account...";
}

/**
 * Saves the open report to the reader's account, after telling them exactly
 * what will be sent. This is the only path by which anything from a report is
 * stored on the server.
 */
export function SaveToAccount({
  title,
  documentId,
  pageCount,
  labRows,
  actions,
  chunks,
}: {
  title: string;
  documentId: string;
  pageCount: number;
  labRows: readonly LabRow[];
  actions: readonly ActionItem[];
  chunks: readonly Chunk[];
}) {
  const [state, setState] = useState<State>({ status: "idle" });
  // File names often carry a person's name. The reader can change it before
  // anything is sent.
  const [name, setName] = useState(() => title.replace(/\.pdf$/i, ""));
  const trimmed = name.trim();

  // Each step replaces the last one on screen, so focus follows along: into
  // the name box when the question opens, back to the button after Cancel,
  // and onto the result when saving ends.
  const opener = useRef<HTMLButtonElement>(null);
  const nameBox = useRef<HTMLInputElement>(null);
  const result = useRef<HTMLParagraphElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    if (state.status === "confirming") nameBox.current?.focus();
    if (state.status === "idle" || state.status === "error") {
      opener.current?.focus();
    }
    if (state.status === "saved") result.current?.focus();
  }, [state.status]);

  function go(next: State) {
    moved.current = true;
    setState(next);
  }

  async function save() {
    if (!trimmed) return;
    setState({ status: "saving", stage: null });
    try {
      const { dropped } = await saveToLibrary({
        title: trimmed,
        documentId,
        pageCount,
        labRows,
        actions,
        chunks,
        onStage: (stage) => setState({ status: "saving", stage }),
      });
      go({ status: "saved", dropped });
    } catch (cause) {
      go({
        status: "error",
        message: libraryFailureMessage(
          cause,
          "Could not save this report. Check your connection and try again.",
        ),
      });
    }
  }

  if (state.status === "saved") {
    return (
      <p
        ref={result}
        role="status"
        tabIndex={-1}
        className="flex items-center gap-1.5 text-sm outline-none"
      >
        <Check className="text-success size-4" />
        Saved.{" "}
        <Link href="/account" className="underline">
          See your reports
        </Link>
        {state.dropped > 0
          ? ` (the last ${state.dropped} passages of this long report were not saved)`
          : null}
      </p>
    );
  }

  if (state.status === "idle" || state.status === "error") {
    return (
      <div className="flex flex-col items-end gap-1">
        <Button
          ref={opener}
          variant="outline"
          size="sm"
          className="h-8 rounded-[7px]"
          onClick={() => go({ status: "confirming" })}
        >
          <BookmarkPlus />
          Save to my account
        </Button>
        {state.status === "error" ? (
          <p role="alert" className="text-destructive text-xs">
            {state.message}
          </p>
        ) : null}
      </div>
    );
  }

  const passages = Math.min(chunks.length, MAX_SAVED_PASSAGES);

  return (
    <div
      role="dialog"
      aria-labelledby="save-title"
      className="paper-card w-full space-y-3 p-4 text-sm"
      onKeyDown={(event) => {
        if (event.key === "Escape" && state.status !== "saving") {
          go({ status: "idle" });
        }
      }}
    >
      <div>
        <p className="eyebrow">Before anything is sent</p>
        <p id="save-title" className="mt-1 text-lg tracking-[-0.02em]">
          Save this report to your account?
        </p>
      </div>
      <label className="block space-y-1">
        <span className="eyebrow">Name it</span>
        <input
          ref={nameBox}
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={MAX_TITLE_CHARS}
          disabled={state.status === "saving"}
          className="paper-field w-full px-2.5 py-1.5 outline-none"
        />
      </label>
      <p className="text-muted-foreground">This sends:</p>
      <ul className="text-muted-foreground marker:text-foreground/40 list-disc space-y-1 pl-5">
        <li>the name above</li>
        <li>
          the {labRows.length} lab result{labRows.length === 1 ? "" : "s"} read
          from it
        </li>
        {actions.length > 0 ? (
          <li>
            its {actions.length} next step{actions.length === 1 ? "" : "s"}, so
            your account can remind you when they are due
          </li>
        ) : null}
        <li>
          its text, as {passages} passage{passages === 1 ? "" : "s"}
        </li>
        <li>
          numbers that make those passages searchable, made on this device
        </li>
      </ul>
      <p className="text-muted-foreground">
        The PDF itself stays on your device. You can delete the saved copy at
        any time.
      </p>

      {state.status === "saving" ? (
        <p role="status" className="flex items-center gap-2">
          <Loader2 className="size-4 motion-safe:animate-spin" />
          {describeStage(state.stage)}
        </p>
      ) : (
        <div className="flex gap-2">
          <Button
            size="sm"
            className="home-cta h-8 rounded-[7px]"
            disabled={!trimmed}
            onClick={() => void save()}
          >
            Save
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 rounded-[7px]"
            onClick={() => go({ status: "idle" })}
          >
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
}
