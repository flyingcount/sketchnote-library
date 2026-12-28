# Sketchnote Library v2 — Enhancements Implementation Plan

Status: **ready to implement**. Audience: Cursor Cloud Agents (and humans) working in `flyingcount/sketchnote-library`.

This plan adds six enhancements in **five independent PR phases** (4A → 4E). Implement **one phase per pull request**, in order, starting with **Phase 4A**. Never combine phases.

---

## 0. Standing rules and architecture constraints (read first)

1. **100% standalone client-side PWA.** No backend server, no database server, no API routes, no client secrets, no analytics. Everything runs in the browser (Next.js static app on Vercel). The only network calls allowed are the existing Microsoft identity / Microsoft Graph calls made after explicit user sign-in (`src/lib/onedrive-auth.ts`, `src/lib/onedrive-graph.ts`).
2. **Zero coupling to Paul's other repos** (Sheet Music Library, Practice Pal, Zulu Time Converter, Hold Navigator, etc.). Do not import their code or share databases, accounts, or storage keys. All storage keys keep the `sketchnote-library.` prefix.
3. **Never merge pull requests.** Open one focused PR per phase against `main` with a plain-English description of what changed and how it was checked. Paul merges.
4. **Follow [`SKILLS.md`](../SKILLS.md)** in full, especially:
   - Pure domain / pixel logic lives in `src/lib/` (no React, DOM, or storage), operating on `PixelBuffer`-style buffers (see `src/lib/snip-cleanup.ts`) so it is unit-testable in Vitest.
   - UI components in `src/components/` stay thin; all persistence goes through the `SketchnoteStore` interface via `getStore()` (`src/lib/storage.ts`). Never open IndexedDB directly from components.
   - Validate every file that enters the library with `validateUpload` (`src/lib/files.ts`, declared type + size limit `MAX_UPLOAD_BYTES` + magic-byte sniffing). Scanner output must pass the same check.
   - No `dangerouslySetInnerHTML`; render user text as plain React text.
   - Touch targets ≥ 44 × 44 px using the `.tap` class; labels on icon buttons, `aria-pressed` on toggles, live regions (`aria-live="polite"`) for status text; keyboard support; portrait + landscape on phone, iPad, desktop; safe-area insets.
   - Keep the warm paper-and-ink theme from `src/app/globals.css` (paper backgrounds, charcoal ink, terracotta accent). No new UI frameworks.
   - Offline first: Library, viewer, Palette, and the new `/practice` route must open offline after the first visit. Keep `public/sw.js` rules intact (same-origin GET only, never cache cross-origin or mutations); add any new route to its precache list if it has one.
5. **Backward compatibility with v1 data is mandatory.**
   - IndexedDB database `sketchnote-library` (`DB_VERSION = 1` today; stores `sketchnotes`, `files`, `thumbnails`, `snipped_icons`). Any schema change bumps `DB_VERSION` and the `onupgradeneeded` handler must only *add* stores/indexes guarded by `objectStoreNames.contains`, never drop or rewrite existing data.
   - New fields on `Sketchnote` / `SnippedIcon` (`src/lib/types.ts`) must be **optional**. `coerceSketchnote`, `parseBackup`, `coerceIcon`, `parseIconBackup` must accept v1 backups unchanged and ignore unknown fields safely.
   - OneDrive manifest (`OneDriveSyncManifest` in `src/lib/onedrive-sync.ts`, `MANIFEST_VERSION = 1`, stored in the `.sketchnote-sync` subfolder): only add **optional** keys. `parseSyncManifest` must keep reading v1 manifests, and older app builds reading a newer manifest must not lose data (unknown keys are preserved where feasible or simply ignored). Do not bump `version` unless a breaking change is unavoidable (it should not be).
   - Tombstones stay in `SyncTombstones` (`src/lib/onedrive-tombstones.ts`, key `sketchnote-library.onedrive.tombstones.v1`); extend with optional maps only.
6. **Dependencies:** prefer zero new runtime dependencies. If one is truly needed, it must be small, MIT/Apache-licensed, actively maintained, tree-shakeable, and justified in the PR description.
7. **Docs:** update `README.md` (plain tap-by-tap steps for non-developers), `docs/v1-spec.md` (or a short v2 section), and `SKILLS.md` ontology table when behaviour or terms change.

### Verification required before opening every PR

```bash
npm ci            # if node_modules is missing
npm run lint
npm run typecheck
npm test
npm run build
```

