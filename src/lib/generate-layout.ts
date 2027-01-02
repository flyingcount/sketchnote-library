/**
 * Deterministic one-page sketchnote layouts for Generate (Phase 5E).
 * Same outline + same template always produces the same boxes and connectors.
 * Paul draws on paper from this preview; the app does not paint a picture.
 */

import type { GenerateOutline, OutlineIdea } from "./generate-outline";
import type { StructureType } from "./generate-structure";

export const LAYOUT_TEMPLATES = ["radial", "linear", "grid"] as const;
export type LayoutTemplate = (typeof LAYOUT_TEMPLATES)[number];

export const PAGE_WIDTH = 794;
export const PAGE_HEIGHT = 1123;
export const PAGE_MARGIN = 36;
export const OVERLAP_TOLERANCE = 2;

export const TEMPLATE_LABELS: Record<LayoutTemplate, string> = {
  radial: "Radial",
  linear: "Linear flow",
  grid: "Grid",
};

export interface LayoutRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LayoutBox extends LayoutRect {
  id: string;
  ideaId: string;
  phrase: string;
  detail: string;
  iconId: string | null;
  iconHint: string;
  number: number;
}

export interface LayoutConnector {
  from: string;
  to: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: string;
}

export interface LayoutGuide {
  kind: "path" | "line" | "ring";
  d?: string;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  cx?: number;
  cy?: number;
  r?: number;
}

export interface SketchnoteLayout {
  template: LayoutTemplate;
  structure: StructureType | null;
  width: number;
  height: number;
  title: string;
  titleBox: LayoutRect;
  boxes: LayoutBox[];
  connectors: LayoutConnector[];
  guides: LayoutGuide[];
}

export function isLayoutTemplate(value: unknown): value is LayoutTemplate {
  return typeof value === "string" && (LAYOUT_TEMPLATES as readonly string[]).includes(value);
}

/** Map a suggested structure onto one of the three templates. */
export function templateForStructure(primary: StructureType, ideaCount: number): LayoutTemplate {
  if (primary === "comparison") return "grid";
  if (primary === "sequence" && ideaCount >= 9) return "grid";
  if (
    primary === "radial" ||
    primary === "analysis" ||
    primary === "cycle" ||
    primary === "hierarchy" ||
    primary === "abstraction"
  ) {
    return "radial";
  }
  return "linear";
}

export function startingLayoutTemplate(outline: GenerateOutline): LayoutTemplate {
  if (outline.structure?.primary) return templateForStructure(outline.structure.primary, outline.ideas.length);
  if (outline.flow === "radial" || outline.flow === "grid") return outline.flow;
  return "linear";
}

export function rectsOverlap(a: LayoutRect, b: LayoutRect, tolerance = OVERLAP_TOLERANCE): boolean {
  return !(
    a.x + a.w <= b.x + tolerance ||
    b.x + b.w <= a.x + tolerance ||
    a.y + a.h <= b.y + tolerance ||
    b.y + b.h <= a.y + tolerance
  );
}

export function layoutHasOverlap(layout: SketchnoteLayout, tolerance = OVERLAP_TOLERANCE): boolean {
  const rects = [layout.titleBox, ...layout.boxes];
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      if (rectsOverlap(rects[i]!, rects[j]!, tolerance)) return true;
    }
  }
  return false;
}

