/**
 * Pure TypeScript vector tracing for snipped icons (Phase 4D).
 *
 * Builds a binary ink mask from alpha, follows closed pixel-boundary contours
 * (outer edges and holes), simplifies with Douglas–Peucker, then fits smooth
 * cubic Bézier curves with corner detection. The stored PNG stays the master
 * asset; SVG is generated on demand.
 */

import type { PixelBuffer } from "./snip-cleanup";
import { parseHexColor } from "./icon-recolor";

export interface Point {
  x: number;
  y: number;
}

export interface TraceOptions {
  /** Alpha at or above this value is ink. Default 128. */
  threshold?: number;
  /** 3×3 box-blur the alpha channel before thresholding. Default true. */
  smooth?: boolean;
  /** Douglas–Peucker tolerance in pixels. Default 1.15. */
  simplify?: number;
  /** Turn angle (degrees) treated as a sharp corner. Default 52. */
  cornerAngle?: number;
}

export interface TracedIcon {
  width: number;
  height: number;
  /** SVG path `d` strings, one per closed contour (outers and holes). */
  paths: string[];
}

export interface IconSvgOptions {
  width: number;
  height: number;
  /** Hex colour or `currentColor`. */
  color: string;
}

const DEFAULT_THRESHOLD = 128;
const DEFAULT_SIMPLIFY = 1.15;
const DEFAULT_CORNER = 52;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function keyOf(x: number, y: number): string {
  return `${x},${y}`;
}

/** Escape a value for use in an SVG/XML attribute. */
export function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function alphaAt(buf: PixelBuffer, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= buf.width || y >= buf.height) return 0;
  return buf.data[(y * buf.width + x) * 4 + 3];
}

function smoothedAlpha(buf: PixelBuffer): Float32Array {
  const { width, height } = buf;
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          sum += alphaAt(buf, nx, ny);
          n++;
        }
      }
      out[y * width + x] = n ? sum / n : 0;
    }
  }
  return out;
}

/** Binary ink mask: 1 = ink, 0 = background. */
export function inkMask(buf: PixelBuffer, options: TraceOptions = {}): Uint8Array {
  const threshold = options.threshold ?? DEFAULT_THRESHOLD;
  const smooth = options.smooth !== false;
  const mask = new Uint8Array(buf.width * buf.height);
  if (smooth) {
    const alpha = smoothedAlpha(buf);
    for (let i = 0; i < mask.length; i++) mask[i] = alpha[i] >= threshold ? 1 : 0;
  } else {
    for (let i = 0; i < mask.length; i++) mask[i] = buf.data[i * 4 + 3] >= threshold ? 1 : 0;
  }
  return mask;
}

function maskAt(mask: Uint8Array, width: number, height: number, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= width || y >= height) return 0;
  return mask[y * width + x];
}

interface Edge {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Directed unit edges around ink pixels, walking clockwise so the interior
 * stays on the right. Outer contours and holes therefore have opposite winding;
 * `fill-rule="evenodd"` keeps holes open either way.
 */
function boundaryEdges(mask: Uint8Array, width: number, height: number): Edge[] {
  const edges: Edge[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!maskAt(mask, width, height, x, y)) continue;
      if (!maskAt(mask, width, height, x, y - 1)) edges.push({ x1: x, y1: y, x2: x + 1, y2: y });
      if (!maskAt(mask, width, height, x + 1, y)) edges.push({ x1: x + 1, y1: y, x2: x + 1, y2: y + 1 });
      if (!maskAt(mask, width, height, x, y + 1)) edges.push({ x1: x + 1, y1: y + 1, x2: x, y2: y + 1 });
      if (!maskAt(mask, width, height, x - 1, y)) edges.push({ x1: x, y1: y + 1, x2: x, y2: y });
    }
  }
  return edges;
}

function stitchContours(edges: Edge[]): Point[][] {
  const outgoing = new Map<string, Edge[]>();
  for (const edge of edges) {
    const k = keyOf(edge.x1, edge.y1);
    const list = outgoing.get(k);
    if (list) list.push(edge);
    else outgoing.set(k, [edge]);
  }
  const used = new Set<Edge>();
  const contours: Point[][] = [];

  for (const start of edges) {
    if (used.has(start)) continue;
    const points: Point[] = [{ x: start.x1, y: start.y1 }];
    let edge: Edge | undefined = start;
    let guard = 0;
    while (edge && guard++ < edges.length + 2) {
      used.add(edge);
      points.push({ x: edge.x2, y: edge.y2 });
      if (edge.x2 === start.x1 && edge.y2 === start.y1 && points.length > 2) break;
      const nexts: Edge[] = outgoing.get(keyOf(edge.x2, edge.y2)) ?? [];
      edge = nexts.find((candidate: Edge) => !used.has(candidate));
    }
    if (points.length >= 4) {
      if (points[0].x !== points[points.length - 1].x || points[0].y !== points[points.length - 1].y) {
        points.push({ ...points[0] });
      }
      contours.push(points);
    }
  }
  return contours;
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1);
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Douglas–Peucker polyline simplification. Closed rings keep the first/last point. */
export function simplifyPolyline(points: Point[], epsilon: number): Point[] {
  if (points.length <= 2) return points.map((p) => ({ ...p }));
  const closed =
    points.length > 3 && points[0].x === points[points.length - 1].x && points[0].y === points[points.length - 1].y;
  const ring = closed ? points.slice(0, -1) : points;
  if (ring.length <= 2) return points.map((p) => ({ ...p }));

  const keep = new Uint8Array(ring.length);
  keep[0] = 1;
  keep[ring.length - 1] = 1;

  const stack: [number, number][] = [[0, ring.length - 1]];
  while (stack.length) {
    const [start, end] = stack.pop()!;
    let maxDist = 0;
    let index = start;
    for (let i = start + 1; i < end; i++) {
      const d = distToSegment(ring[i], ring[start], ring[end]);
      if (d > maxDist) {
        maxDist = d;
        index = i;
      }
    }
    if (maxDist > epsilon) {
      keep[index] = 1;
      stack.push([start, index], [index, end]);
    }
  }

  const simplified: Point[] = [];
  for (let i = 0; i < ring.length; i++) if (keep[i]) simplified.push({ ...ring[i] });
  if (closed) {
    if (simplified.length < 3) return points.map((p) => ({ ...p }));
    simplified.push({ ...simplified[0] });
  }
  return simplified;
}

