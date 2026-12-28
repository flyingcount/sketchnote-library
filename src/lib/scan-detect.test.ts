import { describe, expect, it } from "vitest";
import type { PixelBuffer } from "./snip-cleanup";
import { detectDocumentQuad, detectDocumentQuadOrFallback } from "./scan-detect";
import { fallbackQuad, type Point, type Quad } from "./scan-warp";

function fill(img: PixelBuffer, rgb: [number, number, number]) {
  for (let p = 0; p < img.width * img.height; p++) {
    img.data[p * 4] = rgb[0];
    img.data[p * 4 + 1] = rgb[1];
    img.data[p * 4 + 2] = rgb[2];
    img.data[p * 4 + 3] = 255;
  }
}

function make(width: number, height: number, rgb: [number, number, number]): PixelBuffer {
  const img = { width, height, data: new Uint8ClampedArray(width * height * 4) };
  fill(img, rgb);
  return img;
}

function pointInQuad(x: number, y: number, quad: Quad): boolean {
  const pts = [quad.tl, quad.tr, quad.br, quad.bl];
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const yi = pts[i].y;
    const yj = pts[j].y;
    const xi = pts[i].x;
    const xj = pts[j].x;
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 0.0) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function fillQuad(img: PixelBuffer, quad: Quad, rgb: [number, number, number]) {
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (!pointInQuad(x + 0.5, y + 0.5, quad)) continue;
      const i = (y * img.width + x) * 4;
      img.data[i] = rgb[0];
      img.data[i + 1] = rgb[1];
      img.data[i + 2] = rgb[2];
    }
  }
}

function near(actual: Point, expected: Point, tol: number) {
  expect(Math.abs(actual.x - expected.x)).toBeLessThanOrEqual(tol);
  expect(Math.abs(actual.y - expected.y)).toBeLessThanOrEqual(tol);
}

describe("detectDocumentQuad", () => {
  it("finds a synthetic white quad on a dark background within tolerance", () => {
    const img = make(240, 180, [24, 24, 28]);
    const page: Quad = {
      tl: { x: 36, y: 28 },
      tr: { x: 204, y: 28 },
      br: { x: 204, y: 152 },
      bl: { x: 36, y: 152 },
    };
    fillQuad(img, page, [248, 246, 240]);
    // A dark stroke on the page should not pull the corners inward.
    for (let x = 70; x < 150; x++) {
      const i = (90 * img.width + x) * 4;
      img.data[i] = 30;
      img.data[i + 1] = 28;
      img.data[i + 2] = 26;
    }
    const detected = detectDocumentQuad(img);
    expect(detected).not.toBeNull();
    near(detected!.tl, page.tl, 8);
    near(detected!.tr, page.tr, 8);
    near(detected!.br, page.br, 8);
    near(detected!.bl, page.bl, 8);
  });

  it("finds a slightly rotated page", () => {
    const img = make(220, 180, [18, 20, 22]);
    const page: Quad = {
      tl: { x: 48, y: 30 },
      tr: { x: 186, y: 42 },
      br: { x: 174, y: 150 },
      bl: { x: 34, y: 138 },
    };
    fillQuad(img, page, [250, 250, 248]);
    const detected = detectDocumentQuad(img);
    expect(detected).not.toBeNull();
    near(detected!.tl, page.tl, 12);
    near(detected!.tr, page.tr, 12);
    near(detected!.br, page.br, 12);
    near(detected!.bl, page.bl, 12);
  });

  it("falls back to a 3% inset when the photo has no page-like contrast", () => {
    const img = make(100, 80, [120, 120, 120]);
    expect(detectDocumentQuad(img)).toBeNull();
    const fallback = detectDocumentQuadOrFallback(img);
    const expected = fallbackQuad(100, 80);
    expect(fallback.tl.x).toBeCloseTo(expected.tl.x, 5);
    expect(fallback.br.y).toBeCloseTo(expected.br.y, 5);
  });
});
