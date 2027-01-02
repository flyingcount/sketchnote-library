# Sketchnote Library: v1 specification

## 1. Purpose and paper-first workflow

Sketchnote Library is a standalone, public (MIT) web app for people who sketchnote on **real paper**. Drawing apps are not good enough for the feel of pen, pencil, and shading on paper, so the drawing stays on paper. The app takes over everything after the scan:

1. **Draw and shade on paper.**
2. **Scan** the page to a PDF, photograph it (PNG, JPG, WebP), or use **Scan page** in the app to photograph, straighten, and clean it.
3. **Organise, search, and read** the scans in a library that works offline on iPad, phone, and PC.
4. **Snip reusable icons** out of those scans (Phase 2): hand-drawn icons become transparent stamps in a personal palette that can be recoloured, copied, traced to PowerPoint-ready SVG, printed as a reference sheet, or practised at `/practice`.

The app is kept completely separate from Sheet Music Library and Practice Pal: no shared accounts, database, storage, or code.

## 2. Architecture and stack

| Area | Choice |
| --- | --- |
| Framework | Next.js (App Router), TypeScript, Tailwind CSS |
| PDF rendering | `pdf.js` (`pdfjs-dist`, legacy build plus Safari 16 polyfills on the main thread and in the worker), worker served same-origin from `/pdfjs/` |
| Storage | Local-first **IndexedDB** behind a `SketchnoteStore` interface, so optional Supabase cloud sync can be added later as another adapter without changing the UI |
| Offline | Installable **PWA**: web manifest, icons (including maskable), service worker app-shell caching, offline page |
| Hosting | Any static-capable Next.js host (for example Vercel). No server or database is needed for Phase 1 |
| Tests | Vitest unit tests; headless browser smoke checks for PDF, canvas, and PWA behaviour |
| License | MIT, public repository `flyingcount/sketchnote-library` |

Layers:

- `src/lib/`: pure domain logic (tags, search, sorting, dates, file checks), viewer maths, storage adapters, and PDF/canvas helpers.
- `src/components/`: thin React UI.
- `public/`: manifest, service worker, icons, offline page, and copied pdf.js assets.

## 3. Phase 1: Sketchnote Library (this release)

### Library
- Upload scanned **PDFs** and **page images** (PNG, JPG, WebP), multiple files at once, by drag-and-drop or file picker.
- Files are checked by type, size (max 200 MB), and magic bytes before they are stored.
- A crisp first-page thumbnail is generated (pdf.js for PDFs, canvas for images).
- Metadata per sketchnote: title (from the file name), date (today by default), source (book / talk / podcast / meeting), tags (trimmed, lowercase, de-duplicated), notes, page count, MIME type, created and updated timestamps.
- Gallery (grid) and list view toggle.
- Live search across title, source, tags, and notes.
- Tag filter pills with counts (several tags can be combined).
- Sort: newest first, oldest first, title A–Z.
- Edit details dialog and delete with confirmation.
- Library backup export and import (one JSON file with the original files and thumbnails). Import merges by id and keeps the newest copy.

### Viewer
- Responsive viewer for PDFs and images.
- Previous / Next, "Page X of Y", arrow keys / Page Up / Page Down / Home / End, swipe and edge taps on touch screens.
- Zoom: Fit width, Fit page, +, −, 100%.
- Pages are drawn only after the real page size is known. Canvas bitmaps stay inside the iPadOS 16 Safari limit (about 16 million pixels). If a page cannot be drawn, the viewer shows a short error and a **Try again** button instead of a blank page.
- **Paper boost**: a non-destructive display filter that brightens dull paper scans while keeping pencil and marker shading readable. The stored file is never changed.
- Details panel to edit title, source, date, tags, and notes beside (desktop) or below (iPad portrait / phone) the page.
- Download the original file.

