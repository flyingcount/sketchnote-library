/**
 * Two-way OneDrive sync engine and inbox scan importer for Sketchnote Library.
 *
 * Syncs with a configurable OneDrive folder (default "Sketchnote Library"):
 * 1. Inbox scan import: any supported PDF/PNG/JPG/WebP dropped directly into
 *    `{syncFolder}/` is downloaded, magic-byte validated, given a thumbnail,
 *    added to IndexedDB, and recorded in the sync manifest.
 * 2. Two-way library & icon sync: merges sketchnotes (including Phase 3 OCR
 *    fields) and snipped icons by `id` with newest `updatedAt` winning,
 *    honouring deletion tombstones so deleted items stay deleted.
 */

import { readBlobBytes } from "./blob-bytes";
import { checkUploadBasics, sniffMimeType } from "./files";
import { skippedPdfMessage } from "./pdf-errors";
import { sanitizeSyncFolderName, writeOneDriveConfig } from "./onedrive-auth";
import {
  deleteItemByPath,
  downloadFileByPath,
  downloadItemBlob,
  ensureFolder,
  isSupportedSketchnoteName,
  listFolderChildrenByPath,
  uploadFileByPath,
} from "./onedrive-graph";
import {
  emptyTombstones,
  mergeTombstones,
  readLocalTombstones,
  writeLocalTombstones,
  type StorageLike,
  type SyncTombstones,
} from "./onedrive-tombstones";
import { clearCoverIfNoteMissing, unfileIfNotebookMissing } from "./notebook-links";
import { coerceGeneratedDraft, type GeneratedDraft } from "./generated-draft";
import { coerceIcon, coerceNotebook, coerceSketchnote, type SketchnoteStore } from "./storage";
import type { Notebook, Sketchnote, SnippedIcon } from "./types";

export const SYNC_SUBFOLDER = ".sketchnote-sync";
export const MANIFEST_VERSION = 1;

export interface SyncedSketchnoteEntry {
  sketchnote: Sketchnote;
  /** Path relative to OneDrive root where the original file bytes live. */
  remoteFilePath: string;
}

export interface SyncedIconEntry {
  icon: Omit<SnippedIcon, "blob">;
  /** Path relative to OneDrive root where the transparent PNG lives. */
  remotePngPath: string;
}

export interface SyncedInboxRecord {
  sketchnoteId: string;
  name: string;
  size: number;
  eTag?: string;
}

export interface OneDriveSyncManifest {
  version: 1;
  updatedAt: string;
  sketchnotes: Record<string, SyncedSketchnoteEntry>;
  icons: Record<string, SyncedIconEntry>;
  tombstones: SyncTombstones;
  inboxItems: Record<string, SyncedInboxRecord>;
  /** Phase 4C notebooks. Missing in v1 manifests. */
  notebooks?: Record<string, Notebook>;
  /** Phase 5G editable generated drafts. Missing in older manifests. */
  generatedDrafts?: Record<string, GeneratedDraft>;
}

export interface PreparedFileResult {
  thumbnail: Blob | null;
  pageCount: number;
}

export interface OneDriveSyncSummary {
  inboxImported: number;
  sketchnotesPulled: number;
  sketchnotesPushed: number;
  iconsPulled: number;
  iconsPushed: number;
  notebooksPulled: number;
  notebooksPushed: number;
  draftsPulled: number;
  draftsPushed: number;
  deletedLocal: number;
  deletedRemote: number;
  errors: string[];
  /** Newly added sketchnotes (e.g. from inbox) that can be queued for local OCR. */
  importedNotes: Sketchnote[];
}

export interface OneDriveSyncOptions {
  accessToken: string;
  syncFolder: string;
  store: SketchnoteStore;
  prepareFile: (blob: Blob, mimeType: string) => Promise<PreparedFileResult>;
  fetchFn?: typeof fetch;
  storage?: StorageLike | null;
  onProgress?: (status: string) => void;
}

