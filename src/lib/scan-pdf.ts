/**
 * Zero-dependency JPEG-page PDF writer for camera scans.
 *
 * Reads each JPEG's SOF size, then writes a PDF 1.4 file whose pages are those
 * images. No fonts, outlines, encryption, or incremental updates.
 */

export interface JpegSize {
  width: number;
  height: number;
  /** 1 = DeviceGray, 3 = DeviceRGB. */
  components: number;
}

const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;
const TEM = 0x01;
const SOF0 = 0xc0;
const SOF1 = 0xc1;
const SOF2 = 0xc2;

function isStandaloneMarker(marker: number): boolean {
  return marker === TEM || marker === SOI || marker === EOI || (marker >= 0xd0 && marker <= 0xd7);
}

function isSofMarker(marker: number): boolean {
  return marker === SOF0 || marker === SOF1 || marker === SOF2;
}

function isOtherSofMarker(marker: number): boolean {
  return (
    (marker >= 0xc0 && marker <= 0xcf) &&
    marker !== 0xc4 &&
    marker !== 0xc8 &&
    marker !== 0xcc &&
    !isSofMarker(marker)
  );
}

/**
 * Read width, height, and component count from a JPEG SOF0 / SOF1 / SOF2 marker.
 * Throws when the bytes are not a JPEG (`FF D8 FF`) or have no usable size.
 */
export function parseJpegSize(bytes: Uint8Array): JpegSize {
  if (bytes.length < 3 || bytes[0] !== 0xff || bytes[1] !== SOI || bytes[2] !== 0xff) {
    throw new Error("JPEG is missing the FF D8 FF signature");
  }

  let i = 2;
  while (i < bytes.length) {
    if (bytes[i] !== 0xff) {
      throw new Error("JPEG has no SOF size");
    }
    while (i < bytes.length && bytes[i] === 0xff) i++;
    if (i >= bytes.length) throw new Error("JPEG is truncated before SOF");
    const marker = bytes[i++];

    if (isStandaloneMarker(marker)) {
      if (marker === EOI) throw new Error("JPEG has no SOF size");
      continue;
    }

    if (i + 1 >= bytes.length) throw new Error("JPEG is truncated before SOF");
    const length = (bytes[i] << 8) | bytes[i + 1];
    if (length < 2 || i + length > bytes.length) throw new Error("JPEG is truncated before SOF");

    if (isSofMarker(marker)) {
      if (length < 8) throw new Error("JPEG SOF segment is too short");
      const precision = bytes[i + 2];
      const height = (bytes[i + 3] << 8) | bytes[i + 4];
      const width = (bytes[i + 5] << 8) | bytes[i + 6];
      const components = bytes[i + 7];
      if (precision !== 8) throw new Error("JPEG sample precision must be 8 bits");
      if (width < 1 || height < 1) throw new Error("JPEG has no SOF size");
      if (components !== 1 && components !== 3) {
        throw new Error("JPEG must be grayscale or RGB");
      }
      return { width, height, components };
    }

    if (isOtherSofMarker(marker)) throw new Error("JPEG SOF marker is not SOF0, SOF1, or SOF2");
    if (marker === SOS) throw new Error("JPEG has no SOF size");
    i += length;
  }

  throw new Error("JPEG has no SOF size");
}

function encodeAscii(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function concat(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function xrefEntry(offset: number, generation: number, flag: "n" | "f"): string {
  return `${String(offset).padStart(10, "0")} ${String(generation).padStart(5, "0")} ${flag} \n`;
}

function pageObjectId(index: number): number {
  return 3 + index * 3;
}

function contentObjectId(index: number): number {
  return 4 + index * 3;
}

function imageObjectId(index: number): number {
  return 5 + index * 3;
}

/**
 * Build a PDF 1.4 file whose pages are the given JPEGs, in order.
 * Each page MediaBox matches that JPEG's pixel size.
 */
export function buildJpegPdf(jpegs: readonly Uint8Array[]): Uint8Array {
  if (jpegs.length === 0) throw new Error("PDF needs at least one JPEG page");

  const parsed = jpegs.map((jpeg, index) => {
    try {
      return parseJpegSize(jpeg);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "invalid JPEG";
      throw new Error(`Page ${index + 1}: ${reason}`);
    }
  });

  const objects: Uint8Array[] = [];
  const kids = parsed.map((_, index) => `${pageObjectId(index)} 0 R`).join(" ");

  objects.push(encodeAscii("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n"));
  objects.push(
    encodeAscii(`2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${parsed.length} >>\nendobj\n`),
  );

  for (let index = 0; index < parsed.length; index++) {
    const jpeg = jpegs[index];
    const { width, height, components } = parsed[index];
    const colorSpace = components === 1 ? "/DeviceGray" : "/DeviceRGB";
    const pageId = pageObjectId(index);
    const contentId = contentObjectId(index);
    const imageId = imageObjectId(index);
    const content = `q\n${width} 0 0 ${height} 0 0 cm\n/Im0 Do\nQ\n`;
    const contentBytes = encodeAscii(content);

    objects.push(
      encodeAscii(
        `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] ` +
          `/Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
      ),
    );
    objects.push(
      concat([
        encodeAscii(`${contentId} 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`),
        contentBytes,
        encodeAscii("endstream\nendobj\n"),
      ]),
    );
    objects.push(
      concat([
        encodeAscii(
          `${imageId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} ` +
            `/ColorSpace ${colorSpace} /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
        ),
        jpeg,
        encodeAscii("\nendstream\nendobj\n"),
      ]),
    );
  }

  const header = concat([
    encodeAscii("%PDF-1.4\n%"),
    new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3]),
    encodeAscii("\n"),
  ]);
  const parts: Uint8Array[] = [header];
  const offsets = [0];
  let offset = header.length;
  for (const object of objects) {
    offsets.push(offset);
    parts.push(object);
    offset += object.length;
  }

  const xrefOffset = offset;
  let xref = `xref\n0 ${objects.length + 1}\n${xrefEntry(0, 65535, "f")}`;
  for (let id = 1; id <= objects.length; id++) xref += xrefEntry(offsets[id], 0, "n");
  const trailer =
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  parts.push(encodeAscii(xref), encodeAscii(trailer));
  return concat(parts);
}
