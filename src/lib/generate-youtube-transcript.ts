/**
 * Best-effort public YouTube caption fetch for Azure Generate.
 * Uses YouTube's public watch page and player endpoint only. No proxies,
 * signed-in cookies, or paid caption services. On any failure the page asks
 * Paul to paste the transcript or use Gemini handoff.
 */
import { canonicalYouTubeUrl, isYouTubeVideoId, parseYouTubeVideoId } from "./generate-youtube";
import { YOUTUBE_TRANSCRIPT_MISSING_MESSAGE } from "./generate-messages";

export { YOUTUBE_TRANSCRIPT_MISSING_MESSAGE };

export type YoutubeTranscriptReason = "ok" | "bad_url" | "blocked" | "no_captions" | "parse_error" | "network";

export interface YoutubeTranscriptSuccess {
  ok: true;
  videoId: string;
  title: string;
  transcript: string;
  reason: "ok";
}

export interface YoutubeTranscriptFailure {
  ok: false;
  error: string;
  reason: YoutubeTranscriptReason;
}

export type YoutubeFetch = typeof fetch;

export interface CaptionTrack {
  baseUrl: string;
  languageCode: string;
  kind: string;
}

const YOUTUBE_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.9",
  Accept: "text/html,application/json",
  Cookie: "CONSENT=YES+1",
};

function decodeXml(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
}

function cleanCaptionLine(text: string): string {
  return decodeXml(text)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseTimedTextXml(xml: string): string {
  const lines: string[] = [];
  const patterns = [/<text\b[^>]*>([\s\S]*?)<\/text>/gi, /<p\b[^>]*>([\s\S]*?)<\/p>/gi];
  for (const re of patterns) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(xml))) {
      const line = cleanCaptionLine(match[1] ?? "");
      if (line) lines.push(line);
    }
    if (lines.length > 0) break;
  }
  return lines.join("\n").trim();
}

export function parseTimedTextJson(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as { events?: Array<{ segs?: Array<{ utf8?: string }> }> };
    if (!Array.isArray(parsed.events)) return "";
    const lines: string[] = [];
    for (const event of parsed.events) {
      const line = (event.segs ?? [])
        .map((seg) => seg.utf8 ?? "")
        .join("")
        .replace(/\s+/g, " ")
        .trim();
      if (line) lines.push(line);
    }
    return lines.join("\n").trim();
  } catch {
    return "";
  }
}

export function parseCaptionPayload(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("{")) return parseTimedTextJson(trimmed);
  return parseTimedTextXml(trimmed);
}

function extractJsonObject(html: string, marker: string): unknown {
  const start = html.indexOf(marker);
  if (start < 0) return null;
  const brace = html.indexOf("{", start);
  if (brace < 0) return null;
  let depth = 0;
  let end = -1;
  for (let i = brace; i < html.length; i++) {
    const ch = html[i];
    if (ch === "{") depth++;
    if (ch === "}") {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  if (end < 0) return null;
  try {
    return JSON.parse(html.slice(brace, end + 1)) as unknown;
  } catch {
    return null;
  }
}

function tracksFromPlayer(parsed: unknown): CaptionTrack[] {
  if (!parsed || typeof parsed !== "object") return [];
  const captions = (parsed as { captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: unknown } } }).captions;
  const tracks = captions?.playerCaptionsTracklistRenderer?.captionTracks;
  if (!Array.isArray(tracks)) return [];
  return tracks
    .filter((track): track is { baseUrl: string; languageCode?: string; kind?: string } => {
      return Boolean(track) && typeof track === "object" && typeof (track as { baseUrl?: unknown }).baseUrl === "string";
    })
    .filter((track) => track.baseUrl.startsWith("https://"))
    .map((track) => ({
      baseUrl: track.baseUrl,
      languageCode: track.languageCode ?? "",
      kind: track.kind ?? "",
    }));
}

export function parseCaptionTracks(html: string): CaptionTrack[] {
  return tracksFromPlayer(extractJsonObject(html, "ytInitialPlayerResponse"));
}

export function looksBlocked(status: number, body: string): boolean {
  if (status === 429 || status === 403) return true;
  return /Sign in to confirm|not a bot|unusual traffic|automated queries|consent\.youtube\.com|LOGIN_REQUIRED/i.test(body);
}

function allowedCaptionUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    const host = url.hostname.replace(/^www\./, "").toLowerCase();
    if (url.protocol !== "https:") return null;
    if (host === "youtube.com" || host === "m.youtube.com" || host.endsWith(".youtube.com")) return url.toString();
    return null;
  } catch {
    return null;
  }
}

