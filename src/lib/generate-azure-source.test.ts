import { describe, expect, it } from "vitest";
import {
  azureSourceCaption,
  PDF_CHOOSE_AGAIN_MESSAGE,
  PDF_STILL_READING_MESSAGE,
  pdfReadProgressLabel,
  resolveLocalAzureSource,
} from "./generate-azure-source";
import { emptyGenerateSession } from "./generate-session";
import { EMPTY_PDF_TEXT_MESSAGE } from "./generate-pdf";

const article =
  "Sketchnotes start on paper. You draw with pen and pencil, then scan the page and keep the notes in a library.";

describe("Azure Generate source choice", () => {
  it("uses the loaded PDF text and never falls through to YouTube", () => {
    const session = {
      ...emptyGenerateSession(),
      sourceKind: "pdf" as const,
      pdfFileName: "article.pdf",
      extractedText: article,
      youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9wgGcQ",
    };
    expect(resolveLocalAzureSource(session)).toEqual({ ok: true, kind: "pdf", text: article });
    expect(azureSourceCaption(session)).toBe("Using the loaded PDF: article.pdf");
  });

  it("asks for the PDF again when Article PDF is selected but no text is ready", () => {
    const session = { ...emptyGenerateSession(), sourceKind: "pdf" as const };
    expect(resolveLocalAzureSource(session)).toEqual({ ok: false, message: PDF_CHOOSE_AGAIN_MESSAGE });
  });

  it("treats a scanned PDF as empty instead of switching to YouTube", () => {
    const session = {
      ...emptyGenerateSession(),
      sourceKind: "pdf" as const,
      pdfFileName: "scanned.pdf",
      extractedText: "",
      youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9wgGcQ",
    };
    expect(resolveLocalAzureSource(session)).toEqual({ ok: false, message: "", pdfEmpty: true });
    expect(EMPTY_PDF_TEXT_MESSAGE).toMatch(/scanned images/i);
  });

  it("waits while the PDF is still being read", () => {
    const session = {
      ...emptyGenerateSession(),
      sourceKind: "pdf" as const,
      pdfFileName: "long.pdf",
      extractedText: article,
    };
    expect(resolveLocalAzureSource(session, { pdfBusy: true })).toEqual({
      ok: false,
      message: PDF_STILL_READING_MESSAGE,
    });
  });

  it("uses YouTube only when the YouTube tab is selected", () => {
    const session = {
      ...emptyGenerateSession(),
      sourceKind: "youtube" as const,
      youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9wgGcQ",
      extractedText: article,
      pdfFileName: "article.pdf",
    };
    expect(resolveLocalAzureSource(session)).toMatchObject({ ok: true, kind: "youtube", needsTranscript: true });
  });

  it("labels PDF page progress", () => {
    expect(pdfReadProgressLabel(3, 20)).toBe("Reading PDF... page 3 of 20");
  });
});
