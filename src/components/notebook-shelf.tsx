"use client";

import { useEffect, useId, useRef, useState } from "react";
import { BookMarked, MoreHorizontal, Plus, X } from "lucide-react";
import { coverNoteForNotebook, matchesNotebook, sortNotebooks } from "@/lib/library";
import { getStore } from "@/lib/storage";
import type { Notebook, NotebookFilter, Sketchnote } from "@/lib/types";

export const NOTEBOOK_COLORS = ["#b4542a", "#1e3a5f", "#3d6b4f", "#8a5a2b", "#2b2620"] as const;

function CoverThumb({ note }: { note: Sketchnote | null }) {
  const [url, setUrl] = useState<string | null>(null);
  const noteId = note?.id;
  const version = note?.updatedAt;
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    if (!noteId) return;
    getStore()
      .getThumbnail(noteId)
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
  }, [noteId, version]);
  if (noteId && url) {
    // Blob URLs from IndexedDB; next/image cannot optimise them.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" className="h-12 w-10 rounded-md border border-line bg-white object-contain" />;
  }
  return (
    <span className="flex h-12 w-10 items-center justify-center rounded-md border border-line bg-paper-deep text-ink-faint" aria-hidden>
      <BookMarked className="h-5 w-5" />
    </span>
  );
}