/** Prefer a manual English track, then English auto-captions, then any other language. */
export function orderCaptionTracks(tracks: CaptionTrack[]): CaptionTrack[] {
  const score = (track: CaptionTrack) => {
    const english = track.languageCode.toLowerCase().startsWith("en");
    const automatic = track.kind.toLowerCase() === "asr";
    if (english && !automatic) return 0;
    if (english && automatic) return 1;
    if (!automatic) return 2;
    return 3;
  };
  return [...tracks].sort((a, b) => score(a) - score(b));
}

function captionUrlWithFormat(raw: string, format: string): string | null {
  const allowed = allowedCaptionUrl(raw);
  if (!allowed) return null;
  const url = new URL(allowed);
  url.searchParams.set("fmt", format);
  return url.toString();
}

async function readTitle(videoId: string, fetchImpl: YoutubeFetch): Promise<string> {
  try {
    const url = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalYouTubeUrl(videoId))}&format=json`;
    const res = await fetchImpl(url, { method: "GET", headers: YOUTUBE_HEADERS });
    if (!res.ok) return "";
    const payload = (await res.json()) as { title?: unknown };
    return typeof payload.title === "string" ? payload.title.trim().slice(0, 160) : "";
  } catch {
    return "";
  }
}

async function readCaptionTracksFromPlayer(videoId: string, fetchImpl: YoutubeFetch): Promise<{
  tracks: CaptionTrack[];
  blocked: boolean;
}> {
  try {
    const res = await fetchImpl("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
      method: "POST",
      headers: { ...YOUTUBE_HEADERS, "Content-Type": "application/json" },
      body: JSON.stringify({
        context: { client: { clientName: "WEB", clientVersion: "2.20241201.00.00", hl: "en", gl: "GB" } },
        videoId,
      }),
    });
    const text = await res.text();
    if (looksBlocked(res.status, text)) return { tracks: [], blocked: true };
    if (!res.ok) return { tracks: [], blocked: false };
    try {
      return { tracks: tracksFromPlayer(JSON.parse(text) as unknown), blocked: false };
    } catch {
      return { tracks: [], blocked: looksBlocked(res.status, text) };
    }
  } catch {
    return { tracks: [], blocked: false };
  }
}

async function downloadTrack(track: CaptionTrack, fetchImpl: YoutubeFetch): Promise<string> {
  const urls = [allowedCaptionUrl(track.baseUrl), captionUrlWithFormat(track.baseUrl, "json3")].filter(
    (url): url is string => Boolean(url),
  );
  for (const url of urls) {
    const res = await fetchImpl(url, { method: "GET", headers: YOUTUBE_HEADERS });
    if (!res.ok) continue;
    const transcript = parseCaptionPayload(await res.text());
    if (transcript) return transcript;
  }
  return "";
}

function fail(reason: YoutubeTranscriptReason): YoutubeTranscriptFailure {
  return { ok: false, error: YOUTUBE_TRANSCRIPT_MISSING_MESSAGE, reason };
}

export async function fetchPublicYoutubeTranscript(
  input: string,
  fetchImpl: YoutubeFetch = fetch,
): Promise<YoutubeTranscriptSuccess | YoutubeTranscriptFailure> {
  const videoId = parseYouTubeVideoId(input);
  if (!videoId || !isYouTubeVideoId(videoId)) {
    return { ok: false, error: "That does not look like a YouTube link. Paste a full watch or share address.", reason: "bad_url" };
  }
  try {
    const watch = await fetchImpl(`${canonicalYouTubeUrl(videoId)}&hl=en`, {
      method: "GET",
      headers: YOUTUBE_HEADERS,
    });
    const html = await watch.text();
    const watchBlocked = looksBlocked(watch.status, html);
    let tracks = watch.ok && !watchBlocked ? parseCaptionTracks(html) : [];
    let blocked = watchBlocked || !watch.ok;
    if (tracks.length === 0) {
      const player = await readCaptionTracksFromPlayer(videoId, fetchImpl);
      tracks = player.tracks;
      blocked = blocked || player.blocked;
    }
    if (tracks.length === 0) return fail(blocked ? "blocked" : html.includes("ytInitialPlayerResponse") ? "no_captions" : "parse_error");
    for (const track of orderCaptionTracks(tracks)) {
      const transcript = await downloadTrack(track, fetchImpl);
      if (transcript) {
        const title = await readTitle(videoId, fetchImpl);
        return { ok: true, videoId, title, transcript, reason: "ok" };
      }
    }
    return fail(blocked ? "blocked" : "no_captions");
  } catch {
    return fail("network");
  }
}
