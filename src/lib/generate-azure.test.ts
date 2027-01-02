import { describe, expect, it } from "vitest";
import {
  azureEnvConfigured,
  isAzureTextTooLong,
  parseAzureOutlineText,
  readGenerateAzureEnv,
  requestAzureOutline,
  sanitizeCatalogue,
} from "./generate-azure";
import { AZURE_CHAR_LIMIT } from "./generate-azure-limits";

const outline = {
  title: "Paper first",
  sourceLabel: "Workshop notes",
  ideas: [
    { id: "idea-1", phrase: "Draw on paper", detail: "Pen and shading", iconHint: "pencil", iconId: null },
    { id: "idea-2", phrase: "Scan the page", detail: "", iconHint: "camera", iconId: null },
    { id: "idea-3", phrase: "Keep a library", detail: "", iconHint: "books", iconId: null },
    { id: "idea-4", phrase: "Snip small icons", detail: "", iconHint: "scissors", iconId: null },
    { id: "idea-5", phrase: "Practise the drawings", detail: "", iconHint: "repeat", iconId: null },
  ],
  links: [{ from: "idea-1", to: "idea-2", label: "then" }],
  flow: "linear",
  structure: {
    primary: "journey",
    secondary: null,
    reason: "The notes move from drawing to practice.",
    mapping: "Each idea is a stop on the path.",
    drawingHint: "Draw a winding road with five milestones.",
  },
};

const env = {
  endpoint: "https://sketchnote-openai.openai.azure.com",
  apiKey: "test-key-not-real",
  deployment: "sketchnote-mini",
  passphrase: "test-passphrase-16",
  cookieSecret: "cookie-secret-for-tests-32chars!!",
};

describe("Azure Generate helpers", () => {
  it("treats missing env as not configured and never needs a live key", () => {
    expect(azureEnvConfigured({})).toBe(false);
    expect(readGenerateAzureEnv({})).toBeNull();
    expect(
      azureEnvConfigured({
        SKETCHNOTE_AZURE_OPENAI_ENDPOINT: "https://sketchnote-openai.openai.azure.com/",
        SKETCHNOTE_AZURE_OPENAI_API_KEY: "test-key-not-real",
        SKETCHNOTE_AZURE_OPENAI_DEPLOYMENT: "sketchnote-mini",
        SKETCHNOTE_GENERATOR_PASSPHRASE: "test-passphrase-16",
        SKETCHNOTE_GENERATOR_COOKIE_SECRET: "cookie-secret-for-tests-32chars!!",
      }),
    ).toBe(true);
  });

  it("caps Azure paste text at 80,000 characters", () => {
    expect(isAzureTextTooLong("a".repeat(AZURE_CHAR_LIMIT))).toBe(false);
    expect(isAzureTextTooLong("a".repeat(AZURE_CHAR_LIMIT + 1))).toBe(true);
  });

  it("keeps only catalogue labels and tags", () => {
    const catalogue = sanitizeCatalogue([
      { id: "icon-1", label: "Light bulb", category: "Concepts", tags: ["idea"], png: "nope" },
      { id: "", label: "Missing id" },
    ]);
    expect(catalogue).toEqual([{ id: "icon-1", label: "Light bulb", category: "Concepts", tags: ["idea"] }]);
  });

  it("validates Azure JSON, including optional structure", () => {
    const parsed = parseAzureOutlineText("```json\n" + JSON.stringify(outline) + "\n```");
    expect(parsed?.title).toBe("Paper first");
    expect(parsed?.ideas).toHaveLength(5);
    expect(parsed?.structure?.primary).toBe("journey");
    expect(parseAzureOutlineText("not json")).toBeNull();
  });

  it("accepts a 10-item Azure outline", () => {
    const ten = {
      ...outline,
      title: "Ten things",
      sourceItemCount: 10,
      flow: "grid",
      ideas: Array.from({ length: 10 }, (_, index) => ({
        id: `idea-${index + 1}`,
        phrase: `List item ${index + 1}`,
        iconHint: "check",
      })),
    };
    const parsed = parseAzureOutlineText(JSON.stringify(ten));
    expect(parsed?.ideas).toHaveLength(10);
    expect(parsed?.sourceItemCount).toBe(10);
    expect(parsed?.ideas[9]?.phrase).toBe("List item 10");
  });

  it("calls Azure with a fake fetch and retries once when JSON is broken", async () => {
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      calls.push(String(input));
      const body =
        calls.length === 1
          ? { choices: [{ message: { content: "sorry, no json" } }], usage: { prompt_tokens: 11, completion_tokens: 3 } }
          : {
              choices: [{ message: { content: JSON.stringify(outline) } }],
              usage: { prompt_tokens: 12, completion_tokens: 40 },
            };
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    const result = await requestAzureOutline({
      env,
      text: "Sketchnotes start on paper.",
      catalogue: [{ id: "icon-1", label: "Light bulb", category: "Concepts", tags: ["idea"] }],
      fetchImpl,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.outline.ideas).toHaveLength(5);
      expect(result.outline.structure?.primary).toBe("journey");
      expect(result.promptTokens).toBe(23);
    }
    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain("/openai/v1/chat/completions");
    expect(JSON.stringify(result)).not.toContain("test-key-not-real");
  });
});
