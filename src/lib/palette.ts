/** Pure helpers for the Icon Palette: categories, search, filters, sorting, and file names. */
import { normalizeTags } from "./library";
import type { SnippedIcon } from "./types";

/** Icon categories (Phase 2 ontology). */
export const ICON_CATEGORIES = [
  "People",
  "Arrows & Connectors",
  "Frames & Banners",
  "Concepts",
  "Objects",
  "Other",
] as const;

export type IconCategory = (typeof ICON_CATEGORIES)[number];

export const DEFAULT_ICON_CATEGORY: IconCategory = "Other";

export function normalizeCategory(value: unknown): IconCategory {
  if (typeof value !== "string") return DEFAULT_ICON_CATEGORY;
  const wanted = value.trim().toLowerCase();
  return ICON_CATEGORIES.find((c) => c.toLowerCase() === wanted) ?? DEFAULT_ICON_CATEGORY;
}

export type IconSortOrder = "newest" | "oldest" | "name";

export const ICON_SORT_OPTIONS: { value: IconSortOrder; label: string }[] = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "name", label: "Name A–Z" },
];

export interface PaletteQuery {
  search: string;
  /** Empty string means all categories. */
  category: string;
  /** Every selected tag must be present. */
  tags: string[];
  sort: IconSortOrder;
}

export function iconMatchesSearch(icon: Pick<SnippedIcon, "label" | "category" | "tags">, search: string): boolean {
  const terms = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = [icon.label, icon.category, ...icon.tags].join(" ").toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

export function compareIcons(a: SnippedIcon, b: SnippedIcon, sort: IconSortOrder): number {
  if (sort === "name") {
    const byName = a.label.localeCompare(b.label, undefined, { sensitivity: "base", numeric: true });
    if (byName !== 0) return byName;
    return b.createdAt.localeCompare(a.createdAt);
  }
  const direction = sort === "oldest" ? 1 : -1;
  const byCreated = a.createdAt.localeCompare(b.createdAt);
  if (byCreated !== 0) return byCreated * direction;
  return a.label.localeCompare(b.label, undefined, { sensitivity: "base" });
}

export function filterAndSortIcons(icons: SnippedIcon[], query: PaletteQuery): SnippedIcon[] {
  const wanted = normalizeTags(query.tags);
  return icons
    .filter((icon) => iconMatchesSearch(icon, query.search))
    .filter((icon) => !query.category || icon.category === query.category)
    .filter((icon) => wanted.every((tag) => icon.tags.includes(tag)))
    .sort((a, b) => compareIcons(a, b, query.sort));
}

export interface CountPill {
  value: string;
  count: number;
}

export function categoryCounts(icons: SnippedIcon[]): CountPill[] {
  const counts = new Map<string, number>();
  for (const icon of icons) counts.set(icon.category, (counts.get(icon.category) ?? 0) + 1);
  return ICON_CATEGORIES.filter((c) => counts.has(c)).map((c) => ({ value: c, count: counts.get(c)! }));
}

export function iconTagCounts(icons: SnippedIcon[]): CountPill[] {
  const counts = new Map<string, number>();
  for (const icon of icons) for (const tag of icon.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

const UNSAFE_FILE_CHARS = /[/\\:*?"<>|\u0000-\u001f\u007f]/g;

function kebabSlug(value: string, max = 60): string {
  const slug = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(UNSAFE_FILE_CHARS, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max);
  return slug;
}

/** Clean download file name from an icon's name, e.g. "Light bulb!" → "light-bulb.png". */
export function iconFileName(label: string): string {
  return `${kebabSlug(label) || "icon"}.png`;
}

/** SVG download name for one icon, e.g. "Light bulb!" → "light-bulb.svg". */
export function iconSvgFileName(label: string): string {
  return `${kebabSlug(label) || "icon"}.svg`;
}

export type IconZipFormat = "png" | "svg" | "both";

export const ICON_ZIP_FORMATS: { value: IconZipFormat; label: string }[] = [
  { value: "png", label: "PNG" },
  { value: "svg", label: "SVG" },
  { value: "both", label: "PNG + SVG" },
];

const ZIP_PATH_MAX = 80;

function capZipPath(folder: string, stem: string, ext: string, suffix = ""): string {
  const extra = suffix ? `-${suffix}` : "";
  let path = `${folder}/${stem}${extra}.${ext}`;
  if (path.length <= ZIP_PATH_MAX) return path;
  const budget = Math.max(1, ZIP_PATH_MAX - folder.length - extra.length - ext.length - 2);
  const trimmed = stem.slice(0, budget).replace(/-+$/g, "") || "icon";
  path = `${folder}/${trimmed}${extra}.${ext}`;
  return path.slice(0, ZIP_PATH_MAX);
}

/**
 * ZIP entry path for one icon: `category/label.png`, lowercased-kebab, unsafe
 * characters stripped, de-duplicated with `-2`, `-3`, …, and capped near 80 chars.
 * `used` is mutated with the chosen name.
 */
export function safeIconFileName(
  icon: Pick<SnippedIcon, "label" | "category">,
  used: Set<string>,
): string {
  const folder = kebabSlug(icon.category, 40) || "other";
  const stem = kebabSlug(icon.label, 60) || "icon";
  let n = 1;
  let name = capZipPath(folder, stem, "png");
  while (used.has(name)) {
    n += 1;
    name = capZipPath(folder, stem, "png", String(n));
  }
  used.add(name);
  return name;
}

/** Swap a `.png` ZIP path to `.svg`, optionally nesting under `svg/` when both formats are packed. */
export function zipSvgEntryName(pngPath: string, bothFormats: boolean): string {
  const svg = pngPath.replace(/\.png$/i, ".svg");
  return bothFormats ? `svg/${svg}` : svg;
}

/** Download name for a bulk icon export, e.g. `sketchnote-icons-2026-12-28.zip`. */
export function iconZipFileName(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `sketchnote-icons-${y}-${m}-${d}.zip`;
}

/** Bulk ZIP export is only available when at least one icon is visible. */
export function canExportIconZip(visibleCount: number): boolean {
  return visibleCount > 0;
}

/** Link back to the page an icon was snipped from. */
export function sourcePageHref(icon: Pick<SnippedIcon, "sketchnoteId" | "page">): string {
  return `/view?id=${encodeURIComponent(icon.sketchnoteId)}&page=${Math.max(1, Math.floor(icon.page || 1))}`;
}

/** Sensible default name for a new snip. */
export function defaultIconName(sketchnoteTitle: string, page: number, pageCount: number): string {
  const title = sketchnoteTitle.trim() || "Sketchnote";
  return pageCount > 1 ? `${title} icon (page ${page})` : `${title} icon`;
}
