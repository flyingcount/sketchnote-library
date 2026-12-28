/** Pure helpers for the sketchnote viewer: zoom, paging, swipes, and tap zones. */

export type ZoomMode = "fit-width" | "fit-page" | "custom";

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 6;
export const ZOOM_STEP = 1.25;

export function clampPage(page: number, pageCount: number): number {
  if (!Number.isFinite(page)) return 1;
  return Math.min(Math.max(1, Math.round(page)), Math.max(1, pageCount));
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

export function zoomIn(zoom: number): number {
  return clampZoom(zoom * ZOOM_STEP);
}

export function zoomOut(zoom: number): number {
  return clampZoom(zoom / ZOOM_STEP);
}

export interface Size {
  width: number;
  height: number;
}

/** Scale that fits the page to the available width, height, or both. */
export function fitScale(mode: "fit-width" | "fit-page", page: Size, container: Size, padding = 16): number {
  const availW = Math.max(1, container.width - padding * 2);
  const availH = Math.max(1, container.height - padding * 2);
  if (page.width <= 0 || page.height <= 0) return 1;
  if (mode === "fit-width") return clampZoom(availW / page.width);
  return clampZoom(Math.min(availW / page.width, availH / page.height));
}

export type ViewerKeyAction = "next" | "prev" | "first" | "last" | "zoom-in" | "zoom-out" | null;

export function viewerKeyAction(key: string): ViewerKeyAction {
  switch (key) {
    case "ArrowRight":
    case "PageDown":
      return "next";
    case "ArrowLeft":
    case "PageUp":
      return "prev";
    case "Home":
      return "first";
    case "End":
      return "last";
    case "+":
    case "=":
      return "zoom-in";
    case "-":
    case "_":
      return "zoom-out";
    default:
      return null;
  }
}

/** Horizontal swipe → page turn. Returns null when the gesture is too short or mostly vertical. */
export function swipePageTurn(dx: number, dy: number, threshold = 60): "next" | "prev" | null {
  if (Math.abs(dx) < threshold) return null;
  if (Math.abs(dx) < Math.abs(dy) * 1.5) return null;
  return dx < 0 ? "next" : "prev";
}

/** Tap on the left/right edge of the page turns pages (handy on iPad). */
export function tapZone(x: number, width: number, edgeFraction = 0.22): "next" | "prev" | null {
  if (width <= 0) return null;
  if (x < width * edgeFraction) return "prev";
  if (x > width * (1 - edgeFraction)) return "next";
  return null;
}

export function isTap(dx: number, dy: number, elapsedMs: number): boolean {
  return Math.hypot(dx, dy) < 10 && elapsedMs < 400;
}
