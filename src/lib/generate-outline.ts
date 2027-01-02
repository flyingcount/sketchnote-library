/**
 * Outline JSON for Generate (Phase 5). Handoff and later Azure mode share this shape.
 * Parsing is tolerant of Markdown fences and surrounding prose. Model text is never
 * treated as HTML.
 */

import {
  parseOutlineStructure,
  structureForBulletFallback,
  type OutlineStructure,
} from "./generate-structure";

export const OUTLINE_FLOWS = ["linear", "radial", "grid"] as const;
export type OutlineFlow = (typeof OUTLINE_FLOWS)[number];
export type { OutlineStructure };

export const MIN_IDEAS = 5;
export const MAX_IDEAS = 12;
export const HANDOFF_CHAR_LIMIT = 40_000;
export const MAX_SOURCE_ITEM_COUNT = 99;

export const TRY_AGAIN_INSTRUCTION = "Return only the JSON object, with no other words.";

export const JSON_SHAPE_EXAMPLE = `{
  "title": "Short sketchnote title",
  "sourceLabel": "Talk, article, or video name if known",
  "sourceItemCount": 10,
  "ideas": [
    {
      "id": "idea-1",
      "phrase": "Short phrase",
      "detail": "Optional one short line",
      "iconHint": "light bulb",
      "iconId": null
    }
  ],
  "links": [
    { "from": "idea-1", "to": "idea-2", "label": "then" }
  ],
  "flow": "linear",
  "structure": {
    "primary": "journey",
    "secondary": null,
    "reason": "One sentence on why this structure fits the content.",
    "mapping": "How the key ideas sit on that structure, in order or position.",
    "drawingHint": "Draw a winding road from bottom-left to top-right with one milestone for each idea."
  }
}`;

export interface OutlineIdea {
  id: string;
  phrase: string;
  detail: string;
  iconHint: string;
  /** Filled on the device after matching. Never trusted from the model. */
  iconId: string | null;
}

export interface OutlineLink {
  from: string;
  to: string;
  label: string;
}

export interface GenerateOutline {
  title: string;
  sourceLabel: string;
  ideas: OutlineIdea[];
  links: OutlineLink[];
  flow: OutlineFlow;
  /** Optional. Older outlines and drafts without this field still parse. */
  structure?: OutlineStructure;
  /** Optional count of items or distinct points in the source. Older answers omit this. */
  sourceItemCount?: number;
}

export type ParseOutlineSuccess = {
  ok: true;
  outline: GenerateOutline;
  usedBulletFallback: boolean;
  notice: string | null;
};

export type ParseOutlineFailure = {
  ok: false;
  error: string;
  tryAgainPrompt: string;
};

export type ParseOutlineResult = ParseOutlineSuccess | ParseOutlineFailure;

export const PARSE_ERROR_MESSAGE =
  "That answer was not the outline the app needs. Copy the try-again prompt and ask once more.";

export const PROMPT_PASTED_MESSAGE =
  "This is the prompt, not Gemini's answer. In Gemini, tap the copy icon under its reply, then paste here.";

export const VIDEO_UNREADABLE_MESSAGE =
  "Gemini could not read that video. Paste the transcript, or use a PDF or pasted text instead.";

export const BULLET_FALLBACK_NOTICE = "Used a simpler bullet summary. You can still edit the phrases.";

const FENCE_RE = /```(?:json|JSON)?\s*([\s\S]*?)```/;
const HANDOFF_PROMPT_MARKERS = [
  "You are helping make a one-page sketchnote outline",
  "Icon Palette catalogue",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function asTrimmed(value: unknown, max = 400): string {
  if (typeof value === "number" && Number.isFinite(value)) return String(value).slice(0, max);
  if (typeof value !== "string") return "";
  return value.replace(/\u00a0/g, " ").trim().slice(0, max);
}

function flattenDetail(value: unknown, max = 400): string {
  if (typeof value === "string" || typeof value === "number") return asTrimmed(value, max);
  if (Array.isArray(value)) {
    return value
      .map((item) => flattenDetail(item, max))
      .filter(Boolean)
      .join("; ")
      .slice(0, max);
  }
  if (isRecord(value)) {
    return flattenDetail(value.text ?? value.bullet ?? value.phrase ?? value.detail ?? value.point ?? value.item, max);
  }
  return "";
}

function isFlow(value: unknown): value is OutlineFlow {
  return typeof value === "string" && (OUTLINE_FLOWS as readonly string[]).includes(value.toLowerCase());
}

/** Make Gemini and Copilot JSON easier to parse: smart quotes, odd spaces, trailing commas, and a leading BOM. */
export function normalizeModelJson(text: string): string {
  return text
    .replace(/^\uFEFF/, "")
    .replace(/[\u00A0\u1680\u2000-\u200B\u202F\u205F\u3000]/g, " ")
    .replace(/[\u201C\u201D\u201E\u201F\u00AB\u00BB]/g, '"')
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/,\s*([}\]])/g, "$1");
}

