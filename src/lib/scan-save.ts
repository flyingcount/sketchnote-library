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
import type { NotebookFilter } from "./types";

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

/** Title for a combined multi-page scan: "Scan YYYY-MM-DD". */
export function combinedScanTitle(date: string): string {
  return `Scan ${date}`;
}

/** Trimmed user title, or the date default when the field is blank. */
export function resolveCombinedScanTitle(input: string | null | undefined, date: string): string {
  const trimmed = typeof input === "string" ? input.trim() : "";
  return trimmed || combinedScanTitle(date);
}

/**
 * PDF file name for a combined scan. The first save on a day is
 * `scan-YYYY-MM-DD.pdf`; later saves on the same day add `-2`, `-3`, and so on
 * when that name is already used. JPEG scan names do not collide with these.
 */
export function combinedScanFileName(date: string, existingFileNames: Iterable<string> = []): string {
  const used = existingFileNames instanceof Set ? existingFileNames : new Set(existingFileNames);
  const base = `scan-${date}.pdf`;
  if (!used.has(base)) return base;
  let n = 2;
  let name = `scan-${date}-${n}.pdf`;
  while (used.has(name)) {
    n += 1;
    name = `scan-${date}-${n}.pdf`;
  }
  return name;
}

/** How a multi-page batch is written: today's JPEG cards, or one PDF sketchnote. */
export type ScanSaveMode = "separate" | "combined";

/** One page never offers the combined choice; two or more pages do. */
export function offersCombinedScanSave(pageCount: number): boolean {
  return Math.floor(pageCount) >= 2;
}

/** Default radio so the current separate-page result stays one tap plus confirm. */
export function defaultScanSaveMode(): ScanSaveMode {
  return "separate";
}

/**
 * Combined save is available for a batch of two or more pages until a
 * separate-page save has already stored a JPEG from this batch.
 */
export function canChooseCombinedScanSave(pageCount: number, savedPageCount = 0): boolean {
  return offersCombinedScanSave(pageCount) && savedPageCount <= 0;
}

/**
 * Save-mode choice for a batch. One page, or a retry after any page from this
 * batch is already stored, stays on separate pages.
 */
export function resolveScanSaveMode(
  pageCount: number,
  requested: ScanSaveMode | null | undefined,
  savedPageCount = 0,
): ScanSaveMode {
  if (!canChooseCombinedScanSave(pageCount, savedPageCount)) return "separate";
  return requested === "combined" ? "combined" : "separate";
}

/**
 * Library status after a scanner save. A combined PDF is one note whose
 * `kind` is `"pdf"`; separate pages keep the JPEG count message.
 */
export function scansSavedMessage(saved: Array<{ kind: string; pageCount: number }>): string {
  const note = saved[0];
  if (saved.length === 1 && note?.kind === "pdf") {
    const pages = Math.max(1, Math.floor(note.pageCount) || 1);
    return `Saved 1 sketchnote with ${pages} pages.`;
  }
  return `Saved ${saved.length} scanned page${saved.length === 1 ? "" : "s"}.`;
}

/**
 * Notebook for a batch save. A library filter id is kept when that notebook
 * still exists; All, Unfiled, and unknown ids become Unfiled (`undefined`).
 */
export function defaultScanSaveNotebookId(
  filter: NotebookFilter | null | undefined,
  notebooks: Iterable<{ id: string }>,
): string | undefined {
  if (!filter || filter === "all" || filter === "unfiled") return undefined;
  for (const notebook of notebooks) {
    if (notebook.id === filter) return filter;
  }
  return undefined;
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
