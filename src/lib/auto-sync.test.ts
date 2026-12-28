import { describe, expect, it, vi } from "vitest";
import {
  AUTO_SYNC_DEBOUNCE_MS,
  SYNC_LOCK_TTL_MS,
  classifySyncFailure,
  createSyncScheduler,
  executeSyncAttempt,
  isAutoSyncEnabled,
  isSyncLockExpired,
  readSyncLock,
  releaseSyncLock,
  shouldAutoSync,
  tryAcquireSyncLock,
  type SyncReason,
} from "./auto-sync";
import { OneDriveAuthError, type OneDriveSession } from "./onedrive-auth";
import type { StorageLike } from "./onedrive-tombstones";

function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function fakeTimers() {
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => now,
    setTimer: (fn: () => void, ms: number) => {
      const id = nextId++;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimer: (id: unknown) => {
      timers.delete(id as number);
    },
    async advance(ms: number) {
      now += ms;
      const due = [...timers.entries()]
        .filter(([, timer]) => timer.at <= now)
        .sort((a, b) => a[1].at - b[1].at);
      for (const [id, timer] of due) {
        timers.delete(id);
        timer.fn();
      }
      await Promise.resolve();
      await Promise.resolve();
    },
  };
}

const session: OneDriveSession = {
  accessToken: "tok",
  refreshToken: "ref",
  expiresAt: Date.now() + 3_600_000,
  clientId: "client",
};

describe("auto-sync scheduler", () => {
  it("resets the debounce window when local changes keep arriving", async () => {
    const clock = fakeTimers();
    const run = vi.fn(async () => undefined);
    const scheduler = createSyncScheduler({
      debounceMs: AUTO_SYNC_DEBOUNCE_MS,
      run,
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    });

    scheduler.notifyLocalChange();
    await clock.advance(4000);
    scheduler.notifyLocalChange();
    await clock.advance(4000);
    expect(run).not.toHaveBeenCalled();
    await clock.advance(2000);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith("local-change");
    scheduler.dispose();
  });

  it("coalesces three quick local changes into one sync", async () => {
    const clock = fakeTimers();
    const run = vi.fn(async () => undefined);
    const scheduler = createSyncScheduler({
      debounceMs: 6000,
      run,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    });

    scheduler.notifyLocalChange();
    scheduler.notifyLocalChange();
    scheduler.notifyLocalChange();
    await clock.advance(5999);
    expect(run).not.toHaveBeenCalled();
    await clock.advance(1);
    expect(run).toHaveBeenCalledTimes(1);
    scheduler.dispose();
  });

  it("runs only one sync at a time and exactly one follow-up", async () => {
    let release!: () => void;
    const first = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reasons: SyncReason[] = [];
    const run = vi.fn(async (reason: SyncReason) => {
      reasons.push(reason);
      if (reasons.length === 1) await first;
    });
    const scheduler = createSyncScheduler({
      debounceMs: 6000,
      run,
    });

    scheduler.requestSync("manual");
    await Promise.resolve();
    expect(scheduler.isRunning()).toBe(true);
    scheduler.requestSync("open");
    scheduler.notifyLocalChange();
    scheduler.requestSync("online");
    expect(run).toHaveBeenCalledTimes(1);

    release();
    await first;
    await vi.waitFor(() => {
      expect(run).toHaveBeenCalledTimes(2);
    });
    expect(scheduler.isRunning()).toBe(false);
    scheduler.dispose();
  });

  it("keeps a queued manual sync even if a later local change arrives", async () => {
    let release!: () => void;
    const first = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reasons: SyncReason[] = [];
    const run = vi.fn(async (reason: SyncReason) => {
      reasons.push(reason);
      if (reasons.length === 1) await first;
    });
    const scheduler = createSyncScheduler({ debounceMs: 6000, run });

    scheduler.requestSync("open");
    await Promise.resolve();
    scheduler.requestSync("manual");
    scheduler.notifyLocalChange();
    scheduler.requestSync("visible");
    release();
    await first;
    await vi.waitFor(() => {
      expect(reasons).toEqual(["open", "manual"]);
    });
    scheduler.dispose();
  });
});

describe("auto-sync decisions and lock lease", () => {
  it("treats a missing autoSync flag as enabled", () => {
    expect(isAutoSyncEnabled(undefined)).toBe(true);
    expect(isAutoSyncEnabled(true)).toBe(true);
    expect(isAutoSyncEnabled(false)).toBe(false);
  });

  it("skips auto-sync when disconnected, offline, or disabled", () => {
    expect(shouldAutoSync({ session, online: true, autoSyncEnabled: true })).toBe(true);
    expect(shouldAutoSync({ session: null, online: true, autoSyncEnabled: true })).toBe(false);
    expect(shouldAutoSync({ session, online: false, autoSyncEnabled: true })).toBe(false);
    expect(shouldAutoSync({ session, online: true, autoSyncEnabled: false })).toBe(false);
  });

  it("skips quietly when offline and does not fetch a token", async () => {
    const getToken = vi.fn(async () => "tok");
    const sync = vi.fn(async () => undefined);
    const result = await executeSyncAttempt({
      session,
      online: false,
      autoSyncEnabled: true,
      acquireLock: () => true,
      releaseLock: () => undefined,
      getToken,
      sync,
    });
    expect(result).toEqual({ status: "skipped", reason: "offline" });
    expect(getToken).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
  });

  it("does not attempt a sync when OneDrive is disconnected", async () => {
    const getToken = vi.fn(async () => "tok");
    const result = await executeSyncAttempt({
      session: null,
      online: true,
      autoSyncEnabled: true,
      acquireLock: () => true,
      releaseLock: () => undefined,
      getToken,
      sync: async () => undefined,
    });
    expect(result).toEqual({ status: "skipped", reason: "disconnected" });
    expect(getToken).not.toHaveBeenCalled();
  });

  it("maps token refresh failure to needs-sign-in", async () => {
    const result = await executeSyncAttempt({
      session,
      online: true,
      autoSyncEnabled: true,
      acquireLock: () => true,
      releaseLock: () => undefined,
      getToken: async () => {
        throw new OneDriveAuthError("Your OneDrive session expired. Please reconnect OneDrive.");
      },
      sync: async () => undefined,
    });
    expect(result.status).toBe("needs-sign-in");
    expect(classifySyncFailure(new OneDriveAuthError("expired"))).toBe("needs-sign-in");
  });

  it("lets a lease expire so another tab can sync", () => {
    const storage = memoryStorage();
    const t0 = 1_700_000_000_000;
    expect(tryAcquireSyncLock(storage, "tab-a", t0)).toBe(true);
    expect(tryAcquireSyncLock(storage, "tab-b", t0 + 1000)).toBe(false);
    expect(isSyncLockExpired(readSyncLock(storage), t0 + SYNC_LOCK_TTL_MS)).toBe(true);
    expect(tryAcquireSyncLock(storage, "tab-b", t0 + SYNC_LOCK_TTL_MS)).toBe(true);
    expect(readSyncLock(storage)?.tabId).toBe("tab-b");
    releaseSyncLock(storage, "tab-b");
    expect(readSyncLock(storage)).toBeNull();
  });
});
