import { describe, expect, it } from "vitest";
import {
  applyCornerNudges,
  beginScanGeneration,
  createSaveLock,
  endCornerDrag,
  isActiveCornerDrag,
  isStaleScanGeneration,
  markPageSaved,
  scanUiLocked,
  startCornerDrag,
  unsavedPageIndexes,
} from "./scan-session";
import type { Quad } from "./scan-warp";

const quad: Quad = {
  tl: { x: 10, y: 10 },
  tr: { x: 90, y: 10 },
  br: { x: 90, y: 70 },
  bl: { x: 10, y: 70 },
};

describe("scan decode generation", () => {
  it("treats a decode from an older capture as stale", () => {
    const first = beginScanGeneration(0);
    const second = beginScanGeneration(first);
    expect(isStaleScanGeneration(first, second)).toBe(true);
    expect(isStaleScanGeneration(second, second)).toBe(false);
  });
});

describe("corner drag cancel", () => {
  it("clears drag state on cancel or lost capture for the same pointer", () => {
    const drag = startCornerDrag("tl", 7);
    expect(isActiveCornerDrag(drag, "tl", 7)).toBe(true);
    expect(endCornerDrag(drag, 7)).toBeNull();
    expect(isActiveCornerDrag(null, "tl", 7)).toBe(false);
  });

  it("ignores a cancel from a different pointer", () => {
    const drag = startCornerDrag("br", 3);
    expect(endCornerDrag(drag, 9)).toEqual(drag);
  });
});

describe("held arrow-key nudges", () => {
  it("accumulates repeated nudges instead of dropping later steps", () => {
    const once = applyCornerNudges(quad, "tl", 2, 0, 100, 80, 1);
    const thrice = applyCornerNudges(quad, "tl", 2, 0, 100, 80, 3);
    expect(once.tl.x).toBe(12);
    expect(thrice.tl.x).toBe(16);
    expect(thrice.tl.y).toBe(10);
  });
});

describe("save lock and in-flight UI", () => {
  it("lets only the first save acquire the lock", () => {
    const lock = createSaveLock();
    expect(lock.tryAcquire()).toBe(true);
    expect(lock.tryAcquire()).toBe(false);
    expect(lock.isLocked()).toBe(true);
    lock.release();
    expect(lock.tryAcquire()).toBe(true);
  });

  it("locks scanner controls while a save is running", () => {
    expect(scanUiLocked(true)).toBe(true);
    expect(scanUiLocked(false)).toBe(false);
  });
});

describe("partial multi-page save retry", () => {
  it("retries only pages that have not already been stored", () => {
    let saved = markPageSaved([], 0);
    saved = markPageSaved(saved, 1);
    saved = markPageSaved(saved, 1);
    expect(saved).toEqual([0, 1]);
    expect(unsavedPageIndexes(3, saved)).toEqual([2]);
    expect(unsavedPageIndexes(3, [0, 1, 2])).toEqual([]);
  });
});
