import { describe, expect, it } from "vitest";
import { PAPER_SIZES } from "./cheatsheet";
import type { LayoutDraft } from "./generate-layout-edit";
import { buildPaperDraft, paperPageMm } from "./paper-draft";

const draft: LayoutDraft = {
  template: "linear",
  title: "Paper first",
  ideas: [1, 2, 3, 4, 5].map((n) => ({
    id: `idea-${n}`,
    phrase: `Idea ${n}`,
    detail: `Detail ${n}`,
    iconHint: "pencil",
    iconId: null,
  })),
  links: [],
  boxes: [],
  titleBox: { x: 0, y: 0, w: 10, h: 10 },
  positionsCustom: false,
};

describe("paper draft", () => {
  it("keeps idea phrases unchanged and can hide details in outline-only mode", () => {
    const full = buildPaperDraft(draft, "Draw a path.", {
      paperSize: "a4",
      orientation: "portrait",
      guideStrength: "normal",
      outlineOnly: false,
      checklist: false,
    });
    expect(full.ideas.map((idea) => idea.phrase)).toEqual(draft.ideas.map((idea) => idea.phrase));
    expect(full.ideas[0]?.detail).toBe("Detail 1");
    const outlineOnly = buildPaperDraft(draft, "Draw a path.", {
      paperSize: "a4",
      orientation: "portrait",
      guideStrength: "faint",
      outlineOnly: true,
      checklist: true,
    });
    expect(outlineOnly.ideas.map((idea) => idea.phrase)).toEqual(draft.ideas.map((idea) => idea.phrase));
    expect(outlineOnly.ideas.every((idea) => idea.detail === "")).toBe(true);
  });

  it("matches Cheat-sheet A4 and Letter millimetres, including landscape", () => {
    expect(paperPageMm("a4", "portrait")).toEqual({
      widthMm: PAPER_SIZES.a4.widthMm,
      heightMm: PAPER_SIZES.a4.heightMm,
      cssSize: "A4 portrait",
    });
    expect(paperPageMm("letter", "landscape")).toEqual({
      widthMm: PAPER_SIZES.letter.heightMm,
      heightMm: PAPER_SIZES.letter.widthMm,
      cssSize: "letter landscape",
    });
  });
});
