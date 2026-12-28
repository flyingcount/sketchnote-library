import { describe, expect, it } from "vitest";
import { clearCoverIfNoteMissing, resolveNotebookFilter, unfileIfNotebookMissing } from "./notebook-links";
import type { Notebook, Sketchnote } from "./types";

const note: Sketchnote = {
  id: "n1",
  title: "Weekly meeting",
  date: "2026-12-28",
  source: "",
  tags: ["work"],
  notes: "Keep this title",
  pageCount: 1,
  mimeType: "image/png",
  fileName: "meeting.png",
  fileSize: 12,
  kind: "image",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  notebookId: "nb-meetings",
};

const notebook: Notebook = {
  id: "nb-meetings",
  name: "Meetings",
  coverSketchnoteId: "n1",
  color: "#b4542a",
  order: 1,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

describe("notebook housekeeping links", () => {
  it("unfiles a note whose notebook is gone without changing updatedAt", () => {
    const next = unfileIfNotebookMissing(note, []);
    expect(next.notebookId).toBeUndefined();
    expect(next.updatedAt).toBe(note.updatedAt);
    expect(next.title).toBe("Weekly meeting");
    expect(unfileIfNotebookMissing(note, ["nb-meetings"]).notebookId).toBe("nb-meetings");
  });

  it("clears a dangling cover without changing the notebook timestamp", () => {
    const next = clearCoverIfNoteMissing(notebook, []);
    expect(next.coverSketchnoteId).toBeUndefined();
    expect(next.updatedAt).toBe(notebook.updatedAt);
    expect(next.name).toBe("Meetings");
    expect(clearCoverIfNoteMissing(notebook, ["n1"]).coverSketchnoteId).toBe("n1");
  });
});

describe("gallery notebook filter", () => {
  it("resets a missing notebook filter to Unfiled after reload or sync", () => {
    expect(resolveNotebookFilter("nb-meetings", [{ id: "nb-meetings" }])).toBe("nb-meetings");
    expect(resolveNotebookFilter("nb-meetings", [])).toBe("unfiled");
    expect(resolveNotebookFilter("all", [])).toBe("all");
    expect(resolveNotebookFilter("unfiled", [])).toBe("unfiled");
  });
});
