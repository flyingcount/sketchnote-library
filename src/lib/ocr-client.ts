/**
 * Browser-side local handwriting OCR using tesseract.js served 100% same-origin from /ocr/.
 *
 * Personal sketchnotes never leave the device. Once /ocr/ assets are loaded, the service
 * worker caches them so OCR continues to work offline too.
 */
import type { Worker } from "tesseract.js";
import { cleanOcrText, preprocessImageForOcr } from "./ocr";
import { readBlobArrayBuffer } from "./blob-bytes";
import { cleanupPdfPage, openPdf } from "./pdf";
import { capCanvasSize } from "./pdf-canvas";

export const OCR_BASE = "/ocr/";
const MAX_OCR_PAGES = 20;
const TARGET_OCR_WIDTH = 1500;
const MIN_OCR_WIDTH = 700;

let workerPromise: Promise<Worker> | null = null;

async function getOcrWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker, OEM } = await import("tesseract.js");
      // Same-origin worker, LSTM WASM core, and English traineddata (zero external requests).
      const worker = await createWorker("eng", OEM.LSTM_ONLY, {
        workerPath: OCR_BASE + "worker.min.js",
        corePath: OCR_BASE + "core",
        langPath: OCR_BASE + "lang",
        workerBlobURL: false,
        cacheMethod: "none",
      });
      return worker;
    })();
    workerPromise.catch(() => {
      workerPromise = null;
    });
  }
  return workerPromise;
}

export async function terminateOcrWorker(): Promise<void> {
  if (!workerPromise) return;
  const current = workerPromise;
  workerPromise = null;
  try {
    const worker = await current;
    await worker.terminate();
  } catch {
    // Ignore teardown errors.
  }
}

function preprocessCanvas(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || canvas.width === 0 || canvas.height === 0) return;
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const cleaned = preprocessImageForOcr(imageData.data, canvas.width, canvas.height);
  imageData.data.set(cleaned);
  ctx.putImageData(imageData, 0, 0);
}

async function imageBlobToOcrCanvas(blob: Blob): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Could not decode image for OCR."));
      img.src = url;
    });
    const longest = Math.max(img.naturalWidth, img.naturalHeight, 1);
    let scale = 1;
    if (longest > TARGET_OCR_WIDTH) scale = TARGET_OCR_WIDTH / longest;
    else if (longest < MIN_OCR_WIDTH) scale = Math.min(2, MIN_OCR_WIDTH / longest);

    const canvas = document.createElement("canvas");
    const capped = capCanvasSize(img.naturalWidth * scale, img.naturalHeight * scale);
    canvas.width = capped.width;
    canvas.height = capped.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Canvas 2D context is not available.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    preprocessCanvas(canvas);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface OcrProgress {
  page: number;
  totalPages: number;
  status: string;
}

/**
 * Run local handwriting OCR on a PDF or image Blob.
 * Returns cleaned extracted text (pages separated by blank lines for multi-page PDFs).
 */
export async function runOcrOnBlob(
  blob: Blob,
  mimeType: string,
  onProgress?: (progress: OcrProgress) => void,
): Promise<string> {
  if (mimeType === "application/pdf") {
    const doc = await openPdf(await readBlobArrayBuffer(blob));
    try {
      const totalPages = Math.min(doc.numPages, MAX_OCR_PAGES);
      const worker = await getOcrWorker();
      const pageTexts: string[] = [];

      for (let pageNumber = 1; pageNumber <= totalPages; pageNumber++) {
        onProgress?.({ page: pageNumber, totalPages, status: `Reading page ${pageNumber} of ${totalPages}…` });
        const page = await doc.getPage(pageNumber);
        const baseViewport = page.getViewport({ scale: 1 });
        const scale = Math.min(2.5, Math.max(1, TARGET_OCR_WIDTH / Math.max(baseViewport.width, 1)));
        const viewport = page.getViewport({ scale });
        const capped = capCanvasSize(viewport.width, viewport.height);
        const renderViewport = capped.scale < 1 ? page.getViewport({ scale: scale * capped.scale }) : viewport;
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.floor(renderViewport.width));
        canvas.height = Math.max(1, Math.floor(renderViewport.height));
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (ctx) {
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvas, canvasContext: ctx, viewport: renderViewport }).promise;
          preprocessCanvas(canvas);
          const { data } = await worker.recognize(canvas);
          const cleaned = cleanOcrText(data.text ?? "");
          if (cleaned) pageTexts.push(cleaned);
        }
        canvas.width = 0;
        canvas.height = 0;
        cleanupPdfPage(page);
      }

      return pageTexts.join("\n\n");
    } finally {
      await (doc as unknown as { destroy?: () => Promise<void> }).destroy?.().catch(() => undefined);
    }
  }

  onProgress?.({ page: 1, totalPages: 1, status: "Reading handwriting…" });
  const canvas = await imageBlobToOcrCanvas(blob);
  try {
    const worker = await getOcrWorker();
    const { data } = await worker.recognize(canvas);
    return cleanOcrText(data.text ?? "");
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
