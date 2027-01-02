import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const pub = (...parts: string[]) => path.join(root, "public", ...parts);

function pngSize(file: string): { width: number; height: number } {
  const buf = readFileSync(file);
  expect(buf.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

describe("PWA manifest", () => {
  const manifest = JSON.parse(readFileSync(pub("manifest.webmanifest"), "utf8"));

  it("has installable app metadata", () => {
    expect(manifest.name).toBe("Sketchnote Library");
    expect(manifest.short_name).toBeTruthy();
    expect(manifest.start_url).toBe("/");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it("lists 192 and 512 icons, including maskable ones, and the files exist at the right size", () => {
    const icons: { src: string; sizes: string; purpose?: string }[] = manifest.icons;
    for (const [sizes, purpose] of [
      ["192x192", "any"],
      ["512x512", "any"],
      ["192x192", "maskable"],
      ["512x512", "maskable"],
    ]) {
      const icon = icons.find((i) => i.sizes === sizes && (i.purpose ?? "any") === purpose);
      expect(icon, `${sizes} ${purpose}`).toBeTruthy();
      const [w, h] = sizes.split("x").map(Number);
      expect(pngSize(pub(icon!.src))).toEqual({ width: w, height: h });
    }
  });

  it("ships a 180x180 apple touch icon", () => {
    expect(pngSize(pub("icons/apple-touch-icon.png"))).toEqual({ width: 180, height: 180 });
  });
});

describe("service worker", () => {
  const sw = readFileSync(pub("sw.js"), "utf8");

  it("precaches the shell, manifest, icons and pdf.js worker", () => {
    for (const url of ["/", "/offline.html", "/manifest.webmanifest", "/icons/icon-192.png", "/pdfjs/pdf.worker.min.mjs", "/pdfjs/pdf-polyfills.mjs", "/pdfjs/pdf.worker.impl.min.mjs", "/fonts/PatrickHand-Regular.ttf"]) {
      expect(sw).toContain(`"${url}"`);
    }
    expect(existsSync(pub("offline.html"))).toBe(true);
    expect(existsSync(pub("fonts/PatrickHand-Regular.ttf"))).toBe(true);
    expect(existsSync(pub("fonts/OFL.txt"))).toBe(true);
  });

  it("precaches the viewer, Icon Palette, Cheat-sheets, Practice, and Generate for offline use", () => {
    expect(sw).toContain('precachePage(cache, "/view")');
    expect(sw).toContain('precachePage(cache, "/palette")');
    expect(sw).toContain('precachePage(cache, "/cheatsheet")');
    expect(sw).toContain('precachePage(cache, "/practice")');
    expect(sw).toContain('precachePage(cache, "/generate")');
    expect(sw).toContain('precachePage(cache, "/generate/help")');
    expect(sw).toContain('url.pathname === "/generate/help"');
    expect(sw).toContain('url.pathname === "/palette"');
    expect(sw).toContain('url.pathname === "/cheatsheet"');
    expect(sw).toContain('url.pathname === "/practice"');
    expect(sw).toContain('url.pathname === "/generate"');
    expect(sw).toContain('path.startsWith("/ocr/")');
    expect(sw).toContain('type.includes("text/html")');
  });

  it("only handles GET requests and skips API paths", () => {
    expect(sw).toContain('request.method !== "GET"');
    expect(sw).toContain('url.pathname.startsWith("/api/")');
  });

  it("never caches the live build-info file or the service worker script", () => {
    expect(sw).toContain('const VERSION_PATH = "/version.json"');
    expect(sw).toContain("url.pathname === VERSION_PATH");
    expect(sw).toContain('url.pathname === "/sw.js"');
  });

  it("fetches unhashed pdf.js files from the network first so updates are not stuck", () => {
    expect(sw).toContain("function networkFirstStatic");
    expect(sw).toContain('path.startsWith("/pdfjs/")');
    expect(sw).toContain("isFreshStaticAsset");
    expect(sw).toContain('cache: "no-store"');
  });

  it("can activate a waiting worker and drop stale caches when the user taps Reload", () => {
    expect(sw).toContain('type === "SKIP_WAITING"');
    expect(sw).toContain('type === "CLEAR_CACHES"');
    expect(sw).toContain("self.skipWaiting()");
    expect(sw).toContain('const VERSION = "v15"');
    expect(sw).toContain("self.clients.claim()");
    expect(sw).toContain("self.clients.claim()");
  });

  it("is registered by the app and linked from the layout with iOS meta tags", () => {
    const register = readFileSync(path.join(root, "src/components/service-worker-register.tsx"), "utf8");
    const updater = readFileSync(path.join(root, "src/lib/app-update.ts"), "utf8");
    expect(register).toContain("startAppUpdate");
    expect(updater).toContain('register("/sw.js"');
    expect(updater).toContain('updateViaCache: "none"');
    const layout = readFileSync(path.join(root, "src/app/layout.tsx"), "utf8");
    expect(layout).toContain('manifest: "/manifest.webmanifest"');
    expect(layout).toContain("apple-mobile-web-app-capable");
    expect(layout).toContain("apple-touch-icon.png");
  });
});

describe("version endpoint headers", () => {
  it("asks the browser not to cache version.json or the pdf.js worker files", () => {
    const config = readFileSync(path.join(root, "next.config.ts"), "utf8");
    expect(config).toContain('source: "/version.json"');
    expect(config).toContain("no-cache, no-store, must-revalidate");
    expect(config).toContain('source: "/pdfjs/:path*"');
  });

  it("sets a Content-Security-Policy that keeps Azure hosts off the browser", () => {
    const config = readFileSync(path.join(root, "next.config.ts"), "utf8");
    const policy = readFileSync(path.join(root, "src/lib/content-security-policy.ts"), "utf8");
    expect(config).toContain("Content-Security-Policy");
    expect(config).toContain("CONTENT_SECURITY_POLICY");
    expect(policy).toContain("connect-src 'self'");
    expect(policy).toContain("https://graph.microsoft.com");
    expect(policy).toContain("https://login.microsoftonline.com");
    expect(policy).toContain("https://*.sharepoint.com");
    expect(policy).toContain("https://*.files.1drv.com");
    expect(policy).not.toContain("openai.azure.com");
  });
});
