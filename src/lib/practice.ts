/**
 * Pure Visual Vocabulary Practice helpers: deck building, card flow, and
 * per-icon stats. No React, DOM, or IndexedDB.
 */
import { normalizeTags } from "./library";
import type { StorageLike } from "./onedrive-tombstones";

export const PRACTICE_STATS_KEY = "sketchnote-library.practice.stats.v1";

/** How many remaining cards to skip before a "Practice again" card returns. */
export const PRACTICE_REQUEUE_AHEAD = 3;

export const PRACTICE_SESSION_LENGTHS = [10, 20, "all"] as const;
export type PracticeSessionLength = (typeof PRACTICE_SESSION_LENGTHS)[number];

export type PracticeAnswer = "got" | "again";

export type PracticeRng = () => number;

export interface PracticeIconLike {
  id: string;
  label: string;
  category: string;
  tags: string[];
}

export interface PracticeDeckFilter {
  /** Empty string means all categories. */
  category: string;
  /** Every selected tag must be present. */
  tags: string[];
  length: PracticeSessionLength;
}

export interface PracticeIconStats {
  seen: number;
  missed: number;
  lastSeen: string;
}

export type PracticeStats = Record<string, PracticeIconStats>;

export interface PracticeCard {
  iconId: string;
  /** True when this appearance was requeued after "Practice again". */
  retry: boolean;
}

export interface PracticeSession {
  queue: PracticeCard[];
  revealed: boolean;
  got: number;
  again: number;
  /** Unique icon ids marked Practice again at least once this session. */
  trickyIds: string[];
  deckSize: number;
  answered: number;
}

export interface PracticeSummary {
  deckSize: number;
  answered: number;
  got: number;
  again: number;
  trickyIds: string[];
  trickyCount: number;
  complete: boolean;
}

/** Mulberry32 seeded RNG in [0, 1). */
export function createSeededRng(seed: number): PracticeRng {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function parseSessionLength(value: unknown): PracticeSessionLength {
  if (value === 10 || value === "10") return 10;
  if (value === 20 || value === "20") return 20;
  return "all";
}

export function filterPracticeIcons<T extends PracticeIconLike>(
  icons: T[],
  filter: Pick<PracticeDeckFilter, "category" | "tags">,
): T[] {
  const wanted = normalizeTags(filter.tags ?? []);
  const category = typeof filter.category === "string" ? filter.category : "";
  return icons
    .filter((icon) => !category || icon.category === category)
    .filter((icon) => wanted.every((tag) => icon.tags.includes(tag)));
}

function clampCount(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const n = Math.floor(value);
  if (n < 0) return null;
  return n;
}

function coerceIconStats(value: unknown): PracticeIconStats | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const seen = clampCount(row.seen);
  const missed = clampCount(row.missed);
  if (seen === null || missed === null) return null;
  const lastSeen = typeof row.lastSeen === "string" ? row.lastSeen : "";
  return { seen, missed: Math.min(missed, seen), lastSeen };
}