### PWA
- `public/manifest.webmanifest`, icons 192/512, maskable 192/512, Apple touch icon 180.
- iOS meta tags (`apple-mobile-web-app-capable`, `apple-mobile-web-app-title`, theme colour).
- `public/sw.js` caches the app shell, the viewer page, pdf.js worker, and static assets; offline indicator when the device is offline. It never caches `/version.json`. Unhashed pdf.js files are fetched network-first.
- The **About** button sits immediately to the right of **Generate** in the section navigation. Tapping it opens a dialog (a bottom sheet on a phone) with the app name, `package.json` version, build time, and short commit. **Check for updates** and the **A newer version is available — Reload** banner activate a waiting service worker, clear stale caches, and reload.
- Tap-by-tap install instructions for iPad/iPhone, Android, and desktop in the README, plus how to see the version and force an update.

## 4. Phase 2: Icon Sniper and Icon Palette (shipped)

- **Snip from a scanned page:** open a sketchnote in the viewer, choose **Snip icon**, and select an icon with a **rectangle** or a **freehand lasso**.
- **Smooth paper-to-transparent removal:** sample the paper colour at the edges of the snip. Paper pixels become fully transparent, dark pen lines stay solid, and light pencil or marker shading becomes semi-transparent, so shading stays soft and blends onto any background it is pasted over. A settings slider (`PaperCleanupSettings`) moves between *Crisp ink*, *Keep shading*, and *Original*.
- **Tight auto-trim:** once the paper is transparent, crop empty margins to the outermost strokes so icons can sit close together.
- **Stray-mark cleanup:** a quick eraser (finger, Pencil, or mouse) removes neighbouring lines that crept into the snip.
- **Icon Palette:** save each `IconSnip` with a label and tags, linked back to its source sketchnote and page. Search and filter by tag, and **copy as a transparent PNG** with one tap.
- Storage: the `snipped_icons` object store already exists in the Phase 1 database, and deleting a sketchnote removes its snips.

## 5. Phase 3: Cheat-sheets and handwriting search (shipped)

- **Printable icon cheat-sheets (`/cheatsheet`):** lay out selected Palette icons on **A4** or **US Letter** pages (portrait or landscape, 3–6 columns, grouped by category or flat, optional labels, tags, and dashed grid guidelines) to print / save as PDF or download as high-resolution PNG pages to keep beside the sketchbook.
- **Handwriting OCR search:** runs local, same-origin Tesseract WASM OCR (`/ocr/`) once per uploaded scan (and on demand for existing scans or re-scans in the viewer) after paper-friendly contrast preprocessing, so handwritten titles and notes stay private on-device and are searchable across the library (with matched handwriting snippets on cards), with one-tap automatic tag suggestions.

## 5a. OneDrive sync and Phase 4A automatic sync

OneDrive sync is optional and still 100% client-side: the browser talks to Microsoft identity and Microsoft Graph only after the user taps **Connect OneDrive**. There is no app server.

- Manual **Sync now** remains available.
- **Auto-sync** (Phase 4A) is on by default when OneDrive is connected (`OneDriveConfig.autoSync`, where a missing value means on). The app syncs on open, when the tab becomes visible again (at most once per 60 seconds), when the device comes back online, and about 6 seconds after local adds, edits, OCR saves, deletes, and icon changes.
- Only one sync runs at a time, including across tabs. A change during a running sync queues exactly one follow-up.
- Failures never open a dialog by themselves. Offline skips quietly. An expired Microsoft grant clears the stale tokens and shows **Sign in again** on the OneDrive button and in the OneDrive dialog. The user can sign in again with one tap and does not need to disconnect first. Graph errors show **Sync issue**, with details in the OneDrive dialog.
- Microsoft SPA refresh tokens last 24 hours and that window does not slide. While the grant is valid, the app renews access tokens with the refresh token. Near the end of the 24 hours, or after Microsoft reports that the grant expired, the app tries one top-level `prompt=none` renew. Hidden-iframe silent renew is not used, because Safari 16 blocks the third-party cookies that iframe renew needs. If silent renew cannot finish, the status is **Sign in again**. A new sign-in always starts a fresh PKCE authorization-code flow and never sends the expired refresh token.
- PDF opening on iPadOS 16 / Safari 16 uses the pdf.js legacy build plus polyfills (`Promise.withResolvers`, `ArrayBuffer.prototype.transferToFixedLength`, and related missing APIs) on both the page and the worker. If a PDF is skipped, the message says why in plain words, and the underlying error is logged without tokens.
- v1 OneDrive manifests (`MANIFEST_VERSION = 1`) and v1 config in `sketchnote-library.onedrive.config.v1` stay readable.