function turnAngle(prev: Point, curr: Point, next: Point): number {
  const ax = curr.x - prev.x;
  const ay = curr.y - prev.y;
  const bx = next.x - curr.x;
  const by = next.y - curr.y;
  const la = Math.hypot(ax, ay);
  const lb = Math.hypot(bx, by);
  if (la < 1e-6 || lb < 1e-6) return 0;
  const dot = clamp((ax * bx + ay * by) / (la * lb), -1, 1);
  return (Math.acos(dot) * 180) / Math.PI;
}

function fmt(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

/**
 * Convert a closed polyline to an SVG path. Sharp corners stay as line joins;
 * smoother runs become cubic Bézier curves (Catmull–Rom converted to cubics).
 */
export function contourToPath(points: Point[], cornerAngle = DEFAULT_CORNER): string {
  if (points.length < 4) return "";
  const ring = points[0].x === points[points.length - 1].x && points[0].y === points[points.length - 1].y
    ? points.slice(0, -1)
    : points.slice();
  if (ring.length < 3) return "";

  const n = ring.length;
  const corner = new Array<boolean>(n);
  for (let i = 0; i < n; i++) {
    const prev = ring[(i - 1 + n) % n];
    const curr = ring[i];
    const next = ring[(i + 1) % n];
    corner[i] = turnAngle(prev, curr, next) >= cornerAngle;
  }

  const parts: string[] = [`M ${fmt(ring[0].x)} ${fmt(ring[0].y)}`];
  for (let i = 0; i < n; i++) {
    const p0 = ring[(i - 1 + n) % n];
    const p1 = ring[i];
    const p2 = ring[(i + 1) % n];
    const p3 = ring[(i + 2) % n];
    if (corner[i] || corner[(i + 1) % n]) {
      parts.push(`L ${fmt(p2.x)} ${fmt(p2.y)}`);
      continue;
    }
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    parts.push(`C ${fmt(c1x)} ${fmt(c1y)} ${fmt(c2x)} ${fmt(c2y)} ${fmt(p2.x)} ${fmt(p2.y)}`);
  }
  parts.push("Z");
  return parts.join(" ");
}

export function pathBounds(d: string): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const nums = [...d.matchAll(/-?\d*\.?\d+/g)].map((m) => Number(m[0]));
  if (nums.length < 2) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = nums[i];
    const y = nums[i + 1];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY };
}

/** Trace a PixelBuffer into closed SVG path strings. */
export function traceIcon(buf: PixelBuffer, options: TraceOptions = {}): TracedIcon {
  const mask = inkMask(buf, options);
  const contours = stitchContours(boundaryEdges(mask, buf.width, buf.height));
  const epsilon = options.simplify ?? DEFAULT_SIMPLIFY;
  const cornerAngle = options.cornerAngle ?? DEFAULT_CORNER;
  const paths: string[] = [];
  for (const contour of contours) {
    const simplified = simplifyPolyline(contour, epsilon);
    const d = contourToPath(simplified, cornerAngle);
    if (d) paths.push(d);
  }
  return { width: buf.width, height: buf.height, paths };
}

function svgFill(color: string): string {
  if (color.trim().toLowerCase() === "currentcolor") return "currentColor";
  return parseHexColor(color) ?? "#2b2620";
}

/**
 * Standalone, recolourable SVG. Tight viewBox, explicit width/height, a single
 * fill, even-odd holes, no raster image, no scripts, no external references.
 */
export function buildIconSvg(paths: string[], options: IconSvgOptions): string {
  const width = Math.max(1, Math.round(options.width));
  const height = Math.max(1, Math.round(options.height));
  const fill = svgFill(options.color);
  const d = paths.filter(Boolean).join(" ");
  const path = d
    ? `<path fill="${escapeXmlAttr(fill)}" fill-rule="evenodd" d="${escapeXmlAttr(d)}"/>`
    : "";
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" ` +
    `width="${width}" height="${height}">${path}</svg>`
  );
}

/** Trace `buf` and wrap the result as a downloadable SVG string. */
export function iconBufferToSvg(buf: PixelBuffer, color: string, options: TraceOptions = {}): string {
  const traced = traceIcon(buf, options);
  return buildIconSvg(traced.paths, { width: traced.width, height: traced.height, color });
}
