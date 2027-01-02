"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ClipboardCopy, Sparkles } from "lucide-react";
import { AppHeader } from "./app-header";
import { useOnline } from "./offline-indicator";
import { SectionNav } from "./section-nav";
import { applyIconMatches, toIconCatalogue, type IconCatalogueEntry } from "@/lib/generate-match";
import {
  CLIPBOARD_BLOCKED_MESSAGE,
  COPIED_LABEL,
  copyTextDuringTap,
  newTabBlockedMessage,
  pasteInstruction,
} from "@/lib/generate-handoff";
import {
  outlineItemCountWarning,
  parseHandoffAnswer,
  sourceItemCountLabel,
  type GenerateOutline,
} from "@/lib/generate-outline";
import {
  fetchGenerateStatus,
  lockGenerate,
  requestAzureNotesFromBrowser,
  requestAzureOutlineFromBrowser,
  requestYoutubeTranscriptFromBrowser,
  unlockGenerate,
} from "@/lib/generate-azure-client";
import {
  AZURE_JOB_TOO_LONG_MESSAGE,
  AZURE_PRIVACY_MESSAGE,
  AZURE_SETUP_MISSING_MESSAGE,
  OFFLINE_GENERATE_MESSAGE,
  TEXT_TOO_LONG_MESSAGE,
  YOUTUBE_TRANSCRIPT_STEPS,
} from "@/lib/generate-messages";
import {
  azureJobTooLarge,
  chunkProgressLabel,
  COMBINING_PARTS_LABEL,
  isAzureTextTooLong,
  splitAzureChunks,
} from "@/lib/generate-azure-limits";
import { STRUCTURE_CATALOG } from "@/lib/generate-structure";
import { StructureDiagram } from "./structure-diagram";
import { GenerateLayoutPreview } from "./generate-layout-preview";
import {
  buildPasteHandoffPrompt,
  buildPdfHandoffPrompt,
  buildYoutubeHandoffPrompt,
  emptyPasteMessage,
  handoffAppName,
  handoffUrl,
  sourceTooLongMessage,
  type HandoffTarget,
} from "@/lib/generate-prompt";
import { isSourceTooLong } from "@/lib/generate-outline";
import { EMPTY_PDF_TEXT_MESSAGE, extractPdfText, isPdfTextTooEmpty } from "@/lib/generate-pdf";
import {
  azureSourceCaption,
  PDF_FILE_UNREADABLE_MESSAGE,
  pdfReadProgressLabel,
  pdfTextIsReady,
  resolveLocalAzureSource,
} from "@/lib/generate-azure-source";
import { describePdfOpenError } from "@/lib/pdf-errors";
import { canonicalYouTubeUrl, invalidYouTubeMessage, parseYouTubeVideoId } from "@/lib/generate-youtube";
import {
  clearAnswerAndOutline,
  emptyGenerateSession,
  sessionHasContent,
  stampSession,
  type GenerateSession,
  type GenerateSourceKind,
} from "@/lib/generate-session";
import { snapshotUploadFile, validateGeneratePdf } from "@/lib/files";
import { runOcrOnBlob } from "@/lib/ocr-client";
import { getStore } from "@/lib/storage";
import type { SnippedIcon } from "@/lib/types";

const OFFLINE_MESSAGE = OFFLINE_GENERATE_MESSAGE;

function ideaIconLabel(idea: GenerateOutline["ideas"][number], catalogue: IconCatalogueEntry[]): string {
  if (!idea.iconId) return idea.iconHint || "No matching icon yet";
  return catalogue.find((icon) => icon.id === idea.iconId)?.label ?? idea.iconHint ?? "Matched icon";
}

