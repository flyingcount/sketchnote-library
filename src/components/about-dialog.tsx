"use client";

import { useCallback, useEffect, useId, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Info } from "lucide-react";
import { formatBuildDateTime, runningBuildInfo } from "@/lib/build-info";
import { checkForAppUpdates } from "@/lib/update-check";

/** Backup menu and other chrome can ask the section-nav About button to open. */
export const OPEN_ABOUT_EVENT = "sketchnote-library:open-about";

export function requestAboutDialog(): void {
  window.dispatchEvent(new Event(OPEN_ABOUT_EVENT));
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !el.hasAttribute("disabled") && el.tabIndex !== -1,
  );
}

/** Version, build stamp, and the Check for updates control shown in the About dialog. */
export function AboutDetails() {
  const info = runningBuildInfo();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const onCheck = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await checkForAppUpdates();
      if (result.status === "latest" || result.status === "offline" || result.status === "error") {
        setMessage(result.message);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="about-details">
      <p className="text-sm text-ink-soft">See which version this device is running, and check for a newer copy.</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-ink-soft">App</dt>
        <dd className="font-medium">{info.name}</dd>
        <dt className="text-ink-soft">Version</dt>
        <dd className="font-medium" data-testid="about-version">
          {info.version}
        </dd>
        <dt className="text-ink-soft">Built</dt>
        <dd className="font-medium" data-testid="about-built">
          {formatBuildDateTime(info.builtAt)}
        </dd>
        <dt className="text-ink-soft">Commit</dt>
        <dd className="font-mono text-sm font-medium" data-testid="about-commit">
          {info.commit}
        </dd>
      </dl>
      <button
        type="button"
        className="tap rounded-xl border border-line bg-paper px-4 text-sm font-medium hover:bg-paper-deep disabled:opacity-60"
        disabled={busy}
        onClick={() => void onCheck()}
      >
        {busy ? "Checking…" : "Check for updates"}
      </button>
      {message ? (
        <p role="status" className="text-sm text-ink-soft" data-testid="about-update-message">
          {message}
        </p>
      ) : null}
    </div>
  );
}

/** Nav-style About button. Opens the version dialog used on Library, Palette, Cheat-sheets, and Practice. */
export function AboutButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_ABOUT_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_ABOUT_EVENT, onOpen);
  }, []);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-testid="about-button"
        aria-haspopup="dialog"
        aria-expanded={open}
        className={className}
        onClick={() => setOpen(true)}
      >
        <Info aria-hidden className="h-4 w-4 shrink-0" />
        <span>About</span>
      </button>
      {open ? <AboutDialog triggerRef={triggerRef} onClose={close} /> : null}
    </>
  );
}

function AboutDialog({
  triggerRef,
  onClose,
}: {
  triggerRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : triggerRef.current;
    closeRef.current?.focus();

    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const items = focusableElements(dialogRef.current);
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }

    window.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, [onClose, triggerRef]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        data-testid="about-dialog"
        className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-line bg-card text-ink shadow-2xl pb-[env(safe-area-inset-bottom)] sm:rounded-2xl sm:pb-0"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
          <h2 id={titleId} className="flex items-center gap-2 text-lg font-semibold">
            <Info aria-hidden className="h-5 w-5 text-accent" />
            About
          </h2>
          <button
            ref={closeRef}
            type="button"
            className="tap rounded-xl border border-line px-3 text-sm font-medium hover:bg-paper-deep"
            onClick={onClose}
          >
            Close
          </button>
        </div>
        <div id={descriptionId} className="overflow-y-auto px-4 py-4 pb-6">
          <AboutDetails />
        </div>
      </div>
    </div>,
    document.body,
  );
}