export function extensionForMime(mimeType: string, fileName: string): string {
  switch (mimeType) {
    case "application/pdf":
      return "pdf";
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpg";
    case "image/webp":
      return "webp";
    default: {
      const m = /\.([a-z0-9]+)$/i.exec(fileName);
      return m ? m[1].toLowerCase() : "bin";
    }
  }
}

export function emptyManifest(): OneDriveSyncManifest {
  return {
    version: MANIFEST_VERSION,
    updatedAt: new Date(0).toISOString(),
    sketchnotes: {},
    icons: {},
    tombstones: emptyTombstones(),
    inboxItems: {},
    notebooks: {},
    generatedDrafts: {},
  };
}

/** Drop dangling notebook membership and covers from a manifest without bumping timestamps. */
export function clearManifestNotebookLinks(manifest: OneDriveSyncManifest): void {
  if (!manifest.notebooks) manifest.notebooks = {};
  const notebookIds = new Set(Object.keys(manifest.notebooks));
  const noteIds = new Set(Object.keys(manifest.sketchnotes));
  for (const entry of Object.values(manifest.sketchnotes)) {
    entry.sketchnote = unfileIfNotebookMissing(entry.sketchnote, notebookIds);
  }
  for (const [id, notebook] of Object.entries(manifest.notebooks)) {
    manifest.notebooks[id] = clearCoverIfNoteMissing(notebook, noteIds);
  }
}

const KNOWN_MANIFEST_KEYS = new Set([
  "version",
  "updatedAt",
  "sketchnotes",
  "icons",
  "tombstones",
  "inboxItems",
  "notebooks",
  "generatedDrafts",
]);

export function parseSyncManifest(raw: unknown): OneDriveSyncManifest {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return emptyManifest();
  const obj = raw as Record<string, unknown>;
  const manifest = emptyManifest();
  if (typeof obj.updatedAt === "string") manifest.updatedAt = obj.updatedAt;

  if (obj.sketchnotes && typeof obj.sketchnotes === "object" && !Array.isArray(obj.sketchnotes)) {
    for (const [id, val] of Object.entries(obj.sketchnotes as Record<string, unknown>)) {
      if (!val || typeof val !== "object") continue;
      const entry = val as Record<string, unknown>;
      const note = coerceSketchnote(entry.sketchnote);
      const remoteFilePath = typeof entry.remoteFilePath === "string" ? entry.remoteFilePath : "";
      if (note && note.id === id && remoteFilePath) {
        manifest.sketchnotes[id] = { sketchnote: note, remoteFilePath };
      }
    }
  }

  if (obj.icons && typeof obj.icons === "object" && !Array.isArray(obj.icons)) {
    for (const [id, val] of Object.entries(obj.icons as Record<string, unknown>)) {
      if (!val || typeof val !== "object") continue;
      const entry = val as Record<string, unknown>;
      const icon = coerceIcon(entry.icon);
      const remotePngPath = typeof entry.remotePngPath === "string" ? entry.remotePngPath : "";
      if (icon && icon.id === id && remotePngPath) {
        manifest.icons[id] = { icon, remotePngPath };
      }
    }
  }

  if (obj.tombstones && typeof obj.tombstones === "object" && !Array.isArray(obj.tombstones)) {
    const t = obj.tombstones as Record<string, unknown>;
    const toMap = (v: unknown): Record<string, string> => {
      if (!v || typeof v !== "object" || Array.isArray(v)) return {};
      const out: Record<string, string> = {};
      for (const [k, ts] of Object.entries(v as Record<string, unknown>)) {
        if (typeof k === "string" && k && typeof ts === "string" && ts) out[k] = ts;
      }
      return out;
    };
    manifest.tombstones = {
      sketchnotes: toMap(t.sketchnotes),
      icons: toMap(t.icons),
      notebooks: toMap(t.notebooks),
      generatedDrafts: toMap(t.generatedDrafts),
    };
  }

  if (obj.notebooks && typeof obj.notebooks === "object" && !Array.isArray(obj.notebooks)) {
    manifest.notebooks = {};
    for (const [id, val] of Object.entries(obj.notebooks as Record<string, unknown>)) {
      const notebook = coerceNotebook(val);
      if (notebook && notebook.id === id) {
        manifest.notebooks[id] = notebook;
      }
    }
  }

  if (obj.generatedDrafts && typeof obj.generatedDrafts === "object" && !Array.isArray(obj.generatedDrafts)) {
    manifest.generatedDrafts = {};
    for (const [id, val] of Object.entries(obj.generatedDrafts as Record<string, unknown>)) {
      const draft = coerceGeneratedDraft(val);
      if (draft && draft.id === id) manifest.generatedDrafts[id] = draft;
    }
  }

  // Keep unknown keys so a newer manifest round-trips through this build.
  for (const [key, value] of Object.entries(obj)) {
    if (!KNOWN_MANIFEST_KEYS.has(key)) {
      (manifest as unknown as Record<string, unknown>)[key] = value;
    }
  }

  if (obj.inboxItems && typeof obj.inboxItems === "object" && !Array.isArray(obj.inboxItems)) {
    for (const [itemId, val] of Object.entries(obj.inboxItems as Record<string, unknown>)) {
      if (!val || typeof val !== "object") continue;
      const rec = val as Record<string, unknown>;
      if (typeof rec.sketchnoteId === "string" && typeof rec.name === "string") {
        manifest.inboxItems[itemId] = {
          sketchnoteId: rec.sketchnoteId,
          name: rec.name,
          size: typeof rec.size === "number" ? rec.size : 0,
          eTag: typeof rec.eTag === "string" ? rec.eTag : undefined,
        };
      }
    }
  }

  return manifest;
}

