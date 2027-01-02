/**
 * Clipboard helpers for Generate handoff. Safari 16 and Android Home Screen apps
 * often refuse a clipboard write after an await, or after a new tab takes focus.
 * Call these from the tap handler before any other async work.
 */

export const CLIPBOARD_BLOCKED_MESSAGE = "Could not copy automatically. Select the prompt and copy it yourself.";
export const NEW_TAB_BLOCKED_PREFIX = "Tap this link to open";
export const PASTE_INSTRUCTION = "In Gemini, press and hold the message box and tap Paste.";
export const COPIED_LABEL = "Copied ✓";

export interface ClipboardLike {
  writeText?(text: string): Promise<void>;
  write?(items: ClipboardItem[]): Promise<void>;
}

export interface CopyTextareaLike {
  value: string;
  style: {
    position: string;
    left: string;
    top: string;
    width?: string;
    height?: string;
    opacity: string;
    fontSize?: string;
  };
  setAttribute(name: string, value: string): void;
  focus?(): void;
  select(): void;
  setSelectionRange(start: number, end: number): void;
}

export interface CopyDocumentLike {
  body: { appendChild(node: CopyTextareaLike): void; removeChild(node: CopyTextareaLike): void };
  createElement(tag: "textarea"): CopyTextareaLike;
  execCommand?(command: string): boolean;
}

function defaultClipboard(): ClipboardLike | undefined {
  return typeof navigator === "undefined" ? undefined : navigator.clipboard;
}

function defaultDocument(): CopyDocumentLike | undefined {
  return typeof document === "undefined" ? undefined : (document as unknown as CopyDocumentLike);
}

/**
 * Copy with a selected textarea and execCommand. This must run synchronously
 * inside the tap handler so Safari 16 still treats it as a user gesture.
 */
export function copyTextSync(
  text: string,
  doc: CopyDocumentLike | undefined = defaultDocument(),
): boolean {
  if (!text || !doc?.body || !doc.createElement) return false;
  try {
    const area = doc.createElement("textarea");
    area.value = text;
    area.setAttribute("aria-hidden", "true");
    area.style.position = "fixed";
    area.style.top = "0";
    area.style.left = "0";
    area.style.width = "1px";
    area.style.height = "1px";
    area.style.opacity = "0.01";
    area.style.fontSize = "16px";
    doc.body.appendChild(area);
    if (typeof document !== "undefined" && doc === (document as unknown as CopyDocumentLike)) {
      document.getSelection()?.removeAllRanges();
    }
    area.focus?.();
    area.select();
    area.setSelectionRange(0, text.length);
    const ok = Boolean(doc.execCommand?.("copy"));
    doc.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

async function writeClipboardItem(text: string, clipboard: ClipboardLike | undefined): Promise<boolean> {
  if (!clipboard) return false;
  if (clipboard.write && typeof ClipboardItem !== "undefined") {
    try {
      const item = new ClipboardItem({
        "text/plain": Promise.resolve(new Blob([text], { type: "text/plain" })),
      });
      await clipboard.write([item]);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

const CLIPBOARD_WAIT_MS = 700;

function settleWithin(promise: Promise<boolean>, ms: number): Promise<"ok" | "failed" | "timeout"> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (value: "ok" | "failed" | "timeout") => {
      if (done) return;
      done = true;
      resolve(value);
    };
    const timer = setTimeout(() => finish("timeout"), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        finish(value ? "ok" : "failed");
      },
      () => {
        clearTimeout(timer);
        finish("failed");
      },
    );
  });
}

/**
 * Copy the text once during the tap. The on-page copy runs first. The async
 * clipboard write runs only when that copy fails, so Android cannot append the
 * same prompt twice. A hung clipboard promise must not freeze the Copy button.
 */
export async function copyTextDuringTap(
  text: string,
  clipboard: ClipboardLike | undefined = defaultClipboard(),
  doc: CopyDocumentLike | undefined = defaultDocument(),
): Promise<boolean> {
  if (!text) return false;
  if (copyTextSync(text, doc)) return true;
  if (clipboard?.writeText) {
    let writePromise: Promise<boolean> = Promise.resolve(false);
    try {
      writePromise = clipboard.writeText(text).then(() => true).catch(() => false);
    } catch {
      writePromise = Promise.resolve(false);
    }
    const writeResult = await settleWithin(writePromise, CLIPBOARD_WAIT_MS);
    if (writeResult === "ok") return true;
    // A timed-out write may still finish. Do not write the same text again.
    if (writeResult === "timeout") return false;
  }
  return settleWithin(writeClipboardItem(text, clipboard), CLIPBOARD_WAIT_MS).then((result) => result === "ok");
}

/** Copy text. Tries the tap-safe path used by Generate. */
export async function copyTextForHandoff(
  text: string,
  clipboard: ClipboardLike | undefined = defaultClipboard(),
  doc: CopyDocumentLike | undefined = defaultDocument(),
): Promise<boolean> {
  return copyTextDuringTap(text, clipboard, doc);
}

export function newTabBlockedMessage(appName: string): string {
  return `${NEW_TAB_BLOCKED_PREFIX} ${appName}.`;
}

export function pasteInstruction(appName: string): string {
  return `In ${appName}, press and hold the message box and tap Paste.`;
}
