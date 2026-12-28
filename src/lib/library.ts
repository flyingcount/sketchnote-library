import type { LibraryQuery, Notebook, NotebookFilter, Sketchnote, SketchnoteKind, SortOrder } from "./types";

export const SORT_OPTIONS: { value: SortOrder; label: string }[] = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "title", label: "Title A–Z" },
];

const EXTENSION_MIME: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

/** Normalise one tag: trim, collapse inner whitespace, lowercase. Empty tags become "". */
export function normalizeTag(tag: string): string {
  return tag.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Normalise a list of tags (or a comma-separated string). Drops empties and duplicates,
 * keeping the order the tags were first entered.
 */
export function normalizeTags(input: string[] | string | null | undefined): string[] {
  if (!input) return [];
  const parts = Array.isArray(input) ? input : input.split(/[,\n]/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    // A single array entry may itself contain commas (pasted text).
    for (const piece of String(part).split(/[,\n]/)) {
      const tag = normalizeTag(piece);
      if (!tag || seen.has(tag)) continue;
      seen.add(tag);
      out.push(tag);
    }
  }
  return out;
}

/** Turn a file name into a readable default title. */
export function titleFromFilename(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  const withoutExt = base.replace(/\.[a-z0-9]{1,5}$/i, "");
  const cleaned = withoutExt.replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
  return cleaned || "Untitled sketchnote";
}

/** Local calendar date as YYYY-MM-DD. */
export function todayISODate(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isValidISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Format YYYY-MM-DD for display, e.g. "28 Dec 2026". Falls back to the raw value. */
export function formatDate(value: string): string {
  if (!isValidISODate(value)) return value;
  const [y, m, d] = value.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Work out the MIME type from the file type, falling back to the extension. */
export function detectMimeType(file: { name: string; type?: string }): string | null {
  const type = (file.type ?? "").toLowerCase();
  if (type === "application/pdf" || type === "image/png" || type === "image/jpeg" || type === "image/webp") return type;
  if (type === "image/jpg") return "image/jpeg";
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return EXTENSION_MIME[ext] ?? null;
}

export function kindForMime(mimeType: string): SketchnoteKind {
  return mimeType === "application/pdf" ? "pdf" : "image";
}

export function isAcceptedFile(file: { name: string; type?: string }): boolean {
  return detectMimeType(file) !== null;
}

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/**
 * Live search: every whitespace-separated word must appear in the title, source, tags,
 * notes, extracted handwriting (OCR), or file name (case- and accent-insensitive).
 */
export function matchesSearch(note: Sketchnote, search: string): boolean {
  const words = fold(search).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = fold(
    [note.title, note.source, note.tags.join(" "), note.notes, note.ocrText ?? "", note.fileName].join(" \n "),
  );
  return words.every((word) => haystack.includes(word));
}

/**
 * When a search matches a sketchnote's extracted handwriting (ocrText) rather than its
 * visible metadata alone, return a short excerpt around the first matched word.
 */
export function ocrMatchSnippet(note: Sketchnote, search: string, maxLength = 110): string | null {
  const ocr = note.ocrText?.trim();
  if (!ocr) return null;
  const words = fold(search).split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const metaHaystack = fold([note.title, note.source, note.tags.join(" "), note.notes].join(" \n "));
  const flat = ocr.replace(/\s+/g, " ").trim();
  const foldedOcr = fold(flat);
  // Prefer a word that matched in OCR and wasn't already in metadata, falling back to any OCR match.
  const ocrOnlyWord = words.find((w) => foldedOcr.includes(w) && !metaHaystack.includes(w));
  const hitWord = ocrOnlyWord ?? words.find((w) => foldedOcr.includes(w));
  if (!hitWord) return null;
  // Only show the handwriting snippet when at least one search word came from OCR.
  if (!ocrOnlyWord) return null;
  const index = foldedOcr.indexOf(hitWord);
  if (index < 0) return null;
  const half = Math.max(20, Math.floor((maxLength - hitWord.length) / 2));
  let start = Math.max(0, index - half);
  let end = Math.min(flat.length, start + maxLength);
  if (end - start < maxLength) start = Math.max(0, end - maxLength);
  // Snap to word boundaries when possible.
  if (start > 0) {
    const space = flat.indexOf(" ", start);
    if (space > 0 && space < index) start = space + 1;
  }
  if (end < flat.length) {
    const space = flat.lastIndexOf(" ", end);
    if (space > index + hitWord.length) end = space;
  }
  const prefix = start > 0 ? "…" : "";
  const suffix = end < flat.length ? "…" : "";
  return `${prefix}${flat.slice(start, end).trim()}${suffix}`;
}

export function matchesTags(note: Sketchnote, tags: string[]): boolean {
  const wanted = normalizeTags(tags);
  return wanted.every((tag) => note.tags.includes(tag));
}

/**
 * True when the sketchnote belongs in the selected notebook filter.
 * If `knownNotebookIds` is given, a notebookId that is not in that set counts as Unfiled.
 */
export function matchesNotebook(
  note: Sketchnote,
  notebook: NotebookFilter | undefined,
  knownNotebookIds?: Iterable<string>,
): boolean {
  if (!notebook || notebook === "all") return true;
  const known = knownNotebookIds ? new Set(knownNotebookIds) : null;
  const filedId = note.notebookId && (!known || known.has(note.notebookId)) ? note.notebookId : undefined;
  if (notebook === "unfiled") return !filedId;
  return filedId === notebook;
}

/** Sketchnotes filed in one notebook, in the given list order. */
export function notesInNotebook(notes: Sketchnote[], notebookId: string): Sketchnote[] {
  return notes.filter((note) => note.notebookId === notebookId);
}

/** How many sketchnotes sit in each notebook, plus the unfiled count. */
export function notebookCounts(notes: Sketchnote[]): { unfiled: number; byId: Record<string, number> } {
  const byId: Record<string, number> = {};
  let unfiled = 0;
  for (const note of notes) {
    if (!note.notebookId) {
      unfiled++;
      continue;
    }
    byId[note.notebookId] = (byId[note.notebookId] ?? 0) + 1;
  }
  return { unfiled, byId };
}

/**
 * Cover sketchnote for a notebook card: the chosen cover if it is still in the notebook,
 * otherwise the most recently updated sketchnote in that notebook.
 */
export function coverNoteForNotebook(notebook: Notebook, notes: Sketchnote[]): Sketchnote | null {
  const members = notesInNotebook(notes, notebook.id);
  if (members.length === 0) return null;
  if (notebook.coverSketchnoteId) {
    const chosen = members.find((note) => note.id === notebook.coverSketchnoteId);
    if (chosen) return chosen;
  }
  return [...members].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

/** Sort notebooks for the shelf: `order`, then name. */
export function sortNotebooks(notebooks: Notebook[]): Notebook[] {
  return [...notebooks].sort(
    (a, b) => a.order - b.order || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
  );
}

export function compareSketchnotes(a: Sketchnote, b: Sketchnote, sort: SortOrder): number {
  if (sort === "title") {
    const byTitle = a.title.localeCompare(b.title, undefined, { sensitivity: "base", numeric: true });
    if (byTitle !== 0) return byTitle;
    return b.createdAt.localeCompare(a.createdAt);
  }
  const direction = sort === "oldest" ? 1 : -1;
  const byDate = a.date.localeCompare(b.date);
  if (byDate !== 0) return byDate * direction;
  const byCreated = a.createdAt.localeCompare(b.createdAt);
  if (byCreated !== 0) return byCreated * direction;
  return a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
}

export function filterAndSort(notes: Sketchnote[], query: LibraryQuery, notebooks?: Notebook[]): Sketchnote[] {
  const known = notebooks?.map((notebook) => notebook.id);
  return notes
    .filter(
      (note) =>
        matchesSearch(note, query.search) &&
        matchesTags(note, query.tags) &&
        matchesNotebook(note, query.notebook, known),
    )
    .sort((a, b) => compareSketchnotes(a, b, query.sort));
}

export interface TagCount {
  tag: string;
  count: number;
}

/** All tags in use with how many sketchnotes carry them, most used first, then A–Z. */
export function tagCounts(notes: Sketchnote[]): TagCount[] {
  const counts = new Map<string, number>();
  for (const note of notes) {
    for (const tag of note.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function pageLabel(pageCount: number): string {
  return pageCount === 1 ? "1 page" : `${pageCount} pages`;
}
