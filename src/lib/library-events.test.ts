import { describe, expect, it, vi } from "vitest";
import {
  emitLibraryChange,
  emitLibrarySyncComplete,
  isLocalLibraryChange,
  onLibraryChange,
  onLibrarySyncComplete,
} from "./library-events";

describe("library-events", () => {
  it("notifies local-change listeners and ignores unknown kinds", () => {
    const seen: string[] = [];
    const stop = onLibraryChange((kind) => seen.push(kind));
    emitLibraryChange("add");
    emitLibraryChange("icon-snip");
    expect(seen).toEqual(["add", "icon-snip"]);
    expect(isLocalLibraryChange("add")).toBe(true);
    expect(isLocalLibraryChange("remote-sync")).toBe(false);
    stop();
    emitLibraryChange("delete");
    expect(seen).toEqual(["add", "icon-snip"]);
  });

  it("notifies sync-complete listeners separately from local changes", () => {
    const local = vi.fn();
    const synced = vi.fn();
    const stopLocal = onLibraryChange(local);
    const stopSync = onLibrarySyncComplete(synced);
    emitLibrarySyncComplete({ importedNoteIds: ["n1"], pulled: true });
    expect(local).not.toHaveBeenCalled();
    expect(synced).toHaveBeenCalledWith({ importedNoteIds: ["n1"], pulled: true });
    stopLocal();
    stopSync();
  });
});
