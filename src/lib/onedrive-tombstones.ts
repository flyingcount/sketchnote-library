/**
 * Lightweight local deletion tombstones for OneDrive two-way sync.
 *
 * Stored separately in localStorage (never in JSON backups, never altering the
 * IndexedDB schema) so deleting a sketchnote or icon locally does not get
 * resurrected on the next OneDrive sync.
 */

export const TOMBSTONES_STORAGE_KEY = "sketchnote-library.onedrive.tombstones.v1";

export interface SyncTombstones {
  sketchnotes: Record<string, string>;
  icons: Record<string, string>;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getDefaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function emptyTombstones(): SyncTombstones {
  return { sketchnotes: {}, icons: {} };
}

function sanitizeRecord(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof k === "string" && k && typeof v === "string" && v) {
      out[k] = v;
    }
  }
  return out;
}

export function readLocalTombstones(storage: StorageLike | null = getDefaultStorage()): SyncTombstones {
  if (!storage) return emptyTombstones();
  try {
    const raw = storage.getItem(TOMBSTONES_STORAGE_KEY);
    if (!raw) return emptyTombstones();
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return emptyTombstones();
    const rec = parsed as Record<string, unknown>;
    return {
      sketchnotes: sanitizeRecord(rec.sketchnotes),
      icons: sanitizeRecord(rec.icons),
    };
  } catch {
    return emptyTombstones();
  }
}

export function writeLocalTombstones(
  tombstones: SyncTombstones,
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(TOMBSTONES_STORAGE_KEY, JSON.stringify(tombstones));
  } catch {
    // Ignore storage quota / private mode failures.
  }
}

export function recordLocalDeletion(
  kind: "sketchnote" | "icon",
  id: string,
  deletedAt: string = new Date().toISOString(),
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!id || !storage) return;
  const current = readLocalTombstones(storage);
  if (kind === "sketchnote") {
    current.sketchnotes[id] = deletedAt;
  } else {
    current.icons[id] = deletedAt;
  }
  writeLocalTombstones(current, storage);
}

export function clearLocalTombstone(
  kind: "sketchnote" | "icon",
  id: string,
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!id || !storage) return;
  const current = readLocalTombstones(storage);
  if (kind === "sketchnote") {
    delete current.sketchnotes[id];
  } else {
    delete current.icons[id];
  }
  writeLocalTombstones(current, storage);
}

export function mergeTombstones(local: SyncTombstones, remote: SyncTombstones): SyncTombstones {
  const merged: SyncTombstones = {
    sketchnotes: { ...local.sketchnotes },
    icons: { ...local.icons },
  };
  for (const [id, ts] of Object.entries(remote.sketchnotes)) {
    if (!merged.sketchnotes[id] || ts > merged.sketchnotes[id]) {
      merged.sketchnotes[id] = ts;
    }
  }
  for (const [id, ts] of Object.entries(remote.icons)) {
    if (!merged.icons[id] || ts > merged.icons[id]) {
      merged.icons[id] = ts;
    }
  }
  return merged;
}
