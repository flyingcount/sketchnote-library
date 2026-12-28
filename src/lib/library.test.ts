import { describe, expect, it } from "vitest";
import {
  compareSketchnotes,
  detectMimeType,
  coverNoteForNotebook,
  filterAndSort,
  formatDate,
  isValidISODate,
  matchesNotebook,
  matchesSearch,
  notebookCounts,
  ocrMatchSnippet,
  normalizeTag,
  normalizeTags,
  tagCounts,
  titleFromFilename,
  todayISODate,
} from "./library";
import type { Notebook, Sketchnote } from "./types";

function note(partial: Partial<Sketchnote> & { id: string }): Sketchnote {
  return {
    title: partial.id,
    date: "2026-12-01",
    source: "",
    tags: [],
    notes: "",
    pageCount: 1,
    mimeType: "application/pdf",
    fileName: `${partial.id}.pdf`,
    fileSize: 100,
    kind: "pdf",
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    ...partial,
  };
}

describe("tag normalisation", () => {
  it("trims, lowercases and collapses whitespace", () => {
    expect(normalizeTag("  Visual   Thinking ")).toBe("visual thinking");
  });

  it("splits comma-separated text, drops empties and duplicates, keeps order", () => {
    expect(normalizeTags("Ideas, risk,, IDEAS,  Person ")).toEqual(["ideas", "risk", "person"]);
    expect(normalizeTags(["Book", "book, Talk", ""])).toEqual(["book", "talk"]);
    expect(normalizeTags(null)).toEqual([]);
  });
});

describe("titles and dates", () => {
  it("makes a readable title from a file name", () => {
    expect(titleFromFilename("team_offsite_notes.pdf")).toBe("team offsite notes");
    expect(titleFromFilename("/scans/Design Sprint.JPG")).toBe("Design Sprint");
    expect(titleFromFilename(".pdf")).toBe("Untitled sketchnote");
  });

  it("uses the local calendar date", () => {
    expect(todayISODate(new Date(2026, 11, 28, 23, 30))).toBe("2026-12-28");
  });

  it("validates and formats ISO dates", () => {
    expect(isValidISODate("2026-02-29")).toBe(false);
    expect(isValidISODate("2026-12-28")).toBe(true);
    expect(formatDate("2026-12-28")).toBe("28 Dec 2026");
  });
});

describe("file types", () => {
  it("accepts PDFs and page images by type or extension", () => {
    expect(detectMimeType({ name: "a.pdf", type: "application/pdf" })).toBe("application/pdf");
    expect(detectMimeType({ name: "a.JPG", type: "" })).toBe("image/jpeg");
    expect(detectMimeType({ name: "a.webp", type: "image/webp" })).toBe("image/webp");
    expect(detectMimeType({ name: "a.docx", type: "application/vnd.openxmlformats" })).toBeNull();
  });
});

const notes: Sketchnote[] = [
  note({ id: "a", title: "Design sprint kickoff", date: "2026-12-10", source: "Sprint book", tags: ["design", "workshop"], createdAt: "2026-12-10T09:00:00Z" }),
  note({ id: "b", title: "Ágil retrospective", date: "2026-12-20", tags: ["workshop", "retro"], notes: "Actions for January", createdAt: "2026-12-20T09:00:00Z" }),
  note({ id: "c", title: "Chapter 3 summary", date: "2026-11-02", source: "Podcast", tags: ["book"], createdAt: "2026-11-02T09:00:00Z" }),
  note({ id: "d", title: "design review", date: "2026-12-10", tags: ["design"], createdAt: "2026-12-11T09:00:00Z" }),
];

describe("search", () => {
  it("matches title, source, tags and notes, ignoring case and accents", () => {
    expect(matchesSearch(notes[1], "agil")).toBe(true);
    expect(matchesSearch(notes[0], "SPRINT book")).toBe(true);
    expect(matchesSearch(notes[1], "january")).toBe(true);
    expect(matchesSearch(notes[2], "book")).toBe(true);
    expect(matchesSearch(notes[2], "retro")).toBe(false);
  });

  it("requires every word to match", () => {
    expect(matchesSearch(notes[0], "design workshop")).toBe(true);
    expect(matchesSearch(notes[0], "design retro")).toBe(false);
  });
});

