import { describe, expect, it } from "vitest";
import { readBlobBytes } from "./blob-bytes";
import { sniffMimeType } from "./files";
import { validateDownloadedBytes } from "./onedrive-sync";

const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25]);

describe("Safari-like blobs", () => {
  it("reads PDF magic bytes from a Blob with an empty MIME type, as Safari fetch often returns", async () => {
    const blob = new Blob([PDF_BYTES], { type: "" });
    const head = await readBlobBytes(blob, 0, 16);
    expect(sniffMimeType(head)).toBe("application/pdf");
    await expect(validateDownloadedBytes(blob, "scan.pdf")).resolves.toMatchObject({
      ok: true,
      mimeType: "application/pdf",
    });
  });

  it("reads a sliced Blob the way the signature check does on iPad", async () => {
    const blob = new Blob([PDF_BYTES, new Uint8Array(32)], { type: "application/octet-stream" });
    const head = await readBlobBytes(blob.slice(0, 16));
    expect([...head.slice(0, 5)]).toEqual([0x25, 0x50, 0x44, 0x46, 0x2d]);
  });

  it("falls back when a Blob has no arrayBuffer, as some older WebKit hosts do", async () => {
    const blob = new Blob([PDF_BYTES]);
    Object.defineProperty(blob, "arrayBuffer", { configurable: true, value: undefined });
    if (typeof FileReader === "undefined") {
      await expect(readBlobBytes(blob)).rejects.toThrow(/cannot read the file bytes/);
      return;
    }
    const head = await readBlobBytes(blob);
    expect(sniffMimeType(head)).toBe("application/pdf");
  });
});