All must pass with zero errors. Then run the built app (`npm run start`, port 43210) and do **headless Chrome checks with Playwright** at three viewports — desktop (1280×800), iPad (820×1180, touch), phone (390×844, touch) — covering the phase's new flow plus a regression pass: upload a sample PDF and image, gallery + filters, viewer, Palette, offline reload (service worker). Note results in the PR description. Microsoft sign-in cannot be automated: mock Graph with `fetchFn` in unit tests and stub the session in browser checks.

---

## Execution order

| Order | Phase | PR branch | Enhancement |
| --- | --- | --- | --- |
| **1 (start here)** | **4A** | `feat/4a-auto-onedrive-sync` | Automatic OneDrive sync |
| 2 | 4B | `feat/4b-camera-scanner` | Built-in phone & tablet camera scanner |
| 3 | 4C | `feat/4c-notebooks` | Notebooks / Collections |
| 4 | 4D | `feat/4d-icon-recolour-zip` | One-tap icon recolouring + bulk icon ZIP export + PowerPoint-ready SVG export |
| 5 | 4E | `feat/4e-practice-mode` | Visual vocabulary practice mode |

Each phase branches off the latest `origin/main`. If an earlier phase PR is not merged yet, still branch off `main` and keep the phase independent (small, additive changes; resolve conflicts on rebase later). Do not stack unrelated phases in one PR.

---

## Phase 4A — Automatic OneDrive Sync (FIRST PR)

**Goal:** PC, iPad, and phone stay in sync without tapping **Sync now**.

### Behaviour
- **Sync on open:** when the app (Library, viewer, Palette) loads or becomes visible again (`visibilitychange` → visible, throttled to at most once per 60 s), run a quiet sync if: a OneDrive session exists (`readOneDriveSession`), `navigator.onLine` is true, auto-sync is enabled, and `getValidAccessToken` returns a token (valid or silently refreshed).
- **Debounced sync after local changes:** ~6 s (configurable 5–8 s constant) after any local add, metadata edit, OCR save, delete, icon snip, icon edit, or icon delete. Further changes within the window reset the timer.
- **Single-flight lock:** only one `syncWithOneDrive` runs at a time. A request during a running sync sets a `pending` flag so exactly one follow-up sync runs after the current one finishes (no racing, no unbounded queue). Also guard across tabs with a short-lived `localStorage` lease key `sketchnote-library.onedrive.sync-lock.v1` (timestamp + tab id, expires after 2 min) or `navigator.locks` when available.
- **Graceful fallback:** offline → skip silently and retry on the `online` event. Token refresh fails / re-login required (`OneDriveAuthError`) → no modal; show a small "Sign in again" badge on the header OneDrive button that opens the existing dialog. Graph errors → badge "Sync issue" with details in the dialog; manual **Sync now** keeps working exactly as today.
- **Toggle:** "Auto-sync" switch (`role="switch"`, `aria-checked`, 44 px) in `OneDriveDialog`, default **ON** when connected. Persist in `OneDriveConfig` as optional `autoSync?: boolean` (`undefined` = on) via `readOneDriveConfig`/`writeOneDriveConfig` (key `sketchnote-library.onedrive.config.v1`, stays backward compatible).
- **Status indicator:** subtle, non-blocking icon + short text next to the OneDrive header button: idle (last synced time on hover/`title`), syncing (spinner, `aria-live="polite"` "Syncing…"), done ("Synced"), offline, needs sign-in, error. No toasts that steal focus.
- After a background sync that pulled changes, refresh the visible lists (same path as `onSyncComplete`) without resetting scroll, search, or filters; queue local OCR for `summary.importedNotes` as the manual flow does.

### Implementation outline
- `src/lib/auto-sync.ts` (new, pure): `createSyncScheduler({ debounceMs, run, now, setTimer, clearTimer })` returning `{ requestSync(reason), notifyLocalChange(), isRunning(), dispose() }`; implements debounce + single-flight + pending follow-up; `shouldAutoSync({ session, online, autoSyncEnabled })` helper; lock-lease helpers taking a `StorageLike`.
- `src/lib/auto-sync.test.ts`: debounce resets, coalescing, single-flight with one follow-up, offline skip, auth-error → `needs-sign-in` state, lease expiry.
- Local-change notifications: emit from one place, e.g. a tiny event bus `src/lib/library-events.ts` (`emitLibraryChange(kind)` / `onLibraryChange(cb)` using `EventTarget`), called by the UI after successful `SketchnoteStore` writes (library-app, viewer-app, snip-dialog, palette-app, metadata-form). Do not put React in `src/lib`.
- `src/components/use-auto-sync.ts` (hook) wiring scheduler ↔ `getValidAccessToken` ↔ `syncWithOneDrive({ store: getStore(), ... })` and exposing status; reuse the dialog's existing `prepareFile` logic (extract to a shared helper if it lives inside `onedrive-dialog.tsx`).
- Mount the hook once in a shared place (e.g. `app-header.tsx` or a provider in `src/app/layout.tsx`) so it runs on `/`, `/view`, `/palette`, `/cheatsheet`.
- Make manual **Sync now** in `OneDriveDialog` go through the same scheduler (immediate run, respecting the lock).

