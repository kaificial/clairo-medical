"use client";

import { FilePlus2, FileText, ShieldCheck, Upload, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";

import { HalftoneMark } from "@/components/halftone-mark";
import { Button } from "@/components/ui/button";
import { readLabTables } from "@/lib/labs";
import { motionStill } from "@/lib/motion";
import type { SavedResult } from "@/lib/library/history";
import { toChunks, type ExtractedDocument } from "@/lib/pdf";
import { snippet } from "@/lib/retrieval";
import { cn } from "@/lib/utils";

import { AccountTools } from "./account-tools";
import { InsightPanel, type Tab } from "./insight-panel";
import type { SearchFocus } from "./pdf-viewer";
import { pageOfPassage } from "./search-highlight";
import { useNextSteps } from "./use-next-steps";
import { readPickedFile, SAMPLE, type Source } from "./open-file";
import { SearchPanel, useDocumentSearch } from "./search-panel";
import { SelectionExplainer } from "./selection-explainer";

/**
 * pdf.js reaches for the DOM and a web worker as soon as it loads, so the
 * viewer only ever renders in the browser.
 */
const PdfViewer = dynamic(
  () => import("./pdf-viewer").then((module) => module.PdfViewer),
  {
    ssr: false,
    loading: () => (
      <div className="paper-card bg-muted/40 flex min-h-[60vh] flex-1 items-center justify-center">
        <p role="status" className="eyebrow shimmer rounded-[3px] px-3 py-1">
          Loading viewer...
        </p>
      </div>
    ),
  },
);

export function DocumentWorkspace({
  aiEnabled,
  cloudEmbeddingModel,
  accounts = false,
  openExample,
  className,
}: {
  /**
   * Decided on the server from the configured key. Without a chat model the Ask
   * tab, the explain popover and AI lab extraction are simply not shown.
   */
  aiEnabled: boolean;
  /**
   * The cloud embedding model, or null when there is none. Cloud semantic
   * search needs it; on-device search works either way.
   */
  cloudEmbeddingModel: string | null;
  /** Whether sign-in exists on this site, so saving reports is possible. */
  accounts?: boolean;
  /**
   * Opens the bundled sample straight away, for the landing page's "Try the
   * example" link.
   */
  openExample: boolean;
  className?: string;
}) {
  const [source, setSource] = useState<Source | null>(
    openExample ? SAMPLE : null,
  );
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // A blob URL keeps the whole file in memory until it's revoked, so let go of
  // it as soon as that file is closed or replaced.
  useEffect(() => {
    const url = source?.url;
    return () => {
      if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
    };
  }, [source]);

  // Counts files picked, so a slow fingerprint of an earlier file can't
  // replace one picked after it.
  const picks = useRef(0);

  async function openFile(file: File) {
    const pick = (picks.current += 1);
    const picked = await readPickedFile(file);
    if (pick !== picks.current) return;

    if (!picked.ok) {
      setError(picked.error);
      return;
    }
    setError(null);
    setSource({
      name: picked.name,
      url: URL.createObjectURL(file),
      id: picked.id,
    });
  }

  // Cleared first, so picking the same file again still counts as a change.
  function browse() {
    const input = inputRef.current;
    if (!input) return;
    input.value = "";
    input.click();
  }

  function close() {
    picks.current += 1;
    setSource(null);
    setError(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        aria-label="Choose a PDF report"
        // The "Choose a PDF" and "Open another PDF" buttons open this, so it needs
        // no Tab stop of its own.
        tabIndex={-1}
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void openFile(file);
        }}
      />

      {source ? (
        <DocumentView
          key={source.url}
          source={source}
          aiEnabled={aiEnabled}
          cloudEmbeddingModel={cloudEmbeddingModel}
          accounts={accounts}
          error={error}
          onOpenAnother={browse}
          onClose={close}
        />
      ) : (
        <DropZone
          error={error}
          onFile={(file) => void openFile(file)}
          onError={setError}
          onBrowse={browse}
          onSample={() => {
            picks.current += 1;
            setError(null);
            setSource(SAMPLE);
          }}
        />
      )}
    </div>
  );
}

/**
 * Everything tied to one open document: its text, the current page, search
 * state. The parent keys it by file URL, so opening a different file throws all
 * of that away and starts clean.
 */
