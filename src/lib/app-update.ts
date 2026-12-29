/**
 * Service worker registration and the Reload path for installed iPad / iPhone apps.
 * Updates never reload on their own: the banner and About dialog wait for a tap.
 */

export const SKIP_WAITING_MESSAGE = { type: "SKIP_WAITING" } as const;
export const CLEAR_CACHES_MESSAGE = { type: "CLEAR_CACHES" } as const;

type Listener = () => void;

let started = false;
let updateReady = false;
let waitingWorker: ServiceWorker | null = null;
let registrationRef: ServiceWorkerRegistration | null = null;
let reloadOnControllerChange = false;
const listeners = new Set<Listener>();
let cleanups: Array<() => void> = [];

function notify() {
  listeners.forEach((listener) => listener());
}

export function getUpdateReady(): boolean {
  return updateReady;
}

export function subscribeUpdateReady(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function setUpdateReady(next: boolean) {
  if (updateReady === next) return;
  updateReady = next;
  notify();
}

export function shouldAnnounceUpdate(input: { hasWaiting: boolean; hasController: boolean }): boolean {
  return input.hasWaiting && input.hasController;
}

function workerSettled(worker: ServiceWorker): boolean {
  return worker.state === "installed" || worker.state === "activated" || worker.state === "redundant";
}

function waitForWorker(worker: ServiceWorker, timeoutMs = 15000): Promise<void> {
  if (workerSettled(worker)) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      worker.removeEventListener("statechange", onChange);
      resolve();
    };
    const onChange = () => {
      if (workerSettled(worker)) finish();
    };
    const timer = setTimeout(finish, timeoutMs);
    worker.addEventListener("statechange", onChange);
  });
}

async function currentRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (registrationRef) return registrationRef;
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    const registration = (await navigator.serviceWorker.getRegistration()) ?? null;
    if (registration) registrationRef = registration;
    return registration;
  } catch {
    return null;
  }
}

function watchRegistration(registration: ServiceWorkerRegistration) {
  const announce = (worker: ServiceWorker | null) => {
    if (!worker) return;
    const hasController = Boolean(navigator.serviceWorker.controller);
    if (!shouldAnnounceUpdate({ hasWaiting: true, hasController })) return;
    waitingWorker = worker;
    setUpdateReady(true);
  };

  if (registration.waiting) announce(registration.waiting);

  const onUpdateFound = () => {
    const installing = registration.installing;
    if (!installing) return;
    const onStateChange = () => {
      if (installing.state === "installed") announce(registration.waiting ?? installing);
    };
    installing.addEventListener("statechange", onStateChange);
  };
  registration.addEventListener("updatefound", onUpdateFound);
  cleanups.push(() => registration.removeEventListener("updatefound", onUpdateFound));
}

/**
 * Ask the browser to fetch a newer service worker. Returns true when a worker is waiting
 * to take over. Does not activate that worker or reload the page.
 */
export async function requestServiceWorkerUpdate(): Promise<boolean> {
  const registration = await currentRegistration();
  if (!registration) return Boolean(waitingWorker);
  try {
    await registration.update();
  } catch {
    // Offline or a failed check: fall through to whatever is already waiting.
  }
  if (registration.installing) await waitForWorker(registration.installing);
  const waiting = registration.waiting;
  if (waiting) {
    waitingWorker = waiting;
    const hasController = Boolean(navigator.serviceWorker.controller);
    if (shouldAnnounceUpdate({ hasWaiting: true, hasController })) setUpdateReady(true);
    return true;
  }
  return Boolean(waitingWorker);
}

async function clearAppCaches(): Promise<void> {
  const registration = await currentRegistration();
  const workers = [registration?.waiting, registration?.active, registration?.installing, navigator.serviceWorker?.controller];
  for (const worker of workers) {
    try {
      worker?.postMessage(CLEAR_CACHES_MESSAGE);
    } catch {
      // A missing worker is fine; the page can still drop Cache Storage itself.
    }
  }
  if (typeof caches === "undefined") return;
  try {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith("skl-")).map((name) => caches.delete(name)));
  } catch {
    // Cache Storage can be unavailable in private mode.
  }
}

function reloadPage() {
  window.location.reload();
}

/** Activate the waiting service worker, drop stale caches, and reload. Only called by the user. */
export async function applyAppUpdate(): Promise<void> {
  setUpdateReady(false);
  await requestServiceWorkerUpdate();
  const registration = await currentRegistration();
  const worker = waitingWorker ?? registration?.waiting ?? registration?.installing ?? null;
  await clearAppCaches();
  if (!worker) {
    reloadPage();
    return;
  }
  reloadOnControllerChange = true;
  try {
    worker.postMessage(SKIP_WAITING_MESSAGE);
  } catch {
    reloadOnControllerChange = false;
    reloadPage();
    return;
  }
  window.setTimeout(() => {
    if (!reloadOnControllerChange) return;
    reloadOnControllerChange = false;
    reloadPage();
  }, 2500);
}

export function dismissUpdate(): void {
  setUpdateReady(false);
}

/** Register the service worker in production and keep checking for a newer copy. */
export function startAppUpdate(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  if (!("serviceWorker" in navigator)) return;
  if (process.env.NODE_ENV !== "production") return;

  const onControllerChange = () => {
    if (!reloadOnControllerChange) return;
    reloadOnControllerChange = false;
    reloadPage();
  };
  navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
  cleanups.push(() => navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange));

  const checkForUpdate = () => {
    if (document.visibilityState !== "visible") return;
    if (typeof navigator.onLine === "boolean" && !navigator.onLine) return;
    void requestServiceWorkerUpdate();
  };

  const register = () => {
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((registration) => {
        registrationRef = registration;
        watchRegistration(registration);
        checkForUpdate();
      })
      .catch(() => undefined);
  };

  if (document.readyState === "complete") register();
  else {
    window.addEventListener("load", register, { once: true });
    cleanups.push(() => window.removeEventListener("load", register));
  }

  document.addEventListener("visibilitychange", checkForUpdate);
  window.addEventListener("pageshow", checkForUpdate);
  window.addEventListener("online", checkForUpdate);
  window.addEventListener("focus", checkForUpdate);
  const timer = window.setInterval(checkForUpdate, 60_000);
  cleanups.push(() => {
    document.removeEventListener("visibilitychange", checkForUpdate);
    window.removeEventListener("pageshow", checkForUpdate);
    window.removeEventListener("online", checkForUpdate);
    window.removeEventListener("focus", checkForUpdate);
    window.clearInterval(timer);
  });
}

export function resetAppUpdateForTests(): void {
  cleanups.forEach((cleanup) => cleanup());
  cleanups = [];
  started = false;
  updateReady = false;
  waitingWorker = null;
  registrationRef = null;
  reloadOnControllerChange = false;
  listeners.clear();
}
