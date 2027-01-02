/**
 * Export a one-page Generate layout as SVG, PNG, or PDF.
 * SVG keeps real text and embedded icon images. It never includes script.
 */

import type { SketchnoteLayout } from "./generate-layout";

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function layoutToSvg(layout: SketchnoteLayout, iconDataUrls: Record<string, string> = {}): string {
  const parts: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}">`,
    `<rect width="100%" height="100%" fill="#fffdf8"/>`,
  ];
  for (const guide of layout.guides) {
    if (guide.kind === "line") {
      parts.push(`<line x1="${guide.x1}" y1="${guide.y1}" x2="${guide.x2}" y2="${guide.y2}" stroke="#8a7f70" stroke-width="3"/>`);
    } else if (guide.kind === "ring") {
      parts.push(`<circle cx="${guide.cx}" cy="${guide.cy}" r="${guide.r}" fill="none" stroke="#8a7f70" stroke-width="3"/>`);
    } else if (guide.d) {
      parts.push(`<path d="${escapeXml(guide.d)}" fill="none" stroke="#c4b49a" stroke-width="4"/>`);
    }
  }
  for (const connector of layout.connectors) {
    parts.push(
      `<line x1="${connector.x1}" y1="${connector.y1}" x2="${connector.x2}" y2="${connector.y2}" stroke="#5f564a" stroke-width="2.4"/>`,
    );
    if (connector.label) {
      parts.push(
        `<text x="${(connector.x1 + connector.x2) / 2}" y="${(connector.y1 + connector.y2) / 2 - 6}" text-anchor="middle" font-size="16" fill="#5f564a">${escapeXml(connector.label)}</text>`,
      );
    }
  }
  parts.push(
    `<text x="${layout.titleBox.x + layout.titleBox.w / 2}" y="${layout.titleBox.y + 40}" text-anchor="middle" font-size="32" fill="#2b2620">${escapeXml(layout.title)}</text>`,
  );
  for (const box of layout.boxes) {
    parts.push(
      `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="12" fill="#fffdf8" stroke="#2b2620" stroke-width="2"/>`,
    );
    parts.push(`<text x="${box.x + 10}" y="${box.y + 22}" font-size="16" fill="#8a7f70">${box.number}</text>`);
    const icon = box.iconId ? iconDataUrls[box.iconId] : "";
    if (icon && icon.startsWith("data:image/")) {
      parts.push(`<image href="${escapeXml(icon)}" x="${box.x + 10}" y="${box.y + 30}" width="36" height="36"/>`);
    } else {
      parts.push(
        `<rect x="${box.x + 10}" y="${box.y + 30}" width="36" height="36" fill="none" stroke="#8a7f70" stroke-dasharray="4 3"/>`,
      );
    }
    parts.push(`<text x="${box.x + 54}" y="${box.y + 48}" font-size="18" fill="#2b2620">${escapeXml(box.phrase)}</text>`);
    if (box.detail) {
      parts.push(`<text x="${box.x + 10}" y="${box.y + box.h - 12}" font-size="13" fill="#5f564a">${escapeXml(box.detail.slice(0, 42))}</text>`);
    }
  }
  parts.push(`</svg>`);
  return parts.join("");
}

export function svgHasNoScript(svg: string): boolean {
  return !/<script/i.test(svg) && !/\son[a-z]+=/i.test(svg);
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not draw the layout."));
    image.src = url;
  });
}

export async function svgToPngBlob(svg: string, width: number, height: number): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const image = await loadImage(url);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not draw the layout.");
    ctx.fillStyle = "#fffdf8";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("Could not make the PNG.");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function pngToThumbnail(png: Blob): Promise<Blob | null> {
  const url = URL.createObjectURL(png);
  try {
    const image = await loadImage(url);
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 320 / image.width);
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function blobToJpegBytes(png: Blob, width: number, height: number): Promise<Uint8Array> {
  const url = URL.createObjectURL(png);
  try {
    const image = await loadImage(url);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not draw the layout.");
    ctx.fillStyle = "#fffdf8";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0, width, height);
    const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!jpeg) throw new Error("Could not make the PDF picture.");
    return new Uint8Array(await jpeg.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** One-page PDF that embeds a JPEG of the layout. */
export function jpegBytesToPdf(jpeg: Uint8Array, width: number, height: number): Blob {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let length = 0;
  const push = (text: string) => {
    const bytes = encoder.encode(text);
    chunks.push(bytes);
    length += bytes.length;
  };
  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    length += bytes.length;
  };
  const mark = () => offsets.push(length);
  push("%PDF-1.4\n");
  mark();
  push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  mark();
  push("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");
  mark();
  push(`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents 4 0 R /Resources << /XObject << /Im0 5 0 R >> >> >>\nendobj\n`);
  const content = `q ${width} 0 0 ${height} 0 0 cm /Im0 Do Q`;
  mark();
  push(`4 0 obj\n<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`);
  mark();
  push(`5 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`);
  pushBytes(jpeg);
  push("\nendstream\nendobj\n");
  const xref = length;
  push(`xref\n0 6\n0000000000 65535 f \n`);
  for (let i = 1; i <= 5; i++) push(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return new Blob([out], { type: "application/pdf" });
}

export async function layoutToPdfBlob(png: Blob, width: number, height: number): Promise<Blob> {
  return jpegBytesToPdf(await blobToJpegBytes(png, width, height), width, height);
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function iconDataUrls(icons: Array<{ id: string; blob: Blob }>): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const icon of icons) {
    const buffer = await icon.blob.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    out[icon.id] = `data:image/png;base64,${btoa(binary)}`;
  }
  return out;
}
