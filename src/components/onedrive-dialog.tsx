"use client";

import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Cloud,
  CloudOff,
  FileText,
  Folder,
  FolderOpen,
  ImageIcon,
  LogOut,
  RefreshCw,
  Settings,
  X,
} from "lucide-react";
import { formatBytes } from "@/lib/library";
import {
  SIGN_IN_AGAIN_MESSAGE,
  clearStaleOneDriveAuth,
  disconnectOneDrive,
  getEnvClientId,
  getOneDriveAuthStatus,
  getValidAccessToken,
  interactiveSignInPrompt,
  prepareOneDriveLogin,
  readNeedsOneDriveSignIn,
  readOneDriveConfig,
  readOneDriveSession,
  resolveClientId,
  sanitizeSyncFolderName,
  writeOneDriveConfig,
  writeOneDriveSession,
  type OneDriveAuthStatus,
  type OneDriveConfig,
  type OneDriveSession,
} from "@/lib/onedrive-auth";
import {
  downloadItemBlob,
  getProfile,
  isSupportedSketchnoteName,
  listFolderChildren,
  type OneDriveItem,
} from "@/lib/onedrive-graph";
import {
  formatSyncSummary,
  validateDownloadedBytes,
  type OneDriveSyncSummary,
} from "@/lib/onedrive-sync";
import { prepareUpload } from "@/lib/pdf";
import { skippedPdfMessage } from "@/lib/pdf-errors";
import { getStore } from "@/lib/storage";
import type { Sketchnote } from "@/lib/types";
import { useOptionalAutoSyncContext } from "./auto-sync-provider";
import { isAutoSyncEnabled } from "@/lib/auto-sync";

interface Breadcrumb {
  id: string;
  name: string;
}

export interface OneDriveDialogProps {
  onClose: () => void;
  onSyncComplete: (summary: OneDriveSyncSummary) => Promise<void> | void;
  onImportComplete: (addedNotes: Sketchnote[], problems: string[]) => Promise<void> | void;
  onConnectionChange: (connected: boolean) => void;
}

