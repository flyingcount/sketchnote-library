import { describe, expect, it } from "vitest";
import { cleanOcrText, preprocessImageForOcr, suggestTagsFromOcr } from "./ocr";

describe("cleanOcrText", () => {
  it("normalises line breaks, collapses spaces, and removes speckle-only lines", () => {
    const raw = "\r\n  Visual   Thinking \r\n . \n --- \n x \n Draw icons every day! \n\n";
    expect(cleanOcrText(raw)).toBe("Visual Thinking\nDraw icons every day!");
  });

  it("returns empty string for empty or pure noise input", () => {
    expect(cleanOcrText("")).toBe("");
    expect(cleanOcrText("... \n * \n |")).toBe("");
  });
});

describe("suggestTagsFromOcr", () => {
  it("extracts repeated and heading keywords while skipping stop-words and noise", () => {
    const ocrText = [
      "Systems Thinking",
      "Feedback loops and leverage points",
      "Leverage points matter in complex systems",
      "12345 xxxx bcd",
    ].join("\n");
    const tags = suggestTagsFromOcr({ ocrText });
    expect(tags).toContain("systems");
    expect(tags).toContain("thinking");
    expect(tags).toContain("leverage");
    expect(tags).not.toContain("and");
    expect(tags).not.toContain("12345");
    expect(tags).not.toContain("xxxx");
    expect(tags).not.toContain("bcd");
  });

  it("prioritises existing library tags (including multi-word tags) and excludes already-assigned tags", () => {
    const ocrText = "Notes on visual thinking and architecture diagrams for design workshops";
    const tags = suggestTagsFromOcr({
      ocrText,
      existingTags: ["design"],
      libraryTags: ["visual thinking", "architecture", "design", "unrelated"],
    });
    expect(tags[0]).toBe("visual thinking");
    expect(tags).toContain("architecture");
    expect(tags).not.toContain("design");
    expect(tags).not.toContain("unrelated");
  });

  it("respects maxSuggestions", () => {
    const ocrText = "Alpha beta gamma delta epsilon zeta eta theta";
    expect(suggestTagsFromOcr({ ocrText, maxSuggestions: 2 }).length).toBeLessThanOrEqual(2);
  });
});

describe("preprocessImageForOcr", () => {
  it("lifts warm grey paper pixels to white while keeping dark ink dark", () => {
    // 10x10 patch: 90 warm-grey paper pixels (215, 208, 195), 10 dark ink pixels (35, 32, 30)
    const width = 10;
    const height = 10;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      const off = i * 4;
      const isInk = i < 10;
      rgba[off] = isInk ? 35 : 215;
      rgba[off + 1] = isInk ? 32 : 208;
      rgba[off + 2] = isInk ? 30 : 195;
      rgba[off + 3] = 255;
    }
    const out = preprocessImageForOcr(rgba, width, height);
    // Ink pixel should be very dark (0..40)
    expect(out[0]).toBeLessThan(40);
    // Paper pixel (index 50) should be pure white (255)
    expect(out[50 * 4]).toBe(255);
    expect(out[50 * 4 + 3]).toBe(255);
  });
});
