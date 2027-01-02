/**
 * Browser calls to the Sketchnote Generate lock. The Azure key never leaves the
 * server. Cookies stay HttpOnly.
 */
import {
  AZURE_SETUP_MISSING_MESSAGE,
  AZURE_SETUP_WRONG_MESSAGE,
  OFFLINE_GENERATE_MESSAGE,
  RATE_LIMIT_MESSAGE,
  UNLOCK_FIRST_MESSAGE,
} from "./generate-messages";

export interface GenerateStatus {
  configured: boolean;
  unlocked: boolean;
}

async function readError(response: Response, fallback: string): Promise<string> {
  try {
    const payload = (await response.json()) as { error?: unknown };
    if (typeof payload.error === "string" && payload.error.trim()) return payload.error;
  } catch {
    // Use the fallback copy.
  }
  if (response.status === 401) return UNLOCK_FIRST_MESSAGE;
  if (response.status === 429) return RATE_LIMIT_MESSAGE;
  if (response.status === 503) return AZURE_SETUP_MISSING_MESSAGE;
  return fallback;
}

export async function fetchGenerateStatus(): Promise<GenerateStatus> {
  const response = await fetch("/api/generate/status", { method: "GET", credentials: "same-origin", cache: "no-store" });
  if (!response.ok) return { configured: false, unlocked: false };
  const payload = (await response.json()) as Partial<GenerateStatus>;
  return { configured: Boolean(payload.configured), unlocked: Boolean(payload.unlocked) };
}

export async function unlockGenerate(passphrase: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const response = await fetch("/api/generate/unlock", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passphrase }),
    });
    if (!response.ok) return { ok: false, error: await readError(response, "That passphrase did not match.") };
    return { ok: true };
  } catch {
    return { ok: false, error: OFFLINE_GENERATE_MESSAGE };
  }
}

export async function lockGenerate(): Promise<void> {
  await fetch("/api/generate/lock", { method: "POST", credentials: "same-origin" });
}

export async function requestAzureOutlineFromBrowser(input: {
  text: string;
  catalogue: Array<{ id: string; label: string; category: string; tags: string[] }>;
  mode?: "outline" | "merge";
}): Promise<{ ok: true; answer: string } | { ok: false; error: string }> {
  try {
    const response = await fetch("/api/generate/outline", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: input.text, catalogue: input.catalogue, mode: input.mode ?? "outline" }),
    });
    if (!response.ok) return { ok: false, error: await readError(response, AZURE_SETUP_WRONG_MESSAGE) };
    const payload = (await response.json()) as { answer?: unknown };
    if (typeof payload.answer !== "string" || !payload.answer.trim()) {
      return { ok: false, error: "The outline came back unreadable. Try again." };
    }
    return { ok: true, answer: payload.answer };
  } catch {
    return { ok: false, error: OFFLINE_GENERATE_MESSAGE };
  }
}

export async function requestAzureNotesFromBrowser(input: {
  text: string;
  part: number;
  total: number;
}): Promise<{ ok: true; notes: string } | { ok: false; error: string }> {
  try {
    const response = await fetch("/api/generate/outline", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: input.text, mode: "notes", part: input.part, total: input.total }),
    });
    if (!response.ok) return { ok: false, error: await readError(response, AZURE_SETUP_WRONG_MESSAGE) };
    const payload = (await response.json()) as { notes?: unknown };
    if (typeof payload.notes !== "string" || !payload.notes.trim()) {
      return { ok: false, error: "The outline came back unreadable. Try again." };
    }
    return { ok: true, notes: payload.notes };
  } catch {
    return { ok: false, error: OFFLINE_GENERATE_MESSAGE };
  }
}

export async function requestYoutubeTranscriptFromBrowser(
  url: string,
): Promise<{ ok: true; title: string; transcript: string } | { ok: false; error: string }> {
  try {
    const response = await fetch("/api/generate/youtube-transcript", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
    if (!response.ok) return { ok: false, error: await readError(response, YOUTUBE_FALLBACK) };
    const payload = (await response.json()) as { title?: unknown; transcript?: unknown };
    if (typeof payload.transcript !== "string" || !payload.transcript.trim()) {
      return { ok: false, error: YOUTUBE_FALLBACK };
    }
    return {
      ok: true,
      title: typeof payload.title === "string" ? payload.title : "",
      transcript: payload.transcript,
    };
  } catch {
    return { ok: false, error: OFFLINE_GENERATE_MESSAGE };
  }
}

const YOUTUBE_FALLBACK =
  "YouTube did not give this site the transcript. Open the video in YouTube, tap the description, tap Show transcript, copy the words, and paste them into Paste the transcript. Or use Gemini with the link.";
