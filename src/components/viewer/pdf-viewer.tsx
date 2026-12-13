"use client";

import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
  ScanText,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/TextLayer.css";
import "react-pdf/dist/Page/AnnotationLayer.css";

import { Button } from "@/components/ui/button";
import type { ExtractedDocument, OcrProgress } from "@/lib/pdf";
import { cn, pageList, prefersReducedMotion } from "@/lib/utils";

import { linesToMark } from "./search-highlight";
import { usePdfExtraction, type Extraction } from "./use-pdf-extraction";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

const MIN_SCALE = 0.6;
const MAX_SCALE = 2.4;
const STEP = 0.2;
const DEFAULT_SCALE = 1.1;
/** How far, in pixels, a new page slides in from when you turn to it. */
const PAGE_SHIFT = 18;

const HIT = "search-hit";

/**
 * A search result to show on the page: the passage that was found and the
 * words that were typed. `id` changes on every pick, so picking the same
 * result again scrolls to it again.
 */
export interface SearchFocus {
  id: number;
  page: number;
  passage: string;
  query: string;
}

/**
 * Marks the lines of the passage on the rendered page and scrolls the first
 * one into the middle of the view. Returns false when the text layer is not
 * drawn yet, so the caller can try again once it is.
 */
function showFocus(sheet: HTMLElement | null, focus: SearchFocus | null) {
  if (!sheet) return false;
  for (const old of sheet.querySelectorAll(`.${HIT}`)) {
    old.classList.remove(HIT);
  }
  if (!focus) return true;

  const lines = Array.from(
    sheet.querySelectorAll<HTMLElement>(".textLayer span:not(:has(span))"),
  );
  if (lines.length === 0) return false;

  const marked = linesToMark(
    lines.map((line) => line.textContent ?? ""),
    focus.passage,
    focus.query,
  ).flatMap((index) => lines[index] ?? []);
  for (const line of marked) line.classList.add(HIT);

  marked[0]?.scrollIntoView({
    block: "center",
    inline: "nearest",
    behavior: prefersReducedMotion() ? "auto" : "smooth",
  });
  return true;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function PdfViewer({
  file,
  className,
  page: requestedPage,
  onPageChange,
  onExtracted,
  onUnreadable,
  focus,
}: {
  file: string;
  className?: string;
  /**
   * Controlled from outside, so search results, citations and lab rows can all
   * jump to a page.
   */
  page: number;
  onPageChange: (page: number) => void;
  onExtracted: (document: ExtractedDocument) => void;
  /** The file, or the text inside it, could not be read. */
  onUnreadable?: () => void;
  /** The search result picked last, marked on its page until another is. */
  focus: SearchFocus | null;
}) {
  const [numPages, setNumPages] = useState(0);
  const [scale, setScale] = useState(DEFAULT_SCALE);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const { extraction, readText, recognise } = usePdfExtraction(onExtracted);

  const unreadable = status === "error" || extraction.status === "error";
  useEffect(() => {
    if (unreadable) onUnreadable?.();
  }, [unreadable, onUnreadable]);

  const sheetRef = useRef<HTMLDivElement>(null);
  const shownPage = useRef(requestedPage);

  const busy = status !== "ready";
  const last = numPages || 1;
  const page = clamp(requestedPage, 1, last);

  // Turning a page slides the new one in from the side you're heading
  // toward. It animates the sheet that's already there, so the canvas is
  // never torn down and there's no blank flash.
  useEffect(() => {
    const from = shownPage.current;
    shownPage.current = page;
    const sheet = sheetRef.current;
    if (!sheet || from === page || prefersReducedMotion()) return;
    const shift = page > from ? PAGE_SHIFT : -PAGE_SHIFT;
    sheet.animate(
      [
        { opacity: 0.35, transform: `translateX(${shift}px)` },
        { opacity: 1, transform: "translateX(0)" },
      ],
      { duration: 320, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
  }, [page]);

  const goToPage = (next: number) => onPageChange(clamp(next, 1, last));
  const zoom = (delta: number) =>
    setScale((current) =>
      clamp(Math.round((current + delta) * 100) / 100, MIN_SCALE, MAX_SCALE),
    );

  const shownFocus = focus && focus.page === page ? focus : null;
  const focusRef = useRef(shownFocus);

  // When the result is on the page already showing, the text layer is not
  // drawn again, so mark it straight away. On another page it is marked once
  // that page's text layer is drawn.
  useEffect(() => {
    focusRef.current = shownFocus;
    showFocus(sheetRef.current, shownFocus);
  }, [shownFocus]);

  // Stable, because react-pdf redraws the text layer whenever this changes.
  const onTextLayer = useCallback(() => {
    showFocus(sheetRef.current, focusRef.current);
  }, []);

  const shortcuts: Record<string, () => void> = {
    ArrowRight: () => goToPage(page + 1),
    PageDown: () => goToPage(page + 1),
    ArrowLeft: () => goToPage(page - 1),
    PageUp: () => goToPage(page - 1),
    Home: () => goToPage(1),
    End: () => goToPage(last),
    "+": () => zoom(STEP),
    "=": () => zoom(STEP),
    "-": () => zoom(-STEP),
  };

  return (
    <div className={cn("paper-card flex flex-col overflow-hidden", className)}>
      <div className="slab flex items-center justify-between gap-3 rounded-none px-2.5 py-2 shadow-none">
        <div className="flex items-center gap-1">
          <ToolbarButton
            label="Previous page"
            disabled={busy || page <= 1}
            onClick={() => goToPage(page - 1)}
          >
            <ChevronLeft />
          </ToolbarButton>
          <span
            className="slab-well text-foreground min-w-20 px-2 py-1 text-center font-mono text-xs tabular-nums"
            aria-live="polite"
          >
            {status === "ready" ? (
              <span
                key={page}
                className="motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-90 inline-block motion-safe:duration-300"
              >
                {page} / {numPages}
              </span>
            ) : (
              "–"
            )}
          </span>
          <ToolbarButton
            label="Next page"
            disabled={busy || page >= numPages}
            onClick={() => goToPage(page + 1)}
          >
            <ChevronRight />
          </ToolbarButton>
        </div>

        <div className="flex items-center gap-1">
          <ToolbarButton
            label="Zoom out"
            disabled={busy || scale <= MIN_SCALE}
            onClick={() => zoom(-STEP)}
          >
            <Minus />
          </ToolbarButton>
          <span className="slab-well text-foreground w-12 py-1 text-center font-mono text-xs tabular-nums">
            {Math.round(scale * 100)}%
          </span>
          <ToolbarButton
            label="Zoom in"
            disabled={busy || scale >= MAX_SCALE}
            onClick={() => zoom(STEP)}
          >
            <Plus />
          </ToolbarButton>
          <ToolbarButton
            label="Reset zoom"
            disabled={busy || scale === DEFAULT_SCALE}
            onClick={() => setScale(DEFAULT_SCALE)}
          >
            <RotateCcw />
          </ToolbarButton>
        </div>
      </div>

      <OcrBanner
        extraction={extraction}
        total={numPages}
        onRead={(scanned) => void recognise(scanned)}
      />

      <div
        role="region"
        aria-label={
          status === "ready"
            ? `Document, page ${page} of ${numPages}`
            : "Document"
        }
        tabIndex={0}
        onKeyDown={(event) => {
          const action = shortcuts[event.key];
          if (!action) return;
          // A page wider than the view (zoomed in, or on a phone) needs the
          // left and right arrows to scroll it sideways, so they only turn
          // pages when the whole width already fits.
          const region = event.currentTarget;
          if (
            (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
            region.scrollWidth > region.clientWidth
          ) {
            return;
          }
          event.preventDefault();
          action();
        }}
        className="bg-foreground/[0.03] focus-visible:ring-ring/70 flex flex-1 justify-center overflow-auto p-6 outline-none focus-visible:ring-2 focus-visible:ring-inset sm:p-10"
      >
        <Document
          file={file}
          // The viewer shows its own loading and error messages below.
          suspense={false}
          onLoadSuccess={(pdf) => {
            setNumPages(pdf.numPages);
            setStatus("ready");
            void readText(pdf);
          }}
          onLoadError={() => setStatus("error")}
          loading={<ViewerMessage>Loading document...</ViewerMessage>}
          error={
            <ViewerMessage role="alert">
              This file could not be opened. It may be corrupt or not a PDF.
            </ViewerMessage>
          }
          className="h-max"
        >
          <div ref={sheetRef}>
            <Page
              pageNumber={page}
              scale={scale}
              renderAnnotationLayer={false}
              onRenderTextLayerSuccess={onTextLayer}
              loading={<ViewerMessage>Rendering page...</ViewerMessage>}
              className="shadow-sheet overflow-hidden rounded-[3px]"
            />
          </div>
        </Document>
      </div>
    </div>
  );
}

function ToolbarButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="rounded-[7px]"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

function ocrProgressLabel(progress: OcrProgress | null): string {
  if (!progress || progress.stage === "loading") {
    return "Loading text recognition...";
  }
  const percent = Math.round(progress.progress * 100);
  return `Reading page ${progress.page} (${progress.index + 1} of ${progress.total}), ${percent}%`;
}

function OcrBanner({
  extraction,
  total,
  onRead,
}: {
  extraction: Extraction;
  total: number;
  onRead: (scanned: number[]) => void;
}) {
  const shell =
    "bg-hl-green/25 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-foreground/10 px-4 py-2.5 text-xs";

  if (extraction.status === "ocr") {
    return (
      <div className={shell} role="status" aria-live="polite">
        <Loader2 className="text-muted-foreground size-3.5 motion-safe:animate-spin" />
        <span className="text-muted-foreground">
          {ocrProgressLabel(extraction.progress)}
        </span>
      </div>
    );
  }

  if (extraction.status === "ready" && extraction.recognised.length > 0) {
    return (
      <div className={cn(shell, "text-muted-foreground")} role="status">
        <ScanText className="size-3.5" />
        Text on {pageList(extraction.recognised)} was read from the image on
        this device. OCR can misread, so check any value against the page.
      </div>
    );
  }

  const scanned =
    extraction.status === "ready" || extraction.status === "ocr-error"
      ? extraction.scanned
      : [];
  if (scanned.length === 0) return null;

  return (
    <div className={shell}>
      <ScanText className="text-muted-foreground size-3.5 shrink-0" />
      <span className="text-foreground font-medium">
        {scanned.length === total
          ? "This PDF is a scanned image, so it has no text to read yet."
          : `${pageList(scanned)} ${scanned.length === 1 ? "is a scanned image" : "are scanned images"}.`}
      </span>
      <Button
        size="xs"
        className="home-cta rounded-[6px] px-2.5"
        onClick={() => onRead(scanned)}
      >
        Read the text on this device
      </Button>
      <span className="text-muted-foreground">
        Downloads a text recognition model once. The pages never leave your
        device.
      </span>
      {extraction.status === "ocr-error" ? (
        <span className="text-destructive" role="alert">
          Text recognition could not finish. Check your connection and try
          again.
        </span>
      ) : null}
    </div>
  );
}

function ViewerMessage({
  children,
  role = "status",
}: {
  children: ReactNode;
  role?: "status" | "alert";
}) {
  return (
    <p
      role={role}
      className="bg-card text-muted-foreground shimmer shadow-sheet rounded-[3px] px-16 py-24 text-center font-mono text-xs tracking-[0.06em] uppercase"
    >
      {children}
    </p>
  );
}
