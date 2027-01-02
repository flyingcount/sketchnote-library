/**
 * Local-first storage for Sketchnote Library.
 *
 * Everything lives in the browser's IndexedDB, so the app works fully offline with no
 * account or server. UI code talks to the {@link SketchnoteStore} interface only, so a
 * cloud-sync store (for example Supabase) can be added later behind the same interface.
 */
import { readBlobBytes } from "./blob-bytes";
import { coerceGenerateSession, GENERATE_SESSION_ID, type GenerateSession } from "./generate-session";
import { coerceGeneratedDraft, type GeneratedDraft } from "./generated-draft";
import { isValidISODate, kindForMime, normalizeTags, titleFromFilename, todayISODate } from "./library";
import { normalizeCategory } from "./palette";
import { clearLocalTombstone, recordLocalDeletion } from "./onedrive-tombstones";
import type { Notebook, NotebookPatch, Sketchnote, SketchnotePatch, SnippedIcon, SnippedIconPatch } from "./types";

export const DB_NAME = "sketchnote-library";
export const DB_VERSION = 4;

export const STORES = {
  sketchnotes: "sketchnotes",
  files: "files",
  thumbnails: "thumbnails",
  /** Reserved for Phase 2 Icon Sniper. */
  snippedIcons: "snipped_icons",
  /** Phase 4C notebooks / collections. */
  notebooks: "notebooks",
  /** Phase 5A in-progress Generate draft. Not synced and not included in backups. */
  generateSession: "generate_session",
  /** Phase 5G editable generated layouts. */
  generatedDrafts: "generated_drafts",
} as const;

const MAX_NOTEBOOK_NAME = 80;
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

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
  /** File the new sketchnote into this notebook. Empty or unknown ids stay Unfiled. */
  notebookId?: string | null;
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
  /** Phase 4C notebooks. Missing in v1 backups. */
  notebooks?: Notebook[];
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
  // Phase 4C: notebooks.
  listNotebooks(): Promise<Notebook[]>;
  getNotebook(id: string): Promise<Notebook | null>;
  /** Insert or replace a notebook, preserving its exact id and timestamps. */
  putNotebook(notebook: Notebook): Promise<Notebook>;
  updateNotebook(id: string, patch: NotebookPatch): Promise<Notebook>;
  /** Delete a notebook and unfile its sketchnotes. Never deletes the sketchnotes themselves. */
  deleteNotebook(id: string): Promise<void>;
  /** Upsert a notebook from cloud sync, preserving its exact id and timestamps. */
  putSyncedNotebook(notebook: Notebook): Promise<void>;
  /**
   * Unfile notes whose notebook is gone and clear covers whose sketchnote is gone.
   * Housekeeping only: does not bump `updatedAt`.
   */
  reconcileNotebookLinks(): Promise<void>;
  /** Phase 5A: read the in-progress Generate draft, if one was saved. */
  getGenerateSession(): Promise<GenerateSession | null>;
  /** Phase 5A: save the in-progress Generate draft on this device. */
  putGenerateSession(session: GenerateSession): Promise<GenerateSession>;
  /** Phase 5A: drop the in-progress Generate draft. */
  clearGenerateSession(): Promise<void>;
  listGeneratedDrafts(): Promise<GeneratedDraft[]>;
  getGeneratedDraft(id: string): Promise<GeneratedDraft | null>;
  getGeneratedDraftForSketchnote(sketchnoteId: string): Promise<GeneratedDraft | null>;
  putGeneratedDraft(draft: GeneratedDraft): Promise<GeneratedDraft>;
  deleteGeneratedDraft(id: string): Promise<void>;
  putSyncedGeneratedDraft(draft: GeneratedDraft): Promise<void>;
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
  if ("notebookId" in patch) {
    const notebookId = coerceNotebookId(patch.notebookId);
    if (notebookId) out.notebookId = notebookId;
    else out.notebookId = undefined;
  }
  return out;
}

