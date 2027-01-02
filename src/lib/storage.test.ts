import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import {
  BackupFormatError,
  DB_NAME,
  DB_VERSION,
  IndexedDbSketchnoteStore,
  STORES,
  blobToDataUrl,
  dataUrlToBlob,
  parseBackup,
  parseNotebookBackup,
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
    const req = factory.open(DB_NAME, DB_VERSION);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

describe("IndexedDB store", () => {
  it("creates the sketchnote stores, the reserved snipped_icons store, notebooks, and the Generate draft store", async () => {
    await store.list();
    const db = await openRaw();
    expect([...db.objectStoreNames].sort()).toEqual(
      [STORES.files, STORES.generateSession, STORES.generatedDrafts, STORES.notebooks, STORES.sketchnotes, STORES.snippedIcons, STORES.thumbnails].sort(),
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

describe("notebooks and IndexedDB v2", () => {
  it("upgrades a v1 database without losing sketchnotes, files, thumbnails, or icons", async () => {
    await new Promise<void>((resolve, reject) => {
      const req = factory.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore(STORES.sketchnotes, { keyPath: "id" });
        db.createObjectStore(STORES.files, { keyPath: "id" });
        db.createObjectStore(STORES.thumbnails, { keyPath: "id" });
        const icons = db.createObjectStore(STORES.snippedIcons, { keyPath: "id" });
        icons.createIndex("sketchnoteId", "sketchnoteId", { unique: false });
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(
          [STORES.sketchnotes, STORES.files, STORES.thumbnails, STORES.snippedIcons],
          "readwrite",
        );
        tx.objectStore(STORES.sketchnotes).put({
          id: "v1-note",
          title: "Kept from v1",
          date: "2026-01-02",
          source: "",
          tags: ["legacy"],
          notes: "",
          pageCount: 1,
          mimeType: "application/pdf",
          fileName: "legacy.pdf",
          fileSize: 4,
          kind: "pdf",
          createdAt: "2026-01-02T00:00:00.000Z",
          updatedAt: "2026-01-02T00:00:00.000Z",
        });
        tx.objectStore(STORES.files).put({ id: "v1-note", blob: pdfBlob("v1-bytes") });
        tx.objectStore(STORES.thumbnails).put({ id: "v1-note", blob: new Blob(["v1-thumb"]) });
        tx.objectStore(STORES.snippedIcons).put({
          id: "v1-icon",
          sketchnoteId: "v1-note",
          page: 1,
          label: "Star",
          category: "Other",
          tags: [],
          width: 8,
          height: 8,
          blob: new Blob(["png"], { type: "image/png" }),
          createdAt: "2026-01-02T00:00:00.000Z",
          updatedAt: "2026-01-02T00:00:00.000Z",
        });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });

    const upgraded = new IndexedDbSketchnoteStore(factory);
    const notes = await upgraded.list();
    expect(notes).toHaveLength(1);
    expect(notes[0].title).toBe("Kept from v1");
    expect(notes[0].notebookId).toBeUndefined();
    expect(await (await upgraded.getFile("v1-note"))!.text()).toBe("v1-bytes");
    expect(await (await upgraded.getThumbnail("v1-note"))!.text()).toBe("v1-thumb");
    expect((await upgraded.getIcon("v1-icon"))?.label).toBe("Star");
    expect(await upgraded.listNotebooks()).toEqual([]);
    const db = await openRaw();
    expect(db.version).toBe(4);
    expect(db.objectStoreNames.contains(STORES.notebooks)).toBe(true);
    db.close();
  });

  it("creates, renames, assigns, and deletes notebooks without deleting sketchnotes", async () => {
    const note = await store.add({
      file: pdfBlob(),
      thumbnail: null,
      fileName: "talk.pdf",
      mimeType: "application/pdf",
      pageCount: 1,
    });
    const now = "2026-12-28T10:00:00.000Z";
    await store.putNotebook({
      id: "nb-books",
      name: "  Books  ",
      color: "#B4542A",
      order: 1,
      createdAt: now,
      updatedAt: now,
    });
    expect((await store.listNotebooks())[0]).toMatchObject({ id: "nb-books", name: "Books", color: "#b4542a" });

    const filed = await store.update(note.id, { notebookId: "nb-books" });
    expect(filed.notebookId).toBe("nb-books");

    await store.updateNotebook("nb-books", { name: "Reading", coverSketchnoteId: note.id });
    expect((await store.getNotebook("nb-books"))?.name).toBe("Reading");
    expect((await store.getNotebook("nb-books"))?.coverSketchnoteId).toBe(note.id);

    const filedAt = (await store.get(note.id))!.updatedAt;
    await store.deleteNotebook("nb-books");
    expect(await store.getNotebook("nb-books")).toBeNull();
    const unfiled = await store.get(note.id);
    expect(unfiled).not.toBeNull();
    expect(unfiled?.notebookId).toBeUndefined();
    expect(unfiled?.updatedAt).toBe(filedAt);
  });

  it("unfiles notebook members without clobbering a concurrent metadata edit", async () => {
    const note = await store.add({
      file: pdfBlob(),
      thumbnail: null,
      fileName: "edit.pdf",
      mimeType: "application/pdf",
      pageCount: 1,
      title: "Old title",
    });
    await store.putNotebook({
      id: "nb-edit",
      name: "Edits",
      order: 1,
      createdAt: "2026-12-28T10:00:00.000Z",
      updatedAt: "2026-12-28T10:00:00.000Z",
    });
    await store.update(note.id, { notebookId: "nb-edit" });
    await Promise.all([
      store.update(note.id, { title: "OCR title", notes: "fresh notes" }),
      store.deleteNotebook("nb-edit"),
    ]);
    const latest = await store.get(note.id);
    expect(latest?.notebookId).toBeUndefined();
    expect(latest?.title).toBe("OCR title");
    expect(latest?.notes).toBe("fresh notes");
  });

  it("clears a notebook cover without bumping the notebook timestamp", async () => {
    const note = await store.add({
      file: pdfBlob(),
      thumbnail: null,
      fileName: "cover.pdf",
      mimeType: "application/pdf",
      pageCount: 1,
    });
    await store.putNotebook({
      id: "nb-cover",
      name: "Covers",
      coverSketchnoteId: note.id,
      color: "#1e3a5f",
      order: 1,
      createdAt: "2026-12-28T10:00:00.000Z",
      updatedAt: "2026-12-28T10:00:00.000Z",
    });
    await store.delete(note.id);
    const notebook = await store.getNotebook("nb-cover");
    expect(notebook?.coverSketchnoteId).toBeUndefined();
    expect(notebook?.updatedAt).toBe("2026-12-28T10:00:00.000Z");
    expect(notebook?.name).toBe("Covers");
    expect(notebook?.color).toBe("#1e3a5f");
  });

  it("files a new sketchnote in the same add() write when notebookId names a living notebook", async () => {
    expect(DB_VERSION).toBe(4);
    const now = "2026-12-28T10:00:00.000Z";
    await store.putNotebook({
      id: "nb-scan",
      name: "Scans",
      order: 1,
      createdAt: now,
      updatedAt: now,
    });
    const added = await store.add({
      file: pdfBlob(),
      thumbnail: null,
      fileName: "scan.pdf",
      mimeType: "application/pdf",
      pageCount: 3,
      title: "Scan 2026-12-28",
      tags: ["scan"],
      notebookId: "  nb-scan  ",
    });
    expect(added.notebookId).toBe("nb-scan");
    expect(added.createdAt).toBe(added.updatedAt);
    expect((await store.get(added.id))?.notebookId).toBe("nb-scan");
    expect((await store.list())[0]?.notebookId).toBe("nb-scan");
    const db = await openRaw();
    expect(db.version).toBe(4);
    const stored = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORES.sketchnotes, "readonly");
      const req = tx.objectStore(STORES.sketchnotes).get(added.id);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    expect(stored).toMatchObject({ id: added.id, notebookId: "nb-scan" });
  });

  it("keeps a new sketchnote Unfiled when notebookId is empty or unknown", async () => {
    await store.putNotebook({
      id: "nb-live",
      name: "Live",
      order: 1,
      createdAt: "2026-12-28T10:00:00.000Z",
      updatedAt: "2026-12-28T10:00:00.000Z",
    });
    const omitted = await store.add({
      file: pdfBlob("omit"),
      thumbnail: null,
      fileName: "omit.pdf",
      mimeType: "application/pdf",
      pageCount: 1,
    });
    const empty = await store.add({
      file: pdfBlob("empty"),
      thumbnail: null,
      fileName: "empty.pdf",
      mimeType: "application/pdf",
      pageCount: 1,
      notebookId: "   ",
    });
    const none = await store.add({
      file: pdfBlob("none"),
      thumbnail: null,
      fileName: "none.pdf",
      mimeType: "application/pdf",
      pageCount: 1,
      notebookId: null,
    });
    const unknown = await store.add({
      file: pdfBlob("unknown"),
      thumbnail: null,
      fileName: "unknown.pdf",
      mimeType: "application/pdf",
      pageCount: 1,
      notebookId: "nb-missing",
    });
    for (const note of [omitted, empty, none, unknown]) {
      expect(note.notebookId).toBeUndefined();
      expect((await store.get(note.id))?.notebookId).toBeUndefined();
    }
    expect((await store.getNotebook("nb-live"))?.name).toBe("Live");
    expect(DB_VERSION).toBe(4);
  });

  it("reads v2 sketchnotes stored without notebookId and still adds when the new input field is omitted", async () => {
    await new Promise<void>((resolve, reject) => {
      const req = factory.open(DB_NAME, 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore(STORES.sketchnotes, { keyPath: "id" });
        db.createObjectStore(STORES.files, { keyPath: "id" });
        db.createObjectStore(STORES.thumbnails, { keyPath: "id" });
        const icons = db.createObjectStore(STORES.snippedIcons, { keyPath: "id" });
        icons.createIndex("sketchnoteId", "sketchnoteId", { unique: false });
        db.createObjectStore(STORES.notebooks, { keyPath: "id" });
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction([STORES.sketchnotes, STORES.files, STORES.notebooks], "readwrite");
        tx.objectStore(STORES.sketchnotes).put({
          id: "v2-note",
          title: "Kept from v2",
          date: "2026-12-01",
          source: "",
          tags: ["legacy"],
          notes: "",
          pageCount: 1,
          mimeType: "application/pdf",
          fileName: "legacy-v2.pdf",
          fileSize: 8,
          kind: "pdf",
          createdAt: "2026-12-01T00:00:00.000Z",
          updatedAt: "2026-12-01T00:00:00.000Z",
        });
        tx.objectStore(STORES.files).put({ id: "v2-note", blob: pdfBlob("v2-bytes") });
        tx.objectStore(STORES.notebooks).put({
          id: "nb-v2",
          name: "Existing",
          order: 1,
          createdAt: "2026-12-01T00:00:00.000Z",
          updatedAt: "2026-12-01T00:00:00.000Z",
        });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });

    const opened = new IndexedDbSketchnoteStore(factory);
    const existing = await opened.get("v2-note");
    expect(existing?.title).toBe("Kept from v2");
    expect(existing?.notebookId).toBeUndefined();
    expect(await (await opened.getFile("v2-note"))!.text()).toBe("v2-bytes");

    const added = await opened.add({
      file: pdfBlob("fresh"),
      thumbnail: null,
      fileName: "fresh.pdf",
      mimeType: "application/pdf",
      pageCount: 1,
    });
    expect(added.notebookId).toBeUndefined();
    const listed = await opened.list();
    expect(listed.map((note) => note.id).sort()).toEqual([added.id, "v2-note"].sort());
    expect(listed.find((note) => note.id === "v2-note")?.notebookId).toBeUndefined();
    expect(listed.find((note) => note.id === added.id)?.notebookId).toBeUndefined();
    expect((await opened.getNotebook("nb-v2"))?.name).toBe("Existing");
    const db = await openRaw();
    expect(db.version).toBe(4);
    expect(db.objectStoreNames.contains(STORES.generateSession)).toBe(true);
    db.close();
  });

  it("keeps a generated draft and deletes it with the saved sketchnote", async () => {
    const note = await store.add({
      file: new Blob(["png"], { type: "image/png" }),
      thumbnail: null,
      fileName: "generated.png",
      mimeType: "image/png",
      pageCount: 1,
      title: "Generated page",
      tags: ["generated"],
    });
    await store.putGeneratedDraft({
      id: "draft-keep",
      sketchnoteId: note.id,
      title: "Generated page",
      source: "Generated",
      layout: {
        template: "grid",
        title: "Generated page",
        ideas: [1, 2, 3, 4, 5].map((n) => ({
          id: `idea-${n}`,
          phrase: `Idea ${n}`,
          detail: "",
          iconHint: "",
          iconId: null,
        })),
        links: [],
        boxes: [],
        titleBox: { x: 0, y: 0, w: 10, h: 10 },
        positionsCustom: false,
      },
      createdAt: "2027-01-02T10:00:00.000Z",
      updatedAt: "2027-01-02T10:00:00.000Z",
    });
    expect((await store.getGeneratedDraftForSketchnote(note.id))?.id).toBe("draft-keep");
    await store.delete(note.id);
    expect(await store.getGeneratedDraft("draft-keep")).toBeNull();
  });

  it("saves and restores the in-progress Generate draft without touching library notes", async () => {
    const added = await store.add({
      file: pdfBlob(),
      thumbnail: null,
      fileName: "keep.pdf",
      mimeType: "application/pdf",
      pageCount: 1,
    });
    const saved = await store.putGenerateSession({
      id: "current",
      sourceKind: "paste",
      sourceText: "A short article about drawing on paper.",
      pdfFileName: "",
      extractedText: "",
      youtubeUrl: "",
      transcriptText: "",
      prompt: "Return only one JSON object.",
      pastedAnswer: "",
      outline: null,
      parseNotice: null,
      parseError: null,
      tryAgainPrompt: null,
      usedBulletFallback: false,
      lastHandoff: "gemini",
      copyFallback: false,
      layoutDraft: null,
      updatedAt: "2027-01-02T08:00:00.000Z",
    });
    expect(saved.sourceText).toContain("drawing on paper");
    const restored = await store.getGenerateSession();
    expect(restored?.prompt).toBe("Return only one JSON object.");
    expect(restored?.lastHandoff).toBe("gemini");
    expect((await store.get(added.id))?.fileName).toBe("keep.pdf");
    await store.clearGenerateSession();
    expect(await store.getGenerateSession()).toBeNull();
    expect((await store.list()).map((note) => note.id)).toEqual([added.id]);
  });

  it("imports a v1 backup and round-trips notebooks, dropping unknown notebook ids", async () => {
    const v1 = {
      format: "sketchnote-library-backup",
      version: 1,
      exportedAt: "2026-01-01T00:00:00.000Z",
      sketchnotes: [
        {
          sketchnote: {
            id: "old-1",
            title: "Old",
            date: "2026-01-01",
            source: "",
            tags: [],
            notes: "",
            pageCount: 1,
            mimeType: "application/pdf",
            fileName: "old.pdf",
            fileSize: 3,
            kind: "pdf",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
          file: await blobToDataUrl(pdfBlob("old")),
          thumbnail: null,
        },
      ],
    };
    expect(parseNotebookBackup(v1)).toEqual([]);
    expect(await store.importBackup(v1)).toEqual({ added: 1, updated: 0, skipped: 0 });
    expect((await store.get("old-1"))?.notebookId).toBeUndefined();

    const note = await store.add({
      file: pdfBlob("nb"),
      thumbnail: null,
      fileName: "nb.pdf",
      mimeType: "application/pdf",
      pageCount: 1,
    });
    await store.putNotebook({
      id: "nb-talks",
      name: "Talks",
      order: 1,
      createdAt: "2026-12-28T10:00:00.000Z",
      updatedAt: "2026-12-28T10:00:00.000Z",
    });
    await store.update(note.id, { notebookId: "nb-talks" });
    const backup = await store.exportBackup();
    expect(backup.notebooks?.map((nb) => nb.id)).toEqual(["nb-talks"]);

    const fresh = new IndexedDbSketchnoteStore(new IDBFactory());
    const imported = await fresh.importBackup(backup);
    expect(imported.added).toBeGreaterThanOrEqual(2);
    expect((await fresh.getNotebook("nb-talks"))?.name).toBe("Talks");
    expect((await fresh.get(note.id))?.notebookId).toBe("nb-talks");

    const dangling = structuredClone(backup);
    dangling.notebooks = [];
    dangling.sketchnotes = dangling.sketchnotes.filter((entry) => entry.sketchnote.id === note.id);
    dangling.sketchnotes[0].sketchnote.updatedAt = "2999-01-01T00:00:00.000Z";
    const other = new IndexedDbSketchnoteStore(new IDBFactory());
    await other.importBackup(dangling);
    expect((await other.get(note.id))?.notebookId).toBeUndefined();
  });
});
