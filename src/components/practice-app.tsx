"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Eye, RotateCcw, Shapes, Sparkles } from "lucide-react";
import { AboutCard } from "./about-card";
import { AppHeader } from "./app-header";
import { SectionNav } from "./section-nav";
import { getStore } from "@/lib/storage";
import { onLibrarySyncComplete } from "@/lib/library-events";
import { ICON_CATEGORIES, categoryCounts, iconTagCounts } from "@/lib/palette";
import {
  PRACTICE_SESSION_LENGTHS,
  answer,
  buildDeck,
  cardProgressLabel,
  currentCard,
  filterPracticeIcons,
  iconsForIds,
  isSessionComplete,
  readPracticeStats,
  recordPracticeResult,
  revealCard,
  sessionSummary,
  startSession,
  writePracticeStats,
  type PracticeSession,
  type PracticeSessionLength,
  type PracticeStats,
} from "@/lib/practice";
import type { SnippedIcon } from "@/lib/types";

function useBlobUrl(blob: Blob): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const objectUrl = URL.createObjectURL(blob);
    // Object URLs are only available in the browser after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [blob]);
  return url;
}

function RevealedIcon({ blob, label }: { blob: Blob; label: string }) {
  const url = useBlobUrl(blob);
  if (!url) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt={label} className="max-h-full max-w-full object-contain" data-testid="practice-icon" />
  );
}