export function boxOnPage(box: LayoutRect, width = PAGE_WIDTH, height = PAGE_HEIGHT, margin = 8): boolean {
  return box.x >= margin && box.y >= margin && box.x + box.w <= width - margin && box.y + box.h <= height - margin;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function boxSize(count: number, template: LayoutTemplate): { w: number; h: number } {
  if (template === "radial") {
    if (count >= 11) return { w: 128, h: 78 };
    if (count >= 9) return { w: 138, h: 84 };
    if (count >= 7) return { w: 150, h: 90 };
    return { w: 164, h: 96 };
  }
  if (template === "grid") {
    if (count >= 11) return { w: 220, h: 150 };
    if (count >= 9) return { w: 220, h: 168 };
    if (count >= 7) return { w: 230, h: 150 };
    return { w: 330, h: 150 };
  }
  if (count >= 11) return { w: 300, h: 118 };
  if (count >= 9) return { w: 310, h: 128 };
  return { w: 340, h: 112 };
}

function makeBox(idea: OutlineIdea, index: number, rect: LayoutRect): LayoutBox {
  return {
    id: `box-${idea.id}`,
    ideaId: idea.id,
    phrase: idea.phrase,
    detail: idea.detail,
    iconId: idea.iconId,
    iconHint: idea.iconHint,
    number: index + 1,
    ...rect,
  };
}

function edgePoint(box: LayoutRect, towardX: number, towardY: number): { x: number; y: number } {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const dx = towardX - cx;
  const dy = towardY - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const scaleX = dx === 0 ? Number.POSITIVE_INFINITY : box.w / 2 / Math.abs(dx);
  const scaleY = dy === 0 ? Number.POSITIVE_INFINITY : box.h / 2 / Math.abs(dy);
  const scale = Math.min(scaleX, scaleY);
  return { x: cx + dx * scale, y: cy + dy * scale };
}

function connectBoxes(from: LayoutBox, to: LayoutBox, label: string): LayoutConnector {
  const fromCenter = { x: from.x + from.w / 2, y: from.y + from.h / 2 };
  const toCenter = { x: to.x + to.w / 2, y: to.y + to.h / 2 };
  const start = edgePoint(from, toCenter.x, toCenter.y);
  const end = edgePoint(to, fromCenter.x, fromCenter.y);
  return { from: from.ideaId, to: to.ideaId, x1: start.x, y1: start.y, x2: end.x, y2: end.y, label };
}

export function connectorsFor(outline: GenerateOutline, boxes: LayoutBox[], template: LayoutTemplate): LayoutConnector[] {
  const byId = new Map(boxes.map((box) => [box.ideaId, box]));
  if (outline.links.length > 0) {
    return outline.links
      .map((link) => {
        const from = byId.get(link.from);
        const to = byId.get(link.to);
        if (!from || !to) return null;
        return connectBoxes(from, to, link.label);
      })
      .filter((item): item is LayoutConnector => Boolean(item));
  }
  if (template === "radial") {
    const hub = { x: PAGE_WIDTH / 2, y: PAGE_HEIGHT / 2 + 28 };
    return boxes.map((box) => {
      const start = edgePoint({ x: hub.x - 18, y: hub.y - 18, w: 36, h: 36 }, box.x + box.w / 2, box.y + box.h / 2);
      const end = edgePoint(box, hub.x, hub.y);
      return {
        from: "title",
        to: box.ideaId,
        x1: start.x,
        y1: start.y,
        x2: end.x,
        y2: end.y,
        label: "",
      };
    });
  }
  if (template === "grid") return [];
  const links: LayoutConnector[] = [];
  for (let i = 0; i < boxes.length - 1; i++) {
    links.push(connectBoxes(boxes[i]!, boxes[i + 1]!, ""));
  }
  return links;
}

function layoutGrid(outline: GenerateOutline): { titleBox: LayoutRect; boxes: LayoutBox[]; guides: LayoutGuide[] } {
  const count = outline.ideas.length;
  const comparison = outline.structure?.primary === "comparison";
  const columns = comparison ? 2 : count <= 6 ? 2 : 3;
  const size = boxSize(count, "grid");
  const titleBox = { x: PAGE_MARGIN, y: 28, w: PAGE_WIDTH - PAGE_MARGIN * 2, h: 64 };
  const top = 112;
  const gapX = 18;
  const gapY = 16;
  const gridW = columns * size.w + (columns - 1) * gapX;
  const startX = (PAGE_WIDTH - gridW) / 2;
  const startY = top;
  const boxes = outline.ideas.map((idea, index) => {
    const col = index % columns;
    const row = Math.floor(index / columns);
    return makeBox(idea, index, {
      x: startX + col * (size.w + gapX),
      y: startY + row * (size.h + gapY),
      w: size.w,
      h: size.h,
    });
  });
  return { titleBox, boxes, guides: [] };
}

function layoutLinear(outline: GenerateOutline): { titleBox: LayoutRect; boxes: LayoutBox[]; guides: LayoutGuide[] } {
  const count = outline.ideas.length;
  const structure = outline.structure?.primary ?? null;
  const size = boxSize(count, "linear");
  const titleBox = { x: PAGE_MARGIN, y: 28, w: PAGE_WIDTH - PAGE_MARGIN * 2, h: 64 };
  const top = 112;
  const bottom = PAGE_HEIGHT - PAGE_MARGIN;
  const boxes: LayoutBox[] = [];
  const guides: LayoutGuide[] = [];

  if ((structure === "growth" || structure === "decline") && count <= 8) {
    const boxW = Math.min(168, size.w * 0.55);
    const boxH = Math.min(size.h, 96);
    const usableX = PAGE_WIDTH - PAGE_MARGIN * 2 - boxW;
    const usableY = bottom - top - boxH;
    outline.ideas.forEach((idea, index) => {
      const t = count === 1 ? 0 : index / (count - 1);
      const rise = structure === "growth" ? 1 - t : t;
      const x = PAGE_MARGIN + t * usableX;
      const y = top + rise * usableY;
      boxes.push(makeBox(idea, index, { x, y, w: boxW, h: boxH }));
    });
    guides.push({
      kind: "path",
      d:
        structure === "growth"
          ? `M${PAGE_MARGIN + 20} ${bottom - 20} L${PAGE_WIDTH - PAGE_MARGIN - 20} ${top + 20}`
          : `M${PAGE_MARGIN + 20} ${top + 20} L${PAGE_WIDTH - PAGE_MARGIN - 20} ${bottom - 20}`,
    });
    return { titleBox, boxes, guides };
  }

  if (structure === "timeline" && count <= 8) {
    const yLine = (top + bottom) / 2;
    const slot = (PAGE_WIDTH - PAGE_MARGIN * 2) / count;
    const boxW = Math.min(size.w * 0.62, slot - 10);
    const boxH = Math.min(size.h, 100);
    outline.ideas.forEach((idea, index) => {
      const x = PAGE_MARGIN + index * slot + (slot - boxW) / 2;
      const above = index % 2 === 0;
      const y = above ? yLine - boxH - 22 : yLine + 22;
      boxes.push(makeBox(idea, index, { x, y, w: boxW, h: boxH }));
    });
    guides.push({ kind: "line", x1: PAGE_MARGIN, y1: yLine, x2: PAGE_WIDTH - PAGE_MARGIN, y2: yLine });
    return { titleBox, boxes, guides };
  }

  const columns = count >= 9 ? 2 : 1;
  const rows = Math.ceil(count / columns);
  const gapY = count >= 9 ? 12 : 14;
  const colW = columns === 1 ? size.w : Math.min(size.w, 320);
  const fittedH = Math.min(size.h, Math.floor((bottom - top - (rows - 1) * gapY) / rows));
  const totalH = rows * fittedH + (rows - 1) * gapY;
  const startY = top + Math.max(0, (bottom - top - totalH) / 2);
  const leftX = columns === 1 ? (PAGE_WIDTH - colW) / 2 : PAGE_MARGIN + 28;
  const rightX = PAGE_WIDTH - PAGE_MARGIN - 28 - colW;

  outline.ideas.forEach((idea, index) => {
    const col = columns === 1 ? 0 : index < rows ? 0 : 1;
    const rowInCol = columns === 1 ? index : index < rows ? index : index - rows;
    boxes.push(
      makeBox(idea, index, {
        x: col === 0 ? leftX : rightX,
        y: startY + rowInCol * (fittedH + gapY),
        w: colW,
        h: fittedH,
      }),
    );
  });

  if (structure === "journey" || structure === "sequence" || structure === "development") {
    const points = boxes.map((box) => `${box.x + box.w / 2},${box.y + box.h / 2}`).join(" ");
    guides.push({ kind: "path", d: `M${points.replace(/ /g, " L")}` });
  }
  return { titleBox, boxes, guides };
}

function layoutRadial(outline: GenerateOutline): { titleBox: LayoutRect; boxes: LayoutBox[]; guides: LayoutGuide[] } {
  const count = outline.ideas.length;
  const size = boxSize(count, "radial");
  const cx = PAGE_WIDTH / 2;
  const cy = PAGE_HEIGHT / 2 + 28;
  const titleBox = { x: PAGE_MARGIN, y: 28, w: PAGE_WIDTH - PAGE_MARGIN * 2, h: 64 };
  const radiusX = count >= 11 ? 292 : count >= 9 ? 280 : 268;
  const radiusY = count >= 11 ? 390 : count >= 9 ? 372 : 350;
  const boxes = outline.ideas.map((idea, index) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count;
    const x = clamp(cx + Math.cos(angle) * radiusX - size.w / 2, PAGE_MARGIN, PAGE_WIDTH - PAGE_MARGIN - size.w);
    const y = clamp(cy + Math.sin(angle) * radiusY - size.h / 2, 108, PAGE_HEIGHT - PAGE_MARGIN - size.h);
    return makeBox(idea, index, { x, y, w: size.w, h: size.h });
  });
  const guides: LayoutGuide[] =
    outline.structure?.primary === "cycle" ? [{ kind: "ring", cx, cy, r: Math.min(radiusX, radiusY) - 10 }] : [];
  return { titleBox, boxes, guides };
}

