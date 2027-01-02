import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { describePdfOpenError, sanitizePdfErrorMessage, skippedPdfMessage } from "./pdf-errors";
import { installPdfPolyfills } from "./pdf-polyfills.mjs";

const root = path.resolve(import.meta.dirname, "../..");

/** Tiny one-page PDF that pdf.js can open. */
const MINI_PDF = new TextEncoder().encode(`%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents 4 0 R>>endobj
4 0 obj<</Length 44>>stream
BT /F1 12 Tf 20 100 Td (Hello) Tj ET
endstream
endobj
xref
0 5
0000000000 65535 f 
trailer<</Size 5/Root 1 0 R>>
startxref
0
%%EOF
`);

type Restore = () => void;

function stripSafari16Gaps(): Restore {
  const restorers: Restore[] = [];
  const hide = (obj: object, key: PropertyKey) => {
    const desc = Object.getOwnPropertyDescriptor(obj, key);
    restorers.push(() => {
      if (desc) Object.defineProperty(obj, key, desc);
      else delete (obj as Record<PropertyKey, unknown>)[key];
    });
    try {
      delete (obj as Record<PropertyKey, unknown>)[key];
    } catch {
      Object.defineProperty(obj, key, { configurable: true, writable: true, value: undefined });
    }
  };

  hide(Promise, "withResolvers");
  hide(Promise, "try");
  if ("Iterator" in globalThis) hide(globalThis, "Iterator");
  hide(URL, "parse");
  hide(Uint8Array.prototype, "toHex");
  hide(Uint8Array, "fromHex");
  hide(Uint8Array.prototype, "toBase64");
  hide(Uint8Array, "fromBase64");
  hide(Map, "groupBy");
  if (typeof ReadableStream !== "undefined") {
    hide(ReadableStream.prototype, Symbol.asyncIterator);
    hide(ReadableStream.prototype, "values");
  }
  return () => {
    for (const restore of restorers.reverse()) restore();
  };
}

async function openMiniPdf() {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({
    data: MINI_PDF.slice(),
    useSystemFonts: true,
  });
  const doc = await task.promise;
  const pages = doc.numPages;
  await task.destroy();
  return pages;
}

describe("Safari 16 pdf.js compatibility", () => {
  let restore: Restore | null = null;

  afterEach(() => {
    restore?.();
    restore = null;
    installPdfPolyfills();
  });

  it("fails to open a PDF when Promise.withResolvers is missing, matching iPadOS 16", async () => {
    restore = stripSafari16Gaps();
    expect(typeof Promise.withResolvers).toBe("undefined");
    await expect(openMiniPdf()).rejects.toThrow(/withResolvers/i);
  });

  it("opens a PDF after Safari 16 polyfills are installed", async () => {
    restore = stripSafari16Gaps();
    installPdfPolyfills();
    expect(typeof Promise.withResolvers).toBe("function");
    expect(typeof Promise.try).toBe("function");
    expect(
      typeof (ReadableStream.prototype as unknown as { [Symbol.asyncIterator]?: unknown })[Symbol.asyncIterator],
    ).toBe("function");
    await expect(openMiniPdf()).resolves.toBe(1);
  });

  it("loads Safari 16 polyfills before the pdf.js worker body", () => {
    const entry = readFileSync(path.join(root, "public/pdfjs/pdf.worker.min.mjs"), "utf8");
    const polyfill = readFileSync(path.join(root, "public/pdfjs/pdf-polyfills.mjs"), "utf8");
    const impl = readFileSync(path.join(root, "public/pdfjs/pdf.worker.impl.min.mjs"), "utf8");
    expect(entry.indexOf('import "./pdf-polyfills.mjs"')).toBeGreaterThanOrEqual(0);
    expect(entry.indexOf('import "./pdf-polyfills.mjs"')).toBeLessThan(entry.indexOf('import "./pdf.worker.impl.min.mjs"'));
    expect(polyfill).toContain("withResolvers");
    expect(polyfill).toContain("Symbol.asyncIterator");
    expect(polyfill).toContain("transferToFixedLength");
    expect(impl).toContain("Promise.withResolvers");
    expect(impl).toContain("transferToFixedLength");
  });
});

describe("PDF skip messages", () => {
  it("explains a Safari PDF reader failure in plain words and hides tokens", () => {
    const err = new TypeError("Promise.withResolvers is not a function Bearer abc.def.ghi");
    expect(sanitizePdfErrorMessage(err)).not.toContain("abc.def.ghi");
    expect(describePdfOpenError(err)).toBe("this iPad's Safari could not run the PDF reader");
    expect(skippedPdfMessage("scan.pdf", err)).toBe(
      "Skipped “scan.pdf” because this iPad's Safari could not run the PDF reader.",
    );
  });
});
