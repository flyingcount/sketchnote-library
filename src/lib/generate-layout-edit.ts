/**
 * Editable one-page layout for Generate (Phase 5F).
 * Edits stay on this device in the Generate draft. Nothing is saved to the library yet.
 */

import { MAX_IDEAS, MIN_IDEAS, type GenerateOutline, type OutlineIdea, type OutlineLink } from "./generate-outline";
import {
  PAGE_HEIGHT,
  PAGE_MARGIN,
  PAGE_WIDTH,
  isLayoutTemplate,
  layoutOutline,
  layoutWithBoxes,
  startingLayoutTemplate,
  type LayoutBox,
  type LayoutRect,
  type LayoutTemplate,
  type SketchnoteLayout,
} from "./generate-layout";

export const LAYOUT_EDIT_LIMIT = 30;
export const MIN_BOX_WIDTH = 96;
export const MIN_BOX_HEIGHT = 64;

export interface LayoutDraft {
  template: LayoutTemplate;
  title: string;
  ideas: OutlineIdea[];
  links: OutlineLink[];
  boxes: LayoutBox[];
  titleBox: LayoutRect;
  positionsCustom: boolean;
}

export interface LayoutHistory {
  past: LayoutDraft[];
  present: LayoutDraft;
  future: LayoutDraft[];
}

function cloneDraft(draft: LayoutDraft): LayoutDraft {
  return {
    template: draft.template,
    title: draft.title,
    ideas: draft.ideas.map((idea) => ({ ...idea })),
    links: draft.links.map((link) => ({ ...link })),
    boxes: draft.boxes.map((box) => ({ ...box })),
    titleBox: { ...draft.titleBox },
    positionsCustom: draft.positionsCustom,
  };
}

function outlineFromDraft(draft: LayoutDraft, base: GenerateOutline): GenerateOutline {
  return {
    ...base,
    title: draft.title,
    ideas: draft.ideas.map((idea, index) => ({ ...idea, id: idea.id || `idea-${index + 1}` })),
    links: draft.links,
  };
}

function renumber(boxes: LayoutBox[], ideas: OutlineIdea[]): LayoutBox[] {
  return ideas.map((idea, index) => {
    const existing = boxes.find((box) => box.ideaId === idea.id);
    return {
      id: `box-${idea.id}`,
      ideaId: idea.id,
      phrase: idea.phrase,
      detail: idea.detail,
      iconId: idea.iconId,
      iconHint: idea.iconHint,
      number: index + 1,
      x: existing?.x ?? PAGE_MARGIN,
      y: existing?.y ?? 140 + index * 12,
      w: existing?.w ?? 220,
      h: existing?.h ?? 96,
    };
  });
}

export function clampBox(rect: LayoutRect): LayoutRect {
  const w = Math.min(PAGE_WIDTH - PAGE_MARGIN * 2, Math.max(MIN_BOX_WIDTH, rect.w));
  const h = Math.min(PAGE_HEIGHT - 120, Math.max(MIN_BOX_HEIGHT, rect.h));
  const x = Math.min(PAGE_WIDTH - PAGE_MARGIN - w, Math.max(PAGE_MARGIN, rect.x));
  const y = Math.min(PAGE_HEIGHT - PAGE_MARGIN - h, Math.max(100, rect.y));
  return { x, y, w, h };
}

export function draftFromOutline(outline: GenerateOutline, template = startingLayoutTemplate(outline)): LayoutDraft {
  const layout = layoutOutline(outline, template);
  return {
    template,
    title: outline.title,
    ideas: outline.ideas.map((idea) => ({ ...idea })),
    links: outline.links.map((link) => ({ ...link })),
    boxes: layout.boxes.map((box) => ({ ...box })),
    titleBox: { ...layout.titleBox },
    positionsCustom: false,
  };
}

export function layoutFromDraft(draft: LayoutDraft, base: GenerateOutline): SketchnoteLayout {
  const outline = outlineFromDraft(draft, base);
  const generated = layoutOutline(outline, draft.template);
  const boxes = renumber(draft.boxes, draft.ideas);
  return layoutWithBoxes({ ...generated, titleBox: draft.titleBox, title: draft.title }, outline, boxes);
}

export function draftsMatch(a: LayoutDraft, b: LayoutDraft): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function createHistory(draft: LayoutDraft): LayoutHistory {
  return { past: [], present: cloneDraft(draft), future: [] };
}

