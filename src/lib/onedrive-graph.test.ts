import { describe, expect, it, vi } from "vitest";
import {
  GRAPH_BASE,
  SIMPLE_UPLOAD_LIMIT,
  encodeGraphPath,
  ensureFolder,
  getProfile,
  isSupportedSketchnoteName,
  listFolderChildren,
  uploadFileByPath,
  downloadFileByPath,
  downloadItemBlob,
} from "./onedrive-graph";

describe("onedrive-graph", () => {
  it("encodes Graph paths segment-by-segment and filters supported filenames", () => {
    expect(encodeGraphPath("Sketchnote Library/.sketchnote-sync/manifest.json")).toBe(
      "Sketchnote%20Library/.sketchnote-sync/manifest.json",
    );
    expect(isSupportedSketchnoteName("page.PDF")).toBe(true);
    expect(isSupportedSketchnoteName("sketch.webp")).toBe(true);
    expect(isSupportedSketchnoteName("notes.txt")).toBe(false);
  });

  it("loads user profile from /me", async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(String(url)).toContain(`${GRAPH_BASE}/me`);
      expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer tok");
      return new Response(JSON.stringify({ displayName: "Paul Chan", mail: "paul@example.com" }), {
        status: 200,
      });
    }) as unknown as typeof fetch;

    const profile = await getProfile("tok", fetchMock);
    expect(profile).toEqual({ displayName: "Paul Chan", email: "paul@example.com" });
  });

  it("creates nested folders when missing", async () => {
    const created: string[] = [];
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      void url;
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { name: string };
        created.push(body.name);
        return new Response(JSON.stringify({ id: `id-${body.name}`, name: body.name, folder: {} }), {
          status: 201,
        });
      }
      return new Response("", { status: 404 });
    }) as unknown as typeof fetch;

    const folder = await ensureFolder("tok", "Sketchnote Library/.sketchnote-sync", fetchMock);
    expect(folder.id).toBe("id-.sketchnote-sync");
    expect(created).toEqual(["Sketchnote Library", ".sketchnote-sync"]);
  });

  it("follows @odata.nextLink pagination when listing children", async () => {
    let calls = 0;
    const fetchMock = vi.fn(async () => {
      calls++;
      if (calls === 1) {
        return new Response(
          JSON.stringify({
            value: [{ id: "1", name: "a.pdf", size: 100, file: { mimeType: "application/pdf" } }],
            "@odata.nextLink": `${GRAPH_BASE}/me/drive/root/children?skiptoken=2`,
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          value: [{ id: "2", name: "Folder", size: 0, folder: {} }],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const items = await listFolderChildren("tok", "root", fetchMock);
    expect(items.map((i) => i.name)).toEqual(["a.pdf", "Folder"]);
    expect(items[1].isFolder).toBe(true);
  });

  it("uses simple PUT for files <= 4 MB", async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(String(url)).toBe(`${GRAPH_BASE}/me/drive/root:/Sketchnote%20Library/a.png:/content`);
      expect(init?.method).toBe("PUT");
      return new Response(JSON.stringify({ id: "file-1", name: "a.png", size: 4 }), { status: 200 });
    }) as unknown as typeof fetch;

    const item = await uploadFileByPath(
      "tok",
      "Sketchnote Library/a.png",
      new Uint8Array([1, 2, 3, 4]),
      "image/png",
      fetchMock,
    );
    expect(item.id).toBe("file-1");
  });

  it("uses createUploadSession with chunked Content-Range PUTs for files > 4 MB", async () => {
    const totalSize = SIMPLE_UPLOAD_LIMIT + 500_000; // ~4.69 MB
    const bigBytes = new Uint8Array(totalSize);
    bigBytes.fill(0x2a);

    const ranges: string[] = [];
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const u = String(url);
      if (u.endsWith("/createUploadSession")) {
        expect(init?.method).toBe("POST");
        return new Response(JSON.stringify({ uploadUrl: "https://upload.example.com/session-1" }), {
          status: 200,
        });
      }
      if (u === "https://upload.example.com/session-1") {
        expect(init?.method).toBe("PUT");
        const headers = init?.headers as Record<string, string>;
        // Upload session URLs must NOT send Authorization header.
        expect(headers.Authorization).toBeUndefined();
        ranges.push(headers["Content-Range"]);
        const isLast = headers["Content-Range"].includes(`-${totalSize - 1}/${totalSize}`);
        return new Response(
          isLast ? JSON.stringify({ id: "big-1", name: "big.pdf", size: totalSize }) : JSON.stringify({}),
          { status: isLast ? 201 : 202 },
        );
      }
      return new Response("", { status: 404 });
    }) as unknown as typeof fetch;

    const item = await uploadFileByPath(
      "tok",
      "Sketchnote Library/big.pdf",
      bigBytes,
      "application/pdf",
      fetchMock,
    );
    expect(item.id).toBe("big-1");
    expect(ranges.length).toBe(2);
    expect(ranges[0]).toBe(`bytes 0-3276799/${totalSize}`);
    expect(ranges[1]).toBe(`bytes 3276800-${totalSize - 1}/${totalSize}`);
  });

  it("rejects a Graph download that is HTML or empty instead of treating it as a PDF", async () => {
    const htmlFetch = vi.fn(async () => {
      return new Response("<!DOCTYPE html><html><body>Sign in</body></html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      });
    }) as unknown as typeof fetch;
    await expect(downloadItemBlob("tok", "item-1", htmlFetch)).rejects.toThrow(/web page instead of the file/);

    const emptyFetch = vi.fn(async () => new Response("", { status: 200 })) as unknown as typeof fetch;
    await expect(downloadFileByPath("tok", "Sketchnote Library/a.pdf", emptyFetch)).rejects.toThrow(/empty file/);
  });

  it("returns PDF bytes from a Graph download even when Safari leaves the Blob type empty", async () => {
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
    const fetchMock = vi.fn(async () => new Response(pdf, { status: 200 })) as unknown as typeof fetch;
    const blob = await downloadItemBlob("tok", "item-pdf", fetchMock);
    expect(blob.size).toBe(pdf.byteLength);
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([...pdf]);
  });
});