describe("filtering and sorting", () => {
  it("sorts newest first by sketchnote date, then added time", () => {
    const ids = filterAndSort(notes, { search: "", tags: [], sort: "newest" }).map((n) => n.id);
    expect(ids).toEqual(["b", "d", "a", "c"]);
  });

  it("sorts oldest first", () => {
    const ids = filterAndSort(notes, { search: "", tags: [], sort: "oldest" }).map((n) => n.id);
    expect(ids).toEqual(["c", "a", "d", "b"]);
  });

  it("sorts by title A–Z ignoring case", () => {
    const ids = filterAndSort(notes, { search: "", tags: [], sort: "title" }).map((n) => n.id);
    expect(ids[0]).toBe("b");
    expect(ids.slice(1)).toEqual(["c", "d", "a"]);
  });

  it("filters by selected tags (all must match) and search together", () => {
    expect(filterAndSort(notes, { search: "", tags: ["workshop"], sort: "title" }).map((n) => n.id)).toEqual(["b", "a"]);
    expect(filterAndSort(notes, { search: "", tags: ["workshop", "design"], sort: "title" }).map((n) => n.id)).toEqual(["a"]);
    expect(filterAndSort(notes, { search: "review", tags: ["design"], sort: "title" }).map((n) => n.id)).toEqual(["d"]);
  });

  it("filters by notebook together with search and tags", () => {
    const filed = [
      note({ id: "a", title: "Design sprint kickoff", tags: ["design", "workshop"], notebookId: "books" }),
      note({ id: "b", title: "Ágil retrospective", tags: ["workshop", "retro"] }),
      note({ id: "c", title: "Chapter 3 summary", tags: ["book"], notebookId: "books" }),
      note({ id: "d", title: "design review", tags: ["design"], notebookId: "talks" }),
    ];
    const notebooks: Notebook[] = [
      { id: "books", name: "Books", coverSketchnoteId: "c", order: 1, createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z" },
      { id: "talks", name: "Talks", order: 2, createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z" },
    ];
    expect(filterAndSort(filed, { search: "", tags: [], sort: "title", notebook: "all" }, notebooks).map((n) => n.id)).toEqual([
      "b",
      "c",
      "d",
      "a",
    ]);
    expect(filterAndSort(filed, { search: "", tags: [], sort: "title", notebook: "unfiled" }, notebooks).map((n) => n.id)).toEqual([
      "b",
    ]);
    expect(filterAndSort(filed, { search: "", tags: [], sort: "title", notebook: "books" }, notebooks).map((n) => n.id)).toEqual([
      "c",
      "a",
    ]);
    expect(
      filterAndSort(filed, { search: "design", tags: ["workshop"], sort: "title", notebook: "books" }, notebooks).map((n) => n.id),
    ).toEqual(["a"]);
    expect(matchesNotebook(filed[1], "unfiled")).toBe(true);
    expect(notebookCounts(filed)).toEqual({ unfiled: 1, byId: { books: 2, talks: 1 } });
    expect(coverNoteForNotebook(notebooks[0], filed)?.id).toBe("c");
  });

  it("does not mutate the input array", () => {
    const copy = [...notes];
    filterAndSort(notes, { search: "", tags: [], sort: "title" });
    expect(notes).toEqual(copy);
  });

  it("compares stably", () => {
    expect(compareSketchnotes(notes[0], notes[0], "newest")).toBe(0);
  });
});

describe("tag counts", () => {
  it("counts tags, most used first then A–Z", () => {
    expect(tagCounts(notes)).toEqual([
      { tag: "design", count: 2 },
      { tag: "workshop", count: 2 },
      { tag: "book", count: 1 },
      { tag: "retro", count: 1 },
    ]);
  });
});

describe("handwriting OCR search and snippets", () => {
  it("matches words inside ocrText case- and accent-insensitively", () => {
    const withOcr = {
      ...notes[0],
      ocrText: "Café visual facilitation with leverage points and feedback loops",
    };
    expect(matchesSearch(withOcr, "cafe leverage")).toBe(true);
    expect(matchesSearch(withOcr, "nonexistent")).toBe(false);
  });

  it("returns a short handwriting snippet only when the search matched via ocrText", () => {
    const withOcr = {
      ...notes[0],
      ocrText: "Intro paragraph about drawing icons and building a visual vocabulary for talks.",
    };
    // Matched in OCR only -> returns snippet
    const snippet = ocrMatchSnippet(withOcr, "vocabulary");
    expect(snippet).toContain("vocabulary");
    // Matched in title -> no redundant handwriting snippet
    expect(ocrMatchSnippet(withOcr, "sketchnote")).toBeNull();
    // No OCR text -> null
    expect(ocrMatchSnippet(notes[0], "vocabulary")).toBeNull();
  });
});
