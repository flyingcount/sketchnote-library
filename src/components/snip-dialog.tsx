"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Eraser, Undo2, X } from "lucide-react";
import {
  DEFAULT_PAPER_CLEANUP,
  cleanSnip,
  type PixelBuffer,
  presetSettings,
  type PaperCleanupSettings,
} from "@/lib/snip-cleanup";
import { bufferToPngBlob, drawBuffer } from "@/lib/snip-capture";
import { ICON_CATEGORIES, DEFAULT_ICON_CATEGORY } from "@/lib/palette";
import { normalizeTags } from "@/lib/library";
import { getStore } from "@/lib/storage";
import { emitLibraryChange } from "@/lib/library-events";

type Backdrop = "checker" | "paper" | "dark";

const BACKDROPS: { value: Backdrop; label: string }[] = [
  { value: "checker", label: "Checkerboard" },
  { value: "paper", label: "Light paper" },
  { value: "dark", label: "Dark" },
];

export interface SnipDialogProps {
  snip: PixelBuffer;
  sketchnoteId: string;
  page: number;
  defaultName: string;
  tagSuggestions: string[];
  onClose: () => void;
  onSaved: (label: string) => void;
}

export function SnipDialog({ snip, sketchnoteId, page, defaultName, tagSuggestions, onClose, onSaved }: SnipDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [settings, setSettings] = useState<PaperCleanupSettings>(DEFAULT_PAPER_CLEANUP);
  const [backdrop, setBackdrop] = useState<Backdrop>("checker");
  const [eraseMask, setEraseMask] = useState<Uint8Array>(() => new Uint8Array(snip.width * snip.height));
  const [eraseHistory, setEraseHistory] = useState<Uint8Array[]>([]);
  const [eraserOn, setEraserOn] = useState(false);
  const [brush, setBrush] = useState(14);
  const [name, setName] = useState(defaultName);
  const [category, setCategory] = useState<string>(DEFAULT_ICON_CATEGORY);
  const [tagText, setTagText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const erasing = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const cleaned = useMemo(() => cleanSnip(snip, settings, eraseMask), [snip, settings, eraseMask]);

  useEffect(() => {
    if (canvasRef.current) drawBuffer(canvasRef.current, cleaned.buffer);
  }, [cleaned]);

  const set = (patch: Partial<PaperCleanupSettings>) => setSettings((s) => ({ ...s, ...patch }));

  // The eraser works on the cleaned, untrimmed image, so map preview pixels back to snip pixels.
  const eraseAt = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const px = ((clientX - rect.left) / rect.width) * cleaned.buffer.width;
    const py = ((clientY - rect.top) / rect.height) * cleaned.buffer.height;
    // The preview may be trimmed, so shift back into the original snip coordinates.
    const cx = px + cleaned.offset.x;
    const cy = py + cleaned.offset.y;
    const radius = (brush / rect.width) * cleaned.buffer.width;
    setEraseMask((mask) => {
      const next = new Uint8Array(mask);
      const r2 = radius * radius;
      for (let y = Math.max(0, Math.floor(cy - radius)); y <= Math.min(snip.height - 1, Math.ceil(cy + radius)); y++) {
        for (let x = Math.max(0, Math.floor(cx - radius)); x <= Math.min(snip.width - 1, Math.ceil(cx + radius)); x++) {
          if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r2) next[y * snip.width + x] = 1;
        }
      }
      return next;
    });
  };

  const save = async () => {
    if (!name.trim()) {
      setError("Please give the icon a name.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const blob = await bufferToPngBlob(cleaned.buffer);
      await getStore().addIcon({
        sketchnoteId,
        page,
        label: name,
        category,
        tags: normalizeTags(tagText),
        width: cleaned.buffer.width,
        height: cleaned.buffer.height,
        blob,
      });
      emitLibraryChange("icon-snip");
      onSaved(name.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save this icon.");
      setSaving(false);
    }
  };

  const tags = normalizeTags(tagText);
  const unused = tagSuggestions.filter((t) => !tags.includes(t)).slice(0, 10);
  const labelClass = "mb-1 block text-sm font-medium text-ink-soft";
  const inputClass = "tap w-full rounded-xl border border-line bg-card px-3 py-2 text-base text-ink placeholder:text-ink-faint";
  const backdropClass =
    backdrop === "checker" ? "checkerboard" : backdrop === "paper" ? "bg-[#f7f2e7]" : "bg-[#2b2620]";

  return (
    <dialog
      ref={ref}
      aria-labelledby="snip-title"
      onClose={onClose}
      onCancel={onClose}
      className="m-auto w-[min(96vw,60rem)] rounded-2xl border border-line bg-card p-0 text-ink shadow-2xl backdrop:bg-black/40"
    >
      <div className="flex max-h-[92dvh] flex-col">
        <div className="flex items-center justify-between border-b border-line px-4 py-2 sm:px-5">
          <h2 id="snip-title" className="text-lg font-semibold">
            Snip preview
          </h2>
          <button type="button" className="tap flex items-center justify-center rounded-xl hover:bg-paper-deep" aria-label="Close snip preview" onClick={() => ref.current?.close()}>
            <X aria-hidden className="h-5 w-5" />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-4 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] sm:p-5">
          <div className="space-y-3">
            <div
              className={`flex min-h-48 items-center justify-center rounded-xl border border-line p-3 ${backdropClass}`}
              data-testid="snip-preview-backdrop"
              data-backdrop={backdrop}
            >
              <canvas
                ref={canvasRef}
                className={`block max-h-[46dvh] max-w-full object-contain ${eraserOn ? "cursor-cell touch-none" : ""}`}
                style={{ imageRendering: "auto", touchAction: eraserOn ? "none" : undefined }}
                aria-label="Preview of the snipped icon"
                data-testid="snip-preview"
                onPointerDown={(e) => {
                  if (!eraserOn) return;
                  e.preventDefault();
                  (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
                  erasing.current = true;
                  setEraseHistory((h) => [...h, eraseMask]);
                  eraseAt(e.clientX, e.clientY);
                }}
                onPointerMove={(e) => {
                  if (!eraserOn || !erasing.current) return;
                  eraseAt(e.clientX, e.clientY);
                }}
                onPointerUp={() => {
                  erasing.current = false;
                }}
                onPointerCancel={() => {
                  erasing.current = false;
                }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-ink-soft" data-testid="snip-dimensions">
                {cleaned.buffer.width} × {cleaned.buffer.height} px
              </p>
              <div className="flex flex-wrap gap-1" role="group" aria-label="Preview background">
                {BACKDROPS.map((b) => (
                  <button
                    key={b.value}
                    type="button"
                    aria-pressed={backdrop === b.value}
                    onClick={() => setBackdrop(b.value)}
                    className={`min-h-9 rounded-full border px-3 text-sm ${backdrop === b.value ? "border-accent bg-accent-soft text-accent-dark" : "border-line hover:bg-paper-deep"}`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-line bg-paper p-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-pressed={eraserOn}
                  onClick={() => setEraserOn((v) => !v)}
                  className={`tap flex items-center gap-1.5 rounded-xl border px-3 text-sm font-medium ${eraserOn ? "border-accent bg-accent text-white" : "border-line bg-card hover:bg-paper-deep"}`}
                  data-testid="eraser-toggle"
                >
                  <Eraser aria-hidden className="h-4 w-4" /> Eraser
                </button>
                <button
                  type="button"
                  className="tap flex items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-sm font-medium hover:bg-paper-deep disabled:opacity-40"
                  disabled={eraseHistory.length === 0}
                  onClick={() => {
                    setEraseHistory((h) => {
                      if (h.length === 0) return h;
                      setEraseMask(h[h.length - 1]);
                      return h.slice(0, -1);
                    });
                  }}
                >
                  <Undo2 aria-hidden className="h-4 w-4" /> Undo erase
                </button>
                {eraserOn && (
                  <label className="flex items-center gap-2 text-sm text-ink-soft">
                    Brush
                    <input type="range" min={4} max={48} value={brush} onChange={(e) => setBrush(Number(e.target.value))} aria-label="Eraser brush size" />
                  </label>
                )}
              </div>
              <p className="mt-1 text-xs text-ink-faint">
                {eraserOn ? "Rub over neighbouring lines that crept into the snip." : "Turn on the eraser to remove neighbouring lines by hand."}
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <fieldset className="space-y-3 rounded-xl border border-line p-3">
              <legend className="px-1 text-sm font-semibold">Paper cleanup</legend>
              <div className="flex flex-wrap gap-1" role="group" aria-label="Cleanup style">
                {(
                  [
                    ["crisp", "Crisp ink"],
                    ["shading", "Keep shading"],
                    ["original", "Original"],
                  ] as const
                ).map(([preset, label]) => (
                  <button
                    key={preset}
                    type="button"
                    className="min-h-9 rounded-full border border-line px-3 text-sm hover:bg-paper-deep"
                    onClick={() => setSettings((s) => presetSettings(preset, s))}
                    data-testid={`preset-${preset}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="h-5 w-5" checked={settings.transparentPaper} onChange={(e) => set({ transparentPaper: e.target.checked })} data-testid="transparent-paper" />
                Transparent paper
              </label>
              <label className="block text-sm">
                <span className="flex justify-between text-ink-soft">
                  <span>Paper cutoff</span>
                  <span>{settings.paperCutoff}</span>
                </span>
                <input type="range" min={0} max={100} value={settings.paperCutoff} disabled={!settings.transparentPaper} onChange={(e) => set({ paperCutoff: Number(e.target.value) })} className="w-full" data-testid="paper-cutoff" />
                <span className="text-xs text-ink-faint">Higher removes more faint paper marks.</span>
              </label>
              <label className="block text-sm">
                <span className="flex justify-between text-ink-soft">
                  <span>Shading softness</span>
                  <span>{settings.shadingSoftness}</span>
                </span>
                <input type="range" min={0} max={100} value={settings.shadingSoftness} disabled={!settings.transparentPaper} onChange={(e) => set({ shadingSoftness: Number(e.target.value) })} className="w-full" data-testid="shading-softness" />
                <span className="text-xs text-ink-faint">Higher keeps lighter pencil and marker shading.</span>
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="h-5 w-5" checked={settings.strayCleanup} disabled={!settings.transparentPaper} onChange={(e) => set({ strayCleanup: e.target.checked })} data-testid="stray-cleanup" />
                Remove stray specks
              </label>
              <label className="block text-sm">
                <span className="flex justify-between text-ink-soft">
                  <span>Stray-mark cleanup</span>
                  <span>{settings.strayStrength}</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={settings.strayStrength}
                  disabled={!settings.transparentPaper || !settings.strayCleanup}
                  onChange={(e) => set({ strayStrength: Number(e.target.value) })}
                  className="w-full"
                  data-testid="stray-strength"
                />
                <span className="text-xs text-ink-faint">
                  Higher removes larger specks.{cleaned.specksRemoved > 0 ? ` Removed ${cleaned.specksRemoved} speck${cleaned.specksRemoved === 1 ? "" : "s"}.` : ""}
                </span>
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="h-5 w-5" checked={settings.tightTrim} onChange={(e) => set({ tightTrim: e.target.checked })} data-testid="tight-trim" />
                Tight trim around the drawing
              </label>
            </fieldset>

            <div>
              <label className={labelClass} htmlFor="snip-name">
                Name
              </label>
              <input id="snip-name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" data-testid="snip-name" required />
            </div>
            <div>
              <label className={labelClass} htmlFor="snip-category">
                Category
              </label>
              <select id="snip-category" className={inputClass} value={category} onChange={(e) => setCategory(e.target.value)} data-testid="snip-category">
                {ICON_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="snip-tags">
                Tags <span className="font-normal text-ink-faint">(separate with commas)</span>
              </label>
              <input id="snip-tags" className={inputClass} value={tagText} onChange={(e) => setTagText(e.target.value)} autoComplete="off" data-testid="snip-tags" />
              {unused.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-ink-faint">Add:</span>
                  {unused.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      className="min-h-8 rounded-full border border-line bg-paper px-2.5 py-0.5 text-sm text-ink-soft hover:bg-paper-deep"
                      onClick={() => setTagText(normalizeTags([...tags, tag]).join(", "))}
                    >
                      + {tag}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {error && (
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-3 sm:px-5">
          <button type="button" className="tap rounded-xl border border-line px-4 font-medium hover:bg-paper-deep" onClick={() => ref.current?.close()}>
            Cancel
          </button>
          <button
            type="button"
            className="tap rounded-xl bg-accent px-5 font-semibold text-white hover:bg-accent-dark disabled:opacity-60"
            disabled={saving || !name.trim()}
            onClick={() => void save()}
            data-testid="save-icon"
          >
            {saving ? "Saving…" : "Save to Icon Palette"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
