import { describe, expect, it } from "vitest";
import {
  SAFE_MAX_CANVAS_PIXELS,
  SAFE_MAX_CANVAS_SIDE,
  canvasLimitsFor,
  canvasMaxAreaInBytes,
  capCanvasSize,
  cappedOutputScale,
  isAppleTouchDevice,
} from "./pdf-canvas";

describe("iPad canvas limits", () => {
  it("treats iPadOS 16 and desktop-class iPad user agents as Apple touch devices", () => {
    expect(isAppleTouchDevice({ userAgent: "Mozilla/5.0 (iPad; CPU OS 16_7_16 like Mac OS X)", platform: "iPad", maxTouchPoints: 5 })).toBe(true);
    expect(isAppleTouchDevice({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 5 })).toBe(true);
    expect(isAppleTouchDevice({ userAgent: "Mozilla/5.0 (Linux; Android 13)", platform: "Linux armv8l", maxTouchPoints: 5 })).toBe(false);
    expect(isAppleTouchDevice({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", platform: "Win32", maxTouchPoints: 0 })).toBe(false);
  });

  it("caps iPad canvases at the Safari 16 pixel budget", () => {
    const limits = canvasLimitsFor({ userAgent: "iPad", platform: "iPad", maxTouchPoints: 5 });
    expect(limits.maxPixels).toBe(SAFE_MAX_CANVAS_PIXELS);
    expect(limits.maxSide).toBe(SAFE_MAX_CANVAS_SIDE);
    expect(canvasMaxAreaInBytes(limits)).toBe(SAFE_MAX_CANVAS_PIXELS * 4);
  });

  it("stops the viewer from allocating a 557-megapixel canvas when Fit page starts at 600%", () => {
    // Reproduced on a 1654×2339 scan page: placeholder size 1×1 made scale=6, DPR 2.
    const cssWidth = 1654 * 6;
    const cssHeight = 2339 * 6;
    const rawPixels = Math.floor(cssWidth * 2) * Math.floor(cssHeight * 2);
    expect(rawPixels).toBeGreaterThan(16_777_216);

    const limits = canvasLimitsFor({ userAgent: "iPad", platform: "iPad", maxTouchPoints: 5 });
    const outputScale = cappedOutputScale(cssWidth, cssHeight, 2, limits);
    const width = Math.floor(cssWidth * outputScale);
    const height = Math.floor(cssHeight * outputScale);
    expect(width * height).toBeLessThanOrEqual(SAFE_MAX_CANVAS_PIXELS);
    expect(Math.max(width, height)).toBeLessThanOrEqual(SAFE_MAX_CANVAS_SIDE);
  });

  it("shrinks OCR canvases that would exceed the iPad limit", () => {
    const limits = canvasLimitsFor({ userAgent: "iPad", platform: "iPad", maxTouchPoints: 5 });
    const capped = capCanvasSize(4135, 5848, limits);
    expect(capped.width * capped.height).toBeLessThanOrEqual(SAFE_MAX_CANVAS_PIXELS);
    expect(capped.scale).toBeLessThan(1);
  });
});
