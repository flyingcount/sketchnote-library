// Writes the public build stamp used by the About dialog and the never-cached
// version.json file. The running app compares its bundled stamp with the live
// file so an installed iPad copy can tell that a newer deploy is available.
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const APP_NAME = "Sketchnote Library";

const COMMIT_RE = /^[0-9a-f]{7,40}$/i;

export function shortCommit(sha) {
  return sha.trim().slice(0, 7).toLowerCase();
}

function defaultGitShortHead() {
  return execSync("git rev-parse --short HEAD", {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
}

/**
 * Resolve a public short commit. Never reads secrets or unrelated environment values.
 * @param {Record<string, string | undefined>} [env]
 * @param {() => string} [gitShortHead]
 */
export function resolveGitCommit(env = process.env, gitShortHead = defaultGitShortHead) {
  const vercel = env.VERCEL_GIT_COMMIT_SHA?.trim() ?? "";
  if (COMMIT_RE.test(vercel)) return shortCommit(vercel);
  try {
    const sha = gitShortHead().trim();
    if (COMMIT_RE.test(sha)) return shortCommit(sha);
  } catch {
    // Git is unavailable in some build environments.
  }
  return "dev";
}

export function readPackageVersion(cwd = process.cwd()) {
  const raw = readFileSync(path.join(cwd, "package.json"), "utf8");
  const pkg = JSON.parse(raw);
  return typeof pkg.version === "string" && pkg.version.trim() ? pkg.version.trim() : "0.0.0";
}

export function createBuildInfo(now = new Date(), cwd = process.cwd()) {
  return {
    name: APP_NAME,
    version: readPackageVersion(cwd),
    builtAt: now.toISOString(),
    commit: resolveGitCommit(),
  };
}

export function buildInfoJson(info) {
  return `${JSON.stringify(
    {
      name: info.name,
      version: info.version,
      builtAt: info.builtAt,
      commit: info.commit,
    },
    null,
    2,
  )}\n`;
}

export function writeBuildInfo(cwd = process.cwd(), now = new Date()) {
  const info = createBuildInfo(now, cwd);
  const json = buildInfoJson(info);
  writeFileSync(path.join(cwd, "public", "version.json"), json);
  writeFileSync(path.join(cwd, ".build-info.json"), json);
  return info;
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (invokedDirectly) {
  const info = writeBuildInfo();
  console.log(`Wrote version.json for ${info.name} ${info.version} (${info.commit})`);
}
