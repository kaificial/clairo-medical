"use client";

import { ArrowRight, Search as SearchIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  AiUnavailableError,
  embedViaApi,
  failureMessage,
} from "@/lib/ai/client";
import { MAX_EMBED_CHARS, MAX_EMBED_VALUES } from "@/lib/api-contract";
import {
  cloudCloseScore,
  createLocalEmbedder,
  type LocalProgress,
} from "@/lib/embeddings";
import { isRetiredDocumentKey } from "@/lib/hash";
import type { Chunk } from "@/lib/pdf";
import {
  batched,
  createIndexedDbVectorStore,
  createMemoryVectorStore,
  denseStrategy,
  hybridSearch,
  indexDocument,
  indexFingerprint,
  lexicalStrategy,
  sectionStrategy,
  snippet,
  withFallback,
  type Embedder,
  type RetrievalHit,
  type Search,
} from "@/lib/retrieval";
import { cn } from "@/lib/utils";

import { cascade, HOVER_ARROW, RISE_IN } from "./list-motion";

const MAX_RESULTS = 5;
const MB = 1024 * 1024;
/**
 * With semantic search on, each search embeds the query. Waiting for a pause in
 * typing embeds once per word instead of once per letter. Cloud waits longer:
 * each query is a billed request, and the embed route allows ten a minute.
 */
const SEMANTIC_PAUSE_MS: Record<Engine, number> = { device: 120, cloud: 300 };
/**
 * Cloud passages go out in requests as large as the embed route accepts. Its
 * rate limit is shared with queries, so fewer, bigger requests leave more room
 * for searching. Only an unusually long report needs more than one.
 */
const CLOUD_BATCH = { values: MAX_EMBED_VALUES, chars: MAX_EMBED_CHARS };

/**
 * Cloud vectors for questions and passages, embedded as what they are. The
 * vector key says so, since vectors embedded without a task don't match.
 */
const cloudQuery: Embedder = (values) => embedViaApi(values, { task: "query" });
const cloudPassages: Embedder = (values) =>
  embedViaApi(values, { task: "passage" });

/**
 * A vector key has three parts: the file, the model, and a fingerprint of the
 * chunks. Keys from before the model and fingerprint were both in it can never
 * be asked for again.
 */
function isStaleKey(key: string): boolean {
  return isRetiredDocumentKey(key) || key.split("|").length !== 3;
}

// Creating these costs nothing. The IndexedDB connection and the model download
// only happen once someone turns semantic search on. Where IndexedDB won't
// work, vectors are kept in memory and simply made again on the next visit.
const store = withFallback(
  createIndexedDbVectorStore({ isStale: isStaleKey }),
  createMemoryVectorStore(),
);
const local = createLocalEmbedder();

/**
 * Where passages get embedded: in this browser with the small local model, or
 * by the AI provider.
 */
type Engine = "device" | "cloud";

type Semantic =
  | { status: "off" }
  | { status: "preparing"; progress: string | null }
  | { status: "ready"; engine: Engine; key: string }
  | { status: "error"; message: string };

/**
 * Vectors from different models can't be compared, so the model is part of the
 * key: switching between device and cloud, or changing the cloud model, never
 * mixes them up. The chunk fingerprint means a change to how reports are read
 * or split makes new vectors instead of reusing ones for different text.
 */
function vectorKey(
  documentId: string,
  model: string,
  chunks: readonly Chunk[],
): string {
  return `${documentId}|${model}|${indexFingerprint(chunks)}`;
}

function describeProgress(progress: LocalProgress): string {
  if (progress.stage === "download") {
    const total = Math.max(1, Math.round(progress.total / MB));
    return `Downloading the model, ${Math.round(progress.loaded / MB)} of ${total} MB`;
  }
  return readingProgress(progress.done, progress.total);
}

function readingProgress(done: number, total: number): string {
  return `Reading passages, ${done} of ${total}`;
}

function semanticFailure(cause: unknown, engine: Engine): string {
  if (cause instanceof AiUnavailableError) {
    return "Cloud AI is not configured. Semantic search on this device still works.";
  }
  return failureMessage(
    cause,
    engine === "device"
      ? "The on-device model could not load. Check your connection and try again."
      : "Could not prepare semantic search for this report.",
  );
}

/**
 * Search for one document. Keywords and section routing work straight away;
 * semantic search joins in only after the reader turns it on, because embedding
 * a report costs a model download or a trip to the provider.
 */