### Acceptance
- Unit tests above pass; manual Sync now unchanged; no sync attempted when disconnected; no modal ever opens automatically.
- Browser check with a stubbed session + mocked Graph (route interception in Playwright): edit a title → one sync ~6 s later; three quick edits → one sync; status indicator updates; offline → indicator "Offline", no requests.

---

## Phase 4B — Built-in Phone & Tablet Camera Scanner

**Goal:** snap a paper page in the PWA, auto-straighten and clean it, save to the library.

### Behaviour
- "Scan page" button (camera icon, `.tap`) in the Library header next to Add.
- Capture sources: `<input type="file" accept="image/*" capture="environment">` (works on Android/iOS PWAs) plus a live camera view via `navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 3840 } } })` when available, with a large shutter button. Stop all tracks when the dialog closes.
- Review screen: auto-detected quad drawn over the photo with **4 draggable corner handles** (pointer events, 44 px hit areas, keyboard nudging with arrow keys), **Rotate 90°**, **Paper boost** / white-background cleanup toggle (on by default), **Retake**, **Add page** (multi-page batch), **Save**.
- Saving: single page → high-quality JPEG (quality ~0.9, long edge capped ~3500 px) stored as an image Sketchnote; multi-page batch → saved as one Sketchnote per page **or** combined—v2 scope: one image Sketchnote per page, titled "Scan YYYY-MM-DD (n)", with a shared tag `scan`. (A multi-page PDF writer is out of scope unless trivial.)
- Output Blob passes `validateUpload`, thumbnail generated via the existing thumbnail path, then local OCR queued (`ocr-client.ts`) and `emitLibraryChange` so Phase 4A auto-sync uploads it.

### Implementation outline (pure TS in `src/lib/`)
- `src/lib/scan-detect.ts`: `detectDocumentQuad(buf: PixelBuffer): Quad | null` — downscale to ~512 px, grayscale, blur, Sobel/threshold edge map, find largest bright paper region (flood/threshold on luminance vs `estimatePaper`-like background) and fit 4 corners (extreme points along diagonals / convex hull simplification). Fallback: full image with 3% inset.
- `src/lib/scan-warp.ts`: `computeHomography(src: Quad, dst: Quad)` (8-DOF solve via Gaussian elimination), `warpPerspective(src, quad, outW, outH)` with bilinear sampling; `outputSizeForQuad(quad)` from edge lengths; `rotate90(buf, dir)`.
- `src/lib/scan-cleanup.ts`: `whitenPaper(buf, strength)` — estimate paper (reuse `luminance`/`estimatePaper` from `snip-cleanup.ts`), normalise background to white, preserve ink contrast; no transparency.
- Tests: homography maps corners exactly, identity warp ≈ input, rotate round-trip, detection finds a synthetic white quad on a dark background within tolerance, whitening raises paper luminance while keeping dark ink dark.
- `src/components/scan-dialog.tsx`: thin UI over the above; heavy pixel work off the main thread if slow (optional Web Worker, same-origin, no network).

### Acceptance
- Browser check: feed a synthetic photo via the file input (Playwright `setInputFiles`) on phone viewport, adjust a corner, rotate, save → new card appears, opens in viewer, survives reload offline. getUserMedia path guarded so missing camera never errors.

---

## Phase 4C — Notebooks / Collections

**Goal:** group sketchnotes into visual notebooks (e.g. Books, Meetings, Talks, Music) alongside tags.

