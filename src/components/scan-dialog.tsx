"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, RotateCw, X } from "lucide-react";
import { validateUpload } from "@/lib/files";
import { emitLibraryChange } from "@/lib/library-events";
import { prepareUpload } from "@/lib/pdf";
import {
  blobToScanBuffer,
  bufferToJpegBlob,
  cameraApiAvailable,
  drawScanBuffer,
  startEnvironmentCamera,
  stopMediaStream,
  videoFrameToBuffer,
} from "@/lib/scan-capture";
import { detectDocumentQuadOrFallback } from "@/lib/scan-detect";
import { processScanBuffer, SCAN_TAG, nextScanPageNumber, scanDate, scanFileName, scanTitle } from "@/lib/scan-save";
import {
  beginScanGeneration,
  createSaveLock,
  endCornerDrag,
  isActiveCornerDrag,
  isStaleScanGeneration,
  markPageSaved,
  scanUiLocked,
  startCornerDrag,
  unsavedPageIndexes,
  type CornerDrag,
} from "@/lib/scan-session";
import {
  CORNER_NAMES,
  clampQuad,
  cloneQuad,
  downscaleBuffer,
  nudgeCorner,
  rotate90,
  rotateQuad90,
  type CornerName,
  type Quad,
} from "@/lib/scan-warp";
import { getStore } from "@/lib/storage";
import type { PixelBuffer } from "@/lib/snip-cleanup";
import type { Sketchnote } from "@/lib/types";

type Step = "capture" | "review";

interface ReviewPage {
  buffer: PixelBuffer;
  quad: Quad;
  paperBoost: boolean;
}

const CORNER_LABEL: Record<CornerName, string> = {
  tl: "top left corner",
  tr: "top right corner",
  br: "bottom right corner",
  bl: "bottom left corner",
};

const PREVIEW_EDGE = 900;

export interface ScanDialogProps {
  onClose: () => void;
  onSaved: (notes: Sketchnote[]) => void;
}

function previewBuffer(src: PixelBuffer, quad: Quad, paperBoost: boolean): PixelBuffer {
  const { buffer, scaleX, scaleY } = downscaleBuffer(src, PREVIEW_EDGE);
  const scaled: Quad = {
    tl: { x: quad.tl.x / scaleX, y: quad.tl.y / scaleY },
    tr: { x: quad.tr.x / scaleX, y: quad.tr.y / scaleY },
    br: { x: quad.br.x / scaleX, y: quad.br.y / scaleY },
    bl: { x: quad.bl.x / scaleX, y: quad.bl.y / scaleY },
  };
  return processScanBuffer(buffer, scaled, paperBoost);
}

