"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ClipboardCopy, Sparkles } from "lucide-react";
import { AppHeader } from "./app-header";
import { SectionNav } from "./section-nav";
import { applyIconMatches, toIconCatalogue, type IconCatalogueEntry } from "@/lib/generate-match";
import {
  CLIPBOARD_BLOCKED_MESSAGE,
  copyTextForHandoff,
  newTabBlockedMessage,
} from "@/lib/generate-handoff";
import { parseHandoffAnswer, type GenerateOutline } from "@/lib/generate-outline";
import {
  buildPasteHandoffPrompt,
  emptyPasteMessage,
  handoffAppName,
  handoffUrl,
  sourceTooLongMessage,
  type HandoffTarget,
} from "@/lib/generate-prompt";
import { isSourceTooLong } from "@/lib/generate-outline";
import {
  emptyGenerateSession,
  sessionHasContent,
  stampSession,
  type GenerateSession,
} from "@/lib/generate-session";
import { getStore } from "@/lib/storage";
import type { SnippedIcon } from "@/lib/types";

const OFFLINE_MESSAGE =
  "Gemini, Copilot, and Azure Generate need an internet connection. Your library still works offline.";

function ideaIconLabel(idea: GenerateOutline["ideas"][number], catalogue: IconCatalogueEntry[]): string {
  if (!idea.iconId) return idea.iconHint || "No matching icon yet";
  return catalogue.find((icon) => icon.id === idea.iconId)?.label ?? idea.iconHint ?? "Matched icon";
}

