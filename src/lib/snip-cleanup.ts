/**
 * Paper-to-transparent cleanup for snipped icons (Phase 2, Icon Sniper).
 *
 * Pure pixel algorithms on `ImageData`-like buffers, so they run in the browser and in
 * unit tests without a canvas. Pipeline (`cleanSnip`):
 *
 * 1. Estimate the paper colour, globally and per tile, so warm, grey, or uneven scanned
 *    paper is handled (not only pure white).
 * 2. Turn each pixel's distance from its local paper into a smooth alpha ramp: paper
 *    becomes fully transparent, dark ink stays opaque, and soft pencil/marker shading
 *    keeps a proportional, semi-transparent alpha.
 * 3. Un-premultiply (de-halo) the colour against the paper tone so semi-transparent
 *    shading does not carry a pale fringe onto other backgrounds.
 * 4. Remove tiny isolated scanner specks (connected components smaller than a limit).
 * 5. Tightly trim the transparent border to the visible ink and shading, plus a small margin.
 */

export interface PixelBuffer {
  width: number;
  height: number;
  /** RGBA, 4 bytes per pixel, row-major. */
  data: Uint8ClampedArray;
}

export type RGB = [number, number, number];

/** Settings for paper-to-transparent removal (see SKILLS.md ontology: PaperCleanupSettings). */
export interface PaperCleanupSettings {
  /** Remove the paper into transparency. Off keeps the original snip (only trim/eraser apply). */
  transparentPaper: boolean;
  /** 0–100. How far from the paper tone a pixel must be before it starts to show. */
  paperCutoff: number;
  /** 0–100. Higher keeps lighter shading and makes the fade softer. */
  shadingSoftness: number;
  /** Remove tiny isolated specks. */
  strayCleanup: boolean;
  /** 0–100. Higher removes larger specks. */
  strayStrength: number;
  /** Crop transparent margins to the outermost visible strokes. */
  tightTrim: boolean;
  /** Transparent margin kept around the drawing when trimming, in pixels. */
  trimMargin: number;
}

export const DEFAULT_PAPER_CLEANUP: PaperCleanupSettings = {
  transparentPaper: true,
  paperCutoff: 12,
  shadingSoftness: 60,
  strayCleanup: true,
  strayStrength: 40,
  tightTrim: true,
  trimMargin: 3,
};

/** The spec's single slider positions: Crisp ink, Keep shading (default), Original. */
export type CleanupPreset = "crisp" | "shading" | "original";

export function presetSettings(preset: CleanupPreset, base: PaperCleanupSettings = DEFAULT_PAPER_CLEANUP): PaperCleanupSettings {
  if (preset === "crisp") return { ...base, transparentPaper: true, paperCutoff: 60, shadingSoftness: 15 };
  if (preset === "original") return { ...base, transparentPaper: false };
  return { ...base, transparentPaper: true, paperCutoff: 12, shadingSoftness: 60 };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function clampSettings(settings: Partial<PaperCleanupSettings> | undefined): PaperCleanupSettings {
  const s = { ...DEFAULT_PAPER_CLEANUP, ...(settings ?? {}) };
  return {
    transparentPaper: s.transparentPaper !== false,
    paperCutoff: clamp(Number.isFinite(s.paperCutoff) ? s.paperCutoff : DEFAULT_PAPER_CLEANUP.paperCutoff, 0, 100),
    shadingSoftness: clamp(Number.isFinite(s.shadingSoftness) ? s.shadingSoftness : DEFAULT_PAPER_CLEANUP.shadingSoftness, 0, 100),
    strayCleanup: s.strayCleanup !== false,
    strayStrength: clamp(Number.isFinite(s.strayStrength) ? s.strayStrength : DEFAULT_PAPER_CLEANUP.strayStrength, 0, 100),
    tightTrim: s.tightTrim !== false,
    trimMargin: clamp(Math.round(Number.isFinite(s.trimMargin) ? s.trimMargin : DEFAULT_PAPER_CLEANUP.trimMargin), 0, 64),
  };
}

export function luminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 255;
  const sorted = [...values].sort((a, b) => a - b);
  const index = clamp(Math.round((sorted.length - 1) * p), 0, sorted.length - 1);
  return sorted[index];
}

