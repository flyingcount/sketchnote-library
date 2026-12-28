/**
 * Pure domain logic for Phase 3 printable Icon Cheat-Sheets.
 *
 * Computes A4 and US Letter page dimensions, category grouping, and exact page breaks
 * so the on-screen preview, browser print output, and PNG export stay in sync.
 */
import { ICON_CATEGORIES, normalizeCategory } from "./palette";
import type { SnippedIcon } from "./types";

export type PaperSize = "a4" | "letter";
export type SheetOrientation = "portrait" | "landscape";
export type SheetColumns = 3 | 4 | 5 | 6;

export interface PaperSpec {
  id: PaperSize;
  label: string;
  shortLabel: string;
  /** Portrait width in millimetres. */
  widthMm: number;
  /** Portrait height in millimetres. */
  heightMm: number;
  /** CSS @page size keyword. */
  cssSize: string;
}

export const PAPER_SIZES: Record<PaperSize, PaperSpec> = {
  a4: {
    id: "a4",
    label: "A4 (210 × 297 mm)",
    shortLabel: "A4",
    widthMm: 210,
    heightMm: 297,
    cssSize: "A4",
  },
  letter: {
    id: "letter",
    label: "US Letter (8.5 × 11 in)",
    shortLabel: "Letter",
    widthMm: 215.9,
    heightMm: 279.4,
    cssSize: "letter",
  },
};

export interface CheatSheetOptions {
  paperSize: PaperSize;
  orientation: SheetOrientation;
  columns: SheetColumns;
  groupByCategory: boolean;
  showLabels: boolean;
  showTags: boolean;
  showGridLines: boolean;
  title: string;
  subtitle: string;
}

export const DEFAULT_CHEATSHEET_OPTIONS: CheatSheetOptions = {
  paperSize: "a4",
  orientation: "portrait",
  columns: 4,
  groupByCategory: true,
  showLabels: true,
  showTags: false,
  showGridLines: true,
  title: "Sketchnote Icon Vocabulary",
  subtitle: "",
};

export interface SheetDimensions {
  widthMm: number;
  heightMm: number;
  marginMm: number;
  contentWidthMm: number;
  contentHeightMm: number;
  /** Aspect ratio width / height. */
  aspectRatio: number;
}

const SHEET_MARGIN_MM = 12;
const PAGE_1_HEADER_MM = 19;
const FOOTER_MM = 7;
const SECTION_HEADING_MM = 8.5;
const ROW_GAP_MM = 3;
const SECTION_GAP_MM = 4.5;

export function sheetDimensionsMm(paperSize: PaperSize, orientation: SheetOrientation): SheetDimensions {
  const spec = PAPER_SIZES[paperSize];
  const widthMm = orientation === "portrait" ? spec.widthMm : spec.heightMm;
  const heightMm = orientation === "portrait" ? spec.heightMm : spec.widthMm;
  const contentWidthMm = widthMm - SHEET_MARGIN_MM * 2;
  const contentHeightMm = heightMm - SHEET_MARGIN_MM * 2 - FOOTER_MM;
  return {
    widthMm,
    heightMm,
    marginMm: SHEET_MARGIN_MM,
    contentWidthMm,
    contentHeightMm,
    aspectRatio: widthMm / heightMm,
  };
}

export interface CheatSheetSection {
  /** Category title, or null for an ungrouped flat sheet. */
  heading: string | null;
  icons: SnippedIcon[];
}

export interface CheatSheetPage {
  pageNumber: number;
  totalPages: number;
  sections: CheatSheetSection[];
  iconCount: number;
}

/** Estimate the height of one icon row in millimetres for the current column count and text toggles. */
export function estimateRowHeightMm(options: Pick<CheatSheetOptions, "paperSize" | "orientation" | "columns" | "showLabels" | "showTags">): number {
  const dims = sheetDimensionsMm(options.paperSize, options.orientation);
  const colGap = 3;
  const cellWidth = (dims.contentWidthMm - colGap * (options.columns - 1)) / options.columns;
  // Square-ish icon stage capped so 3-column landscape sheets still fit multiple rows neatly.
  const iconBoxMm = Math.min(34, Math.max(16, cellWidth * 0.72));
  const labelMm = options.showLabels ? 6.5 : 0;
  const tagsMm = options.showTags ? 4.5 : 0;
  const paddingMm = 4;
  return iconBoxMm + labelMm + tagsMm + paddingMm;
}

