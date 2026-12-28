/**
 * Local-first storage for Sketchnote Library.
 *
 * Everything lives in the browser's IndexedDB, so the app works fully offline with no
 * account or server. UI code talks to the {@link SketchnoteStore} interface only, so a
 * cloud-sync store (for example Supabase) can be added later behind the same interface.
 */
import { isValidISODate, kindForMime, normalizeTags, titleFromFilename, todayISODate } from "./library";
import { normalizeCategory } from "./palette";
import { clearLocalTombstone, recordLocalDeletion } from "./onedrive-tombstones";
import type { Sketchnote, SketchnotePatch, SnippedIcon, SnippedIconPatch } from "./types";

export const DB_NAME = "sketchnote-library";
export const DB_VERSION = 1;

export const STORES = {
  sketchnotes: "sketchnotes",
  files: "files",
  thumbnails: "thumbnails",
  /** Reserved for Phase 2 Icon Sniper. */
  snippedIcons: "snipped_icons",
} as const;

export interface SketchnoteInput {
  file: Blob;
  thumbnail: Blob | null;
  fileName: string;
  mimeType: string;
  pageCount: number;
  title?: string;
  date?: string;
  source?: string;
  tags?: string[] | string;
  notes?: string;
}

export interface BackupEntry {
  sketchnote: Sketchnote;
  /** Original file as a data: URL. */
  file: string;
  /** Thumbnail as a data: URL, if one was generated. */
  thumbnail: string | null;
}

export interface IconBackupEntry {
  icon: Omit<SnippedIcon, "blob">;
  /** Transparent PNG as a data: URL. */
  png: string;
}

export interface LibraryBackup {
  format: "sketchnote-library-backup";
  version: 1;
  exportedAt: string;
  sketchnotes: BackupEntry[];
  /** Phase 2 IconSnips. Missing in Phase 1 backups. */
  snippedIcons?: IconBackupEntry[];
}

export interface SnippedIconInput {
  sketchnoteId: string;
  page: number;
  label: string;
  category?: string;
  tags?: string[] | string;
  width: number;
  height: number;
  blob: Blob;
}

export interface ImportResult {
  added: number;
  updated: number;
  skipped: number;
}

export interface SketchnoteStore {
  list(): Promise<Sketchnote[]>;
  get(id: string): Promise<Sketchnote | null>;
  getFile(id: string): Promise<Blob | null>;
  getThumbnail(id: string): Promise<Blob | null>;
  add(input: SketchnoteInput): Promise<Sketchnote>;
  update(id: string, patch: SketchnotePatch): Promise<Sketchnote>;
  delete(id: string): Promise<void>;
  exportBackup(): Promise<LibraryBackup>;
  /** Merge a backup: new ids are added, existing ids are replaced only by a newer copy. */
  importBackup(backup: unknown): Promise<ImportResult>;
  /** Ask the browser to keep this site's storage even when space runs low. */
  requestPersistence?(): Promise<boolean>;
  // Phase 2: IconSnips in the snipped_icons store.
  listIcons(): Promise<SnippedIcon[]>;
  getIcon(id: string): Promise<SnippedIcon | null>;
  addIcon(input: SnippedIconInput): Promise<SnippedIcon>;
  updateIcon(id: string, patch: SnippedIconPatch): Promise<SnippedIcon>;
  deleteIcon(id: string): Promise<void>;
  listSnippedIcons(sketchnoteId: string): Promise<SnippedIcon[]>;
  /** Upsert a sketchnote from cloud sync, preserving its exact id and timestamps. */
  putSyncedSketchnote(sketchnote: Sketchnote, file: Blob, thumbnail: Blob | null): Promise<void>;
  /** Upsert a snipped icon from cloud sync, preserving its exact id and timestamps. */
  putSyncedIcon(icon: SnippedIcon): Promise<void>;
}

interface BlobRecord {
  id: string;
  blob: Blob;
}

export class BackupFormatError extends Error {
  constructor(message = "This file is not a Sketchnote Library backup.") {
    super(message);
    this.name = "BackupFormatError";
  }
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
  });
}

