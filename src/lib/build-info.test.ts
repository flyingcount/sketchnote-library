import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildsDiffer,
  fetchLiveBuildInfo,
  formatBuildDateTime,
  isRunningBuildOlder,
  parseBuildInfo,
  runningBuildInfo,
  versionJsonUrl,
  type BuildInfo,
} from "./build-info";
import { createBuildInfo, resolveGitCommit, shortCommit, writeBuildInfo } from "../../scripts/write-build-info.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { version: string };

const older: BuildInfo = {
  name: "Sketchnote Library",
  version: "0.1.0",
  builtAt: "2026-12-27T10:00:00.000Z",
  commit: "aaaaaaa",
};

const newer: BuildInfo = {
  name: "Sketchnote Library",
  version: "1.0.0",
  builtAt: "2026-12-28T12:00:00.000Z",
  commit: "bbbbbbb",
};

describe("formatBuildDateTime", () => {
  it("formats the build timestamp in the requested time zone", () => {
    expect(formatBuildDateTime("2026-12-28T15:04:00.000Z", { locale: "en-GB", timeZone: "UTC" })).toBe(
      "28 Dec 2026, 15:04",
    );
    expect(formatBuildDateTime("2026-12-28T15:04:00.000Z", { locale: "en-US", timeZone: "America/New_York" })).toBe(
      "Dec 28, 2026, 10:04 AM",
    );
  });

  it("returns Unknown for an unreadable timestamp", () => {
    expect(formatBuildDateTime("not-a-date")).toBe("Unknown");
  });
});

describe("runningBuildInfo", () => {
  it("reads the stamped version and never includes secrets", () => {
    const info = runningBuildInfo();
    expect(info.name).toBe("Sketchnote Library");
    expect(info.version === pkg.version || info.version === "0.0.0" || info.version === "1.1.12").toBe(true);
    expect(info.commit === "dev" || /^[0-9a-f]{7}$/.test(info.commit)).toBe(true);
    const blob = JSON.stringify(info);
    expect(blob).not.toMatch(/sk_|whsec_|DATABASE_URL|API_KEY|password/i);
    expect(Object.keys(info).sort()).toEqual(["builtAt", "commit", "name", "version"]);
  });
});

describe("parseBuildInfo and comparison", () => {
  it("accepts a complete build-info object and rejects HTML or incomplete data", () => {
    expect(parseBuildInfo(newer)).toEqual(newer);
    expect(parseBuildInfo({ name: "Sketchnote Library" })).toBeNull();
    expect(parseBuildInfo("<html></html>")).toBeNull();
  });

  it("treats a later live timestamp as a newer published build", () => {
    expect(buildsDiffer(older, newer)).toBe(true);
    expect(isRunningBuildOlder(older, newer)).toBe(true);
    expect(isRunningBuildOlder(newer, older)).toBe(false);
    expect(isRunningBuildOlder(newer, newer)).toBe(false);
  });
});

describe("versionJsonUrl", () => {
  it("points at the never-cached root file", () => {
    expect(versionJsonUrl()).toBe("/version.json");
  });
});

describe("fetchLiveBuildInfo", () => {
  it("reads JSON and ignores an HTML fallback", async () => {
    const jsonFetch: typeof fetch = async () =>
      new Response(JSON.stringify(newer), { status: 200, headers: { "Content-Type": "application/json" } });
    await expect(fetchLiveBuildInfo(jsonFetch, "/version.json")).resolves.toEqual(newer);

    const htmlFetch: typeof fetch = async () =>
      new Response("<!doctype html>", { status: 200, headers: { "Content-Type": "text/html" } });
    await expect(fetchLiveBuildInfo(htmlFetch, "/version.json")).resolves.toBeNull();
  });
});

describe("resolveGitCommit", () => {
  it("prefers the Vercel commit SHA and shortens it", () => {
    expect(
      resolveGitCommit({ VERCEL_GIT_COMMIT_SHA: "A4433582C624A65D757C5EB6AA6236DDDBAC3E7F" }, () => "fffffff"),
    ).toBe("a443358");
  });

  it("falls back to git, then to dev", () => {
    expect(resolveGitCommit({}, () => "dc5057b")).toBe("dc5057b");
    expect(
      resolveGitCommit({}, () => {
        throw new Error("no git");
      }),
    ).toBe("dev");
  });

  it("ignores a Vercel value that is not a commit hash", () => {
    expect(resolveGitCommit({ VERCEL_GIT_COMMIT_SHA: "not-a-sha" }, () => "abc1234")).toBe("abc1234");
  });

  it("shortens a long hash to seven characters", () => {
    expect(shortCommit("a4433582c624a65d757c5eb6aa6236dddbac3e7f")).toBe("a443358");
  });
});

describe("createBuildInfo", () => {
  it("uses the package.json version and only public fields", () => {
    const info = createBuildInfo(new Date("2026-12-28T15:04:00.000Z"), root);
    expect(info.version).toBe(pkg.version);
    expect(info.name).toBe("Sketchnote Library");
    expect(JSON.stringify(info)).not.toMatch(/SECRET|PASSWORD|TOKEN|DATABASE_URL/i);
  });

  it("writes a public version.json stamp", () => {
    const info = writeBuildInfo(root, new Date("2026-12-29T00:00:00.000Z"));
    const written = JSON.parse(readFileSync(path.join(root, "public", "version.json"), "utf8")) as BuildInfo;
    expect(written).toEqual(info);
    expect(written.version).toBe(pkg.version);
  });
});
