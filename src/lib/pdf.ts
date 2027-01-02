/**
 * Browser-side helpers for reading PDFs and page images with pdf.js, and for making
 * first-page thumbnails. Only import this from client components.
 */
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { readBlobArrayBuffer } from "./blob-bytes";
import { runningBuildInfo } from "./build-info";
import { canvasMaxAreaInBytes, cappedOutputScale, capCanvasSize, releaseCanvas } from "./pdf-canvas";
import { installPdfPolyfills } from "./pdf-polyfills.mjs";

export const PDFJS_BASE = "/pdfjs/";

function pdfjsAsset(file: string): string {
  const stamp = runningBuildInfo().commit || "dev";
  return `${PDFJS_BASE}${file}?v=${encodeURIComponent(stamp)}`;
}

let pdfjsPromise: Promise<typeof import("pdfjs-dist")> | null = null;

export async function loadPdfjs(): Promise<typeof import("pdfjs-dist")> {
  if (!pdfjsPromise) {
    // Safari 16 (iPadOS 16.7) lacks Promise.withResolvers and a few other APIs
    // that pdf.js 6 calls even in the legacy build. Install them first.
    installPdfPolyfills();
    pdfjsPromise = import("pdfjs-dist/legacy/build/pdf.mjs").then((mod) => {
      const pdfjs = mod as unknown as typeof import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = pdfjsAsset("pdf.worker.min.mjs");
      return pdfjs;
    });
    pdfjsPromise.catch(() => {
      pdfjsPromise = null;
    });
  }
  return pdfjsPromise;
}

export async function openPdf(data: ArrayBuffer): Promise<PDFDocumentProxy> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({
    data: new Uint8Array(data),
    cMapUrl: PDFJS_BASE + "cmaps/",
    cMapPacked: true,
    standardFontDataUrl: PDFJS_BASE + "standard_fonts/",
    wasmUrl: PDFJS_BASE + "wasm/",
    iccUrl: PDFJS_BASE + "iccs/",
    // Stop pdf.js from guessing iOS canvas limits by allocating huge test canvases.
    canvasMaxAreaInBytes: canvasMaxAreaInBytes(),
  });
  return task.promise;
}

export interface PageSize {
  width: number;
  height: number;
}

function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(width));
  canvas.height = Math.max(1, Math.floor(height));
  return canvas;
}

function canvasToBlob(canvas: HTMLCanvasElement, type = "image/jpeg", quality = 0.86): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not create an image"))), type, quality);
  });
}

/** Render one PDF page onto a canvas at the given CSS scale, sharp on high-DPI screens. */
export async function renderPdfPage(
  doc: PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale: number,
): Promise<{ cancel: () => void; done: Promise<void> }> {
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const outputScale = cappedOutputScale(viewport.width, viewport.height, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.floor(viewport.width * outputScale));
  canvas.height = Math.max(1, Math.floor(viewport.height * outputScale));
  canvas.style.width = `${Math.floor(viewport.width)}px`;
  canvas.style.height = `${Math.floor(viewport.height)}px`;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("Canvas is not available");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  const task = page.render({
    canvas,
    canvasContext: context,
    viewport,
    transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined,
  });
  return {
    cancel: () => task.cancel(),
    done: task.promise.then(() => {
      cleanupPdfPage(page);
    }),
  };
}

export function cleanupPdfPage(page: PDFPageProxy | null | undefined): void {
  try {
    page?.cleanup();
  } catch {
    // Cleanup is best-effort; a cancelled render may already have released the page.
  }
}

export async function pdfPageSize(doc: PDFDocumentProxy, pageNumber: number): Promise<PageSize> {
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  return { width: viewport.width, height: viewport.height };
}

export const THUMBNAIL_WIDTH = 640;

export interface PreparedUpload {
  thumbnail: Blob | null;
  pageCount: number;
}

/** Make a crisp first-page thumbnail and count pages for a PDF or image upload. */
export async function prepareUpload(file: Blob, mimeType: string): Promise<PreparedUpload> {
  if (mimeType === "application/pdf") {
    const doc = await openPdf(await readBlobArrayBuffer(file));
    try {
      const pageCount = doc.numPages;
      const size = await pdfPageSize(doc, 1);
      const scale = THUMBNAIL_WIDTH / size.width;
      const capped = capCanvasSize(size.width * scale, size.height * scale);
      const canvas = makeCanvas(capped.width, capped.height);
      try {
        const render = await renderPdfPage(doc, 1, canvas, scale * capped.scale);
        await render.done;
        const thumbnail = await canvasToBlob(canvas);
        return { thumbnail, pageCount };
      } finally {
        releaseCanvas(canvas);
      }
    } finally {
      await doc.loadingTask.destroy();
    }
  }

  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, THUMBNAIL_WIDTH / bitmap.width);
    const canvas = makeCanvas(bitmap.width * scale, bitmap.height * scale);
    try {
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas is not available");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.imageSmoothingQuality = "high";
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const thumbnail = await canvasToBlob(canvas);
      return { thumbnail, pageCount: 1 };
    } finally {
      releaseCanvas(canvas);
    }
  } finally {
    bitmap.close();
  }
}
