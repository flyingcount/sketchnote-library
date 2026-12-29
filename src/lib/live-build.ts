import { fetchLiveBuildInfo, isRunningBuildOlder, runningBuildInfo } from "@/lib/build-info";

type Listener = () => void;

const CHECK_INTERVAL_MS = 60_000;

let newerAvailable = false;
let started = false;
const listeners = new Set<Listener>();
let cleanups: Array<() => void> = [];

function setNewerAvailable(next: boolean) {
  if (newerAvailable === next) return;
  newerAvailable = next;
  listeners.forEach((listener) => listener());
}

export function getNewerBuildAvailable(): boolean {
  return newerAvailable;
}

export function subscribeNewerBuild(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function refreshLiveBuildStatus(
  fetchLive: () => Promise<Awaited<ReturnType<typeof fetchLiveBuildInfo>>> = fetchLiveBuildInfo,
): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return newerAvailable;
  try {
    const live = await fetchLive();
    if (!live) return newerAvailable;
    setNewerAvailable(isRunningBuildOlder(runningBuildInfo(), live));
  } catch {
    // A failed check leaves the last known banner state in place.
  }
  return newerAvailable;
}

/** Compare this copy with the live build-info file. Safe to call repeatedly. */
export function startLiveBuildWatch(): void {
  if (started || typeof window === "undefined") return;
  started = true;

  const check = () => {
    if (document.visibilityState !== "visible") return;
    void refreshLiveBuildStatus();
  };

  void refreshLiveBuildStatus();
  document.addEventListener("visibilitychange", check);
  window.addEventListener("pageshow", check);
  window.addEventListener("online", check);
  window.addEventListener("focus", check);
  const timer = window.setInterval(check, CHECK_INTERVAL_MS);
  cleanups.push(() => {
    document.removeEventListener("visibilitychange", check);
    window.removeEventListener("pageshow", check);
    window.removeEventListener("online", check);
    window.removeEventListener("focus", check);
    window.clearInterval(timer);
  });
}

export function dismissNewerBuild(): void {
  setNewerAvailable(false);
}

export function resetLiveBuildForTests(): void {
  cleanups.forEach((cleanup) => cleanup());
  cleanups = [];
  started = false;
  newerAvailable = false;
  listeners.clear();
}
