export type BuildInfo = {
  name: string;
  version: string;
  builtAt: string;
  commit: string;
};

export const APP_NAME = "Sketchnote Library";
export const VERSION_JSON_PATH = "/version.json";

function definedString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value : fallback;
}

/** Values stamped into the client bundle at build time. */
export function runningBuildInfo(): BuildInfo {
  return {
    name: definedString(process.env.NEXT_PUBLIC_APP_NAME, APP_NAME),
    version: definedString(process.env.NEXT_PUBLIC_APP_VERSION, "0.0.0"),
    builtAt: definedString(process.env.NEXT_PUBLIC_APP_BUILT_AT, ""),
    commit: definedString(process.env.NEXT_PUBLIC_APP_COMMIT, "dev"),
  };
}

/** Format the build timestamp in the device's local time unless a time zone is given. */
export function formatBuildDateTime(
  iso: string,
  options: { locale?: string; timeZone?: string } = {},
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return new Intl.DateTimeFormat(options.locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    ...(options.timeZone ? { timeZone: options.timeZone } : {}),
  }).format(date);
}

export function parseBuildInfo(value: unknown): BuildInfo | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (
    typeof record.name !== "string" ||
    typeof record.version !== "string" ||
    typeof record.builtAt !== "string" ||
    typeof record.commit !== "string"
  ) {
    return null;
  }
  if (!record.name.trim() || !record.version.trim() || !record.commit.trim()) return null;
  return {
    name: record.name,
    version: record.version,
    builtAt: record.builtAt,
    commit: record.commit,
  };
}

export function buildsDiffer(running: BuildInfo, live: BuildInfo): boolean {
  return running.commit !== live.commit || running.version !== live.version || running.builtAt !== live.builtAt;
}

/** True when the live build is a later publish than the copy running on this device. */
export function isRunningBuildOlder(running: BuildInfo, live: BuildInfo): boolean {
  if (!buildsDiffer(running, live)) return false;
  const runningTime = Date.parse(running.builtAt);
  const liveTime = Date.parse(live.builtAt);
  if (Number.isFinite(runningTime) && Number.isFinite(liveTime) && liveTime !== runningTime) {
    return liveTime > runningTime;
  }
  return live.commit !== running.commit || live.version !== running.version;
}

export function versionJsonUrl(): string {
  return VERSION_JSON_PATH;
}

export async function fetchLiveBuildInfo(
  fetchImpl: typeof fetch = fetch,
  url = versionJsonUrl(),
): Promise<BuildInfo | null> {
  const bust = `${url}${url.includes("?") ? "&" : "?"}t=${Date.now()}`;
  const response = await fetchImpl(bust, { cache: "no-store" });
  if (!response.ok) return null;
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("text/html")) return null;
  try {
    return parseBuildInfo(await response.json());
  } catch {
    return null;
  }
}
