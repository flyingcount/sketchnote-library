/**
 * Ready-made Gemini / Copilot prompts for Generate handoff.
 * The prompt asks for the stable outline JSON and lists Palette labels only.
 */
import { formatCatalogueForPrompt, type IconCatalogueEntry } from "./generate-match";
import { HANDOFF_CHAR_LIMIT, JSON_SHAPE_EXAMPLE, TRY_AGAIN_INSTRUCTION } from "./generate-outline";
import { structurePromptList } from "./generate-structure";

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
- Use 5 to 8 ideas for a normal source. Never return fewer than 5 or more than 12 ideas.
- If the source is an explicit list (for example "10 things", "12 rules", or numbered steps), keep every item in source order, up to 12 ideas. Prefer flow "grid" or a numbered sequence that can fit on one paper page. Do not squash that list into fewer themes.
- Otherwise, if the source has many ideas, group them into 5 to 8 themes. Put the smaller points as short bullets in each theme's detail, so nothing is lost.
- Set sourceItemCount to the number of list items or distinct points in the source when you can tell. Omit it if you cannot tell.
- Each phrase is short: about 3 to 8 words, not a paragraph.
- flow must be "linear", "radial", or "grid".
- iconHint is a few words naming a drawing that would fit the idea.
- Leave iconId as null. The app matches icons on the device.
- links show how ideas connect. Use the idea ids.
- structure is optional for older answers, but include it. Pick the best primary structure for what the content is about, plus an optional secondary. Give a one-sentence reason, say how the key ideas map onto it, and give a short drawing hint for paper. For a long numbered list, the drawing hint should fit every item on one page.
- structure.primary and structure.secondary must be one of:
${structurePromptList()}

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

/** Azure mode asks for the same outline JSON, including optional structure. */
export function buildAzurePastePrompt(input: PastePromptInput): string {
  return buildPasteHandoffPrompt(input);
}

export function buildAzureChunkNotesPrompt(input: { sourceText: string; part: number; total: number }): string {
  return `Summarise part ${input.part} of ${input.total} of a longer source for a later sketchnote outline.
Return only one JSON object: {"notes":"short notes, about 80 to 160 words, with the key points in order"}.
If this part contains numbered list items or an explicit list, keep every item in order. Do not collapse a list into fewer themes.
Do not add any other words.

Source text:
"""
${input.sourceText.trim()}
"""
`;
}

export function buildAzureMergePrompt(input: { notes: string; catalogue: PastePromptInput["catalogue"] }): string {
  return `${SHARED_RULES}${formatCatalogueForPrompt(input.catalogue)}

These notes were summarised from a longer source. Make one sketchnote outline from all of them.
If the notes list numbered items or an explicit list, keep every item in source order, up to 12 ideas. Do not collapse those list items into fewer themes.
If the notes have many unlisted points, group them into 5 to 8 themes and keep the smaller points in each theme's detail.
"""
${input.notes.trim()}
"""
`;
}

export interface PdfPromptInput {
  extractedText: string;
  fileName?: string;
  catalogue: IconCatalogueEntry[];
}

export function buildPdfHandoffPrompt(input: PdfPromptInput): string {
  const name = input.fileName?.trim();
  const heading = name ? `Article PDF text extracted on this device from ${name}:` : "Article PDF text extracted on this device:";
  return `${SHARED_RULES}${formatCatalogueForPrompt(input.catalogue)}

${heading}
"""
${input.extractedText.trim()}
"""
`;
}

export interface YoutubePromptInput {
  target: HandoffTarget;
  youtubeUrl: string;
  transcriptText?: string;
  catalogue: IconCatalogueEntry[];
}

export function buildYoutubeHandoffPrompt(input: YoutubePromptInput): string {
  const transcript = input.transcriptText?.trim() ?? "";
  const catalogue = formatCatalogueForPrompt(input.catalogue);
  if (transcript) {
    return `${SHARED_RULES}${catalogue}

YouTube video: ${input.youtubeUrl}

Transcript pasted by the user:
"""
${transcript}
"""
`;
  }
  if (input.target === "gemini") {
    return `${SHARED_RULES}${catalogue}

YouTube video: ${input.youtubeUrl}

Use the YouTube video at that link as the source. If you cannot read the video, say so in one short sentence and do not invent an outline.
`;
  }
  return `${SHARED_RULES}${catalogue}

YouTube video: ${input.youtubeUrl}

Try to use the YouTube video at that link as the source. If you cannot read the video, say so in one short sentence. The user can paste the transcript instead.
`;
}

export function sourceTooLongMessage(): string {
  return "This source is too long. Paste a shorter part, or split it.";
}

export function emptyPasteMessage(): string {
  return "Paste some text first.";
}

export { HANDOFF_CHAR_LIMIT, TRY_AGAIN_INSTRUCTION };
