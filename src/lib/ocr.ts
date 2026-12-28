/**
 * Pure domain helpers for Phase 3 handwriting OCR search and automatic tag suggestions.
 *
 * Kept free of React, DOM, and Tesseract imports so every rule and pixel transform is
 * straightforward to unit-test.
 */
import { normalizeTag, normalizeTags } from "./library";

const STOP_WORDS = new Set([
  "the", "and", "for", "that", "this", "with", "from", "have", "has", "had", "was", "were",
  "are", "but", "not", "you", "your", "our", "out", "all", "can", "will", "just", "into",
  "over", "under", "about", "after", "before", "between", "through", "during", "without",
  "within", "along", "across", "behind", "beyond", "plus", "except", "upon", "than", "then",
  "when", "where", "what", "which", "while", "who", "whom", "whose", "why", "how", "each",
  "every", "both", "few", "more", "most", "other", "some", "such", "only", "own", "same",
  "too", "very", "also", "back", "even", "still", "well", "way", "new", "now", "one", "two",
  "three", "four", "five", "first", "second", "third", "next", "last", "many", "much",
  "make", "made", "take", "took", "give", "gave", "keep", "kept", "need", "needs", "want",
  "use", "used", "using", "work", "like", "good", "best", "better", "here", "there", "they",
  "them", "their", "these", "those", "its", "she", "her", "his", "him", "been", "being",
  "does", "did", "doing", "done", "would", "could", "should", "may", "might", "must",
  "page", "note", "notes", "sketchnote", "sketchnotes", "img", "scan", "pdf", "jpg", "png",
]);

/**
 * Clean raw OCR output: normalise line breaks, collapse stray spaces, and drop lines
 * that contain only punctuation or single stray characters from paper speckles.
 */
export function cleanOcrText(raw: string): string {
  if (!raw) return "";
  const lines = raw
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter((line) => {
      if (!line) return false;
      // Drop pure-symbol or single-character speckle lines.
      const lettersOrDigits = line.replace(/[^\p{L}\p{N}]/gu, "");
      return lettersOrDigits.length >= 2;
    });
  return lines.join("\n").trim();
}

function isPlausibleWord(word: string): boolean {
  if (word.length < 3 || word.length > 28) return false;
  if (STOP_WORDS.has(word)) return false;
  if (/^\d+$/.test(word)) return false;
  // Require mostly letters so garbled OCR symbol runs don't become tags.
  if (!/^[a-z][a-z0-9-]*[a-z0-9]$/.test(word)) return false;
  // Filter out strings with 4+ identical characters in a row (common line/box artifact).
  if (/(.)\1{3,}/.test(word)) return false;
  // Require at least one vowel (a, e, i, o, u, y) unless it's a known short acronym.
  if (!/[aeiouy]/.test(word)) return false;
  return true;
}

export interface TagSuggestionInput {
  ocrText: string;
  title?: string;
  source?: string;
  /** Tags already on this sketchnote (excluded from suggestions). */
  existingTags?: string[];
  /** Tags already used elsewhere in the user's library (boosted for taxonomy consistency). */
  libraryTags?: string[];
  maxSuggestions?: number;
}

/**
 * Suggest normalised tags from extracted handwriting text (and optional title/source).
 *
 * Prioritises:
 * 1. Existing library tags that appear in the text (keeps personal tags consistent).
 * 2. Words that appear in short heading-like lines or repeatedly across the scan.
 */
