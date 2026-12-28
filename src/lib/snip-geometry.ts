/** Pure geometry for snipping icons: rectangles, lasso polygons, and page-to-pixel mapping. */

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type SnipShape = "rectangle" | "lasso";

/** Rectangle between two drag points, clamped to the page. */
export function rectFromPoints(a: Point, b: Point, bounds: { width: number; height: number }): Rect {
  const clampX = (v: number) => Math.min(bounds.width, Math.max(0, v));
  const clampY = (v: number) => Math.min(bounds.height, Math.max(0, v));
  const x0 = clampX(Math.min(a.x, b.x));
  const y0 = clampY(Math.min(a.y, b.y));
  const x1 = clampX(Math.max(a.x, b.x));
  const y1 = clampY(Math.max(a.y, b.y));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Smallest rectangle around lasso points, clamped to the page. */
export function boundsOfPoints(points: Point[], bounds: { width: number; height: number }): Rect {
  if (points.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return rectFromPoints({ x: minX, y: minY }, { x: maxX, y: maxY }, bounds);
}

/** A selection is usable when it is at least this many CSS pixels on each side. */
export const MIN_SNIP_SIZE = 8;

export function isUsableRect(rect: Rect, min = MIN_SNIP_SIZE): boolean {
  return rect.width >= min && rect.height >= min;
}

/** Even-odd point-in-polygon test. */
export function pointInPolygon(point: Point, polygon: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    const intersects = a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
    if (intersects) inside = !inside;
  }
  return inside;
}

/**
 * Map a rectangle in displayed page coordinates (CSS pixels relative to the page element)
 * to whole pixels in a high-resolution render of the same page.
 */
export function mapRectToPixels(rect: Rect, displayed: { width: number; height: number }, target: { width: number; height: number }): Rect {
  const sx = displayed.width > 0 ? target.width / displayed.width : 1;
  const sy = displayed.height > 0 ? target.height / displayed.height : 1;
  const x0 = Math.max(0, Math.floor(rect.x * sx));
  const y0 = Math.max(0, Math.floor(rect.y * sy));
  const x1 = Math.min(target.width, Math.ceil((rect.x + rect.width) * sx));
  const y1 = Math.min(target.height, Math.ceil((rect.y + rect.height) * sy));
  return { x: x0, y: y0, width: Math.max(1, x1 - x0), height: Math.max(1, y1 - y0) };
}

export function mapPoints(points: Point[], displayed: { width: number; height: number }, target: { width: number; height: number }): Point[] {
  const sx = displayed.width > 0 ? target.width / displayed.width : 1;
  const sy = displayed.height > 0 ? target.height / displayed.height : 1;
  return points.map((p) => ({ x: p.x * sx, y: p.y * sy }));
}

/**
 * Scale for a crisp high-resolution PDF snip: at least 2× the PDF's natural size and at
 * least 2× the device pixel ratio of the current view, capped so the canvas stays safe on
 * iPad and phones (about 16 megapixels, 4096 px per side).
 */
export function snipRenderScale(
  page: { width: number; height: number },
  viewScale: number,
  devicePixelRatio: number,
  maxSide = 4096,
  maxPixels = 16_000_000,
): number {
  let scale = Math.max(2, viewScale * Math.max(2, devicePixelRatio || 1));
  if (page.width > 0 && page.height > 0) {
    scale = Math.min(scale, maxSide / Math.max(page.width, page.height));
    scale = Math.min(scale, Math.sqrt(maxPixels / (page.width * page.height)));
  }
  return Math.max(0.5, scale);
}

/** Read the optional `page` query parameter (1-based). Returns null when absent or invalid. */
export function parsePageParam(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value.trim() === "") return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) return null;
  return n;
}
