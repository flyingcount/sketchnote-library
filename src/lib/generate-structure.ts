/**
 * Small vocabulary of sketchnote structures. Generate asks Gemini or Copilot to
 * pick one primary type, and later layout phases can read the same field.
 */

export const STRUCTURE_TYPES = [
  "sequence",
  "timeline",
  "journey",
  "growth",
  "decline",
  "development",
  "cycle",
  "comparison",
  "cause_effect",
  "problem_solution",
  "analysis",
  "hierarchy",
  "abstraction",
  "deduction",
  "radial",
] as const;

export type StructureType = (typeof STRUCTURE_TYPES)[number];

export interface OutlineStructure {
  primary: StructureType;
  secondary: StructureType | null;
  reason: string;
  mapping: string;
  drawingHint: string;
}

export interface StructureInfo {
  type: StructureType;
  label: string;
  layout: string;
  drawingHint: string;
}

export const STRUCTURE_CATALOG: Record<StructureType, StructureInfo> = {
  sequence: {
    type: "sequence",
    label: "Sequence or steps",
    layout: "Numbered path",
    drawingHint: "Draw a numbered path from left to right, with one box for each step.",
  },
  timeline: {
    type: "timeline",
    label: "Timeline or time passing",
    layout: "Left-to-right timeline",
    drawingHint: "Draw a line across the page and put the ideas on it in time order.",
  },
  journey: {
    type: "journey",
    label: "Journey or progress",
    layout: "Road or path to a goal",
    drawingHint: "Draw a winding road from bottom-left to top-right with one milestone for each idea.",
  },
  growth: {
    type: "growth",
    label: "Growth or rise",
    layout: "Upward curve or staircase",
    drawingHint: "Draw a staircase or rising curve, with the later ideas higher on the page.",
  },
  decline: {
    type: "decline",
    label: "Decline",
    layout: "Downward curve",
    drawingHint: "Draw a downward curve from top-left to bottom-right, with one idea on each step down.",
  },
  development: {
    type: "development",
    label: "Development or evolution",
    layout: "Stages",
    drawingHint: "Draw three or four stage boxes that grow from a small start to a fuller end.",
  },
  cycle: {
    type: "cycle",
    label: "Cycle",
    layout: "Loop",
    drawingHint: "Draw a circle and place the ideas around it, with arrows showing the loop.",
  },
  comparison: {
    type: "comparison",
    label: "Comparison or contrast",
    layout: "Two columns, before and after",
    drawingHint: "Draw two columns, before on the left and after on the right, and put matching ideas side by side.",
  },
  cause_effect: {
    type: "cause_effect",
    label: "Cause and effect",
    layout: "Causes pointing to effects",
    drawingHint: "Put the causes on the left, the effects on the right, and draw arrows between them.",
  },
  problem_solution: {
    type: "problem_solution",
    label: "Problem to solution",
    layout: "Problem, then answer",
    drawingHint: "Put the problem at the top or left, then draw a path to the solution and the next steps.",
  },
  analysis: {
    type: "analysis",
    label: "Analysis or breakdown",
    layout: "Central idea with branches",
    drawingHint: "Write the main idea in the centre and draw branches out to each part.",
  },
  hierarchy: {
    type: "hierarchy",
    label: "Hierarchy or pyramid",
    layout: "Pyramid",
    drawingHint: "Draw a pyramid with the biggest idea at the top and the supporting ideas underneath.",
  },
  abstraction: {
    type: "abstraction",
    label: "Abstraction",
    layout: "Funnel up",
    drawingHint: "Put the concrete examples along the bottom and funnel them up to one general principle.",
  },
  deduction: {
    type: "deduction",
    label: "Deduction",
    layout: "Funnel down",
    drawingHint: "Put the general principle at the top and funnel down to the specific conclusions.",
  },
  radial: {
    type: "radial",
    label: "Radial hub and spoke",
    layout: "Hub and spoke",
    drawingHint: "Write the title in the centre and draw a spoke out to each key idea.",
  },
};

const SYNONYMS: Record<string, StructureType> = {
  sequence: "sequence",
  steps: "sequence",
  step: "sequence",
  numbered: "sequence",
  process: "sequence",
  procedure: "sequence",
  "numbered path": "sequence",
  timeline: "timeline",
  time: "timeline",
  "time passing": "timeline",
  chronology: "timeline",
  chronological: "timeline",
  history: "timeline",
  journey: "journey",
  progress: "journey",
  path: "journey",
  road: "journey",
  goal: "journey",
  growth: "growth",
  rise: "growth",
  rising: "growth",
  increase: "growth",
  upward: "growth",
  staircase: "growth",
  decline: "decline",
  fall: "decline",
  falling: "decline",
  decrease: "decline",
  downward: "decline",
  development: "development",
  evolution: "development",
  evolve: "development",
  stages: "development",
  stage: "development",
  cycle: "cycle",
  loop: "cycle",
  circular: "cycle",
  feedback: "cycle",
  comparison: "comparison",
  contrast: "comparison",
  versus: "comparison",
  vs: "comparison",
  "before and after": "comparison",
  "two columns": "comparison",
  cause_effect: "cause_effect",
  "cause and effect": "cause_effect",
  "cause-effect": "cause_effect",
  causation: "cause_effect",
  problem_solution: "problem_solution",
  "problem to solution": "problem_solution",
  "problem-solution": "problem_solution",
  solution: "problem_solution",
  analysis: "analysis",
  breakdown: "analysis",
  "mind map": "analysis",
  mindmap: "analysis",
  branches: "analysis",
  hierarchy: "hierarchy",
  pyramid: "hierarchy",
  levels: "hierarchy",
  abstraction: "abstraction",
  "funnel up": "abstraction",
  generalize: "abstraction",
  generalise: "abstraction",
  deduction: "deduction",
  "funnel down": "deduction",
  radial: "radial",
  hub: "radial",
  spoke: "radial",
  "hub and spoke": "radial",
  "hub-and-spoke": "radial",
  default: "radial",
};

