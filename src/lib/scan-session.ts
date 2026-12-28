/**
 * Session guards for the camera scanner: stale photo-decode tokens, corner drags,
 * save locking, and multi-page retry bookkeeping. Pure helpers so the dialog stays thin.
 */

import { nudgeCorner, type CornerName, type Quad } from "./scan-warp";

/** Bump the decode/capture generation so in-flight work can be recognised as stale. */
export function beginScanGeneration(current: number): number {
  return current + 1;
}

/** True when an async decode or capture started under an older generation. */
export function isStaleScanGeneration(started: number, current: number): boolean {
  return started !== current;
}

export interface CornerDrag {
  corner: CornerName;
  pointerId: number;
}

export function startCornerDrag(corner: CornerName, pointerId: number): CornerDrag {
  return { corner, pointerId };
}

/** End a drag on pointerup, pointercancel, lost capture, or blur. */
export function endCornerDrag(drag: CornerDrag | null, pointerId?: number): CornerDrag | null {
  if (!drag) return null;
  if (pointerId !== undefined && drag.pointerId !== pointerId) return drag;
  return null;
}

export function isActiveCornerDrag(drag: CornerDrag | null, corner: CornerName, pointerId: number): boolean {
  return Boolean(drag && drag.corner === corner && drag.pointerId === pointerId);
}

/** Apply the same nudge `repeats` times so held arrow keys accumulate. */
export function applyCornerNudges(
  quad: Quad,
  corner: CornerName,
  dx: number,
  dy: number,
  width: number,
  height: number,
  repeats = 1,
): Quad {
  let next = quad;
  const count = Math.max(0, Math.floor(repeats));
  for (let i = 0; i < count; i++) {
    next = nudgeCorner(next, corner, dx, dy, width, height);
  }
  return next;
}

export interface SaveLock {
  tryAcquire(): boolean;
  release(): void;
  isLocked(): boolean;
}

/** Synchronous lock so a double-tap cannot start two saves before React re-renders. */
export function createSaveLock(): SaveLock {
  let locked = false;
  return {
    tryAcquire() {
      if (locked) return false;
      locked = true;
      return true;
    },
    release() {
      locked = false;
    },
    isLocked() {
      return locked;
    },
  };
}

/** Close, retake, add-page, pickers, and dismiss stay blocked while a save is running. */
export function scanUiLocked(saving: boolean): boolean {
  return saving;
}

/** Page indexes that still need to be written after a partial save. */
export function unsavedPageIndexes(pageCount: number, savedIndexes: Iterable<number>): number[] {
  const saved = new Set(savedIndexes);
  const out: number[] = [];
  for (let i = 0; i < pageCount; i++) {
    if (!saved.has(i)) out.push(i);
  }
  return out;
}

export function markPageSaved(savedIndexes: readonly number[], index: number): number[] {
  if (savedIndexes.includes(index)) return [...savedIndexes];
  return [...savedIndexes, index];
}
