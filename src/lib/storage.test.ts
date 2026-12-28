import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import {
  BackupFormatError,
  DB_NAME,
  IndexedDbSketchnoteStore,
  STORES,
  blobToDataUrl,
  dataUrlToBlob,
  parseBackup,
} from "./storage";

let factory: IDBFactory;
let store: IndexedDbSketchnoteStore;

beforeEach(() => {
  factory = new IDBFactory();
  store = new IndexedDbSketchnoteStore(factory);
});

function pdfBlob(text = "%PDF-1.4 sample") {
  return new Blob([text], { type: "application/pdf" });
}

function openRaw(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = factory.open(DB_NAME, 1);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

describe("IndexedDB store", () => {
  it("creates the sketchnote stores and the reserved snipped_icons store", async () => {
    await store.list();
    const db = await openRaw();
    expect([...db.objectStoreNames].sort()).toEqual(
      [STORES.files, STORES.sketchnotes, STORES.snippedIcons, STORES.thumbnails].sort(),
    );
    db.close();
  });

  it("adds a sketchnote with defaults from the file name and keeps file + thumbnail", async () => {
    const thumb = new Blob(["thumb"], { type: "image/jpeg" });
    const added = await store.add({
      file: pdfBlob(),
      thumbnail: thumb,
      fileName: "team_offsite.pdf",
      mimeType: "application/pdf",
      pageCount: 3,
      tags: "Workshop, TEAM, workshop",
    });
    expect(added.title).toBe("team offsite");
    expect(added.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(added.tags).toEqual(["workshop", "team"]);
    expect(added.pageCount).toBe(3);
    expect(added.kind).toBe("pdf");

    const listed = await store.list();
    expect(listed).toHaveLength(1);
    expect(await (await store.getFile(added.id))!.text()).toBe("%PDF-1.4 sample");
    expect(await (await store.getThumbnail(added.id))!.text()).toBe("thumb");
  });

  it("updates metadata and bumps updatedAt", async () => {
    const added = await store.add({ file: pdfBlob(), thumbnail: null, fileName: "a.pdf", mimeType: "application/pdf", pageCount: 1 });
    await new Promise((r) => setTimeout(r, 5));
    const updated = await store.update(added.id, { title: "  New title ", source: " Talk ", tags: ["B", "a", "b"], date: "2026-01-05" });
    expect(updated.title).toBe("New title");
    expect(updated.source).toBe("Talk");
    expect(updated.tags).toEqual(["b", "a"]);
    expect(updated.date).toBe("2026-01-05");
    expect(updated.updatedAt > added.updatedAt).toBe(true);
  });

  it("keeps the old title when the new title is blank and ignores invalid dates", async () => {
    const added = await store.add({ file: pdfBlob(), thumbnail: null, fileName: "a.pdf", mimeType: "application/pdf", pageCount: 1, date: "2026-03-03" });
    const updated = await store.update(added.id, { title: "   ", date: "not-a-date" });
    expect(updated.title).toBe("a");
    expect(updated.date).toBe("2026-03-03");
  });

  it("deletes the sketchnote, its file, thumbnail and any snipped icons", async () => {
    const added = await store.add({
      file: pdfBlob(),
      thumbnail: new Blob(["t"]),
      fileName: "a.pdf",
      mimeType: "application/pdf",
      pageCount: 1,
    });
    const db = await openRaw();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORES.snippedIcons, "readwrite");
      tx.objectStore(STORES.snippedIcons).put({ id: "icon-1", sketchnoteId: added.id, page: 1, label: "", tags: [] });
      tx.objectStore(STORES.snippedIcons).put({ id: "icon-2", sketchnoteId: "other", page: 1, label: "", tags: [] });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();

    await store.delete(added.id);
    expect(await store.get(added.id)).toBeNull();
    expect(await store.getFile(added.id)).toBeNull();
    expect(await store.getThumbnail(added.id)).toBeNull();
    expect((await store.listSnippedIcons(added.id)).length).toBe(0);
    expect((await store.listSnippedIcons("other")).length).toBe(1);
  });

  it("persists across store instances on the same database", async () => {
    await store.add({ file: pdfBlob(), thumbnail: null, fileName: "a.pdf", mimeType: "application/pdf", pageCount: 1 });
    const again = new IndexedDbSketchnoteStore(factory);
    expect(await again.list()).toHaveLength(1);
  });
});

describe("backup export and import", () => {
  it("round-trips data URLs", async () => {
    const blob = new Blob([new Uint8Array([0, 1, 2, 250, 255])], { type: "image/png" });
    const url = await blobToDataUrl(blob);
    expect(url.startsWith("data:image/png;base64,")).toBe(true);
    const back = dataUrlToBlob(url);
    expect(back.type).toBe("image/png");
    expect([...new Uint8Array(await back.arrayBuffer())]).toEqual([0, 1, 2, 250, 255]);
  });

  it("exports and restores into an empty library", async () => {
    const a = await store.add({ file: pdfBlob("one"), thumbnail: new Blob(["ta"], { type: "image/jpeg" }), fileName: "one.pdf", mimeType: "application/pdf", pageCount: 2, tags: ["x"] });
    await store.add({ file: new Blob(["img"], { type: "image/png" }), thumbnail: null, fileName: "two.png", mimeType: "image/png", pageCount: 1 });
    const backup = await store.exportBackup();
    expect(backup.format).toBe("sketchnote-library-backup");
    expect(backup.sketchnotes).toHaveLength(2);

    const fresh = new IndexedDbSketchnoteStore(new IDBFactory());
    const result = await fresh.importBackup(JSON.stringify(backup));
    expect(result).toEqual({ added: 2, updated: 0, skipped: 0 });
    const restored = await fresh.get(a.id);
    expect(restored?.tags).toEqual(["x"]);
    expect(await (await fresh.getFile(a.id))!.text()).toBe("one");
    expect(await (await fresh.getThumbnail(a.id))!.text()).toBe("ta");
  });

  it("merges: skips older copies and applies newer ones", async () => {
    const a = await store.add({ file: pdfBlob("one"), thumbnail: null, fileName: "one.pdf", mimeType: "application/pdf", pageCount: 1 });
    const backup = await store.exportBackup();
    expect(await store.importBackup(backup)).toEqual({ added: 0, updated: 0, skipped: 1 });

    const newer = structuredClone(backup);
    newer.sketchnotes[0].sketchnote.title = "Renamed elsewhere";
    newer.sketchnotes[0].sketchnote.updatedAt = "2999-01-01T00:00:00.000Z";
    expect(await store.importBackup(newer)).toEqual({ added: 0, updated: 1, skipped: 0 });
    expect((await store.get(a.id))?.title).toBe("Renamed elsewhere");
  });

  it("rejects files that are not backups", async () => {
    await expect(store.importBackup("not json")).rejects.toBeInstanceOf(BackupFormatError);
    await expect(store.importBackup({ hello: "world" })).rejects.toBeInstanceOf(BackupFormatError);
    expect(() => parseBackup({ format: "sketchnote-library-backup", sketchnotes: [{ sketchnote: {} }] })).not.toThrow();
    expect(parseBackup({ format: "sketchnote-library-backup", sketchnotes: [{ sketchnote: {} }] })).toEqual([]);
  });

  it("persists Phase 3 OCR fields, prunes accepted suggestedTags, and round-trips through backup", async () => {
    const note = await store.add({
      file: new Blob(["img"], { type: "image/png" }),
      thumbnail: null,
      fileName: "talk.png",
      mimeType: "image/png",
      pageCount: 1,
      tags: ["talk"],
    });

    const withOcr = await store.update(note.id, {
      ocrText: "Systems thinking and feedback loops",
      ocrStatus: "done",
      ocrUpdatedAt: "2026-12-28T12:00:00.000Z",
      suggestedTags: ["systems", "feedback", "talk"],
    });
    expect(withOcr.ocrText).toBe("Systems thinking and feedback loops");
    expect(withOcr.ocrStatus).toBe("done");
    // "talk" is already in tags so it is excluded from suggestedTags
    expect(withOcr.suggestedTags).toEqual(["systems", "feedback"]);

    // Accepting "systems" into tags automatically removes it from suggestedTags
    const accepted = await store.update(note.id, { tags: ["talk", "systems"] });
    expect(accepted.tags).toEqual(["talk", "systems"]);
    expect(accepted.suggestedTags).toEqual(["feedback"]);

    // Backup round-trip into a fresh DB preserves OCR fields
    const backup = await store.exportBackup();
    const other = new IndexedDbSketchnoteStore(new IDBFactory(), `skl-ocr-test-${Math.random()}`);
    const imported = await other.importBackup(backup);
    expect(imported).toEqual({ added: 1, updated: 0, skipped: 0 });
    const restored = await other.get(note.id);
    expect(restored?.ocrText).toBe("Systems thinking and feedback loops");
    expect(restored?.ocrStatus).toBe("done");
    expect(restored?.suggestedTags).toEqual(["feedback"]);
  });
});
