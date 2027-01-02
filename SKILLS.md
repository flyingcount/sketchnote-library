# SKILLS.md: engineering and coding-agent guidelines

Practical rules for people and AI coding agents working on **Sketchnote Library**. Read this together with [docs/v1-spec.md](docs/v1-spec.md).

## 1. Modularity and boundaries

- **Pure domain logic lives in `src/lib/`.** Tag normalisation, search, sorting, dates, and file checks (`library.ts`, `files.ts`), viewer maths (`viewer.ts`), and practice deck/session helpers (`practice.ts`) must not touch React, the DOM, or storage, so they stay unit-testable.
- **Storage goes through the `SketchnoteStore` interface** (`src/lib/storage.ts`). UI components call `getStore()` and never open IndexedDB directly. A future cloud-sync adapter (for example Supabase) implements the same interface.
- **Canvas and PDF processing** lives in dedicated helpers (`src/lib/pdf.ts`, `src/lib/pdf-canvas.ts` for iPad canvas limits, `src/lib/pdf-polyfills.mjs` for Safari 16, `src/lib/snip-cleanup.ts`, the Phase 4B scanner modules `scan-detect.ts`, `scan-warp.ts`, and `scan-cleanup.ts`, and the Phase 4D modules `icon-recolor.ts`, `icon-trace.ts`, and `zip.ts`). Keep pixel algorithms pure where possible (operate on `ImageData`-like buffers) so they can be tested without a browser. The pdf.js worker entry must load `pdf-polyfills.mjs` before the legacy worker, because the worker has its own global scope.
- **UI components stay thin** (`src/components/`). They render state and call domain and storage functions; they do not contain business rules.
- **Stay separate** from Sheet Music Library and Practice Pal. Do not import their code or share their databases, accounts, or storage keys.
- **Automatic OneDrive sync** lives in `src/lib/auto-sync.ts` (pure scheduler, lock lease, and “should sync” helpers) and `src/lib/library-events.ts`. UI emits `emitLibraryChange` after successful store writes. The hook in `src/components/use-auto-sync.ts` is the only place that wires those helpers to tokens and `syncWithOneDrive`.

## 2. Security and privacy

- **Validate uploads**: check the declared type, enforce the size limit, and sniff magic bytes (`validateUpload`). Reject anything that is not a real PDF, PNG, JPG, or WebP. Validate imported backups (`parseBackup`) before writing them.
- **Never use `dangerouslySetInnerHTML`.** Render user text (titles, tags, notes, file names) as plain React text.
- **Sanitise inputs and URLs**: normalise tags and metadata on write; only create object URLs from Blobs stored on the device; never navigate to or fetch URLs taken from file contents.
- **No secrets** in client bundles or git. Phase 1 needs none. Azure Generate keys, endpoint, passphrase, and cookie secret live only in Vercel server environment variables named `SKETCHNOTE_*`. Never add a `NEXT_PUBLIC_` prefix. `.env.example` lists names only.
- **Service worker**: only handle same-origin GET requests, never cache `/api/` requests or mutations, never cache `/version.json` or `/sw.js`, and never cache cross-origin responses. Unhashed `/pdfjs/` files are network-first so a Safari 16 home-screen app does not keep an old PDF worker.
- **Headers**: keep the service worker uncached (`Cache-Control: no-store`) and serve the manifest with the correct content type. Keep `/version.json` uncached as well, and never let the service worker store it. The Content-Security-Policy lives in `src/lib/content-security-policy.ts`. `connect-src` must allow Microsoft login, Graph, and the OneDrive/SharePoint hosts used by `/content` redirects and upload sessions.
- Sketchnotes are personal. Do not add analytics or upload scans anywhere without an explicit user action.

## 3. Domain ontology and ubiquitous language

Use these names in types, file names, storage keys, tests, and UI copy.