## 5b. Phase 4B: Built-in camera scanner

- **Scan page** in the Library header opens a client-side scanner. Capture uses a live `getUserMedia` view when the browser allows it, plus a file input (`accept="image/*"`, with `capture="environment"` as a camera fallback). Missing cameras never crash the app; camera tracks stop when the dialog closes.
- Review: auto-detected page quad with four draggable corners (44 px handles, pointer and arrow-key nudge), **Rotate 90°**, **Paper boost** (on by default), **Retake**, **Add page**, and **Save**.
- Save: one page writes one JPEG image Sketchnote (quality about 0.9, long edge capped near 3500 px), titled `Scan YYYY-MM-DD (n)`, tagged `scan`. A batch of two or more pages opens a save step with **Save as separate pages** (those JPEG cards) or **Save as one sketchnote** (one image-only PDF built from the same JPEGs, default title `Scan YYYY-MM-DD`, notebook chosen at save time). Output still passes `validateUpload`, uses the existing thumbnail path, queues local OCR, and emits a library change so Phase 4A auto-sync can upload it.
- Detection, perspective warp, rotation, and paper whitening live in `src/lib/scan-*.ts` as pure `PixelBuffer` algorithms. No new network destinations, stores, or backup fields.

## 5c. Phase 4C: Notebooks / Collections

- A **Notebook** groups sketchnotes (Books, Meetings, Talks, Music, and so on) alongside tags. Each sketchnote belongs to at most one notebook. Notes without a notebook are **Unfiled**. Existing v1 notes stay valid and unfiled.
- Library shelf: **All**, **Unfiled**, then user notebooks with a cover thumbnail and item count. The notebook filter combines with search and tags.
- Create, rename, set cover, and delete notebooks from the shelf. Deleting a notebook unfiles its sketchnotes and never deletes them.
- Move a sketchnote from the library card (**Move to notebook…**) or from the details Notebook select (**Unfiled** is the default).
- IndexedDB `DB_VERSION` is 2 and adds the `notebooks` store. Existing stores are left untouched. Optional `Sketchnote.notebookId` is stored with the note.
- Backups may include a top-level `notebooks` array. v1 backups without it still import. Unknown `notebookId`s become Unfiled.
- OneDrive manifests may include optional `notebooks`. Tombstones may include optional notebook deletions. Newest `updatedAt` wins. Phase 4A auto-sync uploads notebook changes after local edits.

## 5d. Phase 4D: Icon recolouring, SVG export, and ZIP export

- The Palette offers one-tap ink swatches: Original, Charcoal `#2b2620`, Navy `#1e3a5f`, Terracotta `#b4542a`, and White `#ffffff`. The last choice is stored in `localStorage` key `sketchnote-library.palette.ink.v1`.
- Recolouring is non-destructive. `recolorIcon` in `src/lib/icon-recolor.ts` keeps alpha byte-for-byte and maps pixel darkness onto the target tint (white ink inverts the ramp). Copy PNG, Download PNG, and ZIP export use the selected ink. The IndexedDB / OneDrive master remains the original transparent PNG.
- **Download SVG** traces the master PNG in `src/lib/icon-trace.ts` (alpha mask, closed contours including holes, Douglas–Peucker simplification, corner detection and Bézier fitting). `buildIconSvg` writes a standalone SVG with `viewBox`, matching width/height, one fill, `fill-rule="evenodd"`, and no embedded `<image>` or script, so PowerPoint can recolour it with Graphics Fill or Convert to Shape.
- **Export ZIP** packs exactly the icons visible under the current Palette filters. Format is PNG (default), SVG, or PNG + SVG. Files use `safeIconFileName` (`category/label.png`, de-duplicated). When both formats are exported, SVG files go under an `svg/` folder. The archive is a zero-dependency store-mode ZIP from `src/lib/zip.ts`, named `sketchnote-icons-YYYY-MM-DD.zip`.
- No new IndexedDB stores, backup fields, or OneDrive manifest keys.

