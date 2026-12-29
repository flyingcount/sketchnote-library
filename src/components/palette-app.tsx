"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Download, ExternalLink, FileArchive, Pencil, Printer, Scissors, Search, Trash2, X } from "lucide-react";
import { AboutCard } from "./about-card";
import { AppHeader } from "./app-header";
import { SectionNav } from "./section-nav";
import { ConfirmDialog } from "./metadata-form";
import { getStore } from "@/lib/storage";
import { emitLibraryChange, onLibrarySyncComplete } from "@/lib/library-events";
import { isStaleEdit, STALE_EDIT_MESSAGE } from "@/lib/sync-conflict";
import { normalizeTags } from "@/lib/library";
import {
  ICON_CATEGORIES,
  ICON_SORT_OPTIONS,
  ICON_ZIP_FORMATS,
  canExportIconZip,
  categoryCounts,
  filterAndSortIcons,
  iconFileName,
  iconSvgFileName,
  iconTagCounts,
  iconZipFileName,
  sourcePageHref,
  type IconSortOrder,
  type IconZipFormat,
} from "@/lib/palette";
import {
  INK_SWATCHES,
  PALETTE_INK_KEY,
  parsePaletteInk,
  type InkSwatchId,
} from "@/lib/icon-recolor";
import { downloadBlob, renderIconPng, renderIconSvg, renderIconZip } from "@/lib/icon-export";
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

function InkSwatchRow({
  value,
  onChange,
  name,
  testIdPrefix,
}: {
  value: InkSwatchId;
  onChange: (id: InkSwatchId) => void;
  name: string;
  testIdPrefix?: string;
}) {
  return (
    <div
      className="flex flex-wrap items-center gap-1.5"
      role="group"
      aria-label={name}
      data-testid={testIdPrefix ? `${testIdPrefix}-swatches` : undefined}
    >
      {INK_SWATCHES.map((swatch) => {
        const selected = value === swatch.id;
        const white = swatch.id === "white";
        return (
          <button
            key={swatch.id}
            type="button"
            className={`tap inline-flex items-center gap-1.5 rounded-full border px-2.5 text-sm font-medium ${
              selected ? "border-accent bg-accent text-white" : "border-line bg-card text-ink-soft hover:bg-paper-deep"
            }`}
            aria-pressed={selected}
            aria-label={`${swatch.label} ink`}
            data-testid={testIdPrefix ? `${testIdPrefix}-${swatch.id}` : undefined}
            onClick={() => onChange(swatch.id)}
          >
            <span
              aria-hidden
              className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-line"
              style={{ background: white ? "#1a1814" : swatch.hex ?? "#f7f2e7" }}
            >
              {white && <span className="h-2.5 w-2.5 rounded-full bg-white" />}
              {!swatch.hex && (
                <span
                  className="h-3 w-3 rounded-full"
                  style={{ background: "conic-gradient(#2b2620 0 25%, #1e3a5f 0 50%, #b4542a 0 75%, #f7f2e7 0)" }}
                />
              )}
            </span>
            {swatch.label}
          </button>
        );
      })}
    </div>
  );
}