/** Strip a Markdown code fence if the whole answer, or a fenced block inside it, is present. */
export function stripMarkdownFences(text: string): string {
  const trimmed = text.trim();
  const match = FENCE_RE.exec(trimmed);
  if (match?.[1]) return match[1].trim();
  const open = /^```(?:json|JSON)?\s*\n?([\s\S]+)$/.exec(trimmed);
  if (open?.[1] && !open[1].includes("```")) return open[1].trim();
  return trimmed;
}

/** True when the paste is the Generate prompt, including a prompt copied twice. */
export function looksLikeHandoffPrompt(text: string): boolean {
  const normalized = normalizeModelJson(text);
  return HANDOFF_PROMPT_MARKERS.some((marker) => normalized.includes(marker));
}

/** True when Gemini says it cannot read or watch the video, and the reply is not an outline. */
export function looksLikeUnreadableVideoReply(text: string): boolean {
  const normalized = normalizeModelJson(text).toLowerCase();
  if (normalized.includes("{") && normalized.includes("ideas")) return false;
  if (normalized.length > 1200) return false;
  const cannot = /(can't|cannot|can not|unable to|couldn't|could not|do not have|don't have|not able to)/.test(
    normalized,
  );
  const video = /(video|youtube|watch)/.test(normalized);
  return cannot && video;
}

/** Take the first `{` … last `}` block so surrounding prose can be ignored. */
export function extractJsonObjectText(text: string): string | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  return text.slice(start, end + 1);
}

function ideaId(value: unknown, index: number): string {
  const raw = asTrimmed(value, 40);
  return raw || `idea-${index + 1}`;
}

function parseIdea(value: unknown, index: number): OutlineIdea | null {
  if (typeof value === "string") {
    const phrase = asTrimmed(value, 120);
    if (!phrase) return null;
    return { id: `idea-${index + 1}`, phrase, detail: "", iconHint: phrase, iconId: null };
  }
  if (!isRecord(value)) return null;
  const phrase = asTrimmed(value.phrase ?? value.text ?? value.idea ?? value.title ?? value.name, 120);
  if (!phrase) return null;
  const nested = value.detail ?? value.details ?? value.bullets ?? value.points ?? value.subpoints ?? value.children;
  return {
    id: ideaId(value.id, index),
    phrase,
    detail: flattenDetail(nested, 400),
    iconHint: asTrimmed(value.iconHint ?? value.icon ?? value.drawing, 80),
    iconId: null,
  };
}

function ideaList(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value;
  if (!isRecord(value)) return null;
  const entries = Object.values(value);
  return entries.length > 0 ? entries : null;
}

function parseLink(value: unknown, ideaIds: Set<string>): OutlineLink | null {
  if (!isRecord(value)) return null;
  const from = asTrimmed(value.from, 40);
  const to = asTrimmed(value.to, 40);
  if (!from || !to || !ideaIds.has(from) || !ideaIds.has(to) || from === to) return null;
  return { from, to, label: asTrimmed(value.label, 40) };
}

/** Explain why a parsed object cannot become an outline. */
export function outlineProblem(value: unknown): string | null {
  if (!isRecord(value)) return "The answer was not an outline object.";
  const ideas = ideaList(value.ideas ?? value.keyIdeas ?? value.points);
  if (!ideas) return "The answer has no list of ideas.";
  const usable = ideas.filter((idea, index) => parseIdea(idea, index)).length;
  if (usable > MAX_IDEAS) return `Found ${usable} ideas, the most is ${MAX_IDEAS}.`;
  if (usable < MIN_IDEAS) return `Found ${usable} ideas, the fewest is ${MIN_IDEAS}.`;
  return null;
}

