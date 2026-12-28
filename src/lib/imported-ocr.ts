/**
 * Local handwriting OCR for sketchnotes that arrived from OneDrive.
 * Runs on this device only; callers schedule auto-sync after the writes.
 */

import { tagCounts } from "./library";
import { suggestTagsFromOcr } from "./ocr";
import { runOcrOnBlob } from "./ocr-client";
import { getStore } from "./storage";
import type { Sketchnote } from "./types";

export async function queueImportedOcr(notes: Sketchnote[]): Promise<void> {
  if (notes.length === 0) return;
  const store = getStore();
  const libraryTags = tagCounts(await store.list()).map((t) => t.tag);
  for (const target of notes) {
    if (target.ocrUpdatedAt) continue;
    try {
      const blob = await store.getFile(target.id);
      if (!blob) continue;
      const ocrText = await runOcrOnBlob(blob, target.mimeType);
      const latest = (await store.get(target.id)) ?? target;
      const suggestedTags = suggestTagsFromOcr({
        ocrText,
        title: latest.title,
        source: latest.source,
        existingTags: latest.tags,
        libraryTags,
      });
      await store.update(target.id, {
        ocrText,
        ocrStatus: "done",
        ocrUpdatedAt: new Date().toISOString(),
        suggestedTags,
      });
    } catch {
      await store
        .update(target.id, {
          ocrStatus: "error",
          ocrUpdatedAt: new Date().toISOString(),
        })
        .catch(() => undefined);
    }
  }
}
