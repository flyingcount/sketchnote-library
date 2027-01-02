/** Caps the browser can check before calling Azure Generate. No secrets live here. */

export const AZURE_CHAR_LIMIT = 80_000;

export function isAzureTextTooLong(text: string): boolean {
  return text.length > AZURE_CHAR_LIMIT;
}

export {
  AZURE_CHUNK_CHAR_LIMIT,
  MAX_AZURE_CHUNKS,
  MAX_AZURE_JOB_INPUT_TOKENS,
  azureJobTooLarge,
  chunkProgressLabel,
  COMBINING_PARTS_LABEL,
  estimateTokens,
  splitAzureChunks,
} from "./generate-chunk";