export function suggestTagsFromOcr(input: TagSuggestionInput): string[] {
  const max = Math.max(0, input.maxSuggestions ?? 6);
  if (max === 0) return [];

  const existing = new Set(normalizeTags(input.existingTags));
  const librarySet = new Set(normalizeTags(input.libraryTags));

  const cleanedOcr = cleanOcrText(input.ocrText);
  const combined = [input.title ?? "", input.source ?? "", cleanedOcr].filter(Boolean).join("\n");
  if (!combined.trim()) return [];

  const scores = new Map<string, number>();
  const addScore = (rawTag: string, delta: number) => {
    const tag = normalizeTag(rawTag);
    if (!tag || existing.has(tag)) return;
    scores.set(tag, (scores.get(tag) ?? 0) + delta);
  };

  // 1. Check multi-word and single-word existing library tags against the folded text.
  const foldedCombined = ` ${combined.toLowerCase().replace(/[^\p{L}\p{N}\s-]+/gu, " ").replace(/\s+/g, " ")} `;
  for (const libTag of librarySet) {
    if (existing.has(libTag)) continue;
    if (foldedCombined.includes(` ${libTag} `)) {
      // Strong boost so known personal tags surface first.
      addScore(libTag, libTag.includes(" ") ? 10 : 6);
    }
  }

  // 2. Score words from each line, giving extra weight to short heading-like lines.
  const lines = cleanedOcr.split("\n");
  lines.forEach((line, lineIndex) => {
    const words = line
      .toLowerCase()
      .replace(/[^a-z0-9\s-]+/g, " ")
      .split(/\s+/)
      .map((w) => w.replace(/^-+|-+$/g, ""))
      .filter(isPlausibleWord);
    const isHeadingLine = lineIndex === 0 && words.length > 0 && words.length <= 6;
    for (const word of words) {
      addScore(word, isHeadingLine ? 2.5 : 1);
    }
  });

  // 3. Lightly score title/source keywords when OCR also had text.
  if (cleanedOcr.length > 0) {
    const metaWords = `${input.title ?? ""} ${input.source ?? ""}`
      .toLowerCase()
      .replace(/[^a-z0-9\s-]+/g, " ")
      .split(/\s+/)
      .map((w) => w.replace(/^-+|-+$/g, ""))
      .filter(isPlausibleWord);
    for (const word of metaWords) {
      // Boost words corroborated by OCR or existing library tags.
      if (scores.has(word) || librarySet.has(word)) {
        addScore(word, 2);
      }
    }
  }

  return [...scores.entries()]
    .filter(([tag, score]) => score >= 1.5 || librarySet.has(tag))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([tag]) => tag);
}

/**
 * Pure pixel preprocessing for paper scans before running OCR.
 *
 * Converts warm/grey paper scans into high-contrast greyscale where the paper background
 * is lifted to crisp white (255) and pen/pencil handwriting stays dark, improving
 * recognition on photographed and unevenly lit sketchbook pages.
 */
export function preprocessImageForOcr(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): Uint8ClampedArray {
  const pixelCount = width * height;
  const out = new Uint8ClampedArray(rgba.length);
  if (pixelCount === 0) return out;

  // Build luminance histogram to find the paper white point (85th percentile) and ink black point (3rd percentile).
  const lum = new Uint8Array(pixelCount);
  const hist = new Uint32Array(256);
  for (let i = 0; i < pixelCount; i++) {
    const off = i * 4;
    const a = rgba[off + 3];
    // Composite transparent pixels over white paper.
    const r = a === 255 ? rgba[off] : Math.round((rgba[off] * a + 255 * (255 - a)) / 255);
    const g = a === 255 ? rgba[off + 1] : Math.round((rgba[off + 1] * a + 255 * (255 - a)) / 255);
    const b = a === 255 ? rgba[off + 2] : Math.round((rgba[off + 2] * a + 255 * (255 - a)) / 255);
    const y = Math.min(255, Math.max(0, Math.round(0.299 * r + 0.587 * g + 0.114 * b)));
    lum[i] = y;
    hist[y]++;
  }

  const percentile = (p: number): number => {
    const target = Math.floor(pixelCount * p);
    let acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= target) return v;
    }
    return 255;
  };

  const paperWhite = Math.max(120, percentile(0.85));
  const inkBlack = Math.min(paperWhite - 30, percentile(0.03));
  const span = Math.max(1, paperWhite - inkBlack);

  for (let i = 0; i < pixelCount; i++) {
    const y = lum[i];
    // Stretch [inkBlack, paperWhite] -> [0, 255] with a gentle gamma curve that darkens pencil strokes.
    const norm = Math.min(1, Math.max(0, (y - inkBlack) / span));
    const boosted = norm > 0.88 ? 255 : Math.round(Math.pow(norm, 1.25) * 255);
    const off = i * 4;
    out[off] = boosted;
    out[off + 1] = boosted;
    out[off + 2] = boosted;
    out[off + 3] = 255;
  }

  return out;
}