## 5e. Phase 4E: Visual vocabulary practice

- New route `/practice` (`src/app/practice/page.tsx`, `src/components/practice-app.tsx`), linked from the section nav and precached by the service worker so it opens offline.
- Setup chooses a Palette category (`ICON_CATEGORIES`) and/or tags, plus session length 10 / 20 / all. If there are no `snipped_icons`, the empty state links to the Palette.
- Card flow: show the icon **label**, **tags**, and **category** only. The user sketches on paper or recalls mentally, then **Reveal** (Space / Enter) shows the hand-drawn icon. **Got it** (Right arrow / G) or **Practice again** (Left arrow / A). Practice again re-inserts the card three positions later. The end screen shows counts and **Practice the tricky ones again**.
- Deck building, answering, summaries, and stats live in `src/lib/practice.ts`. Missed icons are weighted toward the next session. Corrupt `localStorage` stats are ignored.
- Optional per-icon stats use `localStorage` key `sketchnote-library.practice.stats.v1` (`{ [iconId]: { seen, missed, lastSeen } }`). They are not written to IndexedDB, backups, or OneDrive in v2.
- No new IndexedDB stores, backup fields, or OneDrive manifest keys. `DB_VERSION` stays 2.

## 5f. Phase 5A: Generate outline from pasted text (handoff)

- New route `/generate` (`src/app/generate/page.tsx`, `src/components/generate-app.tsx`), linked from the section nav and precached by the service worker so the page opens offline.
- Handoff uses Paul’s own Gemini or Copilot account. Phase 5A itself added no Azure setup, API key, passphrase, or `/api/generate` route.
- The app builds a prompt that asks for the stable outline JSON (title, 5 to 12 ideas, links, flow, optional `sourceItemCount`, and an optional `structure`) and a compact Palette catalogue (`id`, `label`, `category`, `tags`). Icon image bytes are not included. An explicit list keeps every item in source order, up to 12. Other crowded sources group into 5 to 8 themes with the smaller points in each theme’s detail. The structure names a sketchnote layout such as sequence, timeline, journey, growth, decline, analysis, or radial, with a reason and a drawing hint.
- **Copy prompt for Gemini** and **Copy prompt for Copilot** copy the prompt once during the tap, before any IndexedDB wait. The on-page copy runs first. The async clipboard write runs only when that copy fails, so the prompt is not placed on the clipboard twice. If the phone clipboard write never answers, Generate still finishes the tap: a successful copy shows **Copied ✓**, and a failed copy shows the selectable prompt box. **Open Gemini** or **Open Copilot** appears only after a confirmed copy, and opens `https://gemini.google.com/app` or `https://copilot.microsoft.com/` in a new tab (`target="_blank"`, `rel="noopener noreferrer"`). If clipboard access fails, the prompt stays in a selectable box with **Copy prompt** and **Select all**. Copy also reads the text currently shown in the paste, YouTube, and transcript boxes. The result, including “Paste some text first” or a copy error, is shown directly under the Copy buttons so it stays visible on a phone.
- **Paste the answer** parses tolerantly: Markdown fences and surrounding prose are stripped, curly quotes and odd spaces are normalised, missing `iconId` is allowed, nested detail bullets are joined, bad links are dropped, and a title plus 5 to 12 bullets or a Markdown list can become a simple outline. If the paste is the Generate prompt, Generate says so and asks for Gemini’s reply. If Gemini says it cannot read the video, Generate asks for the transcript, a PDF, or pasted text. Other failures name the problem, such as too many ideas. If `sourceItemCount` is present, the outline screen shows how many items the source had, and warns when the outline has fewer ideas than that count. **Clear answer and outline** empties the answer and outline, keeps the source and prompt, and asks for a second tap only when an outline is showing. Reading a different answer replaces the old outline.
- Icon matching runs on the device: exact label, then contains, then tag overlap, then category + keyword, then a labelled empty frame.
- The in-progress draft (source, prompt, pasted answer, parsed outline) is saved in IndexedDB store `generate_session` so leaving for Gemini or Copilot, or an iPad Home Screen reload, restores the work. This draft is not synced and not included in backups.
- IndexedDB `DB_VERSION` is 3 and adds `generate_session` only. Existing stores are left untouched. OneDrive manifests and tombstones are unchanged.

