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

export const BULLET_FALLBACK_NOTICE = "Used a simpler bullet summary. You can still edit the phrases.";

const FENCE_RE = /```(?:json|JSON)?\s*([\s\S]*?)```/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function asTrimmed(value: unknown, max = 400): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

function isFlow(value: unknown): value is OutlineFlow {
  return typeof value === "string" && (OUTLINE_FLOWS as readonly string[]).includes(value.toLowerCase());
}

/** Make Gemini and Copilot JSON easier to parse: smart quotes, trailing commas, and a leading BOM. */
export function normalizeModelJson(text: string): string {
  return text
    .replace(/^\uFEFF/, "")
    .replace(/[\u201C\u201D\u201E\u201F\u00AB\u00BB]/g, '"')
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/,\s*([}\]])/g, "$1");
}

/** Strip a Markdown code fence if the whole answer, or a fenced block inside it, is present. */
export function stripMarkdownFences(text: string): string {
  const trimmed = text.trim();
  const match = FENCE_RE.exec(trimmed);
  if (match?.[1]) return match[1].trim();
  return trimmed;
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
  const phrase = asTrimmed(value.phrase ?? value.text ?? value.idea ?? value.title, 120);
  if (!phrase) return null;
  return {
    id: ideaId(value.id, index),
    phrase,
    detail: asTrimmed(value.detail, 400),
    iconHint: asTrimmed(value.iconHint, 80),
    iconId: null,
  };
}

function parseLink(value: unknown, ideaIds: Set<string>): OutlineLink | null {
  if (!isRecord(value)) return null;
  const from = asTrimmed(value.from, 40);
  const to = asTrimmed(value.to, 40);
  if (!from || !to || !ideaIds.has(from) || !ideaIds.has(to) || from === to) return null;
  return { from, to, label: asTrimmed(value.label, 40) };
}

/** Validate a parsed object against the section 10 outline shape. */
export function validateOutline(value: unknown): GenerateOutline | null {
  if (!isRecord(value)) return null;
  const title = asTrimmed(value.title, 120);
  if (!title) return null;
  if (!Array.isArray(value.ideas)) return null;
  if (value.ideas.length < MIN_IDEAS || value.ideas.length > MAX_IDEAS) return null;
  const ideas: OutlineIdea[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < value.ideas.length; i++) {
    const idea = parseIdea(value.ideas[i], i);
    if (!idea) return null;
    if (seen.has(idea.id)) idea.id = `idea-${i + 1}`;
    seen.add(idea.id);
    ideas.push(idea);
  }
  const ideaIds = new Set(ideas.map((idea) => idea.id));
  const links: OutlineLink[] = [];
  if (value.links !== undefined) {
    if (!Array.isArray(value.links)) return null;
    for (const item of value.links) {
      const link = parseLink(item, ideaIds);
      if (link) links.push(link);
    }
  }
  const flow: OutlineFlow = isFlow(value.flow) ? (value.flow.toLowerCase() as OutlineFlow) : "linear";
  const outline: GenerateOutline = {
    title,
    sourceLabel: asTrimmed(value.sourceLabel, 160),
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
  const raw =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^\d+$/.test(value.trim())
        ? Number(value.trim())
        : NaN;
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

function bulletLine(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  const match = /^(?:[-*•]|\d+[.)])\s+(.+)$/.exec(trimmed);
  return match?.[1]?.trim() || null;
}

/** Turn a title plus 5 to 12 bullets into a simple linear outline. */
export function parseBulletSummary(text: string): GenerateOutline | null {
  const lines = stripMarkdownFences(text)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;
  const bullets: string[] = [];
  let title = "";
  for (const line of lines) {
    const bullet = bulletLine(line);
    if (bullet) {
      bullets.push(bullet.slice(0, 120));
      continue;
    }
    if (!title && bullets.length === 0) title = line.replace(/^#+\s*/, "").slice(0, 120);
  }
  if (!title || bullets.length < MIN_IDEAS || bullets.length > MAX_IDEAS) return null;
  const numbered = stripMarkdownFences(text)
    .split(/\r?\n/)
    .some((line) => /^\s*\d+[.)]\s+/.test(line));
  const compactList = numbered && bullets.length >= 9;
  return {
    title,
    sourceLabel: "",
    ideas: bullets.map((phrase, index) => ({
      id: `idea-${index + 1}`,
      phrase,
      detail: "",
      iconHint: phrase,
      iconId: null,
    })),
    links: [],
    flow: compactList ? "grid" : "linear",
    structure: structureForBulletFallback(numbered, bullets.length),
    sourceItemCount: bullets.length,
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
export function parseHandoffAnswer(raw: string, originalPrompt = ""): ParseOutlineResult {
  const text = typeof raw === "string" ? raw : "";
  const unfenced = stripMarkdownFences(text);
  const jsonText = extractJsonObjectText(unfenced) ?? extractJsonObjectText(text);
  if (jsonText) {
    const candidates = [jsonText, normalizeModelJson(jsonText)];
    for (const candidate of candidates) {
      try {
        const parsed: unknown = JSON.parse(candidate);
        const outline = validateOutline(parsed);
        if (outline) {
          return { ok: true, outline, usedBulletFallback: false, notice: null };
        }
      } catch {
        // Try the normalised copy, then the bullet summary.
      }
    }
  }
  const bullets = parseBulletSummary(text);
  if (bullets) {
    return { ok: true, outline: bullets, usedBulletFallback: true, notice: BULLET_FALLBACK_NOTICE };
  }
  return { ok: false, error: PARSE_ERROR_MESSAGE, tryAgainPrompt: buildTryAgainPrompt(originalPrompt) };
}

export function isSourceTooLong(text: string): boolean {
  return text.length > HANDOFF_CHAR_LIMIT;
}

export function coerceOutline(value: unknown): GenerateOutline | null {
  return validateOutline(value);
}
