/**
 * Turn pdf.js / Safari failures into a console log (no tokens) and a short
 * sentence a non-developer can act on.
 */

const TOKEN_LIKE = /(Bearer\s+)[A-Za-z0-9._\-+=/]+/gi;

export function sanitizePdfErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  return raw.replace(TOKEN_LIKE, "$1[redacted]");
}

export function logPdfOpenError(context: string, err: unknown): void {
  console.error(`[sketchnote-library] ${context}: ${sanitizePdfErrorMessage(err)}`);
}

/** Plain-language reason a PDF could not be opened. */
export function describePdfOpenError(err: unknown): string {
  const message = sanitizePdfErrorMessage(err).toLowerCase();
  if (
    message.includes("withresolvers") ||
    message.includes("promise.try") ||
    message.includes("is not a function") ||
    message.includes("undefined is not a function") ||
    message.includes("can't find variable")
  ) {
    return "this iPad's Safari could not run the PDF reader";
  }
  if (
    message.includes("invalid pdf") ||
    message.includes("invalidpdf") ||
    message.includes("missing pdf") ||
    message.includes("bad pdf")
  ) {
    return "the file is damaged or is not a real PDF";
  }
  if (
    message.includes("worker") ||
    message.includes("failed to fetch dynamically imported module") ||
    message.includes("importing a module script failed") ||
    message.includes("error loading dynamically imported module")
  ) {
    return "the PDF reader failed to start on this device";
  }
  if (message.includes("password")) {
    return "the PDF is locked with a password";
  }
  if (
    message.includes("canvas") ||
    message.includes("memory") ||
    message.includes("allocation") ||
    message.includes("out of memory")
  ) {
    return "this device ran out of drawing memory for the page";
  }
  return "the PDF reader could not open this file";
}

/** Plain-language reason a PDF page could not be drawn. */
export function describePdfRenderError(err: unknown): string {
  const message = sanitizePdfErrorMessage(err).toLowerCase();
  if (message.includes("rendering cancelled") || message.includes("canceled") || message.includes("cancelled")) {
    return "drawing this page was interrupted";
  }
  if (
    message.includes("transfertofixedlength") ||
    message.includes("withresolvers") ||
    message.includes("is not a function")
  ) {
    return "this iPad's Safari could not run the PDF reader";
  }
  if (message.includes("canvas") || message.includes("memory") || message.includes("allocation")) {
    return "this device ran out of drawing memory for the page";
  }
  return "this page could not be drawn";
}

export function skippedPdfMessage(fileName: string, err: unknown): string {
  logPdfOpenError(`Could not read PDF “${fileName}”`, err);
  return `Skipped “${fileName}” because ${describePdfOpenError(err)}.`;
}
