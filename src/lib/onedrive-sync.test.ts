import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { IndexedDbSketchnoteStore } from "./storage";
import { formatSyncSummary, parseSyncManifest, syncWithOneDrive, type OneDriveSyncManifest } from "./onedrive-sync";
import { mergeTombstones, recordLocalDeletion, type StorageLike } from "./onedrive-tombstones";

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a]);
const FAKE_BYTES = new Uint8Array([0x48, 0x65, 0x6c, 0x6c, 0x6f, 0x20, 0x77, 0x6f, 0x72, 0x6c, 0x64]);

function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

/** In-memory fake Microsoft Graph OneDrive server for deterministic sync tests. */
function createFakeOneDrive() {
  const files = new Map<string, Uint8Array>();
  const folders = new Set<string>();
  const inboxItems = new Map<string, { id: string; name: string; bytes: Uint8Array; eTag: string }>();

  const normalize = (p: string) =>
    decodeURIComponent(p)
      .split("/")
      .filter(Boolean)
      .join("/");

  const fetchFn: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = (init?.method || "GET").toUpperCase();
    const pathname = url.pathname;

    // Download by item ID (inbox items)
    const idContentMatch = /^\/v1\.0\/me\/drive\/items\/([^/]+)\/content$/.exec(pathname);
    if (idContentMatch && method === "GET") {
      const id = decodeURIComponent(idContentMatch[1]);
      const found = inboxItems.get(id);
      if (!found) return new Response("", { status: 404 });
      return new Response(
        new Blob([found.bytes.buffer.slice(found.bytes.byteOffset, found.bytes.byteOffset + found.bytes.byteLength) as ArrayBuffer]),
        { status: 200 },
      );
    }

    // List children by path
    const childrenMatch = /^\/v1\.0\/me\/drive\/root:\/(.+):\/children$/.exec(pathname);
    if (childrenMatch && method === "GET") {
      const folderPath = normalize(childrenMatch[1]);
      const value = [...inboxItems.values()]
        .filter((item) => item.name.startsWith(`${folderPath}/`))
        .map((item) => ({
          id: item.id,
          name: item.name.slice(folderPath.length + 1),
          size: item.bytes.byteLength,
          eTag: item.eTag,
          file: {},
        }));
      return new Response(JSON.stringify({ value }), { status: 200 });
    }

    // Download or upload by path
    const contentMatch = /^\/v1\.0\/me\/drive\/root:\/(.+):\/content$/.exec(pathname);
    if (contentMatch) {
      const path = normalize(contentMatch[1]);
      if (method === "GET") {
        const bytes = files.get(path);
        if (!bytes) return new Response("", { status: 404 });
        return new Response(
          new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer]),
          { status: 200 },
        );
      }
      if (method === "PUT") {
        const blob = init?.body as Blob;
        const buf = new Uint8Array(await blob.arrayBuffer());
        files.set(path, buf);
        return new Response(
          JSON.stringify({ id: `item-${path}`, name: path.split("/").pop(), size: buf.byteLength }),
          { status: 200 },
        );
      }
    }

    // Check or delete item by path
    const pathMatch = /^\/v1\.0\/me\/drive\/root:\/(.+):$/.exec(pathname);
    if (pathMatch) {
      const path = normalize(pathMatch[1]);
      if (method === "GET") {
        if (folders.has(path)) {
          return new Response(JSON.stringify({ id: `folder-${path}`, name: path.split("/").pop(), folder: {} }), {
            status: 200,
          });
        }
        return new Response("", { status: 404 });
      }
      if (method === "DELETE") {
        files.delete(path);
        return new Response("", { status: 204 });
      }
    }

    // Create folder under root or parent
    if (method === "POST" && (pathname === "/v1.0/me/drive/root/children" || pathname.endsWith("/children"))) {
      const body = JSON.parse(String(init?.body)) as { name: string };
      const parentMatch = /^\/v1\.0\/me\/drive\/items\/([^/]+)\/children$/.exec(pathname);
      const parentPath = parentMatch ? decodeURIComponent(parentMatch[1]).replace(/^folder-/, "") : "";
      const fullPath = parentPath ? `${parentPath}/${body.name}` : body.name;
      folders.add(fullPath);
      return new Response(JSON.stringify({ id: `folder-${fullPath}`, name: body.name, folder: {} }), {
        status: 201,
      });
    }

    return new Response(`Unhandled ${method} ${pathname}`, { status: 404 });
  };

  return { files, folders, inboxItems, fetchFn };
}