function groupIcons(icons: SnippedIcon[], groupByCategory: boolean): CheatSheetSection[] {
  if (icons.length === 0) return [];
  if (!groupByCategory) {
    return [{ heading: null, icons: [...icons] }];
  }
  const byCategory = new Map<string, SnippedIcon[]>();
  for (const icon of icons) {
    const cat = normalizeCategory(icon.category);
    const list = byCategory.get(cat) ?? [];
    list.push(icon);
    byCategory.set(cat, list);
  }
  const sections: CheatSheetSection[] = [];
  for (const cat of ICON_CATEGORIES) {
    const list = byCategory.get(cat);
    if (list && list.length > 0) {
      sections.push({ heading: cat, icons: list });
    }
  }
  return sections;
}

/**
 * Lay out icons onto one or more A4 / Letter pages without splitting rows across pages.
 * Categories that span a page break automatically get a “(cont.)” heading on the next page.
 */
export function paginateCheatSheet(icons: SnippedIcon[], options: CheatSheetOptions): CheatSheetPage[] {
  const rawSections = groupIcons(icons, options.groupByCategory);
  if (rawSections.length === 0) return [];

  const dims = sheetDimensionsMm(options.paperSize, options.orientation);
  const rowHeight = estimateRowHeightMm(options);
  const cols = options.columns;

  const pages: { sections: CheatSheetSection[]; iconCount: number }[] = [];
  let currentSections: CheatSheetSection[] = [];
  let currentCount = 0;
  let remainingMm = dims.contentHeightMm - (options.title.trim() || options.subtitle.trim() ? PAGE_1_HEADER_MM : 0);

  const startNewPage = () => {
    if (currentSections.length > 0) {
      pages.push({ sections: currentSections, iconCount: currentCount });
    }
    currentSections = [];
    currentCount = 0;
    remainingMm = dims.contentHeightMm;
  };

  for (const section of rawSections) {
    let offset = 0;
    let continued = false;

    while (offset < section.icons.length) {
      const headingHeight = section.heading ? SECTION_HEADING_MM : 0;
      const gapBeforeSection = currentSections.length > 0 ? SECTION_GAP_MM : 0;
      const minNeeded = gapBeforeSection + headingHeight + rowHeight;

      if (remainingMm < minNeeded && currentSections.length > 0) {
        startNewPage();
      }

      const activeGap = currentSections.length > 0 ? SECTION_GAP_MM : 0;
      const availableForRows = remainingMm - activeGap - headingHeight;
      const maxRows = Math.max(1, Math.floor((availableForRows + ROW_GAP_MM) / (rowHeight + ROW_GAP_MM)));
      const take = Math.min(section.icons.length - offset, maxRows * cols);
      const slice = section.icons.slice(offset, offset + take);
      const rowsUsed = Math.ceil(slice.length / cols);
      const usedMm = activeGap + headingHeight + rowsUsed * rowHeight + Math.max(0, rowsUsed - 1) * ROW_GAP_MM;

      const heading = section.heading ? (continued ? `${section.heading} (cont.)` : section.heading) : null;
      currentSections.push({ heading, icons: slice });
      currentCount += slice.length;
      remainingMm = Math.max(0, remainingMm - usedMm);

      offset += take;
      continued = true;

      if (offset < section.icons.length) {
        startNewPage();
      }
    }
  }

  if (currentSections.length > 0) {
    pages.push({ sections: currentSections, iconCount: currentCount });
  }

  const totalPages = pages.length;
  return pages.map((p, i) => ({
    pageNumber: i + 1,
    totalPages,
    sections: p.sections,
    iconCount: p.iconCount,
  }));
}

/** Safe PNG file name for a downloaded cheat-sheet page. */
export function cheatSheetFileName(title: string, pageNumber?: number, totalPages?: number): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  const base = slug || "sketchnote-cheat-sheet";
  if (pageNumber && totalPages && totalPages > 1) {
    return `${base}-page-${pageNumber}.png`;
  }
  return `${base}.png`;
}
