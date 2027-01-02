import { afterEach, describe, expect, it, vi } from "vitest";
import {
  handleGenerateLock,
  handleGenerateOutline,
  handleGenerateStatus,
  handleGenerateUnlock,
  handleGenerateYoutubeTranscript,
} from "./generate-api";
import { UNLOCK_COOKIE_NAME } from "./generate-cookie";
import { AZURE_CHAR_LIMIT } from "./generate-azure-limits";
import { resetGenerateRateLimitForTests } from "./generate-rate-limit";
import {
  AZURE_SETUP_MISSING_MESSAGE,
  RATE_LIMIT_MESSAGE,
  TEXT_TOO_LONG_MESSAGE,
  UNLOCK_FIRST_MESSAGE,
  WRONG_PASSPHRASE_MESSAGE,
} from "./generate-messages";

const env = {
  SKETCHNOTE_AZURE_OPENAI_ENDPOINT: "https://sketchnote-openai.openai.azure.com/",
  SKETCHNOTE_AZURE_OPENAI_API_KEY: "test-key-not-real",
  SKETCHNOTE_AZURE_OPENAI_DEPLOYMENT: "sketchnote-mini",
  SKETCHNOTE_GENERATOR_PASSPHRASE: "test-passphrase-16",
  SKETCHNOTE_GENERATOR_COOKIE_SECRET: "cookie-secret-for-tests-32chars!!",
};

const outline = {
  title: "Paper first",
  sourceLabel: "Workshop notes",
  ideas: [
    { id: "idea-1", phrase: "Draw on paper", iconHint: "pencil" },
    { id: "idea-2", phrase: "Scan the page", iconHint: "camera" },
    { id: "idea-3", phrase: "Keep a library", iconHint: "books" },
    { id: "idea-4", phrase: "Snip small icons", iconHint: "scissors" },
    { id: "idea-5", phrase: "Practise the drawings", iconHint: "repeat" },
  ],
  links: [],
  flow: "linear",
  structure: {
    primary: "sequence",
    secondary: null,
    reason: "The notes are a list of steps.",
    mapping: "Each idea is one step.",
    drawingHint: "Draw a numbered path.",
  },
};

afterEach(() => {
  resetGenerateRateLimitForTests();
  vi.restoreAllMocks();
});

function request(path: string, init: RequestInit = {}): Request {
  return new Request(`https://sketchnote-library.vercel.app${path}`, init);
}

async function unlockCookie(): Promise<string> {
  const response = await handleGenerateUnlock(
    request("/api/generate/unlock", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-proto": "https" },
      body: JSON.stringify({ passphrase: env.SKETCHNOTE_GENERATOR_PASSPHRASE }),
    }),
    { env },
  );
  expect(response.status).toBe(200);
  const cookie = response.headers.get("set-cookie") ?? "";
  expect(cookie).toContain("HttpOnly");
  expect(cookie).toContain("Secure");
  const token = cookie.split(";")[0]?.split("=")[1];
  expect(token).toBeTruthy();
  return `${UNLOCK_COOKIE_NAME}=${token}`;
}

