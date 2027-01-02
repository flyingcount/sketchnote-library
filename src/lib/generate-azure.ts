/**
 * Server-side Azure OpenAI outline call. The browser never sees the key,
 * endpoint, or passphrase. Tests inject a fake fetch; CI never uses a live key.
 */
import { type IconCatalogueEntry } from "./generate-match";
import {
  extractJsonObjectText,
  normalizeModelJson,
  TRY_AGAIN_INSTRUCTION,
  validateOutline,
  type GenerateOutline,
} from "./generate-outline";
import { buildAzureChunkNotesPrompt, buildAzureMergePrompt, buildAzurePastePrompt } from "./generate-prompt";
import {
  AZURE_BUSY_MESSAGE,
  AZURE_SETUP_WRONG_MESSAGE,
  MODEL_JSON_FAILED_MESSAGE,
} from "./generate-messages";

export { AZURE_CHAR_LIMIT, isAzureTextTooLong } from "./generate-azure-limits";

export const GENERATE_BODY_LIMIT_BYTES = 200_000;
export const MAX_CATALOGUE_ICONS = 200;

export interface GenerateAzureEnv {
  endpoint: string;
  apiKey: string;
  deployment: string;
  passphrase: string;
  cookieSecret: string;
}

export type AzureFetch = typeof fetch;

export interface AzureCallResult {
  ok: true;
  outline: GenerateOutline;
  answer: string;
  promptTokens: number;
  completionTokens: number;
}

export interface AzureCallFailure {
  ok: false;
  status: number;
  error: string;
  promptTokens: number;
  completionTokens: number;
}

function trimEnv(value: string | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

export function normalizeAzureEndpoint(raw: string): string | null {
  try {
    const url = new URL(raw);
    const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
    if (url.protocol === "https:" || (local && url.protocol === "http:")) return url.origin;
    return null;
  } catch {
    return null;
  }
}

export function readGenerateAzureEnv(env: Record<string, string | undefined> = process.env): GenerateAzureEnv | null {
  const endpoint = normalizeAzureEndpoint(trimEnv(env.SKETCHNOTE_AZURE_OPENAI_ENDPOINT));
  const apiKey = trimEnv(env.SKETCHNOTE_AZURE_OPENAI_API_KEY);
  const deployment = trimEnv(env.SKETCHNOTE_AZURE_OPENAI_DEPLOYMENT);
  const passphrase = trimEnv(env.SKETCHNOTE_GENERATOR_PASSPHRASE);
  const cookieSecret = trimEnv(env.SKETCHNOTE_GENERATOR_COOKIE_SECRET);
  if (!endpoint || !apiKey || !deployment || !passphrase || !cookieSecret) return null;
  return { endpoint, apiKey, deployment, passphrase, cookieSecret };
}

export function azureEnvConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return readGenerateAzureEnv(env) !== null;
}

function asTrimmed(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

export function sanitizeCatalogue(value: unknown): IconCatalogueEntry[] {
  if (!Array.isArray(value)) return [];
  const catalogue: IconCatalogueEntry[] = [];
  for (const item of value.slice(0, MAX_CATALOGUE_ICONS)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const id = asTrimmed(record.id, 80);
    const label = asTrimmed(record.label, 80);
    if (!id || !label) continue;
    const tags = Array.isArray(record.tags)
      ? record.tags.map((tag) => asTrimmed(tag, 40)).filter(Boolean).slice(0, 12)
      : [];
    catalogue.push({
      id,
      label,
      category: asTrimmed(record.category, 40) || "Other",
      tags,
    });
  }
  return catalogue;
}

export function parseAzureOutlineText(raw: string): GenerateOutline | null {
  const jsonText = extractJsonObjectText(raw) ?? raw.trim();
  for (const candidate of [jsonText, normalizeModelJson(jsonText)]) {
    try {
      const outline = validateOutline(JSON.parse(candidate) as unknown);
      if (outline) return outline;
    } catch {
      // Try the normalised copy.
    }
  }
  return null;
}

function tokenCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
}

function readUsage(payload: unknown): { promptTokens: number; completionTokens: number } {
  if (!payload || typeof payload !== "object") return { promptTokens: 0, completionTokens: 0 };
  const usage = (payload as { usage?: { prompt_tokens?: unknown; completion_tokens?: unknown } }).usage;
  return {
    promptTokens: tokenCount(usage?.prompt_tokens),
    completionTokens: tokenCount(usage?.completion_tokens),
  };
}

function messageContent(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const choices = (payload as { choices?: Array<{ message?: { content?: unknown } }> }).choices;
  const content = choices?.[0]?.message?.content;
  return typeof content === "string" ? content : "";
}

function azureErrorStatus(status: number): { status: number; error: string } {
  if (status === 429) return { status: 429, error: AZURE_BUSY_MESSAGE };
  if (status === 401 || status === 403 || status === 404) return { status: 502, error: AZURE_SETUP_WRONG_MESSAGE };
  if (status >= 500) return { status: 502, error: AZURE_BUSY_MESSAGE };
  return { status: 502, error: AZURE_SETUP_WRONG_MESSAGE };
}