function cleanKey(value: string): string {
  return value.trim().toLowerCase().replace(/[_/]+/g, " ").replace(/\s+/g, " ");
}

export function isStructureType(value: unknown): value is StructureType {
  return typeof value === "string" && (STRUCTURE_TYPES as readonly string[]).includes(value);
}

/** Map a model word onto the vocabulary. Unknown words return null. */
export function normalizeStructureType(value: unknown): StructureType | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const key = cleanKey(value);
  if (isStructureType(key.replace(/ /g, "_"))) return key.replace(/ /g, "_") as StructureType;
  return SYNONYMS[key] ?? SYNONYMS[key.replace(/ /g, "_")] ?? null;
}

function asTrimmed(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function defaultStructure(primary: StructureType, reason: string, mapping: string): OutlineStructure {
  const info = STRUCTURE_CATALOG[primary];
  return {
    primary,
    secondary: null,
    reason,
    mapping,
    drawingHint: info.drawingHint,
  };
}

/**
 * Read an optional structure from model JSON. Unknown types fall back to radial.
 * Missing structure stays missing so older outlines still parse.
 */
export function parseOutlineStructure(value: unknown): OutlineStructure | undefined {
  if (value == null) return undefined;
  if (typeof value === "string") {
    const primary = normalizeStructureType(value) ?? "radial";
    return defaultStructure(
      primary,
      primary === "radial" && !normalizeStructureType(value)
        ? "The answer named a structure the app does not know, so it uses a hub-and-spoke layout."
        : `This outline fits a ${STRUCTURE_CATALOG[primary].label.toLowerCase()} layout.`,
      "Place the key ideas in the order they appear.",
    );
  }
  if (!isRecord(value)) return undefined;
  const rawPrimary = value.primary ?? value.type ?? value.structure;
  const known = normalizeStructureType(rawPrimary);
  const primary = known ?? "radial";
  const secondaryRaw = normalizeStructureType(value.secondary);
  const secondary = secondaryRaw && secondaryRaw !== primary ? secondaryRaw : null;
  const info = STRUCTURE_CATALOG[primary];
  const unknownNote =
    rawPrimary && !known
      ? "The answer named a structure the app does not know, so it uses a hub-and-spoke layout."
      : "";
  return {
    primary,
    secondary,
    reason: asTrimmed(value.reason, 240) || unknownNote || `This outline fits a ${info.label.toLowerCase()} layout.`,
    mapping:
      asTrimmed(value.mapping ?? value.ideaMapping ?? value.map, 300) || "Place the key ideas in the order they appear.",
    drawingHint: asTrimmed(value.drawingHint ?? value.hint, 240) || info.drawingHint,
  };
}

export function structureForBulletFallback(numbered: boolean, ideaCount: number): OutlineStructure {
  if (numbered) {
    const compact = ideaCount >= 9;
    const structure = defaultStructure(
      "sequence",
      compact
        ? "The simpler summary is a numbered list, so a compact numbered grid fits on one page."
        : "The simpler summary is a numbered list, so a step-by-step path fits.",
      `Read the ${ideaCount} ideas in order, from 1 to ${ideaCount}.`,
    );
    if (compact) {
      structure.drawingHint = `Draw a compact numbered grid with ${ideaCount} short boxes, so the list fits on one paper page.`;
    }
    return structure;
  }
  if (ideaCount >= 9) {
    const structure = defaultStructure(
      "radial",
      "The simpler summary has many ideas, so a compact hub-and-spoke or grid layout fits on one page.",
      `Put the title in the centre and one of the ${ideaCount} ideas on each spoke.`,
    );
    structure.drawingHint = `Write the title in the centre and place the ${ideaCount} ideas around it in a compact grid.`;
    return structure;
  }
  return defaultStructure(
    "radial",
    "The simpler summary does not name a structure, so a hub-and-spoke layout is the safe default.",
    "Put the title in the centre and one idea on each spoke.",
  );
}

export function structurePromptList(): string {
  return STRUCTURE_TYPES.map((type) => {
    const info = STRUCTURE_CATALOG[type];
    return `- ${type}: ${info.label}. Layout: ${info.layout}.`;
  }).join("\n");
}
