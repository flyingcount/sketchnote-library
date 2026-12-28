import { describe, expect, it } from "vitest";
import type { PixelBuffer } from "./snip-cleanup";
import {
  applyHomography,
  capLongEdge,
  computeHomography,
  destQuadForSize,
  fallbackQuad,
  outputSizeForQuad,
  rotate90,
  rotateQuad90,
  warpPerspective,
  type Quad,
} from "./scan-warp";

function solid(width: number, height: number, rgb: [number, number, number]): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < width * height; p++) {
    data[p * 4] = rgb[0];
    data[p * 4 + 1] = rgb[1];
    data[p * 4 + 2] = rgb[2];
    data[p * 4 + 3] = 255;
  }
  return { width, height, data };
}

function setPixel(img: PixelBuffer, x: number, y: number, rgb: [number, number, number]) {
  const i = (y * img.width + x) * 4;
  img.data[i] = rgb[0];
  img.data[i + 1] = rgb[1];
  img.data[i + 2] = rgb[2];
}

function rgbAt(img: PixelBuffer, x: number, y: number): [number, number, number] {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
}

function maxAbsDiff(a: PixelBuffer, b: PixelBuffer): number {
  expect(a.width).toBe(b.width);
  expect(a.height).toBe(b.height);
  let max = 0;
  for (let i = 0; i < a.data.length; i++) max = Math.max(max, Math.abs(a.data[i] - b.data[i]));
  return max;
}

describe("homography", () => {
  it("maps source corners onto destination corners exactly", () => {
    const src: Quad = {
      tl: { x: 10, y: 12 },
      tr: { x: 90, y: 8 },
      br: { x: 96, y: 70 },
      bl: { x: 6, y: 74 },
    };
    const dst = destQuadForSize(80, 60);
    const h = computeHomography(src, dst);
    const pairs: [keyof Quad, keyof Quad][] = [
      ["tl", "tl"],
      ["tr", "tr"],
      ["br", "br"],
      ["bl", "bl"],
    ];
    for (const [from, to] of pairs) {
      const mapped = applyHomography(h, src[from].x, src[from].y);
      expect(mapped.x).toBeCloseTo(dst[to].x, 6);
      expect(mapped.y).toBeCloseTo(dst[to].y, 6);
    }
  });
});

describe("perspective warp", () => {
  it("is nearly identical to the input for an identity quad", () => {
    const src = solid(24, 18, [240, 236, 220]);
    setPixel(src, 0, 0, [10, 10, 10]);
    setPixel(src, 23, 0, [20, 40, 60]);
    setPixel(src, 23, 17, [200, 30, 30]);
    setPixel(src, 0, 17, [30, 180, 40]);
    setPixel(src, 8, 6, [12, 12, 90]);
    const quad = destQuadForSize(src.width, src.height);
    const warped = warpPerspective(src, quad, src.width, src.height);
    expect(maxAbsDiff(src, warped)).toBeLessThanOrEqual(1);
  });

  it("sizes the output from the longer opposite edges", () => {
    const size = outputSizeForQuad({
      tl: { x: 0, y: 0 },
      tr: { x: 100, y: 0 },
      br: { x: 100, y: 40 },
      bl: { x: 0, y: 40 },
    });
    expect(size).toEqual({ width: 100, height: 40 });
  });
});

describe("rotate90", () => {
  it("round-trips after four clockwise turns", () => {
    const src = solid(7, 5, [250, 250, 250]);
    setPixel(src, 0, 0, [1, 2, 3]);
    setPixel(src, 6, 0, [4, 5, 6]);
    setPixel(src, 6, 4, [7, 8, 9]);
    setPixel(src, 2, 3, [11, 22, 33]);
    let next = src;
    for (let i = 0; i < 4; i++) next = rotate90(next, 1);
    expect(maxAbsDiff(src, next)).toBe(0);
  });

  it("moves the top-left pixel to the top-right on a clockwise turn", () => {
    const src = solid(4, 3, [255, 255, 255]);
    setPixel(src, 0, 0, [9, 8, 7]);
    const rotated = rotate90(src, 1);
    expect(rotated.width).toBe(3);
    expect(rotated.height).toBe(4);
    expect(rgbAt(rotated, 2, 0)).toEqual([9, 8, 7]);
  });
});

describe("rotateQuad90", () => {
  it("keeps labelled corners on the same physical page corners after a clockwise turn", () => {
    const moved = rotateQuad90(
      {
        tl: { x: 10, y: 8 },
        tr: { x: 40, y: 8 },
        br: { x: 40, y: 28 },
        bl: { x: 10, y: 28 },
      },
      50,
      36,
      1,
    );
    expect(moved.width).toBe(36);
    expect(moved.height).toBe(50);
    expect(moved.quad.tl).toEqual({ x: 7, y: 10 });
    expect(moved.quad.tr).toEqual({ x: 27, y: 10 });
    expect(moved.quad.br).toEqual({ x: 27, y: 40 });
    expect(moved.quad.bl).toEqual({ x: 7, y: 40 });
  });
});

describe("scan sizing helpers", () => {
  it("caps the long edge and keeps aspect", () => {
    expect(capLongEdge(7000, 3500, 3500)).toEqual({ width: 3500, height: 1750 });
    expect(capLongEdge(800, 600, 3500)).toEqual({ width: 800, height: 600 });
  });

  it("builds a 3% inset fallback quad", () => {
    const quad = fallbackQuad(100, 50, 0.03);
    expect(quad.tl.x).toBeCloseTo(3, 5);
    expect(quad.tl.y).toBeCloseTo(1.5, 5);
    expect(quad.br.x).toBeCloseTo(96, 5);
    expect(quad.br.y).toBeCloseTo(47.5, 5);
  });
});
