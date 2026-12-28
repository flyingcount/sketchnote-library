import { describe, expect, it } from "vitest";
import type { PixelBuffer } from "./snip-cleanup";
import { buildIconSvg, escapeXmlAttr, pathBounds, traceIcon } from "./icon-trace";

function empty(width: number, height: number): PixelBuffer {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

function fillRect(buf: PixelBuffer, x0: number, y0: number, x1: number, y1: number, alpha = 255) {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * buf.width + x) * 4;
      buf.data[i] = 20;
      buf.data[i + 1] = 18;
      buf.data[i + 2] = 16;
      buf.data[i + 3] = alpha;
    }
  }
}

describe("traceIcon", () => {
  it("traces a filled square as one closed path with the right bounds", () => {
    const buf = empty(16, 16);
    fillRect(buf, 3, 4, 11, 12);
    const traced = traceIcon(buf, { smooth: false });
    expect(traced.paths).toHaveLength(1);
    expect(traced.paths[0].startsWith("M ")).toBe(true);
    expect(traced.paths[0].endsWith("Z")).toBe(true);
    const bounds = pathBounds(traced.paths[0]);
    expect(bounds).not.toBeNull();
    expect(bounds!.minX).toBeGreaterThanOrEqual(2.5);
    expect(bounds!.minX).toBeLessThanOrEqual(3.5);
    expect(bounds!.minY).toBeGreaterThanOrEqual(3.5);
    expect(bounds!.minY).toBeLessThanOrEqual(4.5);
    expect(bounds!.maxX).toBeGreaterThanOrEqual(10.5);
    expect(bounds!.maxX).toBeLessThanOrEqual(11.5);
    expect(bounds!.maxY).toBeGreaterThanOrEqual(11.5);
    expect(bounds!.maxY).toBeLessThanOrEqual(12.5);
  });

  it("traces a ring as an outer contour plus a hole", () => {
    const buf = empty(20, 20);
    fillRect(buf, 2, 2, 18, 18);
    fillRect(buf, 7, 7, 13, 13, 0);
    const traced = traceIcon(buf, { smooth: false });
    expect(traced.paths.length).toBe(2);
    const areas = traced.paths.map((d) => {
      const b = pathBounds(d)!;
      return (b.maxX - b.minX) * (b.maxY - b.minY);
    });
    areas.sort((a, b) => b - a);
    expect(areas[0]).toBeGreaterThan(areas[1] * 1.5);
    const svg = buildIconSvg(traced.paths, { width: 20, height: 20, color: "#1e3a5f" });
    expect(svg).toContain('fill-rule="evenodd"');
    expect(svg).toContain('viewBox="0 0 20 20"');
  });
});

describe("buildIconSvg", () => {
  it("emits a clean recolourable SVG with viewBox and no raster or script", () => {
    const svg = buildIconSvg(["M 0 0 L 10 0 L 10 10 L 0 10 Z"], {
      width: 10,
      height: 10,
      color: "#b4542a",
    });
    expect(svg).toContain('viewBox="0 0 10 10"');
    expect(svg).toContain('width="10"');
    expect(svg).toContain('height="10"');
    expect(svg).toContain('fill="#b4542a"');
    expect(svg).not.toMatch(/<image/i);
    expect(svg).not.toMatch(/<script/i);
    expect(svg).not.toMatch(/href=/i);
  });

  it("allows currentColor and escapes attribute text", () => {
    const svg = buildIconSvg(["M 0 0 L 1 0 L 1 1 Z"], { width: 4, height: 4, color: "currentColor" });
    expect(svg).toContain('fill="currentColor"');
    expect(escapeXmlAttr(`a&b"c<d>`)).toBe("a&amp;b&quot;c&lt;d&gt;");
    const sneaky = buildIconSvg(['M 0 0 L 1 1" onclick="alert(1)'], { width: 2, height: 2, color: "#ffffff" });
    expect(sneaky).not.toContain('onclick="alert');
    expect(sneaky).toContain("&quot;");
  });
});