function IconEditDialog({
  icon,
  onSave,
  onClose,
}: {
  icon: SnippedIcon;
  onSave: (patch: { label: string; category: string; tags: string[] }) => Promise<void>;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [label, setLabel] = useState(icon.label);
  const [category, setCategory] = useState(icon.category);
  const [tagText, setTagText] = useState(icon.tags.join(", "));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  const inputClass = "tap w-full rounded-xl border border-line bg-card px-3 py-2 text-base text-ink";
  return (
    <dialog
      ref={ref}
      aria-labelledby="edit-icon-title"
      onClose={onClose}
      className="m-auto w-[min(94vw,30rem)] rounded-2xl border border-line bg-card p-5 text-ink shadow-2xl backdrop:bg-black/40"
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!label.trim()) return;
          setSaving(true);
          setError(null);
          try {
            await onSave({ label, category, tags: normalizeTags(tagText) });
            ref.current?.close();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Could not save this icon.");
            setSaving(false);
          }
        }}
        className="space-y-4"
      >
        <h2 id="edit-icon-title" className="text-lg font-semibold">
          Edit icon
        </h2>
        <div>
          <label htmlFor="edit-icon-name" className="mb-1 block text-sm font-medium text-ink-soft">
            Name
          </label>
          <input id="edit-icon-name" className={inputClass} value={label} onChange={(e) => setLabel(e.target.value)} required data-testid="edit-icon-name" />
        </div>
        <div>
          <label htmlFor="edit-icon-category" className="mb-1 block text-sm font-medium text-ink-soft">
            Category
          </label>
          <select id="edit-icon-category" className={inputClass} value={category} onChange={(e) => setCategory(e.target.value)} data-testid="edit-icon-category">
            {ICON_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="edit-icon-tags" className="mb-1 block text-sm font-medium text-ink-soft">
            Tags <span className="font-normal text-ink-faint">(separate with commas)</span>
          </label>
          <input id="edit-icon-tags" className={inputClass} value={tagText} onChange={(e) => setTagText(e.target.value)} data-testid="edit-icon-tags" />
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="tap rounded-xl border border-line px-4 font-medium hover:bg-paper-deep" onClick={() => ref.current?.close()}>
            Cancel
          </button>
          <button type="submit" disabled={saving || !label.trim()} className="tap rounded-xl bg-accent px-5 font-semibold text-white hover:bg-accent-dark disabled:opacity-60" data-testid="edit-icon-save">
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function IconCard({
  icon,
  sourceTitle,
  ink,
  previewBlob,
  onInk,
  onCopy,
  onDownloadPng,
  onDownloadSvg,
  onEdit,
  onDelete,
  onTag,
  copyState,
}: {
  icon: SnippedIcon;
  sourceTitle: string | null;
  ink: InkSwatchId;
  previewBlob: Blob;
  onInk: (id: InkSwatchId) => void;
  onCopy: (icon: SnippedIcon) => void;
  onDownloadPng: (icon: SnippedIcon) => void;
  onDownloadSvg: (icon: SnippedIcon) => void;
  onEdit: (icon: SnippedIcon) => void;
  onDelete: (icon: SnippedIcon) => void;
  onTag: (tag: string) => void;
  copyState: "copied" | "failed" | null;
}) {
  const url = useBlobUrl(previewBlob);
  const action = "tap flex items-center justify-center gap-1 rounded-xl border border-line bg-card px-2.5 text-sm font-medium hover:bg-paper-deep";
  const darkPreview = ink === "white";
  return (
    <li className="flex flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-sm" data-testid="icon-card" data-icon-name={icon.label}>
      <div
        className={`flex h-40 items-center justify-center p-3 ${darkPreview ? "bg-[#1a1814]" : "checkerboard"}`}
        data-testid="icon-preview"
        data-ink={ink}
      >
        {url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt={icon.label} className="max-h-full max-w-full object-contain" data-testid="icon-image" />
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-3">
        <h2 className="truncate font-semibold" title={icon.label} data-testid="icon-name">
          {icon.label}
        </h2>
        <p className="text-xs text-ink-soft">
          <span className="rounded-full bg-paper-deep px-2 py-0.5 font-medium" data-testid="icon-category">
            {icon.category}
          </span>{" "}
          <span data-testid="icon-dimensions">
            {icon.width} × {icon.height} px
          </span>
        </p>
        <InkSwatchRow value={ink} onChange={onInk} name={`Ink colour for ${icon.label}`} testIdPrefix={`card-ink-${icon.id}`} />
        {icon.tags.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">
            {icon.tags.map((tag) => (
              <li key={tag}>
                <button type="button" onClick={() => onTag(tag)} className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent-dark hover:bg-[#f0d3c0]">
                  {tag}
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-ink-faint">
          {sourceTitle ? (
            <>
              From{" "}
              <Link href={sourcePageHref(icon)} className="underline hover:text-accent-dark" data-testid="icon-source">
                {sourceTitle}, page {icon.page}
              </Link>
            </>
          ) : (
            "Source sketchnote is no longer on this device"
          )}
        </p>
        <div className="mt-auto grid grid-cols-2 gap-1.5 pt-1">
          <button type="button" className={action} onClick={() => onCopy(icon)} data-testid="copy-png" aria-label={`Copy ${icon.label} as PNG`}>
            {copyState === "copied" ? <Check aria-hidden className="h-4 w-4" /> : <Copy aria-hidden className="h-4 w-4" />}
            {copyState === "copied" ? "Copied!" : "Copy PNG"}
          </button>
          <button type="button" className={action} onClick={() => onDownloadPng(icon)} data-testid="download-png" aria-label={`Download ${icon.label} as PNG`}>
            <Download aria-hidden className="h-4 w-4" /> Download PNG
          </button>
          <button type="button" className={action} onClick={() => onDownloadSvg(icon)} data-testid="download-svg" aria-label={`Download ${icon.label} as SVG`}>
            <Download aria-hidden className="h-4 w-4" /> Download SVG
          </button>
          <Link href={sourcePageHref(icon)} className={action} data-testid="open-source" aria-label={`Open source page for ${icon.label}`}>
            <ExternalLink aria-hidden className="h-4 w-4" /> Source page
          </Link>
          <div className="col-span-2 grid grid-cols-2 gap-1.5">
            <button type="button" className={action} onClick={() => onEdit(icon)} data-testid="edit-icon" aria-label={`Edit ${icon.label}`}>
              <Pencil aria-hidden className="h-4 w-4" /> Edit
            </button>
            <button type="button" className={action} onClick={() => onDelete(icon)} data-testid="delete-icon" aria-label={`Delete ${icon.label}`}>
              <Trash2 aria-hidden className="h-4 w-4" /> Delete
            </button>
          </div>
        </div>
        {copyState === "failed" && (
          <p role="alert" className="text-xs text-red-700">
            This browser blocked copying images. Use Download PNG instead.
          </p>
        )}
      </div>
    </li>
  );
}

export function PaletteApp() {
  const [icons, setIcons] = useState<SnippedIcon[] | null>(null);
  const [titles, setTitles] = useState<Map<string, string>>(new Map());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [sort, setSort] = useState<IconSortOrder>("newest");
  const [editing, setEditing] = useState<SnippedIcon | null>(null);
  const [deleting, setDeleting] = useState<SnippedIcon | null>(null);
  const [copyStates, setCopyStates] = useState<Record<string, "copied" | "failed">>({});
  const [toast, setToast] = useState<string | null>(null);
  const [ink, setInk] = useState<InkSwatchId>("original");
  const [zipFormat, setZipFormat] = useState<IconZipFormat>("png");
  const [previewBlobs, setPreviewBlobs] = useState<Record<string, Blob>>({});
  const [exporting, setExporting] = useState(false);

  const reload = useCallback(async () => {
    try {
      const store = getStore();
      const [allIcons, notes] = await Promise.all([store.listIcons(), store.list()]);
      setIcons(allIcons);
      setTitles(new Map(notes.map((n) => [n.id, n.title])));
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not open the Icon Palette on this device.");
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
    // Preference lives in localStorage, which is only readable after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setInk(parsePaletteInk(window.localStorage.getItem(PALETTE_INK_KEY)));
  }, []);

  const chooseInk = (id: InkSwatchId) => {
    setInk(id);
    try {
      window.localStorage.setItem(PALETTE_INK_KEY, id);
    } catch {
      // Private mode can block localStorage; the in-memory choice still applies.
    }
  };

  const all = useMemo(() => icons ?? [], [icons]);
  const categories = useMemo(() => categoryCounts(all), [all]);
  const tags = useMemo(() => iconTagCounts(all), [all]);
  const visible = useMemo(
    () => filterAndSortIcons(all, { search, category, tags: selectedTags, sort }),
    [all, search, category, selectedTags, sort],
  );

  useEffect(() => {
    let cancelled = false;
    async function refreshPreviews() {
      if (ink === "original") {
        const next: Record<string, Blob> = {};
        for (const icon of all) next[icon.id] = icon.blob;
        if (!cancelled) setPreviewBlobs(next);
        return;
      }
      const next: Record<string, Blob> = {};
      for (const icon of all) {
        try {
          next[icon.id] = await renderIconPng(icon, ink);
        } catch {
          next[icon.id] = icon.blob;
        }
      }
      if (!cancelled) setPreviewBlobs(next);
    }
    void refreshPreviews();
    return () => {
      cancelled = true;
    };
  }, [all, ink]);

  const toggleTag = (tag: string) =>
    setSelectedTags((current) => (current.includes(tag) ? current.filter((t) => t !== tag) : [...current, tag]));

  const flashToast = (message: string) => {
    setToast(message);
    setTimeout(() => setToast(null), 3000);
  };

  const copyIcon = async (icon: SnippedIcon) => {
    try {
      if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) throw new Error("unsupported");
      const blob = await renderIconPng(icon, ink);
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      setCopyStates((s) => ({ ...s, [icon.id]: "copied" }));
      flashToast(`Copied “${icon.label}” as a transparent PNG.`);
    } catch {
      setCopyStates((s) => ({ ...s, [icon.id]: "failed" }));
      flashToast("Copying images is not available in this browser. Use Download PNG instead.");
    }
    setTimeout(() => {
      setCopyStates((s) => {
        const next = { ...s };
        delete next[icon.id];
        return next;
      });
    }, 3000);
  };

  const downloadPng = async (icon: SnippedIcon) => {
    try {
      downloadBlob(await renderIconPng(icon, ink), iconFileName(icon.label));
    } catch {
      flashToast("Could not download this PNG.");
    }
  };

  const downloadSvg = async (icon: SnippedIcon) => {
    try {
      downloadBlob(await renderIconSvg(icon, ink), iconSvgFileName(icon.label));
      flashToast(`Downloaded “${icon.label}” as a PowerPoint-ready SVG.`);
    } catch {
      flashToast("Could not trace this icon as SVG.");
    }
  };

  const exportZip = async () => {
    if (!canExportIconZip(visible.length) || exporting) return;
    setExporting(true);
    try {
      const blob = await renderIconZip(visible, ink, zipFormat);
      downloadBlob(blob, iconZipFileName());
      flashToast(`Exported ${visible.length} icon${visible.length === 1 ? "" : "s"} as a ZIP.`);
    } catch {
      flashToast("Could not export the ZIP.");
    } finally {
      setExporting(false);
    }
  };

  const pill = (active: boolean) =>
    `tap rounded-full border px-3 text-sm ${active ? "border-accent bg-accent text-white" : "border-line bg-card text-ink-soft hover:bg-paper-deep"}`;

  return (
    <div className="min-h-dvh pb-[env(safe-area-inset-bottom)]">
      <AppHeader>
        <SectionNav current="palette" />
      </AppHeader>
      <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Icon Palette</h1>
            <p className="text-sm text-ink-soft">
              Hand-drawn icons snipped from your sketchnotes, with the paper removed. Recolour the ink, copy a transparent PNG, or download a PowerPoint-ready SVG.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm text-ink-soft" data-testid="palette-count">
              {all.length} icon{all.length === 1 ? "" : "s"}
            </p>
            {all.length > 0 && (
              <Link
                href={category ? `/cheatsheet?category=${encodeURIComponent(category)}` : "/cheatsheet"}
                className="tap inline-flex items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-sm font-medium text-ink hover:bg-paper-deep"
                data-testid="palette-print-cheatsheet"
              >
                <Printer aria-hidden className="h-4 w-4" /> Print cheat-sheet
              </Link>
            )}
          </div>
        </div>

        <p role="status" aria-live="polite" className="sr-only-live">
          {toast ?? ""}
        </p>
        {toast && (
          <p className="mt-3 rounded-xl border border-line bg-card px-4 py-2 text-sm text-ink-soft" data-testid="palette-toast">
            {toast}
          </p>
        )}
        {loadError && (
          <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-red-800">
            {loadError}
          </p>
        )}

        {icons !== null && all.length === 0 && !loadError && (
          <div className="mt-8 rounded-2xl border border-dashed border-line bg-card px-6 py-12 text-center" data-testid="palette-empty">
            <Scissors aria-hidden className="mx-auto h-10 w-10 text-ink-faint" />
            <h2 className="mt-3 text-lg font-semibold">No snipped icons yet</h2>
            <p className="mx-auto mt-2 max-w-md text-ink-soft">
              Open a sketchnote in the viewer, tap <strong>Snip icon</strong>, and drag a rectangle or lasso around a drawing. Saved icons appear here.
            </p>
            <Link href="/" className="tap mt-5 inline-flex items-center rounded-xl bg-accent px-5 font-semibold text-white">
              Go to library
            </Link>
          </div>
        )}

        {all.length > 0 && (
          <section aria-label="Search and filters" className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative min-w-[14rem] flex-1">
                <span className="sr-only">Search icons</span>
                <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-faint" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, category, tags"
                  className="tap w-full rounded-xl border border-line bg-card pl-10 pr-3 text-base placeholder:text-ink-faint"
                  data-testid="palette-search"
                />
              </label>
              <label className="flex items-center gap-2">
                <span className="sr-only">Sort icons</span>
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as IconSortOrder)}
                  className="tap rounded-xl border border-line bg-card px-3 text-base"
                  data-testid="palette-sort"
                >
                  {ICON_SORT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="space-y-2 rounded-2xl border border-line bg-card p-3">
              <p className="text-sm font-medium text-ink">Ink colour</p>
              <InkSwatchRow value={ink} onChange={chooseInk} name="Ink colour for copy, download, and ZIP export" testIdPrefix="ink" />
              <p className="text-xs text-ink-faint">
                Recolouring only changes Copy, Download, and ZIP. The saved icon on this device stays the original.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="ZIP export format" data-testid="zip-format">
                  {ICON_ZIP_FORMATS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={zipFormat === option.value}
                      className={pill(zipFormat === option.value)}
                      data-testid={`zip-format-${option.value}`}
                      onClick={() => setZipFormat(option.value)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="tap inline-flex items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-sm font-medium hover:bg-paper-deep disabled:opacity-50"
                  data-testid="export-zip"
                  disabled={!canExportIconZip(visible.length) || exporting}
                  onClick={() => void exportZip()}
                >
                  <FileArchive aria-hidden className="h-4 w-4" />
                  {exporting ? "Exporting…" : "Export ZIP"}
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5" aria-label="Filter by category">
              <button type="button" className={pill(category === "")} aria-pressed={category === ""} onClick={() => setCategory("")}>
                All categories ({all.length})
              </button>
              {categories.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  className={pill(category === c.value)}
                  aria-pressed={category === c.value}
                  onClick={() => setCategory(category === c.value ? "" : c.value)}
                  data-testid="category-pill"
                >
                  {c.value} ({c.count})
                </button>
              ))}
            </div>
            {tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5" aria-label="Filter by tag">
                {tags.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    className={pill(selectedTags.includes(t.value))}
                    aria-pressed={selectedTags.includes(t.value)}
                    onClick={() => toggleTag(t.value)}
                    data-testid="icon-tag-pill"
                  >
                    {t.value} ({t.count})
                  </button>
                ))}
              </div>
            )}
            {(search || category || selectedTags.length > 0) && (
              <button
                type="button"
                className="flex items-center gap-1 text-sm text-accent-dark underline"
                onClick={() => {
                  setSearch("");
                  setCategory("");
                  setSelectedTags([]);
                }}
              >
                <X aria-hidden className="h-4 w-4" /> Clear filters
              </button>
            )}
          </section>
        )}

        {all.length > 0 && visible.length === 0 && (
          <p className="mt-8 text-center text-ink-soft" data-testid="palette-no-match">
            No icons match your search or filters.
          </p>
        )}

        {visible.length > 0 && (
          <ul className="mt-4 grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4" data-testid="palette-grid">
            {visible.map((icon) => (
              <IconCard
                key={icon.id}
                icon={icon}
                sourceTitle={titles.get(icon.sketchnoteId) ?? null}
                ink={ink}
                previewBlob={previewBlobs[icon.id] ?? icon.blob}
                onInk={chooseInk}
                onCopy={(i) => void copyIcon(i)}
                onDownloadPng={(i) => void downloadPng(i)}
                onDownloadSvg={(i) => void downloadSvg(i)}
                onEdit={setEditing}
                onDelete={setDeleting}
                onTag={toggleTag}
                copyState={copyStates[icon.id] ?? null}
              />
            ))}
          </ul>
        )}
      </main>
      <div className="mx-auto max-w-7xl px-4 pb-8 sm:px-6">
        <AboutCard />
      </div>

      {editing && (
        <IconEditDialog
          icon={editing}
          onClose={() => setEditing(null)}
          onSave={async (patch) => {
            const latest = await getStore().getIcon(editing.id);
            if (!latest) throw new Error("This icon is no longer in the palette.");
            if (isStaleEdit(editing.updatedAt, latest.updatedAt)) throw new Error(STALE_EDIT_MESSAGE);
            await getStore().updateIcon(editing.id, patch);
            emitLibraryChange("icon-edit");
            await reload();
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title="Delete this icon?"
          message={`“${deleting.label}” will be removed from the Icon Palette. The source sketchnote is not changed.`}
          confirmLabel="Delete icon"
          onConfirm={async () => {
            await getStore().deleteIcon(deleting.id);
            emitLibraryChange("icon-delete");
            await reload();
          }}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  );
}
