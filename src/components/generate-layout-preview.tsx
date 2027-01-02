"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { GenerateOutline } from "@/lib/generate-outline";
import {
  LAYOUT_TEMPLATES,
  TEMPLATE_LABELS,
  layoutOutline,
  startingLayoutTemplate,
  type LayoutTemplate,
} from "@/lib/generate-layout";
import type { SnippedIcon } from "@/lib/types";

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

export function GenerateLayoutPreview({
  outline,
  icons,
}: {
  outline: GenerateOutline;
  icons: SnippedIcon[];
}) {
  const suggested = startingLayoutTemplate(outline);
  const [template, setTemplate] = useState<LayoutTemplate>(suggested);
  const [zoom, setZoom] = useState(1);
  const pinchRef = useRef<{ distance: number; zoom: number } | null>(null);
  const iconUrls = useIconUrls(icons);
  const layout = useMemo(() => layoutOutline(outline, template), [outline, template]);

  const setClampedZoom = (value: number) => {
    setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 10) / 10)));
  };

  return (
    <section
      className="scroll-mt-60 rounded-2xl border border-line bg-card p-4 shadow-sm"
      data-testid="generate-layout"
      aria-label="Sketchnote layout"
    >
      <h2 className="text-lg font-semibold">One-page layout</h2>
      <p className="mt-1 text-sm text-ink-soft">
        This is a paper-page preview. Switch templates without asking Gemini, Copilot, or Azure again.
        {outline.structure ? ` Suggested start: ${TEMPLATE_LABELS[suggested]}.` : ""}
      </p>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Layout templates">
        {LAYOUT_TEMPLATES.map((item) => (
          <button
            key={item}
            type="button"
            data-testid={`generate-template-${item}`}
            aria-pressed={template === item}
            className={`tap rounded-xl px-4 font-semibold ${
              template === item ? "bg-accent text-white" : "border border-line bg-paper"
            }`}
            onClick={() => setTemplate(item)}
          >
            {TEMPLATE_LABELS[item]}
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="generate-zoom-out"
          className="tap rounded-xl border border-line bg-white px-4 font-semibold"
          onClick={() => setClampedZoom(zoom - ZOOM_STEP)}
        >
          Zoom out
        </button>
        <button
          type="button"
          data-testid="generate-zoom-in"
          className="tap rounded-xl border border-line bg-white px-4 font-semibold"
          onClick={() => setClampedZoom(zoom + ZOOM_STEP)}
        >
          Zoom in
        </button>
        <button
          type="button"
          data-testid="generate-zoom-fit"
          className="tap rounded-xl border border-line bg-white px-4 font-semibold"
          onClick={() => setZoom(1)}
        >
          Fit page
        </button>
      </div>
      <div
        className="mt-3 overflow-auto rounded-xl border border-line bg-paper-deep p-2"
        data-testid="generate-layout-viewport"
        onTouchStart={(event) => {
          if (event.touches.length === 2) {
            const dx = event.touches[0]!.clientX - event.touches[1]!.clientX;
            const dy = event.touches[0]!.clientY - event.touches[1]!.clientY;
            pinchRef.current = { distance: Math.hypot(dx, dy), zoom };
          }
        }}
        onTouchMove={(event) => {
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
        <div
          className="mx-auto origin-top"
          style={{ width: `${Math.round(layout.width * zoom)}px`, maxWidth: "100%" }}
        >
          <svg
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            width="100%"
            role="img"
            aria-label={`${outline.title} ${TEMPLATE_LABELS[template]} layout`}
            data-testid="generate-layout-svg"
            className="h-auto w-full bg-[#fffdf8] shadow-sm"
            style={{ fontFamily: '"Patrick Hand", "Bradley Hand", "Segoe Print", "Comic Sans MS", cursive' }}
          >
            <rect x="0" y="0" width={layout.width} height={layout.height} fill="#fffdf8" />
            {layout.guides.map((guide, index) => {
              if (guide.kind === "line") {
                return (
                  <line
                    key={`guide-${index}`}
                    x1={guide.x1}
                    y1={guide.y1}
                    x2={guide.x2}
                    y2={guide.y2}
                    stroke="#8a7f70"
                    strokeWidth="3"
                  />
                );
              }
              if (guide.kind === "ring") {
                return (
                  <circle
                    key={`guide-${index}`}
                    cx={guide.cx}
                    cy={guide.cy}
                    r={guide.r}
                    fill="none"
                    stroke="#8a7f70"
                    strokeWidth="3"
                  />
                );
              }
              return (
                <path
                  key={`guide-${index}`}
                  d={guide.d}
                  fill="none"
                  stroke="#c4b49a"
                  strokeWidth="4"
                  strokeLinecap="round"
                />
              );
            })}
            {layout.template === "radial" ? (
              <circle cx={layout.width / 2} cy={layout.height / 2 + 28} r="16" fill="#fffdf8" stroke="#2b2620" strokeWidth="2" />
            ) : null}
            {layout.connectors.map((connector) => (
              <g key={`${connector.from}-${connector.to}-${connector.label}`}>
                <line
                  x1={connector.x1}
                  y1={connector.y1}
                  x2={connector.x2}
                  y2={connector.y2}
                  stroke="#5f564a"
                  strokeWidth="2.4"
                  markerEnd="url(#generate-arrow)"
                />
                {connector.label ? (
                  <text
                    x={(connector.x1 + connector.x2) / 2}
                    y={(connector.y1 + connector.y2) / 2 - 6}
                    textAnchor="middle"
                    fontSize="16"
                    fill="#5f564a"
                  >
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
            <text
              x={layout.titleBox.x + layout.titleBox.w / 2}
              y={layout.titleBox.y + 40}
              textAnchor="middle"
              fontSize="32"
              fill="#2b2620"
            >
              {layout.title}
            </text>
            {layout.boxes.map((box) => {
              const iconUrl = box.iconId ? iconUrls[box.iconId] : undefined;
              const phraseLines = wrapLines(box.phrase, box.w > 200 ? 22 : 16, 2);
              return (
                <g key={box.id} data-testid={`generate-layout-box-${box.number}`}>
                  <rect
                    x={box.x}
                    y={box.y}
                    width={box.w}
                    height={box.h}
                    rx="12"
                    fill="#fffdf8"
                    stroke="#2b2620"
                    strokeWidth="2"
                  />
                  <text x={box.x + 10} y={box.y + 22} fontSize="16" fill="#8a7f70">
                    {box.number}
                  </text>
                  {iconUrl ? (
                    <image href={iconUrl} xlinkHref={iconUrl} x={box.x + 10} y={box.y + 30} width="36" height="36" />
                  ) : (
                    <g>
                      <rect
                        x={box.x + 10}
                        y={box.y + 30}
                        width="36"
                        height="36"
                        fill="none"
                        stroke="#8a7f70"
                        strokeDasharray="4 3"
                      />
                      <text x={box.x + 28} y={box.y + 52} textAnchor="middle" fontSize="10" fill="#8a7f70">
                        ?
                      </text>
                    </g>
                  )}
                  {phraseLines.map((line, lineIndex) => (
                    <text
                      key={`${box.id}-phrase-${lineIndex}`}
                      x={box.x + 54}
                      y={box.y + 46 + lineIndex * 18}
                      fontSize="18"
                      fill="#2b2620"
                    >
                      {line}
                    </text>
                  ))}
                  {!iconUrl && box.iconHint ? (
                    <text x={box.x + 10} y={box.y + box.h - 12} fontSize="12" fill="#8a7f70">
                      {wrapLines(box.iconHint, 18, 1)[0]}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </section>
  );
}
