/**
 * Ready-made Gemini / Copilot prompts for Generate handoff.
 * The prompt asks for the stable outline JSON and lists Palette labels only.
 */
import { formatCatalogueForPrompt, type IconCatalogueEntry } from "./generate-match";
import { HANDOFF_CHAR_LIMIT, JSON_SHAPE_EXAMPLE, TRY_AGAIN_INSTRUCTION } from "./generate-outline";

export const GEMINI_HANDOFF_URL = "https://gemini.google.com/app";
export const COPILOT_HANDOFF_URL = "https://copilot.microsoft.com/";

export type HandoffTarget = "gemini" | "copilot";

export function handoffUrl(target: HandoffTarget): string {
  return target === "gemini" ? GEMINI_HANDOFF_URL : COPILOT_HANDOFF_URL;
}

export function handoffAppName(target: HandoffTarget): string {
  return target === "gemini" ? "Gemini" : "Copilot";
}

const SHARED_RULES = `You are helping make a one-page sketchnote outline.
Return only one JSON object. Do not wrap it in Markdown. Do not add any other words.
Use this exact shape:
${JSON_SHAPE_EXAMPLE}

Rules:
- 5 to 8 ideas.
- Each phrase is short: about 3 to 8 words, not a paragraph.
- flow must be "linear", "radial", or "grid".
- iconHint is a few words naming a drawing that would fit the idea.
- Leave iconId as null. The app matches icons on the device.
- links show how ideas connect. Use the idea ids.

Icon Palette catalogue (labels and tags only, no pictures):
`;

export interface PastePromptInput {
  sourceText: string;
  catalogue: IconCatalogueEntry[];
}

export function buildPasteHandoffPrompt(input: PastePromptInput): string {
  const source = input.sourceText.trim();
  return `${SHARED_RULES}${formatCatalogueForPrompt(input.catalogue)}

Source text:
"""
${source}
"""
`;
}

export function sourceTooLongMessage(): string {
  return "This source is too long. Paste a shorter part, or split it.";
}

export function emptyPasteMessage(): string {
  return "Paste some text first.";
}

export { HANDOFF_CHAR_LIMIT, TRY_AGAIN_INSTRUCTION };
