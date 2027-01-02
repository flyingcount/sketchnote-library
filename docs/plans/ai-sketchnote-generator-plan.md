# AI sketchnote generator — implementation plan

Status: **phases 5A–5H are merged**. Phase **5I** (docs and hardening) is the remaining phase. This plan itself does not add feature code.  
Audience: Paul Chan (owner, non-developer) and coding agents who will implement **one phase per pull request** after Paul asks for that phase.  
Paul merges. Agents never merge.

This plan turns a source (pasted text, an article PDF, or a YouTube video) into a sketchnote that Sketchnote Library lays out itself, using Paul’s own snipped icons. Drawing still happens on paper. The generator is a helper for structure, layout, and a printable draft.

There are two ways to get the outline:

- **Handoff mode** (no API cost, no Azure setup): Paul uses his own Gemini or Copilot subscription. The app builds a prompt, copies it, and opens Gemini or Copilot. Paul pastes the answer back.
- **Azure mode** (optional, paid per use): a small Sketchnote server function calls Paul’s separate Azure OpenAI deployment.

Both modes produce the same outline JSON and use the same later layout, edit, export, and save steps.

---

## 0. How to use this plan

1. Read this whole plan once. Answer the short questions in [section 16](#16-open-questions-for-paul) if you can; each later phase can start with the recommended default if you skip a question.
2. Ask for **one phase at a time**, in order: **5A → 5B → 5C → 5D → 5E → 5F → 5G → 5H → 5I**.
3. Each phase is its own pull request against `main`. You try it, then you merge it (or ask for fixes).
4. Phases **5A** and **5B** need **no** Azure or Vercel setup. After 5A is merged, you can already summarise pasted text with Gemini or Copilot.
5. Phase **5C** is the first time Azure mode needs the tap-by-tap setup in [section 14](#14-tap-by-tap-azure-and-vercel-setup-for-paul). Do those steps **after** 5C is merged and deployed. Azure mode is optional. Handoff keeps working if you skip Azure.
6. Do not combine phases. Later phases stay small so a problem in layout does not block input, and a problem in Azure does not block handoff or the rest of the library.

Existing phases 1–4E stay as they are. This work is **Phase 5**.

### Why handoff ships first

Handoff needs no server, no API key, and no passphrase. It can go live on the current static PWA. Azure mode needs a new server function, Vercel secrets, and Paul’s Azure setup. Shipping handoff first lets Paul try Generate with subscriptions he already pays for, at no extra API cost, and it still works if Azure is never set up.

---

## 1. Goal

Turn a source into a sketchnote Paul can edit, export, save in the library, or print as a draft to draw on paper.

Sources:

- Cut-and-pasted text
- An article saved as a PDF
- A YouTube video

The app already has a paper-and-scan library, a PDF viewer, local handwriting OCR, and an Icon Palette snipped from Paul’s own drawings. Drawing apps are not good enough for pen, pencil, and shading on paper, so the generator must **not** become a drawing app and must **not** ask an image model to paint the page.

The app cannot drive the Gemini or Copilot apps. Handoff is a copy-and-paste round trip that Paul controls.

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
| Sync | Optional client-side OneDrive. Manifest version 1. `parseSyncManifest` already keeps unknown keys so a newer manifest can round-trip through an older build. Tombstones today cover sketchnotes, icons, and notebooks. No app server. |
| PWA | Service worker already **ignores `/api/`** and never caches non-GET requests. New generator pages still need precache entries. |
| Secrets | `.gitignore` already ignores `.env*`. The only public env var is `NEXT_PUBLIC_ONEDRIVE_CLIENT_ID` (a Microsoft app id, not a secret). |
| Separation | README and spec: completely separate from Practice Pal and Sheet Music Library. No shared accounts, database, storage, or code. |
| Devices | README and tests already target iPadOS 16.7 / Safari 16, phone, and desktop. Touch targets use `.tap` (44×44 px). Handwriting font stack today: `"Bradley Hand", "Segoe Print", "Comic Sans MS"`. |
| Uploads | `validateUpload`: PDF/PNG/JPG/WebP, magic bytes, max 200 MB. |
| PDF writing | `src/lib/scan-pdf.ts` writes image-only PDFs from JPEGs (camera scans). Cheat-sheets print with the browser and can download PNG. |
| Theme | Warm paper-and-ink in `src/app/globals.css`. |

**Handoff mode needs no new server pieces.** Prompt building, clipboard copy, opening Gemini or Copilot, parsing the pasted answer, and saving the in-progress draft all run in the browser.

**Azure mode still needs these small Vercel server pieces** (Next.js Route Handlers), and nothing else:

The library, viewer, Palette, OCR, scanner, OneDrive, and handoff can stay client-side. Azure mode cannot, because:

1. The Azure OpenAI key must never reach the browser or the public GitHub repo.
2. Browsers cannot fetch YouTube transcripts (YouTube does not allow that cross-origin call). Handoff avoids that fetch for Gemini by putting the YouTube link in the prompt.
3. A public website needs a lock, size caps, and rate limits that a visitor cannot turn off, because Azure calls spend Paul’s money.

| Piece | Role |
| --- | --- |
| `POST /api/generate/unlock` | Checks Paul’s generator passphrase. Sets a signed, `HttpOnly`, `Secure`, `SameSite=Lax` cookie. |
| `POST /api/generate/lock` | Clears that cookie. |
| `GET /api/generate/status` | Says whether this browser is unlocked, and whether Azure env vars are present. Never returns the key, endpoint, or passphrase. |
| `POST /api/generate/outline` | Accepts extracted **text** (not the PDF file). Calls the Sketchnote Azure deployment. Returns structured JSON. |
| `POST /api/generate/youtube-transcript` | Best-effort public caption fetch for one video id. On any failure, returns a plain “paste the transcript” error. Used by Azure mode only. |

No new database. No user accounts. No analytics. No shared storage with Practice Pal.

Environment variables (Vercel **server** only; never `NEXT_PUBLIC_`). Needed only for Azure mode:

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

Keep: pasted text; PDFs via the pdf.js the app already uses; YouTube via a transcript fetch in Azure mode, with paste-the-transcript as the reliable fallback; chunk long inputs in Azure mode.

Refine:

- **Extract PDF text on the device** with pdf.js `getTextContent()`. In Azure mode, send only the extracted text to `/api/generate/outline`. In handoff mode, put that extracted text in the prompt. The PDF file itself never needs to leave the iPad or PC.
- **If a PDF has almost no text** (a scan, or a picture-only export), say so in plain words and offer two fallbacks: run the **existing local OCR** on those pages, or paste the article text. Do not send page images to Azure in Phase 5.
- **Handoff + YouTube:** for Gemini, put the YouTube link in the prompt. Gemini can read many YouTube links directly, so this path does not fetch a transcript. For Copilot, try the same link first; if Copilot cannot read the video, Paul pastes the transcript. Always keep a **Paste the transcript** box.
- **Azure + YouTube fetch is best-effort.** In 2026–2027 YouTube often blocks caption downloads from cloud servers (Vercel included) and sometimes returns an empty caption file. The server may try a short, documented public-caption request. It must **not** use residential proxies, stolen cookies, or other bypass tricks. If the fetch fails, the page immediately shows **Paste the transcript** and tap-by-tap steps for copying captions on iPad, Android, and Windows.
- **Official YouTube Data API is not the main path.** Downloading captions for a video Paul does not own needs the video owner’s permission. A Data API key would also be another secret. Paste remains the reliable path.
- **Chunking (Azure mode):** split long text on paragraph / caption-time boundaries. Summarise each chunk to short notes, then ask the model for one sketchnote outline from those notes. Show progress (“Reading part 2 of 5”). Cap the number of chunks so one request cannot run away (see [section 8](#8-abuse-protection-cost-privacy-and-errors)).
- **Long sources in handoff:** if the extracted text is longer than a comfortable paste (start with about 40,000 characters), say so and ask Paul to shorten it or split it. Do not silently drop the end of an article.

### 3.2 Structure

Keep: an AI model returns JSON with title, 5 to 8 key ideas, short phrases, relationships or flow, and a suggested icon per idea, matched against Paul’s Icon Palette, with a fallback.

Refine:

- Send the model a **compact catalogue** of Palette icons: `id`, `label`, `category`, `tags`. Do **not** send icon image bytes. Matching stays on the device after the JSON returns, so a renamed icon still works and the request stays small. In handoff, the same catalogue is listed in the prompt.
- Matching order: exact label → label contains / is contained → tag overlap → category + keyword → fallback.
- Fallback when nothing matches: a labelled empty frame with the suggested icon words, plus **Swap icon**. Paul can snip a new icon later and swap it in.
- Ask the model for **short phrases** (about 3 to 8 words), not paragraphs. Sketchnotes fail when the boxes fill with essay text.
- **Azure mode:** validate the JSON on the server. If the model returns broken JSON, retry once with a “JSON only” repair prompt, then show a plain error.
- **Handoff mode:** validate and parse on the device, tolerantly (see [section 3.5](#35-handoff-mode-gemini-or-copilot)).
- Never render unvalidated model text as HTML (`dangerouslySetInnerHTML` stays forbidden).

Recommended Azure model: **`gpt-4.1-mini`**, deployment name **`sketchnote-mini`**, Global Standard. Reasons: structured JSON is reliable enough, the context window is large, and the January 2027 Global list price is about **$0.40 / 1M input tokens** and **$1.60 / 1M output tokens**. `gpt-4o-mini` is cheaper (about $0.15 / $0.60) if Paul prefers that in the open questions. Do not deploy a large model such as full `gpt-4.1` for this job.

### 3.3 Render

Keep: the app lays out the sketchnote; handwriting-style font; boxes; arrows or connectors; Paul’s own icons; a few templates (radial, linear flow, grid); editable (move, edit text, swap icons); export PNG, SVG, and PDF; save into the library like other sketchnotes.

Refine:

- **Ship one open-licence handwriting font** (for example Patrick Hand or Caveat, SIL Open Font License) as a same-origin file. System fonts differ on iPad, Android, and Windows, so exports would not match. Keep the existing CSS stack as a fallback while the file loads.
- **Layout is deterministic code** in `src/lib/`, not a second AI call. Same outline + same template = same starting layout. That makes tests possible and keeps Azure cost to the outline step. Handoff and Azure share this layout code.
- **SVG is the master drawing.** PNG and PDF are produced from that SVG (canvas for PNG; PDF can wrap a high-resolution PNG using the existing JPEG/PDF writer path, or print the SVG page). Text stays real text in the SVG so it does not garble.
- **Save two things:** (1) a normal library sketchnote (PNG or PDF file) so gallery, viewer, notebooks, and backup keep working; (2) an editable **draft** (outline + positions + icon ids) in a new IndexedDB store so Paul can reopen and keep editing. Tag the saved sketchnote `generated`.
- **OneDrive is required for saved generated sketchnotes.** The saved PNG or PDF is an ordinary library file. When OneDrive is connected, it syncs through the **existing** OneDrive path to Paul’s PC, phone, and iPad, the same way a scan does. Auto-sync uploads it after save.
- **The editable draft also syncs through OneDrive** in the same save phase. Add an optional manifest key `generatedDrafts` and an optional tombstone map of the same name. Existing manifests without that key still sync. Older app builds ignore the new key (unknown keys are already preserved). Newest `updatedAt` wins. Deleting a draft writes a tombstone so the other devices honour the deletion and do not bring it back.
- Editing uses pointer events (finger, Pencil, mouse), 44 px handles, and keyboard nudges, same as the scanner corners.

### 3.4 Draft to draw on paper

Keep: print or export a draft layout Paul can hand-draw from.

Refine:

- Draft mode is a **view of the same layout**, not a second generator. It uses light grey boxes, short phrases, icon **names** (and a faint icon if he wants), and more empty space for handwriting.
- Print / Save PDF, and Download PNG, using the same A4 / US Letter choice as Cheat-sheets.
- After he draws and scans, the scan is a normal library sketchnote. The generated draft can stay as a reference card tagged `generated` and `draft`.

### 3.5 Handoff mode (Gemini or Copilot)

This is an alternative to Azure mode. It uses Paul’s own Gemini or Copilot subscription. There is no extra API bill from Sketchnote Library.

The app cannot type into Gemini or Copilot, and it cannot read their answers by itself. Paul does the paste.

**Flow:**

1. Paul opens **Generate**, chooses the source (paste, PDF, or YouTube), and taps **Summarise with Gemini** or **Summarise with Copilot**.
2. The app builds a ready-made prompt that asks for the exact outline JSON in [section 10](#10-suggested-json-shape-for-implementers), including the Palette icon catalogue.
3. For pasted text or a PDF, the prompt contains that text. For YouTube + Gemini, the prompt contains the YouTube link (and asks Gemini to use the video). For YouTube + Copilot, the prompt contains the link if Paul wants to try it, plus a reminder that he can paste the transcript instead.
4. The app copies the prompt to the clipboard and opens Gemini or Copilot in a new tab (web link, or the installed app if the device offers it).
5. Paul pastes the prompt, sends it, copies the answer, and comes back to Sketchnote Library.
6. He pastes the answer into **Paste the answer**. The app validates and parses it, then shows the same outline screen Azure mode uses. Later layout, edit, export, and save steps are identical.

**Parse rules (tolerant):**

- Strip Markdown code fences such as ` ```json ` … ` ``` `.
- If there is prose around the JSON, take the first `{` … last `}` block and parse that.
- Accept the JSON even if `iconId` is missing; matching fills it on the device.
- If the JSON is invalid or missing required fields, show a clear error and a **Try again** prompt Paul can copy back into Gemini or Copilot (“Return only the JSON object, with no other words.”).
- Fallback: if there is no usable JSON, accept a plain bullet summary (title line plus 5 to 8 bullets). Turn each bullet into an idea with a short phrase, empty links, and `flow: "linear"`. Tell Paul it used the simpler summary.

**iPad Safari 16, Android PWA, and Windows:**

- Clipboard: call `navigator.clipboard.writeText` from the tap handler. Safari 16 may refuse clipboard access, especially in the Home Screen app. If copy fails, show the full prompt in a selectable box with **Copy prompt** and **Select all**, and tell Paul to copy it himself.
- New tab: open Gemini or Copilot with a normal link (`target="_blank"`, `rel="noopener noreferrer"`) so iPad Safari treats it as a user tap. Suggested web addresses: `https://gemini.google.com/app` and `https://copilot.microsoft.com/`. If a new tab is blocked, show the address as a tap target.
- Coming back: iPadOS may freeze or reload the Home Screen app. **Save the in-progress Generate draft** (source, extracted text, prompt, pasted answer, parsed outline) to IndexedDB as soon as each step finishes, and restore it when Generate opens again. Do not rely on in-memory React state alone.
- Returning from Gemini must not wipe the paste box or the source.

**No setup:** handoff needs no Azure resource, no Vercel variables, and no passphrase. If Azure is not configured, hide or disable **Generate with Azure** and leave the Gemini and Copilot buttons available.

**Public site:** anyone who opens Generate can use handoff on **their** Gemini or Copilot account. That does not spend Paul’s Azure money. Azure mode stays locked.

---

## 4. What Phase 5 will not do

- Draw or shade for Paul inside the app.
- Image-generation models (DALL·E, GPT image, Gemini image, and similar).
- Drive Gemini or Copilot automatically, or read their screens.
- A public Azure generator that anyone can spend Paul’s money on.
- Shared Azure keys, deployments, databases, or login with Practice Pal.
- Uploading library scans to Azure.
- Perfect YouTube transcript fetch on every video.
- Multi-page generated sketchnotes in the first layout phase (one page first; a second page can be a later request).
- Changing OneDrive login or the Microsoft App ID used for sync.

---

## 5. Server, lock, and public-site rules

These rules apply to **Azure mode**. Handoff does not call `/api/generate/*`.

The GitHub repo is public. The live site is public. Treat every Generate endpoint as reachable by strangers.

**Who can use Azure mode:** only a browser that has unlocked with `SKETCHNOTE_GENERATOR_PASSPHRASE`. There is no Practice Pal login and no new Microsoft login. OneDrive stays optional for the rest of the library; once connected, generated saves sync like other sketchnotes.

**Cookie:** `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, about 30 days. The passphrase is typed once per device. It is not stored in `localStorage` and not written into the client JavaScript bundle.

**If env vars are missing:** Azure mode stays hidden or says setup is not finished, with a link to the README steps. Handoff still works. The rest of the library keeps working. Local `npm run dev` without keys behaves the same way.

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

**Content Security Policy:** add a CSP when the first `/api/generate` route ships. Allow same-origin scripts, the existing pdf.js/OCR workers, Microsoft login/Graph hosts already used by OneDrive, and opening Gemini / Copilot in a new tab. Do not allow the browser to call `*.openai.azure.com`. Handoff phases before Azure may add a lighter CSP that only needs the Gemini and Copilot origins for navigation, not for `fetch`.

---

## 6. Cost estimates

### Handoff mode

**$0** extra API cost to Sketchnote Library or Azure. Paul uses the Gemini or Copilot subscription he already has. Limits and any subscription fees are whatever Google or Microsoft already charge him for that account. Vercel function cost stays at zero for handoff, because no server route runs.

### Azure mode (January 2027 Azure list prices)

Prices below are **Global Standard** list prices from the public Azure OpenAI pricing page, checked January 2027. Paul’s bill can differ by region, tax, and agreement. Recheck the pricing page when Phase 5C is implemented. These costs apply only when Paul chooses **Generate with Azure**.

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
| 40 Azure generations / month, mixed length | — | about **$0.40–$1.00** | about **$0.15–$0.40** |

If Paul uses only handoff, the Azure bill for Generate stays **$0**.

YouTube transcript fetch has no Azure cost. Failed fetches cost nothing on Azure. Gemini reading a YouTube link has no Sketchnote API cost.

A sensible monthly Azure budget alert is **$5**, which is far above personal use and still small if something goes wrong. The passphrase, caps, and TPM limit matter more than the model choice.

Vercel function use for a personal lock-and-outline API is expected to stay inside normal hosting. Recheck the Vercel plan if Hobby function limits ever block a deploy.

---

## 7. Privacy

- Library scans, Palette icons, notebooks, and OCR text stay on the device unless Paul already syncs them to **his** OneDrive.
- **Handoff mode:** when Paul pastes the prompt into Gemini or Copilot, the source text (or the YouTube link) and the Palette **labels/tags** go to **Google or Microsoft under Paul’s own signed-in account**. Sketchnote Library does not send that text to Azure, and it does not receive the Gemini or Copilot password. Google’s and Microsoft’s own privacy terms for those apps apply. Say this in one plain sentence on the Generate page.
- **Azure mode:** Generate sends **source text** (paste, PDF extract, or transcript) and the **icon catalogue** (labels/tags, not pictures) to the Sketchnote server, then to **Paul’s** Azure OpenAI resource.
- Azure OpenAI does not use customer prompts to train the public OpenAI models. Say this in the Generate page in one plain sentence, and link Microsoft’s data-privacy note in the README.
- Do not send data to Practice Pal, OpenAI’s public API, or any other model vendor from the Sketchnote server.
- Unlock cookie is first-party on the Sketchnote site only.
- OneDrive sync of generated PNG/PDF files and editable drafts uses Paul’s existing OneDrive folder, the same as other library items.
- Backups: exported library files stay as they are today. If drafts are added to backups, they contain outline text Paul already generated; they still must not contain Azure keys.

---

## 8. Abuse protection, cost, privacy, and errors

Covered in sections 5–7. Error copy must be plain:

| Situation | What Paul sees |
| --- | --- |
| Clipboard blocked | “Could not copy automatically. Select the prompt and copy it yourself.” |
| New tab blocked | “Tap this link to open Gemini (or Copilot).” |
| Came back and Generate reloaded | The in-progress draft is restored. |
| Pasted answer is not usable JSON | “That answer was not the outline the app needs. Copy the try-again prompt and ask once more.” |
| Bullet fallback used | “Used a simpler bullet summary. You can still edit the phrases.” |
| Not unlocked (Azure) | “Unlock Generate with your passphrase.” |
| Wrong passphrase | “That passphrase did not match.” |
| Azure setup missing | “Azure Generate is not set up on this site yet. You can still use Gemini or Copilot.” |
| Text too long | “This source is too long. Paste a shorter part, or split it.” |
| PDF has no text | “This PDF has no selectable text. Try local text reading, or paste the article.” |
| YouTube blocked (Azure) | “YouTube did not give this site the transcript. Paste the transcript instead.” |
| Rate limit | “Generate is resting. Try again in a few minutes.” |
| Azure busy / quota | “The sketchnote model is busy. Try again shortly.” |
| Azure key/setup wrong | “Generate could not reach the sketchnote model. Check the Vercel settings.” |
| Offline | “Gemini, Copilot, and Azure Generate need an internet connection. Your library still works offline.” |
| Model JSON failed (Azure) | “The outline came back unreadable. Try again.” |

Never show raw Azure error bodies, keys, or stack traces.

---

## 9. Devices

Every Generate screen must work on:

- iPad with **iPadOS 16.7.16** and **Safari 16** (including the Home Screen app)
- Android phone in **portrait**
- Windows PC (Chrome or Edge)

Rules already used in this app still apply: 44 px tap targets, safe-area insets, portrait and landscape, visible focus, labels on icon buttons, `aria-live` for status. PDF extract must use the existing Safari 16 pdf.js path. File pickers must work with the iPad Files app. Drag-to-move must use pointer events, not mouse-only APIs. Downloads and Print / Save PDF must work in Safari 16 (open the file or use the share sheet if a direct download is awkward).

Handoff must also survive: clipboard permission quirks, opening Gemini or Copilot in a new tab, switching apps, and coming back to the PWA without losing the in-progress draft.

The library stays offline-first. **Handoff and Azure Generate need the network** (Gemini, Copilot, or the Sketchnote server). The Generate page itself should still open offline and explain that. Parsing a previously pasted answer can still work offline after the answer is on the device.

---

## 10. Suggested JSON shape (for implementers)

Keep this stable from Phase 5A onward so later layout phases do not need a new model contract. Handoff prompts and Azure mode both ask for this shape.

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
  "flow": "linear",
  "structure": {
    "primary": "journey",
    "secondary": null,
    "reason": "One sentence on why this structure fits the content.",
    "mapping": "How the key ideas sit on that structure, in order or position.",
    "drawingHint": "Draw a winding road from bottom-left to top-right with 5 milestones."
  }
}
```

Rules: 5 to 8 ideas; `flow` is `linear`, `radial`, or `grid`; `iconId` is filled on the device after matching, not trusted from the model.

`structure` is optional so older outlines and drafts still parse. When present, `primary` is one of: `sequence`, `timeline`, `journey`, `growth`, `decline`, `development`, `cycle`, `comparison`, `cause_effect`, `problem_solution`, `analysis`, `hierarchy`, `abstraction`, `deduction`, `radial`. `secondary` may be null. Later layout phases (5E onward) should read `structure.primary` when choosing a starting layout, and still allow Paul to switch templates.

---

## 11. Data and files later phases may add

Do not add these in the plan PR. Implementation phases may:

- Route `/generate` and nav label **Generate**
- `src/lib/generate-*.ts` pure helpers (prompt build, tolerant parse, chunk, match icons, layout, export)
- IndexedDB store for the in-progress Generate session (handoff resume)
- `src/app/api/generate/...` Route Handlers (Azure mode only, from Phase 5C)
- IndexedDB `DB_VERSION = 3` with a new `generated_drafts` store (add only; never drop old stores)
- Optional `Sketchnote` field such as `generatedDraftId` (optional, so old notes stay valid)
- OneDrive manifest optional `generatedDrafts` map; tombstones optional `generatedDrafts` map; add `generatedDrafts` to `KNOWN_MANIFEST_KEYS` when that phase ships
- README tap-by-tap Generate steps; Azure/Vercel steps only for Azure mode
- `docs/v1-spec.md` and `SKILLS.md` updates when behaviour ships
- Precache `/generate` in `public/sw.js`
- A bundled handwriting font under `public/fonts/`

Backup and OneDrive: saved PNG/PDF sketchnotes sync on the existing path. Editable drafts sync in the save phase through the optional `generatedDrafts` key. Backups should include drafts once that store exists; older backups without drafts still import.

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

### Phase 5A — Handoff outline from pasted text

**Goal:** Paul can turn pasted text into a structured outline using Gemini or Copilot, with no Azure setup.

**Why first:** no server, no key, no passphrase. Generate can ship on the current static PWA.

**Scope:**

- `/generate` page: paste box, **Summarise with Gemini**, **Summarise with Copilot**, prompt preview, **Paste the answer**.
- Build the outline prompt, including the Palette catalogue.
- Copy to clipboard, with Safari 16 fallback.
- Open Gemini or Copilot in a new tab.
- Tolerant parse, try-again prompt, bullet-summary fallback.
- Persist and restore the in-progress draft when the PWA is left and reopened.
- Icon matching against the local Palette (text catalogue only).
- README: tap-by-tap handoff steps for iPad, Android, and Windows. State that no Azure setup is needed.
- Precache `/generate`.

**Out of scope:** PDF, YouTube, Azure, layout drawing, export, paper draft.

**Acceptance:**

- With no Azure env vars, Generate still offers Gemini and Copilot.
- A short paste produces a prompt that asks for the section 10 JSON, including an optional overall `structure`.
- Copy works, or the manual-copy fallback appears.
- A pasted answer with code fences or surrounding prose still parses.
- Invalid paste shows a clear error and a try-again prompt.
- A bullet list can become a simple outline.
- Leaving Generate and coming back on iPad restores the draft.
- Works on iPad Safari 16, Android portrait, and Windows.
- No API key, passphrase, or server route is required.

**Test plan:**

- Unit tests: prompt contents, fence stripping, prose wrapping, invalid JSON, bullet fallback, icon matching, draft persist/restore helpers.
- Browser: paste a paragraph, tap Summarise with Gemini (stub `window.open` if needed), confirm copy or fallback; paste a fenced JSON fixture; reload `/generate` and confirm the draft returns.
- Confirm the client bundle contains no Azure key (there is none yet).

**Paul’s check after merge:** open Generate, paste a short article, summarise with Gemini or Copilot, paste the answer, read the outline. No Azure steps.

---

### Phase 5B — Handoff PDF and YouTube

**Goal:** the same handoff flow accepts an article PDF and a YouTube video.

**Scope:**

- PDF picker; `validateUpload`; pdf.js text extract on the device; empty-text fallback (local OCR or paste). Put extracted text in the handoff prompt.
- YouTube URL field. Gemini prompt uses the link. Copilot prompt uses the link and still offers **Paste the transcript**.
- Keep the in-progress draft save from 5A, including extracted PDF text and the YouTube URL.

**Out of scope:** Azure, visual layout.

**Acceptance:**

- A text PDF produces a prompt that contains the extracted article text, without uploading the PDF.
- A picture-only PDF shows the fallback, not a crash.
- A YouTube URL for Gemini produces a prompt that contains the link and does not call a transcript server.
- Copilot YouTube still offers paste-the-transcript.
- iPad Files app can pick a PDF.
- Still no Azure setup.

**Test plan:**

- Unit tests: PDF text join/clean, empty-text detection, YouTube URL parse, Gemini vs Copilot prompt differences.
- Browser: pick a small text PDF; paste a YouTube URL; confirm the prompt text.

**Paul’s check:** one article PDF and one YouTube video through Gemini or Copilot.

---

### Phase 5C — Azure outline from pasted text (optional)

**Goal:** Paul can also unlock Azure mode and turn pasted text into the same outline JSON, without leaving the app.

**Scope:**

- Server routes: unlock, lock, status, outline.
- Passphrase cookie, size caps, rate limits, no key in the client.
- **Generate with Azure** on `/generate`, beside the handoff buttons.
- Same outline screen and icon matching as 5A.
- README: how to unlock, plus the Azure and Vercel setup in [section 14](#14-tap-by-tap-azure-and-vercel-setup-for-paul).
- CSP for the new network feature.
- `.env.example` with **names only**, no real values.

**Out of scope:** Azure PDF/YouTube/chunking, layout drawing, export, paper draft. Handoff stays available.

**Acceptance:**

- With env vars missing, handoff still works and Azure mode explains setup.
- Wrong passphrase cannot call outline.
- Right passphrase + short paste returns 5–8 ideas.
- Key, endpoint, and passphrase never appear in page source, network responses, or the repo.
- Works on iPad Safari 16, Android portrait, and Windows.

**Test plan:**

- Unit tests: cookie sign/verify, text cap, JSON validation, rate-limit counter.
- Handler tests with a fake Azure `fetch` (no live key in CI).
- Browser: unlock, paste a paragraph, see ideas; reload keeps unlock; Lock clears it; handoff buttons still work; offline library still opens.
- Confirm `git grep` finds no real key.

**Paul’s check after merge:** finish section 14 if he wants Azure mode, open Generate, unlock, paste a short article, read the outline. Handoff still works without those steps.

---

### Phase 5D — Azure PDF, YouTube, chunking

**Goal:** Azure mode accepts an article PDF and a YouTube video, and long sources are chunked.

**Scope:**

- Reuse 5B PDF extract. Send extracted text to the outline API, not the PDF bytes.
- YouTube URL field; server best-effort transcript; paste fallback with copy steps for each device.
- Chunking with progress text.
- Keep 5C caps; count each chunk toward the rate limit.
- Handoff PDF/YouTube from 5B stays as it is.

**Out of scope:** visual layout.

**Acceptance:**

- A text PDF produces an Azure outline without uploading the PDF bytes.
- A picture-only PDF shows the fallback, not a crash.
- A YouTube URL either fills the transcript or shows Paste the transcript.
- A long paste shows part progress and still ends in one outline.
- Handoff YouTube still uses the Gemini link path.

**Test plan:**

- Unit tests: chunk boundaries, progress labels.
- Fake transcript fetch success and failure.
- Browser: Azure path with a small text PDF; a YouTube URL that fails in CI shows the paste box; long text shows parts.

**Paul’s check:** if Azure is set up, one article PDF, one YouTube video (paste if fetch fails), one long paste.

---

### Phase 5E — Layout templates and preview

**Goal:** the outline becomes a one-page sketchnote on screen, drawn by the app.

**Scope:**

- Templates: **Radial**, **Linear flow**, **Grid**. If the outline has `structure.primary`, use that as the starting layout hint, then still allow the three templates.
- Handwriting font file, boxes, connectors, matched Palette icons (recolour optional; Original is enough).
- Switch template without calling Azure or Gemini again.
- Preview on phone, iPad, and PC. Pinch or buttons to zoom the preview.
- Works for outlines from handoff or Azure.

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

### Phase 5F — Edit the layout

**Goal:** Paul can move items, edit text, and swap icons before anything is saved.

**Scope:**

- Drag to move; tap to edit phrase; Swap icon from the Palette; optional add/remove a connector label.
- Undo for the last several edits.
- Keyboard nudge on PC.
- Unsaved-change warning if he leaves the page.
- Keep writing the in-progress draft so an iPad reload does not lose edits.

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

### Phase 5G — Export, save to the library, and OneDrive sync

**Goal:** PNG, SVG, and PDF export, save into the library like other sketchnotes, and sync both the saved file and the editable draft through OneDrive.

**Scope:**

- Download PNG, SVG, PDF.
- **Save to library:** title, date, source, tags (`generated` plus any he adds), notebook optional.
- The saved PNG or PDF is a normal sketchnote file. `emitLibraryChange` so Auto-sync uploads it. When OneDrive is connected, that file syncs through the **existing** OneDrive path to PC, phone, and iPad.
- Store the editable draft in `generated_drafts` and a way to reopen it from the saved card or from Generate.
- Sync drafts in this same phase: optional manifest key `generatedDrafts`, optional tombstone map `generatedDrafts`, newest `updatedAt` wins, deletions honoured on every device. v1 manifests without the key still parse. Older builds that do not know the key must not lose sketchnotes, icons, or notebooks.
- Deleting the saved sketchnote also deletes (and tombstones) its linked draft, unless a later design keeps the draft on purpose; the PR must pick one rule and document it. Default: delete the linked draft with the sketchnote.
- Thumbnail via the existing path.
- README tap-by-tap export, save, and “it syncs like other sketchnotes.”

**Out of scope:** paper-draft print mode (next phase).

**Acceptance:**

- Saved card opens in the viewer.
- SVG contains text and icons, no script.
- Backup export includes the new sketchnote file.
- v1/v2 backups still import.
- With OneDrive connected, the saved PNG/PDF appears on another device after sync.
- The editable draft appears on the other device after sync, and a deletion on one device stays deleted on the other.
- A v1 OneDrive manifest still syncs.

**Test plan:**

- Unit tests: SVG structure, PDF/PNG blob types, draft store round-trip, DB upgrade keeps old data (`fake-indexeddb`), manifest parse with and without `generatedDrafts`, tombstone merge, deletion does not resurrect a draft.
- Browser: save, open viewer, reload, confirm the card remains.
- Mocked Graph sync: push a generated sketchnote and draft; pull on a second fake device; delete and confirm the tombstone.

**Paul’s check:** save one generated sketchnote, find it in the library, open it, tap **Sync now** if needed, and confirm it appears on another device. Reopen the draft on that device if OneDrive is connected.

---

### Phase 5H — Draft to draw on paper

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

### Phase 5I — Docs, offline shell, and hardening

**Goal:** finish the public-site edges after the feature works.

**Scope:**

- README: full Generate guide for handoff and Azure, YouTube paste steps, privacy sentences (Gemini/Copilot account vs Azure), cost note, Azure key rotation.
- Spec and SKILLS ontology: **Generate**, **Handoff**, **Outline**, **Generated draft**, **Draw on paper**.
- Service worker precache `/generate`; still never cache `/api/`.
- Rotate-key notes: Azure Key 1 / Key 2, then update Vercel, then redeploy.
- If 5C rate limits were in-memory only, add a durable counter only if real abuse or Paul asks.

**Acceptance:**

- A new visitor can read how handoff works with no setup, and how Azure Generate is locked.
- About / version still works.
- `/generate` opens offline with the “needs internet to generate” message.

**Test plan:**

- PWA asset tests for the new precache path.
- README contains the handoff steps and, if Azure shipped, the setup headings from section 14.
- Browser offline open of `/generate`.

**Paul’s check:** read the README steps and confirm they match the live buttons.

---

## 13. Suggested PR titles

| Phase | Title |
| --- | --- |
| 5A | Add Gemini and Copilot handoff outline from pasted text |
| 5B | Add PDF and YouTube to Generate handoff |
| 5C | Add optional Azure Generate outline from pasted text |
| 5D | Add PDF, YouTube, and chunking to Azure Generate |
| 5E | Lay out generated sketchnotes with Palette icons |
| 5F | Edit generated sketchnote layouts |
| 5G | Export, save, and OneDrive-sync generated sketchnotes |
| 5H | Add draw-on-paper draft printouts |
| 5I | Document and harden Generate |

---

## 14. Tap-by-tap Azure and Vercel setup (for Paul)

**Handoff mode needs none of these steps.** Skip this whole section if you only use Gemini or Copilot.

Do this **after Phase 5C is merged and the site has updated**, and only if you want **Generate with Azure**. Use a computer if you can; the Azure and Vercel sites are easier with a mouse. You can still read these steps on the iPad.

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
5. Search for **gpt-4.1-mini** and select it. If that model is missing in your region, choose **gpt-4o-mini** and write that down. Azure currently lists **gpt-4.1-mini** as deprecated, with retirement on **14 April 2027**. Existing Azure customers can still deploy it until then. The app calls the deployment name `sketchnote-mini`, not the catalogue model name.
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

1. Invent a **generator passphrase** of at least 16 characters. Use words you can type on the iPad. This is what you will type in Sketchnote Library to unlock Azure Generate.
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

6. Do **not** add these names with a `NEXT_PUBLIC_` prefix. That prefix would publish them to every visitor’s browser. The five names must match exactly, including capital letters:
   - `SKETCHNOTE_AZURE_OPENAI_ENDPOINT`
   - `SKETCHNOTE_AZURE_OPENAI_API_KEY`
   - `SKETCHNOTE_AZURE_OPENAI_DEPLOYMENT`
   - `SKETCHNOTE_GENERATOR_PASSPHRASE`
   - `SKETCHNOTE_GENERATOR_COOKIE_SECRET`
7. After all five are saved, open **Deployments**.
8. Open the latest Production deployment, click the **⋯** menu, and click **Redeploy**. Confirm.
9. Wait until the redeploy status is **Ready**.

### 14.7 Try Azure Generate

1. Open Sketchnote Library on the device you use most.
2. If a banner says a newer version is available, tap **Reload**.
3. Tap **Generate** in the top bar.
4. Tap **Generate with Azure**.
5. Type your generator passphrase and tap **Unlock**.
6. Paste a short paragraph and tap **Generate outline**.
7. You should see a title and several key ideas.

If the page says setup is not finished, the redeploy may still be running, or a variable name may not match exactly (including capital letters). Gemini and Copilot should still work.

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

### 14.9 If you need to turn Azure Generate off quickly

1. In Vercel → **Settings** → **Environment Variables**, delete `SKETCHNOTE_AZURE_OPENAI_API_KEY` or change the passphrase.
2. Redeploy Production.
3. Optional: in Azure, open the deployment and lower TPM to the minimum, or delete the deployment.
4. Handoff with Gemini or Copilot keeps working.

### 14.10 If a key may have leaked

1. Azure → **sketchnote-openai** → **Keys and Endpoint**.
2. Copy **Key 2**.
3. Vercel → replace `SKETCHNOTE_AZURE_OPENAI_API_KEY` with Key 2 → Save → Redeploy.
4. After the site works, click **Regenerate Key 1** in Azure so the old key stops working.

---

## 15. Implementation notes for coding agents

- Follow `SKILLS.md`. Pure logic in `src/lib/`. Thin UI. Storage only through `getStore()`.
- Handoff phases must not add Azure calls, API routes, or secrets.
- Do not put Azure calls in client components.
- Do not add `NEXT_PUBLIC_` Azure variables.
- Do not import Practice Pal code or reuse its env names.
- Prefer `fetch` to Azure REST over a heavy SDK, unless a small official client is clearly simpler. Justify any new dependency in the PR.
- Keep YouTube fetching small and honest. If it fails, return the paste fallback. Do not add proxy services.
- Handoff must not scrape Gemini or Copilot. Copy, open, and parse only.
- Safari 16: reuse `openPdf` / pdf.js polyfills; do not assume `Promise.withResolvers` without them. Treat clipboard and `window.open` as allowed to fail.
- OneDrive draft sync must keep `MANIFEST_VERSION = 1`, add only optional keys, and honour tombstones.
- Never merge.

---

## 16. Open questions for Paul

Recommended defaults are in **bold**. Reply with the numbers you want to change, or say “use the defaults.”

1. Model for Azure mode: **gpt-4.1-mini** or gpt-4o-mini?
2. Monthly Azure budget email amount: **$5**? (Handoff stays $0 either way.)
3. Default paper for drafts: **A4** or US Letter?
4. Unlock for Azure mode: **one passphrase you type on each device** (recommended), or also hide the Azure button until unlocked? Handoff needs no passphrase.
5. YouTube in Azure mode: **try fetch, then paste if it fails** (recommended), or paste-only from the start? Handoff still uses the Gemini YouTube link.

The earlier question about keeping editable drafts on one device is closed: **saved PNG/PDF files and editable drafts both sync through OneDrive** in Phase 5G.

---

## 17. Done when

Phase 5 is done when Paul can, on iPad, phone, and PC:

1. Open Generate with no Azure setup and summarise with Gemini or Copilot (handoff).
2. Optionally unlock Azure Generate if he completed the Azure setup.
3. Start from pasted text, a text PDF, or a YouTube video (Gemini link in handoff; transcript fetched or pasted in Azure mode).
4. Read a structured outline matched to his icons.
5. See a one-page layout in three templates, edit it, export PNG/SVG/PDF, and save it in the library.
6. See that saved generated sketchnote, and its editable draft, on his other devices after OneDrive sync.
7. Print a light draft and draw the real sketchnote on paper.
8. Keep any Azure key only in Vercel, with a monthly budget email, and with Azure Generate closed to the public.
