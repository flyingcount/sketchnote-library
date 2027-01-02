"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookMarked,
  Camera,
  Download,
  FileText,
  ImageIcon,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  ScanText,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { requestAboutDialog } from "./about-dialog";
import { AppHeader } from "./app-header";
import { SectionNav } from "./section-nav";
import { ConfirmDialog, MetadataDialog } from "./metadata-form";
import {
  ManageNotebookDialog,
  MoveToNotebookDialog,
  NotebookEditorDialog,
  NotebookShelf,
} from "./notebook-shelf";
import { ScanDialog } from "./scan-dialog";
import { useAutoSyncContext } from "./auto-sync-provider";
import { consumeOAuthCallback, writeOneDriveSession } from "@/lib/onedrive-auth";
import { getProfile } from "@/lib/onedrive-graph";
import { emitLibraryChange, onLibraryChange, onLibrarySyncComplete } from "@/lib/library-events";
import {
  SORT_OPTIONS,
  filterAndSort,
  formatBytes,
  formatDate,
  ocrMatchSnippet,
  pageLabel,
  tagCounts,
} from "@/lib/library";
import { resolveNotebookFilter } from "@/lib/notebook-links";
import { suggestTagsFromOcr } from "@/lib/ocr";
import { runOcrOnBlob } from "@/lib/ocr-client";
import { ACCEPT_ATTRIBUTE, MAX_BACKUP_BYTES, validateUpload } from "@/lib/files";
import { scansSavedMessage } from "@/lib/scan-save";
import { prepareUpload } from "@/lib/pdf";
import { skippedPdfMessage } from "@/lib/pdf-errors";
import { backupFileName, getStore, newId } from "@/lib/storage";
import { metadataDiffers, STALE_EDIT_MESSAGE } from "@/lib/sync-conflict";
import type { Notebook, NotebookFilter, Sketchnote, SketchnotePatch, SortOrder } from "@/lib/types";

type ViewMode = "grid" | "list";
const VIEW_KEY = "sketchnote-library:view";
const SORT_KEY = "sketchnote-library:sort";

function readPref(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writePref(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Preferences are optional.
  }
}

function useThumbnailUrl(id: string, version: string): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    getStore()
      .getThumbnail(id)
      .then((blob) => {
        if (!active || !blob) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => undefined);
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, version]);
  return url;
}

function Thumbnail({ note, className }: { note: Sketchnote; className: string }) {
  const url = useThumbnailUrl(note.id, note.updatedAt);
  if (url) {
    // Blob URLs from IndexedDB; next/image cannot optimise them.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" className={`${className} bg-white object-contain`} loading="lazy" data-testid="thumbnail" />;
  }
  return (
    <div className={`${className} flex items-center justify-center bg-paper-deep text-ink-faint`} aria-hidden>
      {note.kind === "pdf" ? <FileText className="h-8 w-8" /> : <ImageIcon className="h-8 w-8" />}
    </div>
  );
}

