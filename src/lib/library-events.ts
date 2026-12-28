/**
 * Tiny in-page event bus for local library writes.
 *
 * UI code emits after a successful SketchnoteStore write so automatic OneDrive
 * sync can debounce without putting React or storage inside this module.
 * Remote sync refreshes use a separate event so they do not retrigger a sync.
 */

export const LIBRARY_CHANGE_EVENT = "sketchnote-library:change";
export const LIBRARY_SYNC_EVENT = "sketchnote-library:sync-complete";

export type LibraryChangeKind =
  | "add"
  | "metadata"
  | "ocr"
  | "delete"
  | "icon-snip"
  | "icon-edit"
  | "icon-delete"
  | "import"
  | "notebook";

export interface LibrarySyncDetail {
  importedNoteIds: string[];
  pulled: boolean;
}

const LOCAL_KINDS = new Set<LibraryChangeKind>([
  "add",
  "metadata",
  "ocr",
  "delete",
  "icon-snip",
  "icon-edit",
  "icon-delete",
  "import",
  "notebook",
]);

function bus(): EventTarget | null {
  if (typeof EventTarget === "undefined") return null;
  const g = globalThis as typeof globalThis & { __sketchnoteLibraryEvents?: EventTarget };
  if (!g.__sketchnoteLibraryEvents) g.__sketchnoteLibraryEvents = new EventTarget();
  return g.__sketchnoteLibraryEvents;
}

export function isLocalLibraryChange(kind: string): kind is LibraryChangeKind {
  return LOCAL_KINDS.has(kind as LibraryChangeKind);
}

/** Notify listeners that a local library write succeeded. */
export function emitLibraryChange(kind: LibraryChangeKind): void {
  const target = bus();
  if (!target) return;
  target.dispatchEvent(new CustomEvent(LIBRARY_CHANGE_EVENT, { detail: { kind } }));
}

/** Subscribe to local library writes. Returns an unsubscribe function. */
export function onLibraryChange(cb: (kind: LibraryChangeKind) => void): () => void {
  const target = bus();
  if (!target) return () => undefined;
  const handler = (event: Event) => {
    const kind = (event as CustomEvent<{ kind?: string }>).detail?.kind;
    if (kind && isLocalLibraryChange(kind)) cb(kind);
  };
  target.addEventListener(LIBRARY_CHANGE_EVENT, handler);
  return () => target.removeEventListener(LIBRARY_CHANGE_EVENT, handler);
}

/** Notify pages that a OneDrive sync finished so they can refresh lists. */
export function emitLibrarySyncComplete(detail: LibrarySyncDetail): void {
  const target = bus();
  if (!target) return;
  target.dispatchEvent(new CustomEvent(LIBRARY_SYNC_EVENT, { detail }));
}

/** Subscribe to completed OneDrive syncs. Returns an unsubscribe function. */
export function onLibrarySyncComplete(cb: (detail: LibrarySyncDetail) => void): () => void {
  const target = bus();
  if (!target) return () => undefined;
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<LibrarySyncDetail>).detail;
    cb({
      importedNoteIds: Array.isArray(detail?.importedNoteIds) ? detail.importedNoteIds : [],
      pulled: Boolean(detail?.pulled),
    });
  };
  target.addEventListener(LIBRARY_SYNC_EVENT, handler);
  return () => target.removeEventListener(LIBRARY_SYNC_EVENT, handler);
}
