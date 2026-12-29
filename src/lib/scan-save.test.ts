import { describe, expect, it } from "vitest";
import { luminance, type PixelBuffer } from "./snip-cleanup";
import {
  canChooseCombinedScanSave,
  combinedScanFileName,
  combinedScanTitle,
  defaultScanSaveMode,
  defaultScanSaveNotebookId,
  nextScanPageNumber,
  offersCombinedScanSave,
  outputSizeForScan,
  processScanBuffer,
  resolveCombinedScanTitle,
  resolveScanSaveMode,
  scanFileName,
  scansSavedMessage,
  scanTitle,
} from "./scan-save";

describe("scan titles", () => {
  it("names pages Scan YYYY-MM-DD (n)", () => {
    expect(scanTitle("2026-12-28", 1)).toBe("Scan 2026-12-28 (1)");
    expect(scanTitle("2026-12-28", 3)).toBe("Scan 2026-12-28 (3)");
    expect(scanFileName("2026-12-28", 2)).toBe("scan-2026-12-28-2.jpg");
  });

  it("continues numbering from titles already in the library", () => {
    expect(nextScanPageNumber(["Meeting notes", "Scan 2026-12-28 (1)", "Scan 2026-12-28 (2)"], "2026-12-28")).toBe(3);
    expect(nextScanPageNumber(["Scan 2026-12-27 (9)"], "2026-12-28")).toBe(1);
  });

  it("ignores a combined title Scan YYYY-MM-DD and still continues Scan YYYY-MM-DD (n)", () => {
    expect(nextScanPageNumber(["Scan 2026-12-28"], "2026-12-28")).toBe(1);
    expect(
      nextScanPageNumber(["Scan 2026-12-28", "Scan 2026-12-28 (1)", "Scan 2026-12-28 (2)"], "2026-12-28"),
    ).toBe(3);
  });
});

describe("combined scan titles and file names", () => {
  it("defaults the combined title to Scan YYYY-MM-DD", () => {
    expect(combinedScanTitle("2026-12-28")).toBe("Scan 2026-12-28");
  });

  it("keeps a trimmed user title and falls back when the field is blank", () => {
    expect(resolveCombinedScanTitle("  Talk notes  ", "2026-12-28")).toBe("Talk notes");
    expect(resolveCombinedScanTitle("", "2026-12-28")).toBe("Scan 2026-12-28");
    expect(resolveCombinedScanTitle("   ", "2026-12-28")).toBe("Scan 2026-12-28");
    expect(resolveCombinedScanTitle(null, "2026-12-28")).toBe("Scan 2026-12-28");
  });

  it("names the PDF from the date and de-duplicates with -2", () => {
    expect(combinedScanFileName("2026-12-28")).toBe("scan-2026-12-28.pdf");
    expect(combinedScanFileName("2026-12-28", ["scan-2026-12-28-1.jpg", "notes.pdf"])).toBe("scan-2026-12-28.pdf");
    expect(combinedScanFileName("2026-12-28", ["scan-2026-12-28.pdf"])).toBe("scan-2026-12-28-2.pdf");
    expect(combinedScanFileName("2026-12-28", ["scan-2026-12-28.pdf", "scan-2026-12-28-2.pdf"])).toBe(
      "scan-2026-12-28-3.pdf",
    );
  });
});

describe("scan save mode", () => {
  it("never offers the combined choice for one page and offers it for two pages", () => {
    expect(offersCombinedScanSave(1)).toBe(false);
    expect(offersCombinedScanSave(0)).toBe(false);
    expect(offersCombinedScanSave(2)).toBe(true);
    expect(offersCombinedScanSave(3)).toBe(true);
    expect(defaultScanSaveMode()).toBe("separate");
  });

  it("keeps a one-page save on separate pages and lets a batch pick combined", () => {
    expect(resolveScanSaveMode(1, "combined")).toBe("separate");
    expect(resolveScanSaveMode(2, "combined")).toBe("combined");
    expect(resolveScanSaveMode(2, "separate")).toBe("separate");
    expect(resolveScanSaveMode(2, null)).toBe("separate");
  });

  it("stays on separate pages after a partial JPEG save from this batch", () => {
    expect(canChooseCombinedScanSave(3, 0)).toBe(true);
    expect(canChooseCombinedScanSave(3, 1)).toBe(false);
    expect(resolveScanSaveMode(3, "combined", 1)).toBe("separate");
  });
});

describe("scans saved message", () => {
  it("says one sketchnote with N pages for a combined PDF", () => {
    expect(scansSavedMessage([{ kind: "pdf", pageCount: 3 }])).toBe("Saved 1 sketchnote with 3 pages.");
    expect(scansSavedMessage([{ kind: "pdf", pageCount: 2 }])).toBe("Saved 1 sketchnote with 2 pages.");
  });

  it("keeps the scanned-pages message for separate JPEG pages", () => {
    expect(scansSavedMessage([{ kind: "image", pageCount: 1 }])).toBe("Saved 1 scanned page.");
    expect(
      scansSavedMessage([
        { kind: "image", pageCount: 1 },
        { kind: "image", pageCount: 1 },
        { kind: "image", pageCount: 1 },
      ]),
    ).toBe("Saved 3 scanned pages.");
  });
});

describe("default scan notebook", () => {
  const notebooks = [{ id: "nb-talks" }, { id: "nb-books" }];

  it("uses a notebook filter id when that notebook still exists", () => {
    expect(defaultScanSaveNotebookId("nb-talks", notebooks)).toBe("nb-talks");
  });

  it("turns all, unfiled, and unknown ids into Unfiled", () => {
    expect(defaultScanSaveNotebookId("all", notebooks)).toBeUndefined();
    expect(defaultScanSaveNotebookId("unfiled", notebooks)).toBeUndefined();
    expect(defaultScanSaveNotebookId("nb-missing", notebooks)).toBeUndefined();
    expect(defaultScanSaveNotebookId("nb-talks", [])).toBeUndefined();
    expect(defaultScanSaveNotebookId(undefined, notebooks)).toBeUndefined();
  });
});

describe("scan output size", () => {
  it("caps a huge warped page at the long-edge limit", () => {
    const size = outputSizeForScan({
      tl: { x: 0, y: 0 },
      tr: { x: 6999, y: 0 },
      br: { x: 6999, y: 3499 },
      bl: { x: 0, y: 3499 },
    });
    expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(3500);
    expect(size.width).toBe(3500);
  });
});

describe("processScanBuffer", () => {
  it("warps a page and lifts paper when Paper boost is on", () => {
    const width = 60;
    const height = 40;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let p = 0; p < width * height; p++) {
      data[p * 4] = 210;
      data[p * 4 + 1] = 202;
      data[p * 4 + 2] = 186;
      data[p * 4 + 3] = 255;
    }
    const src: PixelBuffer = { width, height, data };
    const out = processScanBuffer(
      src,
      { tl: { x: 0, y: 0 }, tr: { x: 59, y: 0 }, br: { x: 59, y: 39 }, bl: { x: 0, y: 39 } },
      true,
    );
    const i = (4 * out.width + 4) * 4;
    expect(luminance(out.data[i], out.data[i + 1], out.data[i + 2])).toBeGreaterThan(235);
    expect(out.data[i + 3]).toBe(255);
  });
});
