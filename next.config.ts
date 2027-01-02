import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";
import { CONTENT_SECURITY_POLICY } from "./src/lib/content-security-policy";

type BuildInfo = {
  name: string;
  version: string;
  builtAt: string;
  commit: string;
};

function loadBuildInfo(): BuildInfo {
  const file = path.join(process.cwd(), ".build-info.json");
  try {
    if (existsSync(file)) {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<BuildInfo>;
      if (parsed.name && parsed.version && parsed.builtAt && parsed.commit) {
        return {
          name: parsed.name,
          version: parsed.version,
          builtAt: parsed.builtAt,
          commit: parsed.commit,
        };
      }
    }
  } catch {
    // Fall through to a development stamp when the build script has not run yet.
  }
  return {
    name: "Sketchnote Library",
    version: "1.1.14",
    builtAt: "",
    commit: "dev",
  };
}

const buildInfo = loadBuildInfo();

const cspHeader = { key: "Content-Security-Policy", value: CONTENT_SECURITY_POLICY };

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_APP_NAME: buildInfo.name,
    NEXT_PUBLIC_APP_VERSION: buildInfo.version,
    NEXT_PUBLIC_APP_BUILT_AT: buildInfo.builtAt,
    NEXT_PUBLIC_APP_COMMIT: buildInfo.commit,
  },
  async headers() {
    return [
      {
        // Always revalidate the service worker so updates reach installed apps promptly.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        // The live build stamp must never be stored by the browser or a CDN.
        source: "/version.json",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Type", value: "application/json; charset=utf-8" },
        ],
      },
      {
        // pdf.js worker files keep the same names across deploys, so they must revalidate.
        source: "/pdfjs/:path*",
        headers: [{ key: "Cache-Control", value: "no-cache, must-revalidate" }],
      },
      {
        source: "/manifest.webmanifest",
        headers: [{ key: "Content-Type", value: "application/manifest+json" }],
      },
      {
        // Next.js does not treat "/" as matched by "/:path*", so both sources share one policy.
        source: "/",
        headers: [cspHeader],
      },
      {
        source: "/:path*",
        headers: [cspHeader],
      },
    ];
  },
};

export default nextConfig;
