import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { describePdfRenderError } from "./pdf-errors";
import { installPdfPolyfills } from "./pdf-polyfills.mjs";

const root = path.resolve(import.meta.dirname, "../..");

const TEXT_PDF = new TextEncoder().encode(`%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 400]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 55>>stream
BT /F1 24 Tf 40 200 Td (Sketchnote text layer) Tj ET
endstream
endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
xref
0 6
0000000000 65535 f 
trailer<</Size 6/Root 1 0 R>>
startxref
0
%%EOF
`);

type Restore = () => void;

function hide(obj: object, key: PropertyKey, restorers: Restore[]) {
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
}

describe("Safari 16 PDF page drawing", () => {
  let restore: Restore | null = null;

  afterEach(() => {
    restore?.();
    restore = null;
    installPdfPolyfills();
  });

  it("polyfills ArrayBuffer.transferToFixedLength used by the pdf.js worker fonts", () => {
    const restorers: Restore[] = [];
    hide(ArrayBuffer.prototype, "transferToFixedLength", restorers);
    hide(ArrayBuffer.prototype, "transfer", restorers);
    restore = () => {
      for (const fn of restorers.reverse()) fn();
    };
    expect(typeof ArrayBuffer.prototype.transferToFixedLength).toBe("undefined");
    installPdfPolyfills();
    expect(typeof ArrayBuffer.prototype.transferToFixedLength).toBe("function");
    const buffer = new ArrayBuffer(8);
    new Uint8Array(buffer).set([1, 2, 3, 4, 5, 6, 7, 8]);
    const trimmed = buffer.transferToFixedLength(4);
    expect(trimmed.byteLength).toBe(4);
    expect([...new Uint8Array(trimmed)]).toEqual([1, 2, 3, 4]);
  });

  it("loads a text-layer PDF after Safari 16 font APIs are polyfilled", async () => {
    const restorers: Restore[] = [];
    hide(Promise, "withResolvers", restorers);
    hide(ArrayBuffer.prototype, "transferToFixedLength", restorers);
    hide(ArrayBuffer.prototype, "transfer", restorers);
    restore = () => {
      for (const fn of restorers.reverse()) fn();
    };
    installPdfPolyfills();
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = pdfjs.getDocument({ data: TEXT_PDF.slice(), useSystemFonts: true });
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const ops = await page.getOperatorList();
    expect(ops.fnArray.length).toBeGreaterThan(0);
    await task.destroy();
  });

  it("ships the transferToFixedLength polyfill in the worker copy", () => {
    const polyfill = readFileSync(path.join(root, "src/lib/pdf-polyfills.mjs"), "utf8");
    expect(polyfill).toContain("transferToFixedLength");
    expect(polyfill).toContain("AbortSignal");
  });

  it("explains a blank-page draw failure in plain words", () => {
    expect(describePdfRenderError(new TypeError("ArrayBuffer.transferToFixedLength is not a function"))).toBe(
      "this iPad's Safari could not run the PDF reader",
    );
    expect(describePdfRenderError(new Error("Canvas area exceeds the maximum limit"))).toBe(
      "this device ran out of drawing memory for the page",
    );
  });

  it("does not start Fit page from a 1×1 placeholder size", () => {
    const viewer = readFileSync(path.join(root, "src/components/viewer-app.tsx"), "utf8");
    expect(viewer).toContain("pageSize.page === page");
    expect(viewer).toContain("currentPageSize && container.width > 0");
    expect(viewer).toContain('data-testid="page-retry"');
    expect(viewer).toContain("This page could not be drawn");
  });
});
