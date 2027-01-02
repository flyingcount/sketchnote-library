import { describe, expect, it } from "vitest";
import { cleanExtractedPdfText, EMPTY_PDF_TEXT_MESSAGE, isPdfTextTooEmpty, joinPdfTextItems } from "./generate-pdf";

describe("joinPdfTextItems", () => {
  it("joins words and honours line endings", () => {
    const text = joinPdfTextItems([
      { str: "Sketchnotes", hasEOL: false },
      { str: "start", hasEOL: false },
      { str: "on paper.", hasEOL: true },
      { str: "Then scan.", hasEOL: true },
    ]);
    expect(text).toContain("Sketchnotes start on paper.");
    expect(text).toContain("Then scan.");
  });
});

describe("cleanExtractedPdfText", () => {
  it("collapses noisy spaces and blank lines", () => {
    expect(cleanExtractedPdfText("Hello   world\n\n\n\nNext")).toBe("Hello world\n\nNext");
  });
});

describe("isPdfTextTooEmpty", () => {
  it("treats a picture-only extract as empty", () => {
    expect(isPdfTextTooEmpty("")).toBe(true);
    expect(isPdfTextTooEmpty("  \n  ")).toBe(true);
    expect(isPdfTextTooEmpty("Page 1")).toBe(true);
  });

  it("accepts a short article extract", () => {
    expect(
      isPdfTextTooEmpty(
        "Sketchnotes start on paper. You draw with pen and pencil, then scan the page and keep the notes in a library.",
      ),
    ).toBe(false);
  });

  it("says plainly when a PDF is scanned images with no text layer", () => {
    expect(EMPTY_PDF_TEXT_MESSAGE).toBe(
      "This PDF is scanned images with no text layer. Try local text reading, or paste the article.",
    );
  });
});
