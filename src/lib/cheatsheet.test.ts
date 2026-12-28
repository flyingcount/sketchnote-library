import { describe, expect, it } from "vitest";
import {
  DEFAULT_CHEATSHEET_OPTIONS,
  cheatSheetFileName,
  paginateCheatSheet,
  sheetDimensionsMm,
} from "./cheatsheet";
import type { SnippedIcon } from "./types";

function fakeIcon(id: string, category: string, label = `Icon ${id}`): SnippedIcon {
  return {
    id,
    sketchnoteId: "sn-1",
    page: 1,
    label,
    category,
    tags: ["sketch"],
    width: 120,
    height: 120,
    blob: new Blob(["png"], { type: "image/png" }),
    createdAt: "2026-12-28T10:00:00.000Z",
    updatedAt: "2026-12-28T10:00:00.000Z",
  };
}

describe("sheetDimensionsMm", () => {
  it("swaps width and height for landscape orientation", () => {
    const portrait = sheetDimensionsMm("a4", "portrait");
    const landscape = sheetDimensionsMm("a4", "landscape");
    expect(portrait.widthMm).toBe(210);
    expect(portrait.heightMm).toBe(297);
    expect(landscape.widthMm).toBe(297);
    expect(landscape.heightMm).toBe(210);
    expect(landscape.aspectRatio).toBeGreaterThan(1);
  });

  it("supports US Letter dimensions", () => {
    const letter = sheetDimensionsMm("letter", "portrait");
    expect(letter.widthMm).toBeCloseTo(215.9, 1);
    expect(letter.heightMm).toBeCloseTo(279.4, 1);
  });
});

describe("paginateCheatSheet", () => {
  it("returns empty array when no icons are selected", () => {
    expect(paginateCheatSheet([], DEFAULT_CHEATSHEET_OPTIONS)).toEqual([]);
  });

  it("groups icons by Palette category in canonical order", () => {
    const icons = [
      fakeIcon("1", "Objects", "Lightbulb"),
      fakeIcon("2", "People", "Speaker"),
      fakeIcon("3", "Objects", "Book"),
    ];
    const pages = paginateCheatSheet(icons, { ...DEFAULT_CHEATSHEET_OPTIONS, groupByCategory: true });
    expect(pages).toHaveLength(1);
    expect(pages[0].sections.map((s) => s.heading)).toEqual(["People", "Objects"]);
    expect(pages[0].iconCount).toBe(3);
  });

  it("splits large categories across multiple pages with (cont.) headings", () => {
    const manyIcons = Array.from({ length: 40 }, (_, i) => fakeIcon(`i-${i}`, "Concepts", `Idea ${i + 1}`));
    const pages = paginateCheatSheet(manyIcons, {
      ...DEFAULT_CHEATSHEET_OPTIONS,
      paperSize: "a4",
      orientation: "portrait",
      columns: 4,
      groupByCategory: true,
    });
    expect(pages.length).toBeGreaterThan(1);
    expect(pages[0].totalPages).toBe(pages.length);
    expect(pages[0].sections[0].heading).toBe("Concepts");
    expect(pages[1].sections[0].heading).toBe("Concepts (cont.)");
    const total = pages.reduce((sum, p) => sum + p.iconCount, 0);
    expect(total).toBe(40);
  });

  it("supports flat ungrouped layout", () => {
    const icons = [fakeIcon("1", "People"), fakeIcon("2", "Objects")];
    const pages = paginateCheatSheet(icons, { ...DEFAULT_CHEATSHEET_OPTIONS, groupByCategory: false });
    expect(pages).toHaveLength(1);
    expect(pages[0].sections).toHaveLength(1);
    expect(pages[0].sections[0].heading).toBeNull();
  });
});

describe("cheatSheetFileName", () => {
  it("slugifies title and adds page number when multi-page", () => {
    expect(cheatSheetFileName("My Icon Vocabulary", 1, 1)).toBe("my-icon-vocabulary.png");
    expect(cheatSheetFileName("My Icon Vocabulary", 2, 3)).toBe("my-icon-vocabulary-page-2.png");
    expect(cheatSheetFileName("   ")).toBe("sketchnote-cheat-sheet.png");
  });
});
