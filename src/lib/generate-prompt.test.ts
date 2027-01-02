import { describe, expect, it } from "vitest";
import {
  buildAzureChunkNotesPrompt,
  buildAzureMergePrompt,
  buildAzurePastePrompt,
  buildPasteHandoffPrompt,
  buildPdfHandoffPrompt,
  buildYoutubeHandoffPrompt,
  COPILOT_HANDOFF_URL,
  GEMINI_HANDOFF_URL,
  handoffUrl,
} from "./generate-prompt";
import { JSON_SHAPE_EXAMPLE } from "./generate-outline";

const catalogue = [
  { id: "icon-1", label: "Light bulb", category: "Concepts", tags: ["idea", "spark"] },
  { id: "icon-2", label: "Arrow", category: "Arrows & Connectors", tags: ["flow"] },
];

describe("buildPasteHandoffPrompt", () => {
  it("asks for the section 10 JSON and includes the paste plus Palette labels", () => {
    const prompt = buildPasteHandoffPrompt({
      sourceText: "Sketchnotes start on paper, then get scanned.",
      catalogue,
    });
    expect(prompt).toContain(JSON_SHAPE_EXAMPLE);
    expect(prompt).toContain("Sketchnotes start on paper, then get scanned.");
    expect(prompt).toContain("label: Light bulb");
    expect(prompt).toContain("tags: idea, spark");
    expect(prompt).toContain("id: icon-2");
    expect(prompt).not.toMatch(/image\/png|data:image|blob:/i);
    expect(prompt).toMatch(/5 to 8 ideas/);
    expect(prompt).toMatch(/up to 12 ideas/);
    expect(prompt).toMatch(/explicit list/);
    expect(prompt).toMatch(/group them into 5 to 8 themes/);
    expect(prompt).toContain("sourceItemCount");
    expect(prompt).toMatch(/Leave iconId as null/);
    expect(prompt).toContain("structure.primary");
    expect(prompt).toContain("journey: Journey or progress");
    expect(prompt).toContain("drawing hint for paper");
  });

  it("still builds a prompt when the Palette is empty", () => {
    const prompt = buildPasteHandoffPrompt({ sourceText: "Hello", catalogue: [] });
    expect(prompt).toContain("Icon Palette is empty");
    expect(prompt).toContain("Hello");
  });

  it("asks Azure for the same outline JSON, including structure", () => {
    const paste = buildPasteHandoffPrompt({ sourceText: "Paper first.", catalogue });
    const azure = buildAzurePastePrompt({ sourceText: "Paper first.", catalogue });
    expect(azure).toBe(paste);
    expect(azure).toContain(JSON_SHAPE_EXAMPLE);
    expect(azure).toContain("structure.primary");
    expect(azure).toMatch(/up to 12 ideas/);
  });

  it("asks chunk notes and the merge step to keep list items", () => {
    const notes = buildAzureChunkNotesPrompt({ sourceText: "1. First\n2. Second", part: 1, total: 2 });
    expect(notes).toMatch(/keep every item in order/i);
    const merge = buildAzureMergePrompt({ notes: "Part 1: 1. First item\n2. Second item", catalogue });
    expect(merge).toMatch(/keep every item in source order, up to 12 ideas/i);
    expect(merge).toMatch(/Do not collapse those list items/i);
    expect(merge).toContain("sourceItemCount");
  });
});

describe("PDF and YouTube handoff prompts", () => {
  it("puts extracted PDF text in the prompt and does not mention uploading the file", () => {
    const prompt = buildPdfHandoffPrompt({
      extractedText: "The article explains why sketchnotes start on paper.",
      fileName: "article.pdf",
      catalogue,
    });
    expect(prompt).toContain("The article explains why sketchnotes start on paper.");
    expect(prompt).toContain("article.pdf");
    expect(prompt).toContain("extracted on this device");
    expect(prompt).toContain("structure.primary");
    expect(prompt).not.toMatch(/upload/i);
  });

  it("puts the YouTube link in the Gemini prompt and does not fetch a transcript", () => {
    const prompt = buildYoutubeHandoffPrompt({
      target: "gemini",
      youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9wgGcQ",
      catalogue,
    });
    expect(prompt).toContain("https://www.youtube.com/watch?v=dQw4w9wgGcQ");
    expect(prompt).toMatch(/Use the YouTube video/);
    expect(prompt).toContain("structure.primary");
    expect(prompt).not.toMatch(/transcript server|youtube-transcript|\/api\/generate/i);
  });

  it("lets Copilot try the link and still mentions pasting the transcript", () => {
    const prompt = buildYoutubeHandoffPrompt({
      target: "copilot",
      youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9wgGcQ",
      catalogue,
    });
    expect(prompt).toContain("https://www.youtube.com/watch?v=dQw4w9wgGcQ");
    expect(prompt).toMatch(/paste the transcript/i);
  });

  it("uses a pasted transcript when one is provided", () => {
    const prompt = buildYoutubeHandoffPrompt({
      target: "copilot",
      youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9wgGcQ",
      transcriptText: "Welcome to the talk about paper notes.",
      catalogue,
    });
    expect(prompt).toContain("Welcome to the talk about paper notes.");
  });
});

describe("handoff URLs", () => {
  it("opens Gemini and Copilot on their public web addresses", () => {
    expect(handoffUrl("gemini")).toBe(GEMINI_HANDOFF_URL);
    expect(handoffUrl("copilot")).toBe(COPILOT_HANDOFF_URL);
    expect(GEMINI_HANDOFF_URL).toBe("https://gemini.google.com/app");
    expect(COPILOT_HANDOFF_URL).toBe("https://copilot.microsoft.com/");
  });
});
