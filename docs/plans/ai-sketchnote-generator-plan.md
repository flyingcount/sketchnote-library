# AI sketchnote generator — implementation plan

Status: **plan only**. This document does not add feature code.  
Audience: Paul Chan (owner, non-developer) and coding agents who will implement **one phase per pull request** after Paul asks for that phase.  
Paul merges. Agents never merge.

This plan turns a source (pasted text, an article PDF, or a YouTube video) into a sketchnote that Sketchnote Library lays out itself, using Paul’s own snipped icons. Drawing still happens on paper. The generator is a helper for structure, layout, and a printable draft.

---

## 0. How to use this plan

1. Read this whole plan once. Answer the short questions in [section 16](#16-open-questions-for-paul) if you can; each later phase can start with the recommended default if you skip a question.
2. Ask for **one phase at a time**, in order: **5A → 5B → 5C → 5D → 5E → 5F → 5G**.
3. Each phase is its own pull request against `main`. You try it, then you merge it (or ask for fixes).
4. Phase **5A** is the first time the live site needs Azure and Vercel setup. Do those tap-by-tap steps **after** 5A is merged and deployed, then try Generate with pasted text.
5. Do not combine phases. Later phases stay small so a problem in layout does not block input, and a problem in Azure does not block the rest of the library.

Existing phases 1–4E stay as they are. This work is **Phase 5**.

---

## 1. Goal

Turn a source into a sketchnote Paul can edit, export, save in the library, or print as a draft to draw on paper.

Sources:

- Cut-and-pasted text
- An article saved as a PDF
- A YouTube video (transcript)

The app already has a paper-and-scan library, a PDF viewer, local handwriting OCR, and an Icon Palette snipped from Paul’s own drawings. Drawing apps are not good enough for pen, pencil, and shading on paper, so the generator must **not** become a drawing app and must **not** ask an image model to paint the page.

---

## 2. What the app is today (architecture check)

Checked against the repo on `main` (app version 1.0.3).

| Area | Today |
| --- | --- |
| Framework | Next.js App Router, TypeScript, Tailwind. Hosted on Vercel at `https://sketchnote-library.vercel.app` and `https://sketchnotes.acrefind.com`. |
| Server | **None.** No `src/app/api/` routes, no middleware, no database server. `next.config.ts` does **not** set `output: "export"`, so Vercel can add Route Handlers later without changing the library pages. |
| Storage | Browser IndexedDB `sketchnote-library`, `DB_VERSION = 2`. Stores: `sketchnotes`, `files`, `thumbnails`, `snipped_icons`, `notebooks`. All access goes through `SketchnoteStore` / `getStore()`. |
| PDF | `pdfjs-dist` legacy build, Safari 16 polyfills, worker served from `/pdfjs/`. Used to **render** pages and make thumbnails. There is **no** `getTextContent()` helper yet. |
| OCR | Local Tesseract (`/ocr/`). Scans stay on the device. |
| Icons | Palette labels, categories (People, Arrows & Connectors, Frames & Banners, Concepts, Objects, Other), tags. Recolour, SVG trace, ZIP, cheat-sheets, Practice. |
| Sync | Optional client-side OneDrive. Manifest version 1. No app server. |
| PWA | Service worker already **ignores `/api/`** and never caches non-GET requests. New generator pages still need precache entries. |
| Secrets | `.gitignore` already ignores `.env*`. The only public env var is `NEXT_PUBLIC_ONEDRIVE_CLIENT_ID` (a Microsoft app id, not a secret). |
| Separation | README and spec: completely separate from Practice Pal and Sheet Music Library. No shared accounts, database, storage, or code. |
| Devices | README and tests already target iPadOS 16.7 / Safari 16, phone, and desktop. Touch targets use `.tap` (44×44 px). Handwriting font stack today: `"Bradley Hand", "Segoe Print", "Comic Sans MS"`. |
| Uploads | `validateUpload`: PDF/PNG/JPG/WebP, magic bytes, max 200 MB. |
| PDF writing | `src/lib/scan-pdf.ts` writes image-only PDFs from JPEGs (camera scans). Cheat-sheets print with the browser and can download PNG. |
| Theme | Warm paper-and-ink in `src/app/globals.css`. |

**What must be added on the server (new for this app):**

The library, viewer, Palette, OCR, scanner, and OneDrive can stay client-side. The generator cannot, because:

1. The Azure OpenAI key must never reach the browser or the public GitHub repo.
2. Browsers cannot fetch YouTube transcripts (YouTube does not allow that cross-origin call).
3. A public website needs a lock, size caps, and rate limits that a visitor cannot turn off.

Add these small Vercel server pieces (Next.js Route Handlers), and nothing else:

| Piece | Role |
| --- | --- |
| `POST /api/generate/unlock` | Checks Paul’s generator passphrase. Sets a signed, `HttpOnly`, `Secure`, `SameSite=Lax` cookie. |
| `POST /api/generate/lock` | Clears that cookie. |
| `GET /api/generate/status` | Says whether this browser is unlocked, and whether Azure env vars are present. Never returns the key, endpoint, or passphrase. |
| `POST /api/generate/outline` | Accepts extracted **text** (not the PDF file). Calls the Sketchnote Azure deployment. Returns structured JSON. |
| `POST /api/generate/youtube-transcript` | Best-effort public caption fetch for one video id. On any failure, returns a plain “paste the transcript” error. |

No new database. No user accounts. No analytics. No shared storage with Practice Pal.

Environment variables (Vercel **server** only; never `NEXT_PUBLIC_`):

| Name | Example meaning |
| --- | --- |
| `SKETCHNOTE_AZURE_OPENAI_ENDPOINT` | `https://sketchnote-openai.openai.azure.com/` |
| `SKETCHNOTE_AZURE_OPENAI_API_KEY` | Key from the **new** Sketchnote resource |
| `SKETCHNOTE_AZURE_OPENAI_DEPLOYMENT` | `sketchnote-mini` |
| `SKETCHNOTE_GENERATOR_PASSPHRASE` | A long passphrase only Paul knows |
| `SKETCHNOTE_GENERATOR_COOKIE_SECRET` | A second long random string used only to sign the unlock cookie |

The `SKETCHNOTE_` prefix keeps these names from colliding with any Practice Pal settings if both apps ever sit in the same Vercel team.

---

## 3. Agreed direction, with refinements

The four agreed points stand. These refinements have reasons.

### 3.1 Input

Keep: pasted text; PDFs via the pdf.js the app already uses; YouTube via a transcript fetch, with paste-the-transcript as the reliable fallback; chunk long inputs.

Refine:

- **Extract PDF text on the device** with pdf.js `getTextContent()`. Send only the extracted text to `/api/generate/outline`. The PDF file itself never needs to leave the iPad or PC. That keeps uploads small and keeps the scan/article file private.
- **If a PDF has almost no text** (a scan, or a picture-only export), say so in plain words and offer two fallbacks: run the **existing local OCR** on those pages, or paste the article text. Do not send page images to Azure in Phase 5.
- **YouTube fetch is best-effort.** In 2026–2027 YouTube often blocks caption downloads from cloud servers (Vercel included) and sometimes returns an empty caption file. The server may try a short, documented public-caption request. It must **not** use residential proxies, stolen cookies, or other bypass tricks. If the fetch fails, the page immediately shows **Paste the transcript** and tap-by-tap steps for copying captions on iPad, Android, and Windows.
- **Official YouTube Data API is not the main path.** Downloading captions for a video Paul does not own needs the video owner’s permission. A Data API key would also be another secret. Paste remains the reliable path.
- **Chunking:** split long text on paragraph / caption-time boundaries. Summarise each chunk to short notes, then ask the model for one sketchnote outline from those notes. Show progress (“Reading part 2 of 5”). Cap the number of chunks so one request cannot run away (see [section 8](#8-abuse-protection-cost-privacy-and-errors)).

### 3.2 Structure

Keep: an AI model returns JSON with title, 5 to 8 key ideas, short phrases, relationships or flow, and a suggested icon per idea, matched against Paul’s Icon Palette, with a fallback.

Refine:

- Send the model a **compact catalogue** of Palette icons: `id`, `label`, `category`, `tags`. Do **not** send icon image bytes. Matching stays on the device after the JSON returns, so a renamed icon still works and the request stays small.
- Matching order: exact label → label contains / is contained → tag overlap → category + keyword → fallback.
- Fallback when nothing matches: a labelled empty frame with the suggested icon words, plus **Swap icon**. Paul can snip a new icon later and swap it in.
- Ask the model for **short phrases** (about 3 to 8 words), not paragraphs. Sketchnotes fail when the boxes fill with essay text.
- Validate the JSON on the server. If the model returns broken JSON, retry once with a “JSON only” repair prompt, then show a plain error. Never render unvalidated model text as HTML (`dangerouslySetInnerHTML` stays forbidden).

Recommended model: **`gpt-4.1-mini`**, deployment name **`sketchnote-mini`**, Global Standard. Reasons: structured JSON is reliable enough, the context window is large, and the January 2027 Global list price is about **$0.40 / 1M input tokens** and **$1.60 / 1M output tokens**. `gpt-4o-mini` is cheaper (about $0.15 / $0.60) if Paul prefers that in the open questions. Do not deploy a large model such as full `gpt-4.1` for this job.

### 3.3 Render

Keep: the app lays out the sketchnote; handwriting-style font; boxes; arrows or connectors; Paul’s own icons; a few templates (radial, linear flow, grid); editable (move, edit text, swap icons); export PNG, SVG, and PDF; save into the library like other sketchnotes.

Refine:

- **Ship one open-licence handwriting font** (for example Patrick Hand or Caveat, SIL Open Font License) as a same-origin file. System fonts differ on iPad, Android, and Windows, so exports would not match. Keep the existing CSS stack as a fallback while the file loads.
- **Layout is deterministic code** in `src/lib/`, not a second AI call. Same outline + same template = same starting layout. That makes tests possible and keeps cost to the outline step.
- **SVG is the master drawing.** PNG and PDF are produced from that SVG (canvas for PNG; PDF can wrap a high-resolution PNG using the existing JPEG/PDF writer path, or print the SVG page). Text stays real text in the SVG so it does not garble.
- **Save two things:** (1) a normal library sketchnote (PNG or PDF file) so gallery, viewer, notebooks, backup, and OneDrive keep working; (2) an editable **draft** (outline + positions + icon ids) in a new IndexedDB store so Paul can reopen and keep editing. Tag the saved sketchnote `generated`. Optional later: OneDrive sync of drafts. Phase 5E can keep drafts on the device first if syncing a new record type would delay the phase; the saved PNG/PDF still syncs with today’s OneDrive path.
- Editing uses pointer events (finger, Pencil, mouse), 44 px handles, and keyboard nudges, same as the scanner corners.

### 3.4 Draft to draw on paper

Keep: print or export a draft layout Paul can hand-draw from.

Refine:

- Draft mode is a **view of the same layout**, not a second generator. It uses light grey boxes, short phrases, icon **names** (and a faint icon if he wants), and more empty space for handwriting.
- Print / Save PDF, and Download PNG, using the same A4 / US Letter choice as Cheat-sheets.
- After he draws and scans, the scan is a normal library sketchnote. The generated draft can stay as a reference card tagged `generated` and `draft`.

---

## 4. What Phase 5 will not do

- Draw or shade for Paul inside the app.
- Image-generation models (DALL·E, GPT image, and similar).
- A public “anyone can generate” tool.
- Shared Azure keys, deployments, databases, or login with Practice Pal.
- Uploading library scans to Azure.
- Perfect YouTube transcript fetch on every video.
- Multi-page generated sketchnotes in the first layout phase (one page first; a second page can be a later request).
- Changing OneDrive login or the Microsoft App ID used for sync.

---

## 5. Server, lock, and public-site rules

The GitHub repo is public. The live site is public. Treat every Generate endpoint as reachable by strangers.

**Who can generate:** only a browser that has unlocked with `SKETCHNOTE_GENERATOR_PASSPHRASE`. There is no Practice Pal login and no new Microsoft login. OneDrive stays optional and unrelated.

**Cookie:** `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, about 30 days. The passphrase is typed once per device. It is not stored in `localStorage` and not written into the client JavaScript bundle.

**If env vars are missing:** Generate stays visible but says setup is not finished, with a link to the README steps. The rest of the library keeps working. Local `npm run dev` without keys behaves the same way.

**Request rules on every `/api/generate/*` call:**

- Reject missing/invalid unlock cookie with 401 and “Unlock Generate first.”
- Allow only `POST` (and `GET` for status).
- Cap body size (start with 200 KB of JSON text).
- Cap extracted text (start with 80,000 characters, about 15,000–20,000 words). Longer sources must be shortened or split by Paul; the UI says so before calling the server.
- Cap YouTube ids to a normal 11-character id or a standard watch/share URL.
- Rate limit: start with **8 outline requests per 10 minutes** and **40 per day** per unlock cookie, plus a coarser per-IP cap. On Vercel this can start as in-memory per instance (imperfect) and still helps; if abuse appears, add Vercel KV in a follow-up. Document the limit in the UI when it trips.
- Timeout: outline handler `maxDuration` 60 seconds to start; chunked jobs run as several short requests from the browser so a phone can show progress and Safari is less likely to drop one long call.
- Log status codes and token counts. Do **not** log source text, transcripts, passphrases, or keys.

**Azure side:**

- New resource, new key, new deployment. Do not open the Practice Pal resource.
- Lower the deployment Tokens-per-minute cap to a small number that still fits one chunk (for example 20K–50K TPM) so a leaked cookie cannot burn quota at full speed.
- Monthly Azure budget alert (email). Optional Foundry cost control if Paul’s portal shows it; that preview can block usage, while a Cost Management budget only emails.

**Content Security Policy:** add a CSP when the first `/api/generate` route ships. Allow same-origin scripts, the existing pdf.js/OCR workers, and Microsoft login/Graph hosts already used by OneDrive. Do not allow the browser to call `*.openai.azure.com`.

---

## 6. Cost estimates (January 2027 Azure list prices)

Prices below are **Global Standard** list prices from the public Azure OpenAI pricing page, checked January 2027. Paul’s bill can differ by region, tax, and agreement. Recheck the pricing page when Phase 5A is implemented.

| Model | Input / 1M tokens | Output / 1M tokens |
| --- | --- | --- |
| `gpt-4.1-mini` (recommended) | $0.40 | $1.60 |
| `gpt-4o-mini` (cheaper option) | $0.15 | $0.60 |

Rough tokens: 1 token ≈ 4 characters of English.

| Job | Approx. tokens | `gpt-4.1-mini` | `gpt-4o-mini` |
| --- | --- | --- | --- |
| Short pasted note (~1,500 words) | ~2,500 in + 800 out | under $0.01 | under $0.01 |
| Typical article or 15-minute talk | ~8,000 in + 1,200 out | about $0.01 | under $0.01 |
| Long source with chunking (~12,000 words, 4 chunk calls + 1 combine) | ~20,000 in + 3,000 out | about $0.02 | about $0.01 |
| 40 generations / month, mixed length | — | about **$0.40–$1.00** | about **$0.15–$0.40** |

YouTube transcript fetch has no Azure cost. Failed fetches cost nothing on Azure.

A sensible monthly budget alert is **$5**, which is far above personal use and still small if something goes wrong. The passphrase, caps, and TPM limit matter more than the model choice.

Vercel function use for a personal lock-and-outline API is expected to stay inside normal hosting. Recheck the Vercel plan if Hobby function limits ever block a deploy.

---

## 7. Privacy

- Library scans, Palette icons, notebooks, and OCR text stay on the device unless Paul already syncs them to **his** OneDrive.
- Generate sends **source text** (paste, PDF extract, or transcript) and the **icon catalogue** (labels/tags, not pictures) to the Sketchnote server, then to **Paul’s** Azure OpenAI resource.
- Azure OpenAI does not use customer prompts to train the public OpenAI models. Say this in the Generate page in one plain sentence, and link Microsoft’s data-privacy note in the README.
- Do not send data to Practice Pal, OpenAI’s public API, or any other model vendor.
- Unlock cookie is first-party on the Sketchnote site only.
- Backups: exported library files stay as they are today. If drafts are added to backups, they contain outline text Paul already generated; they still must not contain Azure keys.

---

## 8. Abuse protection, cost, privacy, and errors

Covered in sections 5–7. Error copy must be plain:

| Situation | What Paul sees |
| --- | --- |
| Not unlocked | “Unlock Generate with your passphrase.” |
| Wrong passphrase | “That passphrase did not match.” |
| Setup missing | “Generate is not set up on this site yet.” |
| Text too long | “This source is too long. Paste a shorter part, or split it.” |
| PDF has no text | “This PDF has no selectable text. Try local text reading, or paste the article.” |
| YouTube blocked | “YouTube did not give this site the transcript. Paste the transcript instead.” |
| Rate limit | “Generate is resting. Try again in a few minutes.” |
| Azure busy / quota | “The sketchnote model is busy. Try again shortly.” |
| Azure key/setup wrong | “Generate could not reach the sketchnote model. Check the Vercel settings.” |
| Offline | “Generate needs an internet connection. Your library still works offline.” |
| Model JSON failed | “The outline came back unreadable. Try again.” |

Never show raw Azure error bodies, keys, or stack traces.

---

## 9. Devices

Every Generate screen must work on:

- iPad with **iPadOS 16.7.16** and **Safari 16** (including the Home Screen app)
- Android phone in **portrait**
- Windows PC (Chrome or Edge)

Rules already used in this app still apply: 44 px tap targets, safe-area insets, portrait and landscape, visible focus, labels on icon buttons, `aria-live` for status. PDF extract must use the existing Safari 16 pdf.js path. File pickers must work with the iPad Files app. Drag-to-move must use pointer events, not mouse-only APIs. Downloads and Print / Save PDF must work in Safari 16 (open the file or use the share sheet if a direct download is awkward).

The library stays offline-first. **Generate needs the network.** The Generate page itself should still open offline and explain that.

---

## 10. Suggested JSON shape (for implementers)

Keep this stable from Phase 5A onward so later layout phases do not need a new model contract.

```json
{
  "title": "Short sketchnote title",
  "sourceLabel": "Talk, article, or video name if known",
  "ideas": [
    {
      "id": "idea-1",
      "phrase": "Short phrase",
      "detail": "Optional one short line",
      "iconHint": "light bulb",
      "iconId": null
    }
  ],
  "links": [
    { "from": "idea-1", "to": "idea-2", "label": "then" }
  ],
  "flow": "linear"
}
```

Rules: 5 to 8 ideas; `flow` is `linear`, `radial`, or `grid`; `iconId` is filled on the device after matching, not trusted from the model.

---

## 11. Data and files later phases may add

Do not add these in the plan PR. Implementation phases may:

- Route `/generate` and nav label **Generate**
- `src/lib/generate-*.ts` pure helpers (chunk, match icons, layout, export)
- `src/app/api/generate/...` Route Handlers
- IndexedDB `DB_VERSION = 3` with a new `generated_drafts` store (add only; never drop old stores)
- Optional `Sketchnote` field such as `generatedDraftId` (optional, so old notes stay valid)
- README tap-by-tap Generate and Azure/Vercel steps
- `docs/v1-spec.md` and `SKILLS.md` updates when behaviour ships
- Precache `/generate` in `public/sw.js`
- A bundled handwriting font under `public/fonts/`

Backup and OneDrive: saved PNG/PDF sketchnotes already sync. Draft sync can wait until 5E or a later small PR; say clearly in the README if drafts stay on one device at first.

---

## 12. Phases (one pull request each)

Implement **one phase per PR**, in order. Branch from latest `main`. Do not merge.

Verification on every implementation PR:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

Then browser checks at desktop 1280×800, iPad 820×1180, and phone 390×844, plus a short regression: upload, gallery, viewer, Palette, offline reload.

---

### Phase 5A — Unlock, Azure outline, pasted text

**Goal:** Paul can unlock Generate and turn pasted text into a structured outline he can read on screen.

**Scope:**

- Server routes: unlock, lock, status, outline.
- Passphrase cookie, size caps, rate limits, no key in the client.
- `/generate` page: unlock form, paste box, Generate outline, show title / ideas / links / icon hints.
- Icon matching against the local Palette (text catalogue only).
- README section: how to unlock, plus the Azure and Vercel setup in [section 14](#14-tap-by-tap-azure-and-vercel-setup-for-paul).
- CSP for the new network feature.
- `.env.example` with **names only**, no real values.

**Out of scope:** PDF, YouTube, layout drawing, export, paper draft.

**Acceptance:**

- With env vars missing, the library still works and Generate explains setup.
- Wrong passphrase cannot call outline.
- Right passphrase + short paste returns 5–8 ideas.
- Palette match or fallback frame is shown for each idea.
- Key, endpoint, and passphrase never appear in page source, network responses, or the repo.
- Works on iPad Safari 16, Android portrait, and Windows.

**Test plan:**

- Unit tests: cookie sign/verify, text cap, JSON validation, icon matching, rate-limit counter.
- Handler tests with a fake Azure `fetch` (no live key in CI).
- Browser: unlock, paste a paragraph, see ideas; reload keeps unlock; Lock clears it; offline library still opens.
- Confirm `git grep` finds no real key.

**Paul’s check after merge:** finish section 14, open Generate, unlock, paste a short article, read the outline.

---

### Phase 5B — PDF, YouTube, chunking

**Goal:** the same outline flow accepts an article PDF and a YouTube video, and long sources are chunked.

**Scope:**

- PDF picker; `validateUpload`; pdf.js text extract on the device; empty-text fallback (local OCR or paste).
- YouTube URL field; server best-effort transcript; paste fallback with copy steps for each device.
- Chunking with progress text.
- Keep 5A caps; count each chunk toward the rate limit.

**Out of scope:** visual layout.

**Acceptance:**

- A text PDF produces an outline without uploading the PDF bytes.
- A picture-only PDF shows the fallback, not a crash.
- A YouTube URL either fills the transcript or shows Paste the transcript.
- A long paste shows part progress and still ends in one outline.
- iPad Files app can pick a PDF.

**Test plan:**

- Unit tests: PDF text join/clean, empty-text detection, YouTube URL parse, chunk boundaries, progress labels.
- Fake transcript fetch success and failure.
- Browser: pick a small text PDF; paste a YouTube URL that fails in CI and confirm the paste box; long text shows parts.

**Paul’s check:** one article PDF, one YouTube video (paste if fetch fails), one long paste.

---

### Phase 5C — Layout templates and preview

**Goal:** the outline becomes a one-page sketchnote on screen, drawn by the app.

**Scope:**

- Templates: **Radial**, **Linear flow**, **Grid**.
- Handwriting font file, boxes, connectors, matched Palette icons (recolour optional; Original is enough).
- Switch template without calling Azure again.
- Preview on phone, iPad, and PC. Pinch or buttons to zoom the preview.

**Out of scope:** moving items, export, save, print draft.

**Acceptance:**

- Same outline + template gives the same layout in tests.
- Text is real text, not a generated picture.
- Missing icons show the fallback frame.
- Layout remains readable in phone portrait.

**Test plan:**

- Unit tests: each template places 5 and 8 ideas without overlap beyond a set tolerance; connectors attach to the right boxes.
- Browser: generate or load a fixture outline, switch the three templates, check icons.

**Paul’s check:** look at all three templates on iPad and phone.

---

### Phase 5D — Edit the layout

**Goal:** Paul can move items, edit text, and swap icons before anything is saved.

**Scope:**

- Drag to move; tap to edit phrase; Swap icon from the Palette; optional add/remove a connector label.
- Undo for the last several edits.
- Keyboard nudge on PC.
- Unsaved-change warning if he leaves the page.

**Out of scope:** export and library save.

**Acceptance:**

- Switching template may rebuild positions; warn before that happens.
- Swap icon updates the drawing.
- Touch drag does not scroll the page away on iPad.
- 44 px handles.

**Test plan:**

- Unit tests: move, edit, swap, undo/redo stack.
- Browser: drag a box on iPad viewport, edit a phrase, swap an icon, undo.

**Paul’s check:** fix one phrase and one icon on the iPad.

---

### Phase 5E — Export and save to the library

**Goal:** PNG, SVG, and PDF export, and save into the library like other sketchnotes.

**Scope:**

- Download PNG, SVG, PDF.
- **Save to library:** title, date, source, tags (`generated` plus any he adds), notebook optional.
- Store the editable draft on this device and a way to reopen it from the saved card or from Generate.
- `emitLibraryChange` so Auto-sync can upload the saved file.
- Thumbnail via the existing path.
- README tap-by-tap export and save.

**Out of scope:** paper-draft print mode (next phase). OneDrive draft sync may wait if it would enlarge the PR; saved files still sync.

**Acceptance:**

- Saved card opens in the viewer.
- SVG contains text and icons, no script.
- Backup export includes the new sketchnote file.
- v1/v2 backups still import.

**Test plan:**

- Unit tests: SVG structure, PDF/PNG blob types, draft store round-trip, DB upgrade keeps old data (`fake-indexeddb`).
- Browser: save, open viewer, reload, confirm the card remains.

**Paul’s check:** save one generated sketchnote, find it in the library, open it, sync if OneDrive is connected.

---

### Phase 5F — Draft to draw on paper

**Goal:** print or export a light draft Paul can copy onto paper.

**Scope:**

- **Draw on paper** toggle on the preview.
- A4 / US Letter, portrait.
- Light boxes, short phrases, icon names, room to write.
- Print / Save PDF and Download PNG.
- README: print from iPad, Android, and Windows.

**Acceptance:**

- Draft printout is readable in pencil-planning, not a heavy finished poster.
- Paper size matches Cheat-sheets.
- Works from Safari 16 print / share.

**Test plan:**

- Unit tests: draft style flags do not change idea text; page size mm matches cheatsheet helpers where reused.
- Browser: open draft mode, check print CSS, download PNG.

**Paul’s check:** print or Save PDF on the iPad, draw one page on paper, scan it with **Scan page** as usual.

---

### Phase 5G — Docs, offline shell, and hardening

**Goal:** finish the public-site edges after the feature works.

**Scope:**

- README: full Generate guide, YouTube paste steps, privacy sentence, cost note, Azure key rotation.
- Spec and SKILLS ontology: **Generate**, **Outline**, **Generated draft**, **Draw on paper**.
- Service worker precache `/generate`; still never cache `/api/`.
- Rotate-key notes: Azure Key 1 / Key 2, then update Vercel, then redeploy.
- If 5A rate limits were in-memory only, add a durable counter only if real abuse or Paul asks.

**Acceptance:**

- A new visitor can read how Generate is locked and how setup works.
- About / version still works.
- `/generate` opens offline with the “needs internet to generate” message.

**Test plan:**

- PWA asset tests for the new precache path.
- README contains the setup headings from section 14.
- Browser offline open of `/generate`.

**Paul’s check:** read the README steps and confirm they match the live buttons.

---

## 13. Suggested PR titles

| Phase | Title |
| --- | --- |
| 5A | Add locked Generate outline from pasted text |
| 5B | Add PDF, YouTube, and chunking to Generate |
| 5C | Lay out generated sketchnotes with Palette icons |
| 5D | Edit generated sketchnote layouts |
| 5E | Export and save generated sketchnotes |
| 5F | Add draw-on-paper draft printouts |
| 5G | Document and harden Generate |

---

## 14. Tap-by-tap Azure and Vercel setup (for Paul)

Do this **after Phase 5A is merged and the site has updated**. Use a computer if you can; the Azure and Vercel sites are easier with a mouse. You can still read these steps on the iPad.

You will create a **new** Azure OpenAI resource named like **Sketchnote OpenAI**. Do **not** open or copy keys from the Practice Pal resource.

Have a notes app ready. You will copy four values, then paste them into Vercel. Do not paste those values into email, chat, GitHub, or the Sketchnote Library page itself.

### 14.1 Create a resource group (keeps Sketchnote costs separate)

1. Open [https://portal.azure.com](https://portal.azure.com) and sign in with the same Azure account you already use.
2. In the top search bar, type **Resource groups** and open **Resource groups**.
3. Click **Create**.
4. Choose your subscription.
5. For **Resource group**, type `sketchnote-library`.
6. For **Region**, pick a region close to you that also offers Azure OpenAI (for example **East US** or **Sweden Central**). Remember this region.
7. Click **Review + create**, then **Create**.
8. Wait until the portal says the resource group was created.

### 14.2 Create the Sketchnote Azure OpenAI resource

1. In the Azure portal search bar, type **Azure OpenAI** and open **Azure OpenAI**.
2. Click **Create** (or **Create Azure OpenAI**).
3. **Subscription:** the same subscription you already use.
4. **Resource group:** `sketchnote-library`.
5. **Region:** the same region as the resource group.
6. **Name:** `sketchnote-openai` (if that name is taken, add a short suffix such as `sketchnote-openai-paul`).
7. **Pricing tier:** **Standard S0**.
8. Click **Next** until you reach **Network**.
9. Leave network access as **All networks** (the Vercel server must be able to reach it). The key still stays secret.
10. Click **Review + create**, then **Create**.
11. Wait until the portal says the resource is ready, then click **Go to resource**.

If the portal offers to upgrade the resource to a Foundry resource, you can accept. The names on later screens may then say **Keys and Endpoint** or **Keys**. The values you need are the same.

### 14.3 Copy the endpoint and a key

1. Stay on the **sketchnote-openai** resource.
2. In the left menu, open **Keys and Endpoint** (sometimes under **Resource Management**).
3. Copy **Endpoint**. It looks like `https://sketchnote-openai.openai.azure.com/`. Paste it into your notes as **Endpoint**.
4. Click **Show** next to **Key 1**, then copy **Key 1**. Paste it into your notes as **Key**. Treat this like a password.
5. Leave Key 2 unused for now. It is the spare if you ever rotate keys.

### 14.4 Deploy the model

Use **one** of these two portals. Pick the one that matches what you see after you sign in.

**If you use Microsoft Foundry** ([https://ai.azure.com](https://ai.azure.com)):

1. Open [https://ai.azure.com](https://ai.azure.com) and sign in.
2. Open the **sketchnote-openai** resource or its project. If you see a **New Foundry** toggle, either position is fine; follow the labels that match.
3. Open **Deployments**, or **Models + endpoints**, or **Models**.
4. Click **Deploy model** → **Deploy base model**.
5. Search for **gpt-4.1-mini** and select it. If that model is missing in your region, choose **gpt-4o-mini** and write that down.
6. Click **Confirm**.
7. Set **Deployment name** to `sketchnote-mini`. The app will call this name, not the model’s catalogue name.
8. Set **Deployment type** to **Global Standard** (or **Standard** if Global is not offered).
9. If you see **Tokens per Minute Rate Limit**, choose a small cap such as **20,000** to **50,000**. You can raise it later.
10. Leave the default content filter on.
11. Click **Deploy**.
12. Wait until the status is **Succeeded**.
13. Write **sketchnote-mini** in your notes as **Deployment**.

**If you stay in the Azure portal:**

1. Open the **sketchnote-openai** resource.
2. Click **Go to Foundry portal** / **Explore** if the portal asks you to deploy models there, then follow the Foundry steps above.
3. If you see **Model deployments** in the Azure resource, open it, click **Manage deployments**, then **Deploy model**, and use the same model and the name `sketchnote-mini`.

### 14.5 Create two secrets of your own

1. Invent a **generator passphrase** of at least 16 characters. Use words you can type on the iPad. This is what you will type in Sketchnote Library to unlock Generate.
2. Invent a second long random string for the cookie secret (at least 32 characters). A password manager can generate this.
3. Write both in your notes as **Passphrase** and **Cookie secret**.

### 14.6 Add the five values to Vercel

1. Open [https://vercel.com](https://vercel.com) and sign in.
2. Open the **sketchnote-library** project.
3. Click **Settings**.
4. Click **Environment Variables**.
5. Add each variable below. For each one: type the **Name**, paste the **Value**, tick **Production**, **Preview**, and **Development** if those boxes are shown, then click **Save**.

   | Name | Value from your notes |
   | --- | --- |
   | `SKETCHNOTE_AZURE_OPENAI_ENDPOINT` | Endpoint |
   | `SKETCHNOTE_AZURE_OPENAI_API_KEY` | Key |
   | `SKETCHNOTE_AZURE_OPENAI_DEPLOYMENT` | `sketchnote-mini` |
   | `SKETCHNOTE_GENERATOR_PASSPHRASE` | Passphrase |
   | `SKETCHNOTE_GENERATOR_COOKIE_SECRET` | Cookie secret |

6. Do **not** add these names with a `NEXT_PUBLIC_` prefix. That prefix would publish them to every visitor’s browser.
7. After all five are saved, open **Deployments**.
8. Open the latest Production deployment, click the **⋯** menu, and click **Redeploy**. Confirm.
9. Wait until the redeploy status is **Ready**.

### 14.7 Try Generate

1. Open Sketchnote Library on the device you use most.
2. If a banner says a newer version is available, tap **Reload**.
3. Tap **Generate** in the top bar.
4. Type your generator passphrase and tap **Unlock**.
5. Paste a short paragraph and tap **Generate outline**.
6. You should see a title and several key ideas.

If the page says setup is not finished, the redeploy may still be running, or a variable name may not match exactly (including capital letters).

### 14.8 Monthly cost alert

Azure budgets send email. They do **not** stop spending by themselves.

1. In the Azure portal search bar, type **Cost Management** and open it.
2. Open **Budgets** (under **Cost Management**).
3. Click **Add**.
4. Scope the budget to the **sketchnote-library** resource group if the portal lets you pick a resource group. If not, use the subscription and add a filter for that resource group.
5. Name: `sketchnote-openai-monthly`.
6. Reset period: **Monthly**.
7. Amount: **5** (US dollars), or another small number you prefer.
8. Add alert emails at **50%**, **80%**, and **100%**, using an address you read.
9. Click **Create**.

If Microsoft Foundry shows **Cost control** for this resource, you may also add a monthly spending control that **blocks** usage at 100%. That feature may be labelled preview. The email budget is the required step; the block is optional.

### 14.9 If you need to turn Generate off quickly

1. In Vercel → **Settings** → **Environment Variables**, delete `SKETCHNOTE_AZURE_OPENAI_API_KEY` or change the passphrase.
2. Redeploy Production.
3. Optional: in Azure, open the deployment and lower TPM to the minimum, or delete the deployment.

### 14.10 If a key may have leaked

1. Azure → **sketchnote-openai** → **Keys and Endpoint**.
2. Copy **Key 2**.
3. Vercel → replace `SKETCHNOTE_AZURE_OPENAI_API_KEY` with Key 2 → Save → Redeploy.
4. After the site works, click **Regenerate Key 1** in Azure so the old key stops working.

---

## 15. Implementation notes for coding agents

- Follow `SKILLS.md`. Pure logic in `src/lib/`. Thin UI. Storage only through `getStore()`.
- Do not put Azure calls in client components.
- Do not add `NEXT_PUBLIC_` Azure variables.
- Do not import Practice Pal code or reuse its env names.
- Prefer `fetch` to Azure REST over a heavy SDK, unless a small official client is clearly simpler. Justify any new dependency in the PR.
- Keep YouTube fetching small and honest. If it fails, return the paste fallback. Do not add proxy services.
- Safari 16: reuse `openPdf` / pdf.js polyfills; do not assume `Promise.withResolvers` without them.
- Never merge.

---

## 16. Open questions for Paul

Recommended defaults are in **bold**. Reply with the numbers you want to change, or say “use the defaults.”

1. Model: **gpt-4.1-mini** or gpt-4o-mini?
2. Monthly Azure budget email amount: **$5**?
3. Default paper for drafts: **A4** or US Letter?
4. After a generated page is saved, should the editable draft sync through OneDrive in Phase 5E, or **stay on that device at first**?
5. Unlock: **one passphrase you type on each device** (recommended), or also hide the Generate button until unlocked?
6. YouTube: **try fetch, then paste if it fails** (recommended), or paste-only from the start?

---

## 17. Done when

Phase 5 is done when Paul can, on iPad, phone, and PC:

1. Unlock Generate.
2. Start from pasted text, a text PDF, or a YouTube transcript (fetched or pasted).
3. Read a structured outline matched to his icons.
4. See a one-page layout in three templates, edit it, export PNG/SVG/PDF, and save it in the library.
5. Print a light draft and draw the real sketchnote on paper.
6. Keep the Azure key only in Vercel, with a monthly budget email, and with Generate closed to the public.
