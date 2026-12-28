/** Domain types for Sketchnote Library. */

export type SketchnoteKind = "pdf" | "image";

/** Status of local handwriting OCR for a sketchnote. */
export type OcrStatus = "done" | "error";

/** Metadata for one scanned sketchnote (a PDF or a single page image). */
export interface Sketchnote {
  id: string;
  title: string;
  /** Sketchnote date as YYYY-MM-DD (defaults to the day it was added). */
  date: string;
  /** Optional book, talk, podcast, or meeting the sketchnote came from. */
  source: string;
  /** Normalised tags: trimmed, lowercase, no duplicates. */
  tags: string[];
  /** Optional short summary. */
  notes: string;
  pageCount: number;
  mimeType: string;
  fileName: string;
  fileSize: number;
  kind: SketchnoteKind;
  /** ISO timestamps. */
  createdAt: string;
  updatedAt: string;
  /** Phase 3: extracted handwriting text from local OCR (editable). */
  ocrText?: string;
  /** Phase 3: whether OCR has run on this scan ("done" or "error"; undefined = not run yet). */
  ocrStatus?: OcrStatus;
  /** Phase 3: ISO timestamp of the last OCR run. */
  ocrUpdatedAt?: string;
  /** Phase 3: normalised tag suggestions derived from OCR, excluding tags already on the note. */
  suggestedTags?: string[];
  /** Phase 4C: notebook this sketchnote belongs to. Missing or unknown ids mean Unfiled. */
  notebookId?: string;
}

/** Fields the user or local OCR can edit. */
export type SketchnotePatch = Partial<
  Pick<
    Sketchnote,
    "title" | "date" | "source" | "tags" | "notes" | "ocrText" | "ocrStatus" | "ocrUpdatedAt" | "suggestedTags"
  >
> & {
  /** Set a notebook id, or `null` / `""` to move the sketchnote to Unfiled. */
  notebookId?: string | null;
};

export type SortOrder = "newest" | "oldest" | "title";

/** `"all"` shows every sketchnote; `"unfiled"` shows notes with no notebook; otherwise a notebook id. */
export type NotebookFilter = "all" | "unfiled" | string;

export interface LibraryQuery {
  search: string;
  /** Every selected tag must be present on a matching sketchnote. */
  tags: string[];
  sort: SortOrder;
  /** Phase 4C notebook filter. Defaults to `"all"`. */
  notebook?: NotebookFilter;
}

/** Phase 4C: a named collection of sketchnotes (Books, Meetings, Talks, Music, …). */
export interface Notebook {
  id: string;
  name: string;
  /** Optional sketchnote whose thumbnail is used as the notebook cover. */
  coverSketchnoteId?: string;
  /** Optional `#rrggbb` colour for the notebook card. */
  color?: string;
  /** Display order on the notebook shelf, lowest first. */
  order: number;
  createdAt: string;
  updatedAt: string;
}

/** Fields the user can edit on a notebook. */
export type NotebookPatch = Partial<Pick<Notebook, "name" | "coverSketchnoteId" | "color" | "order">>;

/**
 * Phase 2 (Icon Sniper). A hand-drawn icon snipped from a sketchnote page,
 * with the paper removed so only the ink and shading remain.
 */
export interface SnippedIcon {
  id: string;
  sketchnoteId: string;
  /** 1-based page the icon was snipped from. */
  page: number;
  /** Icon name shown in the Palette. */
  label: string;
  /** One of the Palette categories, e.g. "People" or "Other". */
  category: string;
  tags: string[];
  width: number;
  height: number;
  /** Transparent PNG of the icon. */
  blob: Blob;
  createdAt: string;
  updatedAt: string;
}

/** Fields of an IconSnip the user can edit in the Palette. */
export type SnippedIconPatch = Partial<Pick<SnippedIcon, "label" | "category" | "tags">>;

export const ACCEPTED_MIME_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp"] as const;
