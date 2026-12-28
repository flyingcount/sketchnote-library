import { describe, expect, it } from "vitest";
import { luminance, type PixelBuffer } from "./snip-cleanup";
import {
  inkHex,
  parseHexColor,
  parsePaletteInk,
  recolorIcon,
  svgFillForInk,
} from "./icon-recolor";

function pixel(r: number, g: number, b: number, a: number): PixelBuffer {
  return { width: 1, height: 1, data: new Uint8ClampedArray([r, g, b, a]) };
}

function rgba(buf: PixelBuffer): [number, number, number, number] {
  return [buf.data[0], buf.data[1], buf.data[2], buf.data[3]];
}

describe("parseHexColor", () => {
  it("accepts #rgb and #rrggbb and rejects invalid values", () => {
    expect(parseHexColor("#1e3a5f")).toBe("#1e3a5f");
    expect(parseHexColor("1E3A5F")).toBe("#1e3a5f");
    expect(parseHexColor("#fff")).toBe("#ffffff");
    expect(parseHexColor("navy")).toBeNull();
    expect(parseHexColor("#gg0000")).toBeNull();
    expect(parseHexColor("#ffff")).toBeNull();
    expect(parseHexColor("")).toBeNull();
    expect(parseHexColor(null)).toBeNull();
  });
});

describe("recolorIcon", () => {
  it("preserves alpha byte-for-byte and leaves transparent pixels unchanged", () => {
    const data = new Uint8ClampedArray([
      10, 20, 30, 0,
      0, 0, 0, 255,
      128, 128, 128, 90,
      40, 40, 40, 1,
    ]);
    const src: PixelBuffer = { width: 2, height: 2, data };
    const out = recolorIcon(src, "#1e3a5f");
    expect(out.data[3]).toBe(0);
    expect(out.data[0]).toBe(10);
    expect(out.data[1]).toBe(20);
    expect(out.data[2]).toBe(30);
    expect(out.data[7]).toBe(255);
    expect(out.data[11]).toBe(90);
    expect(out.data[15]).toBe(1);
    for (let i = 3; i < src.data.length; i += 4) expect(out.data[i]).toBe(src.data[i]);
  });

  it("maps pure-black ink to the exact target colour", () => {
    const out = recolorIcon(pixel(0, 0, 0, 255), "#1e3a5f");
    expect(rgba(out)).toEqual([0x1e, 0x3a, 0x5f, 255]);
    const charcoal = recolorIcon(pixel(0, 0, 0, 200), "#2b2620");
    expect(rgba(charcoal)).toEqual([0x2b, 0x26, 0x20, 200]);
    const terra = recolorIcon(pixel(0, 0, 0, 255), "#b4542a");
    expect(rgba(terra)).toEqual([0xb4, 0x54, 0x2a, 255]);
  });

  it("maps mid-grey to a proportional tint of the target", () => {
    const grey = 128;
    const darkness = 1 - luminance(grey, grey, grey) / 255;
    const out = recolorIcon(pixel(grey, grey, grey, 180), "#1e3a5f");
    expect(out.data[3]).toBe(180);
    expect(out.data[0]).toBe(Math.round(255 + (0x1e - 255) * darkness));
    expect(out.data[1]).toBe(Math.round(255 + (0x3a - 255) * darkness));
    expect(out.data[2]).toBe(Math.round(255 + (0x5f - 255) * darkness));
    expect(out.data[0]).toBeGreaterThan(0x1e);
    expect(out.data[0]).toBeLessThan(255);
  });

  it("inverts the ramp for white ink so dark strokes become white", () => {
    const black = recolorIcon(pixel(0, 0, 0, 255), "#ffffff");
    expect(rgba(black)).toEqual([255, 255, 255, 255]);
    const grey = recolorIcon(pixel(128, 128, 128, 120), "#ffffff");
    expect(grey.data[0]).toBe(grey.data[1]);
    expect(grey.data[1]).toBe(grey.data[2]);
    expect(grey.data[0]).toBeGreaterThan(100);
    expect(grey.data[0]).toBeLessThan(160);
    expect(grey.data[3]).toBe(120);
  });

  it("rejects an invalid hex colour", () => {
    expect(() => recolorIcon(pixel(0, 0, 0, 255), "not-a-colour")).toThrow(/hex/i);
  });
});

describe("palette ink preference", () => {
  it("parses stored swatch ids and falls back to original", () => {
    expect(parsePaletteInk("navy")).toBe("navy");
    expect(parsePaletteInk("#b4542a")).toBe("terracotta");
    expect(parsePaletteInk("nope")).toBe("original");
    expect(parsePaletteInk(null)).toBe("original");
    expect(inkHex("original")).toBeNull();
    expect(inkHex("white")).toBe("#ffffff");
    expect(svgFillForInk("original")).toBe("#2b2620");
    expect(svgFillForInk("navy")).toBe("#1e3a5f");
  });
});
