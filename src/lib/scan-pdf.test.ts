import { describe, expect, it } from "vitest";
import { sniffMimeType } from "./files";
import { buildJpegPdf, parseJpegSize } from "./scan-pdf";

/** Minimal JPEG with SOI, optional APP0, SOF0, and EOI. Enough for size parsing. */
function fakeJpeg(width: number, height: number, components: 1 | 3 = 3): Uint8Array {
  const sofPayload = 1 + 2 + 2 + 1 + components * 3;
  const app0 = [0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
  const sof = [
    0xff,
    0xc0,
    (sofPayload + 2) >> 8,
    (sofPayload + 2) & 0xff,
    0x08,
    (height >> 8) & 0xff,
    height & 0xff,
    (width >> 8) & 0xff,
    width & 0xff,
    components,
  ];
  for (let c = 1; c <= components; c++) sof.push(c, 0x11, 0x00);
  return new Uint8Array([0xff, 0xd8, ...app0, ...sof, 0xff, 0xd9]);
}

function pdfText(bytes: Uint8Array): string {
  return new TextDecoder("latin1").decode(bytes);
}

function readXrefOffsets(bytes: Uint8Array): number[] {
  const text = pdfText(bytes);
  const startxref = text.lastIndexOf("startxref\n");
  expect(startxref).toBeGreaterThan(-1);
  const xrefAt = Number(text.slice(startxref + "startxref\n".length).split("\n")[0]);
  expect(text.slice(xrefAt, xrefAt + 4)).toBe("xref");
  const lines = text.slice(xrefAt).split("\n");
  const size = Number(lines[1].split(" ")[1]);
  const offsets: number[] = [];
  for (let i = 1; i < size; i++) {
    offsets.push(Number(lines[2 + i].slice(0, 10)));
  }
  return offsets;
}

describe("parseJpegSize", () => {
  it("reads baseline RGB SOF0 width and height", () => {
    expect(parseJpegSize(fakeJpeg(640, 480))).toEqual({ width: 640, height: 480, components: 3 });
  });

  it("reads grayscale SOF0 and skips APP0", () => {
    expect(parseJpegSize(fakeJpeg(32, 16, 1))).toEqual({ width: 32, height: 16, components: 1 });
  });

  it("rejects a non-JPEG and a JPEG with no SOF", () => {
    expect(() => parseJpegSize(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toThrow(/FF D8 FF/);
    const noSof = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01,
      0x00, 0x00, 0xff, 0xd9,
    ]);
    expect(() => parseJpegSize(noSof)).toThrow(/SOF/);
  });
});

describe("buildJpegPdf", () => {
  it("starts with %PDF- and sniffs as application/pdf", () => {
    const pdf = buildJpegPdf([fakeJpeg(8, 8)]);
    expect(pdfText(pdf).startsWith("%PDF-")).toBe(true);
    expect(sniffMimeType(pdf)).toBe("application/pdf");
  });

  it("writes one page per JPEG, in order", () => {
    const pdf = buildJpegPdf([fakeJpeg(10, 20), fakeJpeg(30, 40), fakeJpeg(50, 60)]);
    const text = pdfText(pdf);
    expect(text).toContain("/Count 3");
    expect(text.match(/\/Type \/Page /g)?.length).toBe(3);
  });

  it("gives mixed JPEG sizes their own page boxes", () => {
    const pdf = buildJpegPdf([fakeJpeg(100, 200), fakeJpeg(300, 150)]);
    const text = pdfText(pdf);
    expect(text).toContain("/MediaBox [0 0 100 200]");
    expect(text).toContain("/MediaBox [0 0 300 150]");
    expect(text).toContain("/Width 100 /Height 200");
    expect(text).toContain("/Width 300 /Height 150");
  });

  it("rejects a non-JPEG or truncated JPEG", () => {
    expect(() => buildJpegPdf([new Uint8Array([0x00, 0x01, 0x02])])).toThrow(/Page 1/);
    const truncated = fakeJpeg(40, 40).subarray(0, 8);
    expect(() => buildJpegPdf([fakeJpeg(8, 8), truncated])).toThrow(/Page 2/);
    expect(() => buildJpegPdf([])).toThrow(/at least one/);
  });

  it("lands xref offsets on obj markers", () => {
    const pdf = buildJpegPdf([fakeJpeg(12, 18), fakeJpeg(9, 9, 1)]);
    const text = pdfText(pdf);
    const offsets = readXrefOffsets(pdf);
    expect(offsets.length).toBe(8);
    offsets.forEach((offset, index) => {
      const id = index + 1;
      expect(text.slice(offset, offset + `${id} 0 obj`.length)).toBe(`${id} 0 obj`);
    });
    expect(text).toContain("/Filter /DCTDecode");
    expect(text).toContain("/ColorSpace /DeviceGray");
    expect(text).toContain("/ColorSpace /DeviceRGB");
  });
});
