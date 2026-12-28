/**
 * Perspective warp, homography, and 90° rotation for the built-in camera scanner.
 * Pure pixel algorithms on `PixelBuffer`s so they run in unit tests without a canvas.
 */

import type { PixelBuffer } from "./snip-cleanup";

export interface Point {
  x: number;
  y: number;
}

/** Document corners in image pixels, clockwise from the top-left of the page. */
export interface Quad {
  tl: Point;
  tr: Point;
  br: Point;
  bl: Point;
}

export type CornerName = keyof Quad;

export const CORNER_NAMES: CornerName[] = ["tl", "tr", "br", "bl"];

/** 3×3 homography in row-major order, with h[8] typically 1. */
export type Homography = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export const SCAN_MAX_LONG_EDGE = 3500;
export const SCAN_JPEG_QUALITY = 0.9;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function cloneQuad(quad: Quad): Quad {
  return {
    tl: { ...quad.tl },
    tr: { ...quad.tr },
    br: { ...quad.br },
    bl: { ...quad.bl },
  };
}

export function quadCorners(quad: Quad): Point[] {
  return [quad.tl, quad.tr, quad.br, quad.bl];
}

export function quadFromCorners(points: Point[]): Quad {
  if (points.length !== 4) throw new Error("A document quad needs four corners.");
  return { tl: { ...points[0] }, tr: { ...points[1] }, br: { ...points[2] }, bl: { ...points[3] } };
}

/** Full-image quad with a small inset so handles stay easy to grab. */
export function fallbackQuad(width: number, height: number, inset = 0.03): Quad {
  const ix = Math.max(0, width * inset);
  const iy = Math.max(0, height * inset);
  const right = Math.max(ix, width - 1 - ix);
  const bottom = Math.max(iy, height - 1 - iy);
  return {
    tl: { x: ix, y: iy },
    tr: { x: right, y: iy },
    br: { x: right, y: bottom },
    bl: { x: ix, y: bottom },
  };
}

export function clampPoint(point: Point, width: number, height: number): Point {
  return {
    x: clamp(point.x, 0, Math.max(0, width - 1)),
    y: clamp(point.y, 0, Math.max(0, height - 1)),
  };
}

export function clampQuad(quad: Quad, width: number, height: number): Quad {
  return {
    tl: clampPoint(quad.tl, width, height),
    tr: clampPoint(quad.tr, width, height),
    br: clampPoint(quad.br, width, height),
    bl: clampPoint(quad.bl, width, height),
  };
}

export function scaleQuad(quad: Quad, scaleX: number, scaleY: number): Quad {
  const scale = (p: Point): Point => ({ x: p.x * scaleX, y: p.y * scaleY });
  return { tl: scale(quad.tl), tr: scale(quad.tr), br: scale(quad.br), bl: scale(quad.bl) };
}

export function nudgeCorner(quad: Quad, corner: CornerName, dx: number, dy: number, width: number, height: number): Quad {
  const next = cloneQuad(quad);
  next[corner] = clampPoint({ x: next[corner].x + dx, y: next[corner].y + dy }, width, height);
  return next;
}

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Output size from the longer opposite edges of the detected page. */
export function outputSizeForQuad(quad: Quad): { width: number; height: number } {
  const width = Math.max(dist(quad.tl, quad.tr), dist(quad.bl, quad.br));
  const height = Math.max(dist(quad.tl, quad.bl), dist(quad.tr, quad.br));
  return {
    width: Math.max(1, Math.round(width)),
    height: Math.max(1, Math.round(height)),
  };
}

