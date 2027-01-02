"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AUTO_SYNC_DEBOUNCE_MS,
  AUTO_SYNC_VISIBILITY_THROTTLE_MS,
  SYNC_LOCK_KEY,
  SYNC_LOCK_NAME,
  classifySyncFailure,
  createSyncScheduler,
  isAutoSyncEnabled,
  releaseSyncLock,
  shouldAutoSync,
  tryAcquireSyncLock,
  type AutoSyncStatusKind,
  type SyncReason,
  type SyncScheduler,
} from "@/lib/auto-sync";
import { emitLibraryChange, emitLibrarySyncComplete, onLibraryChange } from "@/lib/library-events";
import { queueImportedOcr } from "@/lib/imported-ocr";
import {
  CONFIG_STORAGE_KEY,
  clearStaleOneDriveAuth,
  getOneDriveAuthStatus,
  getValidAccessToken,
  hasOAuthCallbackParams,
  markSilentOneDriveRenewAttempted,
  prepareOneDriveLogin,
  readNeedsOneDriveSignIn,
  readOneDriveConfig,
  readOneDriveSession,
  resolveClientId,
  shouldStartSilentOneDriveRenew,
  writeOneDriveConfig,
} from "@/lib/onedrive-auth";
import { syncWithOneDrive, type OneDriveSyncSummary } from "@/lib/onedrive-sync";
import { prepareUpload } from "@/lib/pdf";
import { getStore } from "@/lib/storage";

export interface AutoSyncSnapshot {
  status: AutoSyncStatusKind;
  lastSyncAt: string | null;
  lastError: string | null;
  lastSummary: OneDriveSyncSummary | null;
  progress: string | null;
  connected: boolean;
  autoSyncEnabled: boolean;
}

const TAB_ID_KEY = "sketchnote-library.onedrive.tab-id.v1";

function readTabId(): string {
  try {
    const existing = sessionStorage.getItem(TAB_ID_KEY);
    if (existing) return existing;
    const id = crypto.randomUUID();
    sessionStorage.setItem(TAB_ID_KEY, id);
    return id;
  } catch {
    return `tab-${Math.random().toString(36).slice(2)}`;
  }
}

function localStorageOrNull(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

async function acquireCrossTabLock(tabId: string): Promise<boolean> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (locks?.request) {
    return await new Promise<boolean>((resolve) => {
      void locks.request(SYNC_LOCK_NAME, { ifAvailable: true }, async (lock) => {
        if (!lock) {
          resolve(false);
          return;
        }
        await new Promise<void>((release) => {
          lockWaiters.set(tabId, release);
          resolve(true);
        });
      });
    });
  }
  return tryAcquireSyncLock(localStorageOrNull(), tabId, Date.now());
}

const lockWaiters = new Map<string, () => void>();

function releaseCrossTabLock(tabId: string): void {
  const waiter = lockWaiters.get(tabId);
  if (waiter) {
    lockWaiters.delete(tabId);
    waiter();
    return;
  }
  releaseSyncLock(localStorageOrNull(), tabId);
}

