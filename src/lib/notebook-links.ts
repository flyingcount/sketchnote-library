/**
 * Housekeeping for notebook membership and covers.
 * These clears are not user metadata edits, so they keep the existing `updatedAt`.
 */

import type { Notebook, NotebookFilter, Sketchnote } from "./types";

/** Drop a notebookId that no longer points at a living notebook. */
export function unfileIfNotebookMissing(note: Sketchnote, knownNotebookIds: Iterable<string>): Sketchnote {
  if (!note.notebookId) return note;
  const known = knownNotebookIds instanceof Set ? knownNotebookIds : new Set(knownNotebookIds);
  if (known.has(note.notebookId)) return note;
  const next = { ...note };
  delete next.notebookId;
  return next;
}

/** Drop a cover that no longer points at a living sketchnote. */
export function clearCoverIfNoteMissing(notebook: Notebook, knownNoteIds: Iterable<string>): Notebook {
  if (!notebook.coverSketchnoteId) return notebook;
  const known = knownNoteIds instanceof Set ? knownNoteIds : new Set(knownNoteIds);
  if (known.has(notebook.coverSketchnoteId)) return notebook;
  const next = { ...notebook };
  delete next.coverSketchnoteId;
  return next;
}

/**
 * Keep All / Unfiled, keep a notebook that still exists, otherwise fall back to Unfiled
 * so a notebook removed by sync does not leave the gallery empty.
 */
export function resolveNotebookFilter(filter: NotebookFilter, notebooks: Iterable<{ id: string }>): NotebookFilter {
  if (filter === "all" || filter === "unfiled") return filter;
  for (const notebook of notebooks) {
    if (notebook.id === filter) return filter;
  }
  return "unfiled";
}
