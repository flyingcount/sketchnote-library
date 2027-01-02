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
  Lasso,
  ScanText,
  Scissors,
  SquareDashed,
  Info,
  Maximize,
  MoveHorizontal,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { OfflineIndicator } from "./offline-indicator";
import { OneDriveHeaderControls } from "./onedrive-header-controls";
import { MetadataFields, patchFromValues, valuesFrom, type MetadataValues } from "./metadata-form";
import { emitLibraryChange, onLibrarySyncComplete } from "@/lib/library-events";
import { readBlobArrayBuffer } from "@/lib/blob-bytes";
import { describePdfRenderError, logPdfOpenError } from "@/lib/pdf-errors";
import { openPdf, pdfPageSize, renderPdfPage } from "@/lib/pdf";
import { releaseCanvas } from "@/lib/pdf-canvas";
import { getStore } from "@/lib/storage";
import { metadataDiffers, STALE_EDIT_MESSAGE } from "@/lib/sync-conflict";
import { normalizeTags, tagCounts } from "@/lib/library";
import { suggestTagsFromOcr } from "@/lib/ocr";
import { runOcrOnBlob } from "@/lib/ocr-client";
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
import type { Notebook, Sketchnote } from "@/lib/types";
import { SnipDialog } from "./snip-dialog";
import { captureSnip } from "@/lib/snip-capture";
import {
  boundsOfPoints,
  isUsableRect,
  parsePageParam,
  rectFromPoints,
  type Point,
  type Rect,
  type SnipShape,
} from "@/lib/snip-geometry";
import { defaultIconName } from "@/lib/palette";
import type { PixelBuffer } from "@/lib/snip-cleanup";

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
  const requestedPage = parsePageParam(params.get("page"));

  const [note, setNote] = useState<Sketchnote | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [errorText, setErrorText] = useState("");
  const [source, setSource] = useState<PageSource | null>(null);
  const [fileBlob, setFileBlob] = useState<Blob | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<{ page: number; width: number; height: number } | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [renderNonce, setRenderNonce] = useState(0);
  const [pageBusy, setPageBusy] = useState(false);
  const [zoomMode, setZoomMode] = useState<ZoomMode>("fit-page");
  const [customZoom, setCustomZoom] = useState(1);
  const [container, setContainer] = useState({ width: 0, height: 0 });
  const [boost, setBoost] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [draft, setDraft] = useState<MetadataValues | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [ocrDraft, setOcrDraft] = useState("");
  const [ocrRunning, setOcrRunning] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [snipMode, setSnipMode] = useState(false);
  const [snipShape, setSnipShape] = useState<SnipShape>("rectangle");
  const [selection, setSelection] = useState<Rect | null>(null);
  const [lassoPoints, setLassoPoints] = useState<Point[]>([]);
  const [snipBusy, setSnipBusy] = useState(false);
  const [snipError, setSnipError] = useState<string | null>(null);
  const [pendingSnip, setPendingSnip] = useState<PixelBuffer | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  const noteRef = useRef<Sketchnote | null>(null);
  const draftRef = useRef<MetadataValues | null>(null);
  const ocrDraftRef = useRef("");
  const baselineRef = useRef<Sketchnote | null>(null);
  const viewerWrite = useRef(Promise.resolve());
  const enqueueViewerWrite = (task: () => Promise<void>) => {
    const run = viewerWrite.current.then(task, task);
    viewerWrite.current = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
  const applyDraft = (next: MetadataValues | null) => {
    draftRef.current = next;
    setDraft(next);
  };

  const applyOcrDraft = (next: string) => {
    ocrDraftRef.current = next;
    setOcrDraft(next);
  };

  const rememberBaseline = (next: Sketchnote | null) => {
    baselineRef.current = next;
    noteRef.current = next;
  };

  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const snipDrag = useRef<{ pointerId: number; start: Point; points: Point[] } | null>(null);
  const appliedRequestedPage = useRef(false);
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
        rememberBaseline(found);
        setNote(found);
        applyDraft(valuesFrom(found));
        applyOcrDraft(found.ocrText ?? "");
        const blob = await store.getFile(id);
        if (!active) return;
        if (!blob) {
          setStatus("error");
          setErrorText("The file for this sketchnote is missing on this device.");
          return;
        }
        setFileBlob(blob);
        if (found.kind === "pdf") {
          doc = await openPdf(await readBlobArrayBuffer(blob));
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
          setPageSize({ page: 1, width: size.width, height: size.height });
        }
        if (requestedPage && !appliedRequestedPage.current) {
          appliedRequestedPage.current = true;
          const count = found.kind === "pdf" && doc ? doc.numPages : 1;
          setPage(clampPage(requestedPage, count));
        }
        setStatus("ready");
        store.list().then((all) => active && setSuggestions(tagCounts(all).map((t) => t.tag))).catch(() => undefined);
        store.listNotebooks().then((listed) => active && setNotebooks(listed)).catch(() => undefined);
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
  }, [id, requestedPage]);

  useEffect(() => {
    return onLibrarySyncComplete((detail) => {
      if (!id || (!detail.pulled && detail.importedNoteIds.length === 0)) return;
      void getStore()
        .listNotebooks()
        .then((listed) => setNotebooks(listed))
        .catch(() => undefined);
      void getStore()
        .get(id)
        .then((found) => {
          if (!found) {
            setStatus("missing");
            return;
          }
          const currentNote = baselineRef.current ?? noteRef.current;
          const currentDraft = draftRef.current;
          const saved = currentNote ? valuesFrom(currentNote) : null;
          const metadataDirty =
            Boolean(saved && currentDraft) &&
            (currentDraft!.title !== saved!.title ||
              currentDraft!.date !== saved!.date ||
              currentDraft!.source !== saved!.source ||
              currentDraft!.notes !== saved!.notes ||
              currentDraft!.tags.join(",") !== saved!.tags.join(",") ||
              currentDraft!.notebookId !== saved!.notebookId);
          const ocrDirty = ocrDraftRef.current !== (currentNote?.ocrText ?? "");
          if (!metadataDirty && !ocrDirty) {
            rememberBaseline(found);
            setNote(found);
            applyDraft(valuesFrom(found));
            applyOcrDraft(found.ocrText ?? "");
            return;
          }
          if (!ocrDirty) {
            applyOcrDraft(found.ocrText ?? "");
            setNote((current) => {
              const next = current
                ? {
                    ...current,
                    ocrText: found.ocrText,
                    ocrStatus: found.ocrStatus,
                    ocrUpdatedAt: found.ocrUpdatedAt,
                    suggestedTags: found.suggestedTags,
                  }
                : found;
              noteRef.current = next;
              return next;
            });
            if (baselineRef.current) {
              baselineRef.current = {
                ...baselineRef.current,
                ocrText: found.ocrText,
                ocrStatus: found.ocrStatus,
                ocrUpdatedAt: found.ocrUpdatedAt,
                suggestedTags: found.suggestedTags,
              };
            }
          }
        })
        .catch(() => undefined);
    });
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

  // Page size for the current page. Do not render until this is known: a 1×1
  // placeholder makes Fit page jump to 600% and iPadOS 16 then blanks the canvas.
  useEffect(() => {
    if (!source) return;
    let active = true;
    if (source.kind === "pdf" && source.doc) {
      pdfPageSize(source.doc, page)
        .then((size) => {
          if (!active) return;
          setPageSize({ page, width: size.width, height: size.height });
          setPageError(null);
        })
        .catch((err) => {
          if (!active) return;
          logPdfOpenError("Could not read PDF page size", err);
          setPageError(describePdfRenderError(err));
        });
    }
    return () => {
      active = false;
    };
  }, [source, page, renderNonce]);

  const currentPageSize = pageSize && pageSize.page === page ? pageSize : null;

  const scale =
    zoomMode === "custom"
      ? customZoom
      : currentPageSize && container.width > 0
        ? fitScale(zoomMode, currentPageSize, container)
        : 1;

  // Render the PDF page.
  useEffect(() => {
    if (!source || source.kind !== "pdf" || !source.doc || !currentPageSize || container.width === 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let cancelRender: (() => void) | null = null;
    setPageBusy(true);
    setPageError(null);
    renderPdfPage(source.doc, page, canvas, scale)
      .then((render) => {
        if (cancelled) {
          render.cancel();
          return;
        }
        cancelRender = render.cancel;
        return render.done;
      })
      .then(() => {
        if (!cancelled) setPageBusy(false);
      })
      .catch((err) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : String(err);
        if (/rendering cancelled|canceled|cancelled/i.test(message)) return;
        logPdfOpenError("Could not draw PDF page", err);
        setPageBusy(false);
        setPageError(describePdfRenderError(err));
      });
    return () => {
      cancelled = true;
      cancelRender?.();
      releaseCanvas(canvas);
    };
  }, [source, page, scale, container.width, currentPageSize, renderNonce]);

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
    await enqueueViewerWrite(async () => {
      const draftAtClick = draftRef.current ?? draft;
      const ocrAtClick = ocrDraftRef.current;
      const baselineAtClick = baselineRef.current ?? note;
      setSaveState("saving");
      setSaveError(null);
      try {
        const latest = await getStore().get(note.id);
        if (!latest) throw new Error("This sketchnote is no longer in the library.");
        if (metadataDiffers(baselineAtClick, latest)) {
          throw new Error(STALE_EDIT_MESSAGE);
        }
        const ocrEdited = ocrAtClick !== (baselineAtClick.ocrText ?? "");
        if (ocrEdited && (latest.ocrText ?? "") !== (baselineAtClick.ocrText ?? "")) {
          throw new Error(STALE_EDIT_MESSAGE);
        }
        const patch = patchFromValues(draftAtClick);
        const updated = await getStore().update(
          note.id,
          ocrEdited ? { ...patch, ocrText: ocrAtClick } : patch,
        );
        emitLibraryChange("metadata");
        rememberBaseline(updated);
        setNote(updated);
        applyDraft(valuesFrom(updated));
        applyOcrDraft(updated.ocrText ?? "");
        setSaveState("saved");
        setTimeout(() => setSaveState("idle"), 2000);
      } catch (err) {
        setSaveState("error");
        setSaveError(err instanceof Error ? err.message : "Could not save");
      }
    });
  };

  const runViewerOcr = async () => {
    if (!note || ocrRunning) return;
    setOcrRunning("Reading handwriting…");
    try {
      const store = getStore();
      const blob = await store.getFile(note.id);
      if (!blob) throw new Error("Original scan file could not be loaded.");
      const ocrText = await runOcrOnBlob(blob, note.mimeType, (p) => setOcrRunning(p.status));
      const suggestedTags = suggestTagsFromOcr({
        ocrText,
        title: draft?.title ?? note.title,
        source: draft?.source ?? note.source,
        existingTags: draft?.tags ?? note.tags,
        libraryTags: suggestions,
      });
      const updated = await store.update(note.id, {
        ocrText,
        ocrStatus: "done",
        ocrUpdatedAt: new Date().toISOString(),
        suggestedTags,
      });
      emitLibraryChange("ocr");
      setNote(updated);
      applyOcrDraft(updated.ocrText ?? "");
      if (baselineRef.current) {
        baselineRef.current = { ...baselineRef.current, ocrText: updated.ocrText, ocrStatus: updated.ocrStatus, ocrUpdatedAt: updated.ocrUpdatedAt, suggestedTags: updated.suggestedTags, updatedAt: updated.updatedAt };
      }
    } catch {
      if (note) {
        const updated = await getStore()
          .update(note.id, { ocrStatus: "error", ocrUpdatedAt: new Date().toISOString() })
          .catch(() => note);
        emitLibraryChange("ocr");
        setNote(updated);
        if (baselineRef.current) {
          baselineRef.current = { ...baselineRef.current, ocrStatus: updated.ocrStatus, ocrUpdatedAt: updated.ocrUpdatedAt, updatedAt: updated.updatedAt };
        }
      }
    } finally {
      setOcrRunning(null);
    }
  };

  const acceptSuggestedTag = async (tag: string) => {
    if (!note || !draft) return;
    await enqueueViewerWrite(async () => {
      const draftAtClick = draftRef.current ?? draft;
      const nextTags = normalizeTags([...draftAtClick.tags, tag]);
      applyDraft({ ...draftAtClick, tags: nextTags });
      try {
        const latest = await getStore().get(note.id);
        if (latest && baselineRef.current && metadataDiffers(baselineRef.current, latest)) {
          throw new Error(STALE_EDIT_MESSAGE);
        }
        const nextSuggested = (latest?.suggestedTags ?? baselineRef.current?.suggestedTags ?? []).filter((t) => t !== tag);
        const updated = await getStore().update(note.id, { tags: nextTags, suggestedTags: nextSuggested });
        emitLibraryChange("metadata");
        if (baselineRef.current) {
          baselineRef.current = {
            ...baselineRef.current,
            tags: updated.tags,
            suggestedTags: updated.suggestedTags,
            updatedAt: updated.updatedAt,
          };
        }
        setNote((current) => {
          const next = current
            ? { ...current, tags: updated.tags, suggestedTags: updated.suggestedTags, updatedAt: updated.updatedAt }
            : updated;
          noteRef.current = next;
          return next;
        });
        applyDraft({ ...(draftRef.current ?? draftAtClick), tags: updated.tags });
      } catch {
        // Keep draft updated so user can still save.
      }
    });
  };

  const dismissSuggestedTag = async (tag: string) => {
    if (!note) return;
    await enqueueViewerWrite(async () => {
      try {
        const latest = await getStore().get(note.id);
        if (latest && baselineRef.current && metadataDiffers(baselineRef.current, latest)) {
          throw new Error(STALE_EDIT_MESSAGE);
        }
        const nextSuggested = (latest?.suggestedTags ?? baselineRef.current?.suggestedTags ?? []).filter((t) => t !== tag);
        const updated = await getStore().update(note.id, { suggestedTags: nextSuggested });
        emitLibraryChange("metadata");
        if (baselineRef.current) {
          baselineRef.current = {
            ...baselineRef.current,
            suggestedTags: updated.suggestedTags,
            updatedAt: updated.updatedAt,
          };
        }
        setNote((current) => {
          const next = current
            ? { ...current, suggestedTags: updated.suggestedTags, updatedAt: updated.updatedAt }
            : updated;
          noteRef.current = next;
          return next;
        });
      } catch {
        // Ignore dismiss failure.
      }
    });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (snipMode) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) gesture.current = { x: e.clientX, y: e.clientY, t: Date.now(), moved: false };
    else if (gesture.current) gesture.current.moved = true; // pinch or multi-touch: don't treat as swipe
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (snipMode) return;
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

  const pagePoint = (e: React.PointerEvent): Point | null => {
    const el = pageRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return {
      x: Math.min(rect.width, Math.max(0, e.clientX - rect.left)),
      y: Math.min(rect.height, Math.max(0, e.clientY - rect.top)),
    };
  };

  const onSnipPointerDown = (e: React.PointerEvent) => {
    if (!snipMode || snipBusy || pendingSnip) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const point = pagePoint(e);
    if (!point) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    snipDrag.current = { pointerId: e.pointerId, start: point, points: [point] };
    setSnipError(null);
    setSavedMessage(null);
    if (snipShape === "rectangle") setSelection(null);
    else setLassoPoints([point]);
  };

  const onSnipPointerMove = (e: React.PointerEvent) => {
    const drag = snipDrag.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const point = pagePoint(e);
    if (!point) return;
    e.preventDefault();
    if (snipShape === "rectangle") {
      const el = pageRef.current;
      if (!el) return;
      setSelection(rectFromPoints(drag.start, point, { width: el.clientWidth, height: el.clientHeight }));
    } else {
      const last = drag.points[drag.points.length - 1];
      if (Math.hypot(point.x - last.x, point.y - last.y) >= 2) drag.points.push(point);
      setLassoPoints([...drag.points]);
    }
  };

  const onSnipPointerUp = async (e: React.PointerEvent) => {
    const drag = snipDrag.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    snipDrag.current = null;
    const el = pageRef.current;
    const point = pagePoint(e);
    if (!el || !source) return;
    const displayed = { width: el.clientWidth, height: el.clientHeight };
    let rect: Rect;
    let lasso: Point[] | null = null;
    if (snipShape === "rectangle") {
      rect = rectFromPoints(drag.start, point ?? drag.start, displayed);
    } else {
      if (point) drag.points.push(point);
      lasso = drag.points;
      rect = boundsOfPoints(lasso, displayed);
      setLassoPoints(lasso);
    }
    if (!isUsableRect(rect) || (lasso && lasso.length < 3)) {
      setSelection(null);
      setLassoPoints([]);
      setSnipError("Drag a larger area around the icon you want to snip.");
      return;
    }
    setSelection(rect);
    setSnipBusy(true);
    try {
      const captured = await captureSnip(
        { kind: source.kind, doc: source.doc, imageUrl: source.imageUrl },
        page,
        rect,
        displayed,
        scale,
        lasso,
      );
      setPendingSnip(captured.buffer);
    } catch (err) {
      setSnipError(err instanceof Error ? err.message : "Could not snip this area.");
    } finally {
      setSnipBusy(false);
    }
  };

  const exitSnipMode = () => {
    setSnipMode(false);
    setSelection(null);
    setLassoPoints([]);
    setSnipError(null);
    snipDrag.current = null;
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

  const displayWidth = Math.max(1, Math.floor((currentPageSize?.width ?? 1) * scale));
  const displayHeight = Math.max(1, Math.floor((currentPageSize?.height ?? 1) * scale));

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
          <OneDriveHeaderControls compact />
          <button
            type="button"
            className={`${toolButton} ${snipMode ? "bg-accent hover:bg-accent-dark" : ""}`}
            aria-pressed={snipMode}
            onClick={() => (snipMode ? exitSnipMode() : setSnipMode(true))}
            data-testid="snip-toggle"
            title="Snip a hand-drawn icon from this page"
          >
            <Scissors aria-hidden className="h-5 w-5" />
            <span className="hidden sm:inline">Snip icon</span>
          </button>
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
            className={`min-h-0 flex-1 overflow-auto bg-[#e6dcc8] ${snipMode ? "touch-none" : "touch-pan-x touch-pan-y"}`}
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
                <div
                  ref={pageRef}
                  className={`relative ${snipMode ? "cursor-crosshair touch-none" : ""}`}
                  style={{ width: displayWidth, height: displayHeight }}
                  onPointerDown={onSnipPointerDown}
                  onPointerMove={onSnipPointerMove}
                  onPointerUp={(e) => void onSnipPointerUp(e)}
                  onPointerCancel={() => {
                    snipDrag.current = null;
                  }}
                  data-testid="page-surface"
                >
                {source?.kind === "pdf" ? (
                  <>
                    <canvas
                      ref={canvasRef}
                      className={`block bg-white shadow-lg ${boost ? "paper-boost" : ""}`}
                      style={{ width: displayWidth, height: displayHeight }}
                      aria-label={`${note?.title ?? "Sketchnote"}, page ${page} of ${pageCount}`}
                      data-testid="pdf-canvas"
                    />
                    {pageBusy && !pageError ? (
                      <p
                        className="pointer-events-none absolute inset-x-0 top-3 text-center text-sm text-ink-soft"
                        data-testid="page-drawing"
                      >
                        Drawing page…
                      </p>
                    ) : null}
                    {pageError ? (
                      <div
                        className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-white/95 p-6 text-center"
                        data-testid="page-error"
                      >
                        <p className="text-base font-semibold text-ink">This page could not be drawn</p>
                        <p className="max-w-sm text-sm text-ink-soft">{pageError}.</p>
                        <button
                          type="button"
                          className="tap rounded-xl bg-accent px-5 font-semibold text-white"
                          onClick={() => setRenderNonce((n) => n + 1)}
                          data-testid="page-retry"
                        >
                          Try again
                        </button>
                      </div>
                    ) : null}
                  </>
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
                {snipMode && selection && snipShape === "rectangle" && (
                  <div
                    className="pointer-events-none absolute border-2 border-dashed border-accent bg-accent/10"
                    style={{ left: selection.x, top: selection.y, width: selection.width, height: selection.height }}
                    data-testid="snip-selection"
                  />
                )}
                {snipMode && snipShape === "lasso" && lassoPoints.length > 1 && (
                  <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden data-testid="snip-lasso">
                    <polygon
                      points={lassoPoints.map((pt) => `${pt.x},${pt.y}`).join(" ")}
                      fill="rgba(180, 84, 42, 0.12)"
                      stroke="#b4542a"
                      strokeWidth={2}
                      strokeDasharray="6 4"
                    />
                  </svg>
                )}
                </div>
              </div>
            )}
          </div>

          {snipMode && (
            <div
              className="z-20 flex flex-wrap items-center justify-center gap-2 border-t border-line bg-accent-soft px-3 py-2 text-sm text-ink"
              data-testid="snip-bar"
            >
              <span className="font-medium">Snip mode:</span>
              <span className="text-ink-soft">drag around an icon on the page.</span>
              <div className="flex gap-1" role="group" aria-label="Snip shape">
                <button
                  type="button"
                  aria-pressed={snipShape === "rectangle"}
                  onClick={() => {
                    setSnipShape("rectangle");
                    setLassoPoints([]);
                    setSelection(null);
                  }}
                  className={`tap flex items-center gap-1 rounded-xl px-3 ${snipShape === "rectangle" ? "bg-accent text-white" : "bg-card hover:bg-paper-deep"}`}
                  data-testid="snip-rectangle"
                >
                  <SquareDashed aria-hidden className="h-4 w-4" /> Rectangle
                </button>
                <button
                  type="button"
                  aria-pressed={snipShape === "lasso"}
                  onClick={() => {
                    setSnipShape("lasso");
                    setSelection(null);
                    setLassoPoints([]);
                  }}
                  className={`tap flex items-center gap-1 rounded-xl px-3 ${snipShape === "lasso" ? "bg-accent text-white" : "bg-card hover:bg-paper-deep"}`}
                  data-testid="snip-lasso-mode"
                >
                  <Lasso aria-hidden className="h-4 w-4" /> Lasso
                </button>
              </div>
              <button type="button" className="tap rounded-xl bg-card px-3 hover:bg-paper-deep" onClick={exitSnipMode} data-testid="snip-done">
                Done
              </button>
              <span role="status" className="text-ink-soft">
                {snipBusy ? "Preparing snip…" : snipError ?? savedMessage ?? ""}
                {savedMessage && (
                  <>
                    {" "}
                    <a href="/palette" className="font-semibold text-accent-dark underline">
                      Open Icon Palette
                    </a>
                  </>
                )}
              </span>
            </div>
          )}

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
            <MetadataFields values={draft} onChange={applyDraft} suggestions={suggestions} notebooks={notebooks} idPrefix="viewer" />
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
                {saveState === "saved" ? "Saved" : saveState === "error" ? saveError || "Could not save" : ""}
              </span>
            </div>

            <section className="mt-6 border-t border-line pt-4" aria-label="Handwriting search">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-ink">Handwriting search (OCR)</h3>
                  <p className="text-xs text-ink-faint" data-testid="viewer-ocr-status">
                    {ocrRunning
                      ? ocrRunning
                      : note.ocrStatus === "done"
                        ? "Indexed on this device"
                        : note.ocrStatus === "error"
                          ? "Last scan had an error"
                          : "Not scanned yet"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void runViewerOcr()}
                  disabled={Boolean(ocrRunning)}
                  className="tap inline-flex items-center gap-1.5 rounded-xl border border-line bg-paper px-3 text-sm font-medium text-ink hover:bg-paper-deep disabled:opacity-60"
                  data-testid="viewer-run-ocr"
                >
                  <ScanText aria-hidden className="h-4 w-4 text-accent" />
                  {ocrRunning ? "Scanning…" : note.ocrUpdatedAt ? "Re-scan" : "Scan handwriting"}
                </button>
              </div>

              {note.suggestedTags && note.suggestedTags.length > 0 && (
                <div className="mt-3" data-testid="ocr-suggested-tags">
                  <p className="mb-1.5 text-xs font-medium text-ink-soft">Suggested tags from handwriting</p>
                  <div className="flex flex-wrap gap-1.5">
                    {note.suggestedTags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center overflow-hidden rounded-full border border-accent/40 bg-accent-soft/50 text-xs font-medium text-accent-dark"
                      >
                        <button
                          type="button"
                          onClick={() => void acceptSuggestedTag(tag)}
                          className="min-h-8 px-2.5 py-1 hover:bg-accent-soft"
                          aria-label={`Add suggested tag ${tag}`}
                          data-testid={`accept-suggested-tag-${tag}`}
                        >
                          + {tag}
                        </button>
                        <button
                          type="button"
                          onClick={() => void dismissSuggestedTag(tag)}
                          className="min-h-8 border-l border-accent/25 px-2 py-1 hover:bg-accent-soft"
                          aria-label={`Dismiss suggested tag ${tag}`}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-3">
                <label htmlFor="viewer-ocr-text" className="mb-1 block text-xs font-medium text-ink-soft">
                  Extracted text <span className="font-normal text-ink-faint">(searchable in Library; edit to fix misreads)</span>
                </label>
                <textarea
                  id="viewer-ocr-text"
                  value={ocrDraft}
                  onChange={(e) => applyOcrDraft(e.target.value)}
                  rows={5}
                  placeholder="Run handwriting scan to extract searchable text from this sketchnote."
                  className="tap w-full resize-y rounded-xl border border-line bg-paper px-3 py-2 text-sm text-ink placeholder:text-ink-faint"
                  data-testid="viewer-ocr-text"
                />
              </div>
            </section>
          </aside>
        )}
      </div>
      {pendingSnip && note && (
        <SnipDialog
          snip={pendingSnip}
          sketchnoteId={note.id}
          page={page}
          defaultName={defaultIconName(note.title, page, pageCount)}
          tagSuggestions={suggestions}
          onClose={() => {
            setPendingSnip(null);
            setSelection(null);
            setLassoPoints([]);
          }}
          onSaved={(label) => {
            setPendingSnip(null);
            setSelection(null);
            setLassoPoints([]);
            setSavedMessage(`Saved “${label}” to the Icon Palette.`);
          }}
        />
      )}
    </div>
  );
}
