"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { MAX_IDEAS, MIN_IDEAS, type GenerateOutline } from "@/lib/generate-outline";
import {
  LAYOUT_TEMPLATES,
  TEMPLATE_LABELS,
  startingLayoutTemplate,
  type LayoutTemplate,
} from "@/lib/generate-layout";
import {
  addIdea,
  addLink,
  createHistory,
  draftFromOutline,
  draftsMatch,
  layoutFromDraft,
  moveBox,
  pushHistory,
  redoHistory,
  removeIdea,
  removeLink,
  reorderIdea,
  resizeBox,
  setDraftTitle,
  setIdeaIcon,
  setIdeaText,
  setLinkLabel,
  switchDraftTemplate,
  undoHistory,
  type LayoutDraft,
  type LayoutHistory,
} from "@/lib/generate-layout-edit";
import type { SnippedIcon } from "@/lib/types";
import { PaperDraftView } from "./paper-draft-view";
import { downloadBlob, iconDataUrls, layoutToPdfBlob, layoutToSvg, pngToThumbnail, svgToPngBlob } from "@/lib/generate-export";
import { emitLibraryChange } from "@/lib/library-events";
import { getStore, newId } from "@/lib/storage";

const MIN_ZOOM = 0.6;
const MAX_ZOOM = 2.2;
const ZOOM_STEP = 0.2;

function wrapLines(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= maxChars) {
      current = next;
      continue;
    }
    if (current) lines.push(current);
    current = word;
    if (lines.length === maxLines - 1) break;
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines && words.join(" ").length > lines.join(" ").length) {
    const last = lines[maxLines - 1] ?? "";
    lines[maxLines - 1] = last.length > 3 ? `${last.slice(0, Math.max(1, last.length - 1))}…` : last;
  }
  return lines;
}

function useIconUrls(icons: SnippedIcon[]): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    const next: Record<string, string> = {};
    for (const icon of icons) next[icon.id] = URL.createObjectURL(icon.blob);
    // Object URLs are only available in the browser after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrls(next);
    return () => {
      for (const url of Object.values(next)) URL.revokeObjectURL(url);
    };
  }, [icons]);
  return urls;
}

function svgPoint(svg: SVGSVGElement, clientX: number, clientY: number): { x: number; y: number } | null {
  const ctm = svg.getScreenCTM();
  if (!ctm) return null;
  const point = svg.createSVGPoint();
  point.x = clientX;
  point.y = clientY;
  const mapped = point.matrixTransform(ctm.inverse());
  return { x: mapped.x, y: mapped.y };
}