/** Parse stored stats. Corrupt or unknown shapes become an empty map. */
export function parsePracticeStats(raw: unknown): PracticeStats {
  let value = raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return {};
    try {
      value = JSON.parse(trimmed) as unknown;
    } catch {
      return {};
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const stats: PracticeStats = {};
  for (const [id, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!id) continue;
    const parsed = coerceIconStats(entry);
    if (parsed) stats[id] = parsed;
  }
  return stats;
}

export function serializePracticeStats(stats: PracticeStats): string {
  return JSON.stringify(parsePracticeStats(stats));
}

export function readPracticeStats(storage: StorageLike | null): PracticeStats {
  if (!storage) return {};
  try {
    return parsePracticeStats(storage.getItem(PRACTICE_STATS_KEY));
  } catch {
    return {};
  }
}

export function writePracticeStats(storage: StorageLike | null, stats: PracticeStats): void {
  if (!storage) return;
  try {
    storage.setItem(PRACTICE_STATS_KEY, serializePracticeStats(stats));
  } catch {
    // Private mode can block localStorage; practice still works in memory.
  }
}

export function recordPracticeResult(
  stats: PracticeStats,
  iconId: string,
  result: PracticeAnswer,
  lastSeen: string,
): PracticeStats {
  if (!iconId) return stats;
  const current = stats[iconId] ?? { seen: 0, missed: 0, lastSeen: "" };
  return {
    ...stats,
    [iconId]: {
      seen: current.seen + 1,
      missed: current.missed + (result === "again" ? 1 : 0),
      lastSeen,
    },
  };
}

/** Higher weight → more likely to be chosen and to appear earlier. */
export function practiceIconWeight(iconId: string, stats: PracticeStats): number {
  const row = stats[iconId];
  if (!row || row.seen <= 0) return 2;
  const missRate = row.missed / row.seen;
  return 1 + row.missed * 2 + missRate * 3;
}

function pickWeightedIndex(weights: number[], rng: PracticeRng): number {
  const total = weights.reduce((sum, w) => sum + w, 0);
  if (total <= 0) return 0;
  let ticket = rng() * total;
  for (let i = 0; i < weights.length; i++) {
    ticket -= weights[i]!;
    if (ticket <= 0) return i;
  }
  return weights.length - 1;
}

function weightedSample<T extends PracticeIconLike>(icons: T[], stats: PracticeStats, rng: PracticeRng, count: number): T[] {
  const remaining = [...icons];
  const picked: T[] = [];
  const limit = Math.max(0, Math.min(count, remaining.length));
  while (picked.length < limit && remaining.length > 0) {
    const weights = remaining.map((icon) => practiceIconWeight(icon.id, stats));
    const index = pickWeightedIndex(weights, rng);
    picked.push(remaining[index]!);
    remaining.splice(index, 1);
  }
  return picked;
}

function sessionCount(length: PracticeSessionLength, available: number): number {
  if (length === "all") return available;
  return Math.min(length, available);
}

function deckLimit(length: PracticeDeckFilter["length"] | number, available: number): number {
  if (length === "all") return available;
  if (typeof length === "number" && Number.isFinite(length) && length > 0) {
    return Math.min(Math.floor(length), available);
  }
  return sessionCount(parseSessionLength(length), available);
}

/**
 * Filter, weight toward missed icons, and cut to the session length.
 * `rng` should return values in [0, 1).
 */
export function buildDeck<T extends PracticeIconLike>(
  icons: T[],
  filter: PracticeDeckFilter,
  stats: PracticeStats,
  rng: PracticeRng,
): T[] {
  const matching = filterPracticeIcons(icons, filter);
  const count = deckLimit(filter.length, matching.length);
  return weightedSample(matching, parsePracticeStats(stats), rng, count);
}

export function startSession(iconIds: string[]): PracticeSession {
  const unique = [...new Set(iconIds.filter(Boolean))];
  return {
    queue: unique.map((iconId) => ({ iconId, retry: false })),
    revealed: false,
    got: 0,
    again: 0,
    trickyIds: [],
    deckSize: unique.length,
    answered: 0,
  };
}

export function currentCard(session: PracticeSession): PracticeCard | null {
  return session.queue[0] ?? null;
}

export function isSessionComplete(session: PracticeSession): boolean {
  return session.queue.length === 0;
}

export function revealCard(session: PracticeSession): PracticeSession {
  if (session.queue.length === 0 || session.revealed) return session;
  return { ...session, revealed: true };
}

function requeueCard(queue: PracticeCard[], card: PracticeCard): PracticeCard[] {
  const rest = queue.slice(1);
  const index = Math.min(PRACTICE_REQUEUE_AHEAD, rest.length);
  const next = [...rest];
  next.splice(index, 0, { iconId: card.iconId, retry: true });
  return next;
}

/**
 * Record Got it or Practice again. Ignored until the current card is revealed.
 * Practice again re-inserts the card a few positions later.
 */
export function answer(session: PracticeSession, result: PracticeAnswer): PracticeSession {
  const card = currentCard(session);
  if (!card || !session.revealed) return session;
  if (result === "got") {
    return {
      ...session,
      queue: session.queue.slice(1),
      revealed: false,
      got: session.got + 1,
      answered: session.answered + 1,
    };
  }
  const trickyIds = session.trickyIds.includes(card.iconId) ? session.trickyIds : [...session.trickyIds, card.iconId];
  return {
    ...session,
    queue: requeueCard(session.queue, card),
    revealed: false,
    again: session.again + 1,
    trickyIds,
    answered: session.answered + 1,
  };
}

export function sessionSummary(session: PracticeSession): PracticeSummary {
  return {
    deckSize: session.deckSize,
    answered: session.answered,
    got: session.got,
    again: session.again,
    trickyIds: [...session.trickyIds],
    trickyCount: session.trickyIds.length,
    complete: isSessionComplete(session),
  };
}

export function cardProgressLabel(session: PracticeSession): string {
  if (session.queue.length === 0) return "Session complete";
  const current = session.answered + 1;
  const total = session.answered + session.queue.length;
  return `Card ${current} of ${total}`;
}

export function iconsForIds<T extends PracticeIconLike>(icons: T[], ids: string[]): T[] {
  const wanted = new Set(ids);
  return icons.filter((icon) => wanted.has(icon.id));
}