function formatSyncTime(iso: string | null): string {
  if (!iso) return "Not synced yet";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Not synced yet";
  return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function OneDriveDialog({
  onClose,
  onSyncComplete,
  onImportComplete,
  onConnectionChange,
}: OneDriveDialogProps) {
  const envClientId = getEnvClientId();
  const autoSync = useOptionalAutoSyncContext();
  const [config, setConfig] = useState<OneDriveConfig>(() => readOneDriveConfig());
  const [session, setSession] = useState<OneDriveSession | null>(() => {
    if (getOneDriveAuthStatus() === "needs-sign-in") clearStaleOneDriveAuth();
    return getOneDriveAuthStatus() === "connected" ? readOneDriveSession() : null;
  });
  const [authStatus, setAuthStatus] = useState<OneDriveAuthStatus>(() => getOneDriveAuthStatus());
  const [needsSignInAccount, setNeedsSignInAccount] = useState(() => readNeedsOneDriveSignIn()?.account);
  const [clientIdDraft, setClientIdDraft] = useState(() => config.customClientId);
  const [showClientIdForm, setShowClientIdForm] = useState(false);
  const [folderDraft, setFolderDraft] = useState(() => config.syncFolder);
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));

  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [summaryText, setSummaryText] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [errorText, setErrorText] = useState<string | null>(null);

  // "Add from OneDrive…" folder browser state.
  const [pickerOpen, setPickerOpen] = useState(false);
  const [breadcrumbs, setBreadcrumbs] = useState<Breadcrumb[]>([{ id: "root", name: "OneDrive" }]);
  const [folderItems, setFolderItems] = useState<OneDriveItem[]>([]);
  const [loadingFolder, setLoadingFolder] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [importProgress, setImportProgress] = useState<string | null>(null);

  const activeClientId = resolveClientId(undefined, envClientId);
  const needsSignIn = authStatus === "needs-sign-in" || autoSync?.status === "needs-sign-in";
  const connected = !needsSignIn && authStatus === "connected" && session !== null;
  const signInAccount = needsSignInAccount ?? readNeedsOneDriveSignIn()?.account ?? session?.account;

  const refreshAuthState = () => {
    const nextStatus = getOneDriveAuthStatus();
    setAuthStatus(nextStatus);
    setSession(nextStatus === "connected" ? readOneDriveSession() : null);
    setNeedsSignInAccount(readNeedsOneDriveSignIn()?.account);
  };

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  // If signed in without cached account profile, fetch it once when online.
  useEffect(() => {
    if (!session || session.account || !online || needsSignIn) return;
    let active = true;
    getValidAccessToken()
      .then((token) => getProfile(token))
      .then((account) => {
        if (!active) return;
        const latest = readOneDriveSession();
        if (!latest) return;
        const updated: OneDriveSession = { ...latest, account };
        writeOneDriveSession(updated);
        setSession(updated);
      })
      .catch(() => {
        refreshAuthState();
      });
    return () => {
      active = false;
    };
  }, [session, online, needsSignIn]);

  const saveClientId = () => {
    const saved = writeOneDriveConfig({ customClientId: clientIdDraft.trim() });
    setConfig(saved);
    setClientIdDraft(saved.customClientId);
    setShowClientIdForm(false);
    setErrorText(null);
  };

  const commitSyncFolder = () => {
    const clean = sanitizeSyncFolderName(folderDraft);
    const saved = writeOneDriveConfig({ syncFolder: clean });
    setConfig(saved);
    setFolderDraft(saved.syncFolder);
    return saved.syncFolder;
  };

  const handleConnect = async () => {
    if (!online) return;
    setErrorText(null);
    commitSyncFolder();
    try {
      const url = await prepareOneDriveLogin({
        clientId: activeClientId,
        prompt: needsSignIn ? interactiveSignInPrompt() : "select_account",
        loginHint: signInAccount?.email || session?.account?.email,
      });
      window.location.assign(url);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : "Could not start OneDrive sign-in.");
    }
  };

  const handleDisconnect = () => {
    disconnectOneDrive();
    setSession(null);
    setAuthStatus("disconnected");
    setNeedsSignInAccount(undefined);
    setPickerOpen(false);
    setSummaryText(null);
    setWarnings([]);
    setErrorText(null);
    onConnectionChange(false);
  };

  const handleSyncNow = async () => {
    if (!online || busy) return;
    commitSyncFolder();
    setBusy(true);
    setErrorText(null);
    setSummaryText(null);
    setWarnings([]);
    setStatusText("Connecting to OneDrive…");
    try {
      if (!autoSync) {
        throw new Error("OneDrive sync is not ready yet.");
      }
      const summary = await autoSync.requestManualSync((msg) => setStatusText(msg));
      setConfig(readOneDriveConfig());
      setSummaryText(formatSyncSummary(summary));
      setWarnings(summary.errors);
      await onSyncComplete(summary);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : "OneDrive sync failed.");
      refreshAuthState();
    } finally {
      setStatusText(null);
      setBusy(false);
    }
  };

  const autoSyncOn = isAutoSyncEnabled(config.autoSync);

  const toggleAutoSync = () => {
    const next = !autoSyncOn;
    const saved = writeOneDriveConfig({ autoSync: next });
    setConfig(saved);
    autoSync?.setAutoSyncEnabled(next);
  };

  const loadFolder = async (folderId: string) => {
    setLoadingFolder(true);
    setErrorText(null);
    setSelectedIds(new Set());
    try {
      const token = await getValidAccessToken();
      const items = await listFolderChildren(token, folderId);
      const folders = items
        .filter((item) => item.isFolder && !item.name.startsWith("."))
        .sort((a, b) => a.name.localeCompare(b.name));
      const files = items
        .filter((item) => !item.isFolder && isSupportedSketchnoteName(item.name))
        .sort((a, b) => a.name.localeCompare(b.name));
      setFolderItems([...folders, ...files]);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : "Could not open OneDrive folder.");
      setFolderItems([]);
    } finally {
      setLoadingFolder(false);
    }
  };

  const openPicker = async () => {
    if (!online || busy) return;
    setPickerOpen(true);
    setBreadcrumbs([{ id: "root", name: "OneDrive" }]);
    await loadFolder("root");
  };

  const openSubfolder = async (folder: OneDriveItem) => {
    setBreadcrumbs((prev) => [...prev, { id: folder.id, name: folder.name }]);
    await loadFolder(folder.id);
  };

  const jumpToBreadcrumb = async (index: number) => {
    const target = breadcrumbs[index];
    if (!target) return;
    setBreadcrumbs((prev) => prev.slice(0, index + 1));
    await loadFolder(target.id);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const supportedFileIds = folderItems
    .filter((item) => !item.isFolder && isSupportedSketchnoteName(item.name))
    .map((item) => item.id);
  const allSupportedSelected =
    supportedFileIds.length > 0 && supportedFileIds.every((id) => selectedIds.has(id));

  const toggleSelectAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSupportedSelected) {
        for (const id of supportedFileIds) next.delete(id);
      } else {
        for (const id of supportedFileIds) next.add(id);
      }
      return next;
    });
  };

  const handleImportSelected = async () => {
    if (!online || busy || selectedIds.size === 0) return;
    const chosen = folderItems.filter((item) => !item.isFolder && selectedIds.has(item.id));
    if (chosen.length === 0) return;

    setBusy(true);
    setErrorText(null);
    const addedNotes: Sketchnote[] = [];
    const problems: string[] = [];

    try {
      const token = await getValidAccessToken();
      for (const [index, item] of chosen.entries()) {
        setImportProgress(`Adding ${index + 1} of ${chosen.length}: ${item.name}…`);
        try {
          const blob = await downloadItemBlob(token, item.id);
          const checked = await validateDownloadedBytes(blob, item.name);
          if (!checked.ok) {
            problems.push(`“${item.name}” ${checked.reason}.`);
            continue;
          }
          let prepared: { thumbnail: Blob | null; pageCount: number } = { thumbnail: null, pageCount: 1 };
          try {
            prepared = await prepareUpload(checked.blob, checked.mimeType);
          } catch (err) {
            if (checked.mimeType === "application/pdf") {
              problems.push(skippedPdfMessage(item.name, err));
              continue;
            }
          }
          const created = await getStore().add({
            file: checked.blob,
            thumbnail: prepared.thumbnail,
            fileName: item.name,
            mimeType: checked.mimeType,
            pageCount: prepared.pageCount,
          });
          addedNotes.push(created);
        } catch (err) {
          problems.push(
            `“${item.name}” could not be imported${err instanceof Error ? `: ${err.message}` : ""}.`,
          );
        }
      }

      if (addedNotes.length > 0) void getStore().requestPersistence?.();
      await onImportComplete(addedNotes, problems);
      setSelectedIds(new Set());
      setPickerOpen(false);
      setSummaryText(
        addedNotes.length > 0
          ? `Added ${addedNotes.length} sketchnote${addedNotes.length === 1 ? "" : "s"} from OneDrive.`
          : "No sketchnotes were added.",
      );
      setWarnings(problems);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : "Could not import files from OneDrive.");
    } finally {
      setImportProgress(null);
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="onedrive-dialog-title"
        className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-line bg-card text-ink shadow-2xl"
        data-testid="onedrive-dialog"
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            {pickerOpen ? (
              <button
                type="button"
                className="tap -ml-2 flex items-center justify-center rounded-xl hover:bg-paper-deep"
                aria-label="Back to OneDrive"
                disabled={busy}
                onClick={() => setPickerOpen(false)}
              >
                <ArrowLeft aria-hidden className="h-5 w-5" />
              </button>
            ) : (
              <Cloud aria-hidden className="h-5 w-5 shrink-0 text-accent" />
            )}
            <h2 id="onedrive-dialog-title" className="truncate text-lg font-semibold">
              {pickerOpen ? "Add from OneDrive" : "OneDrive Sync"}
            </h2>
          </div>
          <button
            type="button"
            className="tap -mr-2 flex items-center justify-center rounded-xl hover:bg-paper-deep disabled:opacity-40"
            aria-label="Close OneDrive dialog"
            disabled={busy}
            onClick={onClose}
          >
            <X aria-hidden className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {!online && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-3 text-sm text-amber-900"
              data-testid="onedrive-offline-notice"
            >
              <CloudOff aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
              <p>You&apos;re offline — OneDrive sync will be ready when you&apos;re back online.</p>
            </div>
          )}

          {(errorText || autoSync?.lastError) && (
            <p
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800"
              data-testid="onedrive-error"
            >
              {errorText || autoSync?.lastError}
            </p>
          )}

          {!pickerOpen && summaryText && (
            <div
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-sm text-emerald-950"
              data-testid="onedrive-summary"
            >
              <p className="font-medium">{summaryText}</p>
              {warnings.length > 0 && (
                <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-xs text-amber-900">
                  {warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {pickerOpen ? (
            <div className="space-y-3" data-testid="onedrive-picker">
              <nav aria-label="OneDrive folder path" className="flex flex-wrap items-center gap-1 text-sm">
                {breadcrumbs.map((crumb, index) => (
                  <span key={crumb.id} className="flex items-center gap-1">
                    {index > 0 && <ChevronRight aria-hidden className="h-3.5 w-3.5 text-ink-faint" />}
                    <button
                      type="button"
                      className={
                        index === breadcrumbs.length - 1
                          ? "rounded-lg px-2 py-1 font-semibold text-ink"
                          : "rounded-lg px-2 py-1 text-ink-soft hover:bg-paper-deep hover:text-ink"
                      }
                      disabled={loadingFolder || busy}
                      onClick={() => void jumpToBreadcrumb(index)}
                    >
                      {crumb.name}
                    </button>
                  </span>
                ))}
              </nav>

              {!loadingFolder && supportedFileIds.length > 0 && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-ink-faint">
                    {supportedFileIds.length} PDF / image file{supportedFileIds.length === 1 ? "" : "s"} here
                  </span>
                  <button
                    type="button"
                    className="tap flex items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-sm font-medium text-ink hover:bg-paper-deep disabled:opacity-40"
                    disabled={busy || loadingFolder}
                    onClick={toggleSelectAll}
                    aria-pressed={allSupportedSelected}
                    data-testid="onedrive-select-all"
                  >
                    <Check aria-hidden className="h-4 w-4 text-accent" />
                    {allSupportedSelected ? "Deselect all" : "Select all"}
                  </button>
                </div>
              )}

              {loadingFolder ? (
                <p className="py-8 text-center text-sm text-ink-soft">Loading folder…</p>
              ) : folderItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-line bg-paper/50 px-4 py-8 text-center text-sm text-ink-soft">
                  No folders or PDF / image files in this folder.
                </div>
              ) : (
                <ul className="divide-y divide-line rounded-xl border border-line bg-paper/30">
                  {folderItems.map((item) => {
                    if (item.isFolder) {
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            className="tap flex w-full items-center gap-3 px-3.5 py-2.5 text-left hover:bg-paper-deep/60"
                            disabled={busy}
                            onClick={() => void openSubfolder(item)}
                            data-testid={`onedrive-folder-${item.name}`}
                          >
                            <Folder aria-hidden className="h-5 w-5 shrink-0 text-accent" />
                            <span className="min-w-0 flex-1 truncate font-medium">{item.name}</span>
                            <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-ink-faint" />
                          </button>
                        </li>
                      );
                    }
                    const selected = selectedIds.has(item.id);
                    const isPdf = item.name.toLowerCase().endsWith(".pdf");
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={selected}
                          className={`tap flex w-full items-center gap-3 px-3.5 py-2.5 text-left hover:bg-paper-deep/60 ${
                            selected ? "bg-accent-soft/60" : ""
                          }`}
                          disabled={busy}
                          onClick={() => toggleSelect(item.id)}
                          data-testid={`onedrive-file-${item.name}`}
                        >
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                              selected
                                ? "border-accent bg-accent text-white"
                                : "border-ink-faint/60 bg-card"
                            }`}
                          >
                            {selected && <Check aria-hidden className="h-3.5 w-3.5" />}
                          </span>
                          {isPdf ? (
                            <FileText aria-hidden className="h-4 w-4 shrink-0 text-ink-soft" />
                          ) : (
                            <ImageIcon aria-hidden className="h-4 w-4 shrink-0 text-ink-soft" />
                          )}
                          <span className="min-w-0 flex-1 truncate text-sm font-medium">{item.name}</span>
                          <span className="shrink-0 text-xs text-ink-faint">{formatBytes(item.size)}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              {importProgress && (
                <p className="text-sm text-ink-soft" data-testid="onedrive-import-progress">
                  {importProgress}
                </p>
              )}
            </div>
          ) : needsSignIn ? (
            <div className="space-y-4" data-testid="onedrive-signin-again-panel">
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold" data-testid="onedrive-account-name">
                      {signInAccount?.displayName || "OneDrive"}
                    </p>
                    {signInAccount?.email && (
                      <p className="truncate text-xs text-ink-soft" data-testid="onedrive-account-email">
                        {signInAccount.email}
                      </p>
                    )}
                  </div>
                  <span
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-950"
                    data-testid="onedrive-signin-again-status"
                  >
                    <span className="h-2 w-2 rounded-full bg-amber-600" /> Sign in again
                  </span>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-amber-950">
                  {SIGN_IN_AGAIN_MESSAGE} You do not need to disconnect first. Your sketchnotes stay on this
                  device.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="tap flex items-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-white hover:bg-accent-dark disabled:opacity-40"
                  disabled={!online}
                  onClick={() => void handleConnect()}
                  data-testid="onedrive-signin-again-button"
                >
                  <Cloud aria-hidden className="h-4 w-4" /> Sign in again
                </button>
                <button
                  type="button"
                  className="tap ml-auto flex items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-sm text-ink-soft hover:bg-red-50 hover:text-red-700"
                  onClick={handleDisconnect}
                  data-testid="onedrive-disconnect"
                >
                  <LogOut aria-hidden className="h-4 w-4" /> Disconnect
                </button>
              </div>
            </div>
          ) : !connected ? (
            <div className="space-y-4">
              {!activeClientId || showClientIdForm ? (
                <div
                  className="space-y-3 rounded-xl border border-line bg-paper/60 p-4"
                  data-testid="onedrive-setup-box"
                >
                  <p className="text-sm font-semibold">One-time Microsoft Azure App ID setup</p>
                  <p className="text-xs leading-relaxed text-ink-soft">
                    Sketchnote Library connects straight from your browser to OneDrive with no server in
                    between. Paste your free Microsoft Azure{" "}
                    <span className="font-medium text-ink">Application (client) ID</span> below (or set{" "}
                    <code className="rounded bg-paper-deep px-1 py-0.5 text-[11px]">
                      NEXT_PUBLIC_ONEDRIVE_CLIENT_ID
                    </code>{" "}
                    in Vercel). See the README for step-by-step setup instructions.
                  </p>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-ink-soft">Application (client) ID</span>
                    <input
                      type="text"
                      value={clientIdDraft}
                      onChange={(e) => setClientIdDraft(e.target.value)}
                      placeholder="e.g. 12345678-abcd-1234-abcd-1234567890ab"
                      className="tap w-full rounded-xl border border-line bg-card px-3 text-sm"
                      data-testid="onedrive-client-id-input"
                    />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="tap rounded-xl bg-accent px-4 text-sm font-semibold text-white hover:bg-accent-dark disabled:opacity-40"
                      disabled={!clientIdDraft.trim()}
                      onClick={saveClientId}
                      data-testid="onedrive-save-client-id"
                    >
                      Save Client ID
                    </button>
                    {showClientIdForm && (
                      <button
                        type="button"
                        className="tap rounded-xl border border-line bg-card px-3 text-sm hover:bg-paper-deep"
                        onClick={() => {
                          setClientIdDraft(config.customClientId);
                          setShowClientIdForm(false);
                        }}
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-sm leading-relaxed text-ink-soft">
                    Sync your sketchnotes and snipped icons across devices using your own OneDrive folder,
                    and automatically import new scans you drop into that folder.
                  </p>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-ink-soft">OneDrive sync folder</span>
                    <input
                      type="text"
                      value={folderDraft}
                      onChange={(e) => setFolderDraft(e.target.value)}
                      onBlur={commitSyncFolder}
                      placeholder="Sketchnote Library"
                      className="tap w-full rounded-xl border border-line bg-card px-3 text-sm"
                      data-testid="onedrive-folder-input"
                    />
                  </label>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      className="tap flex items-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-white hover:bg-accent-dark disabled:opacity-40"
                      disabled={!online}
                      onClick={() => void handleConnect()}
                      data-testid="onedrive-connect-button"
                    >
                      <Cloud aria-hidden className="h-4 w-4" /> Connect OneDrive
                    </button>
                    {!envClientId && (
                      <button
                        type="button"
                        className="tap flex items-center gap-1.5 rounded-xl border border-line bg-paper px-3 text-xs text-ink-soft hover:bg-paper-deep"
                        onClick={() => setShowClientIdForm(true)}
                      >
                        <Settings aria-hidden className="h-3.5 w-3.5" /> Change Client ID
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4" data-testid="onedrive-connected-panel">
              <div className="rounded-xl border border-line bg-paper/60 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold" data-testid="onedrive-account-name">
                      {session?.account?.displayName || "Connected to OneDrive"}
                    </p>
                    {session?.account?.email && (
                      <p className="truncate text-xs text-ink-soft" data-testid="onedrive-account-email">
                        {session.account.email}
                      </p>
                    )}
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-900">
                    <span className="h-2 w-2 rounded-full bg-emerald-600" /> Connected
                  </span>
                </div>

                <div className="mt-3 space-y-2 border-t border-line/70 pt-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-ink-soft">Sync folder in OneDrive</span>
                    <input
                      type="text"
                      value={folderDraft}
                      onChange={(e) => setFolderDraft(e.target.value)}
                      onBlur={commitSyncFolder}
                      disabled={busy}
                      className="tap w-full rounded-xl border border-line bg-card px-3 text-sm disabled:opacity-60"
                      data-testid="onedrive-folder-input"
                    />
                  </label>
                  <p className="text-xs text-ink-faint" data-testid="onedrive-last-sync">
                    Last sync: {formatSyncTime(config.lastSyncAt)}
                  </p>
                  <div className="flex items-center justify-between gap-3 pt-1">
                    <div>
                      <p className="text-sm font-medium text-ink">Auto-sync</p>
                      <p className="text-xs text-ink-faint">
                        Keep this device in sync when you open the app and after you make changes.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={autoSyncOn}
                      aria-label="Auto-sync"
                      disabled={busy}
                      onClick={toggleAutoSync}
                      className={`tap relative inline-flex h-11 w-14 shrink-0 items-center rounded-full border px-1 transition ${
                        autoSyncOn ? "border-accent bg-accent" : "border-line bg-paper-deep"
                      }`}
                      data-testid="onedrive-autosync-toggle"
                    >
                      <span
                        className={`h-8 w-8 rounded-full bg-white shadow transition ${
                          autoSyncOn ? "translate-x-5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>

              {statusText && (
                <p
                  className="flex items-center gap-2 rounded-xl border border-line bg-paper/60 px-3.5 py-2.5 text-sm text-ink-soft"
                  data-testid="onedrive-sync-progress"
                >
                  <RefreshCw aria-hidden className="h-4 w-4 shrink-0 animate-spin text-accent" />
                  <span>{statusText}</span>
                </p>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="tap flex items-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-white hover:bg-accent-dark disabled:opacity-40"
                  disabled={!online || busy}
                  onClick={() => void handleSyncNow()}
                  data-testid="onedrive-sync-now"
                >
                  <RefreshCw aria-hidden className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} /> Sync now
                </button>
                <button
                  type="button"
                  className="tap flex items-center gap-2 rounded-xl border border-line bg-card px-3.5 text-sm font-medium hover:bg-paper-deep disabled:opacity-40"
                  disabled={!online || busy}
                  onClick={() => void openPicker()}
                  data-testid="onedrive-add-from"
                >
                  <FolderOpen aria-hidden className="h-4 w-4 text-accent" /> Add from OneDrive…
                </button>
                <button
                  type="button"
                  className="tap ml-auto flex items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-sm text-ink-soft hover:bg-red-50 hover:text-red-700 disabled:opacity-40"
                  disabled={busy}
                  onClick={handleDisconnect}
                  data-testid="onedrive-disconnect"
                >
                  <LogOut aria-hidden className="h-4 w-4" /> Disconnect
                </button>
              </div>

              <p className="text-xs leading-relaxed text-ink-faint">
                Tip: Drop any PDF or image scan into your OneDrive{" "}
                <span className="font-medium text-ink-soft">{config.syncFolder}</span> folder. With Auto-sync
                on, it is pulled in automatically; you can still tap{" "}
                <span className="font-medium text-ink-soft">Sync now</span> at any time.
              </p>
            </div>
          )}
        </div>

        {pickerOpen && (
          <div className="flex items-center justify-between gap-3 border-t border-line bg-paper/50 px-5 py-3">
            <span className="text-sm text-ink-soft">
              {selectedIds.size === 0
                ? "Select files to add"
                : `${selectedIds.size} file${selectedIds.size === 1 ? "" : "s"} selected`}
            </span>
            <button
              type="button"
              className="tap rounded-xl bg-accent px-4 text-sm font-semibold text-white hover:bg-accent-dark disabled:opacity-40"
              disabled={!online || busy || selectedIds.size === 0}
              onClick={() => void handleImportSelected()}
              data-testid="onedrive-add-selected"
            >
              Add to library
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
