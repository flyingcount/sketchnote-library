/**
 * In-memory Generate rate limits. Per Vercel instance this is imperfect, and it
 * still slows a leaked unlock cookie. Counts reset when the instance sleeps.
 */

export const OUTLINE_SHORT_WINDOW_MS = 10 * 60 * 1000;
export const OUTLINE_DAY_WINDOW_MS = 24 * 60 * 60 * 1000;
export const OUTLINE_SHORT_LIMIT = 8;
export const OUTLINE_DAY_LIMIT = 40;
export const IP_SHORT_LIMIT = 24;
export const IP_DAY_LIMIT = 80;
export const UNLOCK_SHORT_LIMIT = 10;
export const YOUTUBE_SHORT_LIMIT = 12;
export const YOUTUBE_URL_LIMIT = 500;

type StampList = number[];

const cookieOutline = new Map<string, StampList>();
const ipOutline = new Map<string, StampList>();
const ipUnlock = new Map<string, StampList>();
const ipYoutube = new Map<string, StampList>();

function prune(stamps: StampList, now: number, windowMs: number): StampList {
  return stamps.filter((stamp) => now - stamp < windowMs);
}

function countSince(stamps: StampList, now: number, windowMs: number): number {
  return prune(stamps, now, windowMs).length;
}

function push(map: Map<string, StampList>, key: string, now: number): void {
  const next = prune(map.get(key) ?? [], now, OUTLINE_DAY_WINDOW_MS);
  next.push(now);
  map.set(key, next);
}

export function takeUnlockAttempt(ip: string, now = Date.now()): boolean {
  const stamps = prune(ipUnlock.get(ip) ?? [], now, OUTLINE_SHORT_WINDOW_MS);
  ipUnlock.set(ip, stamps);
  if (stamps.length >= UNLOCK_SHORT_LIMIT) return false;
  stamps.push(now);
  ipUnlock.set(ip, stamps);
  return true;
}

export function takeOutlineSlot(cookieKey: string, ip: string, now = Date.now()): boolean {
  const cookieStamps = prune(cookieOutline.get(cookieKey) ?? [], now, OUTLINE_DAY_WINDOW_MS);
  const ipStamps = prune(ipOutline.get(ip) ?? [], now, OUTLINE_DAY_WINDOW_MS);
  cookieOutline.set(cookieKey, cookieStamps);
  ipOutline.set(ip, ipStamps);
  if (countSince(cookieStamps, now, OUTLINE_SHORT_WINDOW_MS) >= OUTLINE_SHORT_LIMIT) return false;
  if (cookieStamps.length >= OUTLINE_DAY_LIMIT) return false;
  if (countSince(ipStamps, now, OUTLINE_SHORT_WINDOW_MS) >= IP_SHORT_LIMIT) return false;
  if (ipStamps.length >= IP_DAY_LIMIT) return false;
  push(cookieOutline, cookieKey, now);
  push(ipOutline, ip, now);
  return true;
}

export function takeYoutubeAttempt(ip: string, now = Date.now()): boolean {
  const stamps = prune(ipYoutube.get(ip) ?? [], now, OUTLINE_SHORT_WINDOW_MS);
  ipYoutube.set(ip, stamps);
  if (stamps.length >= YOUTUBE_SHORT_LIMIT) return false;
  stamps.push(now);
  ipYoutube.set(ip, stamps);
  return true;
}

export function resetGenerateRateLimitForTests(): void {
  cookieOutline.clear();
  ipOutline.clear();
  ipUnlock.clear();
  ipYoutube.clear();
}
