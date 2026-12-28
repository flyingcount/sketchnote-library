/**
 * Non-destructive ink recolouring for snipped icons (Phase 4D).
 *
 * The stored IconSnip PNG is never changed. Recolouring maps each pixel's
 * darkness onto a target ink colour while keeping alpha byte-for-byte, so
 * soft pencil shading stays as lighter tints (or greys, for white ink).
 */

import { luminance, type PixelBuffer } from "./snip-cleanup";

export type RGB = [number, number, number];

export const INK_ORIGINAL = "original" as const;

export const INK_SWATCHES = [
  { id: INK_ORIGINAL, label: "Original", hex: null },
  { id: "charcoal", label: "Charcoal", hex: "#2b2620" },
  { id: "navy", label: "Navy", hex: "#1e3a5f" },
  { id: "terracotta", label: "Terracotta", hex: "#b4542a" },
  { id: "white", label: "White", hex: "#ffffff" },
] as const;

export type InkSwatchId = (typeof INK_SWATCHES)[number]["id"];

export const PALETTE_INK_KEY = "sketchnote-library.palette.ink.v1";

export const DEFAULT_INK: InkSwatchId = INK_ORIGINAL;

/** Charcoal is the default SVG fill when the Palette is showing Original ink. */
export const SVG_ORIGINAL_FILL = "#2b2620";

/**
 * Parse `#rgb` or `#rrggbb` (hash optional). Returns lowercase `#rrggbb`, or null
 * when the value is not a valid hex colour.
 */
export function parseHexColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(raw);
  if (!match) return null;
  let hex = match[1].toLowerCase();
  if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
  return `#${hex}`;
}

export function hexToRgb(hex: string): RGB | null {
  const parsed = parseHexColor(hex);
  if (!parsed) return null;
  return [
    Number.parseInt(parsed.slice(1, 3), 16),
    Number.parseInt(parsed.slice(3, 5), 16),
    Number.parseInt(parsed.slice(5, 7), 16),
  ];
}

export function isInkSwatchId(value: unknown): value is InkSwatchId {
  return typeof value === "string" && INK_SWATCHES.some((s) => s.id === value);
}

export function parsePaletteInk(raw: string | null | undefined): InkSwatchId {
  if (!raw) return DEFAULT_INK;
  const trimmed = raw.trim();
  if (isInkSwatchId(trimmed)) return trimmed;
  const hex = parseHexColor(trimmed);
  if (!hex) return DEFAULT_INK;
  const match = INK_SWATCHES.find((s) => s.hex === hex);
  return match?.id ?? DEFAULT_INK;
}

export function inkHex(id: InkSwatchId): string | null {
  return INK_SWATCHES.find((s) => s.id === id)?.hex ?? null;
}

/** Fill colour used when tracing an SVG from the currently selected swatch. */
export function svgFillForInk(id: InkSwatchId): string {
  return inkHex(id) ?? SVG_ORIGINAL_FILL;
}

function mixChannel(from: number, to: number, t: number): number {
  return Math.round(from + (to - from) * t);
}

/**
 * Recolour `src` to `hex`. Alpha is copied unchanged. Fully transparent pixels
 * are left untouched (RGB and alpha). Soft shading becomes a lighter tint of
 * the target; white ink inverts the ramp so dark strokes become white.
 */
export function recolorIcon(buf: PixelBuffer, hex: string): PixelBuffer {
  const target = hexToRgb(hex);
  if (!target) throw new Error("Invalid hex colour");
  const whiteInk = target[0] === 255 && target[1] === 255 && target[2] === 255;
  const out = new Uint8ClampedArray(buf.data);
  const count = buf.width * buf.height;
  for (let p = 0; p < count; p++) {
    const i = p * 4;
    const alpha = buf.data[i + 3];
    if (alpha === 0) continue;
    const darkness = 1 - luminance(buf.data[i], buf.data[i + 1], buf.data[i + 2]) / 255;
    if (whiteInk) {
      const v = Math.round(darkness * 255);
      out[i] = v;
      out[i + 1] = v;
      out[i + 2] = v;
    } else {
      out[i] = mixChannel(255, target[0], darkness);
      out[i + 1] = mixChannel(255, target[1], darkness);
      out[i + 2] = mixChannel(255, target[2], darkness);
    }
    out[i + 3] = alpha;
  }
  return { width: buf.width, height: buf.height, data: out };
}