/** Validate a parsed object against the section 10 outline shape. */
export function validateOutline(value: unknown): GenerateOutline | null {
  if (!isRecord(value)) return null;
  const rawIdeas = ideaList(value.ideas ?? value.keyIdeas ?? value.points);
  if (!rawIdeas) return null;
  const ideas: OutlineIdea[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < rawIdeas.length; i++) {
    const idea = parseIdea(rawIdeas[i], i);
    if (!idea) continue;
    if (seen.has(idea.id)) idea.id = `idea-${ideas.length + 1}`;
    seen.add(idea.id);
    ideas.push(idea);
  }
  if (ideas.length < MIN_IDEAS || ideas.length > MAX_IDEAS) return null;
  const title = asTrimmed(value.title ?? value.name, 120) || ideas[0]?.phrase || "Sketchnote outline";
  const ideaIds = new Set(ideas.map((idea) => idea.id));
  const links: OutlineLink[] = [];
  if (Array.isArray(value.links)) {
    for (const item of value.links) {
      const link = parseLink(item, ideaIds);
      if (link) links.push(link);
    }
  }
  const flow: OutlineFlow = isFlow(value.flow) ? (String(value.flow).toLowerCase() as OutlineFlow) : "linear";
  const outline: GenerateOutline = {
    title,
    sourceLabel: asTrimmed(value.sourceLabel ?? value.source, 160),
    ideas,
    links,
    flow,
  };
  const structure = parseOutlineStructure(value.structure);
  if (structure) outline.structure = structure;
  const sourceItemCount = parseSourceItemCount(value.sourceItemCount ?? value.itemCount);
  if (sourceItemCount) outline.sourceItemCount = sourceItemCount;
  return outline;
}

/** Read an optional source item count. Invalid or missing values stay omitted. */
export function parseSourceItemCount(value: unknown): number | undefined {
  let raw = NaN;
  if (typeof value === "number") raw = value;
  else if (typeof value === "string") {
    const match = value.trim().match(/^(\d+)(?:\.0+)?\b/);
    if (match?.[1]) raw = Number(match[1]);
  }
  if (!Number.isInteger(raw) || raw < 1 || raw > MAX_SOURCE_ITEM_COUNT) return undefined;
  return raw;
}

export function sourceItemCountLabel(count: number): string {
  return count === 1 ? "1 item from the source" : `${count} items from the source`;
}

/** Warn when the outline has fewer ideas than the source item count. */
export function outlineItemCountWarning(outline: GenerateOutline): string | null {
  const count = outline.sourceItemCount;
  if (!count || outline.ideas.length >= count) return null;
  const ideaWord = outline.ideas.length === 1 ? "idea" : "ideas";
  const itemWord = count === 1 ? "item" : "items";
  return `The outline has ${outline.ideas.length} ${ideaWord}, but the source has ${count} ${itemWord}. Check that nothing was dropped.`;
}

function cleanMarkdownLine(line: string): string {
  return line
    .replace(/\u00a0/g, " ")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
}

function bulletLine(line: string): { text: string; indent: number } | null {
  const indent = (/^\s*/.exec(line)?.[0].length ?? 0);
  const trimmed = cleanMarkdownLine(line);
  if (!trimmed) return null;
  const match = /^(?:[-*•‣◦]|\d+[.)])\s+(.+)$/.exec(trimmed);
  const text = match?.[1]?.trim();
  return text ? { text, indent } : null;
}

