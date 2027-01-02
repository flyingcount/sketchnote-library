/** Caps the browser can check before calling Azure Generate. No secrets live here. */

export const AZURE_CHAR_LIMIT = 80_000;

export function isAzureTextTooLong(text: string): boolean {
  return text.length > AZURE_CHAR_LIMIT;
}