function localStore(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function PracticeApp() {
  const [icons, setIcons] = useState<SnippedIcon[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [category, setCategory] = useState("");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [length, setLength] = useState<PracticeSessionLength>(10);
  const [stats, setStats] = useState<PracticeStats>({});
  const [session, setSession] = useState<PracticeSession | null>(null);
  const [deckIcons, setDeckIcons] = useState<SnippedIcon[]>([]);

  const reload = useCallback(async () => {
    try {
      const allIcons = await getStore().listIcons();
      setIcons(allIcons);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not open Practice on this device.");
      setIcons([]);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
  }, [reload]);

  useEffect(() => {
    return onLibrarySyncComplete((detail) => {
      if (detail.pulled || detail.importedNoteIds.length > 0) void reload();
    });
  }, [reload]);

  useEffect(() => {
    // Stats live in localStorage, which is only readable after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStats(readPracticeStats(localStore()));
  }, []);

  const all = useMemo(() => icons ?? [], [icons]);
  const categories = useMemo(() => categoryCounts(all), [all]);
  const tags = useMemo(() => iconTagCounts(all), [all]);
  const matching = useMemo(
    () => filterPracticeIcons(all, { category, tags: selectedTags }),
    [all, category, selectedTags],
  );

  const iconById = useMemo(() => new Map(all.map((icon) => [icon.id, icon])), [all]);
  const deckById = useMemo(() => new Map(deckIcons.map((icon) => [icon.id, icon])), [deckIcons]);
  const card = session ? currentCard(session) : null;
  const currentIcon = card ? (deckById.get(card.iconId) ?? iconById.get(card.iconId) ?? null) : null;
  const summary = session ? sessionSummary(session) : null;
  const inSession = Boolean(session && !isSessionComplete(session));
  const finished = Boolean(session && isSessionComplete(session));

  const persistStats = (next: PracticeStats) => {
    setStats(next);
    writePracticeStats(localStore(), next);
  };

  const beginSession = (pool: SnippedIcon[], sessionLength: PracticeSessionLength) => {
    const deck = buildDeck(pool, { category: "", tags: [], length: sessionLength }, stats, Math.random);
    setDeckIcons(deck);
    setSession(startSession(deck.map((icon) => icon.id)));
  };

  const startFromSetup = () => {
    if (matching.length === 0) return;
    beginSession(matching, length);
  };

  const startTrickyAgain = () => {
    if (!session) return;
    const tricky = iconsForIds(all, session.trickyIds);
    if (tricky.length === 0) return;
    beginSession(tricky, "all");
  };

  const reveal = useCallback(() => {
    setSession((current) => (current ? revealCard(current) : current));
  }, []);

  const mark = useCallback(
    (result: "got" | "again") => {
      if (!session || !session.revealed) return;
      const showing = currentCard(session);
      if (!showing) return;
      setSession(answer(session, result));
      persistStats(recordPracticeResult(stats, showing.iconId, result, new Date().toISOString()));
    },
    [session, stats],
  );

  useEffect(() => {
    if (!inSession) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) {
        return;
      }
      if (event.key === " " || event.key === "Enter") {
        if (session?.revealed) return;
        event.preventDefault();
        reveal();
        return;
      }
      if (!session?.revealed) return;
      if (event.key === "ArrowRight" || event.key === "g" || event.key === "G") {
        event.preventDefault();
        mark("got");
      } else if (event.key === "ArrowLeft" || event.key === "a" || event.key === "A") {
        event.preventDefault();
        mark("again");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inSession, session?.revealed, reveal, mark]);

  const toggleTag = (tag: string) =>
    setSelectedTags((current) => (current.includes(tag) ? current.filter((t) => t !== tag) : [...current, tag]));

  const pill = (active: boolean) =>
    `tap rounded-full border px-3 text-sm font-medium ${
      active ? "border-accent bg-accent text-white" : "border-line bg-card text-ink-soft hover:bg-paper-deep"
    }`;

  const liveStatus = session
    ? finished
      ? `Practice finished. Got it ${summary?.got ?? 0}. Practice again ${summary?.again ?? 0}.`
      : cardProgressLabel(session)
    : "";

  return (
    <div className="min-h-dvh pb-[env(safe-area-inset-bottom)]">
      <AppHeader>
        <SectionNav current="practice" />
      </AppHeader>
      <main className="mx-auto max-w-3xl px-4 py-5 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Practice</h1>
            <p className="text-sm text-ink-soft">
              Recall a drawing from its name, sketch it on paper, then reveal your own icon and mark how it went.
            </p>
          </div>
        </div>

        <p role="status" aria-live="polite" className="sr-only-live" data-testid="practice-live">
          {liveStatus}
        </p>

        {loadError && (
          <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-red-800">
            {loadError}
          </p>
        )}

        {icons === null && !loadError && <p className="mt-8 text-ink-soft">Opening your Icon Palette…</p>}

        {icons !== null && all.length === 0 && !loadError && (
          <div className="mt-8 rounded-2xl border border-dashed border-line bg-card px-6 py-12 text-center" data-testid="practice-empty">
            <Shapes aria-hidden className="mx-auto h-10 w-10 text-ink-faint" />
            <h2 className="mt-3 text-lg font-semibold">No icons to practise yet</h2>
            <p className="mx-auto mt-2 max-w-md text-ink-soft">
              Snip a few drawings into your Icon Palette first. Practice uses those same hand-drawn icons.
            </p>
            <Link href="/palette" className="tap mt-5 inline-flex items-center rounded-xl bg-accent px-5 font-semibold text-white" data-testid="practice-open-palette">
              Open Icon Palette
            </Link>
          </div>
        )}

        {all.length > 0 && !session && (
          <section className="mt-5 space-y-4" data-testid="practice-setup" aria-label="Practice setup">
            <div className="rounded-2xl border border-line bg-card p-4 shadow-sm">
              <h2 className="text-lg font-semibold">Choose what to practise</h2>
              <p className="mt-1 text-sm text-ink-soft">
                {matching.length} icon{matching.length === 1 ? "" : "s"} match. Icons you missed before are more likely to come up first.
              </p>
              <p className="mt-3 text-sm font-medium text-ink">Category</p>
              <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Filter by category">
                <button type="button" className={pill(category === "")} aria-pressed={category === ""} onClick={() => setCategory("")} data-testid="practice-category-all">
                  All categories ({all.length})
                </button>
                {ICON_CATEGORIES.filter((name) => categories.some((c) => c.value === name)).map((name) => {
                  const count = categories.find((c) => c.value === name)?.count ?? 0;
                  return (
                    <button
                      key={name}
                      type="button"
                      className={pill(category === name)}
                      aria-pressed={category === name}
                      onClick={() => setCategory(category === name ? "" : name)}
                      data-testid="practice-category-pill"
                    >
                      {name} ({count})
                    </button>
                  );
                })}
              </div>
              {tags.length > 0 && (
                <>
                  <p className="mt-4 text-sm font-medium text-ink">Tags</p>
                  <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Filter by tag">
                    {tags.map((t) => (
                      <button
                        key={t.value}
                        type="button"
                        className={pill(selectedTags.includes(t.value))}
                        aria-pressed={selectedTags.includes(t.value)}
                        onClick={() => toggleTag(t.value)}
                        data-testid="practice-tag-pill"
                      >
                        {t.value} ({t.count})
                      </button>
                    ))}
                  </div>
                </>
              )}
              <p className="mt-4 text-sm font-medium text-ink">Session length</p>
              <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Session length">
                {PRACTICE_SESSION_LENGTHS.map((option) => (
                  <button
                    key={String(option)}
                    type="button"
                    role="radio"
                    aria-checked={length === option}
                    className={pill(length === option)}
                    onClick={() => setLength(option)}
                    data-testid={`practice-length-${option}`}
                  >
                    {option === "all" ? "All matching" : `${option} cards`}
                  </button>
                ))}
              </div>
              {matching.length === 0 && (
                <p className="mt-4 text-sm text-ink-soft" data-testid="practice-no-match">
                  No icons match this category or those tags. Clear a filter and try again.
                </p>
              )}
              <button
                type="button"
                className="tap mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-5 font-semibold text-white hover:bg-accent-dark disabled:opacity-50 sm:w-auto"
                onClick={startFromSetup}
                disabled={matching.length === 0}
                data-testid="practice-start"
              >
                <Sparkles aria-hidden className="h-4 w-4" /> Start practice
              </button>
            </div>
            <p className="text-xs text-ink-faint">
              Practice scores stay on this device only. They are not included in backups or OneDrive sync.
            </p>
          </section>
        )}

        {inSession && session && !currentIcon && (
          <p className="mt-8 text-ink-soft" data-testid="practice-missing-icon">
            This icon is no longer in the Palette.{" "}
            <button type="button" className="underline" onClick={() => setSession(null)}>
              Back to setup
            </button>
          </p>
        )}

        {inSession && session && currentIcon && (
          <section className="mt-5" data-testid="practice-session" aria-label="Practice card">
            <p className="text-sm font-medium text-ink-soft" data-testid="practice-position">
              {cardProgressLabel(session)}
            </p>
            <article className="mt-3 rounded-3xl border border-line bg-card px-5 py-8 text-center shadow-sm sm:px-8" data-testid="practice-card">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">Draw or recall this icon</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl" data-testid="practice-prompt">
                {currentIcon.label}
              </h2>
              <p className="mt-3">
                <span className="rounded-full bg-paper-deep px-3 py-1 text-sm font-medium" data-testid="practice-card-category">
                  {currentIcon.category}
                </span>
              </p>
              {currentIcon.tags.length > 0 && (
                <ul className="mt-3 flex flex-wrap justify-center gap-1.5" data-testid="practice-card-tags">
                  {currentIcon.tags.map((tag) => (
                    <li key={tag} className="rounded-full bg-accent-soft px-2.5 py-1 text-sm font-medium text-accent-dark">
                      {tag}
                    </li>
                  ))}
                </ul>
              )}
              {card?.retry && (
                <p className="mt-3 text-sm text-accent-dark" data-testid="practice-retry-note">
                  This one came back so you can try it again.
                </p>
              )}

              {!session.revealed ? (
                <div className="mt-8">
                  <p className="text-sm text-ink-soft">Sketch it on paper, or picture it in your mind. Then reveal your drawing.</p>
                  <button
                    type="button"
                    className="tap mt-5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-accent px-6 text-lg font-semibold text-white hover:bg-accent-dark sm:w-auto"
                    onClick={reveal}
                    data-testid="practice-reveal"
                  >
                    <Eye aria-hidden className="h-5 w-5" /> Reveal
                  </button>
                  <p className="mt-3 text-xs text-ink-faint">Keyboard: Space or Enter to reveal.</p>
                </div>
              ) : (
                <div className="mt-6">
                  <div className="checkerboard mx-auto flex h-52 items-center justify-center rounded-2xl p-4 sm:h-64" data-testid="practice-reveal-panel">
                    <RevealedIcon blob={currentIcon.blob} label={currentIcon.label} />
                  </div>
                  <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      className="tap inline-flex min-h-12 items-center justify-center rounded-2xl border border-line bg-paper px-4 text-lg font-semibold hover:bg-paper-deep"
                      onClick={() => mark("again")}
                      data-testid="practice-again"
                    >
                      Practice again
                    </button>
                    <button
                      type="button"
                      className="tap inline-flex min-h-12 items-center justify-center rounded-2xl bg-accent px-4 text-lg font-semibold text-white hover:bg-accent-dark"
                      onClick={() => mark("got")}
                      data-testid="practice-got"
                    >
                      Got it
                    </button>
                  </div>
                  <p className="mt-3 text-xs text-ink-faint">Keyboard: Left arrow or A for Practice again. Right arrow or G for Got it.</p>
                </div>
              )}
            </article>
            <button
              type="button"
              className="tap mt-4 text-sm text-accent-dark underline"
              onClick={() => {
                setSession(null);
                setDeckIcons([]);
              }}
              data-testid="practice-stop"
            >
              End session and go back
            </button>
          </section>
        )}

        {finished && summary && (
          <section className="mt-5 rounded-3xl border border-line bg-card px-5 py-8 text-center shadow-sm" data-testid="practice-summary">
            <h2 className="text-2xl font-semibold">Session complete</h2>
            <p className="mt-2 text-ink-soft">You worked through {summary.deckSize} icon{summary.deckSize === 1 ? "" : "s"}.</p>
            <dl className="mx-auto mt-5 grid max-w-md grid-cols-3 gap-3 text-center">
              <div className="rounded-2xl bg-paper-deep px-2 py-3">
                <dt className="text-xs font-medium text-ink-soft">Answers</dt>
                <dd className="text-2xl font-semibold" data-testid="practice-summary-answered">
                  {summary.answered}
                </dd>
              </div>
              <div className="rounded-2xl bg-paper-deep px-2 py-3">
                <dt className="text-xs font-medium text-ink-soft">Got it</dt>
                <dd className="text-2xl font-semibold" data-testid="practice-summary-got">
                  {summary.got}
                </dd>
              </div>
              <div className="rounded-2xl bg-paper-deep px-2 py-3">
                <dt className="text-xs font-medium text-ink-soft">Again</dt>
                <dd className="text-2xl font-semibold" data-testid="practice-summary-again">
                  {summary.again}
                </dd>
              </div>
            </dl>
            {summary.trickyCount > 0 ? (
              <button
                type="button"
                className="tap mt-6 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-accent px-5 font-semibold text-white hover:bg-accent-dark sm:w-auto"
                onClick={startTrickyAgain}
                data-testid="practice-tricky"
              >
                <RotateCcw aria-hidden className="h-4 w-4" /> Practice the tricky ones again
              </button>
            ) : (
              <p className="mt-5 text-sm text-ink-soft">Every card was marked Got it. Nice recall.</p>
            )}
            <div className="mt-4">
              <button
                type="button"
                className="tap inline-flex items-center justify-center rounded-xl border border-line px-4 font-medium hover:bg-paper-deep"
                onClick={() => {
                  setSession(null);
                  setDeckIcons([]);
                }}
                data-testid="practice-back-setup"
              >
                Back to setup
              </button>
            </div>
          </section>
        )}
      </main>
      <div className="mx-auto max-w-7xl px-4 pb-8 sm:px-6">
        <AboutCard />
      </div>
    </div>
  );
}
