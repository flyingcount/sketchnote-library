/**
 * Extract selectable text from an article PDF on the device.
 * The PDF file itself is never uploaded. Picture-only scans come back nearly empty
 * so Generate can offer local OCR or a paste fallback.
 */
import { readBlobArrayBuffer } from "./blob-bytes";

export const EMPTY_PDF_TEXT_MESSAGE =
  "This PDF is scanned images with no text layer. Try local text reading, or paste the article.";

export interface PdfTextItemLike {
  str?: string;
  hasEOL?: boolean;
}

/** Join pdf.js text items into readable lines. */
export function joinPdfTextItems(items: PdfTextItemLike[]): string {
  let out = "";
  for (const item of items) {
    const piece = typeof item.str === "string" ? item.str : "";
    if (piece) {
      if (out && !/\s$/.test(out) && !/^[\s,.;:!?)]/.test(piece)) out += " ";
      out += piece;
    }
    if (item.hasEOL && !out.endsWith("\n")) out += "\n";
  }
  return out;
}

/** Tidy extracted PDF text without dropping the article. */
export function cleanExtractedPdfText(text: string): string {
  return text
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export function countPdfTextChars(text: string): number {
  return cleanExtractedPdfText(text).replace(/\s+/g, "").length;
}

/** True when a PDF looks like a scan or picture-only export. */
export function isPdfTextTooEmpty(text: string): boolean {
  const cleaned = cleanExtractedPdfText(text);
  if (countPdfTextChars(cleaned) < 40) return true;
  const words = cleaned.split(/\s+/).filter(Boolean);
  return words.length < 8;
}

export async function extractPdfText(
  file: Blob,
  onProgress?: (page: number, total: number) => void,
): Promise<{ text: string; pageCount: number }> {
  const { cleanupPdfPage, openPdf } = await import("./pdf");
  const doc = await openPdf(await readBlobArrayBuffer(file));
  try {
    const pages: string[] = [];
    const total = doc.numPages;
    for (let pageNumber = 1; pageNumber <= total; pageNumber++) {
      onProgress?.(pageNumber, total);
      const page = await doc.getPage(pageNumber);
      try {
        const content = await page.getTextContent();
        const items = (content.items ?? []) as PdfTextItemLike[];
        const joined = joinPdfTextItems(items);
        if (joined.trim()) pages.push(joined);
      } finally {
        cleanupPdfPage(page);
      }
    }
    return { text: cleanExtractedPdfText(pages.join("\n\n")), pageCount: total };
  } finally {
    await doc.loadingTask.destroy();
  }
}
