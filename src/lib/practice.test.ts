import { describe, expect, it } from "vitest";
import {
  PRACTICE_REQUEUE_AHEAD,
  PRACTICE_STATS_KEY,
  answer,
  buildDeck,
  cardProgressLabel,
  createSeededRng,
  currentCard,
  filterPracticeIcons,
  isSessionComplete,
  parsePracticeStats,
  readPracticeStats,
  recordPracticeResult,
  revealCard,
  sessionSummary,
  startSession,
  writePracticeStats,
  type PracticeDeckFilter,
  type PracticeIconLike,
  type PracticeStats,
} from "./practice";
import type { StorageLike } from "./onedrive-tombstones";

function icon(id: string, extra: Partial<PracticeIconLike> = {}): PracticeIconLike {
  return {
    id,
    label: extra.label ?? id,
    category: extra.category ?? "Concepts",
    tags: extra.tags ?? [],
  };
}

function memoryStorage(initial: Record<string, string> = {}): StorageLike {
  const data = { ...initial };
  return {
    getItem: (key) => (key in data ? data[key]! : null),
    setItem: (key, value) => {
      data[key] = value;
    },
    removeItem: (key) => {
      delete data[key];
    },
  };
}

const allFilter: PracticeDeckFilter = { category: "", tags: [], length: "all" };

describe("filterPracticeIcons", () => {
  const icons = [
    icon("a", { category: "People", tags: ["work", "face"] }),
    icon("b", { category: "Concepts", tags: ["idea"] }),
    icon("c", { category: "People", tags: ["idea"] }),
  ];

  it("filters by category and by every selected tag", () => {
    expect(filterPracticeIcons(icons, { category: "People", tags: [] }).map((i) => i.id)).toEqual(["a", "c"]);
    expect(filterPracticeIcons(icons, { category: "", tags: ["idea"] }).map((i) => i.id)).toEqual(["b", "c"]);
    expect(filterPracticeIcons(icons, { category: "People", tags: ["idea"] }).map((i) => i.id)).toEqual(["c"]);
    expect(filterPracticeIcons(icons, { category: "", tags: [] })).toHaveLength(3);
  });
});

describe("buildDeck", () => {
  const icons = Array.from({ length: 8 }, (_, i) => icon(`i${i}`));

  it("honours session length and keeps every matching icon when length is all", () => {
    const rng = createSeededRng(1);
    expect(buildDeck(icons, { ...allFilter, length: 10 }, {}, rng)).toHaveLength(8);
    expect(buildDeck(icons, { ...allFilter, length: 20 }, {}, createSeededRng(2))).toHaveLength(8);
    const ten = Array.from({ length: 15 }, (_, i) => icon(`n${i}`));
    expect(buildDeck(ten, { ...allFilter, length: 10 }, {}, createSeededRng(3))).toHaveLength(10);
    expect(buildDeck(ten, { ...allFilter, length: "all" }, {}, createSeededRng(4))).toHaveLength(15);
  });

  it("applies category and tag filters before cutting the deck", () => {
    const mixed = [
      icon("p1", { category: "People", tags: ["team"] }),
      icon("p2", { category: "People", tags: ["solo"] }),
      icon("c1", { category: "Concepts", tags: ["team"] }),
    ];
    const deck = buildDeck(mixed, { category: "People", tags: ["team"], length: "all" }, {}, createSeededRng(9));
    expect(deck.map((i) => i.id)).toEqual(["p1"]);
  });

  it("is deterministic for a seeded RNG", () => {
    const a = buildDeck(icons, allFilter, {}, createSeededRng(42)).map((i) => i.id);
    const b = buildDeck(icons, allFilter, {}, createSeededRng(42)).map((i) => i.id);
    expect(a).toEqual(b);
  });

  it("weights selection and order toward missed icons", () => {
    const pool = Array.from({ length: 20 }, (_, i) => icon(`w${i}`));
    const stats: PracticeStats = {
      w0: { seen: 12, missed: 10, lastSeen: "2026-01-01T00:00:00.000Z" },
      w1: { seen: 12, missed: 0, lastSeen: "2026-01-01T00:00:00.000Z" },
    };
    let missedPicked = 0;
    let cleanPicked = 0;
    let missedEarlier = 0;
    const trials = 240;
    for (let seed = 1; seed <= trials; seed++) {
      const deck = buildDeck(pool, { ...allFilter, length: 10 }, stats, createSeededRng(seed));
      const ids = deck.map((i) => i.id);
      if (ids.includes("w0")) missedPicked++;
      if (ids.includes("w1")) cleanPicked++;
      const full = buildDeck(pool, allFilter, stats, createSeededRng(seed + 1000)).map((i) => i.id);
      if (full.indexOf("w0") < full.indexOf("w1")) missedEarlier++;
    }
    expect(missedPicked).toBeGreaterThan(cleanPicked);
    expect(missedEarlier).toBeGreaterThan(trials / 2);
  });
});