export function useDocumentSearch(
  documentId: string,
  chunks: readonly Chunk[] | null,
  cloudModel: string | null,
) {
  const [semantic, setSemantic] = useState<Semantic>({ status: "off" });
  const ready = semantic.status === "ready" ? semantic : null;
  const engine = ready?.engine ?? null;
  const key = ready?.key ?? null;

  const search = useMemo((): Search | null => {
    if (!chunks) return null;

    const strategies = [lexicalStrategy(chunks), sectionStrategy(chunks)];
    if (engine && key) {
      strategies.push(
        denseStrategy({
          store,
          documentId: key,
          embedQuery: engine === "device" ? local.query : cloudQuery,
          closeScore:
            engine === "device"
              ? local.model.closeScore
              : cloudModel
                ? cloudCloseScore(cloudModel)
                : undefined,
        }),
      );
    }
    return hybridSearch(strategies);
  }, [chunks, engine, key, cloudModel]);

  async function enableSemantic(next: Engine) {
    if (!chunks) return;
    if (next === "cloud" && !cloudModel) return;
    setSemantic({ status: "preparing", progress: null });

    const progress = (text: string) =>
      setSemantic({ status: "preparing", progress: text });

    try {
      const key = vectorKey(
        documentId,
        next === "device"
          ? `local:${local.model.key}`
          : `cloud:${cloudModel}:tasks`,
        chunks,
      );
      if (!(await store.has(key))) {
        await indexDocument({
          store,
          documentId: key,
          chunks,
          embed:
            next === "device"
              ? (values) =>
                  local.passages(values, (step) =>
                    progress(describeProgress(step)),
                  )
              : batched(cloudPassages, CLOUD_BATCH, (done, total) =>
                  progress(readingProgress(done, total)),
                ),
        });
      }
      setSemantic({ status: "ready", engine: next, key });
    } catch (cause) {
      setSemantic({ status: "error", message: semanticFailure(cause, next) });
    }
  }

  return { search, semantic, enableSemantic };
}