/** Validate downloaded OneDrive file bytes using basics + magic-byte sniffing. */
export async function validateDownloadedBytes(
  blob: Blob,
  fileName: string,
): Promise<{ ok: true; mimeType: string; blob: Blob } | { ok: false; reason: string }> {
  const basics = checkUploadBasics({ name: fileName, type: blob.type, size: blob.size });
  if (!basics.ok) return basics;
  const head = await readBlobBytes(blob, 0, 16);
  const sniffed = sniffMimeType(head);
  if (!sniffed) {
    return { ok: false, reason: "does not look like a real PDF or image" };
  }
  const typedBlob = blob.type === sniffed ? blob : new Blob([blob], { type: sniffed });
  return { ok: true, mimeType: sniffed, blob: typedBlob };
}

/** Validate downloaded icon PNG bytes using magic-byte sniffing. */
async function validatePngBytes(blob: Blob): Promise<Blob | null> {
  if (blob.size <= 0) return null;
  const head = await readBlobBytes(blob, 0, 16);
  if (sniffMimeType(head) !== "image/png") return null;
  return blob.type === "image/png" ? blob : new Blob([blob], { type: "image/png" });
}

export function formatSyncSummary(summary: OneDriveSyncSummary): string {
  const parts: string[] = [];
  if (summary.inboxImported > 0) {
    parts.push(`imported ${summary.inboxImported} scan${summary.inboxImported === 1 ? "" : "s"} from folder`);
  }
  if (summary.sketchnotesPulled > 0) {
    parts.push(`pulled ${summary.sketchnotesPulled} sketchnote${summary.sketchnotesPulled === 1 ? "" : "s"}`);
  }
  if (summary.sketchnotesPushed > 0) {
    parts.push(`pushed ${summary.sketchnotesPushed} sketchnote${summary.sketchnotesPushed === 1 ? "" : "s"}`);
  }
  if (summary.iconsPulled > 0) {
    parts.push(`pulled ${summary.iconsPulled} icon${summary.iconsPulled === 1 ? "" : "s"}`);
  }
  if (summary.iconsPushed > 0) {
    parts.push(`pushed ${summary.iconsPushed} icon${summary.iconsPushed === 1 ? "" : "s"}`);
  }
  if (summary.notebooksPulled > 0) {
    parts.push(`pulled ${summary.notebooksPulled} notebook${summary.notebooksPulled === 1 ? "" : "s"}`);
  }
  if (summary.notebooksPushed > 0) {
    parts.push(`pushed ${summary.notebooksPushed} notebook${summary.notebooksPushed === 1 ? "" : "s"}`);
  }
  if (summary.draftsPulled > 0) {
    parts.push(`pulled ${summary.draftsPulled} generated draft${summary.draftsPulled === 1 ? "" : "s"}`);
  }
  if (summary.draftsPushed > 0) {
    parts.push(`pushed ${summary.draftsPushed} generated draft${summary.draftsPushed === 1 ? "" : "s"}`);
  }
  if (summary.deletedLocal > 0) {
    parts.push(`removed ${summary.deletedLocal} deleted item${summary.deletedLocal === 1 ? "" : "s"} locally`);
  }
  if (summary.deletedRemote > 0) {
    parts.push(`removed ${summary.deletedRemote} deleted item${summary.deletedRemote === 1 ? "" : "s"} on OneDrive`);
  }
  if (parts.length === 0) {
    return summary.errors.length > 0
      ? `Sync finished with ${summary.errors.length} warning${summary.errors.length === 1 ? "" : "s"}.`
      : "Everything is already up to date.";
  }
  const sentence = parts.join(", ");
  return sentence.charAt(0).toUpperCase() + sentence.slice(1) + ".";
}