function isLeadIn(line: string): boolean {
  return /^(here is|here's|sure|certainly|of course|below is)\b/i.test(line);
}

/** Count top-level bullets in a Markdown or plain list. */
export function countBulletIdeas(text: string): number {
  const lines = stripMarkdownFences(normalizeModelJson(text)).split(/\r?\n/);
  let count = 0;
  let baseIndent: number | null = null;
  for (const line of lines) {
    const bullet = bulletLine(line);
    if (!bullet) continue;
    if (baseIndent === null) baseIndent = bullet.indent;
    if (bullet.indent <= baseIndent) count += 1;
  }
  return count;
}

/** Turn a title plus 5 to 12 bullets into a simple linear outline. */
export function parseBulletSummary(text: string): GenerateOutline | null {
  const lines = stripMarkdownFences(normalizeModelJson(text))
    .split(/\r?\n/)
    .map((line) => line.replace(/\u00a0/g, " "))
    .filter((line) => line.trim());
  if (lines.length === 0) return null;
  const ideas: OutlineIdea[] = [];
  let title = "";
  let baseIndent: number | null = null;
  for (const line of lines) {
    const bullet = bulletLine(line);
    if (bullet) {
      if (baseIndent === null) baseIndent = bullet.indent;
      if (bullet.indent > baseIndent && ideas.length > 0) {
        const current = ideas[ideas.length - 1]!;
        current.detail = [current.detail, bullet.text].filter(Boolean).join("; ").slice(0, 400);
        continue;
      }
      const phrase = bullet.text.replace(/\s+[—–-]\s+.*$/, "").slice(0, 120) || bullet.text.slice(0, 120);
      const detailMatch = /\s+[—–-]\s+(.+)$/.exec(bullet.text);
      ideas.push({
        id: `idea-${ideas.length + 1}`,
        phrase,
        detail: detailMatch?.[1]?.trim().slice(0, 400) ?? "",
        iconHint: phrase,
        iconId: null,
      });
      continue;
    }
    const plain = cleanMarkdownLine(line).replace(/^#+\s*/, "");
    if (!title && ideas.length === 0 && plain && !isLeadIn(plain)) title = plain.slice(0, 120);
  }
  if (!title) title = ideas[0]?.phrase ?? "";
  if (!title || ideas.length < MIN_IDEAS || ideas.length > MAX_IDEAS) return null;
  const numbered = lines.some((line) => /^\s*\d+[.)]\s+/.test(line));
  const compactList = numbered && ideas.length >= 9;
  return {
    title,
    sourceLabel: "",
    ideas,
    links: [],
    flow: compactList ? "grid" : "linear",
    structure: structureForBulletFallback(numbered, ideas.length),
    sourceItemCount: ideas.length,
  };
}

export function buildTryAgainPrompt(originalPrompt: string): string {
  const base = originalPrompt.trim();
  if (!base) return TRY_AGAIN_INSTRUCTION;
  return `${TRY_AGAIN_INSTRUCTION}\n\n${base}`;
}

/**
 * Parse a Gemini or Copilot answer. Tries JSON first (fences and prose allowed),
 * then a plain bullet summary.
 */
function fail(error: string, originalPrompt: string, offerTryAgain = true): ParseOutlineFailure {
  return {
    ok: false,
    error,
    tryAgainPrompt: offerTryAgain ? buildTryAgainPrompt(originalPrompt) : "",
  };
}

export function parseHandoffAnswer(raw: string, originalPrompt = ""): ParseOutlineResult {
  const text = typeof raw === "string" ? raw : "";
  if (looksLikeHandoffPrompt(text)) return fail(PROMPT_PASTED_MESSAGE, originalPrompt, false);
  const normalized = normalizeModelJson(text);
  const unfenced = stripMarkdownFences(normalized);
  const jsonText = extractJsonObjectText(unfenced) ?? extractJsonObjectText(normalized);
  let jsonProblem: string | null = null;
  if (jsonText) {
    const candidates = [jsonText, normalizeModelJson(jsonText)];
    for (const candidate of candidates) {
      try {
        const parsed: unknown = JSON.parse(candidate);
        const outline = validateOutline(parsed);
        if (outline) {
          return { ok: true, outline, usedBulletFallback: false, notice: null };
        }
        jsonProblem = outlineProblem(parsed) ?? jsonProblem;
      } catch {
        // Try the normalised copy, then the bullet summary.
      }
    }
  }
  if (looksLikeUnreadableVideoReply(text)) return fail(VIDEO_UNREADABLE_MESSAGE, originalPrompt, false);
  const bullets = parseBulletSummary(text);
  if (bullets) {
    return { ok: true, outline: bullets, usedBulletFallback: true, notice: BULLET_FALLBACK_NOTICE };
  }
  const bulletCount = countBulletIdeas(text);
  if (bulletCount > MAX_IDEAS) {
    return fail(`Found ${bulletCount} ideas, the most is ${MAX_IDEAS}.`, originalPrompt);
  }
  if (bulletCount > 0 && bulletCount < MIN_IDEAS) {
    return fail(`Found ${bulletCount} ideas, the fewest is ${MIN_IDEAS}.`, originalPrompt);
  }
  if (jsonProblem) return fail(jsonProblem, originalPrompt);
  return fail(PARSE_ERROR_MESSAGE, originalPrompt);
}

export function isSourceTooLong(text: string): boolean {
  return text.length > HANDOFF_CHAR_LIMIT;
}

export function coerceOutline(value: unknown): GenerateOutline | null {
  return validateOutline(value);
}
