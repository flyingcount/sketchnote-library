import { describe, expect, it } from "vitest";
import { shouldAnnounceUpdate } from "./app-update";

describe("shouldAnnounceUpdate", () => {
  it("announces only when a new worker is waiting and an older one already controls the page", () => {
    expect(shouldAnnounceUpdate({ hasWaiting: true, hasController: true })).toBe(true);
    expect(shouldAnnounceUpdate({ hasWaiting: true, hasController: false })).toBe(false);
    expect(shouldAnnounceUpdate({ hasWaiting: false, hasController: true })).toBe(false);
  });
});
