import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES, checkUploadBasics, sniffMimeType, snapshotUploadFile, validateGeneratePdf, validateUpload } from "./files";

const pdf = [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31];
const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0];
const jpg = [0xff, 0xd8, 0xff, 0xe0];
const webp = [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50];

describe("magic bytes", () => {
  it("recognises PDF, PNG, JPEG and WebP signatures", () => {
    expect(sniffMimeType(new Uint8Array(pdf))).toBe("application/pdf");
    expect(sniffMimeType(new Uint8Array(png))).toBe("image/png");
    expect(sniffMimeType(new Uint8Array(jpg))).toBe("image/jpeg");
    expect(sniffMimeType(new Uint8Array(webp))).toBe("image/webp");
    expect(sniffMimeType(new Uint8Array([0x3c, 0x68, 0x74, 0x6d, 0x6c]))).toBeNull();
  });
});

describe("upload checks", () => {
  it("rejects unsupported, empty and oversized files", () => {
    expect(checkUploadBasics({ name: "a.txt", type: "text/plain", size: 10 }).ok).toBe(false);
    expect(checkUploadBasics({ name: "a.pdf", type: "application/pdf", size: 0 }).ok).toBe(false);
    expect(checkUploadBasics({ name: "a.pdf", type: "application/pdf", size: MAX_UPLOAD_BYTES + 1 }).ok).toBe(false);
    expect(checkUploadBasics({ name: "a.pdf", type: "application/pdf", size: 10 })).toEqual({ ok: true, mimeType: "application/pdf" });
  });

  it("trusts the sniffed type and rejects mislabelled files", async () => {
    const real = new File([new Uint8Array(png)], "scan.pdf", { type: "application/pdf" });
    expect(await validateUpload(real)).toEqual({ ok: true, mimeType: "image/png" });
    const fake = new File(["<html>hello</html>"], "scan.pdf", { type: "application/pdf" });
    expect((await validateUpload(fake)).ok).toBe(false);
    const good = new File([new Uint8Array(pdf)], "scan.pdf", { type: "application/pdf" });
    expect(await validateUpload(good)).toEqual({ ok: true, mimeType: "application/pdf" });
    const safariBlankType = new File([new Uint8Array(pdf)], "scan.pdf", { type: "" });
    expect(await validateUpload(safariBlankType)).toEqual({ ok: true, mimeType: "application/pdf" });
  });

  it("accepts an Android PDF that has no .pdf name and a generic type", async () => {
    const nameless = new File([new Uint8Array(pdf)], "document", { type: "application/octet-stream" });
    expect((await validateUpload(nameless)).ok).toBe(false);
    expect(await validateGeneratePdf(nameless)).toEqual({ ok: true, mimeType: "application/pdf" });
    const copy = await snapshotUploadFile(nameless);
    expect(copy.size).toBe(nameless.size);
    expect(await validateGeneratePdf(copy)).toEqual({ ok: true, mimeType: "application/pdf" });
  });
});
