import { describe, expect, it } from "vitest";
import {
  COOKIE_MAX_AGE_SEC,
  passphrasesMatch,
  signUnlockCookie,
  unlockCookieHeader,
  verifyUnlockCookie,
} from "./generate-cookie";

const secret = "cookie-secret-for-tests-32chars!!";

describe("unlock cookie", () => {
  it("signs a cookie that verifies until it expires", () => {
    const now = Date.parse("2027-01-02T00:00:00.000Z");
    const token = signUnlockCookie(secret, now);
    expect(verifyUnlockCookie(token, secret, now)).toBe(true);
    expect(verifyUnlockCookie(token, secret, now + (COOKIE_MAX_AGE_SEC - 10) * 1000)).toBe(true);
    expect(verifyUnlockCookie(token, secret, now + (COOKIE_MAX_AGE_SEC + 10) * 1000)).toBe(false);
  });

  it("rejects a tampered cookie or the wrong secret", () => {
    const token = signUnlockCookie(secret);
    expect(verifyUnlockCookie(token + "x", secret)).toBe(false);
    expect(verifyUnlockCookie(token, "other-secret-other-secret-other!!")).toBe(false);
    expect(verifyUnlockCookie("v1.1.abcd.sig", secret)).toBe(false);
    expect(verifyUnlockCookie(undefined, secret)).toBe(false);
  });

  it("marks the cookie HttpOnly, Secure, and SameSite=Lax", () => {
    const header = unlockCookieHeader("token", true);
    expect(header).toContain("HttpOnly");
    expect(header).toContain("Secure");
    expect(header).toContain("SameSite=Lax");
    expect(header).toContain("Path=/");
    expect(header).toContain(`Max-Age=${COOKIE_MAX_AGE_SEC}`);
    expect(header).not.toMatch(/passphrase|api[_-]?key/i);
  });

  it("compares passphrases without leaking length through an early exit", () => {
    expect(passphrasesMatch("correct horse battery", "correct horse battery")).toBe(true);
    expect(passphrasesMatch("wrong", "correct horse battery")).toBe(false);
  });
});