function median(values: number[]): number {
  return percentile(values, 0.5);
}

/**
 * Paper colour of a set of pixels: the median colour of the pixels whose luminance is at or
 * above the given percentile. Ink and shading are darker than paper, so the bright pixels
 * are the paper, even when the snip is mostly drawing.
 */
function paperFromIndices(data: Uint8ClampedArray, indices: number[], p: number): { colour: RGB; lum: number } | null {
  if (indices.length === 0) return null;
  const lums = indices.map((i) => luminance(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]));
  const cut = percentile(lums, p);
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  for (let k = 0; k < indices.length; k++) {
    if (lums[k] < cut - 0.5) continue;
    const i = indices[k] * 4;
    // Fully transparent source pixels are not paper.
    if (data[i + 3] === 0) continue;
    rs.push(data[i]);
    gs.push(data[i + 1]);
    bs.push(data[i + 2]);
  }
  if (rs.length === 0) return null;
  const colour: RGB = [median(rs), median(gs), median(bs)];
  return { colour, lum: luminance(colour[0], colour[1], colour[2]) };
}

export interface PaperEstimate {
  /** Overall paper colour of the snip. */
  global: RGB;
  globalLum: number;
  /** Per-pixel paper colour (handles uneven lighting), 3 floats per pixel. */
  map: Float32Array;
}

/** Estimate paper colour globally and on a smooth tile grid for uneven scans. */
export function estimatePaper(src: PixelBuffer): PaperEstimate {
  const { width, height, data } = src;
  const count = width * height;
  const all = new Array<number>(count);
  for (let i = 0; i < count; i++) all[i] = i;

  // Border pixels are the most reliable paper sample; fall back to the whole snip.
  const band = Math.max(1, Math.round(Math.min(width, height) * 0.04));
  const border: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x < band || y < band || x >= width - band || y >= height - band) border.push(y * width + x);
    }
  }
  const borderPaper = paperFromIndices(data, border, 0.7);
  const wholePaper = paperFromIndices(data, all, 0.85);
  let global: RGB = [255, 255, 255];
  if (borderPaper && wholePaper) {
    // If a drawing touches the border a lot, the whole-snip estimate is brighter and safer.
    global = borderPaper.lum >= wholePaper.lum - 12 ? borderPaper.colour : wholePaper.colour;
  } else if (borderPaper || wholePaper) {
    global = (borderPaper ?? wholePaper)!.colour;
  }
  const globalLum = luminance(global[0], global[1], global[2]);

  // Tile grid: local paper per tile, so unevenly lit scans are handled.
  const tile = clamp(Math.round(Math.min(width, height) / 6), 16, 96);
  const cols = Math.max(1, Math.ceil(width / tile));
  const rows = Math.max(1, Math.ceil(height / tile));
  const tileLum: (number | null)[] = new Array(cols * rows).fill(null);
  const tileRgb: (RGB | null)[] = new Array(cols * rows).fill(null);
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const idx: number[] = [];
      for (let y = ty * tile; y < Math.min(height, (ty + 1) * tile); y++) {
        for (let x = tx * tile; x < Math.min(width, (tx + 1) * tile); x++) idx.push(y * width + x);
      }
      const est = paperFromIndices(data, idx, 0.8);
      if (!est) continue;
      tileLum[ty * cols + tx] = est.lum;
      tileRgb[ty * cols + tx] = est.colour;
    }
  }
  // Paper brightness changes slowly across a scan, while shading and ink are local dips.
  // A tile is paper if it is close to the overall paper tone, or close to the brightest
  // nearby tile (shadowed paper next to lit paper). A tile of shading is darker than both.
  const isPaperTile = new Array<boolean>(cols * rows).fill(false);
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const lum = tileLum[ty * cols + tx];
      if (lum === null) continue;
      if (lum >= globalLum - 14) {
        isPaperTile[ty * cols + tx] = true;
        continue;
      }
      if (lum < globalLum - 40) continue;
      let neighbourMax = -Infinity;
      for (let ny = Math.max(0, ty - 2); ny <= Math.min(rows - 1, ty + 2); ny++) {
        for (let nx = Math.max(0, tx - 2); nx <= Math.min(cols - 1, tx + 2); nx++) {
          const n = tileLum[ny * cols + nx];
          if (n !== null) neighbourMax = Math.max(neighbourMax, n);
        }
      }
      if (lum >= neighbourMax - 10) isPaperTile[ty * cols + tx] = true;
    }
  }
  // Spread "paper" status along smooth gradients (shadowed edges far from bright paper).
  for (let pass = 0; pass < cols + rows; pass++) {
    let changed = false;
    for (let ty = 0; ty < rows; ty++) {
      for (let tx = 0; tx < cols; tx++) {
        const k = ty * cols + tx;
        const lum = tileLum[k];
        if (isPaperTile[k] || lum === null || lum < globalLum - 40) continue;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = tx + dx;
          const ny = ty + dy;
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          const nk = ny * cols + nx;
          const nl = tileLum[nk];
          if (isPaperTile[nk] && nl !== null && lum >= nl - 10) {
            isPaperTile[k] = true;
            changed = true;
            break;
          }
        }
      }
    }
    if (!changed) break;
  }
  const tileColours: RGB[] = new Array(cols * rows);
  for (let k = 0; k < cols * rows; k++) {
    tileColours[k] = isPaperTile[k] && tileRgb[k] ? (tileRgb[k] as RGB) : global;
  }

  const map = new Float32Array(count * 3);
  for (let y = 0; y < height; y++) {
    const fy = clamp((y + 0.5) / tile - 0.5, 0, rows - 1);
    const y0 = Math.floor(fy);
    const y1 = Math.min(rows - 1, y0 + 1);
    const wy = fy - y0;
    for (let x = 0; x < width; x++) {
      const fx = clamp((x + 0.5) / tile - 0.5, 0, cols - 1);
      const x0 = Math.floor(fx);
      const x1 = Math.min(cols - 1, x0 + 1);
      const wx = fx - x0;
      const c00 = tileColours[y0 * cols + x0];
      const c10 = tileColours[y0 * cols + x1];
      const c01 = tileColours[y1 * cols + x0];
      const c11 = tileColours[y1 * cols + x1];
      const o = (y * width + x) * 3;
      for (let c = 0; c < 3; c++) {
        const top = c00[c] * (1 - wx) + c10[c] * wx;
        const bottom = c01[c] * (1 - wx) + c11[c] * wx;
        map[o + c] = top * (1 - wy) + bottom * wy;
      }
    }
  }
  return { global, globalLum, map };
}

