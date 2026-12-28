/**
 * Pure automatic OneDrive sync helpers: debounce, single-flight, lock lease,
 * and the decision of whether a quiet background sync should run.
 *
 * No React, DOM, or IndexedDB. The UI hook wires these helpers to tokens and Graph.
 */

import { OneDriveAuthError, type OneDriveSession } from "./onedrive-auth";
import type { StorageLike } from "./onedrive-tombstones";

/** Wait this long after the last local change before a quiet sync. */
export const AUTO_SYNC_DEBOUNCE_MS = 6000;

/** Visibility-triggered syncs run at most once per minute. */
export const AUTO_SYNC_VISIBILITY_THROTTLE_MS = 60_000;

export const SYNC_LOCK_KEY = "sketchnote-library.onedrive.sync-lock.v1";
export const SYNC_LOCK_TTL_MS = 2 * 60 * 1000;
export const SYNC_LOCK_NAME = "sketchnote-library.onedrive.sync";

export type SyncReason = "open" | "visible" | "online" | "local-change" | "manual";

export type AutoSyncStatusKind =
  | "disconnected"
  | "idle"
  | "syncing"
  | "done"
  | "offline"
  | "needs-sign-in"
  | "error";

export interface SyncLockLease {
  tabId: string;
  acquiredAt: number;
}

export interface SyncScheduler {
  requestSync(reason: SyncReason): void;
  notifyLocalChange(): void;
  isRunning(): boolean;
  dispose(): void;
}

export interface SyncSchedulerOptions {
  debounceMs: number;
  run: (reason: SyncReason) => Promise<void> | void;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
}

/** `undefined` (missing key) means auto-sync is on. */
export function isAutoSyncEnabled(autoSync: boolean | undefined): boolean {
  return autoSync !== false;
}

export function shouldAutoSync(options: {
  session: OneDriveSession | null | undefined;
  online: boolean;
  autoSyncEnabled: boolean;
}): boolean {
  return Boolean(options.session) && options.online && options.autoSyncEnabled;
}

export function classifySyncFailure(err: unknown): "needs-sign-in" | "error" {
  if (err instanceof OneDriveAuthError) return "needs-sign-in";
  if (err instanceof Error && err.name === "OneDriveAuthError") return "needs-sign-in";
  return "error";
}

export function readSyncLock(storage: StorageLike | null): SyncLockLease | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SYNC_LOCK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (typeof parsed.tabId !== "string" || !parsed.tabId) return null;
    if (typeof parsed.acquiredAt !== "number" || !Number.isFinite(parsed.acquiredAt)) return null;
    return { tabId: parsed.tabId, acquiredAt: parsed.acquiredAt };
  } catch {
    return null;
  }
}

export function isSyncLockExpired(lease: SyncLockLease | null, now: number, ttlMs = SYNC_LOCK_TTL_MS): boolean {
  if (!lease) return true;
  return now - lease.acquiredAt >= ttlMs;
}

/**
 * Try to take the cross-tab sync lease. The same tab may refresh its own lease.
 * Returns false when another tab holds a still-valid lease.
 */
export function tryAcquireSyncLock(
  storage: StorageLike | null,
  tabId: string,
  now: number,
  ttlMs = SYNC_LOCK_TTL_MS,
): boolean {
  if (!tabId) return false;
  if (!storage) return true;
  const current = readSyncLock(storage);
  if (current && current.tabId !== tabId && !isSyncLockExpired(current, now, ttlMs)) {
    return false;
  }
  try {
    storage.setItem(SYNC_LOCK_KEY, JSON.stringify({ tabId, acquiredAt: now } satisfies SyncLockLease));
  } catch {
    return true;
  }
  const written = readSyncLock(storage);
  return !written || written.tabId === tabId;
}

export function releaseSyncLock(storage: StorageLike | null, tabId: string): void {
  if (!storage || !tabId) return;
  const current = readSyncLock(storage);
  if (current && current.tabId !== tabId) return;
  try {
    storage.removeItem(SYNC_LOCK_KEY);
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Debounced, single-flight scheduler.
 * Local changes reset a timer. A request during a running sync sets one pending
 * follow-up; further requests while pending are coalesced.
 */
export function createSyncScheduler(options: SyncSchedulerOptions): SyncScheduler {
  const debounceMs = options.debounceMs;
  const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>));

  let disposed = false;
  let running = false;
  let pending = false;
  let pendingReason: SyncReason = "local-change";
  let debounceTimer: unknown = null;

  const clearDebounce = () => {
    if (debounceTimer !== null) {
      clearTimer(debounceTimer);
      debounceTimer = null;
    }
  };

  const queueFollowUp = (reason: SyncReason) => {
    pending = true;
    // A queued manual Sync now must stay manual so the dialog can finish.
    if (pendingReason !== "manual" || reason === "manual") pendingReason = reason;
  };

  const start = (reason: SyncReason) => {
    if (disposed) return;
    if (running) {
      queueFollowUp(reason);
      return;
    }
    running = true;
    Promise.resolve()
      .then(() => options.run(reason))
      .catch(() => undefined)
      .finally(() => {
        running = false;
        if (disposed) return;
        if (pending) {
          pending = false;
          const next = pendingReason;
          pendingReason = "local-change";
          start(next);
        }
      });
  };

  return {
    requestSync(reason: SyncReason) {
      if (disposed) return;
      clearDebounce();
      start(reason);
    },
    notifyLocalChange() {
      if (disposed) return;
      if (running) {
        queueFollowUp("local-change");
        return;
      }
      clearDebounce();
      debounceTimer = setTimer(() => {
        debounceTimer = null;
        start("local-change");
      }, debounceMs);
    },
    isRunning() {
      return running;
    },
    dispose() {
      disposed = true;
      pending = false;
      clearDebounce();
    },
  };
}

export type SyncAttemptResult =
  | { status: "skipped"; reason: "offline" | "disconnected" | "disabled" | "locked" }
  | { status: "needs-sign-in"; message: string }
  | { status: "error"; message: string }
  | { status: "ok" };

/**
 * Decide whether a sync attempt should run, then call the injected token + sync
 * functions. Used by the UI hook and unit tests.
 */
export async function executeSyncAttempt(options: {
  session: OneDriveSession | null;
  online: boolean;
  autoSyncEnabled: boolean;
  manual?: boolean;
  acquireLock: () => boolean | Promise<boolean>;
  releaseLock: () => void;
  getToken: () => Promise<string>;
  sync: (accessToken: string) => Promise<void>;
}): Promise<SyncAttemptResult> {
  const manual = Boolean(options.manual);
  if (!options.session) return { status: "skipped", reason: "disconnected" };
  if (!options.online) return { status: "skipped", reason: "offline" };
  if (!manual && !options.autoSyncEnabled) return { status: "skipped", reason: "disabled" };

  const locked = await options.acquireLock();
  if (!locked) return { status: "skipped", reason: "locked" };

  try {
    const token = await options.getToken();
    await options.sync(token);
    return { status: "ok" };
  } catch (err) {
    const message = err instanceof Error ? err.message : "OneDrive sync failed.";
    if (classifySyncFailure(err) === "needs-sign-in") {
      return { status: "needs-sign-in", message };
    }
    return { status: "error", message };
  } finally {
    options.releaseLock();
  }
}
