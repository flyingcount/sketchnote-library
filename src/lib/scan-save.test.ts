import { describe, expect, it } from "vitest";
import { luminance, type PixelBuffer } from "./snip-cleanup";
import { nextScanPageNumber, outputSizeForScan, processScanBuffer, scanFileName, scanTitle } from "./scan-save";

describe("scan titles", () => {
  it("names pages Scan YYYY-MM-DD (n)", () => {
    expect(scanTitle("2026-12-28", 1)).toBe("Scan 2026-12-28 (1)");
    expect(scanTitle("2026-12-28", 3)).toBe("Scan 2026-12-28 (3)");
    expect(scanFileName("2026-12-28", 2)).toBe("scan-2026-12-28-2.jpg");
  });

  it("continues numbering from titles already in the library", () => {
    expect(nextScanPageNumber(["Meeting notes", "Scan 2026-12-28 (1)", "Scan 2026-12-28 (2)"], "2026-12-28")).toBe(3);
    expect(nextScanPageNumber(["Scan 2026-12-27 (9)"], "2026-12-28")).toBe(1);
  });
});

describe("scan output size", () => {
  it("caps a huge warped page at the long-edge limit", () => {
    const size = outputSizeForScan({
      tl: { x: 0, y: 0 },
      tr: { x: 6999, y: 0 },
      br: { x: 6999, y: 3499 },
      bl: { x: 0, y: 3499 },
    });
    expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(3500);
    expect(size.width).toBe(3500);
  });
});

describe("processScanBuffer", () => {
  it("warps a page and lifts paper when Paper boost is on", () => {
    const width = 60;
    const height = 40;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let p = 0; p < width * height; p++) {
      data[p * 4] = 210;
      data[p * 4 + 1] = 202;
      data[p * 4 + 2] = 186;
      data[p * 4 + 3] = 255;
    }
    const src: PixelBuffer = { width, height, data };
    const out = processScanBuffer(
      src,
      { tl: { x: 0, y: 0 }, tr: { x: 59, y: 0 }, br: { x: 59, y: 39 }, bl: { x: 0, y: 39 } },
      true,
    );
    const i = (4 * out.width + 4) * 4;
    expect(luminance(out.data[i], out.data[i + 1], out.data[i + 2])).toBeGreaterThan(235);
    expect(out.data[i + 3]).toBe(255);
  });
});
