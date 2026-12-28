import { describe, expect, it } from "vitest";
import { isStaleEdit, metadataDiffers } from "./sync-conflict";

const base = {
  title: "Notes",
  date: "2026-12-28",
  source: "Talk",
  notes: "",
  tags: ["talk"],
  notebookId: "nb-1",
};

describe("sync-conflict", () => {
  it("treats a changed timestamp as stale", () => {
    expect(isStaleEdit("2026-01-01T00:00:00.000Z", "2026-01-02T00:00:00.000Z")).toBe(true);
    expect(isStaleEdit("2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z")).toBe(false);
  });

  it("ignores OCR-only updates when metadata is unchanged", () => {
    expect(metadataDiffers(base, { ...base })).toBe(false);
    expect(metadataDiffers(base, { ...base, title: "Pulled title" })).toBe(true);
    expect(metadataDiffers(base, { ...base, notebookId: "nb-2" })).toBe(true);
  });
});
