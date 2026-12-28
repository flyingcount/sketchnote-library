/**
 * Titles, file names, and save-time sizing for camera scans.
 * Pure helpers so the scanner UI stays thin and unit tests do not need a canvas.
 */

import { todayISODate } from "./library";
import { whitenPaper } from "./scan-cleanup";
import type { PixelBuffer } from "./snip-cleanup";
import {
  SCAN_JPEG_QUALITY,
  SCAN_MAX_LONG_EDGE,
  capLongEdge,
  downscaleBuffer,
  outputSizeForQuad,
  warpPerspective,
  type Quad,
} from "./scan-warp";

export const SCAN_TAG = "scan";
export { SCAN_JPEG_QUALITY, SCAN_MAX_LONG_EDGE };

/** Title for one scanned page: "Scan YYYY-MM-DD (n)". */
export function scanTitle(date: string, pageNumber: number): string {
  const n = Math.max(1, Math.floor(pageNumber));
  return `Scan ${date} (${n})`;
}

export function scanFileName(date: string, pageNumber: number): string {
  const n = Math.max(1, Math.floor(pageNumber));
  return `scan-${date}-${n}.jpg`;
}

export function scanDate(now: Date = new Date()): string {
  return todayISODate(now);
}

/** Next page number so a second batch on the same day continues the sequence. */
export function nextScanPageNumber(existingTitles: string[], date: string): number {
  const prefix = `Scan ${date} (`;
  let max = 0;
  for (const title of existingTitles) {
    if (!title.startsWith(prefix) || !title.endsWith(")")) continue;
    const n = Number(title.slice(prefix.length, -1));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return max + 1;
}

export function outputSizeForScan(quad: Quad): { width: number; height: number } {
  const size = outputSizeForQuad(quad);
  return capLongEdge(size.width, size.height, SCAN_MAX_LONG_EDGE);
}

export function capScanSourceSize(width: number, height: number): { width: number; height: number } {
  return capLongEdge(width, height, SCAN_MAX_LONG_EDGE);
}

/** Warp, optionally clean paper, and cap the long edge. Rotation is applied by the UI first. */
export function processScanBuffer(src: PixelBuffer, quad: Quad, paperBoost: boolean): PixelBuffer {
  const size = outputSizeForScan(quad);
  let out = warpPerspective(src, quad, size.width, size.height);
  if (paperBoost) out = whitenPaper(out, 1);
  const capped = capLongEdge(out.width, out.height, SCAN_MAX_LONG_EDGE);
  if (capped.width !== out.width || capped.height !== out.height) {
    out = downscaleBuffer(out, SCAN_MAX_LONG_EDGE).buffer;
  }
  return out;
}