export function pushHistory(history: LayoutHistory, next: LayoutDraft): LayoutHistory {
  if (draftsMatch(history.present, next)) return history;
  return {
    past: [...history.past, cloneDraft(history.present)].slice(-LAYOUT_EDIT_LIMIT),
    present: cloneDraft(next),
    future: [],
  };
}

export function undoHistory(history: LayoutHistory): LayoutHistory {
  const previous = history.past[history.past.length - 1];
  if (!previous) return history;
  return {
    past: history.past.slice(0, -1),
    present: cloneDraft(previous),
    future: [cloneDraft(history.present), ...history.future].slice(0, LAYOUT_EDIT_LIMIT),
  };
}

export function redoHistory(history: LayoutHistory): LayoutHistory {
  const next = history.future[0];
  if (!next) return history;
  return {
    past: [...history.past, cloneDraft(history.present)].slice(-LAYOUT_EDIT_LIMIT),
    present: cloneDraft(next),
    future: history.future.slice(1),
  };
}

export function moveBox(draft: LayoutDraft, ideaId: string, dx: number, dy: number): LayoutDraft {
  return {
    ...cloneDraft(draft),
    positionsCustom: true,
    boxes: draft.boxes.map((box) => (box.ideaId === ideaId ? { ...box, ...clampBox({ ...box, x: box.x + dx, y: box.y + dy }) } : box)),
  };
}

export function resizeBox(draft: LayoutDraft, ideaId: string, dw: number, dh: number): LayoutDraft {
  return {
    ...cloneDraft(draft),
    positionsCustom: true,
    boxes: draft.boxes.map((box) =>
      box.ideaId === ideaId ? { ...box, ...clampBox({ ...box, w: box.w + dw, h: box.h + dh }) } : box,
    ),
  };
}

export function setDraftTitle(draft: LayoutDraft, title: string): LayoutDraft {
  return { ...cloneDraft(draft), title: title.slice(0, 120) };
}

export function setIdeaText(draft: LayoutDraft, ideaId: string, patch: { phrase?: string; detail?: string }): LayoutDraft {
  const ideas = draft.ideas.map((idea) =>
    idea.id === ideaId
      ? {
          ...idea,
          phrase: patch.phrase === undefined ? idea.phrase : patch.phrase.slice(0, 120),
          detail: patch.detail === undefined ? idea.detail : patch.detail.slice(0, 400),
        }
      : idea,
  );
  return { ...cloneDraft(draft), ideas, boxes: renumber(draft.boxes, ideas) };
}

export function setIdeaIcon(draft: LayoutDraft, ideaId: string, iconId: string | null): LayoutDraft {
  const ideas = draft.ideas.map((idea) => (idea.id === ideaId ? { ...idea, iconId } : idea));
  return { ...cloneDraft(draft), ideas, boxes: renumber(draft.boxes, ideas) };
}

export function addIdea(draft: LayoutDraft): LayoutDraft | null {
  if (draft.ideas.length >= MAX_IDEAS) return null;
  let n = draft.ideas.length + 1;
  while (draft.ideas.some((idea) => idea.id === `idea-${n}`)) n += 1;
  const id = `idea-${n}`;
  const idea: OutlineIdea = { id, phrase: "New idea", detail: "", iconHint: "", iconId: null };
  const ideas = [...draft.ideas, idea];
  return { ...cloneDraft(draft), ideas, boxes: renumber(draft.boxes, ideas), positionsCustom: true };
}

export function removeIdea(draft: LayoutDraft, ideaId: string): LayoutDraft | null {
  if (draft.ideas.length <= MIN_IDEAS) return null;
  const ideas = draft.ideas.filter((idea) => idea.id !== ideaId);
  if (ideas.length === draft.ideas.length) return null;
  return {
    ...cloneDraft(draft),
    ideas,
    links: draft.links.filter((link) => link.from !== ideaId && link.to !== ideaId),
    boxes: renumber(
      draft.boxes.filter((box) => box.ideaId !== ideaId),
      ideas,
    ),
  };
}

export function reorderIdea(draft: LayoutDraft, ideaId: string, direction: -1 | 1): LayoutDraft {
  const index = draft.ideas.findIndex((idea) => idea.id === ideaId);
  const nextIndex = index + direction;
  if (index < 0 || nextIndex < 0 || nextIndex >= draft.ideas.length) return draft;
  const ideas = draft.ideas.map((idea) => ({ ...idea }));
  const [moved] = ideas.splice(index, 1);
  ideas.splice(nextIndex, 0, moved!);
  return { ...cloneDraft(draft), ideas, boxes: renumber(draft.boxes, ideas) };
}