function TagList({ tags, onTag }: { tags: string[]; onTag?: (tag: string) => void }) {
  if (tags.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {tags.map((tag) => (
        <li key={tag}>
          {onTag ? (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                onTag(tag);
              }}
              className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent-dark hover:bg-[#f0d3c0]"
            >
              {tag}
            </button>
          ) : (
            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent-dark">{tag}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

export function LibraryApp() {
  const [notes, setNotes] = useState<Sketchnote[] | null>(null);
  const [draftByNote, setDraftByNote] = useState<Record<string, string>>({});
  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [notebookFilter, setNotebookFilter] = useState<NotebookFilter>("all");
  const [sort, setSort] = useState<SortOrder>("newest");
  const [view, setView] = useState<ViewMode>("grid");
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [ocrProgress, setOcrProgress] = useState<{ current: number; total: number; title: string; status: string } | null>(null);
  const [messages, setMessages] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [editing, setEditing] = useState<Sketchnote | null>(null);
  const [deleting, setDeleting] = useState<Sketchnote | null>(null);
  const [moving, setMoving] = useState<Sketchnote | null>(null);
  const [creatingNotebook, setCreatingNotebook] = useState(false);
  const [renamingNotebook, setRenamingNotebook] = useState<Notebook | null>(null);
  const [managingNotebook, setManagingNotebook] = useState<Notebook | null>(null);
  const [deletingNotebook, setDeletingNotebook] = useState<Notebook | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const oneDrive = useAutoSyncContext();
  const backupInput = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);

  const reload = useCallback(async () => {
    try {
      const store = getStore();
      const [listed, listedNotebooks, drafts] = await Promise.all([store.list(), store.listNotebooks(), store.listGeneratedDrafts()]);
      setNotes(listed);
      setNotebooks(listedNotebooks);
      setDraftByNote(Object.fromEntries(drafts.map((draft) => [draft.sketchnoteId, draft.id])));
      setNotebookFilter((current) => resolveNotebookFilter(current, listedNotebooks));
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not open the library on this device.");
      setNotes([]);
    }
  }, []);

  useEffect(() => {
    const savedView = readPref(VIEW_KEY);
    const savedSort = readPref(SORT_KEY);
    // Preferences live in localStorage, which is only readable after mount.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (savedView === "grid" || savedView === "list") setView(savedView);
    if (savedSort === "newest" || savedSort === "oldest" || savedSort === "title") setSort(savedSort);
    /* eslint-enable react-hooks/set-state-in-effect */
    void reload();
  }, [reload]);

  useEffect(() => {
    return onLibrarySyncComplete((detail) => {
      if (detail.pulled || detail.importedNoteIds.length > 0) void reload();
    });
  }, [reload]);

  useEffect(() => {
    let active = true;
    void consumeOAuthCallback().then(async (result) => {
      if (!active || result.status === "none") return;
      if (result.status === "error") {
        setMessages([result.message]);
        oneDrive.refreshConnection();
        oneDrive.openDialog();
        return;
      }
      let session = result.session;
      try {
        const account = await getProfile(session.accessToken);
        session = { ...session, account };
        writeOneDriveSession(session);
      } catch {
        // Profile fetch is non-fatal; dialog will retry when online.
      }
      if (!active) return;
      oneDrive.refreshConnection();
      oneDrive.openDialog();
      setMessages([
        session.account
          ? `Connected OneDrive as ${session.account.displayName}.`
          : "Connected to OneDrive.",
      ]);
    });
    return () => {
      active = false;
    };
    // oneDrive context identity changes with status; callback handlers are stable enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [oneDrive.openDialog, oneDrive.refreshConnection]);

  const all = useMemo(() => notes ?? [], [notes]);
  const tags = useMemo(() => tagCounts(all), [all]);
  const visible = useMemo(
    () => filterAndSort(all, { search, tags: selectedTags, sort, notebook: notebookFilter }, notebooks),
    [all, search, selectedTags, sort, notebookFilter, notebooks],
  );
  const unscanned = useMemo(() => all.filter((n) => !n.ocrUpdatedAt), [all]);

  const runOcrQueue = useCallback(
    async (targets: Sketchnote[], existingLibraryTags: string[]) => {
      if (targets.length === 0) return;
      const store = getStore();
      for (const [index, target] of targets.entries()) {
        setOcrProgress({ current: index + 1, total: targets.length, title: target.title, status: "Reading handwriting…" });
        try {
          const blob = await store.getFile(target.id);
          if (!blob) continue;
          const ocrText = await runOcrOnBlob(blob, target.mimeType, (p) => {
            setOcrProgress({ current: index + 1, total: targets.length, title: target.title, status: p.status });
          });
          const latest = (await store.get(target.id)) ?? target;
          const suggestedTags = suggestTagsFromOcr({
            ocrText,
            title: latest.title,
            source: latest.source,
            existingTags: latest.tags,
            libraryTags: existingLibraryTags,
          });
          await store.update(target.id, {
            ocrText,
            ocrStatus: "done",
            ocrUpdatedAt: new Date().toISOString(),
            suggestedTags,
          });
          emitLibraryChange("ocr");
          await reload();
        } catch {
          await store
            .update(target.id, {
              ocrStatus: "error",
              ocrUpdatedAt: new Date().toISOString(),
            })
            .catch(() => undefined);
          emitLibraryChange("ocr");
          await reload();
        }
      }
      setOcrProgress(null);
    },
    [reload],
  );

  useEffect(() => {
    return onLibraryChange((kind) => {
      if (kind === "import") void reload();
    });
  }, [reload]);

  const addFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;
      setUploading({ done: 0, total: files.length });
      const problems: string[] = [];
      let added = 0;
      const addedNotes: Sketchnote[] = [];
      for (const [index, file] of files.entries()) {
        try {
          const check = await validateUpload(file);
          if (!check.ok) {
            problems.push(`“${file.name}” ${check.reason}.`);
            continue;
          }
          let prepared: { thumbnail: Blob | null; pageCount: number } = { thumbnail: null, pageCount: 1 };
          try {
            prepared = await prepareUpload(file, check.mimeType);
          } catch (err) {
            if (check.mimeType === "application/pdf") {
              problems.push(skippedPdfMessage(file.name, err));
              continue;
            }
          }
          const created = await getStore().add({
            file: file.type === check.mimeType ? file : new Blob([file], { type: check.mimeType }),
            thumbnail: prepared.thumbnail,
            fileName: file.name,
            mimeType: check.mimeType,
            pageCount: prepared.pageCount,
          });
          addedNotes.push(created);
          added++;
        } catch (err) {
          problems.push(`“${file.name}” could not be saved${err instanceof Error ? `: ${err.message}` : ""}.`);
        } finally {
          setUploading({ done: index + 1, total: files.length });
        }
      }
      if (added > 0) {
        void getStore().requestPersistence?.();
        emitLibraryChange("add");
      }
      await reload();
      setUploading(null);
      setMessages([
        ...(added > 0 ? [`Added ${added} sketchnote${added === 1 ? "" : "s"}.`] : []),
        ...problems,
      ]);
      if (addedNotes.length > 0) {
        const libTags = tagCounts(await getStore().list()).map((t) => t.tag);
        void runOcrQueue(addedNotes, libTags);
      }
    },
    [reload, runOcrQueue],
  );

  const onScansSaved = useCallback(
    async (saved: Sketchnote[]) => {
      setScanning(false);
      await reload();
      setMessages([scansSavedMessage(saved)]);
      if (saved.length > 0) {
        const libTags = tagCounts(await getStore().list()).map((t) => t.tag);
        void runOcrQueue(saved, libTags);
      }
    },
    [reload, runOcrQueue],
  );

  const toggleTag = (tag: string) =>
    setSelectedTags((current) => (current.includes(tag) ? current.filter((t) => t !== tag) : [...current, tag]));

  const exportBackup = async () => {
    setMenuOpen(false);
    try {
      const backup = await getStore().exportBackup();
      const blob = new Blob([JSON.stringify(backup)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = backupFileName();
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setMessages([`Backup saved with ${backup.sketchnotes.length} sketchnote${backup.sketchnotes.length === 1 ? "" : "s"}.`]);
    } catch (err) {
      setMessages([err instanceof Error ? `Backup failed: ${err.message}` : "Backup failed."]);
    }
  };

  const importBackup = async (file: File) => {
    if (file.size > MAX_BACKUP_BYTES) {
      setMessages(["That backup file is too large to import."]);
      return;
    }
    try {
      const text = await file.text();
      const result = await getStore().importBackup(text);
      emitLibraryChange("import");
      await reload();
      setMessages([
        `Backup imported: ${result.added} added, ${result.updated} updated, ${result.skipped} already up to date or skipped.`,
      ]);
      setNotebookFilter("all");
    } catch (err) {
      setMessages([err instanceof Error ? err.message : "Could not import that backup."]);
    }
  };

  const saveEdit = async (note: Sketchnote, patch: SketchnotePatch) => {
    const latest = await getStore().get(note.id);
    if (!latest) throw new Error("This sketchnote is no longer in the library.");
    if (metadataDiffers(note, latest)) throw new Error(STALE_EDIT_MESSAGE);
    await getStore().update(note.id, patch);
    emitLibraryChange("metadata");
    await reload();
  };

  const confirmDelete = async (note: Sketchnote) => {
    await getStore().delete(note.id);
    emitLibraryChange("delete");
    setSelectedTags((current) => current.filter((tag) => tagCounts(all.filter((n) => n.id !== note.id)).some((t) => t.tag === tag)));
    await reload();
    setMessages([`Deleted “${note.title}”.`]);
  };

  const createNotebook = async (values: { name: string; color: string }) => {
    const name = values.name.trim();
    if (!name) throw new Error("Please enter a notebook name.");
    const now = new Date().toISOString();
    const order = notebooks.reduce((max, notebook) => Math.max(max, notebook.order), 0) + 1;
    await getStore().putNotebook({
      id: newId(),
      name,
      color: values.color,
      order,
      createdAt: now,
      updatedAt: now,
    });
    emitLibraryChange("notebook");
    await reload();
    setMessages([`Created notebook “${name}”.`]);
  };

  const renameNotebook = async (notebook: Notebook, values: { name: string; color: string }) => {
    const name = values.name.trim();
    if (!name) throw new Error("Please enter a notebook name.");
    await getStore().updateNotebook(notebook.id, { name, color: values.color });
    emitLibraryChange("notebook");
    await reload();
    setMessages([`Renamed notebook to “${name}”.`]);
  };

  const moveNote = async (note: Sketchnote, notebookId: string | null) => {
    await getStore().update(note.id, { notebookId });
    emitLibraryChange("metadata");
    await reload();
    const notebook = notebookId ? notebooks.find((item) => item.id === notebookId) : null;
    setMessages([notebook ? `Moved “${note.title}” to ${notebook.name}.` : `Moved “${note.title}” to Unfiled.`]);
  };

  const confirmDeleteNotebook = async (notebook: Notebook) => {
    await getStore().deleteNotebook(notebook.id);
    emitLibraryChange("notebook");
    if (notebookFilter === notebook.id) setNotebookFilter("unfiled");
    await reload();
    setMessages([`Deleted notebook “${notebook.name}”. Its sketchnotes are now Unfiled.`]);
  };

  const filtersActive = search.trim() !== "" || selectedTags.length > 0 || notebookFilter !== "all";

  return (
    <div
      className="min-h-dvh pb-[env(safe-area-inset-bottom)]"
      onDragEnter={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        dragDepth.current++;
        setDragging(true);
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        void addFiles(e.dataTransfer.files);
      }}
    >
      <AppHeader>
        <SectionNav current="library" />
        <div className="relative">
          <button
            type="button"
            className="tap rounded-xl border border-header-soft bg-header-soft px-3 text-sm font-medium hover:bg-[#524a3f]"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            Backup
          </button>
          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 z-40 mt-2 w-60 rounded-xl border border-line bg-card p-1.5 text-ink shadow-xl"
            >
              <button
                type="button"
                role="menuitem"
                className="tap flex w-full items-center gap-2 rounded-lg px-3 text-left hover:bg-paper-deep"
                onClick={() => void exportBackup()}
              >
                <Download aria-hidden className="h-4 w-4" /> Export backup
              </button>
              <button
                type="button"
                role="menuitem"
                className="tap flex w-full items-center gap-2 rounded-lg px-3 text-left hover:bg-paper-deep"
                onClick={() => {
                  setMenuOpen(false);
                  backupInput.current?.click();
                }}
              >
                <Upload aria-hidden className="h-4 w-4" /> Import backup…
              </button>
              <button
                type="button"
                role="menuitem"
                className="tap flex w-full items-center gap-2 rounded-lg px-3 text-left hover:bg-paper-deep"
                onClick={() => {
                  setMenuOpen(false);
                  requestAboutDialog();
                }}
              >
                About this app
              </button>
            </div>
          )}
        </div>
        <button
          type="button"
          className="tap flex items-center gap-1.5 rounded-xl border border-header-soft bg-header-soft px-3 text-sm font-medium hover:bg-[#524a3f]"
          onClick={() => setScanning(true)}
          data-testid="scan-button"
        >
          <Camera aria-hidden className="h-5 w-5" /> Scan page
        </button>
        <button
          type="button"
          className="tap flex items-center gap-1.5 rounded-xl bg-accent px-4 font-semibold text-white hover:bg-accent-dark"
          onClick={() => fileInput.current?.click()}
          data-testid="add-button"
        >
          <Plus aria-hidden className="h-5 w-5" /> Add
        </button>
      </AppHeader>

      <input
        ref={fileInput}
        type="file"
        multiple
        accept={ACCEPT_ATTRIBUTE}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        data-testid="file-input"
        onChange={(e) => {
          if (e.target.files) void addFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={backupInput}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        data-testid="backup-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void importBackup(file);
          e.target.value = "";
        }}
      />

      <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
        {dragging && (
          <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-accent/15 backdrop-blur-[1px]">
            <p className="rounded-2xl border-2 border-dashed border-accent bg-card px-8 py-6 text-xl font-semibold text-accent-dark shadow-xl">
              Drop PDFs or page images to add them
            </p>
          </div>
        )}

        <div aria-live="polite" className="space-y-2">
          {uploading && (
            <p className="rounded-xl border border-line bg-card px-4 py-3 text-ink-soft" data-testid="upload-progress">
              Adding {uploading.done} of {uploading.total}…
            </p>
          )}
          {ocrProgress && (
            <p className="flex items-center gap-2 rounded-xl border border-line bg-card px-4 py-2.5 text-sm text-ink-soft" data-testid="ocr-progress">
              <ScanText aria-hidden className="h-4 w-4 shrink-0 text-accent" />
              <span>
                {ocrProgress.status} ({ocrProgress.current} of {ocrProgress.total}: {ocrProgress.title})
              </span>
            </p>
          )}
          {messages.length > 0 && (
            <div className="flex items-start gap-2 rounded-xl border border-line bg-card px-4 py-3" data-testid="messages">
              <ul className="flex-1 space-y-1 text-sm text-ink-soft">
                {messages.map((m, i) => (
                  <li key={i}>{m}</li>
                ))}
              </ul>
              <button
                type="button"
                className="rounded-full p-1 hover:bg-paper-deep"
                aria-label="Dismiss messages"
                onClick={() => setMessages([])}
              >
                <X aria-hidden className="h-4 w-4" />
              </button>
            </div>
          )}
          {loadError && (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-red-800">
              {loadError}
            </p>
          )}
        </div>

        {notes !== null && (
          <div className="mt-2">
            <NotebookShelf
              notes={all}
              notebooks={notebooks}
              filter={notebookFilter}
              onFilter={setNotebookFilter}
              onCreate={() => setCreatingNotebook(true)}
              onManage={setManagingNotebook}
            />
          </div>
        )}

        {notes !== null && all.length > 0 && (
          <section aria-label="Search and filters" className="mt-2 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative min-w-[14rem] flex-1">
                <span className="sr-only">Search sketchnotes</span>
                <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-faint" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search title, source, tags, notes, handwriting"
                  className="tap w-full rounded-xl border border-line bg-card pl-10 pr-3 text-base placeholder:text-ink-faint"
                  data-testid="search"
                />
              </label>
              <label className="flex items-center gap-2">
                <span className="sr-only">Sort</span>
                <select
                  value={sort}
                  onChange={(e) => {
                    const value = e.target.value as SortOrder;
                    setSort(value);
                    writePref(SORT_KEY, value);
                  }}
                  className="tap rounded-xl border border-line bg-card px-3 text-base"
                  data-testid="sort"
                >
                  {SORT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex rounded-xl border border-line bg-card p-0.5" role="group" aria-label="View">
                <button
                  type="button"
                  aria-pressed={view === "grid"}
                  aria-label="Gallery view"
                  className={`tap flex items-center justify-center rounded-lg px-3 ${view === "grid" ? "bg-header text-white" : "text-ink-soft hover:bg-paper-deep"}`}
                  onClick={() => {
                    setView("grid");
                    writePref(VIEW_KEY, "grid");
                  }}
                >
                  <LayoutGrid aria-hidden className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  aria-pressed={view === "list"}
                  aria-label="List view"
                  className={`tap flex items-center justify-center rounded-lg px-3 ${view === "list" ? "bg-header text-white" : "text-ink-soft hover:bg-paper-deep"}`}
                  onClick={() => {
                    setView("list");
                    writePref(VIEW_KEY, "list");
                  }}
                >
                  <List aria-hidden className="h-5 w-5" />
                </button>
              </div>
            </div>

            {tags.length > 0 && (
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by tag" data-testid="tag-filters">
                {tags.map(({ tag, count }) => {
                  const active = selectedTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleTag(tag)}
                      className={`min-h-10 rounded-full border px-3.5 text-sm font-medium ${
                        active ? "border-accent bg-accent text-white" : "border-line bg-card text-ink-soft hover:bg-paper-deep"
                      }`}
                    >
                      {tag} <span className={active ? "text-white/80" : "text-ink-faint"}>{count}</span>
                    </button>
                  );
                })}
                {filtersActive && (
                  <button
                    type="button"
                    className="min-h-10 rounded-full px-3 text-sm font-medium text-accent-dark underline-offset-2 hover:underline"
                    onClick={() => {
                      setSearch("");
                      setSelectedTags([]);
                      setNotebookFilter("all");
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-ink-faint" data-testid="result-count">
                {visible.length === all.length && notebookFilter === "all"
                  ? `${all.length} sketchnote${all.length === 1 ? "" : "s"}`
                  : `${visible.length} of ${all.length} sketchnotes`}
              </p>
              {unscanned.length > 0 && !ocrProgress && (
                <button
                  type="button"
                  onClick={() => void runOcrQueue(unscanned, tags.map((t) => t.tag))}
                  className="tap inline-flex items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-sm font-medium text-ink-soft hover:bg-paper-deep"
                  data-testid="scan-all-ocr-btn"
                >
                  <ScanText aria-hidden className="h-4 w-4 text-accent" />
                  Scan handwriting ({unscanned.length})
                </button>
              )}
            </div>
          </section>
        )}

        {notes === null ? (
          <p className="mt-10 text-center text-ink-soft">Opening your library…</p>
        ) : all.length === 0 ? (
          <section className="mx-auto mt-8 max-w-xl rounded-3xl border-2 border-dashed border-line bg-card/70 px-6 py-12 text-center">
            <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-accent-soft text-accent-dark">
              <Upload aria-hidden className="h-8 w-8" />
            </span>
            <h1 className="mt-4 text-2xl font-semibold">Your sketchnote library is empty</h1>
            <p className="mt-2 text-ink-soft">
              Add scanned sketchnotes as PDFs or page photos (PNG, JPG, WebP). Drag them here, tap Choose files, or tap
              Scan page to photograph a paper page. Everything stays on this device and works offline.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                className="tap rounded-xl bg-accent px-6 font-semibold text-white hover:bg-accent-dark"
                onClick={() => fileInput.current?.click()}
              >
                Choose files
              </button>
              <button
                type="button"
                className="tap inline-flex items-center gap-1.5 rounded-xl border border-line bg-card px-5 font-semibold hover:bg-paper-deep"
                onClick={() => setScanning(true)}
              >
                <Camera aria-hidden className="h-5 w-5" /> Scan page
              </button>
            </div>
          </section>
        ) : visible.length === 0 ? (
          <p className="mt-10 text-center text-ink-soft">No sketchnotes match your search, tags, or notebook.</p>
        ) : view === "grid" ? (
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5" data-testid="gallery">
            {visible.map((note) => (
              <li
                key={note.id}
                className="group flex flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-sm transition hover:shadow-md"
                data-testid="sketchnote-card"
              >
                <Link href={`/view?id=${encodeURIComponent(note.id)}`} className="block" aria-label={`Open ${note.title}`}>
                  <Thumbnail note={note} className="aspect-[4/3] w-full border-b border-line" />
                </Link>
                <div className="flex flex-1 flex-col gap-1.5 p-3">
                  <Link href={`/view?id=${encodeURIComponent(note.id)}`} className="line-clamp-2 font-semibold leading-snug hover:underline">
                    {note.title}
                  </Link>
                  <p className="text-xs text-ink-faint">
                    {formatDate(note.date)} · {pageLabel(note.pageCount)}
                  </p>
                  {note.tags.includes("generated") && draftByNote[note.id] && (
                    <Link href={`/generate?draft=${encodeURIComponent(draftByNote[note.id]!)}`} className="text-sm font-semibold text-accent">
                      Edit layout
                    </Link>
                  )}
                  {note.source && <p className="line-clamp-1 text-sm text-ink-soft">{note.source}</p>}
                  {(() => {
                    const snippet = ocrMatchSnippet(note, search);
                    return snippet ? (
                      <p className="line-clamp-2 rounded-lg bg-paper px-2 py-1 text-xs text-ink-soft" data-testid="ocr-snippet">
                        <span className="font-medium text-accent-dark">Handwriting:</span> {snippet}
                      </p>
                    ) : null;
                  })()}
                  <TagList tags={note.tags} onTag={toggleTag} />
                  <div className="mt-auto flex justify-end gap-1 pt-1">
                    <button
                      type="button"
                      className="tap flex items-center justify-center rounded-lg text-ink-soft hover:bg-paper-deep"
                      aria-label={`Move ${note.title} to a notebook`}
                      onClick={() => setMoving(note)}
                    >
                      <BookMarked aria-hidden className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      className="tap flex items-center justify-center rounded-lg text-ink-soft hover:bg-paper-deep"
                      aria-label={`Edit details for ${note.title}`}
                      onClick={() => setEditing(note)}
                    >
                      <Pencil aria-hidden className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      className="tap flex items-center justify-center rounded-lg text-ink-soft hover:bg-red-50 hover:text-red-700"
                      aria-label={`Delete ${note.title}`}
                      onClick={() => setDeleting(note)}
                    >
                      <Trash2 aria-hidden className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <ul className="mt-4 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card" data-testid="list">
            {visible.map((note) => (
              <li key={note.id} className="flex items-center gap-3 p-3" data-testid="sketchnote-row">
                <Link href={`/view?id=${encodeURIComponent(note.id)}`} className="shrink-0" aria-label={`Open ${note.title}`}>
                  <Thumbnail note={note} className="h-20 w-16 rounded-lg border border-line sm:h-24 sm:w-20" />
                </Link>
                <div className="min-w-0 flex-1 space-y-1">
                  <Link href={`/view?id=${encodeURIComponent(note.id)}`} className="block truncate font-semibold hover:underline">
                    {note.title}
                  </Link>
                  <p className="truncate text-xs text-ink-faint">
                    {formatDate(note.date)} · {pageLabel(note.pageCount)} · {note.kind === "pdf" ? "PDF" : "Image"} ·{" "}
                    {formatBytes(note.fileSize)}
                  </p>
                  {note.source && <p className="truncate text-sm text-ink-soft">{note.source}</p>}
                  {(() => {
                    const snippet = ocrMatchSnippet(note, search);
                    return snippet ? (
                      <p className="truncate rounded-lg bg-paper px-2 py-0.5 text-xs text-ink-soft" data-testid="ocr-snippet">
                        <span className="font-medium text-accent-dark">Handwriting:</span> {snippet}
                      </p>
                    ) : null;
                  })()}
                  <TagList tags={note.tags} onTag={toggleTag} />
                </div>
                <div className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    className="tap flex items-center justify-center rounded-lg text-ink-soft hover:bg-paper-deep"
                    aria-label={`Move ${note.title} to a notebook`}
                    onClick={() => setMoving(note)}
                  >
                    <BookMarked aria-hidden className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    className="tap flex items-center justify-center rounded-lg text-ink-soft hover:bg-paper-deep"
                    aria-label={`Edit details for ${note.title}`}
                    onClick={() => setEditing(note)}
                  >
                    <Pencil aria-hidden className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    className="tap flex items-center justify-center rounded-lg text-ink-soft hover:bg-red-50 hover:text-red-700"
                    aria-label={`Delete ${note.title}`}
                    onClick={() => setDeleting(note)}
                  >
                    <Trash2 aria-hidden className="h-4 w-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>

      {editing && (
        <MetadataDialog
          note={editing}
          suggestions={[...(editing.suggestedTags ?? []), ...tags.map((t) => t.tag)]}
          notebooks={notebooks}
          onSave={(patch) => saveEdit(editing, patch)}
          onClose={() => setEditing(null)}
        />
      )}
      {moving && (
        <MoveToNotebookDialog
          note={moving}
          notebooks={notebooks}
          onMove={(notebookId) => moveNote(moving, notebookId)}
          onClose={() => setMoving(null)}
        />
      )}
      {creatingNotebook && (
        <NotebookEditorDialog
          title="New notebook"
          confirmLabel="Create notebook"
          onSave={createNotebook}
          onClose={() => setCreatingNotebook(false)}
        />
      )}
      {renamingNotebook && (
        <NotebookEditorDialog
          title="Rename notebook"
          initialName={renamingNotebook.name}
          initialColor={renamingNotebook.color}
          confirmLabel="Save name"
          onSave={(values) => renameNotebook(renamingNotebook, values)}
          onClose={() => setRenamingNotebook(null)}
        />
      )}
      {managingNotebook && (
        <ManageNotebookDialog
          notebook={managingNotebook}
          notes={all}
          onRename={() => setRenamingNotebook(managingNotebook)}
          onSetCover={async (sketchnoteId) => {
            await getStore().updateNotebook(managingNotebook.id, { coverSketchnoteId: sketchnoteId ?? undefined });
            emitLibraryChange("notebook");
            await reload();
          }}
          onDelete={() => setDeletingNotebook(managingNotebook)}
          onClose={() => setManagingNotebook(null)}
        />
      )}
      {deletingNotebook && (
        <ConfirmDialog
          title="Delete this notebook?"
          message={`“${deletingNotebook.name}” will be removed. Its sketchnotes stay in the library and become Unfiled.`}
          confirmLabel="Delete notebook"
          onConfirm={() => confirmDeleteNotebook(deletingNotebook)}
          onClose={() => setDeletingNotebook(null)}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title="Delete this sketchnote?"
          message={`“${deleting.title}” and its file will be removed from this device. This cannot be undone.`}
          confirmLabel="Delete"
          onConfirm={() => confirmDelete(deleting)}
          onClose={() => setDeleting(null)}
        />
      )}
      {scanning && (
        <ScanDialog
          notebooks={notebooks}
          defaultNotebookId={notebookFilter}
          onClose={() => setScanning(false)}
          onSaved={(saved) => void onScansSaved(saved)}
        />
      )}
    </div>
  );
}