/** Ink amount (relative darkness) treated as fully opaque pencil/pen. */
const INK_REFERENCE = 0.62;

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Map the sliders to ramp positions in "ink amount" units (0 = paper, 1 = solid black ink).
 * `high` is where strokes become fully opaque; higher softness lowers it so mid-tone shading
 * reaches stronger alpha, while `low` is where paper stops being fully transparent.
 */
export function rampBounds(settings: PaperCleanupSettings): { low: number; high: number } {
  const low = 0.012 + (settings.paperCutoff / 100) * 0.22;
  const high = 0.9 - (settings.shadingSoftness / 100) * 0.62;
  return { low, high: Math.max(low + 0.05, high) };
}

/**
 * Replace the paper with transparency using a smooth ramp, and de-halo edge colours.
 * Returns a new buffer; the input is not modified.
 */
export function removePaper(src: PixelBuffer, settings: PaperCleanupSettings, paper = estimatePaper(src)): PixelBuffer {
  const { width, height, data } = src;
  const out = new Uint8ClampedArray(data.length);
  const { low, high } = rampBounds(settings);
  for (let p = 0; p < width * height; p++) {
    const i = p * 4;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const srcAlpha = data[i + 3] / 255;
    const pr = paper.map[p * 3];
    const pg = paper.map[p * 3 + 1];
    const pb = paper.map[p * 3 + 2];
    const paperLum = Math.max(1, luminance(pr, pg, pb));
    const lum = luminance(r, g, b);
    // Darkness relative to the local paper.
    const darkness = clamp((paperLum - lum) / paperLum, 0, 1);
    // Colour difference catches coloured markers that are not much darker than paper.
    const colourDist = Math.sqrt((r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2) / (Math.sqrt(3) * 255);
    const ink = Math.max(darkness, colourDist * 0.9);
    let alpha = smoothstep(low, high, ink);
    // How much of the pixel is ink rather than paper. For dark pencil/pen this tracks the
    // physical coverage, so it is the right alpha for keeping shading proportional.
    const coverage = clamp(ink / INK_REFERENCE, 0, 1);
    // Keep shading proportional to how much ink is on the paper, while the ramp decides
    // where paper ends and full ink begins.
    // Lift light and mid-tone shading so it stays visible, while keeping it proportional:
    // lighter shading still gets lower alpha than darker shading.
    if (alpha > 0 && alpha < 1) alpha = Math.pow(alpha, 0.5) * Math.min(1, 0.35 + coverage);
    // Very faint residue below ~2% is treated as paper.
    if (alpha < 0.02) alpha = 0;
    alpha *= srcAlpha;

    if (alpha <= 0) {
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = 0;
      out[i + 3] = 0;
      continue;
    }
    // Un-premultiply: observed = a * ink + (1 - a) * paper  =>  ink = (observed - (1 - a) * paper) / a
    // De-halo with the coverage estimate (not the display ramp), so partial shading keeps
    // its own colour instead of being pushed to black or left with a pale paper fringe.
    const a = Math.max(coverage, 0.08);
    const unmix = (obs: number, paperC: number) => {
      const v = (obs - (1 - a) * paperC) / a;
      // Never brighten beyond the observed pixel; never darker than the ink could be.
      return clamp(v, 0, 255);
    };
    out[i] = unmix(r, pr);
    out[i + 1] = unmix(g, pg);
    out[i + 2] = unmix(b, pb);
    out[i + 3] = Math.round(alpha * 255);
  }
  return { width, height, data: out };
}

/** Largest speck area (in pixels) removed at a given stray strength, scaled to the snip size. */
export function speckAreaLimit(width: number, height: number, strength: number): number {
  if (strength <= 0) return 0;
  const scale = Math.max(1, Math.min(width, height) / 300);
  const base = (strength / 100) * 20; // up to 20 px at strength 100 on a 300 px snip
  return Math.max(1, Math.round(base * scale * scale));
}

/**
 * Remove tiny isolated specks: 8-connected groups of visible pixels whose area is at most
 * the limit. Larger shading, stippling dots in clusters, and strokes are kept.
 */
export function removeSpecks(src: PixelBuffer, maxArea: number, visibleAlpha = 10): { buffer: PixelBuffer; removed: number } {
  const { width, height, data } = src;
  if (maxArea <= 0) return { buffer: { width, height, data: new Uint8ClampedArray(data) }, removed: 0 };
  const count = width * height;
  const labels = new Int32Array(count).fill(-1);
  const out = new Uint8ClampedArray(data);
  const stack: number[] = [];
  let removed = 0;
  for (let start = 0; start < count; start++) {
    if (labels[start] !== -1 || data[start * 4 + 3] < visibleAlpha) continue;
    const members: number[] = [];
    labels[start] = start;
    stack.push(start);
    while (stack.length) {
      const p = stack.pop()!;
      members.push(p);
      const x = p % width;
      const y = (p - x) / width;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const q = ny * width + nx;
          if (labels[q] !== -1 || data[q * 4 + 3] < visibleAlpha) continue;
          labels[q] = start;
          stack.push(q);
        }
      }
    }
    if (members.length <= maxArea) {
      removed++;
      for (const p of members) {
        out[p * 4] = 0;
        out[p * 4 + 1] = 0;
        out[p * 4 + 2] = 0;
        out[p * 4 + 3] = 0;
      }
    }
  }
  return { buffer: { width, height, data: out }, removed };
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Bounding box of pixels with alpha above the threshold, or null if nothing is visible. */
export function visibleBounds(src: PixelBuffer, threshold = 8): Bounds | null {
  const { width, height, data } = src;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

export function cropBuffer(src: PixelBuffer, bounds: Bounds): PixelBuffer {
  const x0 = clamp(Math.floor(bounds.x), 0, src.width);
  const y0 = clamp(Math.floor(bounds.y), 0, src.height);
  const x1 = clamp(Math.ceil(bounds.x + bounds.width), x0, src.width);
  const y1 = clamp(Math.ceil(bounds.y + bounds.height), y0, src.height);
  const width = Math.max(1, x1 - x0);
  const height = Math.max(1, y1 - y0);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const sy = y0 + y;
    if (sy >= src.height) break;
    for (let x = 0; x < width; x++) {
      const sx = x0 + x;
      if (sx >= src.width) break;
      const si = (sy * src.width + sx) * 4;
      const di = (y * width + x) * 4;
      data[di] = src.data[si];
      data[di + 1] = src.data[si + 1];
      data[di + 2] = src.data[si + 2];
      data[di + 3] = src.data[si + 3];
    }
  }
  return { width, height, data };
}