function DocumentView({
  source,
  aiEnabled,
  cloudEmbeddingModel,
  accounts,
  error,
  onOpenAnother,
  onClose,
}: {
  source: Source;
  aiEnabled: boolean;
  cloudEmbeddingModel: string | null;
  accounts: boolean;
  /** Why the last file picked with "Open another PDF" could not be opened. */
  error: string | null;
  onOpenAnother: () => void;
  onClose: () => void;
}) {
  const [extracted, setExtracted] = useState<ExtractedDocument | null>(null);
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState<Tab | null>(null);
  const [focus, setFocus] = useState<SearchFocus | null>(null);
  const [unreadable, setUnreadable] = useState(false);
  const viewerRef = useRef<HTMLDivElement>(null);

  const chunks = useMemo(
    () => (extracted ? toChunks(extracted) : null),
    [extracted],
  );
  const tableRows = useMemo(
    () => (extracted ? readLabTables(extracted) : null),
    [extracted],
  );
  const steps = useNextSteps(chunks);
  const [saved, setSaved] = useState<ReadonlyMap<
    string,
    readonly SavedResult[]
  > | null>(null);
  const { search, semantic, enableSemantic } = useDocumentSearch(
    source.id,
    chunks,
    cloudEmbeddingModel,
  );

  // A jump from anywhere but search drops the old search mark. On a phone the
  // panel sits below the report, so the report is brought back into view.
  function jump(to: number) {
    setFocus(null);
    setPage(to);
    const viewer = viewerRef.current;
    if (!viewer) return;
    const { top, bottom } = viewer.getBoundingClientRect();
    const shown = Math.min(bottom, window.innerHeight) - Math.max(top, 0);
    if (shown < window.innerHeight / 3) {
      viewer.scrollIntoView({
        block: "start",
        behavior: motionStill().matches ? "auto" : "smooth",
      });
    }
  }

  const sections = extracted?.pages.reduce(
    (total, { blocks }) =>
      total + blocks.filter((block) => block.kind === "heading").length,
    0,
  );

  return (
    <>
      {/* The open file, shown like a document on the desk: its name and size,
          with the ways to swap or put it away right beside it. */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex min-w-0 items-center gap-3.5">
          <div
            aria-hidden
            className="bg-card shadow-sheet text-muted-foreground flex h-12 w-10 shrink-0 flex-col items-center justify-center gap-0.5 rounded-[3px]"
          >
            <FileText className="size-4" strokeWidth={1.75} />
            <span className="font-mono text-[0.5rem] tracking-[0.08em]">
              PDF
            </span>
          </div>
          <div className="min-w-0">
            <h2
              title={source.name}
              className="truncate text-lg leading-tight font-medium tracking-[-0.01em]"
            >
              {source.name}
            </h2>
            <p className="eyebrow mt-1">
              {extracted ? (
                <span className="motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-left-1 inline-block motion-safe:duration-500">
                  {extracted.pages.length} pages · {sections} sections
                </span>
              ) : unreadable ? (
                "Could not be read"
              ) : (
                "Reading the file"
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            className="h-8 rounded-[7px]"
            onClick={onOpenAnother}
          >
            <FilePlus2 className="group-hover/button:-translate-y-0.5" />
            Open another PDF
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground h-8 rounded-[7px]"
            aria-label="Close document"
            onClick={onClose}
          >
            <X className="group-hover/button:rotate-90" />
            Close
          </Button>
        </div>

        {accounts ? (
          <div className="sm:ml-auto">
            <AccountTools
              title={source.name}
              documentId={source.id}
              pageCount={extracted?.pages.length ?? null}
              labRows={tableRows}
              actions={steps.items}
              chunks={chunks}
              onSavedReadings={setSaved}
            />
          </div>
        ) : null}
      </div>

      {error ? <OpenError message={error} /> : null}

      <div className="flex flex-col gap-3 lg:flex-row">
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <SearchPanel
            search={search}
            unreadable={unreadable}
            semantic={semantic}
            cloudAvailable={cloudEmbeddingModel !== null}
            onEnableSemantic={(engine) => void enableSemantic(engine)}
            onPick={(chunk, query) => {
              const passage = snippet(chunk.text, query);
              const spanned = (extracted?.pages ?? [])
                .filter(
                  ({ page: at }) => at >= chunk.page && at <= chunk.endPage,
                )
                .map(({ page: at, blocks }) => ({
                  page: at,
                  text: blocks.map((block) => block.text).join(" "),
                }));
              const target = pageOfPassage(spanned, passage) ?? chunk.page;
              setPage(target);
              setFocus((last) => ({
                id: (last?.id ?? 0) + 1,
                page: target,
                passage,
                query,
              }));
            }}
          />

          <div ref={viewerRef} className="relative flex flex-1 flex-col">
            <PdfViewer
              file={source.url}
              page={page}
              onPageChange={setPage}
              onExtracted={setExtracted}
              onUnreadable={() => setUnreadable(true)}
              focus={focus}
              className="min-h-[70vh] flex-1"
            />

            {aiEnabled ? (
              <SelectionExplainer
                containerRef={viewerRef}
                chunks={chunks}
                search={search}
                onJump={jump}
              />
            ) : null}
          </div>
        </div>

        <InsightPanel
          tableRows={tableRows}
          saved={saved}
          chunks={chunks}
          steps={steps}
          title={source.name}
          search={search}
          aiEnabled={aiEnabled}
          onJump={jump}
          chosen={tab}
          onChoose={setTab}
          unreadable={unreadable}
          className="lg:w-[27rem] lg:shrink-0 lg:self-start"
        />
      </div>
    </>
  );
}

function DropZone({
  error,
  onFile,
  onError,
  onBrowse,
  onSample,
}: {
  error: string | null;
  onFile: (file: File) => void;
  onError: (message: string) => void;
  onBrowse: () => void;
  onSample: () => void;
}) {
  const [dragging, setDragging] = useState(false);

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        // dragleave also fires when the pointer moves onto a child element.
        // Only treat it as leaving once the pointer is really outside the drop
        // zone.
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setDragging(false);
        }
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        const file = event.dataTransfer.files[0];
        if (file) onFile(file);
        else onError("That drop did not contain a file.");
      }}
      className={cn(
        "group/drop paper-card relative isolate grid min-h-[62vh] overflow-hidden transition-colors duration-300 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]",
        dragging && "bg-hl-green/20",
      )}
    >
      <div className="flex flex-col justify-center gap-6 p-8 sm:p-12">
        <span className="hero-pill inline-flex w-fit items-center gap-2 rounded-full py-1.5 pr-4 pl-3 text-sm">
          <ShieldCheck aria-hidden className="hero-pill-icon size-4" />
          Read on this device, never uploaded
        </span>
        <div className="space-y-3">
          <p className="text-[clamp(2rem,4vw,3rem)] leading-[1.02] tracking-[-0.04em] text-balance">
            {dragging ? "Let go to open it" : "Open your report"}
          </p>
          <p className="text-muted-foreground max-w-sm leading-relaxed text-pretty">
            Drop a PDF here, or choose one from your device
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            className="home-cta h-10 gap-1.5 rounded-[7px] pr-4 pl-3.5"
            onClick={onBrowse}
          >
            <Upload className="group-hover/button:-translate-y-0.5" />
            Choose a PDF
          </Button>
          <Button
            variant="outline"
            className="h-10 rounded-[7px] px-4"
            onClick={onSample}
          >
            Try the example
          </Button>
        </div>

        <dl className="border-foreground/10 grid max-w-md grid-cols-3 gap-4 border-t pt-5">
          {FACTS.map(({ term, detail }) => (
            <div key={term}>
              <dt className="eyebrow">{term}</dt>
              <dd className="mt-1 text-sm">{detail}</dd>
            </div>
          ))}
        </dl>

        {error ? <OpenError message={error} /> : null}
      </div>

      <div
        className={cn(
          "hidden items-center justify-center transition-transform duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] lg:flex",
          dragging && "scale-110",
        )}
      >
        {/* The mark keeps room around it for its ripple, so let that room spill
            past the column and size it by the dots, not the box. */}
        <div className="-m-[calc(var(--mark)*0.2)] [--mark:clamp(28rem,44vw,42rem)]">
          <HalftoneMark className="size-(--mark)" />
        </div>
      </div>
    </div>
  );
}

const FACTS = [
  { term: "Opens", detail: "Lab, imaging, discharge" },
  { term: "Format", detail: "PDF, scans too" },
  { term: "Sent", detail: "Nothing" },
] as const;

function OpenError({ message }: { message: string }) {
  return (
    <p
      key={message}
      className="text-destructive text-sm motion-safe:animate-[shake-x_400ms_ease-in-out]"
      role="alert"
    >
      {message}
    </p>
  );
}
