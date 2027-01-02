"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { PAPER_SIZES, type PaperSize, type SheetOrientation } from "@/lib/cheatsheet";
import type { LayoutDraft } from "@/lib/generate-layout-edit";
import {
  buildPaperDraft,
  DEFAULT_PAPER_DRAFT_OPTIONS,
  guideStroke,
  type PaperDraftOptions,
} from "@/lib/paper-draft";
import { downloadBlob, jpegBytesToPdf } from "@/lib/generate-export";
import type { SnippedIcon } from "@/lib/types";

function useIconUrls(icons: SnippedIcon[]): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    const next: Record<string, string> = {};
    for (const icon of icons) next[icon.id] = URL.createObjectURL(icon.blob);
    // Object URLs are only available in the browser after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrls(next);
    return () => {
      for (const url of Object.values(next)) URL.revokeObjectURL(url);
    };
  }, [icons]);
  return urls;
}

export function PaperDraftView({
  draft,
  drawingHint,
  icons,
}: {
  draft: LayoutDraft;
  drawingHint: string;
  icons: SnippedIcon[];
}) {
  const [open, setOpen] = useState(false);
  const [reference, setReference] = useState(false);
  const [options, setOptions] = useState<PaperDraftOptions>(DEFAULT_PAPER_DRAFT_OPTIONS);
  const [note, setNote] = useState("");
  const iconUrls = useIconUrls(icons);
  const page = useMemo(() => buildPaperDraft(draft, drawingHint, options), [draft, drawingHint, options]);
  const stroke = guideStroke(options.guideStrength);

  useEffect(() => {
    if (!open) return;
    document.body.classList.add("paper-draft-open");
    return () => document.body.classList.remove("paper-draft-open");
  }, [open]);

  useEffect(() => {
    if (!reference) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const request = async () => {
      try {
        const sentinel = await navigator.wakeLock?.request("screen");
        if (cancelled) {
          void sentinel?.release();
          return;
        }
        lock = sentinel ?? null;
      } catch {
        // Some browsers, including older Safari, have no screen wake lock.
      }
    };
    void request();
    const onVisible = () => {
      if (document.visibilityState === "visible") void request();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release();
    };
  }, [reference]);

  const printDraft = () => {
    const style = document.createElement("style");
    style.setAttribute("data-paper-draft-page", "true");
    style.textContent = `@page { size: ${page.cssSize}; margin: 10mm; }`;
    document.head.appendChild(style);
    window.print();
    window.setTimeout(() => style.remove(), 1000);
  };

  const drawDraft = (): HTMLCanvasElement => {
    const width = Math.round((page.widthMm / 25.4) * 96);
    const height = Math.round((page.heightMm / 25.4) * 96);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not draw the paper draft.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#2b2620";
    ctx.font = "28px sans-serif";
    ctx.fillText(page.title, 36, 48);
    ctx.font = "16px sans-serif";
    ctx.fillStyle = "#5f564a";
    if (page.drawingHint) ctx.fillText(page.drawingHint.slice(0, 110), 36, 76);
    const row = Math.max(48, Math.floor((height - 120) / Math.max(page.ideas.length, 1)));
    page.ideas.forEach((idea, index) => {
      const y = 100 + index * row;
      ctx.strokeStyle = stroke;
      ctx.setLineDash([6, 5]);
      ctx.strokeRect(36, y, width - 72, row - 8);
      ctx.setLineDash([]);
      if (options.checklist) ctx.strokeRect(48, y + 12, 16, 16);
      ctx.fillStyle = "#2b2620";
      ctx.font = "18px sans-serif";
      ctx.fillText(`${idea.number}. ${idea.phrase}`.slice(0, 70), options.checklist ? 74 : 48, y + 26);
      ctx.fillStyle = "#8a7f70";
      ctx.font = "14px sans-serif";
      if (idea.iconHint) ctx.fillText(idea.iconHint.slice(0, 40), 48, y + 46);
    });
    return canvas;
  };

  const downloadPng = async () => {
    try {
      const canvas = drawDraft();
      const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!png) throw new Error("Could not make the paper draft PNG.");
      downloadBlob(png, `${page.title || "paper-draft"}.png`);
      setNote("Paper draft PNG downloaded.");
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Could not download the paper draft.");
    }
  };

  const downloadPdf = async () => {
    try {
      const canvas = drawDraft();
      const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
      if (!jpeg) throw new Error("Could not make the paper draft PDF.");
      const pdf = jpegBytesToPdf(new Uint8Array(await jpeg.arrayBuffer()), canvas.width, canvas.height);
      downloadBlob(pdf, `${page.title || "paper-draft"}.pdf`);
      setNote("Paper draft PDF downloaded.");
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Could not download the paper draft.");
    }
  };

  if (!open) {
    return (
      <button type="button" data-testid="generate-paper-draft" className="tap rounded-xl border border-line bg-white px-4 font-semibold" onClick={() => setOpen(true)}>
        Draw on paper
      </button>
    );
  }

  return (
    <div className="mt-3 rounded-xl border border-line bg-paper p-3" data-testid="generate-paper-draft-panel">
      <div className="no-print flex flex-wrap gap-2">
        <label className="tap inline-flex items-center gap-2 rounded-xl border border-line bg-white px-3">
          Paper
          <select
            data-testid="paper-draft-size"
            className="bg-transparent"
            value={options.paperSize}
            onChange={(event) => setOptions({ ...options, paperSize: event.target.value as PaperSize })}
          >
            <option value="a4">{PAPER_SIZES.a4.shortLabel}</option>
            <option value="letter">{PAPER_SIZES.letter.shortLabel}</option>
          </select>
        </label>
        <label className="tap inline-flex items-center gap-2 rounded-xl border border-line bg-white px-3">
          Turn
          <select
            data-testid="paper-draft-orientation"
            className="bg-transparent"
            value={options.orientation}
            onChange={(event) => setOptions({ ...options, orientation: event.target.value as SheetOrientation })}
          >
            <option value="portrait">Portrait</option>
            <option value="landscape">Landscape</option>
          </select>
        </label>
        <button
          type="button"
          data-testid="paper-draft-faint"
          className="tap rounded-xl border border-line bg-white px-4 font-semibold"
          aria-pressed={options.guideStrength === "faint"}
          onClick={() => setOptions({ ...options, guideStrength: options.guideStrength === "faint" ? "normal" : "faint" })}
        >
          {options.guideStrength === "faint" ? "Faint guides" : "Light guides"}
        </button>
        <button
          type="button"
          data-testid="paper-draft-outline"
          className="tap rounded-xl border border-line bg-white px-4 font-semibold"
          aria-pressed={options.outlineOnly}
          onClick={() => setOptions({ ...options, outlineOnly: !options.outlineOnly })}
        >
          Outline only
        </button>
        <button
          type="button"
          data-testid="paper-draft-checklist"
          className="tap rounded-xl border border-line bg-white px-4 font-semibold"
          aria-pressed={options.checklist}
          onClick={() => setOptions({ ...options, checklist: !options.checklist })}
        >
          Checklist
        </button>
        <button type="button" data-testid="paper-draft-print" className="tap rounded-xl bg-accent px-4 font-semibold text-white" onClick={printDraft}>
          Print
        </button>
        <button type="button" data-testid="paper-draft-pdf" className="tap rounded-xl border border-line bg-white px-4 font-semibold" onClick={() => void downloadPdf()}>
          Download PDF
        </button>
        <button type="button" data-testid="paper-draft-png" className="tap rounded-xl border border-line bg-white px-4 font-semibold" onClick={() => void downloadPng()}>
          Download PNG
        </button>
        <button type="button" data-testid="paper-draft-reference" className="tap rounded-xl border border-line bg-white px-4 font-semibold" onClick={() => setReference(true)}>
          Reference view
        </button>
        <button type="button" className="tap rounded-xl border border-line bg-white px-4 font-semibold" onClick={() => setOpen(false)}>
          Close draft
        </button>
      </div>

      <DraftPage
        page={page}
        options={options}
        stroke={stroke}
        iconUrls={iconUrls}
        testId="paper-draft-page"
        className="paper-draft-page mt-3 bg-white p-4 text-ink"
      />
      {typeof document !== "undefined"
        ? createPortal(
            <DraftPage
              page={page}
              options={options}
              stroke={stroke}
              iconUrls={iconUrls}
              className="paper-draft-print-copy bg-white p-4 text-ink"
            />,
            document.body,
          )
        : null}
      {note ? <p className="no-print mt-2 text-sm">{note}</p> : null}

      {reference ? (
        <div className="fixed inset-0 z-50 overflow-auto bg-[#fffdf8] p-4" data-testid="paper-draft-reference-view">
          <button type="button" className="tap no-print mb-4 rounded-xl border border-line bg-white px-4 font-semibold" onClick={() => setReference(false)}>
            Close reference
          </button>
          <h3 className="font-hand text-4xl">{page.title}</h3>
          {page.drawingHint ? <p className="mt-3 text-xl">{page.drawingHint}</p> : null}
          <ol className="mt-4 space-y-4">
            {page.ideas.map((idea) => (
              <li key={idea.number} className="text-3xl leading-snug">
                {idea.number}. {idea.phrase}
                {idea.iconHint ? <span className="mt-1 block text-xl text-ink-soft">{idea.iconHint}</span> : null}
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </div>
  );
}

function DraftPage({
  page,
  options,
  stroke,
  iconUrls,
  className,
  testId,
}: {
  page: ReturnType<typeof buildPaperDraft>;
  options: PaperDraftOptions;
  stroke: string;
  iconUrls: Record<string, string>;
  className: string;
  testId?: string;
}) {
  return (
    <article
      className={className}
      data-testid={testId}
      style={{ width: "100%", maxWidth: `${page.widthMm}mm`, minHeight: `${Math.min(page.heightMm, 180)}mm` }}
    >
      <h3 className="font-hand text-3xl">{page.title}</h3>
      {page.drawingHint ? <p className="mt-2 text-sm text-ink-soft">Drawing hint: {page.drawingHint}</p> : null}
      <ol className={`mt-3 grid gap-3 ${options.orientation === "landscape" ? "grid-cols-2" : "grid-cols-1"}`}>
        {page.ideas.map((idea) => (
          <li key={idea.number} className="rounded-lg border border-dashed p-3" style={{ borderColor: stroke }}>
            <div className="flex items-start gap-2">
              {options.checklist ? <span className="mt-1 inline-block h-5 w-5 border" style={{ borderColor: stroke }} aria-hidden /> : null}
              <div>
                <p className="font-hand text-xl">
                  {idea.number}. {idea.phrase}
                </p>
                {idea.detail ? <p className="text-sm text-ink-soft">{idea.detail}</p> : null}
                <div className="mt-2 flex items-center gap-2 text-sm text-ink-faint">
                  {idea.iconId && iconUrls[idea.iconId] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={iconUrls[idea.iconId]} alt="" className="h-8 w-8 object-contain" />
                  ) : null}
                  <span>{idea.iconHint || "Icon suggestion"}</span>
                </div>
                {!options.outlineOnly ? <div className="mt-3 h-10 border-b border-dashed" style={{ borderColor: stroke }} /> : null}
              </div>
            </div>
          </li>
        ))}
      </ol>
    </article>
  );
}
