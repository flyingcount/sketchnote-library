/**
 * Browser-side capture of a snipped region at high resolution.
 * PDFs are re-rendered at 2× or more; images are cropped from their full-resolution pixels.
 * Only import from client components.
 */
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PixelBuffer } from "./snip-cleanup";
import { mapPoints, mapRectToPixels, pointInPolygon, snipRenderScale, type Point, type Rect } from "./snip-geometry";

export interface CapturedSnip {
  buffer: PixelBuffer;
  /** Size of the high-resolution page the snip came from. */
  pagePixels: { width: number; height: number };
}

function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas is not available");
  return ctx;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not read this image"));
    img.src = url;
  });
}

export interface SnipSource {
  kind: "pdf" | "image";
  doc?: PDFDocumentProxy;
  imageUrl?: string;
}

/**
 * Capture `rect` (in displayed CSS pixels relative to the page element) from the page.
 * `lasso`, if given, is in the same displayed coordinates; pixels outside it become transparent.
 */
export async function captureSnip(
  source: SnipSource,
  page: number,
  rect: Rect,
  displayed: { width: number; height: number },
  viewScale: number,
  lasso?: Point[] | null,
): Promise<CapturedSnip> {
  let pageCanvas: HTMLCanvasElement;
  if (source.kind === "pdf" && source.doc) {
    const pdfPage = await source.doc.getPage(page);
    const base = pdfPage.getViewport({ scale: 1 });
    const scale = snipRenderScale({ width: base.width, height: base.height }, viewScale, window.devicePixelRatio || 1);
    const viewport = pdfPage.getViewport({ scale });
    pageCanvas = document.createElement("canvas");
    pageCanvas.width = Math.max(1, Math.floor(viewport.width));
    pageCanvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = context2d(pageCanvas);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
    await pdfPage.render({ canvas: pageCanvas, canvasContext: ctx, viewport }).promise;
  } else if (source.imageUrl) {
    const img = await loadImage(source.imageUrl);
    pageCanvas = document.createElement("canvas");
    pageCanvas.width = img.naturalWidth;
    pageCanvas.height = img.naturalHeight;
    const ctx = context2d(pageCanvas);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
    ctx.drawImage(img, 0, 0);
  } else {
    throw new Error("This page is not ready to snip yet.");
  }

  const pagePixels = { width: pageCanvas.width, height: pageCanvas.height };
  const crop = mapRectToPixels(rect, displayed, pagePixels);
  const out = document.createElement("canvas");
  out.width = crop.width;
  out.height = crop.height;
  const octx = context2d(out);
  octx.drawImage(pageCanvas, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height);
  const image = octx.getImageData(0, 0, crop.width, crop.height);
  pageCanvas.width = 0;
  pageCanvas.height = 0;

  if (lasso && lasso.length >= 3) {
    const poly = mapPoints(lasso, displayed, pagePixels).map((p) => ({ x: p.x - crop.x, y: p.y - crop.y }));
    for (let y = 0; y < crop.height; y++) {
      for (let x = 0; x < crop.width; x++) {
        if (!pointInPolygon({ x: x + 0.5, y: y + 0.5 }, poly)) {
          const i = (y * crop.width + x) * 4;
          image.data[i + 3] = 0;
        }
      }
    }
  }
  out.width = 0;
  out.height = 0;
  return { buffer: { width: crop.width, height: crop.height, data: image.data }, pagePixels };
}

/** Decode a stored icon PNG (or any browser-readable image Blob) into a PixelBuffer. */
export async function blobToPixelBuffer(blob: Blob): Promise<PixelBuffer> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, img.naturalWidth);
    canvas.height = Math.max(1, img.naturalHeight);
    const ctx = context2d(canvas);
    ctx.drawImage(img, 0, 0);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    canvas.width = 0;
    canvas.height = 0;
    return { width: image.width, height: image.height, data: image.data };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function bufferToPngBlob(buffer: PixelBuffer): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = buffer.width;
  canvas.height = buffer.height;
  const ctx = context2d(canvas);
  const image = ctx.createImageData(buffer.width, buffer.height);
  image.data.set(buffer.data);
  ctx.putImageData(image, 0, 0);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      canvas.width = 0;
      canvas.height = 0;
      if (blob) resolve(blob);
      else reject(new Error("Could not create the icon image"));
    }, "image/png");
  });
}

export function drawBuffer(canvas: HTMLCanvasElement, buffer: PixelBuffer) {
  canvas.width = buffer.width;
  canvas.height = buffer.height;
  const ctx = context2d(canvas);
  const image = ctx.createImageData(buffer.width, buffer.height);
  image.data.set(buffer.data);
  ctx.putImageData(image, 0, 0);
}
