/**
 * Safe upload validation: accepted types, size limits, and magic-byte sniffing so a
 * renamed or mislabelled file is rejected before it reaches pdf.js or the canvas.
 */
import { readBlobBytes } from "./blob-bytes";
import { detectMimeType } from "./library";

/** Largest file accepted per upload (scanned multi-page PDFs can be big). */
export const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;

export const ACCEPT_ATTRIBUTE = ".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp";

export type UploadCheck = { ok: true; mimeType: string } | { ok: false; reason: string };

/** Identify a file from its first bytes. Returns null when the signature is unknown. */
export function sniffMimeType(bytes: Uint8Array): string | null {
  if (bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return "application/pdf"; // %PDF
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

/** Check name/type and size before reading the file. */
export function checkUploadBasics(file: { name: string; type?: string; size: number }): UploadCheck {
  const declared = detectMimeType(file);
  if (!declared) return { ok: false, reason: "is not a PDF, PNG, JPG, or WebP file" };
  if (file.size <= 0) return { ok: false, reason: "is empty" };
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, reason: "is larger than 200 MB" };
  return { ok: true, mimeType: declared };
}

/** Full check including magic bytes. The sniffed type wins over the declared one. */
export async function validateUpload(file: File): Promise<UploadCheck> {
  const basics = checkUploadBasics(file);
  if (!basics.ok) return basics;
  const head = await readBlobBytes(file, 0, 16);
  const sniffed = sniffMimeType(head);
  if (!sniffed) return { ok: false, reason: "does not look like a real PDF or image" };
  return { ok: true, mimeType: sniffed };
}

/**
 * Generate PDFs from Android pickers sometimes arrive with no .pdf name and a
 * generic type such as application/octet-stream. Trust the %PDF signature.
 */
export async function validateGeneratePdf(file: File): Promise<UploadCheck> {
  if (file.size <= 0) return { ok: false, reason: "is empty" };
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, reason: "is larger than 200 MB" };
  const head = await readBlobBytes(file, 0, 16);
  if (sniffMimeType(head) === "application/pdf") return { ok: true, mimeType: "application/pdf" };
  const basics = checkUploadBasics(file);
  if (!basics.ok) return basics;
  return { ok: false, reason: "does not look like a real PDF" };
}

/** Copy the picked bytes at once so Android cannot empty the File after the picker closes. */
export async function snapshotUploadFile(file: File, fallbackName = "article.pdf"): Promise<File> {
  const { readBlobArrayBuffer } = await import("./blob-bytes");
  const buffer = await readBlobArrayBuffer(file);
  const name = file.name?.trim() || fallbackName;
  const type = file.type && file.type !== "application/octet-stream" ? file.type : "application/pdf";
  return new File([buffer], name, { type, lastModified: file.lastModified || Date.now() });
}

/** Largest backup file accepted on import. */
export const MAX_BACKUP_BYTES = 1024 * 1024 * 1024;