export function capLongEdge(
  width: number,
  height: number,
  maxLongEdge = SCAN_MAX_LONG_EDGE,
): { width: number; height: number } {
  const long = Math.max(width, height);
  if (long <= maxLongEdge) return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
  const scale = maxLongEdge / long;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function destQuadForSize(width: number, height: number): Quad {
  const right = Math.max(0, width - 1);
  const bottom = Math.max(0, height - 1);
  return {
    tl: { x: 0, y: 0 },
    tr: { x: right, y: 0 },
    br: { x: right, y: bottom },
    bl: { x: 0, y: bottom },
  };
}

function solveLinearSystem(matrix: number[][], rhs: number[]): number[] | null {
  const n = rhs.length;
  const a = matrix.map((row, i) => [...row, rhs[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row;
    }
    if (Math.abs(a[pivot][col]) < 1e-12) return null;
    if (pivot !== col) {
      const tmp = a[col];
      a[col] = a[pivot];
      a[pivot] = tmp;
    }
    const diag = a[col][col];
    for (let j = col; j <= n; j++) a[col][j] /= diag;
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = a[row][col];
      if (factor === 0) continue;
      for (let j = col; j <= n; j++) a[row][j] -= factor * a[col][j];
    }
  }
  return a.map((row) => row[n]);
}

/**
 * 8-DOF homography mapping `src` corners onto `dst` corners.
 * Solved with Gaussian elimination and partial pivoting.
 */
export function computeHomography(src: Quad, dst: Quad): Homography {
  const from = quadCorners(src);
  const to = quadCorners(dst);
  const matrix: number[][] = [];
  const rhs: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i];
    const { x: u, y: v } = to[i];
    matrix.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    rhs.push(u);
    matrix.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    rhs.push(v);
  }
  const solved = solveLinearSystem(matrix, rhs);
  if (!solved) {
    return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  }
  return [solved[0], solved[1], solved[2], solved[3], solved[4], solved[5], solved[6], solved[7], 1];
}

export function applyHomography(h: Homography, x: number, y: number): Point {
  const w = h[6] * x + h[7] * y + h[8];
  const denom = Math.abs(w) < 1e-12 ? (w < 0 ? -1e-12 : 1e-12) : w;
  return {
    x: (h[0] * x + h[1] * y + h[2]) / denom,
    y: (h[3] * x + h[4] * y + h[5]) / denom,
  };
}

function sampleBilinear(src: PixelBuffer, x: number, y: number): [number, number, number, number] {
  const { width, height, data } = src;
  if (width <= 0 || height <= 0) return [255, 255, 255, 255];
  const x0 = clamp(Math.floor(x), 0, width - 1);
  const y0 = clamp(Math.floor(y), 0, height - 1);
  const x1 = clamp(x0 + 1, 0, width - 1);
  const y1 = clamp(y0 + 1, 0, height - 1);
  const fx = clamp(x - x0, 0, 1);
  const fy = clamp(y - y0, 0, 1);
  const i00 = (y0 * width + x0) * 4;
  const i10 = (y0 * width + x1) * 4;
  const i01 = (y1 * width + x0) * 4;
  const i11 = (y1 * width + x1) * 4;
  const out: [number, number, number, number] = [0, 0, 0, 0];
  for (let c = 0; c < 4; c++) {
    const top = data[i00 + c] * (1 - fx) + data[i10 + c] * fx;
    const bottom = data[i01 + c] * (1 - fx) + data[i11 + c] * fx;
    out[c] = top * (1 - fy) + bottom * fy;
  }
  return out;
}

/**
 * Warp `src` so the given document quad becomes a rectangle of `outW` × `outH`.
 * Destination pixels are mapped back into the source with bilinear sampling.
 */
export function warpPerspective(src: PixelBuffer, quad: Quad, outW: number, outH: number): PixelBuffer {
  const width = Math.max(1, Math.round(outW));
  const height = Math.max(1, Math.round(outH));
  const dest = destQuadForSize(width, height);
  const inverse = computeHomography(dest, quad);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const srcPt = applyHomography(inverse, x, y);
      const sample = sampleBilinear(src, srcPt.x, srcPt.y);
      const i = (y * width + x) * 4;
      data[i] = sample[0];
      data[i + 1] = sample[1];
      data[i + 2] = sample[2];
      data[i + 3] = sample[3];
    }
  }
  return { width, height, data };
}

export type RotateDir = 1 | -1 | 90 | -90 | 180 | 270;

function normalizeTurns(dir: RotateDir): 0 | 1 | 2 | 3 {
  if (dir === 1 || dir === 90) return 1;
  if (dir === -1 || dir === -90 || dir === 270) return 3;
  if (dir === 180) return 2;
  return 0;
}