## 5g. Phase 5B: Handoff PDF and YouTube

- Generate accepts three sources: pasted text, an article PDF, or a YouTube link.
- PDF files go through `validateUpload`. Text is extracted on the device with pdf.js `getTextContent()` via the existing Safari 16 `openPdf` path. The PDF bytes are not uploaded.
- If the extract is nearly empty, Generate shows **This PDF is scanned images with no text layer. Try local text reading, or paste the article.** Local reading reuses the existing on-device OCR helper.
- A YouTube URL is parsed on the device. The Gemini prompt contains the canonical watch link and asks Gemini to use the video. The Copilot prompt contains the link and reminds the user they can paste the transcript. **Paste the transcript** is always available. Handoff does not call a transcript server.
- The in-progress draft also stores extracted PDF text, the PDF file name, the YouTube URL, and any pasted transcript.

## 5h. Phase 5C: Optional Azure outline from pasted text

- Azure Generate is optional. If the five `SKETCHNOTE_*` server env vars are missing, Generate still offers Gemini and Copilot and explains that Azure setup is not finished.
- Server routes: `GET /api/generate/status`, `POST /api/generate/unlock`, `POST /api/generate/lock`, `POST /api/generate/outline`. Status never returns the key, endpoint, or passphrase.
- Unlock sets an `HttpOnly`, `Secure` (on HTTPS), `SameSite=Lax` cookie for about 30 days. The passphrase is not stored in `localStorage` or the client bundle.
- Outline accepts pasted text and a compact Palette catalogue. The server calls Paul’s separate Sketchnote Azure deployment, validates the JSON (retry once if needed), and returns the same outline shape as handoff, including optional `structure`. The browser then uses the same parser, icon matching, and outline screen.
- Caps: 200 KB JSON body, 80,000 characters of text, 8 outline requests per 10 minutes and 40 per day per unlock cookie, plus a coarser per-IP cap. Logs may include status codes and token counts, never source text or secrets.
- A Content-Security-Policy allows same-origin scripts, pdf.js/OCR workers, Microsoft login/Graph hosts, and the OneDrive/SharePoint download and upload hosts that Graph redirects to. The browser is not allowed to call `*.openai.azure.com`. Version 1.1.7 restored those OneDrive file hosts after 1.1.6 blocked them.
- Azure PDF, YouTube, and chunking stay out of this phase. Handoff PDF and YouTube stay as in 5B.

## 5i. Phase 5D: Azure PDF, YouTube, and chunking

- Azure Generate reuses the 5B PDF text extract. The PDF bytes are not uploaded.
- A picture-only PDF still shows the local OCR or paste fallback.
- `POST /api/generate/youtube-transcript` tries YouTube’s public watch page and player endpoint, including auto-generated captions and other languages. It may send a normal browser user agent and YouTube’s public consent cookie. It does not use proxies, signed-in cookies, or paid caption services. Failures log a short reason such as `blocked`, `no_captions`, or `parse_error`, never the transcript. If captions are missing, Generate shows tap-by-tap steps under the Azure button and offers Gemini.
- Long sources are split on the device. The browser asks Azure for notes on each part, shows **Asking Azure... chunk 2 of 5**, then asks for one outline from those notes. Each part counts toward the 5C rate limit. Sources that need more than 5 parts, or more than about 20,000 input tokens, are refused with a plain too-long message.
- Azure Generate uses the selected source tab. A loaded PDF is sent only while **Article PDF** is selected, and never falls through to YouTube. Android pickers may omit the `.pdf` name; Generate still accepts a file whose first bytes are `%PDF`. The picked bytes are copied before the file input is cleared. Progress such as **Reading PDF... page 3 of 20** and any error appear directly under the Azure button. Outline failures log a short reason code, never the source text.
- The final outline uses the same JSON shape, structure suggestion, parser, and outline screen as handoff. Chunk notes and the merge step keep numbered list items instead of collapsing them.
- The Content-Security-Policy still allows the OneDrive download and upload hosts from 1.1.7.

