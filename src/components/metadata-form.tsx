"use client";

import { useEffect, useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { normalizeTags } from "@/lib/library";
import { sortNotebooks } from "@/lib/library";
import type { Notebook, Sketchnote, SketchnotePatch } from "@/lib/types";

export interface MetadataValues {
  title: string;
  date: string;
  source: string;
  tags: string[];
  notes: string;
  /** Empty string means Unfiled. */
  notebookId: string;
}

export function valuesFrom(note: Sketchnote): MetadataValues {
  return {
    title: note.title,
    date: note.date,
    source: note.source,
    tags: [...note.tags],
    notes: note.notes,
    notebookId: note.notebookId ?? "",
  };
}

export function patchFromValues(values: MetadataValues): SketchnotePatch {
  return {
    title: values.title,
    date: values.date,
    source: values.source,
    tags: values.tags,
    notes: values.notes,
    notebookId: values.notebookId || null,
  };
}

export function MetadataFields({
  values,
  onChange,
  suggestions = [],
  notebooks = [],
  idPrefix,
}: {
  values: MetadataValues;
  onChange: (values: MetadataValues) => void;
  suggestions?: string[];
  notebooks?: Notebook[];
  idPrefix?: string;
}) {
  const autoId = useId();
  const prefix = idPrefix ?? autoId;
  const [tagText, setTagText] = useState(values.tags.join(", "));
  const lastTags = useRef(values.tags.join(", "));

  // Keep the text field in sync when the parent swaps in another sketchnote.
  useEffect(() => {
    const joined = values.tags.join(", ");
    if (joined !== lastTags.current && normalizeTags(tagText).join(", ") !== joined) {
      setTagText(joined);
    }
    lastTags.current = joined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values.tags]);

  const set = (patch: Partial<MetadataValues>) => onChange({ ...values, ...patch });
  const inputClass =
    "tap w-full rounded-xl border border-line bg-card px-3 py-2 text-base text-ink placeholder:text-ink-faint";
  const labelClass = "mb-1 block text-sm font-medium text-ink-soft";
  const unused = suggestions.filter((tag) => !values.tags.includes(tag)).slice(0, 12);

  return (
    <div className="grid gap-4">
      <div>
        <label className={labelClass} htmlFor={`${prefix}-title`}>
          Title
        </label>
        <input
          id={`${prefix}-title`}
          className={inputClass}
          value={values.title}
          onChange={(e) => set({ title: e.target.value })}
          autoComplete="off"
        />
      </div>
      <div>
        <label className={labelClass} htmlFor={`${prefix}-notebook`}>
          Notebook
        </label>
        <select
          id={`${prefix}-notebook`}
          className={inputClass}
          value={values.notebookId}
          onChange={(e) => set({ notebookId: e.target.value })}
          data-testid="notebook-select"
        >
          <option value="">Unfiled</option>
          {sortNotebooks(notebooks).map((notebook) => (
            <option key={notebook.id} value={notebook.id}>
              {notebook.name}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={labelClass} htmlFor={`${prefix}-date`}>
            Date
          </label>
          <input
            id={`${prefix}-date`}
            type="date"
            className={inputClass}
            value={values.date}
            onChange={(e) => set({ date: e.target.value })}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor={`${prefix}-source`}>
            Source <span className="font-normal text-ink-faint">(book, talk, podcast, meeting)</span>
          </label>
          <input
            id={`${prefix}-source`}
            className={inputClass}
            value={values.source}
            onChange={(e) => set({ source: e.target.value })}
            autoComplete="off"
          />
        </div>
      </div>
      <div>
        <label className={labelClass} htmlFor={`${prefix}-tags`}>
          Tags <span className="font-normal text-ink-faint">(separate with commas)</span>
        </label>
        <input
          id={`${prefix}-tags`}
          className={inputClass}
          value={tagText}
          onChange={(e) => {
            setTagText(e.target.value);
            set({ tags: normalizeTags(e.target.value) });
          }}
          onBlur={() => setTagText(normalizeTags(tagText).join(", "))}
          autoComplete="off"
        />
        {values.tags.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Current tags">
            {values.tags.map((tag) => (
              <li key={tag} className="rounded-full bg-accent-soft px-2.5 py-0.5 text-sm text-accent-dark">
                {tag}
              </li>
            ))}
          </ul>
        )}
        {unused.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-ink-faint">Add:</span>
            {unused.map((tag) => (
              <button
                key={tag}
                type="button"
                className="min-h-8 rounded-full border border-line bg-paper px-2.5 py-0.5 text-sm text-ink-soft hover:bg-paper-deep"
                onClick={() => {
                  const next = normalizeTags([...values.tags, tag]);
                  setTagText(next.join(", "));
                  set({ tags: next });
                }}
              >
                + {tag}
              </button>
            ))}
          </div>
        )}
      </div>
      <div>
        <label className={labelClass} htmlFor={`${prefix}-notes`}>
          Notes <span className="font-normal text-ink-faint">(short summary)</span>
        </label>
        <textarea
          id={`${prefix}-notes`}
          className={`${inputClass} min-h-24 resize-y`}
          value={values.notes}
          onChange={(e) => set({ notes: e.target.value })}
          rows={3}
        />
      </div>
    </div>
  );
}

export function MetadataDialog({
  note,
  suggestions,
  notebooks = [],
  onSave,
  onClose,
}: {
  note: Sketchnote;
  suggestions: string[];
  notebooks?: Notebook[];
  onSave: (patch: SketchnotePatch) => Promise<void>;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [values, setValues] = useState<MetadataValues>(() => valuesFrom(note));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="edit-metadata-title"
      onClose={onClose}
      onCancel={onClose}
      className="m-auto w-[min(94vw,36rem)] rounded-2xl border border-line bg-card p-0 text-ink shadow-2xl backdrop:bg-black/40"
    >
      <form
        method="dialog"
        className="flex max-h-[88dvh] flex-col"
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          setError(null);
          try {
            await onSave(patchFromValues(values));
            ref.current?.close();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Could not save changes.");
            setSaving(false);
          }
        }}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 id="edit-metadata-title" className="text-lg font-semibold">
            Edit details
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
        <div className="overflow-y-auto px-5 py-4">
          <MetadataFields values={values} onChange={setValues} suggestions={suggestions} notebooks={notebooks} />
          {error && (
            <p role="alert" className="mt-3 text-sm text-red-700">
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
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => Promise<void> | void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="confirm-title"
      onClose={onClose}
      className="m-auto w-[min(92vw,28rem)] rounded-2xl border border-line bg-card p-5 text-ink shadow-2xl backdrop:bg-black/40"
    >
      <h2 id="confirm-title" className="text-lg font-semibold">
        {title}
      </h2>
      <p className="mt-2 text-ink-soft">{message}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          className="tap rounded-xl border border-line px-4 font-medium hover:bg-paper-deep"
          onClick={() => ref.current?.close()}
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={busy}
          className="tap rounded-xl bg-red-700 px-4 font-semibold text-white hover:bg-red-800 disabled:opacity-60"
          onClick={async () => {
            setBusy(true);
            await onConfirm();
            ref.current?.close();
          }}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