export function addLink(draft: LayoutDraft, from: string, to: string, label: string): LayoutDraft | null {
  if (!from || !to || from === to) return null;
  if (!draft.ideas.some((idea) => idea.id === from) || !draft.ideas.some((idea) => idea.id === to)) return null;
  if (draft.links.some((link) => link.from === from && link.to === to)) return null;
  return { ...cloneDraft(draft), links: [...draft.links, { from, to, label: label.slice(0, 40) }] };
}

export function removeLink(draft: LayoutDraft, from: string, to: string): LayoutDraft {
  return { ...cloneDraft(draft), links: draft.links.filter((link) => !(link.from === from && link.to === to)) };
}

export function setLinkLabel(draft: LayoutDraft, from: string, to: string, label: string): LayoutDraft {
  return {
    ...cloneDraft(draft),
    links: draft.links.map((link) => (link.from === from && link.to === to ? { ...link, label: label.slice(0, 40) } : link)),
  };
}

/** Rebuild box positions for a new template, keeping words, icons, and links. */
export function switchDraftTemplate(draft: LayoutDraft, template: LayoutTemplate, base: GenerateOutline): LayoutDraft {
  const next = draftFromOutline(outlineFromDraft(draft, base), template);
  return { ...next, positionsCustom: false };
}

export function coerceLayoutDraft(value: unknown): LayoutDraft | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (!isLayoutTemplate(record.template) || typeof record.title !== "string" || !Array.isArray(record.ideas)) return null;
  const ideas: OutlineIdea[] = [];
  for (const item of record.ideas) {
    if (!item || typeof item !== "object") return null;
    const idea = item as Record<string, unknown>;
    if (typeof idea.id !== "string" || typeof idea.phrase !== "string") return null;
    ideas.push({
      id: idea.id.slice(0, 40),
      phrase: idea.phrase.slice(0, 120),
      detail: typeof idea.detail === "string" ? idea.detail.slice(0, 400) : "",
      iconHint: typeof idea.iconHint === "string" ? idea.iconHint.slice(0, 80) : "",
      iconId: typeof idea.iconId === "string" ? idea.iconId.slice(0, 80) : null,
    });
  }
  if (ideas.length < MIN_IDEAS || ideas.length > MAX_IDEAS) return null;
  const links: OutlineLink[] = Array.isArray(record.links)
    ? record.links
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
        .map((item) => ({
          from: typeof item.from === "string" ? item.from.slice(0, 40) : "",
          to: typeof item.to === "string" ? item.to.slice(0, 40) : "",
          label: typeof item.label === "string" ? item.label.slice(0, 40) : "",
        }))
        .filter((link) => link.from && link.to)
    : [];
  const boxes: LayoutBox[] = Array.isArray(record.boxes)
    ? record.boxes
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
        .map((item, index) => ({
          id: typeof item.id === "string" ? item.id : `box-${index + 1}`,
          ideaId: typeof item.ideaId === "string" ? item.ideaId : "",
          phrase: typeof item.phrase === "string" ? item.phrase : "",
          detail: typeof item.detail === "string" ? item.detail : "",
          iconId: typeof item.iconId === "string" ? item.iconId : null,
          iconHint: typeof item.iconHint === "string" ? item.iconHint : "",
          number: typeof item.number === "number" ? item.number : index + 1,
          x: typeof item.x === "number" ? item.x : PAGE_MARGIN,
          y: typeof item.y === "number" ? item.y : 140,
          w: typeof item.w === "number" ? item.w : 220,
          h: typeof item.h === "number" ? item.h : 96,
        }))
        .filter((box) => box.ideaId)
    : [];
  const titleBox =
    record.titleBox && typeof record.titleBox === "object"
      ? {
          x: Number((record.titleBox as LayoutRect).x) || PAGE_MARGIN,
          y: Number((record.titleBox as LayoutRect).y) || 28,
          w: Number((record.titleBox as LayoutRect).w) || PAGE_WIDTH - PAGE_MARGIN * 2,
          h: Number((record.titleBox as LayoutRect).h) || 64,
        }
      : { x: PAGE_MARGIN, y: 28, w: PAGE_WIDTH - PAGE_MARGIN * 2, h: 64 };
  return {
    template: record.template,
    title: record.title.slice(0, 120),
    ideas,
    links,
    boxes: boxes.length === ideas.length ? boxes : renumber(boxes, ideas),
    titleBox,
    positionsCustom: record.positionsCustom === true,
  };
}