/** Accept a notebook id string; empty, null, or non-strings become undefined (Unfiled). */
export function coerceNotebookId(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const id = value.trim();
  return id || undefined;
}

function coerceNotebookColor(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const color = value.trim();
  return HEX_COLOR.test(color) ? color.toLowerCase() : undefined;
}

/** Validate and normalise a notebook record read from storage, a backup, or a sync manifest. */
export function coerceNotebook(value: unknown): Notebook | null {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id.trim()) return null;
  const createdAt = typeof value.createdAt === "string" ? value.createdAt : new Date(0).toISOString();
  const name =
    typeof value.name === "string" && value.name.trim() ? value.name.trim().slice(0, MAX_NOTEBOOK_NAME) : "Untitled notebook";
  const notebook: Notebook = {
    id: value.id.trim(),
    name,
    order: typeof value.order === "number" && Number.isFinite(value.order) ? value.order : 0,
    createdAt,
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : createdAt,
  };
  const cover = coerceNotebookId(value.coverSketchnoteId);
  if (cover) notebook.coverSketchnoteId = cover;
  const color = coerceNotebookColor(value.color);
  if (color) notebook.color = color;
  return notebook;
}

/** Clean up editable notebook fields. */
export function sanitizeNotebookPatch(patch: NotebookPatch, current?: Notebook): NotebookPatch {
  const out: NotebookPatch = {};
  if (patch.name !== undefined) {
    const name = patch.name.trim().slice(0, MAX_NOTEBOOK_NAME);
    out.name = name || current?.name || "Untitled notebook";
  }
  if ("coverSketchnoteId" in patch) {
    out.coverSketchnoteId = coerceNotebookId(patch.coverSketchnoteId);
  }
  if ("color" in patch) {
    out.color = coerceNotebookColor(patch.color);
  }
  if (patch.order !== undefined) {
    out.order = typeof patch.order === "number" && Number.isFinite(patch.order) ? patch.order : current?.order ?? 0;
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
  const bytes = await readBlobBytes(blob);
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
  const notebookId = coerceNotebookId(value.notebookId);
  if (notebookId) note.notebookId = notebookId;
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

/** Notebooks in a backup. v1 backups have none, which gives an empty list. */
export function parseNotebookBackup(value: unknown): Notebook[] {
  const data = parseBackupData(value);
  if (!Array.isArray(data.notebooks)) return [];
  const out: Notebook[] = [];
  const seen = new Set<string>();
  for (const raw of data.notebooks) {
    const notebook = coerceNotebook(raw);
    if (!notebook || seen.has(notebook.id)) continue;
    seen.add(notebook.id);
    out.push(notebook);
  }
  return out;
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
          if (!db.objectStoreNames.contains(STORES.notebooks)) {
            db.createObjectStore(STORES.notebooks, { keyPath: "id" });
          }
          if (!db.objectStoreNames.contains(STORES.generateSession)) {
            db.createObjectStore(STORES.generateSession, { keyPath: "id" });
          }
          if (!db.objectStoreNames.contains(STORES.generatedDrafts)) {
            const drafts = db.createObjectStore(STORES.generatedDrafts, { keyPath: "id" });
            drafts.createIndex("sketchnoteId", "sketchnoteId", { unique: false });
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
    const notebookId = coerceNotebookId(input.notebookId);
    if (notebookId && (await this.getNotebook(notebookId))) note.notebookId = notebookId;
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
    const db = await this.open();
    const tx = db.transaction(STORES.sketchnotes, "readwrite");
    const notesStore = tx.objectStore(STORES.sketchnotes);
    const next = await new Promise<Sketchnote>((resolve, reject) => {
      const req = notesStore.get(id) as IDBRequest<unknown>;
      req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
      req.onsuccess = () => {
        const current = req.result === undefined ? null : coerceSketchnote(req.result);
        if (!current) {
          reject(new Error("This sketchnote is no longer in the library."));
          return;
        }
        const sanitized = sanitizePatch(patch, current);
        const { notebookId, ...rest } = sanitized;
        const updated: Sketchnote = { ...current, ...rest, updatedAt: new Date().toISOString() };
        if ("notebookId" in sanitized) {
          if (typeof notebookId === "string" && notebookId) updated.notebookId = notebookId;
          else delete updated.notebookId;
        } else if (!updated.notebookId) {
          delete updated.notebookId;
        }
        notesStore.put(updated);
        resolve(updated);
      };
    });
    await transactionDone(tx);
    return next;
  }

  async delete(id: string): Promise<void> {
    const db = await this.open();
    const names: string[] = [STORES.sketchnotes, STORES.files, STORES.thumbnails];
    if (db.objectStoreNames.contains(STORES.snippedIcons)) names.push(STORES.snippedIcons);
    if (db.objectStoreNames.contains(STORES.notebooks)) names.push(STORES.notebooks);
    if (db.objectStoreNames.contains(STORES.generatedDrafts)) names.push(STORES.generatedDrafts);
    const tx = db.transaction(names, "readwrite");
    tx.objectStore(STORES.sketchnotes).delete(id);
    tx.objectStore(STORES.files).delete(id);
    tx.objectStore(STORES.thumbnails).delete(id);
    const deletedIconIds: string[] = [];
    const deletedDraftIds: string[] = [];
    if (names.includes(STORES.generatedDrafts)) {
      const draftIndex = tx.objectStore(STORES.generatedDrafts).index("sketchnoteId");
      const draftCursor = draftIndex.openCursor(id);
      draftCursor.onsuccess = () => {
        const cursor = draftCursor.result;
        if (!cursor) return;
        const key = cursor.primaryKey;
        if (typeof key === "string") deletedDraftIds.push(key);
        cursor.delete();
        cursor.continue();
      };
    }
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
    if (names.includes(STORES.notebooks)) {
      const notebooksReq = tx.objectStore(STORES.notebooks).getAll() as IDBRequest<unknown[]>;
      notebooksReq.onsuccess = () => {
        for (const raw of notebooksReq.result ?? []) {
          const notebook = coerceNotebook(raw);
          if (!notebook || notebook.coverSketchnoteId !== id) continue;
          const next: Notebook = { ...notebook };
          delete next.coverSketchnoteId;
          tx.objectStore(STORES.notebooks).put(next);
        }
      };
    }
    await transactionDone(tx);
    const deletedAt = new Date().toISOString();
    recordLocalDeletion("sketchnote", id, deletedAt);
    for (const iconId of deletedIconIds) {
      recordLocalDeletion("icon", iconId, deletedAt);
    }
    for (const draftId of deletedDraftIds) {
      recordLocalDeletion("generatedDraft", draftId, deletedAt);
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
      notebooks: await this.listNotebooks(),
    };
  }

  async importBackup(backup: unknown): Promise<ImportResult> {
    const entries = parseBackup(backup);
    const result: ImportResult = { added: 0, updated: 0, skipped: 0 };
    for (const notebook of parseNotebookBackup(backup)) {
      const existing = await this.getNotebook(notebook.id);
      if (existing && existing.updatedAt >= notebook.updatedAt) {
        result.skipped++;
        continue;
      }
      await this.putNotebook(notebook);
      if (existing) result.updated++;
      else result.added++;
    }
    const knownNotebooks = new Set((await this.listNotebooks()).map((notebook) => notebook.id));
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
      const sketchnote = { ...entry.sketchnote };
      if (sketchnote.notebookId && !knownNotebooks.has(sketchnote.notebookId)) {
        delete sketchnote.notebookId;
      }
      const db = await this.open();
      const tx = db.transaction([STORES.sketchnotes, STORES.files, STORES.thumbnails], "readwrite");
      tx.objectStore(STORES.sketchnotes).put(sketchnote);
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
    const stored = { ...sketchnote };
    if (!stored.notebookId) delete stored.notebookId;
    tx.objectStore(STORES.sketchnotes).put(stored);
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

  async listNotebooks(): Promise<Notebook[]> {
    const db = await this.open();
    if (!db.objectStoreNames.contains(STORES.notebooks)) return [];
    const rows = await this.readAll<unknown>(STORES.notebooks);
    return rows
      .map(coerceNotebook)
      .filter((row): row is Notebook => row !== null)
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  }

  async getNotebook(id: string): Promise<Notebook | null> {
    const db = await this.open();
    if (!db.objectStoreNames.contains(STORES.notebooks)) return null;
    const row = await this.readOne<unknown>(STORES.notebooks, id);
    return row === undefined ? null : coerceNotebook(row);
  }

  async putNotebook(notebook: Notebook): Promise<Notebook> {
    const coerced = coerceNotebook(notebook);
    if (!coerced) throw new Error("This notebook could not be saved.");
    const db = await this.open();
    const tx = db.transaction(STORES.notebooks, "readwrite");
    tx.objectStore(STORES.notebooks).put(coerced);
    await transactionDone(tx);
    return coerced;
  }

  async updateNotebook(id: string, patch: NotebookPatch): Promise<Notebook> {
    const db = await this.open();
    if (!db.objectStoreNames.contains(STORES.notebooks)) {
      throw new Error("This notebook is no longer in the library.");
    }
    const tx = db.transaction(STORES.notebooks, "readwrite");
    const notebooksStore = tx.objectStore(STORES.notebooks);
    const next = await new Promise<Notebook>((resolve, reject) => {
      const req = notebooksStore.get(id) as IDBRequest<unknown>;
      req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
      req.onsuccess = () => {
        const current = req.result === undefined ? null : coerceNotebook(req.result);
        if (!current) {
          reject(new Error("This notebook is no longer in the library."));
          return;
        }
        const sanitized = sanitizeNotebookPatch(patch, current);
        const updated: Notebook = { ...current, ...sanitized, updatedAt: new Date().toISOString() };
        if (!updated.coverSketchnoteId) delete updated.coverSketchnoteId;
        if (!updated.color) delete updated.color;
        const coerced = coerceNotebook(updated);
        if (!coerced) {
          reject(new Error("This notebook could not be saved."));
          return;
        }
        notebooksStore.put(coerced);
        resolve(coerced);
      };
    });
    await transactionDone(tx);
    return next;
  }

  async deleteNotebook(id: string): Promise<void> {
    const now = new Date().toISOString();
    const db = await this.open();
    if (!db.objectStoreNames.contains(STORES.notebooks)) return;
    const tx = db.transaction([STORES.notebooks, STORES.sketchnotes], "readwrite");
    const notesStore = tx.objectStore(STORES.sketchnotes);
    const notesReq = notesStore.getAll() as IDBRequest<unknown[]>;
    notesReq.onsuccess = () => {
      for (const raw of notesReq.result ?? []) {
        const note = coerceSketchnote(raw);
        if (!note || note.notebookId !== id) continue;
        const next: Sketchnote = { ...note };
        delete next.notebookId;
        notesStore.put(next);
      }
    };
    tx.objectStore(STORES.notebooks).delete(id);
    await transactionDone(tx);
    recordLocalDeletion("notebook", id, now);
  }

  async reconcileNotebookLinks(): Promise<void> {
    const db = await this.open();
    if (!db.objectStoreNames.contains(STORES.notebooks)) return;
    const tx = db.transaction([STORES.notebooks, STORES.sketchnotes], "readwrite");
    const notesStore = tx.objectStore(STORES.sketchnotes);
    const notebooksStore = tx.objectStore(STORES.notebooks);
    const notesReq = notesStore.getAll() as IDBRequest<unknown[]>;
    const notebooksReq = notebooksStore.getAll() as IDBRequest<unknown[]>;
    let notesReady = false;
    let notebooksReady = false;
    const apply = () => {
      if (!notesReady || !notebooksReady) return;
      const notes = (notesReq.result ?? []).map(coerceSketchnote).filter((row): row is Sketchnote => row !== null);
      const notebooks = (notebooksReq.result ?? [])
        .map(coerceNotebook)
        .filter((row): row is Notebook => row !== null);
      const notebookIds = new Set(notebooks.map((notebook) => notebook.id));
      const noteIds = new Set(notes.map((note) => note.id));
      for (const note of notes) {
        if (!note.notebookId || notebookIds.has(note.notebookId)) continue;
        const next: Sketchnote = { ...note };
        delete next.notebookId;
        notesStore.put(next);
      }
      for (const notebook of notebooks) {
        if (!notebook.coverSketchnoteId || noteIds.has(notebook.coverSketchnoteId)) continue;
        const next: Notebook = { ...notebook };
        delete next.coverSketchnoteId;
        notebooksStore.put(next);
      }
    };
    notesReq.onsuccess = () => {
      notesReady = true;
      apply();
    };
    notebooksReq.onsuccess = () => {
      notebooksReady = true;
      apply();
    };
    await transactionDone(tx);
  }

  async putSyncedNotebook(notebook: Notebook): Promise<void> {
    await this.putNotebook(notebook);
    clearLocalTombstone("notebook", notebook.id);
  }

  async getGenerateSession(): Promise<GenerateSession | null> {
    const row = await this.readOne<unknown>(STORES.generateSession, GENERATE_SESSION_ID);
    return row === undefined ? null : coerceGenerateSession(row);
  }

  async putGenerateSession(session: GenerateSession): Promise<GenerateSession> {
    const next = coerceGenerateSession({ ...session, id: GENERATE_SESSION_ID });
    if (!next) throw new Error("Could not save the Generate draft.");
    const db = await this.open();
    const tx = db.transaction(STORES.generateSession, "readwrite");
    tx.objectStore(STORES.generateSession).put(next);
    await transactionDone(tx);
    return next;
  }

  async clearGenerateSession(): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORES.generateSession, "readwrite");
    tx.objectStore(STORES.generateSession).delete(GENERATE_SESSION_ID);
    await transactionDone(tx);
  }

  async listGeneratedDrafts(): Promise<GeneratedDraft[]> {
    const db = await this.open();
    if (!db.objectStoreNames.contains(STORES.generatedDrafts)) return [];
    const tx = db.transaction(STORES.generatedDrafts, "readonly");
    const rows = await request(tx.objectStore(STORES.generatedDrafts).getAll() as IDBRequest<unknown[]>);
    return rows.map((row) => coerceGeneratedDraft(row)).filter((row): row is GeneratedDraft => Boolean(row));
  }

  async getGeneratedDraft(id: string): Promise<GeneratedDraft | null> {
    const row = await this.readOne<unknown>(STORES.generatedDrafts, id);
    return row === undefined ? null : coerceGeneratedDraft(row);
  }

  async getGeneratedDraftForSketchnote(sketchnoteId: string): Promise<GeneratedDraft | null> {
    const drafts = await this.listGeneratedDrafts();
    return drafts.find((draft) => draft.sketchnoteId === sketchnoteId) ?? null;
  }

  async putGeneratedDraft(draft: GeneratedDraft): Promise<GeneratedDraft> {
    const next = coerceGeneratedDraft(draft);
    if (!next) throw new Error("Could not save the generated draft.");
    const db = await this.open();
    const tx = db.transaction(STORES.generatedDrafts, "readwrite");
    tx.objectStore(STORES.generatedDrafts).put(next);
    await transactionDone(tx);
    clearLocalTombstone("generatedDraft", next.id);
    return next;
  }

  async deleteGeneratedDraft(id: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORES.generatedDrafts, "readwrite");
    tx.objectStore(STORES.generatedDrafts).delete(id);
    await transactionDone(tx);
    recordLocalDeletion("generatedDraft", id);
  }

  async putSyncedGeneratedDraft(draft: GeneratedDraft): Promise<void> {
    await this.putGeneratedDraft(draft);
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
