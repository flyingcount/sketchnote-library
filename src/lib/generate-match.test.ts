import { describe, expect, it } from "vitest";
import { applyIconMatches, matchIconHint, type IconCatalogueEntry } from "./generate-match";

const catalogue: IconCatalogueEntry[] = [
  { id: "bulb", label: "Light bulb", category: "Concepts", tags: ["idea"] },
  { id: "arrow", label: "Curved arrow", category: "Arrows & Connectors", tags: ["flow", "next"] },
  { id: "person", label: "Speaker", category: "People", tags: ["talk"] },
  { id: "box", label: "Banner", category: "Frames & Banners", tags: ["title"] },
];

describe("matchIconHint", () => {
  it("matches an exact label first", () => {
    expect(matchIconHint("Light bulb", catalogue)).toEqual({ iconId: "bulb", label: "Light bulb", reason: "exact" });
  });

  it("matches when the label contains the hint or the hint contains the label", () => {
    expect(matchIconHint("bulb", catalogue).iconId).toBe("bulb");
    expect(matchIconHint("a curved arrow pointing right", catalogue).iconId).toBe("arrow");
  });

  it("matches tag overlap after labels", () => {
    expect(matchIconHint("next step", catalogue).iconId).toBe("arrow");
  });

  it("falls back when nothing matches", () => {
    expect(matchIconHint("spaceship", catalogue)).toEqual({ iconId: null, label: null, reason: "fallback" });
  });
});

describe("applyIconMatches", () => {
  it("fills iconId on the device from the hint", () => {
    const outline = applyIconMatches(
      {
        ideas: [
          { phrase: "Have an idea", iconHint: "light bulb", iconId: "from-model" },
          { phrase: "Unknown mark", iconHint: "spaceship", iconId: null },
        ],
      },
      catalogue,
    );
    expect(outline.ideas[0]?.iconId).toBe("bulb");
    expect(outline.ideas[1]?.iconId).toBeNull();
  });

  it("matches icons for a 12-idea outline", () => {
    const ideas = Array.from({ length: 12 }, (_, index) => ({
      phrase: `Idea ${index + 1}`,
      iconHint: index === 11 ? "spaceship" : "light bulb",
      iconId: null as string | null,
    }));
    const outline = applyIconMatches({ ideas }, catalogue);
    expect(outline.ideas).toHaveLength(12);
    expect(outline.ideas[0]?.iconId).toBe("bulb");
    expect(outline.ideas[11]?.iconId).toBeNull();
  });
});
