/**
 * Canvas size limits for PDF rendering.
 *
 * iPadOS / iOS 16 Safari silently blanks a canvas larger than 16,777,216 pixels
 * (and a page whose canvases together exceed the device memory budget). Android
 * Chrome and desktop browsers allow much larger canvases, which is why the same
 * PDF can look fine on a phone and blank on an older iPad.
 */

export const IOS_MAX_CANVAS_PIXELS = 16_777_216;
export const SAFE_MAX_CANVAS_PIXELS = 16_000_000;
export const SAFE_MAX_CANVAS_SIDE = 4096;
export const DESKTOP_MAX_CANVAS_PIXELS = 67_108_864;
export const DESKTOP_MAX_CANVAS_SIDE = 8192;

export interface CanvasLimitNavigator {
  userAgent?: string;
  platform?: string;
  maxTouchPoints?: number;
}

export interface CanvasLimits {
  maxPixels: number;
  maxSide: number;
}

/** iPadOS 13+ reports as Macintosh, so a touch Mac is treated as an iPad. */
export function isAppleTouchDevice(nav: CanvasLimitNavigator | null | undefined = typeof navigator === "undefined" ? null : navigator): boolean {
  if (!nav) return false;
  const ua = nav.userAgent ?? "";
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  return nav.platform === "MacIntel" && (nav.maxTouchPoints ?? 0) > 1;
}

export function canvasLimitsFor(nav?: CanvasLimitNavigator | null): CanvasLimits {
  if (isAppleTouchDevice(nav ?? (typeof navigator === "undefined" ? null : navigator))) {
    return { maxPixels: SAFE_MAX_CANVAS_PIXELS, maxSide: SAFE_MAX_CANVAS_SIDE };
  }
  return { maxPixels: DESKTOP_MAX_CANVAS_PIXELS, maxSide: DESKTOP_MAX_CANVAS_SIDE };
}

/**
 * Device-pixel scale that keeps the backing store inside `limits`.
 * CSS size stays the same; only the bitmap is capped.
 */
export function cappedOutputScale(
  cssWidth: number,
  cssHeight: number,
  devicePixelRatio: number,
  limits: CanvasLimits = canvasLimitsFor(),
  maxDpr = 3,
): number {
  const width = Math.max(1, cssWidth);
  const height = Math.max(1, cssHeight);
  let scale = Math.min(Math.max(devicePixelRatio || 1, 1), maxDpr);
  const pixelScale = Math.sqrt(limits.maxPixels / (width * height));
  const sideScale = limits.maxSide / Math.max(width, height);
  scale = Math.min(scale, pixelScale, sideScale);
  return Math.max(scale, 0.1);
}

/** Byte budget for pdf.js image resizing (`canvasMaxAreaInBytes`). */
export function canvasMaxAreaInBytes(limits: CanvasLimits = canvasLimitsFor()): number {
  return limits.maxPixels * 4;
}

/** Shrink a CSS viewport so a 1× canvas stays inside the device limits. */
export function capCanvasSize(
  width: number,
  height: number,
  limits: CanvasLimits = canvasLimitsFor(),
): { width: number; height: number; scale: number } {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const scale = Math.min(1, Math.sqrt(limits.maxPixels / (w * h)), limits.maxSide / Math.max(w, h));
  return {
    width: Math.max(1, Math.floor(w * scale)),
    height: Math.max(1, Math.floor(h * scale)),
    scale,
  };
}

export function releaseCanvas(canvas: { width: number; height: number }): void {
  canvas.width = 0;
  canvas.height = 0;
}
