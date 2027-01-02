/**
 * Editable generated sketchnote drafts (Phase 5G).
 * The saved PNG is a normal library item. This record keeps the layout editable.
 */

import { coerceLayoutDraft, type LayoutDraft } from "./generate-layout-edit";

export interface GeneratedDraft {
  id: string;
  sketchnoteId: string;
  title: string;
  source: string;
  layout: LayoutDraft;
  createdAt: string;
  updatedAt: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function coerceGeneratedDraft(value: unknown): GeneratedDraft | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || !value.id) return null;
  if (typeof value.sketchnoteId !== "string" || !value.sketchnoteId) return null;
  const layout = coerceLayoutDraft(value.layout);
  if (!layout) return null;
  const now = new Date(0).toISOString();
  return {
    id: value.id.slice(0, 80),
    sketchnoteId: value.sketchnoteId.slice(0, 80),
    title: typeof value.title === "string" ? value.title.slice(0, 120) : layout.title,
    source: typeof value.source === "string" ? value.source.slice(0, 160) : "",
    layout,
    createdAt: typeof value.createdAt === "string" && value.createdAt ? value.createdAt : now,
    updatedAt: typeof value.updatedAt === "string" && value.updatedAt ? value.updatedAt : now,
  };
}
