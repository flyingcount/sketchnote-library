/**
 * In-progress Generate draft. Saved so leaving for Gemini or Copilot, or an iPad
 * Home Screen reload, does not lose the source, prompt, or pasted answer.
 */
import { coerceOutline, type GenerateOutline } from "./generate-outline";
import { coerceLayoutDraft, type LayoutDraft } from "./generate-layout-edit";
import type { HandoffTarget } from "./generate-prompt";

export const GENERATE_SESSION_ID = "current";

export type GenerateSourceKind = "paste" | "pdf" | "youtube";

export interface GenerateSession {
  id: typeof GENERATE_SESSION_ID;
  sourceKind: GenerateSourceKind;
  sourceText: string;
  pdfFileName: string;
  extractedText: string;
  youtubeUrl: string;
  transcriptText: string;
  prompt: string;
  pastedAnswer: string;
  outline: GenerateOutline | null;
  parseNotice: string | null;
  parseError: string | null;
  tryAgainPrompt: string | null;
  usedBulletFallback: boolean;
  lastHandoff: HandoffTarget | null;
  copyFallback: boolean;
  layoutDraft: LayoutDraft | null;
  updatedAt: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function asString(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.slice(0, max);
}

function asSourceKind(value: unknown): GenerateSourceKind {
  return value === "pdf" || value === "youtube" ? value : "paste";
}

function asHandoff(value: unknown): HandoffTarget | null {
  return value === "gemini" || value === "copilot" ? value : null;
}

export function emptyGenerateSession(now = new Date().toISOString()): GenerateSession {
  return {
    id: GENERATE_SESSION_ID,
    sourceKind: "paste",
    sourceText: "",
    pdfFileName: "",
    extractedText: "",
    youtubeUrl: "",
    transcriptText: "",
    prompt: "",
    pastedAnswer: "",
    outline: null,
    parseNotice: null,
    parseError: null,
    tryAgainPrompt: null,
    usedBulletFallback: false,
    lastHandoff: null,
    copyFallback: false,
    layoutDraft: null,
    updatedAt: now,
  };
}

export function coerceGenerateSession(value: unknown): GenerateSession | null {
  if (!isRecord(value)) return null;
  const outline = value.outline == null ? null : coerceOutline(value.outline);
  return {
    id: GENERATE_SESSION_ID,
    sourceKind: asSourceKind(value.sourceKind),
    sourceText: asString(value.sourceText, 200_000),
    pdfFileName: asString(value.pdfFileName, 240),
    extractedText: asString(value.extractedText, 200_000),
    youtubeUrl: asString(value.youtubeUrl, 500),
    transcriptText: asString(value.transcriptText, 200_000),
    prompt: asString(value.prompt, 250_000),
    pastedAnswer: asString(value.pastedAnswer, 250_000),
    outline,
    parseNotice: typeof value.parseNotice === "string" ? value.parseNotice.slice(0, 400) : null,
    parseError: typeof value.parseError === "string" ? value.parseError.slice(0, 400) : null,
    tryAgainPrompt: typeof value.tryAgainPrompt === "string" ? value.tryAgainPrompt.slice(0, 250_000) : null,
    usedBulletFallback: value.usedBulletFallback === true,
    lastHandoff: asHandoff(value.lastHandoff),
    copyFallback: value.copyFallback === true,
    layoutDraft: coerceLayoutDraft(value.layoutDraft),
    updatedAt: typeof value.updatedAt === "string" && value.updatedAt ? value.updatedAt : new Date(0).toISOString(),
  };
}

export function sessionHasContent(session: GenerateSession): boolean {
  return Boolean(
    session.sourceText.trim() ||
      session.extractedText.trim() ||
      session.youtubeUrl.trim() ||
      session.transcriptText.trim() ||
      session.prompt.trim() ||
      session.pastedAnswer.trim() ||
      session.outline,
  );
}

export function stampSession(session: GenerateSession, now = new Date().toISOString()): GenerateSession {
  return { ...session, id: GENERATE_SESSION_ID, updatedAt: now };
}

/** Drop the pasted answer and outline, but keep the source and copied prompt. */
export function clearAnswerAndOutline(session: GenerateSession): GenerateSession {
  return {
    ...session,
    pastedAnswer: "",
    outline: null,
    parseNotice: null,
    parseError: null,
    tryAgainPrompt: null,
    usedBulletFallback: false,
    layoutDraft: null,
  };
}