/** Tightly crop to the visible drawing, keeping a small transparent margin. */
export function tightTrim(src: PixelBuffer, margin = 3, threshold = 8): PixelBuffer {
  const bounds = visibleBounds(src, threshold);
  if (!bounds) return { width: src.width, height: src.height, data: new Uint8ClampedArray(src.data) };
  const x = Math.max(0, bounds.x - margin);
  const y = Math.max(0, bounds.y - margin);
  const right = Math.min(src.width, bounds.x + bounds.width + margin);
  const bottom = Math.min(src.height, bounds.y + bounds.height + margin);
  return cropBuffer(src, { x, y, width: right - x, height: bottom - y });
}

/** Apply an eraser mask (1 = erased) in the snip's own pixel coordinates. */
export function applyEraseMask(src: PixelBuffer, mask: Uint8Array | null | undefined): PixelBuffer {
  const data = new Uint8ClampedArray(src.data);
  if (mask && mask.length === src.width * src.height) {
    for (let p = 0; p < mask.length; p++) {
      if (!mask[p]) continue;
      data[p * 4] = 0;
      data[p * 4 + 1] = 0;
      data[p * 4 + 2] = 0;
      data[p * 4 + 3] = 0;
    }
  }
  return { width: src.width, height: src.height, data };
}