export function SearchPanel({
  search,
  semantic,
  cloudAvailable,
  onEnableSemantic,
  onPick,
  unreadable = false,
}: {
  /** Null until the report's text has been read and indexed. */
  search: Search | null;
  semantic: Semantic;
  cloudAvailable: boolean;
  onEnableSemantic: (engine: Engine) => void;
  /** Opens the page a result is on and marks the passage there. */
  onPick: (chunk: Chunk, query: string) => void;
  /** The report's text could not be read, so there is nothing to search. */
  unreadable?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{
    search: Search | null;
    hits: RetrievalHit[];
  }>({ search: null, hits: [] });
  const latest = useRef(0);
  const pause = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const pauseMs =
    semantic.status === "ready" ? SEMANTIC_PAUSE_MS[semantic.engine] : 0;

  useEffect(() => () => clearTimeout(pause.current), []);

  // A slash jumps to the search box from anywhere in the viewer, unless the
  // reader is already typing somewhere. It stays inside the viewer so a single
  // key never fires from the rest of the site (WCAG 2.1.4).
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey) return;
      const target = event.target as HTMLElement | null;
      if (!target?.closest("[data-viewer]")) return;
      if (target.closest("input, textarea, select, [contenteditable]")) return;
      event.preventDefault();
      inputRef.current?.focus();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  // Hits are tied to the search that found them. When semantic search switches
  // on, the old keyword hits go away instead of lingering under the new mode.
  const hits = results.search === search ? results.hits : [];
  // Semantic search always finds something nearest. When none of it is a close
  // match, the results stay, but the reader is told how loose they are.
  const loose = hits.length > 0 && !hits.some((hit) => hit.close);
  const searching = query.trim().length > 0;
  // A short line for screen readers. The results themselves are not read out,
  // only how many there are.
  const count = !searching
    ? ""
    : hits.length === 0
      ? "Nothing in this report matches that."
      : loose
        ? `No close match, ${hits.length} possibly related passage${hits.length === 1 ? "" : "s"}`
        : `${hits.length} result${hits.length === 1 ? "" : "s"}`;

  /** Up and down arrows walk from the box through the results and back. */
  function moveThroughResults(event: React.KeyboardEvent, from: number) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const buttons = Array.from(
      resultsRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? [],
    );
    if (buttons.length === 0) return;
    event.preventDefault();
    const next = from + (event.key === "ArrowDown" ? 1 : -1);
    if (next < 0) inputRef.current?.focus();
    else buttons[Math.min(next, buttons.length - 1)]?.focus();
  }

  /**
   * Keyword search runs on every keystroke. Semantic search waits for a short
   * pause, since each one embeds the query. The ticket makes sure a slow answer
   * to an old query never replaces the answer to a newer one.
   */
  function run(next: string) {
    setQuery(next);
    clearTimeout(pause.current);
    const ticket = (latest.current += 1);

    if (!search || next.trim().length === 0) {
      setResults({ search, hits: [] });
      return;
    }

    const go = () =>
      search(next, MAX_RESULTS).then(
        (found) => {
          if (latest.current === ticket) setResults({ search, hits: found });
        },
        () => {
          if (latest.current === ticket) setResults({ search, hits: [] });
        },
      );

    if (pauseMs > 0) pause.current = setTimeout(go, pauseMs);
    else void go();
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="group/search paper-field flex items-center gap-2.5 py-2 pr-2 pl-3">
        <SearchIcon className="text-muted-foreground group-focus-within/search:text-foreground size-4 shrink-0 transition-[color,rotate,scale] duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-focus-within/search:scale-110 group-focus-within/search:-rotate-12" />
        <input
          ref={inputRef}
          type="search"
          value={query}
          disabled={!search}
          onChange={(event) => run(event.target.value)}
          onKeyDown={(event) => moveThroughResults(event, -1)}
          placeholder={
            search
              ? "Search this report"
              : unreadable
                ? "This report's text could not be read"
                : "Reading the report text..."
          }
          aria-label="Search this report"
          className="placeholder:text-muted-foreground w-full bg-transparent text-sm outline-none disabled:cursor-not-allowed"
        />
        <kbd
          className="key-cap shrink-0 transition-opacity group-focus-within/search:opacity-0"
          aria-hidden
        >
          /
        </kbd>
      </div>

      {search ? (
        <SemanticToggle
          semantic={semantic}
          cloudAvailable={cloudAvailable}
          onEnable={onEnableSemantic}
        />
      ) : null}

      {search ? (
        <p role="status" className="sr-only">
          {count}
        </p>
      ) : null}

      {searching ? (
        <div
          ref={resultsRef}
          role="region"
          aria-label="Search results"
          className="paper-card flex max-h-72 flex-col overflow-y-auto p-1.5"
        >
          {hits.length === 0 ? (
            <p className="text-muted-foreground px-2.5 py-2 text-sm">
              Nothing in this report matches that.
            </p>
          ) : null}
          {loose ? (
            <p className="text-muted-foreground px-2.5 pt-1.5 pb-1 text-xs text-pretty">
              No close match in this report. These passages might be related.
            </p>
          ) : null}
          {hits.map(({ chunk }, index) => (
            <button
              key={chunk.id}
              type="button"
              onClick={() => onPick(chunk, query)}
              onKeyDown={(event) => moveThroughResults(event, index)}
              className={cn(
                "group/item hover:bg-foreground/[0.04] focus-visible:ring-ring/70 flex flex-col gap-1 rounded-[9px] px-2.5 py-2 text-left outline-none focus-visible:ring-2",
                RISE_IN,
              )}
              style={cascade(index)}
            >
              <span className="eyebrow flex items-center gap-2">
                <span className="text-foreground">
                  {chunk.endPage > chunk.page
                    ? `Pages ${chunk.page} to ${chunk.endPage}`
                    : `Page ${chunk.page}`}
                </span>
                {chunk.headings.length > 0 ? (
                  <span className="truncate">{chunk.headings.at(-1)}</span>
                ) : null}
                <ArrowRight
                  aria-hidden
                  className={cn("ml-auto", HOVER_ARROW)}
                />
              </span>
              <span className="text-sm leading-relaxed">
                {snippet(chunk.text, query)}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function SemanticToggle({
  semantic,
  cloudAvailable,
  onEnable,
}: {
  semantic: Semantic;
  cloudAvailable: boolean;
  onEnable: (engine: Engine) => void;
}) {
  const on = semantic.status === "ready";
  const preparing = semantic.status === "preparing";
  const download = `${local.model.downloadMb} MB`;

  // One short word or two beside the switch. The longer explanation is there
  // for screen readers and on hover.
  const detail = on
    ? semantic.engine === "device"
      ? "On this device"
      : "Using the AI provider"
    : preparing
      ? (semantic.progress ?? "Starting")
      : download;
  const about = `Matches what you mean, not just the words. A one time ${download} download that stays on this device.`;

  return (
    <div className="flex flex-col gap-1 px-1">
      <div className="text-muted-foreground flex items-center gap-2 text-xs">
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-busy={preparing}
          aria-describedby="semantic-about"
          title={about}
          disabled={on || preparing}
          onClick={() => onEnable("device")}
          className="group/switch focus-visible:ring-ring/70 flex shrink-0 items-center gap-2 rounded-sm outline-none focus-visible:ring-2 disabled:cursor-default"
        >
          <span
            aria-hidden
            className={cn(
              "relative h-3.5 w-6 rounded-full transition-colors duration-150",
              on ? "bg-success" : "bg-foreground/20",
              !on && !preparing && "group-hover/switch:bg-foreground/30",
            )}
          >
            <span
              className={cn(
                "bg-card absolute top-0.5 left-0.5 size-2.5 rounded-full transition-transform duration-150",
                on && "translate-x-2.5",
              )}
            />
          </span>
          <span className="text-foreground">Search by meaning</span>
        </button>
        <span id="semantic-about" className="sr-only">
          {about}
        </span>
        <span
          className="truncate"
          role={preparing ? "status" : undefined}
          aria-live={preparing ? "polite" : undefined}
        >
          {detail}
        </span>
        {!on && !preparing && cloudAvailable ? (
          <button
            type="button"
            onClick={() => onEnable("cloud")}
            className="hover:text-foreground decoration-foreground/30 ml-auto shrink-0 underline underline-offset-2 transition-colors"
          >
            Use AI provider
          </button>
        ) : null}
      </div>
      {semantic.status === "error" ? (
        <p className="text-destructive text-xs" role="alert">
          {semantic.message}
        </p>
      ) : null}
    </div>
  );
}
