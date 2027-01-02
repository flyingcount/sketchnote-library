import { describe, expect, it } from "vitest";
import type { GenerateOutline } from "./generate-outline";
import {
  LAYOUT_TEMPLATES,
  boxOnPage,
  connectorAttachesToBoxes,
  layoutHasOverlap,
  layoutOutline,
  startingLayoutTemplate,
  templateForStructure,
} from "./generate-layout";

function outlineWith(count: number, extras: Partial<GenerateOutline> = {}): GenerateOutline {
  return {
    title: "Paper page",
    sourceLabel: "Fixture",
    ideas: Array.from({ length: count }, (_, index) => ({
      id: `idea-${index + 1}`,
      phrase: `Idea ${index + 1}`,
      detail: "",
      iconHint: index === count - 1 ? "spaceship" : "pencil",
      iconId: index === count - 1 ? null : "icon-1",
    })),
    links: [],
    flow: "linear",
    ...extras,
  };
}

describe("starting layout from structure", () => {
  it("maps suggested structures onto the three templates", () => {
    expect(templateForStructure("radial", 6)).toBe("radial");
    expect(templateForStructure("analysis", 6)).toBe("radial");
    expect(templateForStructure("cycle", 6)).toBe("radial");
    expect(templateForStructure("comparison", 6)).toBe("grid");
    expect(templateForStructure("sequence", 6)).toBe("linear");
    expect(templateForStructure("sequence", 10)).toBe("grid");
    expect(templateForStructure("timeline", 6)).toBe("linear");
    expect(templateForStructure("journey", 6)).toBe("linear");
    expect(templateForStructure("growth", 6)).toBe("linear");
  });

  it("uses structure first, then the outline flow", () => {
    expect(startingLayoutTemplate(outlineWith(5, { structure: { primary: "radial", secondary: null, reason: "", mapping: "", drawingHint: "" } }))).toBe(
      "radial",
    );
    expect(startingLayoutTemplate(outlineWith(5, { flow: "grid" }))).toBe("grid");
    expect(startingLayoutTemplate(outlineWith(5))).toBe("linear");
  });
});

describe("layoutOutline", () => {
  for (const template of LAYOUT_TEMPLATES) {
    for (const count of [5, 8, 12]) {
      it(`places ${count} ideas on ${template} without overlap and keeps boxes on the page`, () => {
        const outline = outlineWith(count, {
          links: [
            { from: "idea-1", to: "idea-2", label: "then" },
            { from: "idea-2", to: `idea-${count}`, label: "later" },
          ],
        });
        const layout = layoutOutline(outline, template);
        expect(layout.boxes).toHaveLength(count);
        expect(layout.boxes.map((box) => box.phrase)).toEqual(outline.ideas.map((idea) => idea.phrase));
        expect(layoutHasOverlap(layout)).toBe(false);
        expect(layout.boxes.every((box) => boxOnPage(box))).toBe(true);
        expect(boxOnPage(layout.titleBox)).toBe(true);
        if (template === "grid") {
          expect(layout.connectors).toHaveLength(2);
        } else {
          expect(layout.connectors.length).toBeGreaterThan(0);
        }
        for (const connector of layout.connectors) {
          expect(connectorAttachesToBoxes(layout, connector)).toBe(true);
        }
        expect(layout.boxes[count - 1]?.iconId).toBeNull();
      });
    }
  }

  it("returns the same layout for the same outline and template", () => {
    const outline = outlineWith(10, {
      structure: {
        primary: "sequence",
        secondary: null,
        reason: "A numbered list.",
        mapping: "Keep every item.",
        drawingHint: "Draw a numbered grid.",
      },
    });
    expect(layoutOutline(outline, "grid")).toEqual(layoutOutline(outline, "grid"));
  });

  it("keeps a 12-item numbered list in order on the grid", () => {
    const layout = layoutOutline(outlineWith(12), "grid");
    expect(layout.boxes.map((box) => box.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(layout.boxes[0]!.x).toBeLessThan(layout.boxes[1]!.x);
    expect(layout.boxes[3]!.y).toBeGreaterThan(layout.boxes[0]!.y);
  });

  it("uses structure flavours without leaving the page", () => {
    for (const primary of ["timeline", "journey", "growth", "decline", "cycle", "comparison"] as const) {
      const outline = outlineWith(primary === "timeline" ? 6 : 8, {
        structure: { primary, secondary: null, reason: "", mapping: "", drawingHint: "" },
      });
      const layout = layoutOutline(outline, startingLayoutTemplate(outline));
      expect(layoutHasOverlap(layout)).toBe(false);
      expect(layout.boxes.every((box) => boxOnPage(box))).toBe(true);
    }
  });
});