| Term | Meaning |
| --- | --- |
| **Sketchnote** | One scanned sketchnote: a PDF (one or more pages) or a single page image, plus its metadata. |
| **Page** | One page of a Sketchnote, numbered from 1. Images have one Page. |
| **Tag** | A normalised label (trimmed, lowercase) used for filtering. |
| **Library** | All Sketchnotes stored on this device. |
| **Backup** | A JSON export of the Library, including original files and thumbnails. |
| **Paper boost** | The non-destructive viewer toggle that brightens dull scans. |
| **IconSnip** | (Phase 2) A hand-drawn icon snipped from a Page, stored with transparent background. Stored in `snipped_icons`. |
| **Palette** | (Phase 2) The searchable collection of IconSnips. |
| **PaperCleanupSettings** | (Phase 2) Settings for paper-to-transparent removal, such as the shading-preservation strength. |
| **CheatSheet** | (Phase 3) A printable A4 / Letter page of Palette icons. |
| **Auto-sync** | (Phase 4A) Quiet OneDrive sync on open, on return to the app, and shortly after local library changes. Default on when connected. |
| **Scan page** | (Phase 4B) Built-in camera scanner: photograph a paper page, straighten the four corners, clean the paper, and save a JPEG Sketchnote tagged `scan`. A batch of two or more pages can save as separate JPEG pages or as one PDF Sketchnote. |
| **Notebook** | (Phase 4C) A named collection of Sketchnotes, such as Books, Meetings, Talks, or Music. A Sketchnote belongs to at most one Notebook; otherwise it is Unfiled. Stored in `notebooks`. |
| **Ink recolour** | (Phase 4D) A non-destructive Palette preview and export tint (Original, Charcoal, Navy, Terracotta, White). The stored IconSnip PNG is never rewritten. Last choice is kept in `sketchnote-library.palette.ink.v1`. |
| **Icon SVG** | (Phase 4D) A PowerPoint-ready vector tracing of an IconSnip, generated on demand from the master PNG. Paths use a tight `viewBox` and a single fill; no embedded raster. |
| **Icon ZIP** | (Phase 4D) A store-mode ZIP of the Palette icons currently visible, as PNG, SVG, or both, in the selected ink colour. |
| **Practice** | (Phase 4E) Visual vocabulary recall of the user's own Palette icons at `/practice`. Per-icon scores live in `sketchnote-library.practice.stats.v1` and are not synced. |
| **Generate** | (Phase 5) `/generate`: paste text, choose an article PDF, or paste a YouTube link; copy a prompt; open Gemini or Copilot; paste the answer back. Optional Azure Generate can outline pasted text, a PDF extract, or a YouTube transcript after a passphrase unlock. **How Generate works** (`/generate/help`) is the in-app guide. |
| **Handoff** | (Phase 5A) Copy-and-paste round trip with Gemini or Copilot. The app cannot type into those apps or read their screens. No Azure setup. |
| **Azure Generate** | (Phase 5C–5D) Optional locked path. The browser calls `/api/generate/*`. The Azure key, endpoint, and passphrase stay in Vercel server env vars. Long sources are read in parts. YouTube transcript fetches are capped per IP. |
| **Outline** | (Phase 5A) Title, 5 to 12 short ideas, links, and flow (`linear`, `radial`, or `grid`). An explicit list keeps every item, up to 12. Other crowded sources group into 5 to 8 themes. Optional `sourceItemCount` shows how many items the source had. Icon ids are matched on the device. An optional `structure` suggests the overall sketchnote layout. |
| **Layout preview** | (Phase 5E) A deterministic one-page A4 drawing of the outline. Structure picks the starting template; Paul can switch Radial, Linear flow, or Grid. Boxes use matched Palette icons or an empty frame. |
| **Generated draft** | (Phase 5G) The editable layout saved with a generated sketchnote in `generated_drafts`. **Edit layout** reopens it. OneDrive syncs it with the optional `generatedDrafts` manifest key. |
| **Draw on paper** | (Phase 5H) A light printable draft: A4 or Letter, portrait or landscape, faint guides, outline only, checklist, print, PDF, and a reference view. |

Storage names: database `sketchnote-library`; stores `sketchnotes`, `files`, `thumbnails`, `snipped_icons`, `notebooks`, `generate_session`, `generated_drafts`. OneDrive keys keep the `sketchnote-library.onedrive.` prefix, including `sketchnote-library.onedrive.sync-lock.v1`. Palette ink preference: `sketchnote-library.palette.ink.v1`. Practice stats: `sketchnote-library.practice.stats.v1` (device-only, not synced). The in-progress Generate draft lives in `generate_session` on this device only; it is not synced and not included in backups. A saved generated page also keeps a `generated_drafts` record, and that draft syncs with OneDrive.

## 4. Testing and verification

- Write **unit tests (Vitest)** for pure domain logic, the storage wrapper (with `fake-indexeddb`), file validation, viewer maths, and public PWA assets.
- Before every pull request, run and pass with zero errors:
  ```bash
  npm run lint
  npm run typecheck
  npm test
  npm run build
  ```
- Do **real browser checks** for anything involving PDF rendering, canvas, thumbnails, IndexedDB persistence, or the service worker: run the built app, upload a sample PDF and image, and check the gallery, filters, viewer, and offline reload.
- Add a regression test when fixing a bug.

## 5. iPad, mobile ergonomics, and accessibility

- Touch targets at least 44 × 44 px (`.tap`), with comfortable spacing for fingers and Apple Pencil.
- Support keyboard (arrow keys, Page Up / Down, Home / End, + / −) and screen readers (labels on icon buttons, `aria-pressed`, live regions for status messages).
- Keep visible focus styles and sufficient colour contrast.
- Layouts must work in portrait and landscape on phone, iPad, and desktop, and respect safe-area insets.
- **Offline first**: the Library, viewer, Palette, Cheat-sheets, Practice, Generate, and the Scan page flow must open without a connection after the first visit. Gemini, Copilot, and Azure Generate still need the network.

## 6. Git and pull request hygiene

- Small, focused pull requests with plain-English descriptions of what changed and how it was checked.
- Work on a feature branch; **a human merges**. Do not merge your own pull requests unless asked.
- Never rewrite or delete release tags, and never force-push shared branches.
- Commit as the repository owner identity used for this project.
- Write setup and install docs in plain, explicit, tap-by-tap steps for non-developers.
- Keep `README.md`, `docs/v1-spec.md`, and this file up to date when behaviour changes.

## 7. Audits

Codebase audits are run externally by the standalone Code Auditor agent, which is independent of this repo. Its audit passes are read-only and produce an `AUDIT_IMPROVEMENTS.md` report; the audit kit itself is not committed into this repo.