export function NotebookShelf({
  notes,
  notebooks,
  filter,
  onFilter,
  onCreate,
  onManage,
}: {
  notes: Sketchnote[];
  notebooks: Notebook[];
  filter: NotebookFilter;
  onFilter: (filter: NotebookFilter) => void;
  onCreate: () => void;
  onManage: (notebook: Notebook) => void;
}) {
  const ordered = sortNotebooks(notebooks);
  const counts = {
    byId: Object.fromEntries(
      notebooks.map((notebook) => [notebook.id, notes.filter((note) => note.notebookId === notebook.id).length]),
    ) as Record<string, number>,
  };
  const knownIds = notebooks.map((notebook) => notebook.id);
  const unfiledCount = notes.filter((note) => matchesNotebook(note, "unfiled", knownIds)).length;

  return (
    <section aria-label="Notebooks" className="space-y-2" data-testid="notebook-shelf">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-ink-soft">Notebooks</h2>
        <button
          type="button"
          className="tap inline-flex items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-sm font-medium hover:bg-paper-deep"
          onClick={onCreate}
          data-testid="new-notebook"
        >
          <Plus aria-hidden className="h-4 w-4" /> New notebook
        </button>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Filter by notebook">
        <ShelfChip
          label="All"
          count={notes.length}
          pressed={filter === "all"}
          onClick={() => onFilter("all")}
          testId="notebook-all"
        />
        <ShelfChip
          label="Unfiled"
          count={unfiledCount}
          pressed={filter === "unfiled"}
          onClick={() => onFilter("unfiled")}
          testId="notebook-unfiled"
        />
        {ordered.map((notebook) => {
          const cover = coverNoteForNotebook(notebook, notes);
          const count = counts.byId[notebook.id] ?? 0;
          const active = filter === notebook.id;
          return (
            <div
              key={notebook.id}
              className={`flex min-w-[11.5rem] shrink-0 items-center gap-2 rounded-2xl border px-2 py-1.5 ${
                active ? "border-accent bg-accent-soft" : "border-line bg-card"
              }`}
            >
              <button
                type="button"
                aria-pressed={active}
                aria-label={`${notebook.name}, ${count} sketchnote${count === 1 ? "" : "s"}`}
                className="tap flex min-w-0 flex-1 items-center gap-2 rounded-xl px-1 text-left"
                onClick={() => onFilter(notebook.id)}
                data-testid={`notebook-${notebook.id}`}
              >
                <span
                  className="h-10 w-1.5 shrink-0 rounded-full"
                  style={{ background: notebook.color || "var(--color-accent)" }}
                  aria-hidden
                />
                <CoverThumb key={cover?.id ?? `${notebook.id}-empty`} note={cover} />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{notebook.name}</span>
                  <span className="block text-xs text-ink-faint">
                    {count} sketchnote{count === 1 ? "" : "s"}
                  </span>
                </span>
              </button>
              <button
                type="button"
                className="tap flex items-center justify-center rounded-lg text-ink-soft hover:bg-paper-deep"
                aria-label={`Manage notebook ${notebook.name}`}
                onClick={() => onManage(notebook)}
                data-testid={`manage-notebook-${notebook.id}`}
              >
                <MoreHorizontal aria-hidden className="h-5 w-5" />
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function ShelfChip({
  label,
  count,
  pressed,
  onClick,
  testId,
}: {
  label: string;
  count: number;
  pressed: boolean;
  onClick: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      data-testid={testId}
      className={`tap flex min-w-[6.5rem] shrink-0 flex-col items-start justify-center rounded-2xl border px-3 py-1.5 text-left ${
        pressed ? "border-accent bg-accent text-white" : "border-line bg-card text-ink hover:bg-paper-deep"
      }`}
    >
      <span className="text-sm font-semibold">{label}</span>
      <span className={`text-xs ${pressed ? "text-white/80" : "text-ink-faint"}`}>
        {count} sketchnote{count === 1 ? "" : "s"}
      </span>
    </button>
  );
}

export function NotebookEditorDialog({
  title,
  initialName = "",
  initialColor = NOTEBOOK_COLORS[0],
  confirmLabel,
  onSave,
  onClose,
}: {
  title: string;
  initialName?: string;
  initialColor?: string;
  confirmLabel: string;
  onSave: (values: { name: string; color: string }) => Promise<void>;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const nameId = useId();
  const [name, setName] = useState(initialName);
  const [color, setColor] = useState(initialColor);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="notebook-editor-title"
      onClose={onClose}
      onCancel={onClose}
      className="m-auto w-[min(94vw,28rem)] rounded-2xl border border-line bg-card p-0 text-ink shadow-2xl backdrop:bg-black/40"
    >
      <form
        className="flex flex-col"
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          setError(null);
          try {
            await onSave({ name, color });
            ref.current?.close();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Could not save this notebook.");
            setSaving(false);
          }
        }}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 id="notebook-editor-title" className="text-lg font-semibold">
            {title}
          </h2>
          <button
            type="button"
            className="tap flex items-center justify-center rounded-full hover:bg-paper-deep"
            aria-label="Close"
            onClick={() => ref.current?.close()}
          >
            <X aria-hidden className="h-5 w-5" />
          </button>
        </div>
        <div className="space-y-4 px-5 py-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-ink-soft" htmlFor={nameId}>
              Notebook name
            </label>
            <input
              id={nameId}
              className="tap w-full rounded-xl border border-line bg-card px-3 py-2 text-base"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="off"
              data-testid="notebook-name"
              required
            />
          </div>
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-ink-soft">Colour</legend>
            <div className="flex flex-wrap gap-2">
              {NOTEBOOK_COLORS.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  aria-label={`Use colour ${swatch}`}
                  aria-pressed={color === swatch}
                  className={`tap h-11 w-11 rounded-full border-2 ${color === swatch ? "border-ink" : "border-line"}`}
                  style={{ background: swatch }}
                  onClick={() => setColor(swatch)}
                />
              ))}
            </div>
          </fieldset>
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
          <button
            type="button"
            className="tap rounded-xl border border-line px-4 font-medium hover:bg-paper-deep"
            onClick={() => ref.current?.close()}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="tap rounded-xl bg-accent px-5 font-semibold text-white hover:bg-accent-dark disabled:opacity-60"
            data-testid="save-notebook"
          >
            {saving ? "Saving…" : confirmLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function MoveToNotebookDialog({
  note,
  notebooks,
  onMove,
  onClose,
}: {
  note: Sketchnote;
  notebooks: Notebook[];
  onMove: (notebookId: string | null) => Promise<void>;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const selectId = useId();
  const [notebookId, setNotebookId] = useState(note.notebookId ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="move-notebook-title"
      onClose={onClose}
      onCancel={onClose}
      className="m-auto w-[min(94vw,28rem)] rounded-2xl border border-line bg-card p-0 text-ink shadow-2xl backdrop:bg-black/40"
    >
      <form
        className="flex flex-col"
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          setError(null);
          try {
            await onMove(notebookId || null);
            ref.current?.close();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Could not move this sketchnote.");
            setSaving(false);
          }
        }}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 id="move-notebook-title" className="text-lg font-semibold">
            Move to notebook…
          </h2>
          <button
            type="button"
            className="tap flex items-center justify-center rounded-full hover:bg-paper-deep"
            aria-label="Close"
            onClick={() => ref.current?.close()}
          >
            <X aria-hidden className="h-5 w-5" />
          </button>
        </div>
        <div className="space-y-3 px-5 py-4">
          <p className="text-sm text-ink-soft">Choose a notebook for “{note.title}”.</p>
          <label className="mb-1 block text-sm font-medium text-ink-soft" htmlFor={selectId}>
            Notebook
          </label>
          <select
            id={selectId}
            className="tap w-full rounded-xl border border-line bg-card px-3 text-base"
            value={notebookId}
            onChange={(e) => setNotebookId(e.target.value)}
            data-testid="move-notebook-select"
          >
            <option value="">Unfiled</option>
            {sortNotebooks(notebooks).map((notebook) => (
              <option key={notebook.id} value={notebook.id}>
                {notebook.name}
              </option>
            ))}
          </select>
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
          <button
            type="button"
            className="tap rounded-xl border border-line px-4 font-medium hover:bg-paper-deep"
            onClick={() => ref.current?.close()}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="tap rounded-xl bg-accent px-5 font-semibold text-white hover:bg-accent-dark disabled:opacity-60"
            data-testid="confirm-move-notebook"
          >
            {saving ? "Moving…" : "Move"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function ManageNotebookDialog({
  notebook,
  notes,
  onRename,
  onSetCover,
  onDelete,
  onClose,
}: {
  notebook: Notebook;
  notes: Sketchnote[];
  onRename: () => void;
  onSetCover: (sketchnoteId: string | null) => Promise<void>;
  onDelete: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const members = notes.filter((note) => note.notebookId === notebook.id);
  const [coverId, setCoverId] = useState(notebook.coverSketchnoteId ?? "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="manage-notebook-title"
      onClose={onClose}
      onCancel={onClose}
      className="m-auto w-[min(94vw,28rem)] rounded-2xl border border-line bg-card p-0 text-ink shadow-2xl backdrop:bg-black/40"
    >
      <div className="flex items-center justify-between border-b border-line px-5 py-3">
        <h2 id="manage-notebook-title" className="text-lg font-semibold">
          {notebook.name}
        </h2>
        <button
          type="button"
          className="tap flex items-center justify-center rounded-full hover:bg-paper-deep"
          aria-label="Close"
          onClick={() => ref.current?.close()}
        >
          <X aria-hidden className="h-5 w-5" />
        </button>
      </div>
      <div className="space-y-4 px-5 py-4">
        <button
          type="button"
          className="tap w-full rounded-xl border border-line px-4 text-left font-medium hover:bg-paper-deep"
          onClick={() => {
            ref.current?.close();
            onRename();
          }}
          data-testid="rename-notebook"
        >
          Rename notebook
        </button>
        <div>
          <label className="mb-1 block text-sm font-medium text-ink-soft" htmlFor="notebook-cover">
            Cover
          </label>
          <select
            id="notebook-cover"
            className="tap w-full rounded-xl border border-line bg-card px-3 text-base"
            value={coverId}
            onChange={(e) => setCoverId(e.target.value)}
            data-testid="notebook-cover-select"
          >
            <option value="">Most recent sketchnote</option>
            {members.map((note) => (
              <option key={note.id} value={note.id}>
                {note.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="tap mt-2 rounded-xl border border-line px-4 font-medium hover:bg-paper-deep disabled:opacity-60"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              await onSetCover(coverId || null);
              setSaving(false);
              ref.current?.close();
            }}
            data-testid="save-notebook-cover"
          >
            {saving ? "Saving…" : "Save cover"}
          </button>
        </div>
        <button
          type="button"
          className="tap w-full rounded-xl border border-red-200 px-4 text-left font-medium text-red-800 hover:bg-red-50"
          onClick={() => {
            ref.current?.close();
            onDelete();
          }}
          data-testid="delete-notebook"
        >
          Delete notebook
        </button>
        <p className="text-xs text-ink-faint">Deleting a notebook keeps its sketchnotes and moves them to Unfiled.</p>
      </div>
    </dialog>
  );
}
