import { describe, expect, it } from "vitest";
import {
  extractJsonObjectText,
  HANDOFF_CHAR_LIMIT,
  isSourceTooLong,
  parseBulletSummary,
  parseHandoffAnswer,
  stripMarkdownFences,
  TRY_AGAIN_INSTRUCTION,
  validateOutline,
} from "./generate-outline";

const validOutline = {
  title: "Paper first",
  sourceLabel: "Workshop notes",
  ideas: [
    { id: "idea-1", phrase: "Draw on paper", detail: "Pen and shading", iconHint: "pencil", iconId: "ignored" },
    { id: "idea-2", phrase: "Scan the page", iconHint: "camera" },
    { id: "idea-3", phrase: "Keep a library", iconHint: "books" },
    { id: "idea-4", phrase: "Snip small icons", iconHint: "scissors" },
    { id: "idea-5", phrase: "Practise the drawings", iconHint: "repeat" },
  ],
  links: [{ from: "idea-1", to: "idea-2", label: "then" }],
  flow: "linear",
};

describe("stripMarkdownFences and extractJsonObjectText", () => {
  it("strips a json fence", () => {
    const raw = "```json\n{\"title\":\"A\"}\n```";
    expect(stripMarkdownFences(raw)).toBe('{"title":"A"}');
  });

  it("takes the first object when prose surrounds the JSON", () => {
    const raw = 'Here you go:\n{"title":"A","n":1}\nHope that helps.';
    expect(extractJsonObjectText(raw)).toBe('{"title":"A","n":1}');
  });
});

describe("validateOutline", () => {
  it("accepts the section 10 shape and ignores a model iconId", () => {
    const outline = validateOutline(validOutline);
    expect(outline?.title).toBe("Paper first");
    expect(outline?.ideas).toHaveLength(5);
    expect(outline?.ideas[0]?.iconId).toBeNull();
    expect(outline?.flow).toBe("linear");
  });

  it("rejects a missing title or too few ideas", () => {
    expect(validateOutline({ ...validOutline, title: "" })).toBeNull();
    expect(validateOutline({ ...validOutline, ideas: validOutline.ideas.slice(0, 3) })).toBeNull();
  });
});

describe("parseHandoffAnswer", () => {
  it("parses fenced JSON", () => {
    const raw = "```json\n" + JSON.stringify(validOutline) + "\n```";
    const result = parseHandoffAnswer(raw, "PROMPT");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.outline.title).toBe("Paper first");
      expect(result.usedBulletFallback).toBe(false);
    }
  });

  it("parses JSON wrapped in surrounding prose", () => {
    const raw = `Sure, here is the outline:\n${JSON.stringify(validOutline)}\nLet me know if you want changes.`;
    const result = parseHandoffAnswer(raw);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.outline.ideas[1]?.phrase).toBe("Scan the page");
  });

  it("shows a try-again prompt when the paste is not usable", () => {
    const result = parseHandoffAnswer("I cannot help with that.", "ORIGINAL PROMPT");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/not the outline/i);
      expect(result.tryAgainPrompt).toContain(TRY_AGAIN_INSTRUCTION);
      expect(result.tryAgainPrompt).toContain("ORIGINAL PROMPT");
    }
  });

  it("keeps an older outline that has no structure field", () => {
    const outline = validateOutline(validOutline);
    expect(outline?.title).toBe("Paper first");
    expect(outline?.structure).toBeUndefined();
  });

  it("reads a suggested structure and maps a synonym", () => {
    const outline = validateOutline({
      ...validOutline,
      structure: {
        primary: "time passing",
        secondary: "progress",
        reason: "The notes move forward through stages.",
        mapping: "idea-1 is first and idea-5 is last.",
        drawingHint: "Draw a line across the page.",
      },
    });
    expect(outline?.structure?.primary).toBe("timeline");
    expect(outline?.structure?.secondary).toBe("journey");
  });

  it("falls back to radial when the structure type is unknown", () => {
    const outline = validateOutline({
      ...validOutline,
      structure: { primary: "spiral galaxy", reason: "Not a known layout." },
    });
    expect(outline?.title).toBe("Paper first");
    expect(outline?.structure?.primary).toBe("radial");
  });

  it("parses smart quotes and trailing commas from a Gemini-style answer", () => {
    const raw = `Here you go:
{
  “title”: “Paper first”,
  “ideas”: [
    {“phrase”: “Draw on paper”},
    {“phrase”: “Scan the page”},
    {“phrase”: “Keep a library”},
    {“phrase”: “Snip icons”},
    {“phrase”: “Practise later”},
  ],
  “flow”: “Linear”,
}`;
    const result = parseHandoffAnswer(raw);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.outline.title).toBe("Paper first");
      expect(result.outline.ideas).toHaveLength(5);
      expect(result.outline.flow).toBe("linear");
      expect(result.usedBulletFallback).toBe(false);
    }
  });

  it("replaces an earlier outline when a different answer is read", () => {
    const first = parseHandoffAnswer(JSON.stringify(validOutline));
    const second = parseHandoffAnswer(
      JSON.stringify({
        ...validOutline,
        title: "A later answer",
        ideas: validOutline.ideas.map((idea, index) => ({ ...idea, phrase: `Later idea ${index + 1}` })),
      }),
    );
    expect(first.ok && first.outline.title).toBe("Paper first");
    expect(second.ok && second.outline.title).toBe("A later answer");
    if (second.ok) expect(second.outline.ideas[0]?.phrase).toBe("Later idea 1");
  });

  it("turns a title and 5 bullets into a simple outline", () => {
    const raw = `Paper workflow
- Draw on paper
- Scan the page
- File the scan
- Snip icons
- Practise later`;
    const outline = parseBulletSummary(raw);
    expect(outline?.title).toBe("Paper workflow");
    expect(outline?.ideas).toHaveLength(5);
    expect(outline?.flow).toBe("linear");
    expect(outline?.links).toEqual([]);
    expect(outline?.structure?.primary).toBe("radial");
    const numbered = parseBulletSummary(`Paper workflow
1. Draw on paper
2. Scan the page
3. File the scan
4. Snip icons
5. Practise later`);
    expect(numbered?.structure?.primary).toBe("sequence");
    const parsed = parseHandoffAnswer(raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.usedBulletFallback).toBe(true);
      expect(parsed.notice).toMatch(/simpler bullet summary/i);
    }
  });
});

describe("source length", () => {
  it("flags text longer than the handoff paste limit", () => {
    expect(isSourceTooLong("a".repeat(HANDOFF_CHAR_LIMIT))).toBe(false);
    expect(isSourceTooLong("a".repeat(HANDOFF_CHAR_LIMIT + 1))).toBe(true);
  });
});
