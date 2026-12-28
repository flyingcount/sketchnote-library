import { describe, expect, it } from "vitest";
import { luminance, type PixelBuffer } from "./snip-cleanup";
import { whitenPaper } from "./scan-cleanup";

const PAPER: [number, number, number] = [214, 206, 188];
const INK: [number, number, number] = [32, 30, 28];

function scannedPage(): PixelBuffer {
  const width = 80;
  const height = 60;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const ink = x >= 28 && x < 48 && y >= 20 && y < 40;
      const rgb = ink ? INK : PAPER;
      data[i] = rgb[0];
      data[i + 1] = rgb[1];
      data[i + 2] = rgb[2];
      data[i + 3] = 255;
    }
  }
  return { width, height, data };
}

function lumAt(img: PixelBuffer, x: number, y: number): number {
  const i = (y * img.width + x) * 4;
  return luminance(img.data[i], img.data[i + 1], img.data[i + 2]);
}

describe("whitenPaper", () => {
  it("raises paper luminance while keeping dark ink dark", () => {
    const src = scannedPage();
    const paperBefore = lumAt(src, 6, 6);
    const inkBefore = lumAt(src, 36, 28);
    const out = whitenPaper(src, 1);
    const paperAfter = lumAt(out, 6, 6);
    const inkAfter = lumAt(out, 36, 28);
    expect(paperAfter).toBeGreaterThan(paperBefore + 20);
    expect(paperAfter).toBeGreaterThan(240);
    expect(inkAfter).toBeLessThan(inkBefore + 8);
    expect(inkAfter).toBeLessThan(50);
    expect(out.data[(6 * out.width + 6) * 4 + 3]).toBe(255);
  });

  it("leaves the scan unchanged at strength 0", () => {
    const src = scannedPage();
    const out = whitenPaper(src, 0);
    expect(Array.from(out.data)).toEqual(Array.from(src.data));
  });
});
