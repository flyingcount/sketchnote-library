"use client";

import { Cloud, RefreshCw } from "lucide-react";
import { OneDriveDialog } from "./onedrive-dialog";
import { useAutoSyncContext } from "./auto-sync-provider";
import { emitLibraryChange, emitLibrarySyncComplete } from "@/lib/library-events";
import { queueImportedOcr } from "@/lib/imported-ocr";
import type { Sketchnote } from "@/lib/types";

function formatSyncTime(iso: string | null): string {
  if (!iso) return "Not synced yet";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Not synced yet";
  return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function statusLabel(status: string, lastSyncAt: string | null): { text: string; title: string } {
  switch (status) {
    case "syncing":
      return { text: "Syncing…", title: "Syncing with OneDrive" };
    case "done":
      return { text: "Synced", title: lastSyncAt ? `Last synced ${formatSyncTime(lastSyncAt)}` : "Synced" };
    case "offline":
      return { text: "Offline", title: "OneDrive sync will resume when you are back online" };
    case "needs-sign-in":
      return { text: "Sign in again", title: "OneDrive needs you to sign in again" };
    case "error":
      return { text: "Sync issue", title: "OneDrive sync had a problem. Open OneDrive for details." };
    case "idle":
      return {
        text: "",
        title: lastSyncAt ? `Last synced ${formatSyncTime(lastSyncAt)}` : "OneDrive connected",
      };
    default:
      return { text: "", title: "OneDrive" };
  }
}

export function OneDriveHeaderControls({ compact = false }: { compact?: boolean }) {
  const sync = useAutoSyncContext();
  const label = statusLabel(sync.status, sync.lastSyncAt);
  const showBadge = sync.status === "needs-sign-in" || sync.status === "error";

  return (
    <>
      <div className="flex items-center gap-1.5">
        {(sync.connected || sync.status === "needs-sign-in") && sync.status !== "disconnected" && (
          <span
            className="inline-flex max-w-[7.5rem] items-center gap-1 truncate text-xs text-[#f7f2e7]/90 sm:max-w-none"
            title={label.title}
            data-testid="onedrive-sync-status"
            data-status={sync.status}
          >
            {sync.status === "syncing" && <RefreshCw aria-hidden className="h-3.5 w-3.5 shrink-0 animate-spin" />}
            {label.text ? <span>{label.text}</span> : <span className="sr-only">{label.title}</span>}
          </span>
        )}
        <span className="sr-only" aria-live="polite">
          {sync.status === "syncing" ? "Syncing…" : label.text}
        </span>
        <button
          type="button"
          className="tap relative flex items-center gap-1.5 rounded-xl border border-header-soft bg-header-soft px-3 text-sm font-medium hover:bg-[#524a3f]"
          onClick={sync.openDialog}
          data-testid="onedrive-button"
          title={label.title}
        >
          <Cloud aria-hidden className="h-4 w-4" />
          {!compact && <span>OneDrive</span>}
          {(sync.connected || sync.status === "needs-sign-in") && (
            <span
              className={`h-2 w-2 rounded-full ${
                sync.status === "needs-sign-in" || sync.status === "error" ? "bg-amber-300" : "bg-emerald-400"
              }`}
              aria-label={sync.status === "needs-sign-in" ? "Sign in again" : "Connected"}
              data-testid="onedrive-connected-dot"
            />
          )}
          {showBadge && (
            <span
              className="absolute -right-1 -top-1 rounded-full bg-amber-300 px-1.5 text-[10px] font-semibold leading-4 text-amber-950"
              data-testid="onedrive-status-badge"
            >
              {sync.status === "needs-sign-in" ? "Sign in again" : "Sync issue"}
            </span>
          )}
        </button>
      </div>

      {sync.dialogOpen && (
        <OneDriveDialog
          onClose={sync.closeDialog}
          onConnectionChange={() => sync.refreshConnection()}
          onSyncComplete={async () => undefined}
          onImportComplete={async (addedNotes: Sketchnote[]) => {
            if (addedNotes.length === 0) return;
            emitLibraryChange("import");
            emitLibrarySyncComplete({
              importedNoteIds: addedNotes.map((note) => note.id),
              pulled: true,
            });
            void queueImportedOcr(addedNotes).then(() => {
              emitLibraryChange("ocr");
              emitLibrarySyncComplete({ importedNoteIds: [], pulled: true });
            });
          }}
        />
      )}
    </>
  );
}
