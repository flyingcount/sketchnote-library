import { describe, expect, it } from "vitest";
import {
  DEFAULT_PAPER_CLEANUP,
  cleanSnip,
  estimatePaper,
  presetSettings,
  removePaper,
  removeSpecks,
  speckAreaLimit,
  tightTrim,
  visibleBounds,
  type PixelBuffer,
} from "./snip-cleanup";

const PAPER: [number, number, number] = [244, 238, 224]; // slightly warm off-white scanned paper

function makeImage(width: number, height: number, paper = PAPER, uneven = false): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const shade = uneven ? Math.round((x / width) * 18) : 0; // lighting gradient
      const i = (y * width + x) * 4;
      data[i] = paper[0] - shade;
      data[i + 1] = paper[1] - shade;
      data[i + 2] = paper[2] - shade;
      data[i + 3] = 255;
    }
  }
  return { width, height, data };
}

function setPixel(img: PixelBuffer, x: number, y: number, rgb: [number, number, number]) {
  const i = (y * img.width + x) * 4;
  img.data[i] = rgb[0];
  img.data[i + 1] = rgb[1];
  img.data[i + 2] = rgb[2];
  img.data[i + 3] = 255;
}

function fillRect(img: PixelBuffer, x0: number, y0: number, x1: number, y1: number, rgb: [number, number, number]) {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) setPixel(img, x, y, rgb);
}

function alphaAt(img: PixelBuffer, x: number, y: number): number {
  return img.data[(y * img.width + x) * 4 + 3];
}

function rgbAt(img: PixelBuffer, x: number, y: number): [number, number, number] {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
}

/** Scanned-style snip: warm paper, dark ink square, mid-tone soft shading, one stray speck. */
function scannedSnip(uneven = false): PixelBuffer {
  const img = makeImage(120, 100, PAPER, uneven);
  fillRect(img, 30, 30, 50, 50, [35, 32, 30]); // dark ink
  fillRect(img, 55, 30, 85, 60, [176, 170, 160]); // soft pencil shading
  setPixel(img, 100, 80, [60, 58, 55]); // stray scanner speck
  return img;
}

describe("paper estimation", () => {
  it("finds warm off-white paper rather than assuming pure white", () => {
    const paper = estimatePaper(scannedSnip());
    expect(paper.global[0]).toBeGreaterThan(235);
    expect(paper.global[0]).toBeLessThan(250);
    expect(paper.global[2]).toBeLessThan(paper.global[0] - 10); // warm: blue lower than red
  });
});

describe("paper-to-transparent shading ramp", () => {
  it("makes paper transparent, keeps dark ink opaque, and keeps soft shading semi-transparent", () => {
    const src = scannedSnip();
    const out = removePaper(src, DEFAULT_PAPER_CLEANUP);
    expect(alphaAt(out, 5, 5)).toBe(0);
    expect(alphaAt(out, 110, 10)).toBe(0);
    expect(alphaAt(out, 40, 40)).toBeGreaterThanOrEqual(245);
    const shade = alphaAt(out, 70, 45);
    expect(shade).toBeGreaterThan(20);
    expect(shade).toBeLessThan(235);
  });

  it("handles uneven lighting across the scan", () => {
    const out = removePaper(scannedSnip(true), DEFAULT_PAPER_CLEANUP);
    expect(alphaAt(out, 3, 50)).toBe(0);
    expect(alphaAt(out, 116, 50)).toBe(0);
    expect(alphaAt(out, 40, 40)).toBeGreaterThanOrEqual(240);
    const shade = alphaAt(out, 70, 45);
    expect(shade).toBeGreaterThan(10);
    expect(shade).toBeLessThan(240);
  });

  it("gives lighter shading lower alpha than darker shading (smooth, not 1-bit)", () => {
    const img = makeImage(100, 80);
    fillRect(img, 10, 10, 30, 70, [205, 200, 188]); // light shading
    fillRect(img, 40, 10, 60, 70, [160, 155, 146]); // medium shading
    fillRect(img, 70, 10, 90, 70, [110, 106, 100]); // dark shading
    const out = removePaper(img, DEFAULT_PAPER_CLEANUP);
    const light = alphaAt(out, 20, 40);
    const medium = alphaAt(out, 50, 40);
    const dark = alphaAt(out, 80, 40);
    expect(light).toBeLessThan(medium);
    expect(medium).toBeLessThan(dark);
    expect(light).toBeGreaterThan(0);
  });

  it("de-halos semi-transparent shading by removing the paper tone from its colour", () => {
    const img = makeImage(100, 80);
    // Grey pencil shading blended 50% over warm paper.
    const blended: [number, number, number] = [
      Math.round(0.5 * 90 + 0.5 * PAPER[0]),
      Math.round(0.5 * 90 + 0.5 * PAPER[1]),
      Math.round(0.5 * 90 + 0.5 * PAPER[2]),
    ];
    fillRect(img, 30, 20, 70, 60, blended);
    const out = removePaper(img, DEFAULT_PAPER_CLEANUP);
    const [r, g, b] = rgbAt(out, 50, 40);
    // Un-premultiplied colour should be close to the pencil grey, not the pale blend.
    expect(Math.abs(r - 90)).toBeLessThan(30);
    expect(Math.abs(g - 90)).toBeLessThan(30);
    expect(Math.abs(b - 90)).toBeLessThan(30);
    expect(r).toBeLessThan(blended[0] - 20);
  });

  it("shading softness keeps lighter shading; crisp ink drops it", () => {
    const img = makeImage(100, 80);
    fillRect(img, 30, 20, 70, 60, [214, 208, 196]); // very light shading
    const soft = removePaper(img, { ...DEFAULT_PAPER_CLEANUP, shadingSoftness: 90, paperCutoff: 10 });
    const crisp = removePaper(img, presetSettings("crisp"));
    expect(alphaAt(soft, 50, 40)).toBeGreaterThan(alphaAt(crisp, 50, 40));
  });

  it("higher paper cutoff removes more near-paper noise", () => {
    const img = makeImage(100, 80);
    fillRect(img, 30, 20, 70, 60, [226, 220, 207]); // faint paper texture
    const low = removePaper(img, { ...DEFAULT_PAPER_CLEANUP, paperCutoff: 5 });
    const high = removePaper(img, { ...DEFAULT_PAPER_CLEANUP, paperCutoff: 80 });
    expect(alphaAt(low, 50, 40)).toBeGreaterThan(alphaAt(high, 50, 40));
    expect(alphaAt(high, 50, 40)).toBe(0);
  });
});