export function GenerateLayoutPreview({
  outline,
  icons,
  savedDraft,
  onDraftChange,
}: {
  outline: GenerateOutline;
  icons: SnippedIcon[];
  savedDraft: LayoutDraft | null;
  onDraftChange: (draft: LayoutDraft) => void;
}) {
  const suggested = startingLayoutTemplate(outline);
  const generated = useMemo(() => draftFromOutline(outline, suggested), [outline, suggested]);
  const [history, setHistory] = useState<LayoutHistory>(() =>
    createHistory(savedDraft && savedDraft.ideas.length >= MIN_IDEAS ? savedDraft : generated),
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pendingTemplate, setPendingTemplate] = useState<LayoutTemplate | null>(null);
  const [editNote, setEditNote] = useState("");
  const [linkFrom, setLinkFrom] = useState(outline.ideas[0]?.id ?? "");
  const [linkTo, setLinkTo] = useState(outline.ideas[1]?.id ?? "");
  const [linkLabel, setLinkLabelText] = useState("");
  const pinchRef = useRef<{ distance: number; zoom: number } | null>(null);
  const dragRef = useRef<{
    ideaId: string;
    mode: "move" | "resize";
    startX: number;
    startY: number;
    origin: LayoutDraft;
  } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const textOriginRef = useRef<LayoutDraft | null>(null);
  const iconUrls = useIconUrls(icons);
  const draft = history.present;
  const layout = useMemo(() => layoutFromDraft(draft, outline), [draft, outline]);
  const dirty = !draftsMatch(draft, generated);
  const selected = draft.ideas.find((idea) => idea.id === selectedId) ?? null;
  const selectedBox = layout.boxes.find((box) => box.ideaId === selectedId) ?? null;

  const commit = (next: LayoutDraft) => {
    setHistory((current) => {
      const updated = pushHistory(current, next);
      onDraftChange(updated.present);
      return updated;
    });
  };

  const setClampedZoom = (value: number) => {
    setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 10) / 10)));
  };

  useEffect(() => {
    const onLeave = (event: BeforeUnloadEvent) => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [dirty]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        setHistory((current) => {
          const updated = event.shiftKey ? redoHistory(current) : undoHistory(current);
          onDraftChange(updated.present);
          return updated;
        });
        return;
      }
      if (!selectedId) return;
      const step = event.shiftKey ? 16 : 8;
      const delta =
        event.key === "ArrowLeft"
          ? { x: -step, y: 0 }
          : event.key === "ArrowRight"
            ? { x: step, y: 0 }
            : event.key === "ArrowUp"
              ? { x: 0, y: -step }
              : event.key === "ArrowDown"
                ? { x: 0, y: step }
                : null;
      if (!delta) return;
      event.preventDefault();
      commit(moveBox(draft, selectedId, delta.x, delta.y));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const requestTemplate = (template: LayoutTemplate) => {
    if (template === draft.template) return;
    if (draft.positionsCustom) {
      setPendingTemplate(template);
      return;
    }
    commit(switchDraftTemplate(draft, template, outline));
  };

  const onPointerDown = (event: React.PointerEvent<Element>, ideaId: string, mode: "move" | "resize") => {
    const svg = svgRef.current;
    if (!svg) return;
    const point = svgPoint(svg, event.clientX, event.clientY);
    if (!point) return;
    event.preventDefault();
    event.stopPropagation();
    svg.setPointerCapture(event.pointerId);
    setSelectedId(ideaId);
    dragRef.current = { ideaId, mode, startX: point.x, startY: point.y, origin: draft };
  };

  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    const svg = svgRef.current;
    if (!drag || !svg) return;
    const point = svgPoint(svg, event.clientX, event.clientY);
    if (!point) return;
    event.preventDefault();
    const dx = point.x - drag.startX;
    const dy = point.y - drag.startY;
    const next = drag.mode === "move" ? moveBox(drag.origin, drag.ideaId, dx, dy) : resizeBox(drag.origin, drag.ideaId, dx, dy);
    setHistory((current) => ({ ...current, present: next }));
  };

  const onPointerUp = () => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    setHistory((current) => {
      const updated = pushHistory({ ...current, present: drag.origin }, current.present);
      onDraftChange(updated.present);
      return updated;
    });
  };

  return (
    <section
      className="scroll-mt-60 rounded-2xl border border-line bg-card p-4 shadow-sm"
      data-testid="generate-layout"
      aria-label="Sketchnote layout"
    >
      <h2 className="text-lg font-semibold">One-page layout</h2>
      <p className="mt-1 text-sm text-ink-soft">
        Drag a box to move it. Tap a box, then edit the words or icon below. Switching template keeps your words.
        {outline.structure ? ` Suggested start: ${TEMPLATE_LABELS[suggested]}.` : ""}
      </p>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Layout templates">
        {LAYOUT_TEMPLATES.map((item) => (
          <button
            key={item}
            type="button"
            data-testid={`generate-template-${item}`}
            aria-pressed={draft.template === item}
            className={`tap rounded-xl px-4 font-semibold ${
              draft.template === item ? "bg-accent text-white" : "border border-line bg-paper"
            }`}
            onClick={() => requestTemplate(item)}
          >
            {TEMPLATE_LABELS[item]}
          </button>
        ))}
      </div>
      {pendingTemplate && (
        <div className="mt-3 rounded-xl border border-line bg-paper px-3 py-3" data-testid="generate-template-warning">
          <p className="text-sm">Switching template will rearrange the boxes. Your words, icons, and arrows stay.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              className="tap rounded-xl bg-accent px-4 font-semibold text-white"
              onClick={() => {
                commit(switchDraftTemplate(draft, pendingTemplate, outline));
                setPendingTemplate(null);
              }}
            >
              Switch template
            </button>
            <button type="button" className="tap rounded-xl border border-line px-4 font-semibold" onClick={() => setPendingTemplate(null)}>
              Keep this layout
            </button>
          </div>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" data-testid="generate-zoom-out" className="tap rounded-xl border border-line bg-white px-4 font-semibold" onClick={() => setClampedZoom(zoom - ZOOM_STEP)}>
          Zoom out
        </button>
        <button type="button" data-testid="generate-zoom-in" className="tap rounded-xl border border-line bg-white px-4 font-semibold" onClick={() => setClampedZoom(zoom + ZOOM_STEP)}>
          Zoom in
        </button>
        <button type="button" data-testid="generate-zoom-fit" className="tap rounded-xl border border-line bg-white px-4 font-semibold" onClick={() => setZoom(1)}>
          Fit page
        </button>
        <button
          type="button"
          data-testid="generate-undo"
          className="tap rounded-xl border border-line bg-white px-4 font-semibold"
          disabled={history.past.length === 0}
          onClick={() =>
            setHistory((current) => {
              const updated = undoHistory(current);
              onDraftChange(updated.present);
              return updated;
            })
          }
        >
          Undo
        </button>
        <button
          type="button"
          data-testid="generate-redo"
          className="tap rounded-xl border border-line bg-white px-4 font-semibold"
          disabled={history.future.length === 0}
          onClick={() =>
            setHistory((current) => {
              const updated = redoHistory(current);
              onDraftChange(updated.present);
              return updated;
            })
          }
        >
          Redo
        </button>
        <button
          type="button"
          data-testid="generate-reset-layout"
          className="tap rounded-xl border border-line bg-white px-4 font-semibold"
          onClick={() => {
            commit(draftFromOutline(outline, suggested));
            setSelectedId(null);
            setEditNote("Layout reset to the generated page.");
          }}
        >
          Reset to generated
        </button>
      </div>
      <div
        className="relative mt-3 overflow-auto rounded-xl border border-line bg-paper-deep p-2"
        data-testid="generate-layout-viewport"
        style={{ touchAction: "pan-x pan-y" }}
        onTouchStart={(event) => {
          if (event.touches.length === 2) {
            const dx = event.touches[0]!.clientX - event.touches[1]!.clientX;
            const dy = event.touches[0]!.clientY - event.touches[1]!.clientY;
            pinchRef.current = { distance: Math.hypot(dx, dy), zoom };
          }
        }}
        onTouchMove={(event) => {
          if (dragRef.current) {
            event.preventDefault();
            return;
          }
          if (event.touches.length === 2 && pinchRef.current) {
            event.preventDefault();
            const dx = event.touches[0]!.clientX - event.touches[1]!.clientX;
            const dy = event.touches[0]!.clientY - event.touches[1]!.clientY;
            const distance = Math.hypot(dx, dy);
            if (pinchRef.current.distance > 0) {
              setClampedZoom(pinchRef.current.zoom * (distance / pinchRef.current.distance));
            }
          }
        }}
        onTouchEnd={() => {
          pinchRef.current = null;
        }}
      >
        <div className="relative mx-auto origin-top" style={{ width: `${Math.round(layout.width * zoom)}px`, maxWidth: "100%" }}>
          <svg
            ref={svgRef}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            width="100%"
            role="img"
            aria-label={`${draft.title} ${TEMPLATE_LABELS[draft.template]} layout`}
            data-testid="generate-layout-svg"
            className="h-auto w-full bg-[#fffdf8] shadow-sm"
            style={{ fontFamily: '"Patrick Hand", "Bradley Hand", "Segoe Print", "Comic Sans MS", cursive', touchAction: "none" }}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            <rect x="0" y="0" width={layout.width} height={layout.height} fill="#fffdf8" />
            {layout.guides.map((guide, index) => {
              if (guide.kind === "line") {
                return <line key={`guide-${index}`} x1={guide.x1} y1={guide.y1} x2={guide.x2} y2={guide.y2} stroke="#8a7f70" strokeWidth="3" />;
              }
              if (guide.kind === "ring") {
                return <circle key={`guide-${index}`} cx={guide.cx} cy={guide.cy} r={guide.r} fill="none" stroke="#8a7f70" strokeWidth="3" />;
              }
              return <path key={`guide-${index}`} d={guide.d} fill="none" stroke="#c4b49a" strokeWidth="4" strokeLinecap="round" />;
            })}
            {layout.template === "radial" ? (
              <circle cx={layout.width / 2} cy={layout.height / 2 + 28} r="16" fill="#fffdf8" stroke="#2b2620" strokeWidth="2" />
            ) : null}
            {layout.connectors.map((connector) => (
              <g key={`${connector.from}-${connector.to}-${connector.label}`}>
                <line x1={connector.x1} y1={connector.y1} x2={connector.x2} y2={connector.y2} stroke="#5f564a" strokeWidth="2.4" markerEnd="url(#generate-arrow)" />
                {connector.label ? (
                  <text x={(connector.x1 + connector.x2) / 2} y={(connector.y1 + connector.y2) / 2 - 6} textAnchor="middle" fontSize="16" fill="#5f564a">
                    {connector.label}
                  </text>
                ) : null}
              </g>
            ))}
            <defs>
              <marker id="generate-arrow" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
                <path d="M0 0 L8 4 L0 8 Z" fill="#5f564a" />
              </marker>
            </defs>
            <text x={layout.titleBox.x + layout.titleBox.w / 2} y={layout.titleBox.y + 40} textAnchor="middle" fontSize="32" fill="#2b2620">
              {layout.title}
            </text>
            {layout.boxes.map((box) => {
              const iconUrl = box.iconId ? iconUrls[box.iconId] : undefined;
              const phraseLines = wrapLines(box.phrase, box.w > 200 ? 22 : 16, 2);
              const selectedBoxNow = box.ideaId === selectedId;
              return (
                <g
                  key={box.id}
                  data-testid={`generate-layout-box-${box.number}`}
                  onPointerDown={(event) => onPointerDown(event, box.ideaId, "move")}
                  style={{ cursor: "grab" }}
                >
                  <rect
                    x={box.x}
                    y={box.y}
                    width={box.w}
                    height={box.h}
                    rx="12"
                    fill="#fffdf8"
                    stroke={selectedBoxNow ? "#b4532a" : "#2b2620"}
                    strokeWidth={selectedBoxNow ? 3 : 2}
                  />
                  <text x={box.x + 10} y={box.y + 22} fontSize="16" fill="#8a7f70">
                    {box.number}
                  </text>
                  {iconUrl ? (
                    <image href={iconUrl} xlinkHref={iconUrl} x={box.x + 10} y={box.y + 30} width="36" height="36" />
                  ) : (
                    <g>
                      <rect x={box.x + 10} y={box.y + 30} width="36" height="36" fill="none" stroke="#8a7f70" strokeDasharray="4 3" />
                      <text x={box.x + 28} y={box.y + 52} textAnchor="middle" fontSize="10" fill="#8a7f70">
                        ?
                      </text>
                    </g>
                  )}
                  {phraseLines.map((line, lineIndex) => (
                    <text key={`${box.id}-phrase-${lineIndex}`} x={box.x + 54} y={box.y + 46 + lineIndex * 18} fontSize="18" fill="#2b2620">
                      {line}
                    </text>
                  ))}
                  {box.detail ? (
                    <text x={box.x + 10} y={box.y + box.h - 12} fontSize="13" fill="#5f564a">
                      {wrapLines(box.detail, box.w > 200 ? 28 : 18, 1)[0]}
                    </text>
                  ) : !iconUrl && box.iconHint ? (
                    <text x={box.x + 10} y={box.y + box.h - 12} fontSize="12" fill="#8a7f70">
                      {wrapLines(box.iconHint, 18, 1)[0]}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>
          {selectedBox && (
            <button
              type="button"
              data-testid="generate-resize-handle"
              aria-label="Resize selected box"
              className="absolute h-11 w-11 rounded-full border-2 border-accent bg-white"
              style={{
                left: `${((selectedBox.x + selectedBox.w) / layout.width) * 100}%`,
                top: `${((selectedBox.y + selectedBox.h) / layout.height) * 100}%`,
                transform: "translate(-50%, -50%)",
                touchAction: "none",
              }}
                onPointerDown={(event) => onPointerDown(event, selectedBox.ideaId, "resize")}
            />
          )}
        </div>
      </div>

      <div className="mt-4 space-y-3" data-testid="generate-layout-editor">
        <label className="block font-semibold" htmlFor="generate-layout-title">
          Title
        </label>
        <input
          id="generate-layout-title"
          data-testid="generate-layout-title"
          className="w-full rounded-xl border border-line bg-paper px-3 py-2 text-base"
          value={draft.title}
          onFocus={() => {
            textOriginRef.current = draft;
          }}
          onChange={(event) => {
            const next = setDraftTitle(draft, event.target.value);
            setHistory((current) => ({ ...current, present: next }));
            onDraftChange(next);
          }}
          onBlur={() => {
            const origin = textOriginRef.current;
            textOriginRef.current = null;
            if (!origin) return;
            setHistory((current) => {
              const updated = pushHistory({ ...current, present: origin }, current.present);
              onDraftChange(updated.present);
              return updated;
            });
          }}
        />
        {selected ? (
          <div className="rounded-xl border border-line bg-paper p-3">
            <p className="font-semibold">Selected idea</p>
            <label className="mt-2 block text-sm font-semibold" htmlFor="generate-layout-phrase">
              Phrase
            </label>
            <input
              id="generate-layout-phrase"
              data-testid="generate-layout-phrase"
              className="mt-1 w-full rounded-xl border border-line bg-white px-3 py-2 text-base"
              value={selected.phrase}
              onFocus={() => {
                textOriginRef.current = draft;
              }}
              onChange={(event) => {
                const next = setIdeaText(draft, selected.id, { phrase: event.target.value });
                setHistory((current) => ({ ...current, present: next }));
                onDraftChange(next);
              }}
              onBlur={() => {
                const origin = textOriginRef.current;
                textOriginRef.current = null;
                if (!origin) return;
                setHistory((current) => {
                  const updated = pushHistory({ ...current, present: origin }, current.present);
                  onDraftChange(updated.present);
                  return updated;
                });
              }}
            />
            <label className="mt-2 block text-sm font-semibold" htmlFor="generate-layout-detail">
              Detail
            </label>
            <textarea
              id="generate-layout-detail"
              data-testid="generate-layout-detail"
              className="mt-1 min-h-20 w-full rounded-xl border border-line bg-white px-3 py-2 text-base"
              value={selected.detail}
              onFocus={() => {
                textOriginRef.current = draft;
              }}
              onChange={(event) => {
                const next = setIdeaText(draft, selected.id, { detail: event.target.value });
                setHistory((current) => ({ ...current, present: next }));
                onDraftChange(next);
              }}
              onBlur={() => {
                const origin = textOriginRef.current;
                textOriginRef.current = null;
                if (!origin) return;
                setHistory((current) => {
                  const updated = pushHistory({ ...current, present: origin }, current.present);
                  onDraftChange(updated.present);
                  return updated;
                });
              }}
            />
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="tap rounded-xl border border-line bg-white px-4 font-semibold" onClick={() => commit(reorderIdea(draft, selected.id, -1))}>
                Move earlier
              </button>
              <button type="button" className="tap rounded-xl border border-line bg-white px-4 font-semibold" onClick={() => commit(reorderIdea(draft, selected.id, 1))}>
                Move later
              </button>
              <button
                type="button"
                data-testid="generate-remove-idea"
                className="tap rounded-xl border border-line bg-white px-4 font-semibold"
                onClick={() => {
                  const next = removeIdea(draft, selected.id);
                  if (!next) {
                    setEditNote(`Keep at least ${MIN_IDEAS} ideas.`);
                    return;
                  }
                  commit(next);
                  setSelectedId(null);
                }}
              >
                Remove idea
              </button>
              <button type="button" data-testid="generate-clear-icon" className="tap rounded-xl border border-line bg-white px-4 font-semibold" onClick={() => commit(setIdeaIcon(draft, selected.id, null))}>
                Clear icon
              </button>
            </div>
            <p className="mt-3 text-sm font-semibold">Swap icon</p>
            {icons.length === 0 ? (
              <p className="mt-1 text-sm text-ink-soft">The Icon Palette is empty. Snip an icon first, or leave the empty frame.</p>
            ) : (
              <div className="mt-2 flex max-h-40 flex-wrap gap-2 overflow-auto" data-testid="generate-icon-picker">
                {icons.map((icon) => (
                  <button
                    key={icon.id}
                    type="button"
                    className="tap rounded-xl border border-line bg-white px-3 text-sm font-semibold"
                    onClick={() => commit(setIdeaIcon(draft, selected.id, icon.id))}
                  >
                    {icon.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm text-ink-soft">Tap a box to edit its phrase, detail, or icon. On a computer, arrow keys nudge the selected box.</p>
        )}
        <button
          type="button"
          data-testid="generate-add-idea"
          className="tap rounded-xl border border-line bg-white px-4 font-semibold"
          onClick={() => {
            const next = addIdea(draft);
            if (!next) {
              setEditNote(`The most is ${MAX_IDEAS} ideas.`);
              return;
            }
            commit(next);
            setSelectedId(next.ideas[next.ideas.length - 1]?.id ?? null);
          }}
        >
          Add idea
        </button>
        <div>
          <p className="font-semibold">Arrows</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <select className="tap rounded-xl border border-line bg-white px-3" value={linkFrom} onChange={(event) => setLinkFrom(event.target.value)} aria-label="Arrow from">
              {draft.ideas.map((idea) => (
                <option key={idea.id} value={idea.id}>
                  {idea.phrase}
                </option>
              ))}
            </select>
            <select className="tap rounded-xl border border-line bg-white px-3" value={linkTo} onChange={(event) => setLinkTo(event.target.value)} aria-label="Arrow to">
              {draft.ideas.map((idea) => (
                <option key={idea.id} value={idea.id}>
                  {idea.phrase}
                </option>
              ))}
            </select>
            <input
              className="min-w-32 flex-1 rounded-xl border border-line bg-white px-3 py-2"
              value={linkLabel}
              onChange={(event) => setLinkLabelText(event.target.value)}
              placeholder="Arrow label"
              aria-label="Arrow label"
            />
            <button
              type="button"
              data-testid="generate-add-link"
              className="tap rounded-xl border border-line bg-white px-4 font-semibold"
              onClick={() => {
                const next = addLink(draft, linkFrom, linkTo, linkLabel);
                if (!next) {
                  setEditNote("Choose two different ideas for the arrow.");
                  return;
                }
                commit(next);
              }}
            >
              Add arrow
            </button>
          </div>
          <ul className="mt-2 space-y-2">
            {draft.links.map((link) => (
              <li key={`${link.from}-${link.to}`} className="flex flex-wrap items-center gap-2 text-sm">
                <span>
                  {draft.ideas.find((idea) => idea.id === link.from)?.phrase ?? link.from} →{" "}
                  {draft.ideas.find((idea) => idea.id === link.to)?.phrase ?? link.to}
                </span>
                <input
                  className="rounded-xl border border-line bg-white px-2 py-1"
                  value={link.label}
                  aria-label="Edit arrow label"
                  onChange={(event) => commit(setLinkLabel(draft, link.from, link.to, event.target.value))}
                />
                <button type="button" className="tap rounded-xl border border-line px-3 font-semibold" onClick={() => commit(removeLink(draft, link.from, link.to))}>
                  Remove arrow
                </button>
              </li>
            ))}
          </ul>
        </div>
        {editNote && (
          <p role="status" className="text-sm font-medium" data-testid="generate-layout-note">
            {editNote}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" data-testid="generate-download-png" className="tap rounded-xl border border-line bg-white px-4 font-semibold" onClick={() => void exportLayout("png")}>
            Download PNG
          </button>
          <button type="button" data-testid="generate-download-svg" className="tap rounded-xl border border-line bg-white px-4 font-semibold" onClick={() => void exportLayout("svg")}>
            Download SVG
          </button>
          <button type="button" data-testid="generate-download-pdf" className="tap rounded-xl border border-line bg-white px-4 font-semibold" onClick={() => void exportLayout("pdf")}>
            Download PDF
          </button>
          <button type="button" data-testid="generate-save-library" className="tap rounded-xl bg-accent px-4 font-semibold text-white" onClick={() => void saveToLibrary()}>
            Save to library
          </button>
          <PaperDraftView draft={draft} drawingHint={outline.structure?.drawingHint ?? ""} icons={icons} />
        </div>
      </div>
    </section>
  );

  async function renderedSvg(): Promise<string> {
    return layoutToSvg(layout, await iconDataUrls(icons));
  }

  async function exportLayout(kind: "png" | "svg" | "pdf") {
    try {
      const svg = await renderedSvg();
      const base = (draft.title || "sketchnote").replace(/[^\w\- ]+/g, "").trim() || "sketchnote";
      if (kind === "svg") {
        downloadBlob(new Blob([svg], { type: "image/svg+xml" }), `${base}.svg`);
      } else {
        const png = await svgToPngBlob(svg, layout.width, layout.height);
        if (kind === "png") downloadBlob(png, `${base}.png`);
        else downloadBlob(await layoutToPdfBlob(png, layout.width, layout.height), `${base}.pdf`);
      }
      setEditNote(kind === "svg" ? "SVG downloaded." : kind === "png" ? "PNG downloaded." : "PDF downloaded.");
    } catch (error) {
      setEditNote(error instanceof Error ? error.message : "Could not export the layout.");
    }
  }

  async function saveToLibrary() {
    try {
      const svg = await renderedSvg();
      const png = await svgToPngBlob(svg, layout.width, layout.height);
      const thumbnail = await pngToThumbnail(png);
      const title = draft.title.trim() || "Generated sketchnote";
      const note = await getStore().add({
        file: png,
        thumbnail,
        fileName: `${title}.png`,
        mimeType: "image/png",
        pageCount: 1,
        title,
        source: "Generated",
        tags: ["generated"],
      });
      const now = new Date().toISOString();
      await getStore().putGeneratedDraft({
        id: newId(),
        sketchnoteId: note.id,
        title,
        source: "Generated",
        layout: draft,
        createdAt: now,
        updatedAt: now,
      });
      emitLibraryChange("add");
      setEditNote("Saved to the library. The editable draft is kept on this device and syncs with OneDrive.");
    } catch (error) {
      setEditNote(error instanceof Error ? error.message : "Could not save the layout.");
    }
  }
}
