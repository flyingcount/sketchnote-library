import { describe, expect, it } from "vitest";
import { clampPage, clampZoom, fitScale, isTap, swipePageTurn, tapZone, viewerKeyAction, zoomIn, zoomOut } from "./viewer";

describe("viewer helpers", () => {
  it("clamps pages", () => {
    expect(clampPage(0, 5)).toBe(1);
    expect(clampPage(9, 5)).toBe(5);
    expect(clampPage(2.4, 5)).toBe(2);
    expect(clampPage(Number.NaN, 5)).toBe(1);
  });

  it("zooms in and out within limits", () => {
    expect(zoomIn(1)).toBeCloseTo(1.25);
    expect(zoomOut(1)).toBeCloseTo(0.8);
    expect(clampZoom(100)).toBe(6);
    expect(clampZoom(0.01)).toBe(0.25);
  });

  it("fits width and page", () => {
    const page = { width: 1000, height: 2000 };
    expect(fitScale("fit-width", page, { width: 532, height: 400 }, 16)).toBeCloseTo(0.5);
    expect(fitScale("fit-page", page, { width: 532, height: 1032 }, 16)).toBeCloseTo(0.5);
  });

  it("maps keys", () => {
    expect(viewerKeyAction("ArrowRight")).toBe("next");
    expect(viewerKeyAction("ArrowLeft")).toBe("prev");
    expect(viewerKeyAction("+")).toBe("zoom-in");
    expect(viewerKeyAction("x")).toBeNull();
  });

  it("detects swipes and edge taps", () => {
    expect(swipePageTurn(-80, 10)).toBe("next");
    expect(swipePageTurn(80, 10)).toBe("prev");
    expect(swipePageTurn(-80, 90)).toBeNull();
    expect(swipePageTurn(-20, 0)).toBeNull();
    expect(tapZone(10, 1000)).toBe("prev");
    expect(tapZone(990, 1000)).toBe("next");
    expect(tapZone(500, 1000)).toBeNull();
    expect(isTap(2, 3, 100)).toBe(true);
    expect(isTap(30, 0, 100)).toBe(false);
  });
});
