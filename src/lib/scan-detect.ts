/**
 * Document-quad detection for the built-in camera scanner.
 *
 * Downscale, grayscale, blur, then find the largest bright paper region and fit
 * four corners from extreme points along the diagonals. Falls back to a 3% inset
 * of the full image when no page-like region is found.
 */

import { estimatePaper, luminance, type PixelBuffer } from "./snip-cleanup";
import {
  clampQuad,
  downscaleBuffer,
  fallbackQuad,
  scaleQuad,
  type Point,
  type Quad,
} from "./scan-warp";

export const DETECT_MAX_EDGE = 512;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = clamp(Math.round((sorted.length - 1) * p), 0, sorted.length - 1);
  return sorted[index];
}

function toGray(buf: PixelBuffer): Float32Array {
  const gray = new Float32Array(buf.width * buf.height);
  for (let p = 0; p < gray.length; p++) {
    const i = p * 4;
    gray[p] = luminance(buf.data[i], buf.data[i + 1], buf.data[i + 2]);
  }
  return gray;
}

function boxBlur(gray: Float32Array, width: number, height: number, radius = 1): Float32Array {
  const out = new Float32Array(gray.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let n = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        for (let dx = -radius; dx <= radius; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= width) continue;
          sum += gray[yy * width + xx];
          n++;
        }
      }
      out[y * width + x] = sum / Math.max(1, n);
    }
  }
  return out;
}

function sobelMagnitude(gray: Float32Array, width: number, height: number): Float32Array {
  const mag = new Float32Array(gray.length);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const gx =
        -gray[i - width - 1] +
        gray[i - width + 1] -
        2 * gray[i - 1] +
        2 * gray[i + 1] -
        gray[i + width - 1] +
        gray[i + width + 1];
      const gy =
        -gray[i - width - 1] -
        2 * gray[i - width] -
        gray[i - width + 1] +
        gray[i + width - 1] +
        2 * gray[i + width] +
        gray[i + width + 1];
      mag[i] = Math.hypot(gx, gy);
    }
  }
  return mag;
}

function borderValues(gray: Float32Array, width: number, height: number): number[] {
  const values: number[] = [];
  for (let x = 0; x < width; x++) {
    values.push(gray[x], gray[(height - 1) * width + x]);
  }
  for (let y = 1; y < height - 1; y++) {
    values.push(gray[y * width], gray[y * width + width - 1]);
  }
  return values;
}

/**
 * Flood-fill from the image border through dark / non-paper pixels, then keep
 * the largest remaining component. Interior ink holes stay part of the page.
 */