## 5j. Phase 5E: Layout templates and preview

- After an outline is ready, Generate draws a one-page A4 portrait preview. Layout is deterministic code in `src/lib/generate-layout.ts`. The same outline and template always give the same boxes.
- Templates are **Radial**, **Linear flow**, and **Grid**. If the outline has `structure.primary`, that structure picks the starting template: sequence and timeline start linear, a numbered list of 9 to 12 starts as a grid, comparison starts as a two-column grid, and radial, analysis, cycle, hierarchy, and abstraction start radial. Paul can still switch among the three templates without calling Gemini, Copilot, or Azure again.
- The preview uses the bundled Patrick Hand font, boxes, connectors, and matched Palette icons. A missing icon shows a dashed empty frame and the suggested icon words. Text stays real text.
- The preview fits 5 to 12 ideas, including a numbered list of up to 12. Zoom buttons and pinch work on phone, iPad, and PC.
- Editing, export, save, and print stay out of this phase.

## 5k. Phase 5F: Edit the layout

- On the one-page preview, Paul can drag a box to move it, resize the selected box with a 44 px handle, and nudge a selected box with the arrow keys on a computer.
- He can edit the title, phrase, and detail, add or remove ideas within 5 to 12, reorder ideas, swap or clear an icon from the Icon Palette, and add, label, or remove arrows.
- **Undo** and **Redo** keep the last several edits. **Reset to generated** restores the generated page.
- Switching template keeps words, icons, and arrows. If boxes were moved, Generate warns before rearranging them.
- The in-progress Generate draft stores the layout edits, so an iPad reload keeps them. Leaving the page with unsaved edits asks for confirmation. Export, library save, and OneDrive sync stay in 5G.

## 5l. Phase 5G: Export, save, and OneDrive sync

- Generate can download the one-page layout as PNG, SVG, or PDF. The SVG contains real text and icon images, and no script.
- **Save to library** stores the page as a normal PNG sketchnote tagged `generated`, with a thumbnail. The editable draft is stored in IndexedDB `generated_drafts` (`DB_VERSION` 4). **Edit layout** on the library card reopens that draft.
- OneDrive sync uses the existing engine. The saved PNG syncs like any other sketchnote. Drafts sync through the optional manifest key `generatedDrafts`. Newest `updatedAt` wins. If two devices edited the same draft, the newer edit is kept and sync notes that. Tombstones in `generatedDrafts` keep a deletion deleted. A v1 manifest without the key still syncs. Older builds keep unknown manifest keys, so they do not drop sketchnotes.
- Deleting the saved sketchnote also deletes and tombstones its linked draft.
- Saving works offline and syncs later. The existing 24-hour Microsoft refresh-token **Sign in again** flow is unchanged. The CSP still allows the OneDrive download and upload hosts.

## 5m. Phase 5H: Draft to draw on paper

- **Draw on paper** opens a light draft from the current layout edits. Idea phrases are copied unchanged.
- Paper size is A4 or US Letter, portrait or landscape. Millimetres come from the Cheat-sheet paper sizes.
- The draft shows light dashed guide boxes, numbered ideas, short phrases, icon suggestions, and the structure drawing hint, with room to write.
- Options: faint guides, outline only, and a checklist of ideas.
- **Print** uses the browser print dialog and print CSS, including iPad Safari 16 and Android share-to-print. **Download PDF** and **Download PNG** save the draft.
- **Reference view** shows large text for a phone or tablet beside the paper and requests a screen wake lock where the browser supports it.
- Phase 5G save, export, and OneDrive sync stay unchanged.

## 5n. Phase 5I: Docs and hardening

