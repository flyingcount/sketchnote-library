import { describe, expect, it } from "vitest";
import { layoutOutline } from "./generate-layout";
import { jpegBytesToPdf, layoutToSvg, svgHasNoScript } from "./generate-export";
import type { GenerateOutline } from "./generate-outline";

const outline: GenerateOutline = {
  title: "Paper first",
  sourceLabel: "",
  ideas: [1, 2, 3, 4, 5].map((n) => ({
    id: `idea-${n}`,
    phrase: `Idea ${n}`,
    detail: "Short detail",
    iconHint: "pencil",
    iconId: n === 1 ? "icon-1" : null,
  })),
  links: [],
  flow: "linear",
};

describe("generated layout export", () => {
  it("writes SVG with real text and an icon, and no script", () => {
    const svg = layoutToSvg(layoutOutline(outline, "linear"), {
      "icon-1": "data:image/png;base64,aaaa",
    });
    expect(svg).toContain("<text");
    expect(svg).toContain("Paper first");
    expect(svg).toContain("Idea 1");
    expect(svg).toContain("data:image/png;base64,aaaa");
    expect(svgHasNoScript(svg)).toBe(true);
    expect(svg).not.toContain("<script");
  });

  it("wraps a JPEG in a PDF blob", async () => {
    const pdf = jpegBytesToPdf(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), 794, 1123);
    expect(pdf.type).toBe("application/pdf");
    const text = await pdf.text();
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("/Subtype /Image");
  });
});
