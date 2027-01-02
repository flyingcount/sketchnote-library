/**
 * Split long Azure Generate sources into short parts, then label progress.
 * Chunking stays on paragraph or caption-time boundaries when it can.
 */

export const AZURE_CHUNK_CHAR_LIMIT = 12_000;
export const MAX_AZURE_CHUNKS = 5;
export const MAX_AZURE_JOB_INPUT_TOKENS = 20_000;

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function chunkProgressLabel(part: number, total: number): string {
  return `Asking Azure... chunk ${part} of ${total}`;
}

export const COMBINING_PARTS_LABEL = "Combining the parts into one outline…";

function splitLongPiece(piece: string, limit: number): string[] {
  if (piece.length <= limit) return [piece];
  const parts: string[] = [];
  let rest = piece;
  while (rest.length > limit) {
    let cut = rest.lastIndexOf(" ", limit);
    if (cut < Math.floor(limit * 0.6)) cut = limit;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts.filter(Boolean);
}

/** Split on blank lines, then caption timestamps, then spaces if a piece is still too long. */
export function splitAzureChunks(text: string, limit = AZURE_CHUNK_CHAR_LIMIT): string[] {
  const source = text.trim();
  if (!source) return [];
  if (source.length <= limit) return [source];

  const paragraphs = source.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
  const pieces: string[] = [];
  for (const paragraph of paragraphs) {
    if (paragraph.length <= limit) {
      pieces.push(paragraph);
      continue;
    }
    const timed = paragraph.split(/(?=\n?\d{1,2}:\d{2}(?::\d{2})?\s)/).map((part) => part.trim()).filter(Boolean);
    for (const part of timed) pieces.push(...splitLongPiece(part, limit));
  }

  const chunks: string[] = [];
  let current = "";
  for (const piece of pieces) {
    const next = current ? `${current}\n\n${piece}` : piece;
    if (next.length <= limit) {
      current = next;
      continue;
    }
    if (current) chunks.push(current);
    current = piece;
  }
  if (current) chunks.push(current);
  return chunks;
}

export function azureJobTooLarge(text: string): boolean {
  const chunks = splitAzureChunks(text);
  return chunks.length > MAX_AZURE_CHUNKS || estimateTokens(text) > MAX_AZURE_JOB_INPUT_TOKENS;
}
