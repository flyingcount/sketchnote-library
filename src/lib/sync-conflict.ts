import type { Sketchnote } from "./types";

/** Shared copy when a save would overwrite a newer OneDrive pull. */
export const STALE_EDIT_MESSAGE =
  "This item was updated from OneDrive. Close this dialog and open it again to see the latest details.";

export function isStaleEdit(openedUpdatedAt: string, latestUpdatedAt: string | undefined): boolean {
  return Boolean(latestUpdatedAt && latestUpdatedAt !== openedUpdatedAt);
}

/** True when title, date, source, notes, tags, or notebook changed. OCR-only writes do not count. */
export function metadataDiffers(
  opened: Pick<Sketchnote, "title" | "date" | "source" | "notes" | "tags" | "notebookId">,
  latest: Pick<Sketchnote, "title" | "date" | "source" | "notes" | "tags" | "notebookId">,
): boolean {
  return (
    opened.title !== latest.title ||
    opened.date !== latest.date ||
    opened.source !== latest.source ||
    opened.notes !== latest.notes ||
    opened.tags.join("\0") !== latest.tags.join("\0") ||
    (opened.notebookId ?? "") !== (latest.notebookId ?? "")
  );
}