export function ScanDialog({ onClose, onSaved }: ScanDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const photoCanvasRef = useRef<HTMLCanvasElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<Step>("capture");
  const [status, setStatus] = useState("Point the camera at a paper page, or choose a photo.");
  const [error, setError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraNote, setCameraNote] = useState<string | null>(null);
  const [buffer, setBuffer] = useState<PixelBuffer | null>(null);
  const [quad, setQuad] = useState<Quad | null>(null);
  const [paperBoost, setPaperBoost] = useState(true);
  const [activeCorner, setActiveCorner] = useState<CornerName>("tl");
  const [batch, setBatch] = useState<ReviewPage[]>([]);
  const [saving, setSaving] = useState(false);
  const dragRef = useRef<CornerDrag | null>(null);
  const generationRef = useRef(0);
  const saveLockRef = useRef(createSaveLock());
  const savingRef = useRef(false);
  const quadRef = useRef<Quad | null>(null);
  const bufferRef = useRef<PixelBuffer | null>(null);
  const savedPageIndexesRef = useRef<number[]>([]);
  const savePagesRef = useRef<ReviewPage[] | null>(null);
  const savedNotesRef = useRef<Sketchnote[]>([]);

  const bumpGeneration = () => {
    generationRef.current = beginScanGeneration(generationRef.current);
    return generationRef.current;
  };

  const rememberReview = (nextBuffer: PixelBuffer | null, nextQuad: Quad | null) => {
    bufferRef.current = nextBuffer;
    quadRef.current = nextQuad;
    setBuffer(nextBuffer);
    setQuad(nextQuad);
  };

  const stopCamera = useCallback(() => {
    stopMediaStream(streamRef.current);
    streamRef.current = null;
    const video = videoRef.current;
    if (video) video.srcObject = null;
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      bumpGeneration();
      stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    if (step !== "capture") {
      stopCamera();
      return;
    }
    let cancelled = false;
    if (!cameraApiAvailable()) {
      queueMicrotask(() => {
        if (!cancelled) {
          setCameraReady(false);
          setCameraNote("This device has no live camera view. Take a photo or choose one from your files.");
        }
      });
      return () => {
        cancelled = true;
      };
    }
    void startEnvironmentCamera()
      .then(async (stream) => {
        if (cancelled) {
          stopMediaStream(stream);
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        video.setAttribute("playsinline", "true");
        await video.play().catch(() => undefined);
        if (!cancelled) {
          setCameraReady(true);
          setCameraNote(null);
          setStatus("Hold the page flat, then tap the shutter.");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCameraReady(false);
          setCameraNote("The camera could not be opened. Take a photo or choose one from your files.");
        }
      });
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [step, stopCamera]);

  useEffect(() => {
    if (step !== "review" || !buffer || !photoCanvasRef.current) return;
    drawScanBuffer(photoCanvasRef.current, buffer);
  }, [step, buffer]);

  useEffect(() => {
    if (step !== "review" || !buffer || !quad || !previewCanvasRef.current) return;
    try {
      drawScanBuffer(previewCanvasRef.current, previewBuffer(buffer, quad, paperBoost));
    } catch {
      // Preview is optional; saving still uses the full-resolution path.
    }
  }, [step, buffer, quad, paperBoost]);

  const close = () => {
    if (scanUiLocked(savingRef.current) || saveLockRef.current.isLocked()) return;
    bumpGeneration();
    dragRef.current = null;
    stopCamera();
    dialogRef.current?.close();
  };

  const beginReview = (next: PixelBuffer) => {
    stopCamera();
    setCameraReady(false);
    const detected = detectDocumentQuadOrFallback(next);
    rememberReview(next, clampQuad(detected, next.width, next.height));
    setPaperBoost(true);
    setActiveCorner("tl");
    setStep("review");
    setError(null);
    setStatus("Drag the four corners onto the page, then save.");
  };

  const loadBlob = async (blob: Blob) => {
    if (scanUiLocked(savingRef.current)) return;
    const started = bumpGeneration();
    setError(null);
    setStatus("Opening photo…");
    try {
      const next = await blobToScanBuffer(blob);
      if (isStaleScanGeneration(started, generationRef.current)) return;
      beginReview(next);
    } catch {
      if (isStaleScanGeneration(started, generationRef.current)) return;
      setError("That photo could not be opened. Try a PNG, JPG, or a photo from the camera.");
      setStatus("Point the camera at a paper page, or choose a photo.");
    }
  };

  const onPick = (list: FileList | null) => {
    if (scanUiLocked(savingRef.current)) return;
    const file = list?.[0];
    if (file) void loadBlob(file);
  };

  const snap = () => {
    if (scanUiLocked(savingRef.current)) return;
    const video = videoRef.current;
    if (!video || !cameraReady) return;
    try {
      bumpGeneration();
      beginReview(videoFrameToBuffer(video));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not take that photo.");
    }
  };

  const clientToImage = (clientX: number, clientY: number) => {
    const canvas = photoCanvasRef.current;
    const currentBuffer = bufferRef.current;
    if (!canvas || !currentBuffer) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * currentBuffer.width,
      y: ((clientY - rect.top) / rect.height) * currentBuffer.height,
    };
  };

  const moveCorner = (corner: CornerName, clientX: number, clientY: number) => {
    const currentBuffer = bufferRef.current;
    const currentQuad = quadRef.current;
    if (!currentBuffer || !currentQuad) return;
    const point = clientToImage(clientX, clientY);
    if (!point) return;
    const next = cloneQuad(currentQuad);
    next[corner] = point;
    const clamped = clampQuad(next, currentBuffer.width, currentBuffer.height);
    quadRef.current = clamped;
    setQuad(clamped);
  };

  const finishDrag = (pointerId?: number) => {
    dragRef.current = endCornerDrag(dragRef.current, pointerId);
  };

  const rotate = () => {
    const currentBuffer = bufferRef.current;
    const currentQuad = quadRef.current;
    if (!currentBuffer || !currentQuad || scanUiLocked(savingRef.current)) return;
    const rotated = rotate90(currentBuffer, 1);
    const moved = rotateQuad90(currentQuad, currentBuffer.width, currentBuffer.height, 1);
    rememberReview(rotated, clampQuad(moved.quad, rotated.width, rotated.height));
    setStatus("Rotated the page.");
  };

  const currentPage = (): ReviewPage | null => {
    const currentBuffer = bufferRef.current;
    const currentQuad = quadRef.current;
    if (!currentBuffer || !currentQuad) return null;
    return { buffer: currentBuffer, quad: currentQuad, paperBoost };
  };

  const addPage = () => {
    if (scanUiLocked(savingRef.current)) return;
    const page = currentPage();
    if (!page) return;
    bumpGeneration();
    dragRef.current = null;
    setBatch((pages) => [...pages, page]);
    rememberReview(null, null);
    setCameraReady(false);
    setStep("capture");
    setStatus(`Page ${batch.length + 1} kept. Photograph the next page.`);
  };

  const retake = () => {
    if (scanUiLocked(savingRef.current)) return;
    bumpGeneration();
    dragRef.current = null;
    rememberReview(null, null);
    setCameraReady(false);
    setStep("capture");
    setError(null);
    setStatus("Point the camera at a paper page, or choose a photo.");
  };

  const save = async () => {
    if (!saveLockRef.current.tryAcquire()) return;
    savingRef.current = true;
    if (!savePagesRef.current) {
      const pages = [...batch];
      const current = currentPage();
      if (current) pages.push(current);
      savePagesRef.current = pages;
    }
    const pages = savePagesRef.current;
    if (pages.length === 0) {
      saveLockRef.current.release();
      savingRef.current = false;
      return;
    }
    setSaving(true);
    setError(null);
    setStatus(`Saving ${pages.length} page${pages.length === 1 ? "" : "s"}…`);
    try {
      const store = getStore();
      const existing = await store.list();
      const date = scanDate();
      let pageNumber = nextScanPageNumber(
        existing.map((note) => note.title),
        date,
      );
      for (const index of unsavedPageIndexes(pages.length, savedPageIndexesRef.current)) {
        const page = pages[index];
        const processed = processScanBuffer(page.buffer, page.quad, page.paperBoost);
        const blob = await bufferToJpegBlob(processed);
        const fileName = scanFileName(date, pageNumber);
        const file = new File([blob], fileName, { type: "image/jpeg" });
        const check = await validateUpload(file);
        if (!check.ok) throw new Error(`The scanned page ${check.reason}.`);
        let thumbnail: Blob | null = null;
        try {
          thumbnail = (await prepareUpload(file, check.mimeType)).thumbnail;
        } catch {
          thumbnail = null;
        }
        const created = await store.add({
          file,
          thumbnail,
          fileName,
          mimeType: check.mimeType,
          pageCount: 1,
          title: scanTitle(date, pageNumber),
          date,
          tags: [SCAN_TAG],
        });
        savedNotesRef.current = [...savedNotesRef.current, created];
        savedPageIndexesRef.current = markPageSaved(savedPageIndexesRef.current, index);
        pageNumber++;
      }
      void store.requestPersistence?.();
      emitLibraryChange("add");
      stopCamera();
      onSaved(savedNotesRef.current);
    } catch (err) {
      if (savedNotesRef.current.length > 0) emitLibraryChange("add");
      setError(err instanceof Error ? err.message : "Could not save the scan.");
      setSaving(false);
      savingRef.current = false;
      saveLockRef.current.release();
      setStatus("Could not save. You can try again.");
    }
  };

  const pageCount = batch.length + (step === "review" ? 1 : 0);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="scan-dialog-title"
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        if (scanUiLocked(savingRef.current) || saveLockRef.current.isLocked()) return;
        close();
      }}
      className="m-0 h-[100dvh] max-h-[100dvh] w-screen max-w-none bg-paper p-0 text-ink backdrop:bg-black/50 sm:m-auto sm:h-auto sm:max-h-[94dvh] sm:w-[min(96vw,56rem)] sm:rounded-2xl sm:border sm:border-line sm:shadow-2xl"
      data-testid="scan-dialog"
    >
      <div className="flex h-full max-h-[100dvh] flex-col sm:max-h-[94dvh]">
        <div className="flex items-center justify-between gap-2 border-b border-line bg-card px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <h2 id="scan-dialog-title" className="text-lg font-semibold">
            Scan page
          </h2>
          <button
            type="button"
            className="tap flex items-center justify-center rounded-full hover:bg-paper-deep disabled:opacity-50"
            aria-label="Close scanner"
            disabled={saving}
            onClick={close}
          >
            <X aria-hidden className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          <p className="sr-only-live" aria-live="polite">
            {status}
          </p>
          {error && (
            <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              {error}
            </p>
          )}

          {step === "capture" && (
            <div className="space-y-3">
              <div className="relative overflow-hidden rounded-2xl bg-header">
                <video
                  ref={videoRef}
                  className={`mx-auto max-h-[52dvh] w-full object-contain ${cameraReady ? "" : "hidden"}`}
                  playsInline
                  muted
                  autoPlay
                  aria-label="Live camera view"
                />
                {!cameraReady && (
                  <div className="flex min-h-[16rem] flex-col items-center justify-center gap-2 px-6 py-10 text-center text-[#f7f2e7]">
                    <Camera aria-hidden className="h-10 w-10" />
                    <p className="text-sm">{cameraNote ?? "Starting the camera…"}</p>
                  </div>
                )}
              </div>
              {batch.length > 0 && (
                <p className="text-sm text-ink-soft">
                  {batch.length} page{batch.length === 1 ? "" : "s"} ready to save.
                </p>
              )}
              <p className="text-sm text-ink-soft">{status}</p>
            </div>
          )}

          {step === "review" && buffer && quad && (
            <div className="grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(12rem,0.8fr)]">
              <div
                ref={stageRef}
                className="relative mx-auto flex w-full touch-none justify-center rounded-2xl border border-line bg-header p-6"
                data-testid="scan-stage"
              >
                <div className="relative inline-block max-w-full">
                <canvas ref={photoCanvasRef} className="mx-auto block h-auto max-h-[48dvh] w-auto max-w-full" />
                <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${buffer.width} ${buffer.height}`} preserveAspectRatio="none" aria-hidden>
                  <polygon
                    points={`${quad.tl.x},${quad.tl.y} ${quad.tr.x},${quad.tr.y} ${quad.br.x},${quad.br.y} ${quad.bl.x},${quad.bl.y}`}
                    fill="rgba(180,84,42,0.12)"
                    stroke="#b4542a"
                    strokeWidth={Math.max(2, buffer.width / 280)}
                  />
                </svg>
                {CORNER_NAMES.map((corner) => (
                  <button
                    key={corner}
                    type="button"
                    aria-label={`Drag ${CORNER_LABEL[corner]}`}
                    data-testid={`scan-handle-${corner}`}
                    className={`tap absolute z-10 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-accent shadow-md ${
                      activeCorner === corner ? "ring-2 ring-white" : ""
                    }`}
                    style={{
                      left: `${(quad[corner].x / Math.max(1, buffer.width - 1)) * 100}%`,
                      top: `${(quad[corner].y / Math.max(1, buffer.height - 1)) * 100}%`,
                    }}
                    onFocus={() => setActiveCorner(corner)}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      dragRef.current = startCornerDrag(corner, e.pointerId);
                      setActiveCorner(corner);
                      e.currentTarget.setPointerCapture(e.pointerId);
                    }}
                    onPointerMove={(e) => {
                      if (!isActiveCornerDrag(dragRef.current, corner, e.pointerId)) return;
                      moveCorner(corner, e.clientX, e.clientY);
                    }}
                    onPointerUp={(e) => {
                      finishDrag(e.pointerId);
                    }}
                    onPointerCancel={(e) => {
                      finishDrag(e.pointerId);
                    }}
                    onLostPointerCapture={(e) => {
                      finishDrag(e.pointerId);
                    }}
                    onBlur={() => {
                      finishDrag();
                    }}
                    onKeyDown={(e) => {
                      const stepPx = e.shiftKey ? 12 : 2;
                      let dx = 0;
                      let dy = 0;
                      if (e.key === "ArrowLeft") dx = -stepPx;
                      else if (e.key === "ArrowRight") dx = stepPx;
                      else if (e.key === "ArrowUp") dy = -stepPx;
                      else if (e.key === "ArrowDown") dy = stepPx;
                      else return;
                      e.preventDefault();
                      const currentBuffer = bufferRef.current;
                      if (!currentBuffer) return;
                      setQuad((current) => {
                        if (!current) return current;
                        const next = nudgeCorner(current, corner, dx, dy, currentBuffer.width, currentBuffer.height);
                        quadRef.current = next;
                        return next;
                      });
                    }}
                  >
                    <span className="h-3 w-3 rounded-full bg-white" />
                  </button>
                ))}
                </div>
              </div>
              <div className="space-y-2">
                <p className="text-sm font-medium text-ink-soft">Straightened preview</p>
                <canvas ref={previewCanvasRef} className="mx-auto block h-auto max-h-[28dvh] w-auto max-w-full rounded-xl border border-line bg-white" data-testid="scan-preview" />
                <p className="text-sm text-ink-soft">{status}</p>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-line bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {step === "capture" && (
            <>
              <button
                type="button"
                className="tap mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-accent text-white shadow-lg hover:bg-accent-dark disabled:opacity-50"
                aria-label="Take photo"
                data-testid="scan-shutter"
                disabled={!cameraReady || saving}
                onClick={snap}
              >
                <span className="h-12 w-12 rounded-full border-4 border-white" />
              </button>
              <button
                type="button"
                className="tap inline-flex items-center gap-1.5 rounded-xl border border-line px-3 font-medium hover:bg-paper-deep disabled:opacity-50"
                disabled={saving}
                onClick={() => cameraInput.current?.click()}
              >
                <Camera aria-hidden className="h-4 w-4" /> Take photo
              </button>
              <button
                type="button"
                className="tap inline-flex items-center gap-1.5 rounded-xl border border-line px-3 font-medium hover:bg-paper-deep disabled:opacity-50"
                disabled={saving}
                onClick={() => fileInput.current?.click()}
              >
                <ImagePlus aria-hidden className="h-4 w-4" /> Choose a photo
              </button>
              {batch.length > 0 && (
                <button
                  type="button"
                  className="tap rounded-xl bg-accent px-4 font-semibold text-white hover:bg-accent-dark disabled:opacity-60"
                  disabled={saving}
                  onClick={() => void save()}
                  data-testid="scan-save-batch"
                >
                  Save {batch.length} page{batch.length === 1 ? "" : "s"}
                </button>
              )}
            </>
          )}
          {step === "review" && (
            <>
              <button
                type="button"
                className="tap inline-flex items-center gap-1.5 rounded-xl border border-line px-3 font-medium hover:bg-paper-deep disabled:opacity-50"
                onClick={rotate}
                disabled={saving}
                data-testid="scan-rotate"
              >
                <RotateCw aria-hidden className="h-4 w-4" /> Rotate 90°
              </button>
              <button
                type="button"
                role="switch"
                aria-checked={paperBoost}
                disabled={saving}
                className={`tap rounded-xl border px-3 font-medium disabled:opacity-50 ${paperBoost ? "border-accent bg-accent text-white" : "border-line hover:bg-paper-deep"}`}
                onClick={() => setPaperBoost((v) => !v)}
                data-testid="scan-paper-boost"
              >
                Paper boost
              </button>
              <button
                type="button"
                className="tap rounded-xl border border-line px-3 font-medium hover:bg-paper-deep disabled:opacity-50"
                onClick={retake}
                disabled={saving}
                data-testid="scan-retake"
              >
                Retake
              </button>
              <button
                type="button"
                className="tap rounded-xl border border-line px-3 font-medium hover:bg-paper-deep disabled:opacity-50"
                onClick={addPage}
                disabled={saving}
                data-testid="scan-add-page"
              >
                Add page
              </button>
              <button
                type="button"
                className="tap ml-auto rounded-xl bg-accent px-4 font-semibold text-white hover:bg-accent-dark disabled:opacity-60"
                disabled={saving}
                onClick={() => void save()}
                data-testid="scan-save"
              >
                {saving ? "Saving…" : pageCount > 1 ? `Save ${pageCount} pages` : "Save"}
              </button>
            </>
          )}
        </div>
      </div>

      <input
        ref={cameraInput}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        data-testid="scan-camera-input"
        disabled={saving}
        onChange={(e) => {
          onPick(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        data-testid="scan-file-input"
        disabled={saving}
        onChange={(e) => {
          onPick(e.target.files);
          e.target.value = "";
        }}
      />
    </dialog>
  );
}
