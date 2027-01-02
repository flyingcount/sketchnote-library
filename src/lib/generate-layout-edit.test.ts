import { describe, expect, it } from "vitest";
import type { GenerateOutline } from "./generate-outline";
import {
  addIdea,
  createHistory,
  draftFromOutline,
  moveBox,
  pushHistory,
  redoHistory,
  removeIdea,
  setIdeaIcon,
  setIdeaText,
  switchDraftTemplate,
  undoHistory,
} from "./generate-layout-edit";

const outline: GenerateOutline = {
  title: "Paper first",
  sourceLabel: "",
  ideas: [1, 2, 3, 4, 5].map((n) => ({
    id: `idea-${n}`,
    phrase: `Idea ${n}`,
    detail: "",
    iconHint: "pencil",
    iconId: null,
  })),
  links: [],
  flow: "linear",
};

describe("layout edits", () => {
  it("moves a box, edits a phrase, swaps an icon, and undoes", () => {
    const start = draftFromOutline(outline, "linear");
    const moved = moveBox(start, "idea-1", 24, 16);
    expect(moved.boxes[0]?.x).toBe((start.boxes[0]?.x ?? 0) + 24);
    expect(moved.positionsCustom).toBe(true);
    const edited = setIdeaText(moved, "idea-1", { phrase: "Draw on paper" });
    expect(edited.ideas[0]?.phrase).toBe("Draw on paper");
    const swapped = setIdeaIcon(edited, "idea-1", "icon-9");
    expect(swapped.ideas[0]?.iconId).toBe("icon-9");
    let history = createHistory(start);
    history = pushHistory(history, swapped);
    history = undoHistory(history);
    expect(history.present.ideas[0]?.phrase).toBe("Idea 1");
    history = redoHistory(history);
    expect(history.present.ideas[0]?.iconId).toBe("icon-9");
  });

  it("keeps words when the template changes and respects the 5 to 12 idea limits", () => {
    const start = setIdeaText(draftFromOutline(outline, "linear"), "idea-2", { phrase: "Scan the page" });
    const switched = switchDraftTemplate(start, "grid", outline);
    expect(switched.template).toBe("grid");
    expect(switched.ideas[1]?.phrase).toBe("Scan the page");
    expect(switched.positionsCustom).toBe(false);
    expect(removeIdea(start, "idea-1")).toBeNull();
    let grown = start;
    for (let i = 0; i < 7; i++) grown = addIdea(grown) ?? grown;
    expect(grown.ideas).toHaveLength(12);
    expect(addIdea(grown)).toBeNull();
  });
});