describe("session flow", () => {
  it("requeues Practice again a few cards later", () => {
    let session = startSession(["a", "b", "c", "d", "e"]);
    session = revealCard(session);
    session = answer(session, "again");
    expect(session.queue.map((c) => c.iconId)).toEqual(["b", "c", "d", "a", "e"]);
    expect(session.queue[PRACTICE_REQUEUE_AHEAD]?.iconId).toBe("a");
    expect(session.queue[PRACTICE_REQUEUE_AHEAD]?.retry).toBe(true);
    expect(currentCard(session)?.iconId).toBe("b");
    expect(session.revealed).toBe(false);
    expect(session.trickyIds).toEqual(["a"]);
  });

  it("requeues at the end when fewer than three cards remain", () => {
    let session = startSession(["a", "b"]);
    session = answer(revealCard(session), "again");
    expect(session.queue.map((c) => c.iconId)).toEqual(["b", "a"]);
  });

  it("ignores answers until the card is revealed", () => {
    const session = startSession(["a"]);
    expect(answer(session, "got")).toEqual(session);
  });

  it("completes after every remaining card is marked Got it", () => {
    let session = startSession(["a", "b"]);
    expect(cardProgressLabel(session)).toBe("Card 1 of 2");
    session = answer(revealCard(session), "got");
    expect(cardProgressLabel(session)).toBe("Card 2 of 2");
    session = answer(revealCard(session), "got");
    expect(isSessionComplete(session)).toBe(true);
    expect(sessionSummary(session)).toEqual({
      deckSize: 2,
      answered: 2,
      got: 2,
      again: 0,
      trickyIds: [],
      trickyCount: 0,
      complete: true,
    });
  });

  it("keeps a last-card retry in the session until it is marked Got it", () => {
    let session = startSession(["only"]);
    session = answer(revealCard(session), "again");
    expect(isSessionComplete(session)).toBe(false);
    expect(currentCard(session)?.iconId).toBe("only");
    session = answer(revealCard(session), "got");
    expect(isSessionComplete(session)).toBe(true);
    expect(sessionSummary(session).again).toBe(1);
    expect(sessionSummary(session).trickyIds).toEqual(["only"]);
  });
});

describe("practice stats", () => {
  it("records seen, missed, and lastSeen", () => {
    let stats: PracticeStats = {};
    stats = recordPracticeResult(stats, "bulb", "again", "2026-12-28T10:00:00.000Z");
    stats = recordPracticeResult(stats, "bulb", "got", "2026-12-28T10:01:00.000Z");
    expect(stats.bulb).toEqual({ seen: 2, missed: 1, lastSeen: "2026-12-28T10:01:00.000Z" });
  });

  it("ignores corrupt stats and skips bad entries", () => {
    expect(parsePracticeStats(null)).toEqual({});
    expect(parsePracticeStats("not-json")).toEqual({});
    expect(parsePracticeStats("[]")).toEqual({});
    expect(parsePracticeStats({ bulb: "nope", ok: { seen: 2, missed: 1, lastSeen: "t" }, bad: { seen: -1, missed: 0 } })).toEqual({
      ok: { seen: 2, missed: 1, lastSeen: "t" },
    });
    expect(parsePracticeStats({ clamp: { seen: 1, missed: 9, lastSeen: 3 } })).toEqual({
      clamp: { seen: 1, missed: 1, lastSeen: "" },
    });
  });

  it("round-trips through storage and survives unreadable storage", () => {
    const storage = memoryStorage();
    const stats = recordPracticeResult({}, "arrow", "again", "2026-12-28T12:00:00.000Z");
    writePracticeStats(storage, stats);
    expect(storage.getItem(PRACTICE_STATS_KEY)).toContain("arrow");
    expect(readPracticeStats(storage)).toEqual(stats);

    const broken = memoryStorage({ [PRACTICE_STATS_KEY]: "{nope" });
    expect(readPracticeStats(broken)).toEqual({});
    expect(readPracticeStats(null)).toEqual({});
  });
});
