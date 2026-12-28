/**
 * Renders a CheatSheetPage to a crisp, high-resolution PNG Blob on a white paper canvas
 * so iPad, phone, and desktop users can save or AirDrop printable cheat-sheets as images.
 */
import { sheetDimensionsMm, type CheatSheetOptions, type CheatSheetPage } from "./cheatsheet";

const MM_TO_PX_150_DPI = 150 / 25.4;

async function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Could not decode icon image."));
      img.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function drawTruncatedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
) {
  if (ctx.measureText(text).width <= maxWidth) {
    ctx.fillText(text, x, y);
    return;
  }
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(trimmed + "…").width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  ctx.fillText(trimmed + "…", x, y);
}

export async function renderCheatSheetPageToPng(
  page: CheatSheetPage,
  options: CheatSheetOptions,
): Promise<Blob> {
  const dims = sheetDimensionsMm(options.paperSize, options.orientation);
  const px = (mm: number) => Math.round(mm * MM_TO_PX_150_DPI);

  const canvas = document.createElement("canvas");
  canvas.width = px(dims.widthMm);
  canvas.height = px(dims.heightMm);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context is not available.");

  // Crisp white paper background.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const margin = px(dims.marginMm);
  const contentW = canvas.width - margin * 2;
  let y = margin;

  // Page 1 header
  if (page.pageNumber === 1 && (options.title.trim() || options.subtitle.trim())) {
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    if (options.title.trim()) {
      ctx.fillStyle = "#2b2620";
      ctx.font = `700 ${px(6.2)}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
      drawTruncatedText(ctx, options.title.trim(), margin, y, contentW);
      y += px(8.2);
    }
    if (options.subtitle.trim()) {
      ctx.fillStyle = "#5f564a";
      ctx.font = `400 ${px(3.5)}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
      drawTruncatedText(ctx, options.subtitle.trim(), margin, y, contentW);
      y += px(5.5);
    }
    ctx.strokeStyle = "#e2d7c3";
    ctx.lineWidth = Math.max(1, px(0.35));
    ctx.beginPath();
    ctx.moveTo(margin, y + px(1));
    ctx.lineTo(margin + contentW, y + px(1));
    ctx.stroke();
    y += px(4.5);
  }

  const colGap = px(3);
  const rowGap = px(3);
  const cols = options.columns;
  const cellW = (contentW - colGap * (cols - 1)) / cols;
  const iconBoxH = Math.min(px(34), Math.max(px(16), Math.round(cellW * 0.72)));
  const labelH = options.showLabels ? px(6.5) : 0;
  const tagsH = options.showTags ? px(4.5) : 0;
  const pad = px(2);
  const cellH = iconBoxH + labelH + tagsH + pad * 2;

  for (let s = 0; s < page.sections.length; s++) {
    const section = page.sections[s];
    if (s > 0) y += px(4.5);

    if (section.heading) {
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#8f3f1c";
      ctx.font = `600 ${px(3.8)}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
      ctx.fillText(section.heading.toUpperCase(), margin, y);
      y += px(6);
      ctx.strokeStyle = "#efe6d4";
      ctx.lineWidth = Math.max(1, px(0.3));
      ctx.beginPath();
      ctx.moveTo(margin, y);
      ctx.lineTo(margin + contentW, y);
      ctx.stroke();
      y += px(2.5);
    }

    const images = await Promise.all(
      section.icons.map((icon) => loadImageFromBlob(icon.blob).catch(() => null)),
    );

    const rows = Math.ceil(section.icons.length / cols);
    for (let i = 0; i < section.icons.length; i++) {
      const icon = section.icons[i];
      const img = images[i];
      const row = Math.floor(i / cols);
      const col = i % cols;
      const cellX = margin + col * (cellW + colGap);
      const cellY = y + row * (cellH + rowGap);

      if (options.showGridLines) {
        ctx.save();
        ctx.strokeStyle = "#d8cbb5";
        ctx.lineWidth = Math.max(1, px(0.25));
        ctx.setLineDash([px(1.2), px(1.2)]);
        ctx.strokeRect(cellX, cellY, cellW, cellH);
        ctx.restore();
      }

      if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
        const innerW = cellW - pad * 2;
        const innerH = iconBoxH - pad;
        const scale = Math.min(innerW / img.naturalWidth, innerH / img.naturalHeight);
        const drawW = img.naturalWidth * scale;
        const drawH = img.naturalHeight * scale;
        const drawX = cellX + (cellW - drawW) / 2;
        const drawY = cellY + pad + (innerH - drawH) / 2;
        ctx.drawImage(img, drawX, drawY, drawW, drawH);
      }

      let textY = cellY + pad + iconBoxH;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      if (options.showLabels) {
        ctx.fillStyle = "#2b2620";
        ctx.font = `600 ${px(3.2)}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
        drawTruncatedText(ctx, icon.label, cellX + cellW / 2, textY + px(0.8), cellW - pad * 2);
        textY += labelH;
      }
      if (options.showTags && icon.tags.length > 0) {
        ctx.fillStyle = "#8a7f70";
        ctx.font = `400 ${px(2.5)}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
        drawTruncatedText(ctx, icon.tags.slice(0, 3).join(" · "), cellX + cellW / 2, textY, cellW - pad * 2);
      }
    }

    y += rows * cellH + Math.max(0, rows - 1) * rowGap;
  }

  // Footer
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.fillStyle = "#8a7f70";
  ctx.font = `400 ${px(2.8)}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
  ctx.fillText(
    `Sketchnote Library · Page ${page.pageNumber} of ${page.totalPages}`,
    canvas.width / 2,
    canvas.height - px(5),
  );

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Could not encode cheat-sheet PNG."));
    }, "image/png");
  });
}
