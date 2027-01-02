import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const read = (...parts: string[]) => readFileSync(path.join(root, ...parts), "utf8");

describe("Generate handoff UI", () => {
  it("offers Gemini and Copilot with no Azure setup, key, or server route", () => {
    const app = read("src/components/generate-app.tsx");
    const page = read("src/app/generate/page.tsx");
    expect(page).toContain("GenerateApp");
    expect(app).toContain("Copy prompt for Gemini");
    expect(app).toContain("Copy prompt for Copilot");
    expect(app).toContain("Open {handoffAppName(copiedTarget)}");
    expect(app).toContain("copyTextDuringTap");
    expect(app).toContain("Paste the answer");
    expect(read("src/lib/generate-handoff.ts")).toContain("press and hold the message box and tap Paste");
    expect(app).toContain("Article PDF");
    expect(app).toContain("YouTube");
    expect(app).toContain("Paste the transcript");
    expect(app).toContain('accept=".pdf,application/pdf"');
    expect(app).toContain("Try local text reading");
    expect(app).toContain('target="_blank"');
    expect(app).toContain('rel="noopener noreferrer"');
    expect(read("src/lib/generate-prompt.ts")).toContain("https://gemini.google.com/app");
    expect(read("src/lib/generate-prompt.ts")).toContain("https://copilot.microsoft.com/");
    expect(app).toContain("Copy prompt");
    expect(app).toContain("Select all");
    expect(app).toContain("Generate with Azure");
    expect(app).toContain("fetchGenerateStatus");
    expect(app).not.toMatch(/AZURE_OPENAI|SKETCHNOTE_AZURE|api[_-]?key/i);
    expect(read("src/lib/generate-azure-client.ts")).toContain("/api/generate/status");
    expect(read("src/lib/generate-azure-client.ts")).toContain("/api/generate/outline");
    expect(read("src/lib/generate-azure-client.ts")).toContain("/api/generate/youtube-transcript");
    expect(app).toContain("generate-azure-progress");
    expect(app).toContain("chunkProgressLabel");
    expect(app).toContain("Show transcript");
    expect(app).toContain("generate-azure-feedback");
    expect(app).toContain("generate-azure-gemini");
    expect(app).toContain("YOUTUBE_TRANSCRIPT_STEPS");
    expect(read("src/lib/generate-chunk.ts")).toContain("Asking Azure... chunk");
    expect(app).toContain("generate-azure-source");
    expect(app).toContain("resolveLocalAzureSource");
    expect(app).toContain("validateGeneratePdf");
    expect(app).toContain("snapshotUploadFile");
    expect(app).toContain("noteAzureProblem");
    expect(app).toContain("pdfReadProgressLabel");
    expect(app).toContain("disabled={azureBusy || pdfBusy}");
    expect(read("src/lib/generate-pdf.ts")).toContain("scanned images with no text layer");
    expect(read("src/lib/generate-azure-client.ts")).not.toMatch(/SKETCHNOTE_AZURE|OPENAI_API_KEY|openai\.azure\.com/i);
  });

  it("saves the in-progress draft through the store and restores it on open", () => {
    const app = read("src/components/generate-app.tsx");
    expect(app).toContain("getGenerateSession");
    expect(app).toContain("putGenerateSession");
    expect(app).toContain("pagehide");
    expect(app).toContain("visibilitychange");
  });

  it("always shows outline feedback next to Read the outline and scrolls it into view", () => {
    const app = read("src/components/generate-app.tsx");
    expect(app).toContain("generate-parse-feedback");
    expect(app).toContain("scrollIntoView");
    expect(app).toContain("Copy a fix-up prompt");
    expect(app).toContain("answerRef.current?.value");
  });

  it("shows a suggested structure card above the outline", () => {
    const app = read("src/components/generate-app.tsx");
    const structureIndex = app.indexOf('data-testid="generate-structure"');
    const outlineIndex = app.indexOf('data-testid="generate-outline"');
    expect(structureIndex).toBeGreaterThan(-1);
    expect(outlineIndex).toBeGreaterThan(structureIndex);
    expect(app).toContain("Suggested structure");
    expect(app).toContain("Drawing hint:");
    expect(app).toContain("generate-source-item-count");
    expect(app).toContain("generate-item-count-warning");
    expect(app).toContain("sourceItemCountLabel");
    expect(app).toContain("outlineItemCountWarning");
    expect(app).toContain("StructureDiagram");
    expect(app).toContain("GenerateLayoutPreview");
    const preview = read("src/components/generate-layout-preview.tsx");
    expect(preview).toContain("generate-template-${item}");
    expect(preview).toContain("generate-undo");
    expect(preview).toContain("generate-reset-layout");
    expect(preview).toContain("generate-resize-handle");
    expect(preview).toContain("beforeunload");
    expect(read("src/lib/generate-layout.ts")).toContain('"radial", "linear", "grid"');
    expect(preview).toContain("generate-zoom-in");
    expect(preview).toContain("Patrick Hand");
    expect(read("src/lib/generate-layout.ts")).toContain("startingLayoutTemplate");
    expect(app).toContain("scroll-mt-60");
    expect(app).toContain("useOnline()");
  });

  it("clears the answer and outline without wiping the source or prompt", () => {
    const app = read("src/components/generate-app.tsx");
    expect(app).toContain("Clear answer and outline");
    expect(app).toContain("Tap again to confirm");
    expect(app).toContain("clearAnswerAndOutline");
    expect(app).toContain("generate-clear-answer");
    expect(app).toContain("answerRef.current?.focus()");
    const clearIndex = app.indexOf("const clearAnswer");
    const focusIndex = app.indexOf("answerRef.current?.focus()", clearIndex);
    const persistIndex = app.indexOf("putGenerateSession", focusIndex);
    expect(clearIndex).toBeGreaterThan(-1);
    expect(focusIndex).toBeGreaterThan(clearIndex);
    expect(persistIndex).toBeGreaterThan(focusIndex);
  });

  it("copies during the tap before saving, and opens Gemini only after a confirmed copy", () => {
    const app = read("src/components/generate-app.tsx");
    const copyIndex = app.indexOf("await copyTextDuringTap(prompt)");
    const persistIndex = app.indexOf("await persist({", copyIndex);
    expect(copyIndex).toBeGreaterThan(-1);
    expect(persistIndex).toBeGreaterThan(copyIndex);
    expect(app).toContain("copiedTarget &&");
    expect(app).toContain("syncVisibleSource");
    expect(app).toContain("generate-copy-feedback");
    expect(app).toContain("Could not copy the prompt.");
    expect(read("src/lib/generate-handoff.ts")).toContain("CLIPBOARD_WAIT_MS");
    expect(app).not.toContain("void startHandoff");
  });

  it("explains missing Azure setup and still offers Gemini and Copilot", () => {
    const app = read("src/components/generate-app.tsx");
    expect(app).toContain("generate-azure-setup");
    expect(app).toContain("AZURE_SETUP_MISSING_MESSAGE");
    expect(app).toContain("Copy prompt for Gemini");
    expect(app).toContain("Copy prompt for Copilot");
    expect(app).toContain("generate-azure-unlock");
    expect(app).toContain("Generate outline");
    expect(app).toContain("parseHandoffAnswer(result.answer)");
    expect(app).not.toContain("Azure Generate can use pasted text in this version");
  });
});
