import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { IndexedDbSketchnoteStore, blobToDataUrl } from "./storage";
import {
  categoryCounts,
  defaultIconName,
  filterAndSortIcons,
  canExportIconZip,
  iconFileName,
  iconSvgFileName,
  iconZipFileName,
  normalizeCategory,
  safeIconFileName,
  sourcePageHref,
  zipSvgEntryName,
} from "./palette";
import { buildZip } from "./zip";
import { buildIconSvg } from "./icon-trace";
import {
  boundsOfPoints,
  mapRectToPixels,
  parsePageParam,
  pointInPolygon,
  rectFromPoints,
  snipRenderScale,
} from "./snip-geometry";

let store: IndexedDbSketchnoteStore;
beforeEach(() => {
  store = new IndexedDbSketchnoteStore(new IDBFactory());
});

const png = (text: string) => new Blob([text], { type: "image/png" });

async function addNote(name = "scan.png") {
  return store.add({ file: new Blob(["img"], { type: "image/png" }), thumbnail: null, fileName: name, mimeType: "image/png", pageCount: 2 });
}

describe("snipped_icons storage", () => {
  it("adds, lists, updates and deletes icons with normalised tags and categories", async () => {
    const note = await addNote();
    const icon = await store.addIcon({
      sketchnoteId: note.id,
      page: 2,
      label: "  Light bulb ",
      category: "concepts",
      tags: "Idea, idea, WORK",
      width: 64,
      height: 48,
      blob: png("png-bytes"),
    });
    expect(icon.label).toBe("Light bulb");
    expect(icon.category).toBe("Concepts");
    expect(icon.tags).toEqual(["idea", "work"]);
    expect(icon.page).toBe(2);
    expect(await (await store.getIcon(icon.id))!.blob.text()).toBe("png-bytes");
    expect((await store.getIcon(icon.id))!.blob.type).toBe("image/png");

    await new Promise((r) => setTimeout(r, 5));
    const updated = await store.updateIcon(icon.id, { label: "  ", category: "nonsense", tags: ["B", "a"] });
    expect(updated.label).toBe("Light bulb");
    expect(updated.category).toBe("Other");
    expect(updated.tags).toEqual(["b", "a"]);
    expect(updated.updatedAt > icon.updatedAt).toBe(true);

    expect(await store.listIcons()).toHaveLength(1);
    expect(await store.listSnippedIcons(note.id)).toHaveLength(1);
    await store.deleteIcon(icon.id);
    expect(await store.listIcons()).toHaveLength(0);
  });

  it("deleting a sketchnote removes the icons snipped from it", async () => {
    const a = await addNote("a.png");
    const b = await addNote("b.png");
    await store.addIcon({ sketchnoteId: a.id, page: 1, label: "A1", width: 10, height: 10, blob: png("a") });
    await store.addIcon({ sketchnoteId: b.id, page: 1, label: "B1", width: 10, height: 10, blob: png("b") });
    await store.delete(a.id);
    const left = await store.listIcons();
    expect(left.map((i) => i.label)).toEqual(["B1"]);
  });
});

