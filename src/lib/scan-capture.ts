/**
 * Browser helpers for the camera scanner: decode photos, grab a video frame,
 * and encode the cleaned page as JPEG. Pixel algorithms stay in the other scan modules.
 * Only import from client components.
 */

import type { PixelBuffer } from "./snip-cleanup";
import { SCAN_JPEG_QUALITY, capScanSourceSize } from "./scan-save";
import { SCAN_MAX_LONG_EDGE } from "./scan-warp";

function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas is not available");
  return ctx;
}

function canvasToBuffer(canvas: HTMLCanvasElement): PixelBuffer {
  const ctx = context2d(canvas);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { width: canvas.width, height: canvas.height, data: image.data };
}

export function drawScanBuffer(canvas: HTMLCanvasElement, buffer: PixelBuffer) {
  canvas.width = buffer.width;
  canvas.height = buffer.height;
  const ctx = context2d(canvas);
  const image = ctx.createImageData(buffer.width, buffer.height);
  image.data.set(buffer.data);
  ctx.putImageData(image, 0, 0);
}

export function bufferToJpegBlob(buffer: PixelBuffer, quality = SCAN_JPEG_QUALITY): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = buffer.width;
  canvas.height = buffer.height;
  const ctx = context2d(canvas);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const image = ctx.createImageData(buffer.width, buffer.height);
  image.data.set(buffer.data);
  ctx.putImageData(image, 0, 0);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        canvas.width = 0;
        canvas.height = 0;
        if (blob) resolve(blob);
        else reject(new Error("Could not save the scanned page."));
      },
      "image/jpeg",
      quality,
    );
  });
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not decode that photo."));
    img.src = url;
  });
}

async function bitmapFromBlob(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob, { imageOrientation: "from-image" });
  } catch {
    try {
      return await createImageBitmap(blob);
    } catch {
      const url = URL.createObjectURL(blob);
      try {
        const img = await loadImage(url);
        return await createImageBitmap(img);
      } finally {
        URL.revokeObjectURL(url);
      }
    }
  }
}

/** Decode a photo into pixels, shrinking very large camera images to the scan long-edge cap. */
export async function blobToScanBuffer(blob: Blob, maxLongEdge = SCAN_MAX_LONG_EDGE): Promise<PixelBuffer> {
  const bitmap = await bitmapFromBlob(blob);
  try {
    const capped = capScanSourceSize(bitmap.width, bitmap.height);
    const long = Math.max(bitmap.width, bitmap.height, 1);
    const scale = Math.min(1, maxLongEdge / long, capped.width / Math.max(1, bitmap.width), capped.height / Math.max(1, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = context2d(canvas);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, width, height);
    const buffer = canvasToBuffer(canvas);
    canvas.width = 0;
    canvas.height = 0;
    return buffer;
  } finally {
    bitmap.close();
  }
}

export function videoFrameToBuffer(video: HTMLVideoElement, maxLongEdge = SCAN_MAX_LONG_EDGE): PixelBuffer {
  const srcW = video.videoWidth;
  const srcH = video.videoHeight;
  if (!srcW || !srcH) throw new Error("The camera is not ready yet.");
  const scale = Math.min(1, maxLongEdge / Math.max(srcW, srcH));
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = context2d(canvas);
  ctx.drawImage(video, 0, 0, width, height);
  const buffer = canvasToBuffer(canvas);
  canvas.width = 0;
  canvas.height = 0;
  return buffer;
}

export function cameraApiAvailable(): boolean {
  return typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
}

export async function startEnvironmentCamera(): Promise<MediaStream> {
  if (!cameraApiAvailable()) throw new Error("Camera is not available.");
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: "environment",
      width: { ideal: 3840 },
    },
  });
}

export function stopMediaStream(stream: MediaStream | null | undefined) {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Stopping a track twice is harmless.
    }
  }
}