export function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `sn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const MAX_OCR_CHARS = 200_000;

/** Clean up editable metadata, keeping sensible fallbacks. */
export function sanitizePatch(patch: SketchnotePatch, current?: Sketchnote): SketchnotePatch {
  const out: SketchnotePatch = {};
  if (patch.title !== undefined) {
    const title = patch.title.trim();
    out.title = title || current?.title || titleFromFilename(current?.fileName ?? "") || "Untitled sketchnote";
  }
  if (patch.date !== undefined) {
    out.date = isValidISODate(patch.date) ? patch.date : current?.date ?? todayISODate();
  }
  if (patch.source !== undefined) out.source = patch.source.trim();
  if (patch.notes !== undefined) out.notes = patch.notes.trim();
  const nextTags = patch.tags !== undefined ? normalizeTags(patch.tags) : current?.tags ?? [];
  if (patch.tags !== undefined) out.tags = nextTags;
  if (patch.ocrText !== undefined) out.ocrText = patch.ocrText.trim().slice(0, MAX_OCR_CHARS);
  if (patch.ocrStatus !== undefined) {
    out.ocrStatus = patch.ocrStatus === "done" || patch.ocrStatus === "error" ? patch.ocrStatus : undefined;
  }
  if (patch.ocrUpdatedAt !== undefined) out.ocrUpdatedAt = patch.ocrUpdatedAt;
  if (patch.suggestedTags !== undefined) {
    out.suggestedTags = normalizeTags(patch.suggestedTags).filter((t) => !nextTags.includes(t));
  } else if (patch.tags !== undefined && current?.suggestedTags?.length) {
    // Drop any suggested tags the user has now accepted onto the sketchnote.
    out.suggestedTags = current.suggestedTags.filter((t) => !nextTags.includes(t));
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return `data:${blob.type || "application/octet-stream"};base64,${bytesToBase64(bytes)}`;
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const match = /^data:([^;,]*)(;base64)?,([\s\S]*)$/.exec(dataUrl);
  if (!match) throw new BackupFormatError("A file inside the backup is damaged.");
  const type = match[1] || "application/octet-stream";
  if (!match[2]) return new Blob([decodeURIComponent(match[3])], { type });
  const binary = atob(match[3]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Validate and normalise a sketchnote record read from storage or a backup. */
export function coerceSketchnote(value: unknown): Sketchnote | null {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id) return null;
  const mimeType = typeof value.mimeType === "string" ? value.mimeType : "application/pdf";
  const fileName = typeof value.fileName === "string" ? value.fileName : "";
  const createdAt = typeof value.createdAt === "string" ? value.createdAt : new Date(0).toISOString();
  const date = typeof value.date === "string" && isValidISODate(value.date) ? value.date : createdAt.slice(0, 10);
  const tags = normalizeTags(Array.isArray(value.tags) ? value.tags.map(String) : []);
  const note: Sketchnote = {
    id: value.id,
    title: typeof value.title === "string" && value.title.trim() ? value.title.trim() : titleFromFilename(fileName),
    date: isValidISODate(date) ? date : todayISODate(),
    source: typeof value.source === "string" ? value.source : "",
    tags,
    notes: typeof value.notes === "string" ? value.notes : "",
    pageCount: typeof value.pageCount === "number" && value.pageCount >= 1 ? Math.floor(value.pageCount) : 1,
    mimeType,
    fileName,
    fileSize: typeof value.fileSize === "number" ? value.fileSize : 0,
    kind: value.kind === "image" || value.kind === "pdf" ? value.kind : kindForMime(mimeType),
    createdAt,
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : createdAt,
  };
  if (typeof value.ocrText === "string") note.ocrText = value.ocrText.trim().slice(0, MAX_OCR_CHARS);
  if (value.ocrStatus === "done" || value.ocrStatus === "error") note.ocrStatus = value.ocrStatus;
  if (typeof value.ocrUpdatedAt === "string" && value.ocrUpdatedAt) note.ocrUpdatedAt = value.ocrUpdatedAt;
  if (Array.isArray(value.suggestedTags)) {
    const cleaned = normalizeTags(value.suggestedTags.map(String)).filter((t) => !tags.includes(t));
    if (cleaned.length > 0) note.suggestedTags = cleaned;
  }
  return note;
}

function parseBackupData(value: unknown): Record<string, unknown> {
  let data = value;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      throw new BackupFormatError();
    }
  }
  if (!isRecord(data) || data.format !== "sketchnote-library-backup" || !Array.isArray(data.sketchnotes)) {
    throw new BackupFormatError();
  }
  return data;
}

export function parseBackup(value: unknown): BackupEntry[] {
  const data = parseBackupData(value);
  const entries: BackupEntry[] = [];
  for (const raw of data.sketchnotes as unknown[]) {
    if (!isRecord(raw) || typeof raw.file !== "string") continue;
    const sketchnote = coerceSketchnote(raw.sketchnote);
    if (!sketchnote) continue;
    entries.push({
      sketchnote,
      file: raw.file,
      thumbnail: typeof raw.thumbnail === "string" ? raw.thumbnail : null,
    });
  }
  return entries;
}

/** Validate an IconSnip record from storage or a backup. Returns metadata without the blob. */
export function coerceIcon(value: unknown): Omit<SnippedIcon, "blob"> | null {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id) return null;
  if (typeof value.sketchnoteId !== "string" || !value.sketchnoteId) return null;
  const createdAt = typeof value.createdAt === "string" ? value.createdAt : new Date(0).toISOString();
  const label = typeof value.label === "string" && value.label.trim() ? value.label.trim().slice(0, 200) : "Untitled icon";
  return {
    id: value.id,
    sketchnoteId: value.sketchnoteId,
    page: typeof value.page === "number" && value.page >= 1 ? Math.floor(value.page) : 1,
    label,
    category: normalizeCategory(value.category),
    tags: normalizeTags(Array.isArray(value.tags) ? value.tags.map(String) : []),
    width: typeof value.width === "number" && value.width > 0 ? Math.floor(value.width) : 1,
    height: typeof value.height === "number" && value.height > 0 ? Math.floor(value.height) : 1,
    createdAt,
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : createdAt,
  };
}

function isPngDataUrl(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("data:image/png");
}

/** IconSnips in a backup. Phase 1 backups have none, which gives an empty list. */
export function parseIconBackup(value: unknown): { icon: Omit<SnippedIcon, "blob">; png: string }[] {
  const data = parseBackupData(value);
  if (!Array.isArray(data.snippedIcons)) return [];
  const out: { icon: Omit<SnippedIcon, "blob">; png: string }[] = [];
  for (const raw of data.snippedIcons) {
    if (!isRecord(raw) || !isPngDataUrl(raw.png)) continue;
    const icon = coerceIcon(raw.icon);
    if (!icon) continue;
    out.push({ icon, png: raw.png });
  }
  return out;
}

function cleanIconLabel(label: string | undefined, fallback: string): string {
  const trimmed = (label ?? "").trim().slice(0, 200);
  return trimmed || fallback;
}

export class IndexedDbSketchnoteStore implements SketchnoteStore {
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(
    private readonly factory: IDBFactory,
    private readonly dbName: string = DB_NAME,
  ) {}

  private open(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        const req = this.factory.open(this.dbName, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORES.sketchnotes)) {
            db.createObjectStore(STORES.sketchnotes, { keyPath: "id" });
          }
          if (!db.objectStoreNames.contains(STORES.files)) {
            db.createObjectStore(STORES.files, { keyPath: "id" });
          }
          if (!db.objectStoreNames.contains(STORES.thumbnails)) {
            db.createObjectStore(STORES.thumbnails, { keyPath: "id" });
          }
          if (!db.objectStoreNames.contains(STORES.snippedIcons)) {
            const icons = db.createObjectStore(STORES.snippedIcons, { keyPath: "id" });
            icons.createIndex("sketchnoteId", "sketchnoteId", { unique: false });
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => {
            db.close();
            this.dbPromise = null;
          };
          resolve(db);
        };
        req.onerror = () => reject(req.error ?? new Error("Could not open the sketchnote database"));
        req.onblocked = () => reject(new Error("The sketchnote database is blocked by another open tab"));
      });
      this.dbPromise.catch(() => {
        this.dbPromise = null;
      });
    }
    return this.dbPromise;
  }

  private async readAll<T>(store: string): Promise<T[]> {
    const db = await this.open();
    const tx = db.transaction(store, "readonly");
    return request(tx.objectStore(store).getAll() as IDBRequest<T[]>);
  }

  private async readOne<T>(store: string, id: string): Promise<T | undefined> {
    const db = await this.open();
    const tx = db.transaction(store, "readonly");
    return request(tx.objectStore(store).get(id) as IDBRequest<T | undefined>);
  }

  async list(): Promise<Sketchnote[]> {
    const rows = await this.readAll<unknown>(STORES.sketchnotes);
    return rows.map(coerceSketchnote).filter((row): row is Sketchnote => row !== null);
  }

  async get(id: string): Promise<Sketchnote | null> {
    const row = await this.readOne<unknown>(STORES.sketchnotes, id);
    return row === undefined ? null : coerceSketchnote(row);
  }

  async getFile(id: string): Promise<Blob | null> {
    const row = await this.readOne<BlobRecord>(STORES.files, id);
    return row?.blob ?? null;
  }

  async getThumbnail(id: string): Promise<Blob | null> {
    const row = await this.readOne<BlobRecord>(STORES.thumbnails, id);
    return row?.blob ?? null;
  }

  async add(input: SketchnoteInput): Promise<Sketchnote> {
    const now = new Date().toISOString();
    const date = input.date && isValidISODate(input.date) ? input.date : todayISODate();
    const note: Sketchnote = {
      id: newId(),
      title: input.title?.trim() || titleFromFilename(input.fileName),
      date,
      source: input.source?.trim() ?? "",
      tags: normalizeTags(input.tags),
      notes: input.notes?.trim() ?? "",
      pageCount: Math.max(1, Math.floor(input.pageCount || 1)),
      mimeType: input.mimeType,
      fileName: input.fileName,
      fileSize: input.file.size,
      kind: kindForMime(input.mimeType),
      createdAt: now,
      updatedAt: now,
    };
    const db = await this.open();
    const tx = db.transaction([STORES.sketchnotes, STORES.files, STORES.thumbnails], "readwrite");
    tx.objectStore(STORES.sketchnotes).put(note);
    tx.objectStore(STORES.files).put({ id: note.id, blob: input.file } satisfies BlobRecord);
    if (input.thumbnail) {
      tx.objectStore(STORES.thumbnails).put({ id: note.id, blob: input.thumbnail } satisfies BlobRecord);
    }
    await transactionDone(tx);
    return note;
  }

  async update(id: string, patch: SketchnotePatch): Promise<Sketchnote> {
    const current = await this.get(id);
    if (!current) throw new Error("This sketchnote is no longer in the library.");
    const next: Sketchnote = { ...current, ...sanitizePatch(patch, current), updatedAt: new Date().toISOString() };
    const db = await this.open();
    const tx = db.transaction(STORES.sketchnotes, "readwrite");
    tx.objectStore(STORES.sketchnotes).put(next);
    await transactionDone(tx);
    return next;
  }

  async delete(id: string): Promise<void> {
    const db = await this.open();
    const names: string[] = [STORES.sketchnotes, STORES.files, STORES.thumbnails];
    if (db.objectStoreNames.contains(STORES.snippedIcons)) names.push(STORES.snippedIcons);
    const tx = db.transaction(names, "readwrite");
    tx.objectStore(STORES.sketchnotes).delete(id);
    tx.objectStore(STORES.files).delete(id);
    tx.objectStore(STORES.thumbnails).delete(id);
    const deletedIconIds: string[] = [];
    if (names.includes(STORES.snippedIcons)) {
      // Phase 2 icons snipped from this sketchnote go with it.
      const index = tx.objectStore(STORES.snippedIcons).index("sketchnoteId");
      const cursorReq = index.openCursor(id);
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) return;
        const key = cursor.primaryKey;
        if (typeof key === "string") deletedIconIds.push(key);
        cursor.delete();
        cursor.continue();
      };
    }
    await transactionDone(tx);
    const deletedAt = new Date().toISOString();
    recordLocalDeletion("sketchnote", id, deletedAt);
    for (const iconId of deletedIconIds) {
      recordLocalDeletion("icon", iconId, deletedAt);
    }
  }

  async exportBackup(): Promise<LibraryBackup> {
    const notes = await this.list();
    const entries: BackupEntry[] = [];
    for (const sketchnote of notes) {
      const file = await this.getFile(sketchnote.id);
      if (!file) continue;
      const thumbnail = await this.getThumbnail(sketchnote.id);
      entries.push({
        sketchnote,
        file: await blobToDataUrl(file.type ? file : new Blob([file], { type: sketchnote.mimeType })),
        thumbnail: thumbnail ? await blobToDataUrl(thumbnail) : null,
      });
    }
    const snippedIcons: IconBackupEntry[] = [];
    for (const icon of await this.listIcons()) {
      const { blob, ...meta } = icon;
      snippedIcons.push({ icon: meta, png: await blobToDataUrl(new Blob([blob], { type: "image/png" })) });
    }
    return {
      format: "sketchnote-library-backup",
      version: 1,
      exportedAt: new Date().toISOString(),
      sketchnotes: entries,
      snippedIcons,
    };
  }

  async importBackup(backup: unknown): Promise<ImportResult> {
    const entries = parseBackup(backup);
    const result: ImportResult = { added: 0, updated: 0, skipped: 0 };
    for (const entry of entries) {
      const existing = await this.get(entry.sketchnote.id);
      if (existing && existing.updatedAt >= entry.sketchnote.updatedAt) {
        result.skipped++;
        continue;
      }
      let file: Blob;
      let thumbnail: Blob | null = null;
      try {
        file = dataUrlToBlob(entry.file);
        thumbnail = entry.thumbnail ? dataUrlToBlob(entry.thumbnail) : null;
      } catch {
        result.skipped++;
        continue;
      }
      const db = await this.open();
      const tx = db.transaction([STORES.sketchnotes, STORES.files, STORES.thumbnails], "readwrite");
      tx.objectStore(STORES.sketchnotes).put(entry.sketchnote);
      tx.objectStore(STORES.files).put({ id: entry.sketchnote.id, blob: file } satisfies BlobRecord);
      if (thumbnail) tx.objectStore(STORES.thumbnails).put({ id: entry.sketchnote.id, blob: thumbnail } satisfies BlobRecord);
      await transactionDone(tx);
      if (existing) result.updated++;
      else result.added++;
    }
    for (const entry of parseIconBackup(backup)) {
      const existing = await this.getIcon(entry.icon.id);
      if (existing && existing.updatedAt >= entry.icon.updatedAt) {
        result.skipped++;
        continue;
      }
      let png: Blob;
      try {
        png = dataUrlToBlob(entry.png);
      } catch {
        result.skipped++;
        continue;
      }
      const db = await this.open();
      const tx = db.transaction(STORES.snippedIcons, "readwrite");
      tx.objectStore(STORES.snippedIcons).put({ ...entry.icon, blob: new Blob([png], { type: "image/png" }) } satisfies SnippedIcon);
      await transactionDone(tx);
      if (existing) result.updated++;
      else result.added++;
    }
    return result;
  }

  async requestPersistence(): Promise<boolean> {
    try {
      if (typeof navigator === "undefined" || !navigator.storage?.persist) return false;
      if (await navigator.storage.persisted?.()) return true;
      return await navigator.storage.persist();
    } catch {
      return false;
    }
  }

  private toIcon(row: unknown): SnippedIcon | null {
    const meta = coerceIcon(row);
    if (!meta || !isRecord(row)) return null;
    const blob = row.blob instanceof Blob ? row.blob : new Blob([], { type: "image/png" });
    return { ...meta, blob };
  }

  async listIcons(): Promise<SnippedIcon[]> {
    const rows = await this.readAll<unknown>(STORES.snippedIcons);
    return rows.map((row) => this.toIcon(row)).filter((row): row is SnippedIcon => row !== null);
  }

  async getIcon(id: string): Promise<SnippedIcon | null> {
    const row = await this.readOne<unknown>(STORES.snippedIcons, id);
    return row === undefined ? null : this.toIcon(row);
  }

  async addIcon(input: SnippedIconInput): Promise<SnippedIcon> {
    const now = new Date().toISOString();
    const icon: SnippedIcon = {
      id: newId(),
      sketchnoteId: input.sketchnoteId,
      page: Math.max(1, Math.floor(input.page || 1)),
      label: cleanIconLabel(input.label, "Untitled icon"),
      category: normalizeCategory(input.category),
      tags: normalizeTags(input.tags),
      width: Math.max(1, Math.floor(input.width)),
      height: Math.max(1, Math.floor(input.height)),
      blob: new Blob([input.blob], { type: "image/png" }),
      createdAt: now,
      updatedAt: now,
    };
    const db = await this.open();
    const tx = db.transaction(STORES.snippedIcons, "readwrite");
    tx.objectStore(STORES.snippedIcons).put(icon);
    await transactionDone(tx);
    return icon;
  }

  async updateIcon(id: string, patch: SnippedIconPatch): Promise<SnippedIcon> {
    const current = await this.getIcon(id);
    if (!current) throw new Error("This icon is no longer in the palette.");
    const next: SnippedIcon = {
      ...current,
      label: patch.label !== undefined ? cleanIconLabel(patch.label, current.label) : current.label,
      category: patch.category !== undefined ? normalizeCategory(patch.category) : current.category,
      tags: patch.tags !== undefined ? normalizeTags(patch.tags) : current.tags,
      updatedAt: new Date().toISOString(),
    };
    const db = await this.open();
    const tx = db.transaction(STORES.snippedIcons, "readwrite");
    tx.objectStore(STORES.snippedIcons).put(next);
    await transactionDone(tx);
    return next;
  }

  async deleteIcon(id: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORES.snippedIcons, "readwrite");
    tx.objectStore(STORES.snippedIcons).delete(id);
    await transactionDone(tx);
    recordLocalDeletion("icon", id);
  }

  async putSyncedSketchnote(sketchnote: Sketchnote, file: Blob, thumbnail: Blob | null): Promise<void> {
    const db = await this.open();
    const tx = db.transaction([STORES.sketchnotes, STORES.files, STORES.thumbnails], "readwrite");
    tx.objectStore(STORES.sketchnotes).put(sketchnote);
    tx.objectStore(STORES.files).put({ id: sketchnote.id, blob: file } satisfies BlobRecord);
    if (thumbnail) {
      tx.objectStore(STORES.thumbnails).put({ id: sketchnote.id, blob: thumbnail } satisfies BlobRecord);
    }
    await transactionDone(tx);
    clearLocalTombstone("sketchnote", sketchnote.id);
  }

  async putSyncedIcon(icon: SnippedIcon): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORES.snippedIcons, "readwrite");
    tx.objectStore(STORES.snippedIcons).put({
      ...icon,
      blob: new Blob([icon.blob], { type: "image/png" }),
    } satisfies SnippedIcon);
    await transactionDone(tx);
    clearLocalTombstone("icon", icon.id);
  }

  /** List icons snipped from one sketchnote. */
  async listSnippedIcons(sketchnoteId: string): Promise<SnippedIcon[]> {
    const db = await this.open();
    const tx = db.transaction(STORES.snippedIcons, "readonly");
    const rows = await request(
      tx.objectStore(STORES.snippedIcons).index("sketchnoteId").getAll(sketchnoteId) as IDBRequest<unknown[]>,
    );
    return rows.map((row) => this.toIcon(row)).filter((row): row is SnippedIcon => row !== null);
  }
}

let browserStore: SketchnoteStore | null = null;

/** The store used by the app in the browser. */
export function getStore(): SketchnoteStore {
  if (!browserStore) {
    if (typeof indexedDB === "undefined") throw new Error("This browser does not support offline storage (IndexedDB).");
    browserStore = new IndexedDbSketchnoteStore(indexedDB);
  }
  return browserStore;
}

export function backupFileName(now: Date = new Date()): string {
  return `sketchnote-library-backup-${todayISODate(now)}.json`;
}