describe("backup with snipped icons", () => {
  it("exports icons and restores them into an empty library", async () => {
    const note = await addNote();
    const icon = await store.addIcon({ sketchnoteId: note.id, page: 2, label: "Arrow", category: "Arrows & Connectors", tags: ["flow"], width: 30, height: 20, blob: png("arrow-png") });
    const backup = await store.exportBackup();
    expect(backup.snippedIcons).toHaveLength(1);
    expect(backup.snippedIcons![0].png.startsWith("data:image/png")).toBe(true);

    const fresh = new IndexedDbSketchnoteStore(new IDBFactory());
    const result = await fresh.importBackup(JSON.stringify(backup));
    expect(result.added).toBe(2);
    const restored = await fresh.getIcon(icon.id);
    expect(restored?.label).toBe("Arrow");
    expect(restored?.category).toBe("Arrows & Connectors");
    expect(restored?.tags).toEqual(["flow"]);
    expect(restored?.page).toBe(2);
    expect(await restored!.blob.text()).toBe("arrow-png");
  });

  it("imports Phase 1 backups that have no snippedIcons and keeps existing icons", async () => {
    const note = await addNote();
    await store.addIcon({ sketchnoteId: note.id, page: 1, label: "Keep me", width: 5, height: 5, blob: png("k") });
    const phase1 = {
      format: "sketchnote-library-backup",
      version: 1,
      exportedAt: new Date().toISOString(),
      sketchnotes: [
        {
          sketchnote: { id: "old-1", title: "Old", date: "2026-01-01", source: "", tags: [], notes: "", pageCount: 1, mimeType: "image/png", fileName: "old.png", fileSize: 3, kind: "image", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
          file: await blobToDataUrl(new Blob(["old"], { type: "image/png" })),
          thumbnail: null,
        },
      ],
    };
    const result = await store.importBackup(phase1);
    expect(result).toEqual({ added: 1, updated: 0, skipped: 0 });
    expect((await store.listIcons()).map((i) => i.label)).toEqual(["Keep me"]);
  });

  it("merges icons by newest updatedAt and skips damaged icon entries", async () => {
    const note = await addNote();
    const icon = await store.addIcon({ sketchnoteId: note.id, page: 1, label: "Original", width: 5, height: 5, blob: png("o") });
    const backup = await store.exportBackup();
    const same = await store.importBackup(backup);
    expect(same.skipped).toBe(2);

    const newer = structuredClone(backup);
    newer.snippedIcons![0].icon.label = "Renamed elsewhere";
    newer.snippedIcons![0].icon.updatedAt = "2999-01-01T00:00:00.000Z";
    newer.snippedIcons!.push({ icon: { ...icon, id: "bad" }, png: "data:text/html;base64,PGI+" });
    await store.importBackup(newer);
    expect((await store.getIcon(icon.id))?.label).toBe("Renamed elsewhere");
    expect(await store.getIcon("bad")).toBeNull();
  });
});

describe("palette helpers", () => {
  const base = { sketchnoteId: "s", page: 1, width: 1, height: 1, blob: png("x"), updatedAt: "2026-01-01T00:00:00.000Z" };
  const icons = [
    { ...base, id: "1", label: "Person waving", category: "People", tags: ["team"], createdAt: "2026-01-01T00:00:00.000Z" },
    { ...base, id: "2", label: "Arrow", category: "Arrows & Connectors", tags: ["team", "flow"], createdAt: "2026-01-03T00:00:00.000Z" },
    { ...base, id: "3", label: "banner", category: "Frames & Banners", tags: [], createdAt: "2026-01-02T00:00:00.000Z" },
  ];

  it("searches name, category and tags, filters, and sorts", () => {
    expect(filterAndSortIcons(icons, { search: "people", category: "", tags: [], sort: "newest" }).map((i) => i.id)).toEqual(["1"]);
    expect(filterAndSortIcons(icons, { search: "flow", category: "", tags: [], sort: "newest" }).map((i) => i.id)).toEqual(["2"]);
    expect(filterAndSortIcons(icons, { search: "", category: "", tags: ["team"], sort: "newest" }).map((i) => i.id)).toEqual(["2", "1"]);
    expect(filterAndSortIcons(icons, { search: "", category: "Frames & Banners", tags: [], sort: "newest" }).map((i) => i.id)).toEqual(["3"]);
    expect(filterAndSortIcons(icons, { search: "", category: "", tags: [], sort: "oldest" }).map((i) => i.id)).toEqual(["1", "3", "2"]);
    expect(filterAndSortIcons(icons, { search: "", category: "", tags: [], sort: "name" }).map((i) => i.label)).toEqual(["Arrow", "banner", "Person waving"]);
    expect(categoryCounts(icons).map((c) => c.value)).toEqual(["People", "Arrows & Connectors", "Frames & Banners"]);
  });

  it("normalises categories and builds clean file names and source links", () => {
    expect(normalizeCategory("objects")).toBe("Objects");
    expect(normalizeCategory(undefined)).toBe("Other");
    expect(iconFileName("Light bulb!")).toBe("light-bulb.png");
    expect(iconFileName("***")).toBe("icon.png");
    expect(iconSvgFileName("Light bulb!")).toBe("light-bulb.svg");
    expect(sourcePageHref({ sketchnoteId: "a b", page: 3 })).toBe("/view?id=a%20b&page=3");
    expect(defaultIconName("Workshop", 2, 4)).toBe("Workshop icon (page 2)");
    expect(defaultIconName("Workshop", 1, 1)).toBe("Workshop icon");
  });

  it("sanitises ZIP names, de-duplicates, and disables empty exports", () => {
    const used = new Set<string>();
    expect(safeIconFileName({ label: "Light bulb!", category: "Concepts" }, used)).toBe("concepts/light-bulb.png");
    expect(safeIconFileName({ label: "Light bulb!", category: "Concepts" }, used)).toBe("concepts/light-bulb-2.png");
    expect(safeIconFileName({ label: 'Bad:/\\*?"<>| name', category: "Arrows & Connectors" }, used)).toBe(
      "arrows-connectors/bad-name.png",
    );
    const long = safeIconFileName({ label: "a".repeat(120), category: "Objects" }, used);
    expect(long.length).toBeLessThanOrEqual(80);
    expect(long.startsWith("objects/")).toBe(true);
    expect(zipSvgEntryName("concepts/light-bulb.png", false)).toBe("concepts/light-bulb.svg");
    expect(zipSvgEntryName("concepts/light-bulb.png", true)).toBe("svg/concepts/light-bulb.svg");
    expect(iconZipFileName(new Date(2026, 11, 28))).toBe("sketchnote-icons-2026-12-28.zip");
    expect(canExportIconZip(0)).toBe(false);
    expect(canExportIconZip(2)).toBe(true);
  });

  it("packs SVG and PNG+SVG ZIP entries for the expected names", () => {
    const used = new Set<string>();
    const pngName = safeIconFileName({ label: "Arrow", category: "Arrows & Connectors" }, used);
    const svgOnly = zipSvgEntryName(pngName, false);
    const svgBoth = zipSvgEntryName(pngName, true);
    const svgBytes = new TextEncoder().encode(buildIconSvg(["M 0 0 L 4 0 L 4 4 Z"], { width: 4, height: 4, color: "#1e3a5f" }));
    const pngBytes = new Uint8Array([1, 2, 3]);
    const svgZip = buildZip([{ name: svgOnly, data: svgBytes }]);
    const bothZip = buildZip([
      { name: pngName, data: pngBytes },
      { name: svgBoth, data: svgBytes },
    ]);
    const svgText = new TextDecoder().decode(svgZip);
    const bothText = new TextDecoder().decode(bothZip);
    expect(svgText).toContain("arrows-connectors/arrow.svg");
    expect(bothText).toContain("arrows-connectors/arrow.png");
    expect(bothText).toContain("svg/arrows-connectors/arrow.svg");
    expect(new TextDecoder().decode(svgBytes)).toContain('fill="#1e3a5f"');
    expect(new TextDecoder().decode(svgBytes)).not.toMatch(/<image/i);
  });
});

describe("snip geometry", () => {
  it("builds clamped rectangles and lasso bounds", () => {
    expect(rectFromPoints({ x: 50, y: 40 }, { x: -10, y: 10 }, { width: 100, height: 100 })).toEqual({ x: 0, y: 10, width: 50, height: 30 });
    expect(boundsOfPoints([{ x: 5, y: 5 }, { x: 20, y: 8 }, { x: 9, y: 30 }], { width: 100, height: 100 })).toEqual({ x: 5, y: 5, width: 15, height: 25 });
  });

  it("maps displayed rectangles to high-resolution pixels", () => {
    expect(mapRectToPixels({ x: 10, y: 10, width: 20, height: 10 }, { width: 100, height: 100 }, { width: 300, height: 300 })).toEqual({ x: 30, y: 30, width: 60, height: 30 });
  });

  it("tests points inside a lasso polygon", () => {
    const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
    expect(pointInPolygon({ x: 5, y: 5 }, square)).toBe(true);
    expect(pointInPolygon({ x: 15, y: 5 }, square)).toBe(false);
  });

  it("chooses a crisp but safe PDF render scale", () => {
    expect(snipRenderScale({ width: 600, height: 800 }, 1, 1)).toBeGreaterThanOrEqual(2);
    const big = snipRenderScale({ width: 3000, height: 4000 }, 1, 3);
    expect(4000 * big).toBeLessThanOrEqual(4096.01);
  });

  it("parses the optional page query parameter", () => {
    expect(parsePageParam("3")).toBe(3);
    expect(parsePageParam(null)).toBeNull();
    expect(parsePageParam("0")).toBeNull();
    expect(parsePageParam("abc")).toBeNull();
  });
});