export function GenerateApp() {
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  const [icons, setIcons] = useState<SnippedIcon[]>([]);
  const [session, setSession] = useState<GenerateSession>(emptyGenerateSession());
  const [status, setStatus] = useState("");
  const [tabBlocked, setTabBlocked] = useState<HandoffTarget | null>(null);
  const promptRef = useRef<HTMLTextAreaElement | null>(null);
  const tryAgainRef = useRef<HTMLTextAreaElement | null>(null);
  const sessionRef = useRef(session);
  const readyRef = useRef(false);

  const catalogue = useMemo(() => toIconCatalogue(icons), [icons]);

  const persist = useCallback(async (next: GenerateSession) => {
    const stamped = stampSession(next);
    sessionRef.current = stamped;
    setSession(stamped);
    readyRef.current = true;
    try {
      await getStore().putGenerateSession(stamped);
    } catch {
      setStatus("Could not save the Generate draft on this device.");
    }
  }, []);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const store = getStore();
        const [saved, palette] = await Promise.all([store.getGenerateSession(), store.listIcons()]);
        if (!active) return;
        setIcons(palette);
        if (saved && sessionHasContent(saved)) {
          sessionRef.current = saved;
          setSession(saved);
          setStatus("Restored the Generate draft from this device.");
        }
        readyRef.current = true;
        setReady(true);
      } catch (err) {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : "Could not open Generate on this device.");
        readyRef.current = true;
        setReady(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const saveNow = () => {
      if (!readyRef.current) return;
      void getStore()
        .putGenerateSession(stampSession(sessionRef.current))
        .catch(() => undefined);
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") saveNow();
    };
    window.addEventListener("pagehide", saveNow);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", saveNow);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, []);

  const updateField = (patch: Partial<GenerateSession>) => {
    const next = { ...sessionRef.current, ...patch };
    sessionRef.current = next;
    setSession(next);
    if (readyRef.current) {
      void getStore()
        .putGenerateSession(stampSession(next))
        .catch(() => undefined);
    }
  };

  const buildPrompt = (): string | null => {
    const source = sessionRef.current.sourceText;
    if (!source.trim()) {
      setStatus(emptyPasteMessage());
      return null;
    }
    if (isSourceTooLong(source)) {
      setStatus(sourceTooLongMessage());
      return null;
    }
    return buildPasteHandoffPrompt({ sourceText: source, catalogue });
  };

  const startHandoff = async (target: HandoffTarget) => {
    const prompt = buildPrompt();
    if (!prompt) return;
    setTabBlocked(null);
    await persist({
      ...sessionRef.current,
      prompt,
      lastHandoff: target,
      parseError: null,
    });
    const copied = await copyTextForHandoff(prompt);
    await persist({
      ...sessionRef.current,
      prompt,
      lastHandoff: target,
      copyFallback: !copied,
      parseError: null,
    });
    if (copied) {
      setStatus(`Copied the prompt. Paste it into ${handoffAppName(target)}, then come back and paste the answer.`);
    } else {
      setStatus(CLIPBOARD_BLOCKED_MESSAGE);
    }
  };

  const parseAnswer = async () => {
    const answer = sessionRef.current.pastedAnswer;
    const prompt = sessionRef.current.prompt;
    const result = parseHandoffAnswer(answer, prompt);
    if (!result.ok) {
      await persist({
        ...sessionRef.current,
        outline: null,
        parseError: result.error,
        tryAgainPrompt: result.tryAgainPrompt,
        parseNotice: null,
        usedBulletFallback: false,
      });
      setStatus(result.error);
      return;
    }
    const outline = applyIconMatches(result.outline, catalogue);
    await persist({
      ...sessionRef.current,
      outline,
      parseError: null,
      tryAgainPrompt: null,
      parseNotice: result.notice,
      usedBulletFallback: result.usedBulletFallback,
    });
    setStatus(result.notice ?? "Outline ready.");
  };

  const copyAgain = async (text: string, which: "prompt" | "try-again") => {
    const copied = await copyTextForHandoff(text);
    if (copied) {
      setStatus("Copied.");
      if (which === "prompt") updateField({ copyFallback: false });
      return;
    }
    setStatus(CLIPBOARD_BLOCKED_MESSAGE);
    const node = which === "prompt" ? promptRef.current : tryAgainRef.current;
    node?.focus();
    node?.select();
  };

  const selectAll = (which: "prompt" | "try-again") => {
    const node = which === "prompt" ? promptRef.current : tryAgainRef.current;
    node?.focus();
    node?.select();
  };

  const clearDraft = async () => {
    const empty = emptyGenerateSession();
    sessionRef.current = empty;
    setSession(empty);
    setTabBlocked(null);
    setStatus("Cleared the Generate draft.");
    try {
      await getStore().clearGenerateSession();
    } catch {
      // The empty in-memory draft is enough if storage is unavailable.
    }
  };

  const source = session.sourceText;
  const outline = session.outline;

  return (
    <div className="min-h-dvh pb-[env(safe-area-inset-bottom)]">
      <AppHeader>
        <SectionNav current="generate" />
      </AppHeader>
      <main className="mx-auto max-w-3xl px-4 py-5 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Generate</h1>
            <p className="text-sm text-ink-soft">
              Turn pasted text into a sketchnote outline with Gemini or Copilot. No Azure setup is needed.
            </p>
          </div>
        </div>

        <p className="mt-3 text-sm text-ink-soft">
          When you paste the prompt into Gemini or Copilot, the source text and your Palette labels go to Google or
          Microsoft under your own signed-in account. Sketchnote Library does not send that text to Azure, and it does
          not receive your Gemini or Copilot password.
        </p>

        {!online && (
          <p role="status" className="mt-3 rounded-xl border border-line bg-card px-4 py-3 text-ink">
            {OFFLINE_MESSAGE}
          </p>
        )}

        <p role="status" aria-live="polite" className="mt-3 text-sm text-ink-soft" data-testid="generate-live">
          {status}
        </p>

        {loadError && (
          <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-red-800">
            {loadError}
          </p>
        )}

        {!ready && <p className="mt-8 text-ink-soft">Opening Generate…</p>}

        {ready && (
          <div className="mt-5 space-y-5">
            <section className="rounded-2xl border border-line bg-card p-4 shadow-sm" aria-label="Paste source text">
              <label htmlFor="generate-source" className="text-lg font-semibold">
                Paste the text
              </label>
              <p className="mt-1 text-sm text-ink-soft">A short article, notes, or a transcript. Keep it under 40,000 characters.</p>
              <textarea
                id="generate-source"
                data-testid="generate-source"
                className="mt-3 min-h-40 w-full rounded-xl border border-line bg-paper px-3 py-2 text-base"
                value={source}
                onChange={(event) => updateField({ sourceText: event.target.value, sourceKind: "paste" })}
                placeholder="Paste the article or notes here"
              />
              <div className="mt-3 flex flex-wrap gap-2">
                <a
                  href={handoffUrl("gemini")}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="generate-gemini"
                  className="tap inline-flex items-center gap-2 rounded-xl bg-accent px-4 font-semibold text-white"
                  onClick={(event) => {
                    if (!sessionRef.current.sourceText.trim() || isSourceTooLong(sessionRef.current.sourceText)) {
                      event.preventDefault();
                    }
                    void startHandoff("gemini");
                  }}
                >
                  <Sparkles aria-hidden className="h-4 w-4" />
                  Summarise with Gemini
                </a>
                <a
                  href={handoffUrl("copilot")}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="generate-copilot"
                  className="tap inline-flex items-center gap-2 rounded-xl border border-line bg-paper-deep px-4 font-semibold"
                  onClick={(event) => {
                    if (!sessionRef.current.sourceText.trim() || isSourceTooLong(sessionRef.current.sourceText)) {
                      event.preventDefault();
                    }
                    void startHandoff("copilot");
                  }}
                >
                  Summarise with Copilot
                </a>
                <button type="button" className="tap rounded-xl px-4 text-sm font-medium text-ink-soft" onClick={() => void clearDraft()}>
                  Clear draft
                </button>
              </div>
              {tabBlocked && (
                <p className="mt-3 text-sm">
                  {newTabBlockedMessage(handoffAppName(tabBlocked))}{" "}
                  <a
                    href={handoffUrl(tabBlocked)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-accent-dark underline"
                  >
                    {handoffUrl(tabBlocked)}
                  </a>
                </p>
              )}
            </section>

            {session.prompt && (
              <section className="rounded-2xl border border-line bg-card p-4 shadow-sm" aria-label="Prompt preview">
                <h2 className="text-lg font-semibold">Prompt preview</h2>
                <p className="mt-1 text-sm text-ink-soft">
                  {session.copyFallback
                    ? CLIPBOARD_BLOCKED_MESSAGE
                    : "If the other app did not get the prompt, copy it again from this box."}
                </p>
                <textarea
                  ref={promptRef}
                  data-testid="generate-prompt"
                  readOnly
                  className="mt-3 min-h-40 w-full rounded-xl border border-line bg-paper px-3 py-2 font-mono text-sm"
                  value={session.prompt}
                />
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="generate-copy-prompt"
                    className="tap inline-flex items-center gap-2 rounded-xl bg-accent px-4 font-semibold text-white"
                    onClick={() => void copyAgain(session.prompt, "prompt")}
                  >
                    <ClipboardCopy aria-hidden className="h-4 w-4" />
                    Copy prompt
                  </button>
                  <button
                    type="button"
                    data-testid="generate-select-prompt"
                    className="tap rounded-xl border border-line px-4 font-semibold"
                    onClick={() => selectAll("prompt")}
                  >
                    Select all
                  </button>
                </div>
              </section>
            )}

            <section className="rounded-2xl border border-line bg-card p-4 shadow-sm" aria-label="Paste the answer">
              <label htmlFor="generate-answer" className="text-lg font-semibold">
                Paste the answer
              </label>
              <p className="mt-1 text-sm text-ink-soft">Copy Gemini or Copilot’s reply, come back here, and paste it.</p>
              <textarea
                id="generate-answer"
                data-testid="generate-answer"
                className="mt-3 min-h-40 w-full rounded-xl border border-line bg-paper px-3 py-2 text-base"
                value={session.pastedAnswer}
                onChange={(event) => updateField({ pastedAnswer: event.target.value })}
                placeholder="Paste the answer here"
              />
              <button
                type="button"
                data-testid="generate-parse"
                className="tap mt-3 rounded-xl bg-accent px-4 font-semibold text-white"
                onClick={() => void parseAnswer()}
              >
                Read the outline
              </button>
            </section>

            {session.parseError && (
              <section className="rounded-2xl border border-red-200 bg-red-50 p-4" aria-label="Try again">
                <p role="alert" className="text-red-800">
                  {session.parseError}
                </p>
                {session.tryAgainPrompt && (
                  <>
                    <textarea
                      ref={tryAgainRef}
                      data-testid="generate-try-again"
                      readOnly
                      className="mt-3 min-h-32 w-full rounded-xl border border-red-200 bg-white px-3 py-2 font-mono text-sm"
                      value={session.tryAgainPrompt}
                    />
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="tap rounded-xl bg-accent px-4 font-semibold text-white"
                        onClick={() => void copyAgain(session.tryAgainPrompt ?? "", "try-again")}
                      >
                        Copy try-again prompt
                      </button>
                      <button
                        type="button"
                        className="tap rounded-xl border border-line bg-white px-4 font-semibold"
                        onClick={() => selectAll("try-again")}
                      >
                        Select all
                      </button>
                    </div>
                  </>
                )}
              </section>
            )}

            {outline && (
              <section className="rounded-2xl border border-line bg-card p-4 shadow-sm" data-testid="generate-outline" aria-label="Outline">
                <h2 className="text-lg font-semibold">{outline.title}</h2>
                {outline.sourceLabel && <p className="text-sm text-ink-soft">{outline.sourceLabel}</p>}
                <p className="mt-1 text-sm text-ink-soft">Flow: {outline.flow}</p>
                {session.parseNotice && <p className="mt-2 text-sm text-ink">{session.parseNotice}</p>}
                <ol className="mt-4 space-y-3">
                  {outline.ideas.map((idea, index) => (
                    <li key={idea.id} className="rounded-xl border border-line bg-paper px-3 py-3">
                      <p className="font-semibold">
                        {index + 1}. {idea.phrase}
                      </p>
                      {idea.detail && <p className="mt-1 text-sm text-ink-soft">{idea.detail}</p>}
                      <p className="mt-2 text-sm">
                        {idea.iconId ? (
                          <>Icon: {ideaIconLabel(idea, catalogue)}</>
                        ) : (
                          <span className="inline-flex rounded-lg border border-dashed border-line px-2 py-1">
                            Empty frame: {idea.iconHint || "suggested icon"}
                          </span>
                        )}
                      </p>
                    </li>
                  ))}
                </ol>
                {outline.links.length > 0 && (
                  <ul className="mt-4 space-y-1 text-sm text-ink-soft">
                    {outline.links.map((link) => (
                      <li key={`${link.from}-${link.to}-${link.label}`}>
                        {link.from} → {link.to}
                        {link.label ? ` (${link.label})` : ""}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
