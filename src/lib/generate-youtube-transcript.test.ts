import { describe, expect, it } from "vitest";
import {
  fetchPublicYoutubeTranscript,
  orderCaptionTracks,
  parseCaptionPayload,
  parseCaptionTracks,
  parseTimedTextXml,
  YOUTUBE_TRANSCRIPT_MISSING_MESSAGE,
} from "./generate-youtube-transcript";

const player = {
  captions: {
    playerCaptionsTracklistRenderer: {
      captionTracks: [{ baseUrl: "https://www.youtube.com/api/timedtext?v=dQw4w9wgGcQ&lang=en", languageCode: "en" }],
    },
  },
};

describe("YouTube transcript helpers", () => {
  it("reads caption tracks from the public watch page payload", () => {
    const html = `var ytInitialPlayerResponse = ${JSON.stringify(player)};`;
    expect(parseCaptionTracks(html)[0]?.languageCode).toBe("en");
  });

  it("turns timed text XML into plain lines", () => {
    const xml = `<transcript><text start="0" dur="1">Hello &amp; welcome</text><text start="1" dur="1">Paper first</text></transcript>`;
    expect(parseTimedTextXml(xml)).toBe("Hello & welcome\nPaper first");
  });

  it("returns a transcript from a fake public caption fetch", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/oembed")) {
        return new Response(JSON.stringify({ title: "Paper talk" }), { status: 200 });
      }
      if (url.includes("/api/timedtext")) {
        return new Response(`<transcript><text start="0">Draw on paper</text></transcript>`, { status: 200 });
      }
      return new Response(`ytInitialPlayerResponse = ${JSON.stringify(player)};`, { status: 200 });
    };
    const result = await fetchPublicYoutubeTranscript("https://www.youtube.com/watch?v=dQw4w9wgGcQ", fetchImpl);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.title).toBe("Paper talk");
      expect(result.transcript).toContain("Draw on paper");
    }
  });

  it("asks for a paste or Gemini when captions are missing", async () => {
    const fetchImpl: typeof fetch = async () => new Response("<html>no captions</html>", { status: 200 });
    const result = await fetchPublicYoutubeTranscript("dQw4w9wgGcQ", fetchImpl);
    expect(result).toEqual({ ok: false, error: YOUTUBE_TRANSCRIPT_MISSING_MESSAGE, reason: "parse_error" });
  });

  it("reads json3 captions and prefers English auto-captions over another language", () => {
    expect(parseCaptionPayload(JSON.stringify({ events: [{ segs: [{ utf8: "Draw on paper" }] }] }))).toBe("Draw on paper");
    const ordered = orderCaptionTracks([
      { baseUrl: "https://www.youtube.com/api/timedtext?lang=fr", languageCode: "fr", kind: "" },
      { baseUrl: "https://www.youtube.com/api/timedtext?lang=en&kind=asr", languageCode: "en", kind: "asr" },
    ]);
    expect(ordered[0]?.languageCode).toBe("en");
    expect(ordered[0]?.kind).toBe("asr");
  });

  it("uses the public player endpoint when the watch page is blocked", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/oembed")) return new Response(JSON.stringify({ title: "Paper talk" }), { status: 200 });
      if (url.includes("youtubei/v1/player")) {
        return new Response(JSON.stringify(player), { status: 200 });
      }
      if (url.includes("/api/timedtext")) {
        return new Response(JSON.stringify({ events: [{ segs: [{ utf8: "Scan the page" }] }] }), { status: 200 });
      }
      return new Response("Sign in to confirm you’re not a bot", { status: 200 });
    };
    const result = await fetchPublicYoutubeTranscript("https://www.youtube.com/watch?v=dQw4w9wgGcQ", fetchImpl);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.transcript).toContain("Scan the page");
  });

  it("reports blocked when YouTube asks the server to sign in", async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response(JSON.stringify({ playabilityStatus: { status: "LOGIN_REQUIRED", reason: "Sign in to confirm you’re not a bot" } }), {
        status: 200,
      });
    const result = await fetchPublicYoutubeTranscript("dQw4w9wgGcQ", fetchImpl);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("blocked");
  });
});
