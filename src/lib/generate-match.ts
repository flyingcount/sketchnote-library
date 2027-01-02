/**
 * Match outline icon hints against the local Palette catalogue.
 * Only labels, categories, and tags are used. Icon image bytes stay on the device.
 */

export interface IconCatalogueEntry {
  id: string;
  label: string;
  category: string;
  tags: string[];
}

export interface IconMatch {
  iconId: string | null;
  label: string | null;
  reason: "exact" | "contains" | "tag" | "category" | "fallback";
}

function norm(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function words(value: string): string[] {
  return norm(value)
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 3);
}

function catalogueFromIcons(
  icons: Array<{ id: string; label: string; category: string; tags: string[] }>,
): IconCatalogueEntry[] {
  return icons.map((icon) => ({
    id: icon.id,
    label: icon.label,
    category: icon.category,
    tags: [...icon.tags],
  }));
}

export function toIconCatalogue(
  icons: Array<{ id: string; label: string; category: string; tags: string[] }>,
): IconCatalogueEntry[] {
  return catalogueFromIcons(icons);
}

function firstMatch(
  catalogue: IconCatalogueEntry[],
  predicate: (icon: IconCatalogueEntry) => boolean,
): IconCatalogueEntry | null {
  return catalogue.find(predicate) ?? null;
}

/**
 * Matching order: exact label → label contains / is contained → tag overlap →
 * category + keyword → fallback.
 */
export function matchIconHint(hint: string, catalogue: IconCatalogueEntry[]): IconMatch {
  const wanted = norm(hint);
  if (!wanted || catalogue.length === 0) {
    return { iconId: null, label: null, reason: "fallback" };
  }

  const exact = firstMatch(catalogue, (icon) => norm(icon.label) === wanted);
  if (exact) return { iconId: exact.id, label: exact.label, reason: "exact" };

  const contained = firstMatch(catalogue, (icon) => {
    const label = norm(icon.label);
    return Boolean(label) && (label.includes(wanted) || wanted.includes(label));
  });
  if (contained) return { iconId: contained.id, label: contained.label, reason: "contains" };

  const hintWords = new Set(words(wanted));
  const tagged = firstMatch(catalogue, (icon) => icon.tags.some((tag) => hintWords.has(norm(tag)) || wanted.includes(norm(tag))));
  if (tagged) return { iconId: tagged.id, label: tagged.label, reason: "tag" };

  const categoryHit = firstMatch(catalogue, (icon) => {
    const category = norm(icon.category);
    if (!category || category === "other") return false;
    if (!wanted.includes(category) && !words(category).some((word) => hintWords.has(word))) return false;
    const labelWords = words(icon.label);
    return labelWords.some((word) => hintWords.has(word)) || hintWords.size === 0;
  });
  if (categoryHit) return { iconId: categoryHit.id, label: categoryHit.label, reason: "category" };

  const categoryOnly = firstMatch(catalogue, (icon) => {
    const category = norm(icon.category);
    return Boolean(category) && category !== "other" && (wanted === category || wanted.includes(category));
  });
  if (categoryOnly) return { iconId: categoryOnly.id, label: categoryOnly.label, reason: "category" };

  return { iconId: null, label: null, reason: "fallback" };
}

export function applyIconMatches<T extends { ideas: Array<{ iconHint: string; phrase: string; iconId: string | null }> }>(
  outline: T,
  catalogue: IconCatalogueEntry[],
): T {
  return {
    ...outline,
    ideas: outline.ideas.map((idea) => {
      const hint = idea.iconHint.trim() || idea.phrase;
      const match = matchIconHint(hint, catalogue);
      return { ...idea, iconId: match.iconId };
    }),
  };
}

export function formatCatalogueForPrompt(catalogue: IconCatalogueEntry[]): string {
  if (catalogue.length === 0) {
    return "(The Icon Palette is empty. Still suggest a short iconHint for each idea.)";
  }
  return catalogue
    .map((icon) => {
      const tags = icon.tags.length > 0 ? icon.tags.join(", ") : "-";
      return `- id: ${icon.id} | label: ${icon.label} | category: ${icon.category} | tags: ${tags}`;
    })
    .join("\n");
}
