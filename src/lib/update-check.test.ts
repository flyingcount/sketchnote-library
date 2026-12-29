import { describe, expect, it, vi } from "vitest";
import type { BuildInfo } from "./build-info";
import {
  LATEST_VERSION_MESSAGE,
  OFFLINE_UPDATE_MESSAGE,
  checkForAppUpdates,
  type UpdateCheckDeps,
} from "./update-check";

const running: BuildInfo = {
  name: "Sketchnote Library",
  version: "1.0.0",
  builtAt: "2026-12-28T10:00:00.000Z",
  commit: "aaaaaaa",
};

const liveNewer: BuildInfo = {
  ...running,
  builtAt: "2026-12-28T18:00:00.000Z",
  commit: "bbbbbbb",
};

function deps(overrides: Partial<UpdateCheckDeps> = {}): UpdateCheckDeps {
  return {
    online: true,
    running,
    requestServiceWorkerUpdate: vi.fn(async () => false),
    applyWaitingUpdate: vi.fn(),
    fetchLiveBuild: vi.fn(async () => running),
    reload: vi.fn(),
    ...overrides,
  };
}

describe("checkForAppUpdates", () => {
  it("shows a clear message when the device is offline", async () => {
    const options = deps({ online: false });
    await expect(checkForAppUpdates(options)).resolves.toEqual({
      status: "offline",
      message: OFFLINE_UPDATE_MESSAGE,
    });
    expect(options.requestServiceWorkerUpdate).not.toHaveBeenCalled();
    expect(options.reload).not.toHaveBeenCalled();
  });

  it("applies a waiting service worker instead of only comparing build info", async () => {
    const options = deps({
      requestServiceWorkerUpdate: vi.fn(async () => true),
    });
    await expect(checkForAppUpdates(options)).resolves.toEqual({ status: "applied" });
    expect(options.applyWaitingUpdate).toHaveBeenCalledOnce();
    expect(options.fetchLiveBuild).not.toHaveBeenCalled();
    expect(options.reload).not.toHaveBeenCalled();
  });

  it("reloads when no worker is waiting and the live build differs", async () => {
    const options = deps({
      fetchLiveBuild: vi.fn(async () => liveNewer),
    });
    await expect(checkForAppUpdates(options)).resolves.toEqual({ status: "reloaded" });
    expect(options.reload).toHaveBeenCalledOnce();
    expect(options.applyWaitingUpdate).not.toHaveBeenCalled();
  });

  it("says the device is already on the latest version when the live build matches", async () => {
    const options = deps();
    await expect(checkForAppUpdates(options)).resolves.toEqual({
      status: "latest",
      message: LATEST_VERSION_MESSAGE,
    });
    expect(options.reload).not.toHaveBeenCalled();
  });

  it("treats a failed live fetch as an offline check", async () => {
    const options = deps({
      fetchLiveBuild: vi.fn(async () => {
        throw new Error("network");
      }),
    });
    await expect(checkForAppUpdates(options)).resolves.toEqual({
      status: "offline",
      message: OFFLINE_UPDATE_MESSAGE,
    });
  });
});
