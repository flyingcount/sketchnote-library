/**
 * Clipboard helpers for Generate handoff. Safari 16 may refuse clipboard access,
 * especially in the Home Screen app, so callers must keep a manual-copy fallback.
 */

export const CLIPBOARD_BLOCKED_MESSAGE = "Could not copy automatically. Select the prompt and copy it yourself.";
export const NEW_TAB_BLOCKED_PREFIX = "Tap this link to open";

export interface ClipboardLike {
  writeText?(text: string): Promise<void>;
}

export interface CopyTextareaLike {
  value: string;
  style: { position: string; left: string; top: string; opacity: string };
  setAttribute(name: string, value: string): void;
  select(): void;
  setSelectionRange(start: number, end: number): void;
}

export interface CopyDocumentLike {
  body: { appendChild(node: CopyTextareaLike): void; removeChild(node: CopyTextareaLike): void };
  createElement(tag: "textarea"): CopyTextareaLike;
  execCommand?(command: string): boolean;
}

/** Copy text. Tries the Clipboard API first, then a selected textarea. */
export async function copyTextForHandoff(
  text: string,
  clipboard: ClipboardLike | undefined = typeof navigator === "undefined" ? undefined : navigator.clipboard,
  doc: CopyDocumentLike | undefined = typeof document === "undefined" ? undefined : (document as unknown as CopyDocumentLike),
): Promise<boolean> {
  if (!text) return false;
  if (clipboard?.writeText) {
    try {
      await clipboard.writeText(text);
      return true;
    } catch {
      // Safari 16 and some Home Screen apps refuse clipboard writes.
    }
  }
  if (!doc?.body || !doc.createElement) return false;
  try {
    const area = doc.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    area.style.top = "0";
    area.style.opacity = "0";
    doc.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, text.length);
    const ok = Boolean(doc.execCommand?.("copy"));
    doc.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export function newTabBlockedMessage(appName: string): string {
  return `${NEW_TAB_BLOCKED_PREFIX} ${appName}.`;
}