function paperMask(
  gray: Float32Array,
  edges: Float32Array,
  width: number,
  height: number,
  threshold: number,
): Uint8Array {
  const count = width * height;
  const bright = new Uint8Array(count);
  const edgeCut = percentile(Array.from(edges), 0.82);
  for (let p = 0; p < count; p++) {
    bright[p] = gray[p] >= threshold || (gray[p] >= threshold - 18 && edges[p] < edgeCut) ? 1 : 0;
  }

  const background = new Uint8Array(count);
  const stack: number[] = [];
  const pushBg = (p: number) => {
    if (background[p] || bright[p]) return;
    background[p] = 1;
    stack.push(p);
  };
  for (let x = 0; x < width; x++) {
    pushBg(x);
    pushBg((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    pushBg(y * width);
    pushBg(y * width + width - 1);
  }
  while (stack.length) {
    const p = stack.pop()!;
    const x = p % width;
    const y = (p - x) / width;
    if (x > 0) pushBg(p - 1);
    if (x + 1 < width) pushBg(p + 1);
    if (y > 0) pushBg(p - width);
    if (y + 1 < height) pushBg(p + width);
  }

  const labels = new Int32Array(count).fill(-1);
  let bestLabel = -1;
  let bestArea = 0;
  let nextLabel = 0;
  for (let start = 0; start < count; start++) {
    if (background[start] || labels[start] !== -1) continue;
    const label = nextLabel++;
    let area = 0;
    labels[start] = label;
    stack.push(start);
    while (stack.length) {
      const p = stack.pop()!;
      area++;
      const x = p % width;
      const y = (p - x) / width;
      const neighbours = [p - 1, p + 1, p - width, p + width];
      if (x === 0) neighbours[0] = -1;
      if (x + 1 === width) neighbours[1] = -1;
      if (y === 0) neighbours[2] = -1;
      if (y + 1 === height) neighbours[3] = -1;
      for (const q of neighbours) {
        if (q < 0 || background[q] || labels[q] !== -1) continue;
        labels[q] = label;
        stack.push(q);
      }
    }
    if (area > bestArea) {
      bestArea = area;
      bestLabel = label;
    }
  }

  const mask = new Uint8Array(count);
  if (bestLabel < 0 || bestArea < count * 0.12) return mask;
  for (let p = 0; p < count; p++) mask[p] = labels[p] === bestLabel ? 1 : 0;
  return mask;
}

function extremeCorners(mask: Uint8Array, width: number, height: number): Quad | null {
  let minSum = Infinity;
  let maxSum = -Infinity;
  let minDiff = Infinity;
  let maxDiff = -Infinity;
  let tl: Point | null = null;
  let br: Point | null = null;
  let tr: Point | null = null;
  let bl: Point | null = null;
  let found = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask[y * width + x]) continue;
      found++;
      const sum = x + y;
      const diff = x - y;
      if (sum < minSum) {
        minSum = sum;
        tl = { x, y };
      }
      if (sum > maxSum) {
        maxSum = sum;
        br = { x, y };
      }
      if (diff > maxDiff) {
        maxDiff = diff;
        tr = { x, y };
      }
      if (diff < minDiff) {
        minDiff = diff;
        bl = { x, y };
      }
    }
  }
  if (!tl || !tr || !br || !bl || found < 16) return null;
  const area = Math.abs((tl.x * tr.y + tr.x * br.y + br.x * bl.y + bl.x * tl.y) - (tl.y * tr.x + tr.y * br.x + br.y * bl.x + bl.y * tl.x)) / 2;
  if (area < width * height * 0.1) return null;
  return { tl, tr, br, bl };
}

function insetIfFullFrame(quad: Quad, width: number, height: number): Quad {
  const fallback = fallbackQuad(width, height, 0.03);
  const covers =
    quad.tl.x <= 1 &&
    quad.tl.y <= 1 &&
    quad.tr.x >= width - 2 &&
    quad.br.y >= height - 2 &&
    quad.bl.x <= 1;
  return covers ? fallback : quad;
}

/**
 * Detect the document quad in a photo. Returns null when the page cannot be
 * told apart from the background; callers should then use `fallbackQuad`.
 */
export function detectDocumentQuad(buf: PixelBuffer): Quad | null {
  if (buf.width < 8 || buf.height < 8) return null;
  const { buffer, scaleX, scaleY } = downscaleBuffer(buf, DETECT_MAX_EDGE);
  const gray = boxBlur(toGray(buffer), buffer.width, buffer.height, 1);
  const edges = sobelMagnitude(gray, buffer.width, buffer.height);
  const paper = estimatePaper(buffer);
  const border = borderValues(gray, buffer.width, buffer.height);
  const bg = percentile(border, 0.35);
  const paperLum = Math.max(paper.globalLum, percentile(Array.from(gray), 0.9));
  if (paperLum - bg < 22) return null;
  const threshold = bg + (paperLum - bg) * 0.42;
  const mask = paperMask(gray, edges, buffer.width, buffer.height, threshold);
  const detected = extremeCorners(mask, buffer.width, buffer.height);
  if (!detected) return null;
  const scaled = clampQuad(scaleQuad(detected, scaleX, scaleY), buf.width, buf.height);
  return insetIfFullFrame(scaled, buf.width, buf.height);
}

/** Detect a page, or use a 3% inset of the full photo when detection fails. */
export function detectDocumentQuadOrFallback(buf: PixelBuffer): Quad {
  return detectDocumentQuad(buf) ?? fallbackQuad(buf.width, buf.height);
}