const stubPrepare = async () => ({ thumbnail: new Blob([PNG_BYTES], { type: "image/png" }), pageCount: 1 });

describe("onedrive-sync", () => {
  it("imports valid inbox scans, rejects forged signatures, and pushes local notes + icons", async () => {
    const store = new IndexedDbSketchnoteStore(indexedDB, `sync-test-1-${Math.random()}`);
    const storage = memoryStorage();
    const drive = createFakeOneDrive();

    // Seed one local sketchnote + one snipped icon.
    const localNote = await store.add({
      file: new Blob([PNG_BYTES], { type: "image/png" }),
      thumbnail: new Blob([PNG_BYTES], { type: "image/png" }),
      fileName: "local-sketch.png",
      mimeType: "image/png",
      pageCount: 1,
      title: "Local Sketch",
      tags: ["workshop"],
    });
    await store.update(localNote.id, {
      ocrText: "Handwritten summary",
      ocrStatus: "done",
      suggestedTags: ["summary"],
    });
    const localIcon = await store.addIcon({
      sketchnoteId: localNote.id,
      page: 1,
      label: "Lightbulb",
      category: "Ideas",
      tags: ["idea"],
      width: 64,
      height: 64,
      blob: new Blob([PNG_BYTES], { type: "image/png" }),
    });

    // Drop a valid PDF and a fake .pdf (bad magic bytes) into the OneDrive folder.
    drive.inboxItems.set("inbox-1", {
      id: "inbox-1",
      name: "Sketchnote Library/scanner-page.pdf",
      bytes: PDF_BYTES,
      eTag: "etag-1",
    });
    drive.inboxItems.set("inbox-bad", {
      id: "inbox-bad",
      name: "Sketchnote Library/forged.pdf",
      bytes: FAKE_BYTES,
      eTag: "etag-bad",
    });

    const summary = await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store,
      prepareFile: stubPrepare,
      fetchFn: drive.fetchFn,
      storage,
    });

    expect(summary.inboxImported).toBe(1);
    expect(summary.sketchnotesPushed).toBe(1);
    expect(summary.iconsPushed).toBe(1);
    expect(summary.errors.length).toBe(1);
    expect(summary.errors[0]).toContain("forged.pdf");
    expect(formatSyncSummary(summary)).toContain("Imported 1 scan from folder");

    const notes = await store.list();
    expect(notes.map((n) => n.fileName).sort()).toEqual(["local-sketch.png", "scanner-page.pdf"]);

    // Verify manifest stored OCR metadata and icon.
    const manifestBytes = drive.files.get("Sketchnote Library/.sketchnote-sync/manifest.json");
    expect(manifestBytes).toBeDefined();
    const manifest = JSON.parse(new TextDecoder().decode(manifestBytes!)) as OneDriveSyncManifest;
    expect(manifest.sketchnotes[localNote.id].sketchnote.ocrText).toBe("Handwritten summary");
    expect(manifest.icons[localIcon.id].icon.label).toBe("Lightbulb");
  });

  it("logs and explains a PDF that pdf.js cannot open, instead of a generic skip", async () => {
    const store = new IndexedDbSketchnoteStore(indexedDB, `sync-pdf-fail-${Math.random()}`);
    const storage = memoryStorage();
    const drive = createFakeOneDrive();
    drive.inboxItems.set("inbox-pdf", {
      id: "inbox-pdf",
      name: "Sketchnote Library/ipad-scan.pdf",
      bytes: PDF_BYTES,
      eTag: "etag-pdf",
    });

    const summary = await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store,
      prepareFile: async () => {
        throw new TypeError("Promise.withResolvers is not a function");
      },
      fetchFn: drive.fetchFn,
      storage,
    });

    expect(summary.inboxImported).toBe(0);
    expect(summary.errors).toHaveLength(1);
    expect(summary.errors[0]).toBe(
      "Skipped “ipad-scan.pdf” because this iPad's Safari could not run the PDF reader.",
    );
    expect(await store.list()).toEqual([]);
  });

  it("merges two devices with newest updatedAt winning and honours deletion tombstones", async () => {
    const drive = createFakeOneDrive();
    const storeA = new IndexedDbSketchnoteStore(indexedDB, `sync-dev-a-${Math.random()}`);
    const storageA = memoryStorage();
    const storeB = new IndexedDbSketchnoteStore(indexedDB, `sync-dev-b-${Math.random()}`);
    const storageB = memoryStorage();

    // Device A creates a note and icon and syncs.
    const noteA = await storeA.add({
      file: new Blob([PNG_BYTES], { type: "image/png" }),
      thumbnail: null,
      fileName: "shared.png",
      mimeType: "image/png",
      pageCount: 1,
      title: "Original Title",
    });
    const iconA = await storeA.addIcon({
      sketchnoteId: noteA.id,
      page: 1,
      label: "Arrow",
      category: "Arrows",
      width: 40,
      height: 40,
      blob: new Blob([PNG_BYTES], { type: "image/png" }),
    });

    await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store: storeA,
      prepareFile: stubPrepare,
      fetchFn: drive.fetchFn,
      storage: storageA,
    });

    // Device B syncs -> pulls noteA and iconA.
    const pullSummary = await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store: storeB,
      prepareFile: stubPrepare,
      fetchFn: drive.fetchFn,
      storage: storageB,
    });
    expect(pullSummary.sketchnotesPulled).toBe(1);
    expect(pullSummary.iconsPulled).toBe(1);
    expect((await storeB.get(noteA.id))?.title).toBe("Original Title");
    expect((await storeB.getIcon(iconA.id))?.label).toBe("Arrow");

    // Device B updates title -> syncs -> Device A syncs and receives the newer title.
    await new Promise((r) => setTimeout(r, 15));
    await storeB.update(noteA.id, { title: "Updated on Device B" });
    await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store: storeB,
      prepareFile: stubPrepare,
      fetchFn: drive.fetchFn,
      storage: storageB,
    });
    await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store: storeA,
      prepareFile: stubPrepare,
      fetchFn: drive.fetchFn,
      storage: storageA,
    });
    expect((await storeA.get(noteA.id))?.title).toBe("Updated on Device B");

    // Device A deletes the note -> records tombstone -> syncs -> Device B deletes it too (no resurrection).
    await new Promise((r) => setTimeout(r, 15));
    await storeA.delete(noteA.id);
    recordLocalDeletion("sketchnote", noteA.id, new Date().toISOString(), storageA);
    recordLocalDeletion("icon", iconA.id, new Date().toISOString(), storageA);

    const delA = await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store: storeA,
      prepareFile: stubPrepare,
      fetchFn: drive.fetchFn,
      storage: storageA,
    });
    expect(delA.deletedRemote).toBeGreaterThanOrEqual(1);

    const delB = await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store: storeB,
      prepareFile: stubPrepare,
      fetchFn: drive.fetchFn,
      storage: storageB,
    });
    expect(delB.deletedLocal).toBeGreaterThanOrEqual(1);
    expect(await storeB.get(noteA.id)).toBeNull();
    expect(await storeB.getIcon(iconA.id)).toBeNull();
  });

  it("parses v1 manifests without notebooks and merges notebook tombstones", () => {
    const v1 = parseSyncManifest({
      version: 1,
      updatedAt: "2026-01-01T00:00:00.000Z",
      sketchnotes: {},
      icons: {},
      tombstones: { sketchnotes: { n1: "2026-01-01T00:00:00.000Z" }, icons: {} },
      inboxItems: {},
    });
    expect(v1.notebooks).toEqual({});
    expect(v1.tombstones.notebooks).toEqual({});
    expect(v1.tombstones.sketchnotes.n1).toBe("2026-01-01T00:00:00.000Z");

    const withNotebooks = parseSyncManifest({
      version: 1,
      updatedAt: "2026-12-28T00:00:00.000Z",
      sketchnotes: {},
      icons: {},
      tombstones: { sketchnotes: {}, icons: {}, notebooks: { nb1: "2026-12-02T00:00:00.000Z" } },
      inboxItems: {},
      notebooks: {
        nb1: {
          id: "nb1",
          name: "Meetings",
          order: 1,
          createdAt: "2026-12-01T00:00:00.000Z",
          updatedAt: "2026-12-01T00:00:00.000Z",
        },
      },
      futureField: { keep: true },
    });
    expect(withNotebooks.notebooks?.nb1.name).toBe("Meetings");
    expect(withNotebooks.tombstones.notebooks?.nb1).toBe("2026-12-02T00:00:00.000Z");
    expect((withNotebooks as unknown as { futureField?: { keep: boolean } }).futureField).toEqual({ keep: true });

    const merged = mergeTombstones(
      { sketchnotes: {}, icons: {}, notebooks: { nb1: "2026-12-01T00:00:00.000Z" } },
      { sketchnotes: {}, icons: {}, notebooks: { nb1: "2026-12-03T00:00:00.000Z", nb2: "2026-12-04T00:00:00.000Z" } },
    );
    expect(merged.notebooks).toEqual({ nb1: "2026-12-03T00:00:00.000Z", nb2: "2026-12-04T00:00:00.000Z" });
    const mergedV1 = mergeTombstones({ sketchnotes: {}, icons: {} }, { sketchnotes: { a: "t" }, icons: {} });
    expect(mergedV1.notebooks).toEqual({});
  });

  it("syncs notebooks, sketchnote notebookIds, and notebook deletions across devices", async () => {
    const drive = createFakeOneDrive();
    const storeA = new IndexedDbSketchnoteStore(indexedDB, `sync-nb-a-${Math.random()}`);
    const storageA = memoryStorage();
    const storeB = new IndexedDbSketchnoteStore(indexedDB, `sync-nb-b-${Math.random()}`);
    const storageB = memoryStorage();

    const noteA = await storeA.add({
      file: new Blob([PNG_BYTES], { type: "image/png" }),
      thumbnail: null,
      fileName: "meeting.png",
      mimeType: "image/png",
      pageCount: 1,
      title: "Weekly meeting",
    });
    await storeA.putNotebook({
      id: "nb-meetings",
      name: "Meetings",
      order: 1,
      createdAt: "2026-12-28T10:00:00.000Z",
      updatedAt: "2026-12-28T10:00:00.000Z",
    });
    await storeA.update(noteA.id, { notebookId: "nb-meetings" });

    await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store: storeA,
      prepareFile: stubPrepare,
      fetchFn: drive.fetchFn,
      storage: storageA,
    });

    const pull = await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store: storeB,
      prepareFile: stubPrepare,
      fetchFn: drive.fetchFn,
      storage: storageB,
    });
    expect(pull.notebooksPulled).toBe(1);
    expect((await storeB.getNotebook("nb-meetings"))?.name).toBe("Meetings");
    expect((await storeB.get(noteA.id))?.notebookId).toBe("nb-meetings");

    await new Promise((r) => setTimeout(r, 15));
    await storeA.deleteNotebook("nb-meetings");
    recordLocalDeletion("notebook", "nb-meetings", new Date().toISOString(), storageA);
    const deleted = await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store: storeA,
      prepareFile: stubPrepare,
      fetchFn: drive.fetchFn,
      storage: storageA,
    });
    expect(deleted.deletedRemote).toBeGreaterThanOrEqual(1);

    await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store: storeB,
      prepareFile: stubPrepare,
      fetchFn: drive.fetchFn,
      storage: storageB,
    });
    expect(await storeB.getNotebook("nb-meetings")).toBeNull();
    expect(await storeB.get(noteA.id)).not.toBeNull();
    expect((await storeB.get(noteA.id))?.notebookId).toBeUndefined();
  });

  it("does not let a notebook unfile overwrite a newer remote sketchnote edit", async () => {
    const drive = createFakeOneDrive();
    const storeA = new IndexedDbSketchnoteStore(indexedDB, `sync-unfile-a-${Math.random()}`);
    const storageA = memoryStorage();
    const storeB = new IndexedDbSketchnoteStore(indexedDB, `sync-unfile-b-${Math.random()}`);
    const storageB = memoryStorage();

    const noteA = await storeA.add({
      file: new Blob([PNG_BYTES], { type: "image/png" }),
      thumbnail: null,
      fileName: "stale.png",
      mimeType: "image/png",
      pageCount: 1,
      title: "Stale title",
      tags: ["old"],
    });
    await storeA.putNotebook({
      id: "nb-stale",
      name: "Stale",
      order: 1,
      createdAt: "2026-12-28T10:00:00.000Z",
      updatedAt: "2026-12-28T10:00:00.000Z",
    });
    await storeA.update(noteA.id, { notebookId: "nb-stale" });
    await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store: storeA,
      prepareFile: stubPrepare,
      fetchFn: drive.fetchFn,
      storage: storageA,
    });
    await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store: storeB,
      prepareFile: stubPrepare,
      fetchFn: drive.fetchFn,
      storage: storageB,
    });

    await new Promise((r) => setTimeout(r, 15));
    await storeB.update(noteA.id, { title: "Newer remote title", tags: ["fresh"], notes: "kept" });
    await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store: storeB,
      prepareFile: stubPrepare,
      fetchFn: drive.fetchFn,
      storage: storageB,
    });

    await storeA.deleteNotebook("nb-stale");
    recordLocalDeletion("notebook", "nb-stale", new Date().toISOString(), storageA);
    await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store: storeA,
      prepareFile: stubPrepare,
      fetchFn: drive.fetchFn,
      storage: storageA,
    });

    const kept = await storeA.get(noteA.id);
    expect(kept?.title).toBe("Newer remote title");
    expect(kept?.tags).toEqual(["fresh"]);
    expect(kept?.notes).toBe("kept");
    expect(kept?.notebookId).toBeUndefined();
  });

  it("does not let a cleared cover overwrite a newer remote notebook edit", async () => {
    const drive = createFakeOneDrive();
    const storeA = new IndexedDbSketchnoteStore(indexedDB, `sync-cover-a-${Math.random()}`);
    const storageA = memoryStorage();
    const storeB = new IndexedDbSketchnoteStore(indexedDB, `sync-cover-b-${Math.random()}`);
    const storageB = memoryStorage();

    const noteA = await storeA.add({
      file: new Blob([PNG_BYTES], { type: "image/png" }),
      thumbnail: null,
      fileName: "cover.png",
      mimeType: "image/png",
      pageCount: 1,
      title: "Cover note",
    });
    await storeA.putNotebook({
      id: "nb-cover",
      name: "Old name",
      coverSketchnoteId: noteA.id,
      color: "#b4542a",
      order: 1,
      createdAt: "2026-12-28T10:00:00.000Z",
      updatedAt: "2026-12-28T10:00:00.000Z",
    });
    await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store: storeA,
      prepareFile: stubPrepare,
      fetchFn: drive.fetchFn,
      storage: storageA,
    });
    await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store: storeB,
      prepareFile: stubPrepare,
      fetchFn: drive.fetchFn,
      storage: storageB,
    });

    await new Promise((r) => setTimeout(r, 15));
    await storeB.updateNotebook("nb-cover", { name: "Newer name", color: "#1e3a5f" });
    await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store: storeB,
      prepareFile: stubPrepare,
      fetchFn: drive.fetchFn,
      storage: storageB,
    });

    await storeA.delete(noteA.id);
    recordLocalDeletion("sketchnote", noteA.id, new Date().toISOString(), storageA);
    await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store: storeA,
      prepareFile: stubPrepare,
      fetchFn: drive.fetchFn,
      storage: storageA,
    });

    const notebook = await storeA.getNotebook("nb-cover");
    expect(notebook?.name).toBe("Newer name");
    expect(notebook?.color).toBe("#1e3a5f");
    expect(notebook?.coverSketchnoteId).toBeUndefined();
  });

  it("syncs a generated draft to a second device and keeps a deletion deleted", async () => {
    const drive = createFakeOneDrive();
    const storeA = new IndexedDbSketchnoteStore(indexedDB, `draft-a-${Math.random()}`);
    const storageA = memoryStorage();
    const storeB = new IndexedDbSketchnoteStore(indexedDB, `draft-b-${Math.random()}`);
    const storageB = memoryStorage();
    const note = await storeA.add({
      file: new Blob([PNG_BYTES], { type: "image/png" }),
      thumbnail: null,
      fileName: "generated.png",
      mimeType: "image/png",
      pageCount: 1,
      title: "Generated page",
      tags: ["generated"],
    });
    const layout = {
      template: "linear" as const,
      title: "Generated page",
      ideas: [1, 2, 3, 4, 5].map((n) => ({
        id: `idea-${n}`,
        phrase: `Idea ${n}`,
        detail: "",
        iconHint: "",
        iconId: null,
      })),
      links: [],
      boxes: [1, 2, 3, 4, 5].map((n) => ({
        id: `box-${n}`,
        ideaId: `idea-${n}`,
        phrase: `Idea ${n}`,
        detail: "",
        iconId: null,
        iconHint: "",
        number: n,
        x: 40,
        y: 120 + n * 10,
        w: 200,
        h: 80,
      })),
      titleBox: { x: 36, y: 28, w: 700, h: 64 },
      positionsCustom: false,
    };
    await storeA.putGeneratedDraft({
      id: "draft-1",
      sketchnoteId: note.id,
      title: "Generated page",
      source: "Generated",
      layout,
      createdAt: "2027-01-02T10:00:00.000Z",
      updatedAt: "2027-01-02T10:00:00.000Z",
    });
    await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store: storeA,
      prepareFile: stubPrepare,
      fetchFn: drive.fetchFn,
      storage: storageA,
    });
    await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store: storeB,
      prepareFile: stubPrepare,
      fetchFn: drive.fetchFn,
      storage: storageB,
    });
    expect((await storeB.getGeneratedDraft("draft-1"))?.title).toBe("Generated page");
    expect(await storeB.get(note.id)).not.toBeNull();

    await storeA.delete(note.id);
    recordLocalDeletion("sketchnote", note.id, new Date().toISOString(), storageA);
    recordLocalDeletion("generatedDraft", "draft-1", new Date().toISOString(), storageA);
    await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store: storeA,
      prepareFile: stubPrepare,
      fetchFn: drive.fetchFn,
      storage: storageA,
    });
    await syncWithOneDrive({
      accessToken: "tok",
      syncFolder: "Sketchnote Library",
      store: storeB,
      prepareFile: stubPrepare,
      fetchFn: drive.fetchFn,
      storage: storageB,
    });
    expect(await storeB.get(note.id)).toBeNull();
    expect(await storeB.getGeneratedDraft("draft-1")).toBeNull();
  });

  it("parses a v1 manifest that has no generated drafts", () => {
    const manifest = parseSyncManifest({
      version: 1,
      updatedAt: "2026-01-01T00:00:00.000Z",
      sketchnotes: {},
      icons: {},
      tombstones: { sketchnotes: {}, icons: {} },
      inboxItems: {},
    });
    expect(manifest.generatedDrafts).toEqual({});
    expect(manifest.tombstones.generatedDrafts).toEqual({});
  });
});
