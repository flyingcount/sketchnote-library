"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Check, Download, Printer, RotateCcw, Search, Shapes, X } from "lucide-react";
import { AboutCard } from "./about-card";
import { AppHeader } from "./app-header";
import { SectionNav } from "./section-nav";
import {
  DEFAULT_CHEATSHEET_OPTIONS,
  PAPER_SIZES,
  cheatSheetFileName,
  paginateCheatSheet,
  sheetDimensionsMm,
  type CheatSheetOptions,
  type CheatSheetPage,
  type PaperSize,
  type SheetColumns,
  type SheetOrientation,
} from "@/lib/cheatsheet";
import { renderCheatSheetPageToPng } from "@/lib/cheatsheet-export";
import { categoryCounts, filterAndSortIcons, normalizeCategory } from "@/lib/palette";
import { getStore } from "@/lib/storage";
import { onLibrarySyncComplete } from "@/lib/library-events";
import type { SnippedIcon } from "@/lib/types";

const PREFS_KEY = "sketchnote-library:cheatsheet";

function loadOptions(): CheatSheetOptions {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_CHEATSHEET_OPTIONS;
    const parsed = JSON.parse(raw) as Partial<CheatSheetOptions>;
    return {
      paperSize: parsed.paperSize === "letter" ? "letter" : "a4",
      orientation: parsed.orientation === "landscape" ? "landscape" : "portrait",
      columns: parsed.columns === 3 || parsed.columns === 4 || parsed.columns === 5 || parsed.columns === 6 ? parsed.columns : 4,
      groupByCategory: typeof parsed.groupByCategory === "boolean" ? parsed.groupByCategory : true,
      showLabels: typeof parsed.showLabels === "boolean" ? parsed.showLabels : true,
      showTags: typeof parsed.showTags === "boolean" ? parsed.showTags : false,
      showGridLines: typeof parsed.showGridLines === "boolean" ? parsed.showGridLines : true,
      title: typeof parsed.title === "string" ? parsed.title : DEFAULT_CHEATSHEET_OPTIONS.title,
      subtitle: typeof parsed.subtitle === "string" ? parsed.subtitle : "",
    };
  } catch {
    return DEFAULT_CHEATSHEET_OPTIONS;
  }
}

function saveOptions(options: CheatSheetOptions) {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(options));
  } catch {
    // Optional preference.
  }
}