export interface CleanResult {
  buffer: PixelBuffer;
  paper: RGB;
  specksRemoved: number;
  /** Where the returned (possibly trimmed) buffer starts inside the original snip. */
  offset: { x: number; y: number };
}

/** Full cleanup pipeline for a snipped region. */
export function cleanSnip(
  src: PixelBuffer,
  settingsInput: Partial<PaperCleanupSettings> = {},
  eraseMask?: Uint8Array | null,
): CleanResult {
  const settings = clampSettings(settingsInput);
  const paper = estimatePaper(src);
  let offset = { x: 0, y: 0 };
  let buffer: PixelBuffer = settings.transparentPaper
    ? removePaper(src, settings, paper)
    : { width: src.width, height: src.height, data: new Uint8ClampedArray(src.data) };
  buffer = applyEraseMask(buffer, eraseMask);
  let specksRemoved = 0;
  if (settings.transparentPaper && settings.strayCleanup) {
    const result = removeSpecks(buffer, speckAreaLimit(src.width, src.height, settings.strayStrength));
    buffer = result.buffer;
    specksRemoved = result.removed;
  }
  if (settings.tightTrim) {
    if (settings.transparentPaper) {
      const bounds = visibleBounds(buffer);
      if (bounds) offset = { x: Math.max(0, bounds.x - settings.trimMargin), y: Math.max(0, bounds.y - settings.trimMargin) };
      buffer = tightTrim(buffer, settings.trimMargin);
    } else {
      // With the original paper kept, trim using where the ink would be.
      const ink = applyEraseMask(removePaper(src, { ...settings, paperCutoff: Math.max(settings.paperCutoff, 12) }, paper), eraseMask);
      const bounds = visibleBounds(ink);
      if (bounds) {
        const m = settings.trimMargin;
        const x = Math.max(0, bounds.x - m);
        const y = Math.max(0, bounds.y - m);
        offset = { x, y };
        buffer = cropBuffer(buffer, {
          x,
          y,
          width: Math.min(src.width, bounds.x + bounds.width + m) - x,
          height: Math.min(src.height, bounds.y + bounds.height + m) - y,
        });
      }
    }
  }
  return { buffer, paper: paper.global, specksRemoved, offset };
}