/** Place every idea on one A4 portrait page. */
export function layoutOutline(outline: GenerateOutline, template: LayoutTemplate): SketchnoteLayout {
  const placed = template === "grid" ? layoutGrid(outline) : template === "radial" ? layoutRadial(outline) : layoutLinear(outline);
  return {
    template,
    structure: outline.structure?.primary ?? null,
    width: PAGE_WIDTH,
    height: PAGE_HEIGHT,
    title: outline.title,
    titleBox: placed.titleBox,
    boxes: placed.boxes,
    connectors: connectorsFor(outline, placed.boxes, template),
    guides: placed.guides,
  };
}

/** Keep connectors attached after a box is moved or resized. */
export function layoutWithBoxes(layout: SketchnoteLayout, outline: GenerateOutline, boxes: LayoutBox[]): SketchnoteLayout {
  return {
    ...layout,
    title: outline.title,
    boxes,
    connectors: connectorsFor(outline, boxes, layout.template),
  };
}

export function connectorAttachesToBoxes(layout: SketchnoteLayout, connector: LayoutConnector, slack = 3): boolean {
  const fromBox =
    connector.from === "title"
      ? { x: PAGE_WIDTH / 2 - 18, y: PAGE_HEIGHT / 2 + 10, w: 36, h: 36 }
      : layout.boxes.find((box) => box.ideaId === connector.from);
  const toBox = layout.boxes.find((box) => box.ideaId === connector.to);
  if (!fromBox || !toBox) return false;
  const onEdge = (box: LayoutRect, x: number, y: number) =>
    x >= box.x - slack &&
    x <= box.x + box.w + slack &&
    y >= box.y - slack &&
    y <= box.y + box.h + slack &&
    (Math.abs(x - box.x) <= slack ||
      Math.abs(x - (box.x + box.w)) <= slack ||
      Math.abs(y - box.y) <= slack ||
      Math.abs(y - (box.y + box.h)) <= slack ||
      (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h));
  return onEdge(fromBox, connector.x1, connector.y1) && onEdge(toBox, connector.x2, connector.y2);
}
