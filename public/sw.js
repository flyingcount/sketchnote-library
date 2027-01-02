/* Sketchnote Library service worker.
 *
 * Sketchnotes themselves live in IndexedDB, so the app works offline once its shell is
 * cached. This worker:
 * - precaches the app shell, viewer, Icon Palette, Cheat-sheets, Practice, Generate, manifest, icons, offline
 *   page and the pdf.js worker;
 * - serves pages network-first, falling back to the cached page, then /offline.html;
 * - caches hashed Next.js scripts and styles as they load;
 * - fetches unhashed pdf.js and OCR files from the network first, then falls back to cache;
 * - never caches /version.json or /sw.js, so an installed app can see a newer deploy;
 * - ignores non-GET requests and anything cross-origin, and never caches /api/ requests.
 */

const VERSION = "v16";
const STATIC_CACHE = "skl-static-" + VERSION;
const PAGE_CACHE = "skl-pages-" + VERSION;
const OFFLINE_PAGE = "/offline.html";
const VERSION_PATH = "/version.json";

const PRECACHE = [
  "/",
  OFFLINE_PAGE,
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
  "/pdfjs/pdf.worker.min.mjs",
  "/pdfjs/pdf-polyfills.mjs",
  "/pdfjs/pdf.worker.impl.min.mjs",
  "/fonts/PatrickHand-Regular.ttf",
];

// Fetch a page and also cache the scripts and styles it loads, so it can open offline
// even if it was never visited while online (for example the viewer, /view?id=...).
async function precachePage(cache, url) {
  try {
    const response = await fetch(new Request(url, { cache: "reload" }));
    if (!response.ok || response.redirected) return;
    await cache.put(url, response.clone());
    const html = await response.text();
    const assets = new Set();
    for (const match of html.matchAll(/(?:src|href)="(\/_next\/static\/[^"?]+)/g)) assets.add(match[1]);
    await Promise.all([...assets].map((asset) => cache.add(new Request(asset, { cache: "reload" })).catch(() => undefined)));
  } catch {
    // Offline during install: the page is cached the next time it is visited online.
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) =>
        Promise.all([
          ...PRECACHE.map((url) => cache.add(new Request(url, { cache: "reload" })).catch(() => undefined)),
          precachePage(cache, "/"),
          precachePage(cache, "/view"),
          precachePage(cache, "/palette"),
          precachePage(cache, "/cheatsheet"),
          precachePage(cache, "/practice"),
          precachePage(cache, "/generate"),
          precachePage(cache, "/generate/help"),
        ]),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith("skl-") && name !== STATIC_CACHE && name !== PAGE_CACHE)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  const type = event.data && event.data.type;
  if (type === "SKIP_WAITING") {
    event.waitUntil(self.skipWaiting());
    return;
  }
  if (type === "CLEAR_CACHES") {
    event.waitUntil(
      caches.keys().then((names) => Promise.all(names.filter((name) => name.startsWith("skl-")).map((name) => caches.delete(name)))),
    );
  }
});

function isHashedStaticAsset(url) {
  if (url.origin !== self.location.origin) return false;
  const path = url.pathname;
  return path.startsWith("/_next/static/") || path.startsWith("/icons/") || path === "/manifest.webmanifest" || path === OFFLINE_PAGE;
}

function isFreshStaticAsset(url) {
  if (url.origin !== self.location.origin) return false;
  const path = url.pathname;
  return path.startsWith("/pdfjs/") || path.startsWith("/ocr/");
}

function isCacheableStatic(request, response) {
  if (!response || !response.ok || response.redirected) return false;
  const type = (response.headers.get("content-type") || "").toLowerCase();
  // A stale HTML fallback must never be stored as the pdf.js worker or a script.
  if (type.includes("text/html")) return false;
  const path = new URL(request.url).pathname;
  if (path.endsWith(".mjs") || path.endsWith(".js")) {
    return type.includes("javascript") || type.includes("ecmascript") || type === "";
  }
  return true;
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  if (cached && isCacheableStatic(request, cached)) return cached;
  const response = await fetch(request);
  if (isCacheableStatic(request, response)) cache.put(request, response.clone()).catch(() => undefined);
  return response;
}

async function networkFirstStatic(request) {
  const cache = await caches.open(STATIC_CACHE);
  try {
    const response = await fetch(new Request(request, { cache: "no-store" }));
    if (isCacheableStatic(request, response)) cache.put(request, response.clone()).catch(() => undefined);
    return response;
  } catch (error) {
    const cached = (await cache.match(request)) || (await cache.match(request, { ignoreSearch: true }));
    if (cached && isCacheableStatic(request, cached)) return cached;
    throw error;
  }
}

async function pageNetworkFirst(request, url) {
  const cache = await caches.open(PAGE_CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok && !response.redirected && (response.headers.get("content-type") || "").includes("text/html")) {
      cache.put(request, response.clone()).catch(() => undefined);
      // Keep the library shell fresh for offline launches.
      if (new URL(request.url).pathname === "/") {
        const staticCache = await caches.open(STATIC_CACHE);
        staticCache.put("/", response.clone()).catch(() => undefined);
      }
    }
    return response;
  } catch (error) {
    let cached = await cache.match(request);
    if (!cached && url.pathname === "/cheatsheet") {
      cached = (await cache.match("/cheatsheet")) || (await (await caches.open(STATIC_CACHE)).match("/cheatsheet"));
    }
    if (!cached && url.pathname === "/practice") {
      // Practice is one page; icons are read from IndexedDB on the device.
      cached = (await cache.match("/practice")) || (await (await caches.open(STATIC_CACHE)).match("/practice"));
    }
    if (!cached && url.pathname === "/generate") {
      // Generate is one page; the in-progress draft is read from IndexedDB on the device.
      cached = (await cache.match("/generate")) || (await (await caches.open(STATIC_CACHE)).match("/generate"));
    }
    if (!cached && url.pathname === "/generate/help") {
      cached = (await cache.match("/generate/help")) || (await (await caches.open(STATIC_CACHE)).match("/generate/help"));
    }
    if (!cached && url.pathname === "/palette") {
      // The Icon Palette is one page; icons are read from IndexedDB on the device.
      cached = (await cache.match("/palette")) || (await (await caches.open(STATIC_CACHE)).match("/palette"));
    }
    if (!cached && url.pathname === "/view") {
      // Every sketchnote opens the same viewer page; the id is read on the device.
      cached = (await cache.match("/view")) || (await (await caches.open(STATIC_CACHE)).match("/view"));
    }
    if (!cached && url.pathname === "/") cached = await (await caches.open(STATIC_CACHE)).match("/");
    if (!cached) cached = await caches.match(OFFLINE_PAGE);
    if (cached) return cached;
    throw error;
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (url.protocol !== "https:" && url.protocol !== "http:") return;
  if (url.pathname.startsWith("/api/")) return;
  if (url.pathname === VERSION_PATH || url.pathname === "/sw.js") return;

  if (request.mode === "navigate") {
    event.respondWith(pageNetworkFirst(request, url));
    return;
  }
  if (isFreshStaticAsset(url)) {
    event.respondWith(networkFirstStatic(request));
    return;
  }
  if (isHashedStaticAsset(url)) {
    event.respondWith(cacheFirst(request));
  }
});
