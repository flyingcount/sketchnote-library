/**
 * Decide which Generate source Azure should read. The selected tab wins, so a
 * loaded PDF is used only while Article PDF is selected. YouTube is never used
 * as a fallback for a PDF.
 */
import { isPdfTextTooEmpty } from "./generate-pdf";
import { emptyPasteMessage } from "./generate-prompt";
import type { GenerateSession, GenerateSourceKind } from "./generate-session";
import { invalidYouTubeMessage, parseYouTubeVideoId } from "./generate-youtube";

export const PDF_STILL_READING_MESSAGE = "Still reading the PDF. Wait until the page count finishes.";
export const PDF_FILE_UNREADABLE_MESSAGE =
  "This phone could not read the chosen PDF. Choose the file again, then tap Generate outline.";
export const PDF_CHOOSE_AGAIN_MESSAGE = "Choose an article PDF, wait until the text is read, then tap Generate outline.";

export function pdfReadProgressLabel(page: number, total: number): string {
  return `Reading PDF... page ${page} of ${total}`;
}

export function azureSourceCaption(session: GenerateSession): string {
  if (session.sourceKind === "pdf") {
    return session.pdfFileName ? `Using the loaded PDF: ${session.pdfFileName}` : "Using an article PDF";
  }
  if (session.sourceKind === "youtube") return "Using the YouTube link";
  return "Using the pasted text";
}

export function pdfTextIsReady(text: string): boolean {
  return Boolean(text.trim()) && !isPdfTextTooEmpty(text);
}

export type LocalAzureSource =
  | { ok: true; kind: GenerateSourceKind; text: string }
  | { ok: true; kind: "youtube"; text: ""; needsTranscript: true; youtubeUrl: string }
  | { ok: false; message: string; pdfEmpty?: boolean };

/** Resolve paste/PDF text already on the device. YouTube may still need a transcript fetch. */
export function resolveLocalAzureSource(
  session: GenerateSession,
  options: { pdfBusy?: boolean } = {},
): LocalAzureSource {
  if (session.sourceKind === "pdf") {
    if (options.pdfBusy) return { ok: false, message: PDF_STILL_READING_MESSAGE };
    if (pdfTextIsReady(session.extractedText)) {
      return { ok: true, kind: "pdf", text: session.extractedText };
    }
    if (session.pdfFileName || session.extractedText.trim()) {
      return { ok: false, message: "", pdfEmpty: true };
    }
    return { ok: false, message: PDF_CHOOSE_AGAIN_MESSAGE };
  }

  if (session.sourceKind === "youtube") {
    const videoId = parseYouTubeVideoId(session.youtubeUrl);
    if (!videoId) return { ok: false, message: invalidYouTubeMessage() };
    if (session.transcriptText.trim()) {
      return { ok: true, kind: "youtube", text: session.transcriptText };
    }
    return { ok: true, kind: "youtube", text: "", needsTranscript: true, youtubeUrl: session.youtubeUrl };
  }

  if (!session.sourceText.trim()) return { ok: false, message: emptyPasteMessage() };
  return { ok: true, kind: "paste", text: session.sourceText };
}
