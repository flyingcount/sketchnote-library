/**
 * Azure Generate HTTP handlers. Route files stay thin and call these so tests
 * can inject env and a fake Azure fetch. Responses never include secrets.
 */
import {
  azureEnvConfigured,
  GENERATE_BODY_LIMIT_BYTES,
  isAzureTextTooLong,
  readGenerateAzureEnv,
  requestAzureNotes,
  requestAzureOutline,
  sanitizeCatalogue,
  type AzureFetch,
  type GenerateAzureEnv,
} from "./generate-azure";
import {
  clearUnlockCookieHeader,
  cookieRateKey,
  passphrasesMatch,
  readCookie,
  requestIsHttps,
  signUnlockCookie,
  UNLOCK_COOKIE_NAME,
  unlockCookieHeader,
  verifyUnlockCookie,
} from "./generate-cookie";
import {
  AZURE_SETUP_MISSING_MESSAGE,
  BODY_TOO_LARGE_MESSAGE,
  METHOD_NOT_ALLOWED_MESSAGE,
  RATE_LIMIT_MESSAGE,
  TEXT_TOO_LONG_MESSAGE,
  UNLOCK_FIRST_MESSAGE,
  WRONG_PASSPHRASE_MESSAGE,
  AZURE_JOB_TOO_LONG_MESSAGE,
} from "./generate-messages";
import { takeOutlineSlot, takeUnlockAttempt, takeYoutubeAttempt, YOUTUBE_URL_LIMIT } from "./generate-rate-limit";
import { azureJobTooLarge } from "./generate-chunk";
import { fetchPublicYoutubeTranscript, type YoutubeFetch } from "./generate-youtube-transcript";

export interface GenerateApiDeps {
  env?: Record<string, string | undefined>;
  fetchImpl?: AzureFetch;
  youtubeFetch?: YoutubeFetch;
  now?: number;
}

function json(body: unknown, status = 200, extra?: HeadersInit): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extra,
    },
  });
}

function methodNotAllowed(): Response {
  return json({ error: METHOD_NOT_ALLOWED_MESSAGE }, 405);
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 80);
  }
  const real = request.headers.get("x-real-ip")?.trim();
  return real ? real.slice(0, 80) : "unknown";
}

function logGenerate(event: string, fields: Record<string, string | number | boolean>): void {
  console.info(JSON.stringify({ event, ...fields }));
}

async function readJsonBody(
  request: Request,
): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > GENERATE_BODY_LIMIT_BYTES) {
    return { ok: false, response: json({ error: BODY_TOO_LARGE_MESSAGE }, 413) };
  }
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > GENERATE_BODY_LIMIT_BYTES) {
    return { ok: false, response: json({ error: BODY_TOO_LARGE_MESSAGE }, 413) };
  }
  if (!raw.trim()) return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(raw) as unknown };
  } catch {
    return { ok: false, response: json({ error: "Send Generate data as JSON." }, 400) };
  }
}

function configuredEnv(deps: GenerateApiDeps): GenerateAzureEnv | null {
  return readGenerateAzureEnv(deps.env ?? process.env);
}

function unlockedToken(request: Request, env: GenerateAzureEnv, now: number): string | null {
  const token = readCookie(request.headers.get("cookie"), UNLOCK_COOKIE_NAME);
  if (!token || !verifyUnlockCookie(token, env.cookieSecret, now)) return null;
  return token;
}

export async function handleGenerateStatus(request: Request, deps: GenerateApiDeps = {}): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed();
  const env = configuredEnv(deps);
  const configured = Boolean(env) || azureEnvConfigured(deps.env ?? process.env);
  const now = deps.now ?? Date.now();
  const unlocked = Boolean(env && unlockedToken(request, env, now));
  logGenerate("generate_status", { status: 200, configured, unlocked });
  return json({ configured, unlocked });
}

export async function handleGenerateUnlock(request: Request, deps: GenerateApiDeps = {}): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed();
  const env = configuredEnv(deps);
  if (!env) {
    logGenerate("generate_unlock", { status: 503, configured: false });
    return json({ error: AZURE_SETUP_MISSING_MESSAGE }, 503);
  }
  const now = deps.now ?? Date.now();
  const ip = clientIp(request);
  if (!takeUnlockAttempt(ip, now)) {
    logGenerate("generate_unlock", { status: 429 });
    return json({ error: RATE_LIMIT_MESSAGE }, 429);
  }
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const passphrase =
    body.value && typeof body.value === "object" && !Array.isArray(body.value)
      ? String((body.value as { passphrase?: unknown }).passphrase ?? "")
      : "";
  if (!passphrasesMatch(passphrase, env.passphrase)) {
    logGenerate("generate_unlock", { status: 401 });
    return json({ error: WRONG_PASSPHRASE_MESSAGE }, 401);
  }
  const token = signUnlockCookie(env.cookieSecret, now);
  logGenerate("generate_unlock", { status: 200 });
  return json(
    { unlocked: true },
    200,
    { "Set-Cookie": unlockCookieHeader(token, requestIsHttps(request)) },
  );
}