describe("Generate Azure handlers", () => {
  it("reports missing setup without leaking secrets, and keeps status public", async () => {
    const response = await handleGenerateStatus(request("/api/generate/status"), { env: {} });
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { configured: boolean; unlocked: boolean };
    expect(payload).toEqual({ configured: false, unlocked: false });
    expect(JSON.stringify(payload)).not.toMatch(/test-key|passphrase|openai.azure/i);
  });

  it("rejects a wrong passphrase and an outline call without unlock", async () => {
    const wrong = await handleGenerateUnlock(
      request("/api/generate/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passphrase: "nope" }),
      }),
      { env },
    );
    expect(wrong.status).toBe(401);
    expect(await wrong.json()).toEqual({ error: WRONG_PASSPHRASE_MESSAGE });

    const locked = await handleGenerateOutline(
      request("/api/generate/outline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Hello notes" }),
      }),
      { env, fetchImpl: async () => new Response("should not run", { status: 500 }) },
    );
    expect(locked.status).toBe(401);
    expect(await locked.json()).toEqual({ error: UNLOCK_FIRST_MESSAGE });
  });

  it("logs a short outline failure reason without the source text", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const cookie = await unlockCookie();
    const empty = await handleGenerateOutline(
      request("/api/generate/outline", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({ text: "   " }),
      }),
      { env, fetchImpl: async () => new Response("no", { status: 500 }) },
    );
    expect(empty.status).toBe(400);
    const logged = info.mock.calls.map((call) => String(call[0])).join("\n");
    expect(logged).toContain('"reason":"empty_text"');
    expect(logged).not.toContain("Hello notes");
  });

  it("returns a validated outline from a fake Azure fetch after unlock", async () => {
    const cookie = await unlockCookie();
    const fetchImpl: typeof fetch = async (_input, init) => {
      const headers = new Headers(init?.headers);
      expect(headers.get("api-key")).toBe("test-key-not-real");
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(outline) } }],
          usage: { prompt_tokens: 20, completion_tokens: 30 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const response = await handleGenerateOutline(
      request("/api/generate/outline", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          text: "Sketchnotes start on paper, then get scanned.",
          catalogue: [{ id: "icon-1", label: "Light bulb", category: "Concepts", tags: ["idea"] }],
        }),
      }),
      { env, fetchImpl },
    );
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { answer: string };
    const parsed = JSON.parse(payload.answer) as { title: string; ideas: unknown[]; structure?: { primary: string } };
    expect(parsed.title).toBe("Paper first");
    expect(parsed.ideas).toHaveLength(5);
    expect(parsed.structure?.primary).toBe("sequence");
    expect(JSON.stringify(payload)).not.toContain("test-key-not-real");
    expect(JSON.stringify(payload)).not.toContain(env.SKETCHNOTE_GENERATOR_PASSPHRASE);
    const logged = info.mock.calls.map((call) => String(call[0])).join("\n");
    expect(logged).toContain("promptTokens");
    expect(logged).not.toContain("Sketchnotes start on paper");
    expect(logged).not.toContain("test-key-not-real");
  });

  it("rejects oversized paste text and missing setup on outline", async () => {
    const cookie = await unlockCookie();
    const tooLong = await handleGenerateOutline(
      request("/api/generate/outline", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({ text: "a".repeat(AZURE_CHAR_LIMIT + 1) }),
      }),
      { env, fetchImpl: async () => new Response("no", { status: 500 }) },
    );
    expect(tooLong.status).toBe(413);
    expect(await tooLong.json()).toEqual({ error: TEXT_TOO_LONG_MESSAGE });

    const missing = await handleGenerateOutline(
      request("/api/generate/outline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Hello" }),
      }),
      { env: {} },
    );
    expect(missing.status).toBe(503);
    expect(await missing.json()).toEqual({ error: AZURE_SETUP_MISSING_MESSAGE });
  });

  it("rate-limits outline calls and clears the cookie on lock", async () => {
    const cookie = await unlockCookie();
    const fetchImpl: typeof fetch = async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(outline) } }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    for (let i = 0; i < 8; i++) {
      const ok = await handleGenerateOutline(
        request("/api/generate/outline", {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie },
          body: JSON.stringify({ text: `Notes ${i}` }),
        }),
        { env, fetchImpl },
      );
      expect(ok.status).toBe(200);
    }
    const limited = await handleGenerateOutline(
      request("/api/generate/outline", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({ text: "Notes again" }),
      }),
      { env, fetchImpl },
    );
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ error: RATE_LIMIT_MESSAGE });

    const locked = await handleGenerateLock(
      request("/api/generate/lock", { method: "POST", headers: { "x-forwarded-proto": "https" } }),
      { env },
    );
    expect(locked.status).toBe(200);
    expect(locked.headers.get("set-cookie") ?? "").toContain("Max-Age=0");
  });

  it("returns chunk notes and a merged outline from a fake Azure fetch", async () => {
    resetGenerateRateLimitForTests();
    const cookie = await unlockCookie();
    const fetchImpl: typeof fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { messages?: Array<{ content?: string }> };
      const prompt = body.messages?.[1]?.content ?? "";
      const content = prompt.includes("Summarise part")
        ? JSON.stringify({ notes: "Paper first, then scan." })
        : JSON.stringify(outline);
      return new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 8, completion_tokens: 6 } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };
    const notes = await handleGenerateOutline(
      request("/api/generate/outline", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({ text: "Long part one", mode: "notes", part: 1, total: 2 }),
      }),
      { env, fetchImpl },
    );
    expect(notes.status).toBe(200);
    expect(await notes.json()).toEqual({ notes: "Paper first, then scan." });

    const merged = await handleGenerateOutline(
      request("/api/generate/outline", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({ text: "Part 1: Paper first", mode: "merge", catalogue: [] }),
      }),
      { env, fetchImpl },
    );
    expect(merged.status).toBe(200);
    const payload = (await merged.json()) as { answer: string };
    expect(JSON.parse(payload.answer).title).toBe("Paper first");
  });

  it("returns a fake YouTube transcript or a plain missing-transcript error", async () => {
    const cookie = await unlockCookie();
    const player = {
      captions: {
        playerCaptionsTracklistRenderer: {
          captionTracks: [{ baseUrl: "https://www.youtube.com/api/timedtext?v=dQw4w9wgGcQ&lang=en", languageCode: "en" }],
        },
      },
    };
    const youtubeFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/oembed")) return new Response(JSON.stringify({ title: "Paper talk" }), { status: 200 });
      if (url.includes("timedtext")) return new Response(`<transcript><text start="0">Draw on paper</text></transcript>`, { status: 200 });
      return new Response(`ytInitialPlayerResponse = ${JSON.stringify(player)};`, { status: 200 });
    };
    const found = await handleGenerateYoutubeTranscript(
      request("/api/generate/youtube-transcript", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({ url: "https://www.youtube.com/watch?v=dQw4w9wgGcQ" }),
      }),
      { env, youtubeFetch },
    );
    expect(found.status).toBe(200);
    expect(await found.json()).toMatchObject({ title: "Paper talk", transcript: "Draw on paper" });

    const missing = await handleGenerateYoutubeTranscript(
      request("/api/generate/youtube-transcript", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({ url: "https://www.youtube.com/watch?v=dQw4w9wgGcQ" }),
      }),
      { env, youtubeFetch: async () => new Response("no captions", { status: 200 }) },
    );
    const tooLong = await handleGenerateYoutubeTranscript(
      request("/api/generate/youtube-transcript", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({ url: `https://www.youtube.com/watch?v=${"a".repeat(500)}` }),
      }),
      { env, youtubeFetch },
    );
    expect(tooLong.status).toBe(400);

    expect(missing.status).toBe(422);
    expect(await missing.json()).toEqual({
      error:
        "YouTube did not give this site the transcript. Open the video in YouTube, tap the description, tap Show transcript, copy the words, and paste them into Paste the transcript. Or use Gemini with the link.",
    });
  });
});
