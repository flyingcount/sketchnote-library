import { describe, expect, it } from "vitest";
import {
  extractJsonObjectText,
  HANDOFF_CHAR_LIMIT,
  isSourceTooLong,
  outlineItemCountWarning,
  parseBulletSummary,
  parseHandoffAnswer,
  PROMPT_PASTED_MESSAGE,
  sourceItemCountLabel,
  stripMarkdownFences,
  TRY_AGAIN_INSTRUCTION,
  validateOutline,
  VIDEO_UNREADABLE_MESSAGE,
  buildTryAgainPrompt,
} from "./generate-outline";
import { buildYoutubeHandoffPrompt } from "./generate-prompt";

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

  it("fills a missing title from the first idea, and still rejects too few ideas", () => {
    expect(validateOutline({ ...validOutline, title: "" })?.title).toBe("Draw on paper");
    expect(validateOutline({ ...validOutline, ideas: validOutline.ideas.slice(0, 3) })).toBeNull();
  });

  it("accepts a 10-item list and keeps every item in source order", () => {
    const ideas = Array.from({ length: 10 }, (_, index) => ({
      id: `idea-${index + 1}`,
      phrase: `List item ${index + 1}`,
      iconHint: "check",
    }));
    const outline = validateOutline({
      title: "Ten things",
      sourceLabel: "Talk",
      sourceItemCount: 10,
      ideas,
      links: [],
      flow: "grid",
    });
    expect(outline?.ideas).toHaveLength(10);
    expect(outline?.ideas.map((idea) => idea.phrase)).toEqual(ideas.map((idea) => idea.phrase));
    expect(outline?.sourceItemCount).toBe(10);
    expect(outline?.flow).toBe("grid");
    expect(outlineItemCountWarning(outline!)).toBeNull();
    expect(sourceItemCountLabel(10)).toBe("10 items from the source");
  });

  it("accepts a grouped outline and warns when there are fewer ideas than source items", () => {
    const outline = validateOutline({
      title: "Workshop themes",
      sourceItemCount: 14,
      ideas: [
        { id: "idea-1", phrase: "Start on paper", detail: "Pen first; no screen draft", iconHint: "pencil" },
        { id: "idea-2", phrase: "Scan cleanly", detail: "Even light; crop the page", iconHint: "camera" },
        { id: "idea-3", phrase: "File the scan", detail: "Name the file; add a date", iconHint: "folder" },
        { id: "idea-4", phrase: "Snip icons", detail: "Keep a margin; reuse later", iconHint: "scissors" },
        { id: "idea-5", phrase: "Build a palette", detail: "Label each icon; add tags", iconHint: "grid" },
        { id: "idea-6", phrase: "Practise often", detail: "Redraw from memory; compare", iconHint: "repeat" },
      ],
      links: [],
      flow: "radial",
    });
    expect(outline?.ideas).toHaveLength(6);
    expect(outline?.ideas[0]?.detail).toMatch(/Pen first/);
    expect(outline?.sourceItemCount).toBe(14);
    expect(outlineItemCountWarning(outline!)).toMatch(/6 ideas, but the source has 14 items/);
  });

  it("rejects more than 12 ideas and still accepts older outlines without a count", () => {
    const thirteen = Array.from({ length: 13 }, (_, index) => ({
      id: `idea-${index + 1}`,
      phrase: `Idea ${index + 1}`,
    }));
    expect(validateOutline({ ...validOutline, ideas: thirteen })).toBeNull();
    const older = validateOutline(validOutline);
    expect(older?.ideas).toHaveLength(5);
    expect(older?.sourceItemCount).toBeUndefined();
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
    const ten = parseBulletSummary(`Ten drawing habits
1. Draw on paper
2. Scan the page
3. File the scan
4. Snip icons
5. Practise later
6. Keep a library
7. Name each file
8. Add a date
9. Reuse icons
10. Review weekly`);
    expect(ten?.ideas).toHaveLength(10);
    expect(ten?.ideas[9]?.phrase).toBe("Review weekly");
    expect(ten?.sourceItemCount).toBe(10);
    expect(ten?.flow).toBe("grid");
    expect(ten?.structure?.drawingHint).toMatch(/numbered grid/);
    const parsed = parseHandoffAnswer(raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.usedBulletFallback).toBe(true);
      expect(parsed.notice).toMatch(/simpler bullet summary/i);
    }
  });

  it("reads fenced JSON that uses curly quotes, odd spaces, and a string item count", () => {
    const raw = "Here is the outline:\n```json\n{\n\u00a0\u00a0“title”: “Paper first”,\n\u00a0\u00a0“sourceItemCount”: “10 items”,\n\u00a0\u00a0“ideas”: [\n\u00a0\u00a0\u00a0\u00a0{“phrase”: “Draw on paper”, “detail”: [{“text”: “Pen first”}, {“bullet”: “Shade later”}]},\n\u00a0\u00a0\u00a0\u00a0{“phrase”: “Scan the page”},\n\u00a0\u00a0\u00a0\u00a0{“phrase”: “Keep a library”},\n\u00a0\u00a0\u00a0\u00a0{“phrase”: “Snip icons”},\n\u00a0\u00a0\u00a0\u00a0{“phrase”: “Practise later”},\n\u00a0\u00a0],\n\u00a0\u00a0“links”: [{“from”: “idea-1”, “to”: “missing”, “label”: “then”}],\n\u00a0\u00a0“flow”: “Linear”,\n\u00a0\u00a0“structure”: {“primary”: “spiral galaxy”},\n}\n```\nHope that helps.";
    const result = parseHandoffAnswer(raw);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.usedBulletFallback).toBe(false);
      expect(result.outline.title).toBe("Paper first");
      expect(result.outline.sourceItemCount).toBe(10);
      expect(result.outline.ideas).toHaveLength(5);
      expect(result.outline.ideas[0]?.detail).toMatch(/Pen first/);
      expect(result.outline.ideas[0]?.detail).toMatch(/Shade later/);
      expect(result.outline.links).toEqual([]);
      expect(result.outline.structure?.primary).toBe("radial");
    }
  });

  it("reads a Markdown-rendered Gemini answer with bold text and sub-bullets", () => {
    const raw = `Here is your outline:

**Paper first**

1. **Draw on paper** — Pen and shading
   - Use a dark pen
2. **Scan the page** — Even light
3. **Keep a library** — Name each file
4. **Snip icons** — Keep a margin
5. **Practise later** — Redraw from memory`;
    const result = parseHandoffAnswer(raw);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.usedBulletFallback).toBe(true);
      expect(result.outline.title).toBe("Paper first");
      expect(result.outline.ideas).toHaveLength(5);
      expect(result.outline.ideas[0]?.phrase).toBe("Draw on paper");
      expect(result.outline.ideas[0]?.detail).toMatch(/Pen and shading/);
      expect(result.outline.ideas[0]?.detail).toMatch(/Use a dark pen/);
    }
  });

  it("says when the paste is the Generate prompt, including the prompt copied twice", () => {
    const prompt = buildYoutubeHandoffPrompt({
      target: "gemini",
      youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9wgGcQ",
      catalogue: [],
    });
    const doubled = `${prompt.trimEnd()}${buildTryAgainPrompt(prompt)}`;
    expect(doubled).toContain("do not invent an outline.Return only the JSON object, with no other words.");
    for (const raw of [prompt, doubled]) {
      const result = parseHandoffAnswer(raw, prompt);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toBe(PROMPT_PASTED_MESSAGE);
        expect(result.tryAgainPrompt).toBe("");
      }
    }
  });

  it("says when Gemini could not read the video", () => {
    const result = parseHandoffAnswer("I can't watch this video or read its transcript.", "PROMPT");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe(VIDEO_UNREADABLE_MESSAGE);
      expect(result.error).toMatch(/transcript/i);
      expect(result.error).toMatch(/PDF/);
    }
  });

  it("names the idea limit when the answer has too many ideas", () => {
    const ideas = Array.from({ length: 14 }, (_, index) => ({
      id: `idea-${index + 1}`,
      phrase: `Idea ${index + 1}`,
    }));
    const result = parseHandoffAnswer(JSON.stringify({ title: "Too many", ideas, flow: "grid" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("Found 14 ideas, the most is 12.");
  });
});

describe("source length", () => {
  it("flags text longer than the handoff paste limit", () => {
    expect(isSourceTooLong("a".repeat(HANDOFF_CHAR_LIMIT))).toBe(false);
    expect(isSourceTooLong("a".repeat(HANDOFF_CHAR_LIMIT + 1))).toBe(true);
  });
});
