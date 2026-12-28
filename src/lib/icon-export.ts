/**
 * Browser-side Palette export: recolour a stored PNG, trace an SVG, or pack a ZIP.
 * The IndexedDB IconSnip blob is never rewritten. Import only from client components.
 */

import { inkHex, recolorIcon, svgFillForInk, type InkSwatchId } from "./icon-recolor";
import { iconBufferToSvg } from "./icon-trace";
import {
  canExportIconZip,
  safeIconFileName,
  zipSvgEntryName,
  type IconZipFormat,
} from "./palette";
import { blobToPixelBuffer, bufferToPngBlob } from "./snip-capture";
import type { SnippedIcon } from "./types";
import { buildZip } from "./zip";

function pngBlob(blob: Blob): Blob {
  return blob.type === "image/png" ? blob : new Blob([blob], { type: "image/png" });
}

/** PNG for Copy / Download / ZIP. Original ink returns the stored master blob. */
export async function renderIconPng(icon: SnippedIcon, ink: InkSwatchId): Promise<Blob> {
  const hex = inkHex(ink);
  if (!hex) return pngBlob(icon.blob);
  const buffer = await blobToPixelBuffer(icon.blob);
  return bufferToPngBlob(recolorIcon(buffer, hex));
}

/** PowerPoint-ready SVG traced from the stored PNG, filled with the selected ink. */
export async function renderIconSvg(icon: SnippedIcon, ink: InkSwatchId): Promise<Blob> {
  const buffer = await blobToPixelBuffer(icon.blob);
  const svg = iconBufferToSvg(buffer, svgFillForInk(ink));
  return new Blob([svg], { type: "image/svg+xml" });
}

async function blobBytes(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

/** Store-mode ZIP of the given icons in the selected ink and format. */
export async function renderIconZip(
  icons: SnippedIcon[],
  ink: InkSwatchId,
  format: IconZipFormat,
): Promise<Blob> {
  if (!canExportIconZip(icons.length)) throw new Error("No icons to export");
  const used = new Set<string>();
  const entries: { name: string; data: Uint8Array }[] = [];
  for (const icon of icons) {
    const pngName = safeIconFileName(icon, used);
    if (format === "png" || format === "both") {
      entries.push({ name: pngName, data: await blobBytes(await renderIconPng(icon, ink)) });
    }
    if (format === "svg" || format === "both") {
      entries.push({
        name: zipSvgEntryName(pngName, format === "both"),
        data: await blobBytes(await renderIconSvg(icon, ink)),
      });
    }
  }
  const bytes = buildZip(entries);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy], { type: "application/zip" });
}

export function downloadBlob(blob: Blob, filename: string) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}
