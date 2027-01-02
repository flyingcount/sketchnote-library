import { describe, expect, it } from "vitest";
import { buildPasteHandoffPrompt, COPILOT_HANDOFF_URL, GEMINI_HANDOFF_URL, handoffUrl } from "./generate-prompt";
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
    expect(prompt).toMatch(/Leave iconId as null/);
  });

  it("still builds a prompt when the Palette is empty", () => {
    const prompt = buildPasteHandoffPrompt({ sourceText: "Hello", catalogue: [] });
    expect(prompt).toContain("Icon Palette is empty");
    expect(prompt).toContain("Hello");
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
