/**
 * Best-effort public YouTube caption fetch for Azure Generate.
 * No proxies, cookies, or unofficial bypasses. On any failure the page asks
 * Paul to paste the transcript or use Gemini handoff.
 */
import { canonicalYouTubeUrl, isYouTubeVideoId, parseYouTubeVideoId } from "./generate-youtube";

export const YOUTUBE_TRANSCRIPT_MISSING_MESSAGE =
  "YouTube did not give this site the transcript. Paste the transcript instead, or use Summarise with Gemini.";

export interface YoutubeTranscriptSuccess {
  ok: true;
  videoId: string;
  title: string;
  transcript: string;
}

export interface YoutubeTranscriptFailure {
  ok: false;
  error: string;
}

export type YoutubeFetch = typeof fetch;

function decodeXml(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
}

export function parseTimedTextXml(xml: string): string {
  const lines: string[] = [];
  const re = /<text\b[^>]*>([\s\S]*?)<\/text>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml))) {
    const line = decodeXml(match[1] ?? "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (line) lines.push(line);
  }
  return lines.join("\n").trim();
}

export function parseCaptionTracks(html: string): Array<{ baseUrl: string; languageCode: string }> {
  const marker = "ytInitialPlayerResponse";
  const start = html.indexOf(marker);
  if (start < 0) return [];
  const brace = html.indexOf("{", start);
  if (brace < 0) return [];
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
  if (end < 0) return [];
  try {
    const parsed = JSON.parse(html.slice(brace, end + 1)) as {
      captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: Array<{ baseUrl?: string; languageCode?: string }> } };
    };
    const tracks = parsed.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
    return tracks
      .filter((track) => typeof track.baseUrl === "string" && track.baseUrl.startsWith("https://"))
      .map((track) => ({ baseUrl: track.baseUrl as string, languageCode: track.languageCode ?? "" }));
  } catch {
    return [];
  }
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

function pickTrack(tracks: Array<{ baseUrl: string; languageCode: string }>): string | null {
  const english = tracks.find((track) => track.languageCode.toLowerCase().startsWith("en"));
  const chosen = english ?? tracks[0];
  return chosen ? allowedCaptionUrl(chosen.baseUrl) : null;
}

async function readTitle(videoId: string, fetchImpl: YoutubeFetch): Promise<string> {
  try {
    const url = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalYouTubeUrl(videoId))}&format=json`;
    const res = await fetchImpl(url, { method: "GET" });
    if (!res.ok) return "";
    const payload = (await res.json()) as { title?: unknown };
    return typeof payload.title === "string" ? payload.title.trim().slice(0, 160) : "";
  } catch {
    return "";
  }
}

export async function fetchPublicYoutubeTranscript(
  input: string,
  fetchImpl: YoutubeFetch = fetch,
): Promise<YoutubeTranscriptSuccess | YoutubeTranscriptFailure> {
  const videoId = parseYouTubeVideoId(input);
  if (!videoId || !isYouTubeVideoId(videoId)) {
    return { ok: false, error: "That does not look like a YouTube link. Paste a full watch or share address." };
  }
  try {
    const watch = await fetchImpl(canonicalYouTubeUrl(videoId), {
      method: "GET",
      headers: { Accept: "text/html" },
    });
    if (!watch.ok) return { ok: false, error: YOUTUBE_TRANSCRIPT_MISSING_MESSAGE };
    const html = await watch.text();
    const captionUrl = pickTrack(parseCaptionTracks(html));
    if (!captionUrl) return { ok: false, error: YOUTUBE_TRANSCRIPT_MISSING_MESSAGE };
    const captions = await fetchImpl(captionUrl, { method: "GET" });
    if (!captions.ok) return { ok: false, error: YOUTUBE_TRANSCRIPT_MISSING_MESSAGE };
    const transcript = parseTimedTextXml(await captions.text());
    if (!transcript) return { ok: false, error: YOUTUBE_TRANSCRIPT_MISSING_MESSAGE };
    const title = await readTitle(videoId, fetchImpl);
    return { ok: true, videoId, title, transcript };
  } catch {
    return { ok: false, error: YOUTUBE_TRANSCRIPT_MISSING_MESSAGE };
  }
}