/**
 * Run a full two-way OneDrive sync:
 * - Ensure sync folders exist
 * - Load remote manifest and merge deletion tombstones
 * - Apply remote & local deletions
 * - Discover and import new scans from the OneDrive sync folder
 * - Merge sketchnotes & snipped icons by id (newest updatedAt wins)
 * - Upload updated manifest
 */
export async function syncWithOneDrive(options: OneDriveSyncOptions): Promise<OneDriveSyncSummary> {
  const { accessToken, store, prepareFile, onProgress } = options;
  const fetchFn = options.fetchFn ?? fetch;
  const storage = options.storage;
  const syncFolder = sanitizeSyncFolderName(options.syncFolder);
  const metaFolder = `${syncFolder}/${SYNC_SUBFOLDER}`;
  const filesFolder = `${metaFolder}/files`;
  const iconsFolder = `${metaFolder}/icons`;
  const manifestPath = `${metaFolder}/manifest.json`;

  const summary: OneDriveSyncSummary = {
    inboxImported: 0,
    sketchnotesPulled: 0,
    sketchnotesPushed: 0,
    iconsPulled: 0,
    iconsPushed: 0,
    notebooksPulled: 0,
    notebooksPushed: 0,
    draftsPulled: 0,
    draftsPushed: 0,
    deletedLocal: 0,
    deletedRemote: 0,
    errors: [],
    importedNotes: [],
  };

  onProgress?.(`Checking OneDrive folder “${syncFolder}”…`);
  await ensureFolder(accessToken, syncFolder, fetchFn);
  await ensureFolder(accessToken, metaFolder, fetchFn);
  await ensureFolder(accessToken, filesFolder, fetchFn);
  await ensureFolder(accessToken, iconsFolder, fetchFn);

  onProgress?.("Reading sync manifest…");
  let manifest = emptyManifest();
  const manifestBlob = await downloadFileByPath(accessToken, manifestPath, fetchFn);
  if (manifestBlob) {
    try {
      const text = await manifestBlob.text();
      manifest = parseSyncManifest(JSON.parse(text));
    } catch {
      summary.errors.push("Remote sync manifest was unreadable; rebuilt from local and remote data.");
      manifest = emptyManifest();
    }
  }

  // Merge local and remote tombstones.
  const localTombstones = readLocalTombstones(storage);
  const tombstones = mergeTombstones(localTombstones, manifest.tombstones);
  manifest.tombstones = tombstones;

  if (!manifest.notebooks) manifest.notebooks = {};
  if (!manifest.generatedDrafts) manifest.generatedDrafts = {};
  const notebookTombstones = tombstones.notebooks ?? {};
  const draftTombstones = tombstones.generatedDrafts ?? {};

  // Snapshot local library before applying deletions.
  let localNotes = await store.list();
  let localIcons = await store.listIcons();
  let localNotebooks = await store.listNotebooks();
  let localDrafts = await store.listGeneratedDrafts();

  // 1. Apply remote deletions locally.
  for (const notebook of localNotebooks) {
    const deletedAt = notebookTombstones[notebook.id];
    if (deletedAt && deletedAt >= notebook.updatedAt) {
      await store.deleteNotebook(notebook.id);
      summary.deletedLocal++;
    }
  }
  localNotes = await store.list();
  for (const note of localNotes) {
    const deletedAt = tombstones.sketchnotes[note.id];
    if (deletedAt && deletedAt >= note.updatedAt) {
      await store.delete(note.id);
      summary.deletedLocal++;
    }
  }
  for (const icon of localIcons) {
    const deletedAt = tombstones.icons[icon.id];
    if (deletedAt && deletedAt >= icon.updatedAt) {
      await store.deleteIcon(icon.id);
      summary.deletedLocal++;
    }
  }
  for (const draft of localDrafts) {
    const deletedAt = draftTombstones[draft.id];
    if (deletedAt && deletedAt >= draft.updatedAt) {
      await store.deleteGeneratedDraft(draft.id);
      summary.deletedLocal++;
    }
  }

  // 2. Apply local deletions remotely.
  for (const [id, notebook] of Object.entries({ ...manifest.notebooks })) {
    const deletedAt = notebookTombstones[id];
    if (deletedAt && deletedAt >= notebook.updatedAt) {
      delete manifest.notebooks[id];
      summary.deletedRemote++;
    }
  }
  for (const [id, entry] of Object.entries({ ...manifest.sketchnotes })) {
    const deletedAt = tombstones.sketchnotes[id];
    if (deletedAt && deletedAt >= entry.sketchnote.updatedAt) {
      if (entry.remoteFilePath.startsWith(`${metaFolder}/`)) {
        try {
          await deleteItemByPath(accessToken, entry.remoteFilePath, fetchFn);
        } catch {
          // Best-effort cleanup of internal synced file.
        }
      }
      delete manifest.sketchnotes[id];
      summary.deletedRemote++;
    }
  }
  for (const [id, entry] of Object.entries({ ...manifest.icons })) {
    const deletedAt = tombstones.icons[id];
    if (deletedAt && deletedAt >= entry.icon.updatedAt) {
      try {
        await deleteItemByPath(accessToken, entry.remotePngPath, fetchFn);
      } catch {
        // Best-effort cleanup.
      }
      delete manifest.icons[id];
      summary.deletedRemote++;
    }
  }
  for (const [id, draft] of Object.entries({ ...manifest.generatedDrafts })) {
    const deletedAt = draftTombstones[id];
    if (deletedAt && deletedAt >= draft.updatedAt) {
      delete manifest.generatedDrafts[id];
      summary.deletedRemote++;
    }
  }

  // Persist merged tombstones locally (after delete calls may have refreshed timestamps).
  writeLocalTombstones(tombstones, storage);

  // Refresh local lists after applying deletions.
  await store.reconcileNotebookLinks();
  localNotes = await store.list();
  localIcons = await store.listIcons();
  localNotebooks = await store.listNotebooks();
  localDrafts = await store.listGeneratedDrafts();
  const localNoteById = new Map(localNotes.map((n) => [n.id, n]));
  const localIconById = new Map(localIcons.map((i) => [i.id, i]));
  const localNotebookById = new Map(localNotebooks.map((n) => [n.id, n]));

  // 3. Discover & import new scans placed directly in {syncFolder}/.
  onProgress?.(`Checking “${syncFolder}” for new scans…`);
  const folderItems = await listFolderChildrenByPath(accessToken, syncFolder, fetchFn);
  for (const item of folderItems) {
    if (item.isFolder) continue;
    if (!isSupportedSketchnoteName(item.name)) continue;

    // Skip if already tracked in inboxItems.
    if (manifest.inboxItems[item.id]) continue;

    // Skip if an existing local note already matches this exact filename & byte size.
    const existingMatch = localNotes.find(
      (n) => n.fileName.toLowerCase() === item.name.toLowerCase() && n.fileSize === item.size,
    );
    if (existingMatch) {
      manifest.inboxItems[item.id] = {
        sketchnoteId: existingMatch.id,
        name: item.name,
        size: item.size,
        eTag: item.eTag,
      };
      continue;
    }

    try {
      onProgress?.(`Importing “${item.name}” from OneDrive…`);
      const rawBlob = await downloadItemBlob(accessToken, item.id, fetchFn);
      const checked = await validateDownloadedBytes(rawBlob, item.name);
      if (!checked.ok) {
        summary.errors.push(`Skipped “${item.name}” (${checked.reason}).`);
        continue;
      }

      let prepared: PreparedFileResult = { thumbnail: null, pageCount: 1 };
      try {
        prepared = await prepareFile(checked.blob, checked.mimeType);
      } catch (err) {
        if (checked.mimeType === "application/pdf") {
          summary.errors.push(skippedPdfMessage(item.name, err));
          continue;
        }
      }

      const created = await store.add({
        file: checked.blob,
        thumbnail: prepared.thumbnail,
        fileName: item.name,
        mimeType: checked.mimeType,
        pageCount: prepared.pageCount,
      });

      localNoteById.set(created.id, created);
      localNotes.push(created);
      manifest.inboxItems[item.id] = {
        sketchnoteId: created.id,
        name: item.name,
        size: item.size,
        eTag: item.eTag,
      };
      manifest.sketchnotes[created.id] = {
        sketchnote: created,
        remoteFilePath: `${syncFolder}/${item.name}`,
      };
      summary.inboxImported++;
      summary.importedNotes.push(created);
    } catch (err) {
      summary.errors.push(
        `Could not import “${item.name}”${err instanceof Error ? `: ${err.message}` : ""}.`,
      );
    }
  }

  // 4. Two-way notebook sync (newest updatedAt wins).
  onProgress?.("Syncing notebooks…");
  const allNotebookIds = new Set<string>([
    ...localNotebookById.keys(),
    ...Object.keys(manifest.notebooks),
  ]);

  for (const id of allNotebookIds) {
    const local = localNotebookById.get(id);
    const remote = manifest.notebooks[id];
    const deletedAt = notebookTombstones[id];

    if (local && (!remote || local.updatedAt > remote.updatedAt)) {
      if (deletedAt && deletedAt >= local.updatedAt) continue;
      manifest.notebooks[id] = local;
      summary.notebooksPushed++;
    } else if (remote && (!local || remote.updatedAt > local.updatedAt)) {
      if (deletedAt && deletedAt >= remote.updatedAt) continue;
      try {
        await store.putSyncedNotebook(remote);
        localNotebookById.set(remote.id, remote);
        summary.notebooksPulled++;
      } catch (err) {
        summary.errors.push(
          `Could not pull notebook “${remote.name}”${err instanceof Error ? `: ${err.message}` : ""}.`,
        );
      }
    }
  }

  const knownNotebookIds = new Set(localNotebookById.keys());

  // 5. Two-way sketchnote sync (newest updatedAt wins).
  onProgress?.("Syncing sketchnotes…");
  const allNoteIds = new Set<string>([
    ...localNoteById.keys(),
    ...Object.keys(manifest.sketchnotes),
  ]);

  for (const id of allNoteIds) {
    const local = localNoteById.get(id);
    const remote = manifest.sketchnotes[id];
    const deletedAt = tombstones.sketchnotes[id];

    if (local && (!remote || local.updatedAt > remote.sketchnote.updatedAt)) {
      if (deletedAt && deletedAt >= local.updatedAt) continue;
      try {
        const ext = extensionForMime(local.mimeType, local.fileName);
        const remoteFilePath = remote?.remoteFilePath || `${filesFolder}/${local.id}.${ext}`;
        if (!remote) {
          const blob = await store.getFile(local.id);
          if (!blob) {
            summary.errors.push(`Skipped pushing “${local.title}” (local file missing).`);
            continue;
          }
          onProgress?.(`Uploading “${local.title}”…`);
          await uploadFileByPath(accessToken, remoteFilePath, blob, local.mimeType, fetchFn);
        }
        manifest.sketchnotes[id] = { sketchnote: local, remoteFilePath };
        summary.sketchnotesPushed++;
      } catch (err) {
        summary.errors.push(
          `Could not upload “${local.title}”${err instanceof Error ? `: ${err.message}` : ""}.`,
        );
      }
    } else if (remote && (!local || remote.sketchnote.updatedAt > local.updatedAt)) {
      if (deletedAt && deletedAt >= remote.sketchnote.updatedAt) continue;
      try {
        let fileBlob = local ? await store.getFile(local.id) : null;
        let thumbnail = local ? await store.getThumbnail(local.id) : null;
        let pageCount = remote.sketchnote.pageCount;

        if (!fileBlob) {
          onProgress?.(`Downloading “${remote.sketchnote.title}”…`);
          const downloaded = await downloadFileByPath(accessToken, remote.remoteFilePath, fetchFn);
          if (!downloaded) {
            summary.errors.push(`Remote file missing for “${remote.sketchnote.title}”.`);
            continue;
          }
          const checked = await validateDownloadedBytes(downloaded, remote.sketchnote.fileName);
          if (!checked.ok) {
            summary.errors.push(`Skipped “${remote.sketchnote.title}” (${checked.reason}).`);
            continue;
          }
          fileBlob = checked.blob;
          try {
            const prepared = await prepareFile(fileBlob, checked.mimeType);
            thumbnail = prepared.thumbnail;
            pageCount = prepared.pageCount;
          } catch (err) {
            if (checked.mimeType === "application/pdf") {
              summary.errors.push(skippedPdfMessage(remote.sketchnote.title, err));
              continue;
            }
          }
        }

        const syncedNote: Sketchnote = { ...remote.sketchnote, pageCount };
        if (syncedNote.notebookId && !knownNotebookIds.has(syncedNote.notebookId)) {
          delete syncedNote.notebookId;
        }
        await store.putSyncedSketchnote(syncedNote, fileBlob, thumbnail);
        localNoteById.set(syncedNote.id, syncedNote);
        summary.sketchnotesPulled++;
        if (!local && !syncedNote.ocrStatus) {
          summary.importedNotes.push(syncedNote);
        }
      } catch (err) {
        summary.errors.push(
          `Could not pull “${remote.sketchnote.title}”${err instanceof Error ? `: ${err.message}` : ""}.`,
        );
      }
    }
  }

  // 6. Two-way snipped icon sync (newest updatedAt wins).
  onProgress?.("Syncing snipped icons…");
  const allIconIds = new Set<string>([
    ...localIconById.keys(),
    ...Object.keys(manifest.icons),
  ]);

  for (const id of allIconIds) {
    const local = localIconById.get(id);
    const remote = manifest.icons[id];
    const deletedAt = tombstones.icons[id];

    if (local && (!remote || local.updatedAt > remote.icon.updatedAt)) {
      if (deletedAt && deletedAt >= local.updatedAt) continue;
      try {
        const remotePngPath = remote?.remotePngPath || `${iconsFolder}/${local.id}.png`;
        if (!remote) {
          await uploadFileByPath(accessToken, remotePngPath, local.blob, "image/png", fetchFn);
        }
        const { blob: _ignored, ...meta } = local;
        void _ignored;
        manifest.icons[id] = { icon: meta, remotePngPath };
        summary.iconsPushed++;
      } catch (err) {
        summary.errors.push(
          `Could not upload icon “${local.label}”${err instanceof Error ? `: ${err.message}` : ""}.`,
        );
      }
    } else if (remote && (!local || remote.icon.updatedAt > local.updatedAt)) {
      if (deletedAt && deletedAt >= remote.icon.updatedAt) continue;
      try {
        let pngBlob: Blob | null = local ? local.blob : null;
        if (!pngBlob) {
          const downloaded = await downloadFileByPath(accessToken, remote.remotePngPath, fetchFn);
          if (!downloaded) {
            summary.errors.push(`Remote PNG missing for icon “${remote.icon.label}”.`);
            continue;
          }
          pngBlob = await validatePngBytes(downloaded);
          if (!pngBlob) {
            summary.errors.push(`Skipped icon “${remote.icon.label}” (not a valid PNG).`);
            continue;
          }
        }
        const syncedIcon: SnippedIcon = { ...remote.icon, blob: pngBlob };
        await store.putSyncedIcon(syncedIcon);
        summary.iconsPulled++;
      } catch (err) {
        summary.errors.push(
          `Could not pull icon “${remote.icon.label}”${err instanceof Error ? `: ${err.message}` : ""}.`,
        );
      }
    }
  }

  // 7. Two-way generated draft sync. Newest updatedAt wins. A conflict keeps the newer edit.
  onProgress?.("Syncing generated drafts…");
  const localDraftById = new Map(localDrafts.map((draft) => [draft.id, draft]));
  const allDraftIds = new Set<string>([...localDraftById.keys(), ...Object.keys(manifest.generatedDrafts)]);
  for (const id of allDraftIds) {
    const local = localDraftById.get(id);
    const remote = manifest.generatedDrafts[id];
    const deletedAt = draftTombstones[id];
    if (local && remote && local.updatedAt !== remote.updatedAt) {
      summary.errors.push("A generated draft changed on two devices. The newer edit was kept.");
    }
    if (local && (!remote || local.updatedAt > remote.updatedAt)) {
      if (deletedAt && deletedAt >= local.updatedAt) continue;
      manifest.generatedDrafts[id] = local;
      summary.draftsPushed++;
    } else if (remote && (!local || remote.updatedAt > local.updatedAt)) {
      if (deletedAt && deletedAt >= remote.updatedAt) continue;
      try {
        await store.putSyncedGeneratedDraft(remote);
        summary.draftsPulled++;
      } catch (err) {
        summary.errors.push(
          `Could not pull generated draft “${remote.title}”${err instanceof Error ? `: ${err.message}` : ""}.`,
        );
      }
    }
  }

  // Housekeeping after merges: unfile notes and clear covers whose targets disappeared.
  await store.reconcileNotebookLinks();
  clearManifestNotebookLinks(manifest);

  // 8. Save updated manifest to OneDrive.
  onProgress?.("Saving sync manifest…");
  manifest.updatedAt = new Date().toISOString();
  await uploadFileByPath(
    accessToken,
    manifestPath,
    JSON.stringify(manifest, null, 2),
    "application/json",
    fetchFn,
  );

  writeOneDriveConfig({ lastSyncAt: manifest.updatedAt }, storage);
  return summary;
}
