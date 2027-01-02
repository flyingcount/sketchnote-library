/**
 * Signed unlock cookie for Azure Generate. Server-only. The passphrase is never
 * stored in the cookie, localStorage, or the client bundle.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const UNLOCK_COOKIE_NAME = "sketchnote_generate_unlock";
export const COOKIE_MAX_AGE_SEC = 30 * 24 * 60 * 60;

export function signUnlockCookie(secret: string, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + COOKIE_MAX_AGE_SEC;
  const nonce = randomBytes(16).toString("hex");
  const payload = `v1.${exp}.${nonce}`;
  const sig = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyUnlockCookie(value: string | undefined, secret: string, now = Date.now()): boolean {
  if (!value || !secret) return false;
  const parts = value.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return false;
  const payload = `${parts[0]}.${parts[1]}.${parts[2]}`;
  const expected = createHmac("sha256", secret).update(payload).digest("base64url");
  const given = parts[3] ?? "";
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  const exp = Number(parts[1]);
  if (!Number.isFinite(exp) || exp * 1000 <= now) return false;
  return /^[0-9a-f]{32}$/.test(parts[2] ?? "");
}

export function readCookie(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    if (trimmed.slice(0, eq) === name) return decodeURIComponent(trimmed.slice(eq + 1));
  }
  return undefined;
}

export function unlockCookieHeader(token: string, secure: boolean): string {
  const parts = [
    `${UNLOCK_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${COOKIE_MAX_AGE_SEC}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function clearUnlockCookieHeader(secure: boolean): string {
  const parts = [`${UNLOCK_COOKIE_NAME}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function requestIsHttps(request: Request): boolean {
  const forwarded = request.headers.get("x-forwarded-proto");
  if (forwarded) return forwarded.split(",")[0]?.trim() === "https";
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}

export function cookieRateKey(token: string): string {
  return createHmac("sha256", "sketchnote-rate").update(token).digest("hex");
}

export function passphrasesMatch(given: string, expected: string): boolean {
  const left = createHmac("sha256", "sketchnote-passphrase").update(given).digest();
  const right = createHmac("sha256", "sketchnote-passphrase").update(expected).digest();
  return timingSafeEqual(left, right);
}
