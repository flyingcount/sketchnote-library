import { afterEach, describe, expect, it } from "vitest";
import {
  OUTLINE_DAY_LIMIT,
  OUTLINE_SHORT_LIMIT,
  resetGenerateRateLimitForTests,
  takeOutlineSlot,
  takeUnlockAttempt,
  takeYoutubeAttempt,
  YOUTUBE_SHORT_LIMIT,
} from "./generate-rate-limit";

afterEach(() => {
  resetGenerateRateLimitForTests();
});

describe("Generate rate limits", () => {
  it("allows 8 outline requests in 10 minutes, then rests", () => {
    const now = 1_000_000;
    for (let i = 0; i < OUTLINE_SHORT_LIMIT; i++) {
      expect(takeOutlineSlot("cookie-a", "1.1.1.1", now + i)).toBe(true);
    }
    expect(takeOutlineSlot("cookie-a", "1.1.1.1", now + 20)).toBe(false);
    expect(takeOutlineSlot("cookie-a", "1.1.1.1", now + 10 * 60 * 1000 + 50)).toBe(true);
  });

  it("caps a cookie at 40 outline requests per day", () => {
    const start = 5_000_000;
    for (let i = 0; i < OUTLINE_DAY_LIMIT; i++) {
      const now = start + i * 11 * 60 * 1000;
      expect(takeOutlineSlot("cookie-b", "2.2.2.2", now)).toBe(true);
    }
    expect(takeOutlineSlot("cookie-b", "2.2.2.2", start + OUTLINE_DAY_LIMIT * 11 * 60 * 1000)).toBe(false);
  });

  it("limits unlock guesses per IP", () => {
    const now = 9_000_000;
    for (let i = 0; i < 10; i++) {
      expect(takeUnlockAttempt("3.3.3.3", now + i)).toBe(true);
    }
    expect(takeUnlockAttempt("3.3.3.3", now + 20)).toBe(false);
    expect(takeUnlockAttempt("4.4.4.4", now + 20)).toBe(true);
  });

  it("limits YouTube transcript lookups per IP", () => {
    const now = 12_000_000;
    for (let i = 0; i < YOUTUBE_SHORT_LIMIT; i++) {
      expect(takeYoutubeAttempt("5.5.5.5", now + i)).toBe(true);
    }
    expect(takeYoutubeAttempt("5.5.5.5", now + 20)).toBe(false);
    expect(takeYoutubeAttempt("6.6.6.6", now + 20)).toBe(true);
  });
});