async function postChat(
  env: GenerateAzureEnv,
  fetchImpl: AzureFetch,
  prompt: string,
  signal: AbortSignal,
): Promise<{ status: number; payload: unknown }> {
  const v1Url = `${env.endpoint}/openai/v1/chat/completions`;
  const v1Response = await fetchImpl(v1Url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-key": env.apiKey,
    },
    body: JSON.stringify({
      model: env.deployment,
      messages: [
        { role: "system", content: "Return only one JSON object. Do not add any other words." },
        { role: "user", content: prompt },
      ],
      response_format: { type: "json_object" },
      temperature: 0.2,
    }),
    signal,
  });
  if (v1Response.status !== 404) {
    let payload: unknown = null;
    try {
      payload = await v1Response.json();
    } catch {
      payload = null;
    }
    return { status: v1Response.status, payload };
  }

  const classicUrl = `${env.endpoint}/openai/deployments/${encodeURIComponent(env.deployment)}/chat/completions?api-version=2024-10-21`;
  const classicResponse = await fetchImpl(classicUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-key": env.apiKey,
    },
    body: JSON.stringify({
      messages: [
        { role: "system", content: "Return only one JSON object. Do not add any other words." },
        { role: "user", content: prompt },
      ],
      response_format: { type: "json_object" },
      temperature: 0.2,
    }),
    signal,
  });
  let payload: unknown = null;
  try {
    payload = await classicResponse.json();
  } catch {
    payload = null;
  }
  return { status: classicResponse.status, payload };
}

export function parseAzureNotesText(raw: string): string | null {
  const jsonText = extractJsonObjectText(raw) ?? raw.trim();
  for (const candidate of [jsonText, normalizeModelJson(jsonText)]) {
    try {
      const parsed = JSON.parse(candidate) as { notes?: unknown };
      if (typeof parsed.notes === "string" && parsed.notes.trim()) return parsed.notes.trim().slice(0, 4_000);
    } catch {
      // Try the normalised copy.
    }
  }
  const plain = raw.trim();
  return plain ? plain.slice(0, 4_000) : null;
}

export async function requestAzureNotes(input: {
  env: GenerateAzureEnv;
  text: string;
  part: number;
  total: number;
  fetchImpl?: AzureFetch;
  timeoutMs?: number;
}): Promise<{ ok: true; notes: string; promptTokens: number; completionTokens: number } | AzureCallFailure> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const prompt = buildAzureChunkNotesPrompt({ sourceText: input.text, part: input.part, total: input.total });
  const timeoutMs = input.timeoutMs ?? 50_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await postChat(input.env, fetchImpl, prompt, controller.signal);
    const usage = readUsage(response.payload);
    if (response.status < 200 || response.status >= 300) {
      return { ok: false, ...azureErrorStatus(response.status), ...usage };
    }
    const notes = parseAzureNotesText(messageContent(response.payload));
    if (!notes) return { ok: false, status: 502, error: MODEL_JSON_FAILED_MESSAGE, ...usage };
    return { ok: true, notes, ...usage };
  } catch {
    return { ok: false, status: 502, error: AZURE_BUSY_MESSAGE, promptTokens: 0, completionTokens: 0 };
  } finally {
    clearTimeout(timer);
  }
}

export async function requestAzureOutline(input: {
  env: GenerateAzureEnv;
  text: string;
  catalogue: IconCatalogueEntry[];
  fetchImpl?: AzureFetch;
  timeoutMs?: number;
  mergeNotes?: boolean;
}): Promise<AzureCallResult | AzureCallFailure> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const prompt = input.mergeNotes
    ? buildAzureMergePrompt({ notes: input.text, catalogue: input.catalogue })
    : buildAzurePastePrompt({ sourceText: input.text, catalogue: input.catalogue });
  const timeoutMs = input.timeoutMs ?? 50_000;
  let promptTokens = 0;
  let completionTokens = 0;

  const run = async (userPrompt: string): Promise<{ status: number; payload: unknown } | AzureCallFailure> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await postChat(input.env, fetchImpl, userPrompt, controller.signal);
    } catch {
      return { ok: false, status: 502, error: AZURE_BUSY_MESSAGE, promptTokens, completionTokens };
    } finally {
      clearTimeout(timer);
    }
  };

  const first = await run(prompt);
  if ("ok" in first) return first;
  const firstUsage = readUsage(first.payload);
  promptTokens += firstUsage.promptTokens;
  completionTokens += firstUsage.completionTokens;
  if (first.status < 200 || first.status >= 300) {
    const mapped = azureErrorStatus(first.status);
    return { ok: false, ...mapped, promptTokens, completionTokens };
  }
  const firstOutline = parseAzureOutlineText(messageContent(first.payload));
  if (firstOutline) {
    return {
      ok: true,
      outline: firstOutline,
      answer: JSON.stringify(firstOutline),
      promptTokens,
      completionTokens,
    };
  }

  const repair = await run(`${TRY_AGAIN_INSTRUCTION}\n\n${prompt}`);
  if ("ok" in repair) return repair;
  const repairUsage = readUsage(repair.payload);
  promptTokens += repairUsage.promptTokens;
  completionTokens += repairUsage.completionTokens;
  if (repair.status < 200 || repair.status >= 300) {
    const mapped = azureErrorStatus(repair.status);
    return { ok: false, ...mapped, promptTokens, completionTokens };
  }
  const repaired = parseAzureOutlineText(messageContent(repair.payload));
  if (repaired) {
    return {
      ok: true,
      outline: repaired,
      answer: JSON.stringify(repaired),
      promptTokens,
      completionTokens,
    };
  }
  return { ok: false, status: 502, error: MODEL_JSON_FAILED_MESSAGE, promptTokens, completionTokens };
}
