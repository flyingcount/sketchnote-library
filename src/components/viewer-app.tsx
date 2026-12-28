"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Contrast,
  Download,
  Info,
  Maximize,
  MoveHorizontal,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { OfflineIndicator } from "./offline-indicator";
import { MetadataFields, valuesFrom, type MetadataValues } from "./metadata-form";
import { openPdf, pdfPageSize, renderPdfPage } from "@/lib/pdf";
import { getStore } from "@/lib/storage";
import { tagCounts } from "@/lib/library";
import {
  clampPage,
  fitScale,
  isTap,
  swipePageTurn,
  tapZone,
  viewerKeyAction,
  zoomIn,
  zoomOut,
  type ZoomMode,
} from "@/lib/viewer";
import type { Sketchnote } from "@/lib/types";

const BOOST_KEY = "sketchnote-library:paper-boost";

interface PageSource {
  kind: "pdf" | "image";
  pageCount: number;
  doc?: PDFDocumentProxy;
  imageUrl?: string;
  imageSize?: { width: number; height: number };
}

function loadImageSize(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error("Could not read this image"));
    img.src = url;
  });
}

export function ViewerApp() {
  const params = useSearchParams();
  const router = useRouter();
  const id = params.get("id") ?? "";

  const [note, setNote] = useState<Sketchnote | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [errorText, setErrorText] = useState("");
  const [source, setSource] = useState<PageSource | null>(null);
  const [fileBlob, setFileBlob] = useState<Blob | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState({ width: 1, height: 1 });
  const [zoomMode, setZoomMode] = useState<ZoomMode>("fit-page");
  const [customZoom, setCustomZoom] = useState(1);
  const [container, setContainer] = useState({ width: 0, height: 0 });
  const [boost, setBoost] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [draft, setDraft] = useState<MetadataValues | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [suggestions, setSuggestions] = useState<string[]>([]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ x: number; y: number; t: number; moved: boolean } | null>(null);

  // Load the sketchnote and its file from IndexedDB.
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    let doc: PDFDocumentProxy | null = null;
    (async () => {
      if (!id) {
        setStatus("missing");
        return;
      }
      try {
        const store = getStore();
        const found = await store.get(id);
        if (!active) return;
        if (!found) {
          setStatus("missing");
          return;
        }
        setNote(found);
        setDraft(valuesFrom(found));
        const blob = await store.getFile(id);
        if (!active) return;
        if (!blob) {
          setStatus("error");
          setErrorText("The file for this sketchnote is missing on this device.");
          return;
        }
        setFileBlob(blob);
        if (found.kind === "pdf") {
          doc = await openPdf(await blob.arrayBuffer());
          if (!active) {
            void doc.loadingTask.destroy();
            return;
          }
          setSource({ kind: "pdf", pageCount: doc.numPages, doc });
        } else {
          objectUrl = URL.createObjectURL(blob);
          const size = await loadImageSize(objectUrl);
          if (!active) return;
          setSource({ kind: "image", pageCount: 1, imageUrl: objectUrl, imageSize: size });
          setPageSize(size);
        }
        setStatus("ready");
        store.list().then((all) => active && setSuggestions(tagCounts(all).map((t) => t.tag))).catch(() => undefined);
      } catch (err) {
        if (!active) return;
        setStatus("error");
        setErrorText(err instanceof Error ? err.message : "Could not open this sketchnote.");
      }
    })();
    try {
      // Preference lives in localStorage, readable only after mount.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (window.localStorage.getItem(BOOST_KEY) === "1") setBoost(true);
    } catch {
      // optional
    }
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      if (doc) void doc.loadingTask.destroy();
    };
  }, [id]);

  // Track the available viewing area.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => setContainer({ width: el.clientWidth, height: el.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [status]);

  // Page size for the current page.
  useEffect(() => {
    if (!source) return;
    let active = true;
    if (source.kind === "pdf" && source.doc) {
      pdfPageSize(source.doc, page).then((size) => active && setPageSize(size)).catch(() => undefined);
    }
    return () => {
      active = false;
    };
  }, [source, page]);

  const scale =
    zoomMode === "custom"
      ? customZoom
      : container.width > 0
        ? fitScale(zoomMode, pageSize, container)
        : 1;

  // Render the PDF page.
  useEffect(() => {
    if (!source || source.kind !== "pdf" || !source.doc || container.width === 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let cancelRender: (() => void) | null = null;
    renderPdfPage(source.doc, page, canvas, scale)
      .then((render) => {
        if (cancelled) {
          render.cancel();
          return;
        }
        cancelRender = render.cancel;
        return render.done;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      cancelRender?.();
    };
  }, [source, page, scale, container.width]);

  const pageCount = source?.pageCount ?? note?.pageCount ?? 1;

  const goTo = useCallback(
    (next: number) => {
      setPage(clampPage(next, pageCount));
      scrollRef.current?.scrollTo({ top: 0, left: 0 });
    },
    [pageCount],
  );

  const currentScale = useCallback(() => scale, [scale]);

  const applyZoom = (next: number) => {
    setCustomZoom(next);
    setZoomMode("custom");
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const action = viewerKeyAction(e.key);
      if (!action) return;
      e.preventDefault();
      if (action === "next") goTo(page + 1);
      if (action === "prev") goTo(page - 1);
      if (action === "first") goTo(1);
      if (action === "last") goTo(pageCount);
      if (action === "zoom-in") applyZoom(zoomIn(currentScale()));
      if (action === "zoom-out") applyZoom(zoomOut(currentScale()));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goTo, page, pageCount, currentScale]);

  const toggleBoost = () => {
    setBoost((v) => {
      try {
        window.localStorage.setItem(BOOST_KEY, v ? "0" : "1");
      } catch {
        // optional
      }
      return !v;
    });
  };

  const downloadOriginal = () => {
    if (!fileBlob || !note) return;
    const url = URL.createObjectURL(fileBlob);
    const a = document.createElement("a");
    a.href = url;
    a.download = note.fileName || note.title;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const saveDetails = async () => {
    if (!note || !draft) return;
    setSaveState("saving");
    try {
      const updated = await getStore().update(note.id, draft);
      setNote(updated);
      setDraft(valuesFrom(updated));
      setSaveState("saved");
      setTimeout(() => setSaveState("idle"), 2000);
    } catch {
      setSaveState("error");
    }
  };

  const onPointerDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) gesture.current = { x: e.clientX, y: e.clientY, t: Date.now(), moved: false };
    else if (gesture.current) gesture.current.moved = true; // pinch or multi-touch: don't treat as swipe
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const start = pointers.current.get(e.pointerId);
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (!start || !g || g.moved) {
      if (pointers.current.size === 0) gesture.current = null;
      return;
    }
    gesture.current = null;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    const swipe = swipePageTurn(dx, dy);
    if (swipe && pageCount > 1) {
      goTo(swipe === "next" ? page + 1 : page - 1);
      return;
    }
    if (isTap(dx, dy, Date.now() - g.t) && pageCount > 1 && e.pointerType !== "mouse") {
      const rect = scrollRef.current?.getBoundingClientRect();
      if (!rect) return;
      const zone = tapZone(e.clientX - rect.left, rect.width);
      if (zone) goTo(zone === "next" ? page + 1 : page - 1);
    }
  };

  const toolButton =
    "tap flex items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-medium text-[#f7f2e7] hover:bg-header-soft disabled:opacity-40";

  if (status === "missing" || status === "error") {
    return (
      <div className="min-h-dvh">
        <header className="bg-header px-4 py-3 text-[#f7f2e7]">
          <Link href="/" className="tap inline-flex items-center gap-2 rounded-lg px-2">
            <ArrowLeft aria-hidden className="h-5 w-5" /> Library
          </Link>
        </header>
        <main className="mx-auto max-w-lg px-6 py-16 text-center">
          <h1 className="text-xl font-semibold">{status === "missing" ? "Sketchnote not found" : "Could not open this sketchnote"}</h1>
          <p className="mt-2 text-ink-soft">
            {status === "missing"
              ? "It may have been deleted, or it lives on another device. Sketchnotes are stored on the device where they were added."
              : errorText}
          </p>
          <Link href="/" className="tap mt-6 inline-flex items-center rounded-xl bg-accent px-5 font-semibold text-white">
            Back to library
          </Link>
        </main>
      </div>
    );
  }

  const displayWidth = Math.max(1, Math.floor(pageSize.width * scale));
  const displayHeight = Math.max(1, Math.floor(pageSize.height * scale));

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <header className="z-30 bg-header text-[#f7f2e7] pt-[env(safe-area-inset-top)]">
        <div className="flex flex-wrap items-center gap-1 px-2 py-2 sm:gap-2 sm:px-4">
          <button type="button" className={toolButton} onClick={() => router.push("/")} aria-label="Back to library">
            <ArrowLeft aria-hidden className="h-5 w-5" />
            <span className="hidden sm:inline">Library</span>
          </button>
          <h1 className="min-w-0 flex-1 truncate px-1 text-base font-semibold sm:text-lg" data-testid="viewer-title">
            {note?.title ?? "Opening…"}
          </h1>
          <OfflineIndicator />
          <button
            type="button"
            className={`${toolButton} ${boost ? "bg-accent hover:bg-accent-dark" : ""}`}
            aria-pressed={boost}
            onClick={toggleBoost}
            data-testid="paper-boost"
            title="Brighten dull paper scans without changing the file"
          >
            <Contrast aria-hidden className="h-5 w-5" />
            <span className="hidden md:inline">Paper boost</span>
          </button>
          <button
            type="button"
            className={`${toolButton} ${panelOpen ? "bg-header-soft" : ""}`}
            aria-pressed={panelOpen}
            aria-controls="details-panel"
            onClick={() => setPanelOpen((v) => !v)}
            data-testid="details-toggle"
          >
            <Info aria-hidden className="h-5 w-5" />
            <span className="hidden md:inline">Details</span>
          </button>
          <button type="button" className={toolButton} onClick={downloadOriginal} aria-label="Download original file">
            <Download aria-hidden className="h-5 w-5" />
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            ref={scrollRef}
            className="min-h-0 flex-1 overflow-auto bg-[#e6dcc8] touch-pan-x touch-pan-y"
            onPointerDown={onPointerDown}
            onPointerUp={onPointerUp}
            onPointerCancel={(e) => {
              pointers.current.delete(e.pointerId);
              gesture.current = null;
            }}
            data-testid="viewer-stage"
          >
            {status === "loading" ? (
              <p className="p-8 text-center text-ink-soft">Opening sketchnote…</p>
            ) : (
              <div className="flex min-h-full min-w-full items-center justify-center p-4" style={{ width: "max-content" }}>
                {source?.kind === "pdf" ? (
                  <canvas
                    ref={canvasRef}
                    className={`block bg-white shadow-lg ${boost ? "paper-boost" : ""}`}
                    style={{ width: displayWidth, height: displayHeight }}
                    aria-label={`${note?.title ?? "Sketchnote"}, page ${page} of ${pageCount}`}
                    data-testid="pdf-canvas"
                  />
                ) : source?.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={source.imageUrl}
                    alt={`${note?.title ?? "Sketchnote"}`}
                    draggable={false}
                    className={`block bg-white shadow-lg ${boost ? "paper-boost" : ""}`}
                    style={{ width: displayWidth, height: displayHeight }}
                    data-testid="image-page"
                  />
                ) : null}
              </div>
            )}
          </div>

          <div className="z-20 flex flex-wrap items-center justify-center gap-1 border-t border-line bg-card px-2 py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] sm:gap-2">
            <button
              type="button"
              className="tap flex items-center justify-center rounded-xl hover:bg-paper-deep disabled:opacity-40"
              onClick={() => goTo(page - 1)}
              disabled={page <= 1}
              aria-label="Previous page"
              data-testid="prev-page"
            >
              <ChevronLeft aria-hidden className="h-6 w-6" />
            </button>
            <span className="min-w-[6.5rem] text-center text-sm font-medium tabular-nums" aria-live="polite" data-testid="page-indicator">
              Page {page} of {pageCount}
            </span>
            <button
              type="button"
              className="tap flex items-center justify-center rounded-xl hover:bg-paper-deep disabled:opacity-40"
              onClick={() => goTo(page + 1)}
              disabled={page >= pageCount}
              aria-label="Next page"
              data-testid="next-page"
            >
              <ChevronRight aria-hidden className="h-6 w-6" />
            </button>
            <span className="mx-1 hidden h-6 w-px bg-line sm:block" aria-hidden />
            <button
              type="button"
              className="tap flex items-center justify-center rounded-xl hover:bg-paper-deep"
              onClick={() => applyZoom(zoomOut(scale))}
              aria-label="Zoom out"
            >
              <ZoomOut aria-hidden className="h-5 w-5" />
            </button>
            <button
              type="button"
              className="tap min-w-[3.75rem] rounded-xl px-2 text-sm font-medium tabular-nums hover:bg-paper-deep"
              onClick={() => applyZoom(1)}
              aria-label="Zoom to 100%"
              title="Actual size (100%)"
              data-testid="zoom-level"
            >
              {Math.round(scale * 100)}%
            </button>
            <button
              type="button"
              className="tap flex items-center justify-center rounded-xl hover:bg-paper-deep"
              onClick={() => applyZoom(zoomIn(scale))}
              aria-label="Zoom in"
            >
              <ZoomIn aria-hidden className="h-5 w-5" />
            </button>
            <button
              type="button"
              className={`tap flex items-center gap-1 rounded-xl px-2.5 text-sm font-medium hover:bg-paper-deep ${zoomMode === "fit-width" ? "bg-paper-deep" : ""}`}
              aria-pressed={zoomMode === "fit-width"}
              onClick={() => setZoomMode("fit-width")}
              data-testid="fit-width"
            >
              <MoveHorizontal aria-hidden className="h-4 w-4" />
              <span className="hidden sm:inline">Fit width</span>
              <span className="sm:hidden">Width</span>
            </button>
            <button
              type="button"
              className={`tap flex items-center gap-1 rounded-xl px-2.5 text-sm font-medium hover:bg-paper-deep ${zoomMode === "fit-page" ? "bg-paper-deep" : ""}`}
              aria-pressed={zoomMode === "fit-page"}
              onClick={() => setZoomMode("fit-page")}
              data-testid="fit-page"
            >
              <Maximize aria-hidden className="h-4 w-4" />
              <span className="hidden sm:inline">Fit page</span>
              <span className="sm:hidden">Page</span>
            </button>
          </div>
        </div>

        {panelOpen && draft && note && (
          <aside
            id="details-panel"
            className="max-h-[55dvh] shrink-0 overflow-y-auto border-t border-line bg-card p-4 lg:max-h-none lg:w-96 lg:border-l lg:border-t-0"
            aria-label="Sketchnote details"
          >
            <h2 className="mb-3 text-lg font-semibold">Details</h2>
            <MetadataFields values={draft} onChange={setDraft} suggestions={suggestions} idPrefix="viewer" />
            <p className="mt-3 text-xs text-ink-faint">
              {note.kind === "pdf" ? "PDF" : "Image"} · {note.fileName}
            </p>
            <div className="mt-3 flex items-center gap-3">
              <button
                type="button"
                className="tap rounded-xl bg-accent px-5 font-semibold text-white hover:bg-accent-dark disabled:opacity-60"
                onClick={() => void saveDetails()}
                disabled={saveState === "saving"}
                data-testid="save-details"
              >
                {saveState === "saving" ? "Saving…" : "Save details"}
              </button>
              <span role="status" className="text-sm text-ink-soft">
                {saveState === "saved" ? "Saved" : saveState === "error" ? "Could not save" : ""}
              </span>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