export function GenerateApp() {
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const online = useOnline();
  const [icons, setIcons] = useState<SnippedIcon[]>([]);
  const [session, setSession] = useState<GenerateSession>(emptyGenerateSession());
  const [status, setStatus] = useState("");
  const [tabBlocked, setTabBlocked] = useState<HandoffTarget | null>(null);
  const [copiedTarget, setCopiedTarget] = useState<HandoffTarget | null>(null);
  const [copyFeedback, setCopyFeedback] = useState("");
  const [azureFeedback, setAzureFeedback] = useState("");
  const [transcriptHelp, setTranscriptHelp] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfEmpty, setPdfEmpty] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement | null>(null);
  const tryAgainRef = useRef<HTMLTextAreaElement | null>(null);
  const answerRef = useRef<HTMLTextAreaElement | null>(null);
  const sourceRef = useRef<HTMLTextAreaElement | null>(null);
  const youtubeRef = useRef<HTMLInputElement | null>(null);
  const transcriptRef = useRef<HTMLTextAreaElement | null>(null);
  const resultRef = useRef<HTMLElement | null>(null);
  const [parseFeedback, setParseFeedback] = useState("");
  const [azureConfigured, setAzureConfigured] = useState(false);
  const [azureUnlocked, setAzureUnlocked] = useState(false);
  const [azurePassphrase, setAzurePassphrase] = useState("");
  const [azureBusy, setAzureBusy] = useState(false);
  const [confirmClearAnswer, setConfirmClearAnswer] = useState(false);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const pdfFileRef = useRef<File | null>(null);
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
          setPdfEmpty(saved.sourceKind === "pdf" && Boolean(saved.pdfFileName) && isPdfTextTooEmpty(saved.extractedText));
          setStatus("Restored the Generate draft from this device.");
        }
        const draftId = new URLSearchParams(window.location.search).get("draft");
        if (draftId) {
          const savedDraft = await store.getGeneratedDraft(draftId);
          if (savedDraft && active) {
            const outline = {
              title: savedDraft.layout.title,
              sourceLabel: savedDraft.source,
              ideas: savedDraft.layout.ideas,
              links: savedDraft.layout.links,
              flow: savedDraft.layout.template === "radial" || savedDraft.layout.template === "grid" ? savedDraft.layout.template : "linear",
            } as const;
            const next = {
              ...(saved && sessionHasContent(saved) ? saved : emptyGenerateSession()),
              outline,
              layoutDraft: savedDraft.layout,
            };
            sessionRef.current = next;
            setSession(next);
            setStatus("Reopened the saved layout draft.");
          }
        }
        readyRef.current = true;
        setReady(true);
        try {
          const azure = await fetchGenerateStatus();
          if (!active) return;
          setAzureConfigured(azure.configured);
          setAzureUnlocked(azure.unlocked);
        } catch {
          if (!active) return;
          setAzureConfigured(false);
          setAzureUnlocked(false);
        }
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

  const noteCopyProblem = (message: string) => {
    setStatus(message);
    setCopyFeedback(message);
  };

  const noteAzureProblem = (message: string) => {
    setStatus(message);
    setAzureFeedback(message);
  };

  const notePdfProgress = (message: string) => {
    setStatus(message);
  };

  const buildPrompt = (target: HandoffTarget): string | null => {
    const current = sessionRef.current;
    if (current.sourceKind === "pdf") {
      if (!current.extractedText.trim() || isPdfTextTooEmpty(current.extractedText)) {
        noteCopyProblem(EMPTY_PDF_TEXT_MESSAGE);
        setPdfEmpty(true);
        return null;
      }
      if (isSourceTooLong(current.extractedText)) {
        noteCopyProblem(sourceTooLongMessage());
        return null;
      }
      return buildPdfHandoffPrompt({
        extractedText: current.extractedText,
        fileName: current.pdfFileName,
        catalogue,
      });
    }
    if (current.sourceKind === "youtube") {
      const videoId = parseYouTubeVideoId(current.youtubeUrl);
      if (!videoId) {
        noteCopyProblem(invalidYouTubeMessage());
        return null;
      }
      const youtubeUrl = canonicalYouTubeUrl(videoId);
      if (current.transcriptText.trim() && isSourceTooLong(current.transcriptText)) {
        noteCopyProblem(sourceTooLongMessage());
        return null;
      }
      return buildYoutubeHandoffPrompt({
        target,
        youtubeUrl,
        transcriptText: current.transcriptText,
        catalogue,
      });
    }
    const source = current.sourceText;
    if (!source.trim()) {
      noteCopyProblem(emptyPasteMessage());
      return null;
    }
    if (isSourceTooLong(source)) {
      noteCopyProblem(sourceTooLongMessage());
      return null;
    }
    return buildPasteHandoffPrompt({ sourceText: source, catalogue });
  };

  const syncVisibleSource = () => {
    const current = sessionRef.current;
    if (current.sourceKind === "paste" && sourceRef.current && sourceRef.current.value !== current.sourceText) {
      updateField({ sourceText: sourceRef.current.value, sourceKind: "paste" });
    }
    if (current.sourceKind === "youtube") {
      const youtubeUrl = youtubeRef.current?.value ?? current.youtubeUrl;
      const transcriptText = transcriptRef.current?.value ?? current.transcriptText;
      if (youtubeUrl !== current.youtubeUrl || transcriptText !== current.transcriptText) {
        updateField({ youtubeUrl, transcriptText, sourceKind: "youtube" });
      }
    }
  };

  const copyPromptFor = async (target: HandoffTarget) => {
    try {
      syncVisibleSource();
      const prompt = buildPrompt(target);
      if (!prompt) {
        setCopiedTarget(null);
        return;
      }
      setTabBlocked(null);
      // Copy during this tap, before any setState, IndexedDB await, or new tab.
      const copied = await copyTextDuringTap(prompt);
      setCopiedTarget(copied ? target : null);
      const message = copied
        ? `${COPIED_LABEL} ${pasteInstruction(handoffAppName(target))}`
        : CLIPBOARD_BLOCKED_MESSAGE;
      setStatus(message);
      setCopyFeedback(message);
      try {
        await persist({
          ...sessionRef.current,
          prompt,
          lastHandoff: target,
          copyFallback: !copied,
          parseError: null,
        });
      } catch {
        // The prompt was already copied or shown. A draft save failure should not hide that.
      }
    } catch (error) {
      const detail = error instanceof Error && error.message ? error.message : "Could not copy the prompt.";
      setCopiedTarget(null);
      noteCopyProblem(`Could not copy the prompt. ${detail}`);
    }
  };

  const showParseResult = (message: string) => {
    setStatus(message);
    setParseFeedback(message);
    window.setTimeout(() => {
      resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 50);
  };

  const parseAnswer = async () => {
    setConfirmClearAnswer(false);
    const typed = answerRef.current?.value ?? "";
    const answer = typed || sessionRef.current.pastedAnswer;
    if (typed !== sessionRef.current.pastedAnswer) {
      sessionRef.current = { ...sessionRef.current, pastedAnswer: typed };
      setSession(sessionRef.current);
    }
    if (!answer.trim()) {
      showParseResult("Paste Gemini or Copilot’s answer first, then tap Read the outline.");
      return;
    }
    try {
      const prompt = sessionRef.current.prompt;
      const result = parseHandoffAnswer(answer, prompt);
      if (!result.ok) {
        await persist({
          ...sessionRef.current,
          pastedAnswer: answer,
          outline: null,
          parseError: result.error,
          tryAgainPrompt: result.tryAgainPrompt,
          parseNotice: null,
          usedBulletFallback: false,
        });
        showParseResult(result.error);
        return;
      }
      const outline = applyIconMatches(result.outline, catalogue);
      await persist({
        ...sessionRef.current,
        pastedAnswer: answer,
        outline,
        layoutDraft: null,
        parseError: null,
        tryAgainPrompt: null,
        parseNotice: result.notice,
        usedBulletFallback: result.usedBulletFallback,
      });
      showParseResult(result.notice ?? "Outline ready.");
    } catch {
      showParseResult("Could not read that answer. Copy a fix-up prompt and ask Gemini or Copilot once more.");
    }
  };

  const copyAgain = async (text: string, which: "prompt" | "try-again") => {
    const copied = await copyTextDuringTap(text);
    if (copied) {
      setStatus(COPIED_LABEL);
      if (which === "prompt") {
        updateField({ copyFallback: false });
        if (sessionRef.current.lastHandoff) setCopiedTarget(sessionRef.current.lastHandoff);
      }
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

  const clearAnswer = async () => {
    if (sessionRef.current.outline && !confirmClearAnswer) {
      setConfirmClearAnswer(true);
      setStatus("Tap Clear answer and outline again to confirm.");
      return;
    }
    const next = clearAnswerAndOutline(sessionRef.current);
    sessionRef.current = next;
    setSession(next);
    setConfirmClearAnswer(false);
    setParseFeedback("");
    setStatus("");
    if (answerRef.current) answerRef.current.value = "";
    answerRef.current?.focus();
    try {
      await getStore().putGenerateSession(stampSession(next));
    } catch {
      setStatus("Could not save the Generate draft on this device.");
    }
  };

  const clearDraft = async () => {
    const empty = emptyGenerateSession();
    sessionRef.current = empty;
    setSession(empty);
    setTabBlocked(null);
    setCopiedTarget(null);
    setConfirmClearAnswer(false);
    setParseFeedback("");
    setPdfEmpty(false);
    pdfFileRef.current = null;
    setStatus("Cleared the Generate draft.");
    try {
      await getStore().clearGenerateSession();
    } catch {
      // The empty in-memory draft is enough if storage is unavailable.
    }
  };

  const readPdfIntoDraft = async (file: File) => {
    const extracted = await extractPdfText(file, (page, total) => {
      notePdfProgress(pdfReadProgressLabel(page, total));
    });
    const empty = isPdfTextTooEmpty(extracted.text);
    setPdfEmpty(empty);
    await persist({
      ...sessionRef.current,
      sourceKind: "pdf",
      pdfFileName: file.name || "article.pdf",
      extractedText: extracted.text,
      prompt: "",
    });
    const message = empty ? EMPTY_PDF_TEXT_MESSAGE : `Read the text from ${file.name || "the PDF"} on this device.`;
    setStatus(message);
    if (empty) setAzureFeedback(message);
    else setAzureFeedback("");
    return extracted.text;
  };

  const pickPdf = async (file: File | undefined) => {
    if (!file) return;
    setPdfBusy(true);
    setPdfEmpty(false);
    setAzureFeedback("");
    notePdfProgress("Reading PDF...");
    try {
      let snapshot: File;
      try {
        snapshot = await snapshotUploadFile(file);
      } catch {
        pdfFileRef.current = null;
        noteAzureProblem(PDF_FILE_UNREADABLE_MESSAGE);
        return;
      }
      const check = await validateGeneratePdf(snapshot);
      if (!check.ok || check.mimeType !== "application/pdf") {
        const message = check.ok ? "Choose a PDF file." : `${snapshot.name} ${check.reason}.`;
        noteAzureProblem(message);
        setStatus(message);
        return;
      }
      pdfFileRef.current = snapshot;
      await readPdfIntoDraft(snapshot);
    } catch (err) {
      setPdfEmpty(true);
      const message = `The PDF reader could not read this file because ${describePdfOpenError(err)}.`;
      noteAzureProblem(message);
    } finally {
      setPdfBusy(false);
    }
  };

  const runLocalPdfOcr = async () => {
    const file = pdfFileRef.current;
    if (!file) {
      setStatus("Choose the PDF again, then tap Try local text reading.");
      pdfInputRef.current?.click();
      return;
    }
    setPdfBusy(true);
    try {
      const text = await runOcrOnBlob(file, "application/pdf", (progress) => setStatus(progress.status));
      const empty = isPdfTextTooEmpty(text);
      setPdfEmpty(empty);
      await persist({
        ...sessionRef.current,
        sourceKind: "pdf",
        pdfFileName: file.name,
        extractedText: text,
      });
      setStatus(empty ? EMPTY_PDF_TEXT_MESSAGE : "Local text reading finished. You can summarise now.");
    } catch {
      setStatus("Local text reading could not finish. Paste the article instead.");
    } finally {
      setPdfBusy(false);
    }
  };

  const unlockAzure = async () => {
    if (!online) {
      noteAzureProblem(OFFLINE_MESSAGE);
      return;
    }
    setAzureBusy(true);
    try {
      const result = await unlockGenerate(azurePassphrase);
      if (!result.ok) {
        setAzureUnlocked(false);
        noteAzureProblem(result.error);
        return;
      }
      setAzureUnlocked(true);
      setAzurePassphrase("");
      setStatus("Azure Generate is unlocked on this device.");
    } finally {
      setAzureBusy(false);
    }
  };

  const lockAzure = async () => {
    setAzureBusy(true);
    try {
      await lockGenerate();
      setAzureUnlocked(false);
      setStatus("Azure Generate is locked.");
    } catch {
      setStatus(OFFLINE_MESSAGE);
    } finally {
      setAzureBusy(false);
    }
  };

  const azureSourceText = async (): Promise<string | null> => {
    syncVisibleSource();
    const current = sessionRef.current;
    const resolved = resolveLocalAzureSource(current, { pdfBusy });
    if (!resolved.ok) {
      if (resolved.pdfEmpty) {
        const file = pdfFileRef.current;
        if (file) {
          setPdfBusy(true);
          try {
            const text = await readPdfIntoDraft(file);
            if (pdfTextIsReady(text)) return text;
          } catch (err) {
            noteAzureProblem(`The PDF reader could not read this file because ${describePdfOpenError(err)}.`);
            return null;
          } finally {
            setPdfBusy(false);
          }
        }
        setPdfEmpty(true);
        noteAzureProblem(EMPTY_PDF_TEXT_MESSAGE);
        return null;
      }
      noteAzureProblem(resolved.message);
      return null;
    }
    if (resolved.kind !== "youtube" || !("needsTranscript" in resolved && resolved.needsTranscript)) {
      return resolved.text;
    }
    const videoId = parseYouTubeVideoId(current.youtubeUrl);
    if (!videoId) {
      noteAzureProblem(invalidYouTubeMessage());
      return null;
    }
    setStatus("Looking for the YouTube transcript…");
    setAzureFeedback("");
    const fetched = await requestYoutubeTranscriptFromBrowser(canonicalYouTubeUrl(videoId));
    if (!fetched.ok) {
      setTranscriptHelp(true);
      noteAzureProblem(YOUTUBE_TRANSCRIPT_STEPS);
      window.setTimeout(() => {
        transcriptRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        transcriptRef.current?.focus();
      }, 50);
      return null;
    }
    setTranscriptHelp(false);
    setAzureFeedback("");
    await persist({
      ...sessionRef.current,
      transcriptText: fetched.transcript,
      sourceKind: "youtube",
    });
    return fetched.transcript;
  };

  const generateWithAzure = async () => {
    if (!online) {
      noteAzureProblem(OFFLINE_MESSAGE);
      return;
    }
    setAzureBusy(true);
    setConfirmClearAnswer(false);
    setAzureFeedback("");
    try {
      const text = await azureSourceText();
      if (!text) return;
      if (isAzureTextTooLong(text) || azureJobTooLarge(text)) {
        noteAzureProblem(isAzureTextTooLong(text) ? TEXT_TOO_LONG_MESSAGE : AZURE_JOB_TOO_LONG_MESSAGE);
        return;
      }
      const chunks = splitAzureChunks(text);
      let result: { ok: true; answer: string } | { ok: false; error: string };
      if (chunks.length <= 1) {
        setStatus("Asking Azure for an outline…");
        result = await requestAzureOutlineFromBrowser({ text, catalogue });
      } else {
        const notes: string[] = [];
        for (let i = 0; i < chunks.length; i++) {
          setStatus(chunkProgressLabel(i + 1, chunks.length));
          const part = await requestAzureNotesFromBrowser({ text: chunks[i] ?? "", part: i + 1, total: chunks.length });
          if (!part.ok) {
            if (part.error === "Unlock Generate with your passphrase." || part.error === "Unlock Generate first.") {
              setAzureUnlocked(false);
            }
            noteAzureProblem(part.error);
            showParseResult(part.error);
            return;
          }
          notes.push(`Part ${i + 1}: ${part.notes}`);
        }
        setStatus(COMBINING_PARTS_LABEL);
        result = await requestAzureOutlineFromBrowser({ text: notes.join("\n\n"), catalogue, mode: "merge" });
      }
      if (!result.ok) {
        if (result.error === "Unlock Generate with your passphrase." || result.error === "Unlock Generate first.") {
          setAzureUnlocked(false);
        }
        noteAzureProblem(result.error);
        showParseResult(result.error);
        return;
      }
      const parsed = parseHandoffAnswer(result.answer);
      if (!parsed.ok) {
        await persist({
          ...sessionRef.current,
          outline: null,
          parseError: parsed.error,
          tryAgainPrompt: parsed.tryAgainPrompt,
          parseNotice: null,
          usedBulletFallback: false,
        });
        noteAzureProblem("The outline came back unreadable. Try again.");
        showParseResult("The outline came back unreadable. Try again.");
        return;
      }
      const outline = applyIconMatches(parsed.outline, catalogue);
      await persist({
        ...sessionRef.current,
        outline,
        layoutDraft: null,
        parseError: null,
        tryAgainPrompt: null,
        parseNotice: parsed.notice,
        usedBulletFallback: parsed.usedBulletFallback,
      });
      setAzureFeedback("");
      showParseResult(parsed.notice ?? "Outline ready.");
    } catch {
      noteAzureProblem("The outline came back unreadable. Try again.");
      showParseResult("The outline came back unreadable. Try again.");
    } finally {
      setAzureBusy(false);
    }
  };

  const source = session.sourceText;
  const outline = session.outline;
  const sourceKind = session.sourceKind;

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
              Turn pasted text, an article PDF, or a YouTube video into a sketchnote outline with Gemini or Copilot. Azure
              Generate is optional.
            </p>
            <p className="mt-2">
              <Link href="/generate/help" data-testid="generate-help-link" className="tap inline-flex items-center font-semibold text-accent underline">
                How Generate works
              </Link>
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
            <section className="rounded-2xl border border-line bg-card p-4 shadow-sm" aria-label="Choose a source">
              <h2 className="text-lg font-semibold">Choose a source</h2>
              <div className="mt-3 flex flex-wrap gap-2">
                {(
                  [
                    ["paste", "Paste text"],
                    ["pdf", "Article PDF"],
                    ["youtube", "YouTube"],
                  ] as Array<[GenerateSourceKind, string]>
                ).map(([kind, label]) => (
                  <button
                    key={kind}
                    type="button"
                    data-testid={`generate-source-${kind}`}
                    aria-pressed={sourceKind === kind}
                    className={`tap rounded-xl px-4 font-semibold ${
                      sourceKind === kind ? "bg-accent text-white" : "border border-line bg-paper-deep"
                    }`}
                    onClick={() => {
                      setCopiedTarget(null);
                      updateField({ sourceKind: kind });
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {sourceKind === "paste" && (
                <>
                  <label htmlFor="generate-source" className="mt-4 block text-lg font-semibold">
                    Paste the text
                  </label>
                  <p className="mt-1 text-sm text-ink-soft">A short article, notes, or a transcript. Keep it under 40,000 characters.</p>
                  <textarea
                    ref={sourceRef}
                    id="generate-source"
                    data-testid="generate-source"
                    className="mt-3 min-h-40 w-full rounded-xl border border-line bg-paper px-3 py-2 text-base"
                    value={source}
                    onChange={(event) => updateField({ sourceText: event.target.value, sourceKind: "paste" })}
                    onInput={(event) => updateField({ sourceText: event.currentTarget.value, sourceKind: "paste" })}
                    placeholder="Paste the article or notes here"
                  />
                </>
              )}

              {sourceKind === "pdf" && (
                <div className="mt-4">
                  <p className="text-lg font-semibold">Article PDF</p>
                  <p className="mt-1 text-sm text-ink-soft">
                    The PDF stays on this device. The app reads the text here and puts that text in the prompt.
                  </p>
                  <input
                    ref={pdfInputRef}
                    data-testid="generate-pdf"
                    type="file"
                    accept=".pdf,application/pdf"
                    className="mt-3 block w-full text-sm"
                    onChange={(event) => {
                      const input = event.currentTarget;
                      const file = input.files?.[0];
                      void pickPdf(file).finally(() => {
                        input.value = "";
                      });
                    }}
                  />
                  {session.pdfFileName && <p className="mt-2 text-sm">Chosen file: {session.pdfFileName}</p>}
                  {pdfBusy && (
                    <p className="mt-2 text-sm text-ink-soft" data-testid="generate-pdf-progress">
                      {status || "Reading PDF..."}
                    </p>
                  )}
                  {session.extractedText && !pdfEmpty && (
                    <textarea
                      data-testid="generate-pdf-text"
                      readOnly
                      className="mt-3 min-h-32 w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm"
                      value={session.extractedText}
                    />
                  )}
                  {pdfEmpty && (
                    <div className="mt-3 rounded-xl border border-line bg-paper px-3 py-3" data-testid="generate-pdf-empty">
                      <p>{EMPTY_PDF_TEXT_MESSAGE}</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          data-testid="generate-pdf-ocr"
                          className="tap rounded-xl bg-accent px-4 font-semibold text-white"
                          onClick={() => void runLocalPdfOcr()}
                        >
                          Try local text reading
                        </button>
                        <button
                          type="button"
                          className="tap rounded-xl border border-line px-4 font-semibold"
                          onClick={() => updateField({ sourceKind: "paste" })}
                        >
                          Paste the article
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {sourceKind === "youtube" && (
                <div className="mt-4">
                  <label htmlFor="generate-youtube" className="text-lg font-semibold">
                    YouTube link
                  </label>
                  <p className="mt-1 text-sm text-ink-soft">
                    Gemini can often read the video from the link. Copilot can try the same link. If it cannot, paste the
                    transcript.
                  </p>
                  <input
                    ref={youtubeRef}
                    id="generate-youtube"
                    data-testid="generate-youtube"
                    type="url"
                    inputMode="url"
                    className="mt-3 w-full rounded-xl border border-line bg-paper px-3 py-2 text-base"
                    value={session.youtubeUrl}
                    onChange={(event) => updateField({ youtubeUrl: event.target.value, sourceKind: "youtube" })}
                    onInput={(event) => updateField({ youtubeUrl: event.currentTarget.value, sourceKind: "youtube" })}
                    placeholder="https://www.youtube.com/watch?v=…"
                  />
                  <label htmlFor="generate-transcript" className="mt-4 block text-lg font-semibold">
                    Paste the transcript
                  </label>
                  <p className="mt-1 text-sm text-ink-soft">
                    Azure Generate needs this transcript when YouTube will not give it to the site. Gemini can still use
                    the link.
                  </p>
                  <p className="mt-2 text-sm text-ink" data-testid="generate-youtube-caption-help">
                    On the phone: open the video in YouTube, tap the description, tap Show transcript, copy the
                    transcript, and paste it in the box below.
                  </p>
                  <textarea
                    ref={transcriptRef}
                    id="generate-transcript"
                    data-testid="generate-transcript"
                    className={`mt-3 min-h-40 w-full rounded-xl border-2 px-3 py-2 text-base ${
                      transcriptHelp ? "border-accent bg-white" : "border-line bg-paper"
                    }`}
                    value={session.transcriptText}
                    onChange={(event) => updateField({ transcriptText: event.target.value, sourceKind: "youtube" })}
                    onInput={(event) => updateField({ transcriptText: event.currentTarget.value, sourceKind: "youtube" })}
                    placeholder="Paste the transcript here if needed"
                  />
                </div>
              )}

              <p className="mt-3 text-sm text-ink-soft">
                Step 1: copy the prompt. Step 2: open Gemini or Copilot. Then paste the prompt there.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="generate-gemini"
                  className="tap inline-flex items-center gap-2 rounded-xl bg-accent px-4 font-semibold text-white"
                  onClick={() => void copyPromptFor("gemini")}
                >
                  <Sparkles aria-hidden className="h-4 w-4" />
                  {copiedTarget === "gemini" ? COPIED_LABEL : "Copy prompt for Gemini"}
                </button>
                <button
                  type="button"
                  data-testid="generate-copilot"
                  className="tap inline-flex items-center gap-2 rounded-xl border border-line bg-paper-deep px-4 font-semibold"
                  onClick={() => void copyPromptFor("copilot")}
                >
                  {copiedTarget === "copilot" ? COPIED_LABEL : "Copy prompt for Copilot"}
                </button>
                <button type="button" className="tap rounded-xl px-4 text-sm font-medium text-ink-soft" onClick={() => void clearDraft()}>
                  Clear draft
                </button>
              </div>
              {copyFeedback && (
                <p role="status" data-testid="generate-copy-feedback" className="mt-3 text-sm font-medium text-ink">
                  {copyFeedback}
                </p>
              )}
              {copiedTarget && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <a
                    href={handoffUrl(copiedTarget)}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="generate-open-handoff"
                    className="tap inline-flex items-center rounded-xl bg-header px-4 font-semibold text-white"
                  >
                    Open {handoffAppName(copiedTarget)}
                  </a>
                  <p className="self-center text-sm text-ink-soft">{pasteInstruction(handoffAppName(copiedTarget))}</p>
                </div>
              )}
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

            <section className="rounded-2xl border border-line bg-card p-4 shadow-sm" aria-label="Azure Generate" data-testid="generate-azure">
              <h2 className="text-lg font-semibold">Generate with Azure</h2>
              <p className="mt-1 text-sm text-ink-soft">
                Optional. Gemini and Copilot still work if you skip Azure. Azure Generate can use pasted text, a loaded PDF, or a YouTube transcript.
              </p>
              <p className="mt-2 text-sm text-ink-soft">{AZURE_PRIVACY_MESSAGE}</p>
              {!azureConfigured && (
                <p className="mt-3 rounded-xl border border-line bg-paper px-3 py-3" data-testid="generate-azure-setup">
                  {AZURE_SETUP_MISSING_MESSAGE} Setup steps are in the README after this version is live.
                </p>
              )}
              {azureConfigured && !azureUnlocked && (
                <form
                  className="mt-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void unlockAzure();
                  }}
                >
                  <label htmlFor="generate-azure-passphrase" className="block font-semibold">
                    Generator passphrase
                  </label>
                  <input
                    id="generate-azure-passphrase"
                    data-testid="generate-azure-passphrase"
                    type="password"
                    autoComplete="off"
                    className="mt-2 w-full rounded-xl border border-line bg-paper px-3 py-2 text-base"
                    value={azurePassphrase}
                    onChange={(event) => setAzurePassphrase(event.target.value)}
                  />
                  <button
                    type="submit"
                    data-testid="generate-azure-unlock"
                    className="tap mt-3 rounded-xl bg-accent px-4 font-semibold text-white"
                    disabled={azureBusy}
                  >
                    Unlock
                  </button>
                </form>
              )}
              {azureConfigured && azureUnlocked && (
                <p className="mt-3 text-sm text-ink-soft" data-testid="generate-azure-source">
                  {azureSourceCaption(session)}
                </p>
              )}
              {azureConfigured && azureUnlocked && (azureBusy || pdfBusy) && (
                <p className="mt-3 text-sm font-medium" data-testid="generate-azure-progress" aria-live="polite">
                  {status || (pdfBusy ? "Reading PDF..." : "Asking Azure…")}
                </p>
              )}
              {azureConfigured && azureUnlocked && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="generate-azure-outline"
                    className="tap rounded-xl bg-accent px-4 font-semibold text-white"
                    disabled={azureBusy || pdfBusy}
                    onClick={() => void generateWithAzure()}
                  >
                    {azureBusy || pdfBusy ? status || "Asking Azure…" : "Generate outline"}
                  </button>
                  <button
                    type="button"
                    data-testid="generate-azure-lock"
                    className="tap rounded-xl border border-line px-4 font-semibold"
                    disabled={azureBusy}
                    onClick={() => void lockAzure()}
                  >
                    Lock
                  </button>
                </div>
              )}
              {azureFeedback && (
                <div className="mt-3 rounded-xl border border-line bg-paper px-3 py-3" data-testid="generate-azure-feedback">
                  <p role="status" className="text-sm font-medium text-ink">
                    {azureFeedback}
                  </p>
                  {azureFeedback === YOUTUBE_TRANSCRIPT_STEPS && (
                    <button
                      type="button"
                      data-testid="generate-azure-gemini"
                      className="tap mt-3 rounded-xl bg-accent px-4 font-semibold text-white"
                      onClick={() => void copyPromptFor("gemini")}
                    >
                      Copy prompt for Gemini
                    </button>
                  )}
                </div>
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
                ref={answerRef}
                id="generate-answer"
                data-testid="generate-answer"
                className="mt-3 min-h-40 w-full rounded-xl border border-line bg-paper px-3 py-2 text-base"
                value={session.pastedAnswer}
                onChange={(event) => {
                  setConfirmClearAnswer(false);
                  updateField({ pastedAnswer: event.target.value });
                }}
                onPaste={(event) => {
                  const pasted = event.clipboardData?.getData("text");
                  if (typeof pasted === "string") {
                    window.setTimeout(() => updateField({ pastedAnswer: answerRef.current?.value ?? pasted }), 0);
                  }
                }}
                placeholder="Paste the answer here"
              />
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="generate-parse"
                  className="tap rounded-xl bg-accent px-4 font-semibold text-white"
                  onClick={() => void parseAnswer()}
                >
                  Read the outline
                </button>
                <button
                  type="button"
                  data-testid="generate-clear-answer"
                  className="tap rounded-xl border border-line bg-white px-4 font-semibold"
                  onClick={() => void clearAnswer()}
                >
                  {confirmClearAnswer ? "Tap again to confirm" : "Clear answer and outline"}
                </button>
              </div>
              {parseFeedback && (
                <p role="status" data-testid="generate-parse-feedback" className="mt-3 text-sm font-medium text-ink">
                  {parseFeedback}
                </p>
              )}
            </section>

            {session.parseError && (
              <section
                ref={resultRef}
                className="scroll-mt-60 rounded-2xl border border-red-200 bg-red-50 p-4"
                aria-label="Try again"
                data-testid="generate-parse-error"
              >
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
                        Copy a fix-up prompt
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

            {outline?.structure && (
              <section
                ref={resultRef}
                className="scroll-mt-60 rounded-2xl border border-line bg-card p-4 shadow-sm"
                data-testid="generate-structure"
                aria-label="Suggested structure"
              >
                <h2 className="text-lg font-semibold">Suggested structure</h2>
                <div className="mt-2 flex flex-wrap items-start gap-3">
                  <StructureDiagram type={outline.structure.primary} />
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-semibold">{STRUCTURE_CATALOG[outline.structure.primary].label}</p>
                    <p className="text-sm text-ink-soft">{STRUCTURE_CATALOG[outline.structure.primary].layout}</p>
                  </div>
                </div>
                {outline.structure.secondary && (
                  <p className="mt-1 text-sm text-ink-soft">
                    Also useful: {STRUCTURE_CATALOG[outline.structure.secondary].label}
                  </p>
                )}
                <p className="mt-2 text-sm">{outline.structure.reason}</p>
                <p className="mt-2 text-sm text-ink-soft">{outline.structure.mapping}</p>
                <p className="mt-2 text-sm">Drawing hint: {outline.structure.drawingHint}</p>
              </section>
            )}

            {outline && (
              <section
                ref={outline.structure ? undefined : resultRef}
                className="scroll-mt-60 rounded-2xl border border-line bg-card p-4 shadow-sm"
                data-testid="generate-outline"
                aria-label="Outline"
              >
                <h2 className="text-lg font-semibold">{outline.title}</h2>
                {outline.sourceLabel && <p className="text-sm text-ink-soft">{outline.sourceLabel}</p>}
                {outline.sourceItemCount ? (
                  <p className="mt-1 text-sm text-ink-soft" data-testid="generate-source-item-count">
                    {sourceItemCountLabel(outline.sourceItemCount)}
                  </p>
                ) : null}
                {outlineItemCountWarning(outline) ? (
                  <p
                    role="status"
                    data-testid="generate-item-count-warning"
                    className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950"
                  >
                    {outlineItemCountWarning(outline)}
                  </p>
                ) : null}
                <p className="mt-1 text-sm text-ink-soft">Flow: {outline.flow}</p>
                {session.parseNotice && <p className="mt-2 text-sm text-ink">{session.parseNotice}</p>}
                <ol className="mt-4 space-y-3">
                  {outline.ideas.map((idea, index) => (
                    <li key={idea.id} className="rounded-xl border border-line bg-paper px-3 py-3">
                      <p className="font-semibold">
                        {index + 1}. {idea.phrase}
                      </p>
                      {idea.detail && <p className="mt-1 whitespace-pre-line text-sm text-ink-soft">{idea.detail}</p>}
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

            {outline && (
              <GenerateLayoutPreview
                key={`${outline.title}|${outline.ideas.map((idea) => idea.id).join(",")}|${outline.structure?.primary ?? ""}`}
                outline={outline}
                icons={icons}
                savedDraft={session.layoutDraft}
                onDraftChange={(layoutDraft) => updateField({ layoutDraft })}
              />
            )}
          </div>
        )}
      </main>
    </div>
  );
}
