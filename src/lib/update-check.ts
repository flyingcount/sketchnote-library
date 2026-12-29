import { buildsDiffer, fetchLiveBuildInfo, runningBuildInfo, type BuildInfo } from "@/lib/build-info";
import { applyAppUpdate, requestServiceWorkerUpdate } from "@/lib/app-update";

export const LATEST_VERSION_MESSAGE = "You're on the latest version.";
export const OFFLINE_UPDATE_MESSAGE = "You are offline. Connect to Wi-Fi or mobile data to check for updates.";
export const UPDATE_CHECK_FAILED_MESSAGE = "Could not check for updates. Try again when you are online.";

export type UpdateCheckResult =
  | { status: "offline"; message: string }
  | { status: "applied" }
  | { status: "reloaded" }
  | { status: "latest"; message: string }
  | { status: "error"; message: string };

export type UpdateCheckDeps = {
  online: boolean;
  running: BuildInfo;
  requestServiceWorkerUpdate: () => Promise<boolean>;
  applyWaitingUpdate: () => Promise<void> | void;
  fetchLiveBuild: () => Promise<BuildInfo | null>;
  reload: () => Promise<void> | void;
};

export function defaultUpdateCheckDeps(): UpdateCheckDeps {
  return {
    online: typeof navigator === "undefined" || navigator.onLine !== false,
    running: runningBuildInfo(),
    requestServiceWorkerUpdate,
    applyWaitingUpdate: applyAppUpdate,
    fetchLiveBuild: () => fetchLiveBuildInfo(),
    reload: () => applyAppUpdate(),
  };
}

/**
 * Ask the service worker to look for a new copy, then compare this build with the live one.
 * Never clears localStorage, IndexedDB, or the library.
 */
export async function checkForAppUpdates(deps: UpdateCheckDeps = defaultUpdateCheckDeps()): Promise<UpdateCheckResult> {
  if (!deps.online) {
    return { status: "offline", message: OFFLINE_UPDATE_MESSAGE };
  }

  let waiting = false;
  try {
    waiting = await deps.requestServiceWorkerUpdate();
  } catch {
    waiting = false;
  }

  if (waiting) {
    await deps.applyWaitingUpdate();
    return { status: "applied" };
  }

  let live: BuildInfo | null;
  try {
    live = await deps.fetchLiveBuild();
  } catch {
    return { status: "offline", message: OFFLINE_UPDATE_MESSAGE };
  }

  if (!live) {
    return { status: "error", message: UPDATE_CHECK_FAILED_MESSAGE };
  }

  if (buildsDiffer(deps.running, live)) {
    await deps.reload();
    return { status: "reloaded" };
  }

  return { status: "latest", message: LATEST_VERSION_MESSAGE };
}