/** Rotate by 90° steps. `1` / `90` is clockwise; `-1` / `-90` / `270` is counter-clockwise. */
export function rotate90(buf: PixelBuffer, dir: RotateDir = 1): PixelBuffer {
  const turns = normalizeTurns(dir);
  if (turns === 0) {
    return { width: buf.width, height: buf.height, data: new Uint8ClampedArray(buf.data) };
  }
  if (turns === 2) {
    const data = new Uint8ClampedArray(buf.data.length);
    const last = buf.width * buf.height - 1;
    for (let p = 0; p < buf.width * buf.height; p++) {
      const s = p * 4;
      const d = (last - p) * 4;
      data[d] = buf.data[s];
      data[d + 1] = buf.data[s + 1];
      data[d + 2] = buf.data[s + 2];
      data[d + 3] = buf.data[s + 3];
    }
    return { width: buf.width, height: buf.height, data };
  }
  const width = buf.height;
  const height = buf.width;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < buf.height; y++) {
    for (let x = 0; x < buf.width; x++) {
      const s = (y * buf.width + x) * 4;
      const dx = turns === 1 ? buf.height - 1 - y : y;
      const dy = turns === 1 ? x : buf.width - 1 - x;
      const d = (dy * width + dx) * 4;
      data[d] = buf.data[s];
      data[d + 1] = buf.data[s + 1];
      data[d + 2] = buf.data[s + 2];
      data[d + 3] = buf.data[s + 3];
    }
  }
  return { width, height, data };
}

export function rotateQuad90(quad: Quad, width: number, height: number, dir: RotateDir = 1): { quad: Quad; width: number; height: number } {
  const turns = normalizeTurns(dir);
  const rotatePoint = (p: Point, w: number, h: number, t: 0 | 1 | 2 | 3): Point => {
    if (t === 1) return { x: h - 1 - p.y, y: p.x };
    if (t === 2) return { x: w - 1 - p.x, y: h - 1 - p.y };
    if (t === 3) return { x: p.y, y: w - 1 - p.x };
    return { ...p };
  };
  let next = cloneQuad(quad);
  let w = width;
  let h = height;
  for (let i = 0; i < turns; i++) {
    const tl = rotatePoint(next.tl, w, h, 1);
    const tr = rotatePoint(next.tr, w, h, 1);
    const br = rotatePoint(next.br, w, h, 1);
    const bl = rotatePoint(next.bl, w, h, 1);
    // After a clockwise turn the old top-left becomes top-right, so relabel to keep tl/tr/br/bl.
    next = { tl: bl, tr: tl, br: tr, bl: br };
    const swapped = w;
    w = h;
    h = swapped;
  }
  return { quad: next, width: w, height: h };
}

/** Downscale with box sampling so detection stays fast on phone photos. */
export function downscaleBuffer(src: PixelBuffer, maxEdge: number): { buffer: PixelBuffer; scaleX: number; scaleY: number } {
  const long = Math.max(src.width, src.height);
  if (long <= maxEdge) {
    return {
      buffer: { width: src.width, height: src.height, data: new Uint8ClampedArray(src.data) },
      scaleX: 1,
      scaleY: 1,
    };
  }
  const scale = maxEdge / long;
  const width = Math.max(1, Math.round(src.width * scale));
  const height = Math.max(1, Math.round(src.height * scale));
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const sy0 = Math.floor((y * src.height) / height);
    const sy1 = Math.max(sy0 + 1, Math.floor(((y + 1) * src.height) / height));
    for (let x = 0; x < width; x++) {
      const sx0 = Math.floor((x * src.width) / width);
      const sx1 = Math.max(sx0 + 1, Math.floor(((x + 1) * src.width) / width));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let n = 0;
      for (let sy = sy0; sy < sy1 && sy < src.height; sy++) {
        for (let sx = sx0; sx < sx1 && sx < src.width; sx++) {
          const i = (sy * src.width + sx) * 4;
          r += src.data[i];
          g += src.data[i + 1];
          b += src.data[i + 2];
          a += src.data[i + 3];
          n++;
        }
      }
      const o = (y * width + x) * 4;
      const d = Math.max(1, n);
      data[o] = r / d;
      data[o + 1] = g / d;
      data[o + 2] = b / d;
      data[o + 3] = a / d;
    }
  }
  return { buffer: { width, height, data }, scaleX: src.width / width, scaleY: src.height / height };
}

export function cloneBuffer(src: PixelBuffer): PixelBuffer {
  return { width: src.width, height: src.height, data: new Uint8ClampedArray(src.data) };
}