describe("stray-mark cleanup", () => {
  it("removes tiny isolated specks but keeps the drawing and shading", () => {
    const result = cleanSnip(scannedSnip(), { ...DEFAULT_PAPER_CLEANUP, tightTrim: false });
    expect(result.specksRemoved).toBe(1);
    expect(alphaAt(result.buffer, 100, 80)).toBe(0);
    expect(alphaAt(result.buffer, 40, 40)).toBeGreaterThan(240);
    expect(alphaAt(result.buffer, 70, 45)).toBeGreaterThan(20);
  });

  it("keeps intentional stippling dots that are bigger than specks", () => {
    const img = makeImage(120, 100);
    for (const [cx, cy] of [[30, 30], [50, 30], [70, 30], [40, 50], [60, 50]]) {
      fillRect(img, cx, cy, cx + 4, cy + 4, [50, 48, 45]); // 16 px dots
    }
    const cleaned = removePaper(img, DEFAULT_PAPER_CLEANUP);
    const { buffer, removed } = removeSpecks(cleaned, speckAreaLimit(120, 100, 40));
    expect(removed).toBe(0);
    expect(alphaAt(buffer, 31, 31)).toBeGreaterThan(200);
  });

  it("does nothing when stray strength is zero", () => {
    expect(speckAreaLimit(300, 300, 0)).toBe(0);
  });
});

describe("tight auto-trim", () => {
  it("crops to the visible drawing plus the margin", () => {
    const result = cleanSnip(scannedSnip());
    // Drawing spans x 30..84, y 30..59 (speck removed). Margin 3.
    expect(result.buffer.width).toBe(55 + 6);
    expect(result.buffer.height).toBe(30 + 6);
    // Margin pixels are transparent; ink is inside.
    expect(alphaAt(result.buffer, 0, 0)).toBe(0);
    expect(alphaAt(result.buffer, 3, 3)).toBeGreaterThan(240);
  });

  it("respects image edges when the drawing touches the border", () => {
    const img = makeImage(40, 40);
    fillRect(img, 0, 0, 10, 10, [20, 20, 20]);
    const out = tightTrim(removePaper(img, DEFAULT_PAPER_CLEANUP), 3);
    expect(out.width).toBe(13);
    expect(out.height).toBe(13);
  });

  it("leaves an empty snip unchanged", () => {
    const img = makeImage(20, 20);
    const out = tightTrim(removePaper(img, DEFAULT_PAPER_CLEANUP), 3);
    expect(out.width).toBe(20);
    expect(visibleBounds(out)).toBeNull();
  });

  it("keeps the full snip when tight trim is off", () => {
    const result = cleanSnip(scannedSnip(), { tightTrim: false });
    expect(result.buffer.width).toBe(120);
    expect(result.buffer.height).toBe(100);
  });
});

describe("options", () => {
  it("keeps the original paper when transparent paper is off, but still trims to the drawing", () => {
    const result = cleanSnip(scannedSnip(), presetSettings("original"));
    expect(result.buffer.width).toBeLessThan(120);
    // Corner of the margin is paper, fully opaque.
    expect(alphaAt(result.buffer, 0, 0)).toBe(255);
  });

  it("applies the manual eraser mask", () => {
    const src = scannedSnip();
    const mask = new Uint8Array(src.width * src.height);
    for (let y = 30; y < 60; y++) for (let x = 55; x < 85; x++) mask[y * src.width + x] = 1;
    const result = cleanSnip(src, { tightTrim: false }, mask);
    expect(alphaAt(result.buffer, 70, 45)).toBe(0);
    expect(alphaAt(result.buffer, 40, 40)).toBeGreaterThan(240);
  });
});
