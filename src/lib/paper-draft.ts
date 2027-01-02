/**
 * Paper draft for Generate (Phase 5H).
 * The draft is a light guide Paul can print or copy onto paper. Idea text stays unchanged.
 */

import { PAPER_SIZES, type PaperSize, type SheetOrientation } from "./cheatsheet";
import type { LayoutDraft } from "./generate-layout-edit";

export type GuideStrength = "normal" | "faint";

export interface PaperDraftOptions {
  paperSize: PaperSize;
  orientation: SheetOrientation;
  guideStrength: GuideStrength;
  outlineOnly: boolean;
  checklist: boolean;
}

export interface PaperDraftIdea {
  number: number;
  phrase: string;
  detail: string;
  iconHint: string;
  iconId: string | null;
}

export interface PaperDraftPage {
  title: string;
  drawingHint: string;
  ideas: PaperDraftIdea[];
  widthMm: number;
  heightMm: number;
  cssSize: string;
}

export const DEFAULT_PAPER_DRAFT_OPTIONS: PaperDraftOptions = {
  paperSize: "a4",
  orientation: "portrait",
  guideStrength: "normal",
  outlineOnly: false,
  checklist: false,
};

export function paperPageMm(paperSize: PaperSize, orientation: SheetOrientation): { widthMm: number; heightMm: number; cssSize: string } {
  const paper = PAPER_SIZES[paperSize];
  if (orientation === "landscape") {
    return { widthMm: paper.heightMm, heightMm: paper.widthMm, cssSize: `${paper.cssSize} landscape` };
  }
  return { widthMm: paper.widthMm, heightMm: paper.heightMm, cssSize: `${paper.cssSize} portrait` };
}

/** Build the printable draft from the current layout edits. Phrases are copied, not rewritten. */
export function buildPaperDraft(draft: LayoutDraft, drawingHint: string, options: PaperDraftOptions): PaperDraftPage {
  const page = paperPageMm(options.paperSize, options.orientation);
  return {
    title: draft.title,
    drawingHint: drawingHint.trim(),
    ideas: draft.ideas.map((idea, index) => ({
      number: index + 1,
      phrase: idea.phrase,
      detail: options.outlineOnly ? "" : idea.detail,
      iconHint: idea.iconHint,
      iconId: idea.iconId,
    })),
    widthMm: page.widthMm,
    heightMm: page.heightMm,
    cssSize: page.cssSize,
  };
}

export function guideStroke(strength: GuideStrength): string {
  return strength === "faint" ? "#d5cbb8" : "#b7aa96";
}
