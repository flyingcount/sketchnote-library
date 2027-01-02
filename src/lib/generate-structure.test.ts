import { describe, expect, it } from "vitest";
import {
  STRUCTURE_TYPES,
  normalizeStructureType,
  parseOutlineStructure,
  structureForBulletFallback,
  structurePromptList,
} from "./generate-structure";

describe("normalizeStructureType", () => {
  it("accepts Paul's examples and common synonyms", () => {
    expect(normalizeStructureType("sequence")).toBe("sequence");
    expect(normalizeStructureType("time passing")).toBe("timeline");
    expect(normalizeStructureType("progress")).toBe("journey");
    expect(normalizeStructureType("growth")).toBe("growth");
    expect(normalizeStructureType("decline")).toBe("decline");
    expect(normalizeStructureType("development")).toBe("development");
    expect(normalizeStructureType("analysis")).toBe("analysis");
    expect(normalizeStructureType("abstraction")).toBe("abstraction");
    expect(normalizeStructureType("deduction")).toBe("deduction");
    expect(normalizeStructureType("mind map")).toBe("analysis");
    expect(normalizeStructureType("before and after")).toBe("comparison");
    expect(normalizeStructureType("hub and spoke")).toBe("radial");
  });

  it("returns null for an unknown type", () => {
    expect(normalizeStructureType("spiral galaxy")).toBeNull();
  });
});

describe("parseOutlineStructure", () => {
  it("keeps a known primary and optional secondary", () => {
    const parsed = parseOutlineStructure({
      primary: "journey",
      secondary: "timeline",
      reason: "The talk moves toward a goal.",
      mapping: "idea-1 is the start and idea-5 is the goal.",
      drawingHint: "Draw a winding road with 5 milestones.",
    });
    expect(parsed?.primary).toBe("journey");
    expect(parsed?.secondary).toBe("timeline");
    expect(parsed?.drawingHint).toMatch(/winding road/);
  });

  it("reads ideaMapping as the mapping field", () => {
    const parsed = parseOutlineStructure({
      primary: "analysis",
      ideaMapping: "Put the main idea in the centre.",
    });
    expect(parsed?.mapping).toBe("Put the main idea in the centre.");
  });

  it("falls back to radial when the type is unknown", () => {
    const parsed = parseOutlineStructure({ primary: "spiral galaxy" });
    expect(parsed?.primary).toBe("radial");
    expect(parsed?.reason).toMatch(/hub-and-spoke/);
    expect(parsed?.drawingHint).toMatch(/centre/);
  });

  it("leaves a missing structure missing", () => {
    expect(parseOutlineStructure(undefined)).toBeUndefined();
  });
});

describe("bullet fallback structure", () => {
  it("uses sequence for a numbered list and radial otherwise", () => {
    expect(structureForBulletFallback(true, 5).primary).toBe("sequence");
    expect(structureForBulletFallback(false, 5).primary).toBe("radial");
  });

  it("uses a compact numbered grid hint for a 10-item list", () => {
    const structure = structureForBulletFallback(true, 10);
    expect(structure.primary).toBe("sequence");
    expect(structure.drawingHint).toMatch(/numbered grid with 10/);
    expect(structure.mapping).toMatch(/1 to 10/);
  });
});

describe("prompt vocabulary", () => {
  it("lists every structure type", () => {
    const list = structurePromptList();
    for (const type of STRUCTURE_TYPES) expect(list).toContain(type);
  });
});