### Data model
- `src/lib/types.ts`: new `Notebook { id; name; coverSketchnoteId?: string; color?: string; order: number; createdAt; updatedAt }`, `NotebookPatch`; add optional `notebookId?: string` to `Sketchnote` and to `SketchnotePatch`; `LibraryQuery` gains optional `notebook?: "all" | "unfiled" | string` (default `all`).
- `src/lib/storage.ts`: bump `DB_VERSION` to 2; add `STORES.notebooks = "notebooks"` (keyPath `id`), created only if missing; existing stores untouched. Extend `SketchnoteStore` with `listNotebooks`, `putNotebook`, `updateNotebook`, `deleteNotebook` (deleting a notebook unfiles its sketchnotes, never deletes them). `sanitizePatch`/`coerceSketchnote` accept and validate `notebookId` (string or undefined).
- Backup JSON: add optional top-level `notebooks` array; `parseBackup` and import tolerate its absence (v1 backups) and drop `notebookId`s that reference unknown notebooks on import → unfiled.
- OneDrive manifest: optional `notebooks?: Record<string, Notebook>`; `SyncTombstones` gains optional `notebooks?: Record<string, string>`; `mergeTombstones` and `parseSyncManifest` handle both missing/present. Conflict rule: newest `updatedAt` wins (same as sketchnotes). Sketchnote `notebookId` syncs with the sketchnote entry.
- Update SKILLS.md ontology: **Notebook** term and the `notebooks` store.

### UI
- Library: horizontal Notebook shelf / filter strip above the gallery: **All**, **Unfiled**, then user notebooks as cards with cover thumbnail (cover or most recent sketchnote) and item count; `aria-pressed` on the active one; "+ New notebook". Filter combines with search and tags (pure logic in `src/lib/library.ts` with tests).
- Assign / move: "Move to notebook…" in the library card menu and in the viewer's metadata panel / `metadata-form.tsx` (select with "Unfiled"). Notebook rename / delete / set cover from a small manage menu.

### Acceptance
- Tests: v1 DB upgrade to v2 keeps all data (`fake-indexeddb`), v1 backup import, backup round-trip with notebooks, manifest parse with/without notebooks, tombstone merge, filter logic.
- Browser check: create notebook, move two sketchnotes, filter, reload offline, delete notebook → sketchnotes become Unfiled.

---

## Phase 4D — One-Tap Icon Recolouring, Bulk Icon ZIP Export & PowerPoint-Ready SVG Export

### Recolouring (`/palette`)
- Swatch row on each icon / in the icon detail: **Original**, **Charcoal `#2b2620`**, **Navy `#1e3a5f`**, **Terracotta `#b4542a`**, **White `#ffffff`** (for dark slides; preview on a dark chip so it stays visible). Selected swatch uses `aria-pressed`; remember the last choice in `localStorage` key `sketchnote-library.palette.ink.v1`.
- Applies to **Copy PNG** and **Download PNG** (and ZIP export). Non-destructive: stored IconSnip blob is never changed.
- `src/lib/icon-recolor.ts` (pure): `recolorIcon(buf: PixelBuffer, hex: string): PixelBuffer` — keep alpha exactly; map each pixel's darkness (1 − luminance/255, via `luminance` from `snip-cleanup.ts`) to a tint so soft shading stays as lighter tints of the target colour (for White, invert the ramp so ink becomes white with shading as greys). Fully transparent pixels untouched. `parseHexColor` with validation.
- Tests: alpha preserved byte-for-byte, transparent pixels unchanged, pure-black ink → exact target colour, mid-grey → proportional tint, invalid hex rejected.

### ZIP export
- "Export ZIP" button in `/palette` toolbar, exporting **exactly the icons currently visible** under the active category / tag / search filter (reuse the filter function in `src/lib/palette.ts`), in the selected ink colour.
- `src/lib/zip.ts` (pure, zero-dependency): store-mode (no compression) ZIP writer — local file headers, central directory, end-of-central-directory, CRC-32 table, UTF-8 filename flag, DOS date/time. Input `{ name: string; data: Uint8Array }[]` → `Uint8Array`.
- `safeIconFileName(icon, used)` → `category/label.png` lowercased-kebab, stripped of `/\:*?"<>|` and control chars, de-duplicated (`-2`, `-3`), max ~80 chars. ZIP name `sketchnote-icons-YYYY-MM-DD.zip`.
- Tests: CRC-32 known vectors, a generated ZIP parses back (write a tiny reader in the test or verify headers/offsets), filename sanitising and de-duplication, empty selection disabled.