export async function handleGenerateLock(request: Request, deps: GenerateApiDeps = {}): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed();
  logGenerate("generate_lock", { status: 200, configured: Boolean(configuredEnv(deps)) });
  return json({ unlocked: false }, 200, {
    "Set-Cookie": clearUnlockCookieHeader(requestIsHttps(request)),
  });
}

export async function handleGenerateOutline(request: Request, deps: GenerateApiDeps = {}): Promise<Response> {
  if (request.method !== "POST") {
    logGenerate("generate_outline", { status: 405, reason: "method" });
    return methodNotAllowed();
  }
  const env = configuredEnv(deps);
  if (!env) {
    logGenerate("generate_outline", { status: 503, configured: false, reason: "missing_setup" });
    return json({ error: AZURE_SETUP_MISSING_MESSAGE }, 503);
  }
  const now = deps.now ?? Date.now();
  const token = unlockedToken(request, env, now);
  if (!token) {
    logGenerate("generate_outline", { status: 401, reason: "locked" });
    return json({ error: UNLOCK_FIRST_MESSAGE }, 401);
  }
  const ip = clientIp(request);
  if (!takeOutlineSlot(cookieRateKey(token), ip, now)) {
    logGenerate("generate_outline", { status: 429, reason: "rate_limited" });
    return json({ error: RATE_LIMIT_MESSAGE }, 429);
  }
  const body = await readJsonBody(request);
  if (!body.ok) {
    logGenerate("generate_outline", { status: body.response.status, reason: "bad_body" });
    return body.response;
  }
  const record =
    body.value && typeof body.value === "object" && !Array.isArray(body.value)
      ? (body.value as { text?: unknown; catalogue?: unknown; mode?: unknown; part?: unknown; total?: unknown })
      : {};
  const text = typeof record.text === "string" ? record.text : "";
  const mode = record.mode === "notes" || record.mode === "merge" ? record.mode : "outline";
  if (!text.trim()) {
    logGenerate("generate_outline", { status: 400, reason: "empty_text" });
    return json({ error: "Paste some text first." }, 400);
  }
  if (isAzureTextTooLong(text)) {
    logGenerate("generate_outline", { status: 413, reason: "too_long" });
    return json({ error: TEXT_TOO_LONG_MESSAGE }, 413);
  }
  if (mode === "outline" && azureJobTooLarge(text)) {
    logGenerate("generate_outline", { status: 413, reason: "job_too_large" });
    return json({ error: AZURE_JOB_TOO_LONG_MESSAGE }, 413);
  }
  if (mode === "notes") {
    const part = typeof record.part === "number" ? record.part : 1;
    const total = typeof record.total === "number" ? record.total : 1;
    const notesResult = await requestAzureNotes({
      env,
      text,
      part,
      total,
      fetchImpl: deps.fetchImpl,
    });
    logGenerate("generate_outline", {
      status: notesResult.ok ? 200 : notesResult.status,
      reason: notesResult.ok ? "ok" : "azure_failed",
      promptTokens: notesResult.promptTokens,
      completionTokens: notesResult.completionTokens,
    });
    if (!notesResult.ok) return json({ error: notesResult.error }, notesResult.status);
    return json({ notes: notesResult.notes });
  }
  const catalogue = sanitizeCatalogue(record.catalogue);
  const result = await requestAzureOutline({
    env,
    text,
    catalogue,
    fetchImpl: deps.fetchImpl,
    mergeNotes: mode === "merge",
  });
  logGenerate("generate_outline", {
    status: result.ok ? 200 : result.status,
    reason: result.ok ? "ok" : "azure_failed",
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
  });
  if (!result.ok) return json({ error: result.error }, result.status);
  return json({ answer: result.answer });
}

export async function handleGenerateYoutubeTranscript(request: Request, deps: GenerateApiDeps = {}): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed();
  const env = configuredEnv(deps);
  if (!env) {
    logGenerate("generate_youtube", { status: 503, configured: false });
    return json({ error: AZURE_SETUP_MISSING_MESSAGE }, 503);
  }
  const now = deps.now ?? Date.now();
  const token = unlockedToken(request, env, now);
  if (!token) {
    logGenerate("generate_youtube", { status: 401 });
    return json({ error: UNLOCK_FIRST_MESSAGE }, 401);
  }
  const ip = clientIp(request);
  if (!takeYoutubeAttempt(ip, now)) {
    logGenerate("generate_youtube", { status: 429 });
    return json({ error: RATE_LIMIT_MESSAGE }, 429);
  }
  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const url =
    body.value && typeof body.value === "object" && !Array.isArray(body.value)
      ? String((body.value as { url?: unknown }).url ?? "")
      : "";
  if (url.length > YOUTUBE_URL_LIMIT) {
    logGenerate("generate_youtube", { status: 400 });
    return json({ error: "Paste a shorter YouTube link." }, 400);
  }
  const result = await fetchPublicYoutubeTranscript(url, deps.youtubeFetch ?? fetch);
  logGenerate("generate_youtube", {
    status: result.ok ? 200 : 422,
    found: result.ok,
    reason: result.reason,
  });
  if (!result.ok) return json({ error: result.error }, 422);
  return json({ videoId: result.videoId, title: result.title, transcript: result.transcript });
}