function useIconUrls(icons: SnippedIcon[]): Map<string, string> {
  const [urls, setUrls] = useState<Map<string, string>>(() => new Map());
  useEffect(() => {
    const map = new Map<string, string>();
    for (const icon of icons) {
      map.set(icon.id, URL.createObjectURL(icon.blob));
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrls(map);
    return () => {
      for (const url of map.values()) URL.revokeObjectURL(url);
    };
  }, [icons]);
  return urls;
}

function SheetPreviewPage({
  page,
  options,
  iconUrls,
}: {
  page: CheatSheetPage;
  options: CheatSheetOptions;
  iconUrls: Map<string, string>;
}) {
  const dims = sheetDimensionsMm(options.paperSize, options.orientation);
  const gridColsClass =
    options.columns === 3
      ? "grid-cols-3"
      : options.columns === 5
        ? "grid-cols-5"
        : options.columns === 6
          ? "grid-cols-6"
          : "grid-cols-4";

  return (
    <article
      className="cheat-sheet-page relative mx-auto flex w-full flex-col overflow-hidden rounded-xl border border-line bg-white text-ink shadow-md"
      style={{
        aspectRatio: `${dims.widthMm} / ${dims.heightMm}`,
        maxWidth: options.orientation === "landscape" ? "880px" : "680px",
        padding: "5.5%",
      }}
      data-testid="cheatsheet-page"
      data-paper={options.paperSize}
      data-orientation={options.orientation}
    >
      {page.pageNumber === 1 && (options.title.trim() || options.subtitle.trim()) && (
        <header className="mb-3 border-b border-line pb-2">
          {options.title.trim() && (
            <h2 className="truncate text-lg font-bold tracking-tight text-ink sm:text-xl" data-testid="cheatsheet-rendered-title">
              {options.title.trim()}
            </h2>
          )}
          {options.subtitle.trim() && <p className="truncate text-xs text-ink-soft sm:text-sm">{options.subtitle.trim()}</p>}
        </header>
      )}

      <div className="flex flex-1 flex-col gap-3">
        {page.sections.map((section, idx) => (
          <section key={`${section.heading ?? "flat"}-${idx}`} className="flex flex-col gap-1.5">
            {section.heading && (
              <h3 className="border-b border-paper-deep pb-0.5 text-[11px] font-semibold uppercase tracking-wider text-accent-dark">
                {section.heading}
              </h3>
            )}
            <div className={`grid gap-2 ${gridColsClass}`}>
              {section.icons.map((icon) => {
                const url = iconUrls.get(icon.id);
                return (
                  <div
                    key={icon.id}
                    className={`flex flex-col items-center justify-between rounded-lg p-1.5 text-center ${
                      options.showGridLines ? "border border-dashed border-[#d8cbb5]" : ""
                    }`}
                    style={{ breakInside: "avoid" }}
                    data-testid="cheatsheet-cell"
                  >
                    <div className="flex aspect-[4/3] w-full items-center justify-center p-1">
                      {url && (
                        // Blob URL from IndexedDB; next/image cannot optimise it.
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={url} alt={icon.label} className="max-h-full max-w-full object-contain" />
                      )}
                    </div>
                    {options.showLabels && (
                      <p className="mt-1 w-full truncate text-[11px] font-semibold leading-tight text-ink">{icon.label}</p>
                    )}
                    {options.showTags && icon.tags.length > 0 && (
                      <p className="w-full truncate text-[9px] text-ink-faint">{icon.tags.slice(0, 3).join(" · ")}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      <footer className="mt-2 pt-1 text-center text-[10px] text-ink-faint">
        Sketchnote Library · {PAPER_SIZES[options.paperSize].shortLabel} · Page {page.pageNumber} of {page.totalPages}
      </footer>
    </article>
  );
}

export function CheatSheetApp() {
  const params = useSearchParams();
  const initialCategory = params.get("category") ?? "";

  const [icons, setIcons] = useState<SnippedIcon[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [options, setOptions] = useState<CheatSheetOptions>(DEFAULT_CHEATSHEET_OPTIONS);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState(initialCategory ? normalizeCategory(initialCategory) : "");
  const [excludedIds, setExcludedIds] = useState<Set<string>>(() => new Set());
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOptions(loadOptions());
  }, []);

  useEffect(() => {
    let active = true;
    getStore()
      .listIcons()
      .then((list) => {
        if (!active) return;
        setIcons(list);
        setLoadError(null);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : "Could not load icons from this device.");
        setIcons([]);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return onLibrarySyncComplete((detail) => {
      if (!detail.pulled && detail.importedNoteIds.length === 0) return;
      void getStore()
        .listIcons()
        .then((list) => setIcons(list))
        .catch(() => undefined);
    });
  }, []);

  const updateOptions = (patch: Partial<CheatSheetOptions>) => {
    setOptions((prev) => {
      const next = { ...prev, ...patch };
      saveOptions(next);
      return next;
    });
  };

  const all = useMemo(() => icons ?? [], [icons]);
  const categories = useMemo(() => categoryCounts(all), [all]);
  const filtered = useMemo(
    () => filterAndSortIcons(all, { search, category: categoryFilter, tags: [], sort: "name" }),
    [all, search, categoryFilter],
  );
  const selectedIcons = useMemo(
    () => filtered.filter((icon) => !excludedIds.has(icon.id)),
    [filtered, excludedIds],
  );
  const pages = useMemo(() => paginateCheatSheet(selectedIcons, options), [selectedIcons, options]);
  const iconUrls = useIconUrls(all);

  const toggleIcon = (id: string) => {
    setExcludedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllFiltered = () => {
    setExcludedIds((prev) => {
      const next = new Set(prev);
      for (const icon of filtered) next.delete(icon.id);
      return next;
    });
  };

  const clearFiltered = () => {
    setExcludedIds((prev) => {
      const next = new Set(prev);
      for (const icon of filtered) next.add(icon.id);
      return next;
    });
  };

  const downloadPngPages = async () => {
    if (pages.length === 0) return;
    setExporting(true);
    setToast(null);
    try {
      for (const page of pages) {
        const blob = await renderCheatSheetPageToPng(page, options);
        const href = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = href;
        a.download = cheatSheetFileName(options.title, page.pageNumber, page.totalPages);
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(href), 10_000);
      }
      setToast(
        pages.length === 1
          ? "Downloaded 1 printable PNG cheat-sheet."
          : `Downloaded ${pages.length} printable PNG cheat-sheet pages.`,
      );
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Could not export PNG cheat-sheet.");
    } finally {
      setExporting(false);
    }
  };

  const pill = (active: boolean) =>
    `tap rounded-full border px-3 text-sm font-medium ${
      active ? "border-accent bg-accent text-white" : "border-line bg-card text-ink-soft hover:bg-paper-deep"
    }`;

  // Safe CSS @page rule using strictly validated constants (no user text).
  const pageRule = `@page { size: ${PAPER_SIZES[options.paperSize].cssSize} ${options.orientation}; margin: 0; }`;

  return (
    <div className="min-h-dvh pb-[env(safe-area-inset-bottom)]">
      <style media="print">{pageRule}</style>
      <div className="no-print">
        <AppHeader>
          <SectionNav current="cheatsheet" />
        </AppHeader>
      </div>

      <main className="cheat-sheet-print-root mx-auto max-w-7xl px-4 py-5 sm:px-6">
        <div className="no-print flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Printable Icon Cheat-sheets</h1>
            <p className="text-sm text-ink-soft">
              Lay out your hand-drawn Palette icons on A4 or Letter pages to print and keep beside your sketchbook.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              disabled={pages.length === 0}
              className="tap flex items-center gap-2 rounded-xl bg-accent px-4 font-semibold text-white shadow-sm hover:bg-accent-dark disabled:opacity-50"
              data-testid="print-cheatsheet-btn"
            >
              <Printer aria-hidden className="h-4 w-4" /> Print / Save PDF
            </button>
            <button
              type="button"
              onClick={downloadPngPages}
              disabled={pages.length === 0 || exporting}
              className="tap flex items-center gap-2 rounded-xl border border-line bg-card px-4 font-medium text-ink hover:bg-paper-deep disabled:opacity-50"
              data-testid="download-cheatsheet-png-btn"
            >
              <Download aria-hidden className="h-4 w-4" /> {exporting ? "Rendering…" : "Download PNG"}
            </button>
          </div>
        </div>

        <p role="status" aria-live="polite" className="sr-only-live">
          {toast ?? ""}
        </p>
        {toast && (
          <p className="no-print mt-3 rounded-xl border border-line bg-card px-4 py-2 text-sm text-ink-soft" data-testid="cheatsheet-toast">
            {toast}
          </p>
        )}
        {loadError && (
          <p role="alert" className="no-print mt-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
            {loadError}
          </p>
        )}

        {icons !== null && all.length === 0 ? (
          <section className="no-print mt-6 rounded-3xl border border-dashed border-line bg-card/80 p-8 text-center shadow-sm">
            <Shapes aria-hidden className="mx-auto h-10 w-10 text-ink-faint" />
            <h2 className="mt-3 text-lg font-semibold">No icons in your Palette yet</h2>
            <p className="mx-auto mt-1 max-w-md text-sm text-ink-soft">
              Open a sketchnote, tap <strong>Snip icon</strong> to save reusable stamps to your Palette, then come back here to print a reference sheet.
            </p>
            <Link
              href="/"
              className="tap mt-5 inline-flex items-center gap-2 rounded-xl bg-accent px-5 font-semibold text-white hover:bg-accent-dark"
            >
              Open Library
            </Link>
          </section>
        ) : (
          <div className="mt-5 grid gap-6 lg:grid-cols-[340px_1fr]">
            {/* Left column: layout settings & icon selector (hidden when printing) */}
            <aside className="no-print flex flex-col gap-4">
              <section className="rounded-2xl border border-line bg-card p-4 shadow-sm">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold">Page layout</h2>
                  <button
                    type="button"
                    onClick={() => updateOptions(DEFAULT_CHEATSHEET_OPTIONS)}
                    className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-ink-soft hover:bg-paper-deep"
                    title="Reset layout defaults"
                  >
                    <RotateCcw aria-hidden className="h-3.5 w-3.5" /> Reset
                  </button>
                </div>

                <div className="mt-3 grid gap-3">
                  <div>
                    <label htmlFor="cs-title" className="mb-1 block text-xs font-medium text-ink-soft">
                      Sheet title
                    </label>
                    <input
                      id="cs-title"
                      className="tap w-full rounded-xl border border-line bg-paper px-3 text-sm"
                      value={options.title}
                      onChange={(e) => updateOptions({ title: e.target.value })}
                      placeholder="Sketchnote Icon Vocabulary"
                      data-testid="cheatsheet-title-input"
                    />
                  </div>
                  <div>
                    <label htmlFor="cs-subtitle" className="mb-1 block text-xs font-medium text-ink-soft">
                      Subtitle <span className="text-ink-faint">(optional)</span>
                    </label>
                    <input
                      id="cs-subtitle"
                      className="tap w-full rounded-xl border border-line bg-paper px-3 text-sm"
                      value={options.subtitle}
                      onChange={(e) => updateOptions({ subtitle: e.target.value })}
                      placeholder="e.g. Meeting & book-note visual cues"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="cs-paper" className="mb-1 block text-xs font-medium text-ink-soft">
                        Paper size
                      </label>
                      <select
                        id="cs-paper"
                        value={options.paperSize}
                        onChange={(e) => updateOptions({ paperSize: e.target.value as PaperSize })}
                        className="tap w-full rounded-xl border border-line bg-paper px-2.5 text-sm"
                        data-testid="cheatsheet-paper-select"
                      >
                        <option value="a4">{PAPER_SIZES.a4.label}</option>
                        <option value="letter">{PAPER_SIZES.letter.label}</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="cs-orientation" className="mb-1 block text-xs font-medium text-ink-soft">
                        Orientation
                      </label>
                      <select
                        id="cs-orientation"
                        value={options.orientation}
                        onChange={(e) => updateOptions({ orientation: e.target.value as SheetOrientation })}
                        className="tap w-full rounded-xl border border-line bg-paper px-2.5 text-sm"
                        data-testid="cheatsheet-orientation-select"
                      >
                        <option value="portrait">Portrait</option>
                        <option value="landscape">Landscape</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <span className="mb-1 block text-xs font-medium text-ink-soft">Columns per row</span>
                    <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Columns per row">
                      {([3, 4, 5, 6] as SheetColumns[]).map((cols) => (
                        <button
                          key={cols}
                          type="button"
                          onClick={() => updateOptions({ columns: cols })}
                          aria-pressed={options.columns === cols}
                          className={`tap rounded-xl border text-sm font-medium ${
                            options.columns === cols
                              ? "border-accent bg-accent text-white"
                              : "border-line bg-paper text-ink-soft hover:bg-paper-deep"
                          }`}
                          data-testid={`cheatsheet-cols-${cols}`}
                        >
                          {cols}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid gap-2 pt-1 text-sm">
                    <label className="flex cursor-pointer items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={options.groupByCategory}
                        onChange={(e) => updateOptions({ groupByCategory: e.target.checked })}
                        className="h-4 w-4 accent-accent"
                        data-testid="cheatsheet-group-toggle"
                      />
                      <span>Group icons by category</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={options.showLabels}
                        onChange={(e) => updateOptions({ showLabels: e.target.checked })}
                        className="h-4 w-4 accent-accent"
                      />
                      <span>Show icon labels</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={options.showTags}
                        onChange={(e) => updateOptions({ showTags: e.target.checked })}
                        className="h-4 w-4 accent-accent"
                      />
                      <span>Show tags under labels</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={options.showGridLines}
                        onChange={(e) => updateOptions({ showGridLines: e.target.checked })}
                        className="h-4 w-4 accent-accent"
                      />
                      <span>Show dashed cell guidelines</span>
                    </label>
                  </div>
                </div>
              </section>

              {/* Icon picker */}
              <section className="rounded-2xl border border-line bg-card p-4 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-semibold">
                    Icons ({selectedIcons.length} of {filtered.length})
                  </h2>
                  <div className="flex gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={selectAllFiltered}
                      className="rounded-lg border border-line px-2 py-1 font-medium text-ink-soft hover:bg-paper-deep"
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={clearFiltered}
                      className="rounded-lg border border-line px-2 py-1 font-medium text-ink-soft hover:bg-paper-deep"
                    >
                      None
                    </button>
                  </div>
                </div>

                <div className="relative mt-2.5">
                  <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter icons…"
                    aria-label="Filter icons for cheat-sheet"
                    className="tap w-full rounded-xl border border-line bg-paper pl-9 pr-8 text-sm"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch("")}
                      aria-label="Clear filter"
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-ink-faint hover:bg-paper-deep"
                    >
                      <X aria-hidden className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {categories.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5" role="group" aria-label="Filter by category">
                    <button type="button" onClick={() => setCategoryFilter("")} className={pill(categoryFilter === "")}>
                      All ({all.length})
                    </button>
                    {categories.map(({ value: cat, count }) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategoryFilter(categoryFilter === cat ? "" : cat)}
                        className={pill(categoryFilter === cat)}
                      >
                        {cat} ({count})
                      </button>
                    ))}
                  </div>
                )}

                <ul className="mt-3 max-h-64 space-y-1 overflow-y-auto pr-1" aria-label="Choose icons to include">
                  {filtered.map((icon) => {
                    const included = !excludedIds.has(icon.id);
                    const url = iconUrls.get(icon.id);
                    return (
                      <li key={icon.id}>
                        <button
                          type="button"
                          onClick={() => toggleIcon(icon.id)}
                          aria-pressed={included}
                          className={`flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-1.5 text-left text-sm ${
                            included ? "border-accent/40 bg-accent-soft/40 text-ink" : "border-line bg-paper text-ink-faint"
                          }`}
                        >
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                              included ? "border-accent bg-accent text-white" : "border-line bg-white"
                            }`}
                          >
                            {included && <Check aria-hidden className="h-3.5 w-3.5" />}
                          </span>
                          <span className="checkerboard flex h-8 w-8 shrink-0 items-center justify-center rounded-md p-0.5">
                            {url && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={url} alt="" className="max-h-full max-w-full object-contain" />
                            )}
                          </span>
                          <span className="min-w-0 flex-1 truncate font-medium">{icon.label}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            </aside>

            {/* Right column: live multi-page printable sheet preview */}
            <section aria-label="Printable cheat-sheet preview" className="flex flex-col gap-4">
              <div className="no-print flex flex-wrap items-center justify-between gap-2 text-sm text-ink-soft">
                <p data-testid="cheatsheet-summary">
                  {selectedIcons.length} icon{selectedIcons.length === 1 ? "" : "s"} ·{" "}
                  {pages.length} {PAPER_SIZES[options.paperSize].shortLabel} page{pages.length === 1 ? "" : "s"} ({options.orientation})
                </p>
                <p className="text-xs text-ink-faint">Tip: Choose “Save as PDF” in your print dialog to keep a PDF copy.</p>
              </div>

              {pages.length === 0 ? (
                <div className="no-print rounded-2xl border border-dashed border-line bg-card p-8 text-center text-sm text-ink-soft">
                  Select at least one icon on the left to preview your cheat-sheet.
                </div>
              ) : (
                <div className="flex flex-col gap-6">
                  {pages.map((page) => (
                    <SheetPreviewPage key={page.pageNumber} page={page} options={options} iconUrls={iconUrls} />
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </main>
      <div className="no-print mx-auto max-w-7xl px-4 pb-8 sm:px-6">
        <AboutCard />
      </div>
    </div>
  );
}