- README and `/generate/help` explain Gemini and Copilot handoff, Azure Generate, layout, save, sync, Draw on paper, and the reference view in tap-by-tap steps.
- The guide covers Azure setup, cost, key rotation, passphrase change, and switching the model before **gpt-4.1-mini** retires on 14 April 2027. The deployment name stays `sketchnote-mini`.
- Troubleshooting covers **Sign in again**, **Failed to fetch**, a prompt pasted instead of the answer, a missing transcript, and a resting or blocked Generate.
- `/generate` and `/generate/help` are precached. `/api/` is still never cached.
- Generate request bodies are capped by UTF-8 bytes. YouTube transcript lookups need an unlock, reject a link longer than 500 characters, and allow 12 lookups per IP in 10 minutes.
- Outline rate limits stay in memory on each server instance. A durable counter was not added.
- The Content-Security-Policy still keeps Azure hosts off the browser and still allows the OneDrive file hosts.

## 6. Data model

### Sketchnote (Phase 1)
| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | UUID |
| `title` | string | Defaults from the file name |
| `date` | string | YYYY-MM-DD, defaults to today |
| `source` | string | Optional |
| `tags` | string[] | Normalised |
| `notes` | string | Optional |
| `pageCount` | number | 1 for images |
| `mimeType` | string | `application/pdf`, `image/png`, `image/jpeg`, `image/webp` |
| `fileName` | string | Original file name |
| `fileSize` | number | Bytes |
| `kind` | `"pdf" \| "image"` | |
| `createdAt`, `updatedAt` | string | ISO timestamps |
| `ocrText` | string? | Phase 3: extracted handwriting text (editable) |
| `ocrStatus` | `"done" \| "error"`? | Phase 3: local OCR status |
| `ocrUpdatedAt` | string? | Phase 3: ISO timestamp of last OCR run |
| `suggestedTags` | string[]? | Phase 3: normalised tag suggestions from OCR |
| `notebookId` | string? | Phase 4C: notebook this sketchnote belongs to; missing means Unfiled |

### IndexedDB (`sketchnote-library`, version 4)
| Object store | Key | Contents |
| --- | --- | --- |
| `sketchnotes` | `id` | Sketchnote metadata |
| `files` | `id` | Original file Blob |
| `thumbnails` | `id` | First-page thumbnail Blob (JPEG) |
| `snipped_icons` | `id` (index `sketchnoteId`) | Reserved for Phase 2 `IconSnip` records |
| `notebooks` | `id` | Phase 4C `Notebook` records |
| `generate_session` | `id` (`current`) | Phase 5A in-progress Generate draft. Device-only; not synced. |
| `generated_drafts` | `id` (index `sketchnoteId`) | Phase 5G editable generated layout. Synced through OneDrive. |

### Notebook (Phase 4C)
`id`, `name`, optional `coverSketchnoteId`, optional `color` (`#rrggbb`), `order`, `createdAt`, `updatedAt`.

### IconSnip (Phase 2)
`id`, `sketchnoteId`, `page`, `label` (the icon name), `category` (People, Arrows & Connectors, Frames & Banners, Concepts, Objects, Other), `tags`, `width`, `height`, transparent PNG `blob`, `createdAt`, `updatedAt`.

The field names follow the Phase 1 store: the `snipped_icons` index is `sketchnoteId`, and the name is stored as `label`.

Icon categories: People, Arrows & Connectors, Frames & Banners, Concepts, Objects, Other.

### Backup file
`{ format: "sketchnote-library-backup", version: 1, exportedAt, sketchnotes: [{ sketchnote, file: data URL, thumbnail: data URL | null }], snippedIcons?: [{ icon, png: data URL }], notebooks?: Notebook[] }`

`snippedIcons` was added in Phase 2. Phase 1 backups without it still import, and importing never removes icons already on the device. `notebooks` was added in Phase 4C. Backups without it still import, and a `notebookId` that does not match a known notebook is treated as Unfiled.

## 7. Non-goals

- Drawing or shading inside the app. Drawing stays on paper.
- Accounts or a Sketchnote Library server. Optional OneDrive sync uses the user's own Microsoft account and stays in the browser.
- Sharing with other people or public galleries.
- Coupling with Sheet Music Library or Practice Pal.
- Editing or rewriting a scan that is already in the library. Display tweaks such as Paper boost are non-destructive. A new camera scan is saved as its own JPEG.