export function useAutoSync(): AutoSyncSnapshot & {
  requestManualSync: (onProgress?: (status: string) => void) => Promise<OneDriveSyncSummary>;
  refreshConnection: () => void;
  setAutoSyncEnabled: (enabled: boolean) => void;
} {
  const [status, setStatus] = useState<AutoSyncStatusKind>("disconnected");
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [lastSummary, setLastSummary] = useState<OneDriveSyncSummary | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [autoSyncEnabled, setAutoSyncEnabledState] = useState(true);

  const schedulerRef = useRef<SyncScheduler | null>(null);
  const tabIdRef = useRef("tab");
  const lastVisibleSyncRef = useRef(0);
  const lockedRetryRef = useRef(false);
  const blockedByLockRef = useRef(false);
  const manualWaiters = useRef<
    Array<{
      resolve: (summary: OneDriveSyncSummary) => void;
      reject: (err: Error) => void;
      onProgress?: (status: string) => void;
    }>
  >([]);
  const doneTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const readSnapshotBits = useCallback(() => {
    const authStatus = getOneDriveAuthStatus();
    const session = authStatus === "connected" ? readOneDriveSession() : null;
    const config = readOneDriveConfig();
    setConnected(authStatus === "connected");
    setAutoSyncEnabledState(isAutoSyncEnabled(config.autoSync));
    setLastSyncAt(config.lastSyncAt);
    if (authStatus === "disconnected") setLastError(null);
    if (authStatus === "needs-sign-in") {
      setStatus("needs-sign-in");
      const reason = readNeedsOneDriveSignIn()?.reason;
      if (reason) setLastError(reason);
    }
    return { session, config, authStatus };
  }, []);

  const settleManual = useCallback((summary: OneDriveSyncSummary | null, err?: Error) => {
    const waiters = manualWaiters.current.splice(0);
    for (const waiter of waiters) {
      if (err) waiter.reject(err);
      else if (summary) waiter.resolve(summary);
      else waiter.reject(new Error("OneDrive sync failed."));
    }
  }, []);

  const runSync = useCallback(
    async (reason: SyncReason) => {
      if (hasOAuthCallbackParams()) return;

      const { session, config, authStatus } = readSnapshotBits();
      const online = typeof navigator === "undefined" ? true : navigator.onLine;
      const autoOn = isAutoSyncEnabled(config.autoSync);
      const manual = reason === "manual";

      if (authStatus === "needs-sign-in") {
        setStatus("needs-sign-in");
        if (manual) settleManual(null, new Error("Your OneDrive sign-in expired. Tap Sign in again."));
        return;
      }
      if (!session) {
        setStatus("disconnected");
        if (manual) settleManual(null, new Error("OneDrive is not connected."));
        return;
      }
      if (!online) {
        setStatus("offline");
        if (manual) {
          settleManual(null, new Error("You are offline. OneDrive sync will resume when you are back online."));
        }
        return;
      }
      if (!manual && !shouldAutoSync({ session, online, autoSyncEnabled: autoOn })) {
        setStatus("idle");
        return;
      }

      const tabId = tabIdRef.current;
      const locked = await acquireCrossTabLock(tabId);
      if (!locked) {
        blockedByLockRef.current = true;
        if (!lockedRetryRef.current) {
          lockedRetryRef.current = true;
          window.setTimeout(() => {
            lockedRetryRef.current = false;
            schedulerRef.current?.requestSync(
              manual || manualWaiters.current.length > 0 ? "manual" : "local-change",
            );
          }, 750);
          return;
        }
        if (manual) {
          settleManual(null, new Error("OneDrive is already syncing in another tab. Try again in a moment."));
        }
        return;
      }
      blockedByLockRef.current = false;

      setStatus("syncing");
      setLastError(null);
      setProgress(manual ? "Connecting to OneDrive…" : "Syncing…");

      try {
        const token = await getValidAccessToken();
        const summary = await syncWithOneDrive({
          accessToken: token,
          syncFolder: readOneDriveConfig().syncFolder,
          store: getStore(),
          prepareFile: prepareUpload,
          onProgress: (msg) => {
            setProgress(msg);
            for (const waiter of manualWaiters.current) waiter.onProgress?.(msg);
          },
        });

        setLastSummary(summary);
        setLastSyncAt(readOneDriveConfig().lastSyncAt);
        if (summary.errors.length > 0) {
          setStatus("error");
          setLastError(summary.errors.join(" "));
        } else {
          setStatus("done");
          if (doneTimer.current) clearTimeout(doneTimer.current);
          doneTimer.current = setTimeout(() => {
            setStatus((current) => (current === "done" ? "idle" : current));
          }, 2500);
        }

        const pulled =
          summary.inboxImported > 0 ||
          summary.sketchnotesPulled > 0 ||
          summary.iconsPulled > 0 ||
          summary.notebooksPulled > 0 ||
          summary.deletedLocal > 0;
        emitLibrarySyncComplete({
          importedNoteIds: summary.importedNotes.map((n) => n.id),
          pulled,
        });
        if (summary.importedNotes.length > 0) {
          void queueImportedOcr(summary.importedNotes).then(() => {
            emitLibraryChange("ocr");
            emitLibrarySyncComplete({ importedNoteIds: [], pulled: true });
          });
        }
        if (reason === "manual") settleManual(summary);
      } catch (err) {
        const message = err instanceof Error ? err.message : "OneDrive sync failed.";
        if (classifySyncFailure(err) === "needs-sign-in") {
          setStatus("needs-sign-in");
          setConnected(false);
        } else {
          setStatus("error");
        }
        setLastError(message);
        if (reason === "manual") {
          settleManual(null, err instanceof Error ? err : new Error(message));
        }
      } finally {
        setProgress(null);
        releaseCrossTabLock(tabId);
        readSnapshotBits();
      }
    },
    [readSnapshotBits, settleManual],
  );

  useEffect(() => {
    tabIdRef.current = readTabId();
    const scheduler = createSyncScheduler({
      debounceMs: AUTO_SYNC_DEBOUNCE_MS,
      run: (reason) => runSync(reason),
    });
    schedulerRef.current = scheduler;

    const startSilentRenewIfNeeded = async () => {
      const online = typeof navigator === "undefined" ? true : navigator.onLine;
      if (!shouldStartSilentOneDriveRenew({ online, search: window.location.search })) return false;
      const clientId = resolveClientId();
      if (!clientId) return false;
      markSilentOneDriveRenewAttempted();
      try {
        const url = await prepareOneDriveLogin({ clientId, prompt: "none", silent: true });
        window.location.assign(url);
        return true;
      } catch {
        return false;
      }
    };

    queueMicrotask(() => {
      if (schedulerRef.current !== scheduler) return;
      if (hasOAuthCallbackParams()) return;
      const currentSession = readOneDriveSession();
      if (currentSession && getOneDriveAuthStatus() === "needs-sign-in") {
        clearStaleOneDriveAuth();
      }
      const { session, config, authStatus } = readSnapshotBits();
      if (authStatus === "needs-sign-in") setStatus("needs-sign-in");
      else if (!session) setStatus("disconnected");
      else if (typeof navigator !== "undefined" && !navigator.onLine) setStatus("offline");
      else setStatus("idle");

      if (typeof navigator === "undefined" || navigator.onLine) {
        void startSilentRenewIfNeeded().then((started) => {
          if (started || schedulerRef.current !== scheduler) return;
          if (session && isAutoSyncEnabled(config.autoSync) && getOneDriveAuthStatus() === "connected") {
            lastVisibleSyncRef.current = Date.now();
            scheduler.requestSync("open");
          }
        });
      }
    });

    const stopChanges = onLibraryChange(() => {
      const currentSession = getOneDriveAuthStatus() === "connected" ? readOneDriveSession() : null;
      const currentConfig = readOneDriveConfig();
      if (!currentSession || !isAutoSyncEnabled(currentConfig.autoSync)) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setStatus("offline");
        return;
      }
      scheduler.notifyLocalChange();
    });

    const maybeVisibleSync = () => {
      if (document.visibilityState !== "visible") return;
      readSnapshotBits();
      const currentSession = getOneDriveAuthStatus() === "connected" ? readOneDriveSession() : null;
      const currentConfig = readOneDriveConfig();
      if (!currentSession || !isAutoSyncEnabled(currentConfig.autoSync)) return;
      if (!navigator.onLine) {
        setStatus("offline");
        return;
      }
      const now = Date.now();
      if (now - lastVisibleSyncRef.current < AUTO_SYNC_VISIBILITY_THROTTLE_MS) return;
      lastVisibleSyncRef.current = now;
      scheduler.requestSync("visible");
    };

    const onOnline = () => {
      readSnapshotBits();
      const currentSession = getOneDriveAuthStatus() === "connected" ? readOneDriveSession() : null;
      const currentConfig = readOneDriveConfig();
      if (!currentSession) return;
      if (!isAutoSyncEnabled(currentConfig.autoSync)) {
        setStatus("idle");
        return;
      }
      scheduler.requestSync("online");
    };

    const onOffline = () => {
      if (getOneDriveAuthStatus() === "connected") setStatus("offline");
    };

    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key.startsWith("sketchnote-library.onedrive.")) {
        readSnapshotBits();
      }
      if (event.key === CONFIG_STORAGE_KEY) {
        emitLibrarySyncComplete({ importedNoteIds: [], pulled: true });
      }
      if (event.key === SYNC_LOCK_KEY && !event.newValue && blockedByLockRef.current) {
        blockedByLockRef.current = false;
        scheduler.requestSync(manualWaiters.current.length > 0 ? "manual" : "local-change");
      }
    };

    document.addEventListener("visibilitychange", maybeVisibleSync);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("storage", onStorage);

    return () => {
      stopChanges();
      scheduler.dispose();
      schedulerRef.current = null;
      document.removeEventListener("visibilitychange", maybeVisibleSync);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("storage", onStorage);
      if (doneTimer.current) clearTimeout(doneTimer.current);
    };
  }, [readSnapshotBits, runSync]);

  const requestManualSync = useCallback((onProgress?: (status: string) => void) => {
    return new Promise<OneDriveSyncSummary>((resolve, reject) => {
      manualWaiters.current.push({ resolve, reject, onProgress });
      schedulerRef.current?.requestSync("manual");
    });
  }, []);

  const refreshConnection = useCallback(() => {
    const { session, config, authStatus } = readSnapshotBits();
    if (authStatus === "needs-sign-in") {
      setStatus("needs-sign-in");
      return;
    }
    if (!session) {
      setStatus("disconnected");
      return;
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setStatus("offline");
      return;
    }
    setStatus((current) => (current === "needs-sign-in" || current === "error" ? current : "idle"));
    if (isAutoSyncEnabled(config.autoSync)) {
      schedulerRef.current?.requestSync("open");
    }
  }, [readSnapshotBits]);

  const setAutoSyncEnabled = useCallback((enabled: boolean) => {
    writeOneDriveConfig({ autoSync: enabled });
    setAutoSyncEnabledState(enabled);
    if (enabled) schedulerRef.current?.requestSync("open");
  }, []);

  return {
    status,
    lastSyncAt,
    lastError,
    lastSummary,
    progress,
    connected,
    autoSyncEnabled,
    requestManualSync,
    refreshConnection,
    setAutoSyncEnabled,
  };
}