### PowerPoint-ready SVG export
- **The transparent PNG stays the master.** The stored IconSnip blob is never changed; SVGs are generated on demand from it, so soft shading is always kept in the PNG.
- **Vector tracing in `src/lib/icon-trace.ts`** (pure TS, operating on `PixelBuffer`): build a binary ink mask from alpha (threshold, e.g. alpha ≥ 128, with optional smoothing), trace closed contours (outer boundaries and holes) with a marching-squares / contour-following approach, simplify with Douglas–Peucker, then fit smooth curves (corner detection + Bézier fitting, potrace-style). Output one or more `<path>` elements with `fill-rule="evenodd"` so holes stay open. Prefer a zero-dependency pure-TS implementation; a lightweight tracer library is acceptable only if it is small, MIT/BSD-licensed, actively maintained, runs fully client-side, and is justified in the PR description.
- **Clean, recolourable SVG:** `buildIconSvg(paths, { width, height, color })` produces a standalone `.svg` with a tight `viewBox="0 0 W H"`, `width`/`height` matching the icon, a single `fill` of either the chosen ink colour or `currentColor`, no embedded raster (`<image>`), no scripts, no external references, and no editor metadata. Escape any text attributes; never include user label text unescaped.
- **UI:** add a **Download SVG** action next to Copy PNG / Download PNG in `/palette`, using the currently selected ink swatch (White or `currentColor` allowed). A "Trace detail" control is not required for v2; sensible defaults are fine.
- **Bulk ZIP:** in Export ZIP, add a format choice (radio group, `.tap`): **PNG** (default), **SVG**, or **PNG + SVG**. SVG entries use the same `safeIconFileName` names with `.svg` (and an `svg/` subfolder when both formats are exported) and the selected ink colour.
- **PowerPoint use:** document in the README, in plain tap-by-tap steps, how to insert the SVG in PowerPoint and use **Graphics Fill** / **Convert to Shape** to recolour it.
- Tests: tracing a synthetic filled square yields one closed path with the right bounds; a ring yields an outer contour plus a hole; SVG output contains `viewBox`, the expected fill, and no `<image>`/`<script>`; ZIP with SVG / both formats contains the expected entries.

### Acceptance
- Browser check: recolour to Navy, Copy/Download produce navy PNG with transparency; Export ZIP with a category filter downloads a valid ZIP (verify with `unzip -l` in the check script) containing only filtered icons; Download SVG produces a valid vector SVG (no embedded raster) that opens in PowerPoint; ZIP in SVG and PNG + SVG modes contains the expected .svg files.

---

## Phase 4E — Visual Vocabulary Practice Mode (`/practice`)

**Goal:** build fast drawing recall of the user's own icon vocabulary.

### Behaviour
- New route `src/app/practice/page.tsx` + `src/components/practice-app.tsx`; add to `section-nav.tsx` and the service worker precache so it works offline.
- Setup: choose category (`ICON_CATEGORIES` from `src/lib/palette.ts`) and/or tags, and session length (10 / 20 / all). Empty state links to the Palette when there are no `snipped_icons`.
- Card flow: show the icon's **label + tags** (and category) only → user sketches on paper or recalls mentally → **Reveal** (Space / Enter) shows the hand-drawn icon → **Got it** (→ / G) or **Practice again** (← / A). "Practice again" re-inserts the card a few positions later (e.g. 3 cards ahead) so tricky icons repeat within the session; end screen shows counts and a "Practice the tricky ones again" button.
- Optional lightweight persistence of per-icon stats in `localStorage` key `sketchnote-library.practice.stats.v1` (`{ [iconId]: { seen, missed, lastSeen } }`) used to weight the next session's order toward missed icons. Not synced to OneDrive in v2 (keep scope small); document this.
- Large, calm card layout in the paper-and-ink theme; all buttons `.tap`; `aria-live` announces card position "Card 3 of 20".

### Implementation outline
- `src/lib/practice.ts` (pure): `buildDeck(icons, filter, stats, rng)`, `answer(session, "got" | "again")`, `sessionSummary(session)`, stats update/parse helpers with a seeded RNG for tests.
- `src/lib/practice.test.ts`: filtering, weighting toward missed icons, requeue position, session completes, corrupt stats ignored.

### Acceptance
- Browser check on phone and iPad: start a session, reveal, mark again → card returns, finish → summary; works offline after reload.

---

## Per-PR checklist (copy into each PR description)

- [ ] Branched off latest `origin/main`; only this phase's changes.
- [ ] `npm run lint` ✅  `npm run typecheck` ✅  `npm test` ✅  `npm run build` ✅
- [ ] Playwright headless Chrome: desktop 1280×800, iPad 820×1180, phone 390×844 — new flow + regression (upload PDF & image, gallery/filters, viewer, Palette, offline reload).
- [ ] v1 data still loads; v1 backup imports; v1 OneDrive manifest still syncs.
- [ ] No backend, no secrets, no new network destinations, no coupling to other repos.
- [ ] 44 px targets, labels, keyboard, live regions, portrait + landscape.
- [ ] README (tap-by-tap), `docs/v1-spec.md`, and `SKILLS.md` updated where behaviour/terms changed.
- [ ] PR opened against `main`; **not merged**.
