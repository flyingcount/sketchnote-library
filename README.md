# Sketchnote Library

A paper-and-scan sketchnote library, PDF viewer, and hand-drawn icon palette. It is an installable web app (PWA) that works offline on iPad, phone, and PC.

You draw and shade your sketchnotes on real paper, then scan them. Sketchnote Library keeps those scans organised, searchable, and easy to read.

**Your sketchnotes stay on your device.** Phase 1 stores everything in the browser's own storage (IndexedDB). There is no account, no server, and no setup. Use **Backup → Export backup** to save a copy you can keep or move to another device.

Sketchnote Library is a standalone app. It is completely separate from Sheet Music Library and Practice Pal.

## What it does

- **Add scans:** upload scanned PDFs and page photos (PNG, JPG, WebP), several at a time, by drag-and-drop or the file picker. Each sketchnote gets a crisp first-page thumbnail.
- **Scan page:** photograph a paper page with the phone or tablet camera, straighten it, clean the paper, and save it straight into the library.
- **Details:** title (taken from the file name), date (today by default), source (book, talk, podcast, meeting), tags, and a short note.
- **Find things:** gallery or list view, live search across title, source, tags, notes, and extracted handwriting (OCR), tag filter pills with counts, and sorting (newest first, oldest first, title A–Z).
- **Edit and delete:** edit details from the library or beside the viewer; delete asks for confirmation first.
- **Viewer:** Previous / Next, "Page X of Y", arrow keys, swipe and edge taps on touch screens, zoom (+, −, 100%, Fit width, Fit page), and a **Paper boost** toggle that brightens dull scans without changing the file. Large scanned PDFs stay readable on iPadOS 16. If a page cannot be drawn, the viewer says so and offers **Try again**.
- **Backup:** export the whole library to one JSON file and import it again (newer copies win, nothing is duplicated).
- **Offline app:** installable PWA with an offline indicator. Your library, viewer, Icon Palette, printable Cheat-sheets, and Practice open without a connection.

### Phase 2: Icon Sniper and Icon Palette

- **Snip icon:** open a sketchnote in the viewer and tap **Snip icon**. Drag a **rectangle** around a drawing, or switch to the **freehand lasso**. Dragging in Snip mode never turns the page, and it works with a mouse, finger, or Apple Pencil.
- **Sharp snips:** PDFs are re-rendered at high resolution (at least 2×) and images are cropped at full resolution, so icons stay crisp.
- **Smooth paper removal:** the paper colour is sampled from the snip, including warm, grey, or uneven scanned paper. Paper becomes fully transparent, dark pen lines stay solid, and light pencil or marker shading stays soft and semi-transparent. Edge colours are cleaned so shading does not carry a pale fringe onto another background.
- **Stray marks:** tiny isolated scanner specks are removed automatically, and a quick **Eraser** (finger, Pencil, or mouse) rubs out neighbouring lines that crept into the snip.
- **Tight trim:** the transparent border is cropped to the outermost strokes, with a small 3 px margin, so icons sit close together when reused.
- **Preview and save:** a live preview on a checkerboard (or light-paper or dark background) shows the result and its pixel size. Controls: **Crisp ink / Keep shading / Original**, Transparent paper, Paper cutoff, Shading softness, stray-speck cleanup, and Tight trim. Give the icon a name, a category (People, Arrows & Connectors, Frames & Banners, Concepts, Objects, Other), and tags.
- **Icon Palette (`/palette`):** open it from **Icon Palette** in the top bar. Icons appear on checkerboard cards with their name, category, tags, size, and a link to the source page. Search by name, category, or tag, filter by category and tag, and sort by newest, oldest, or name.
- **Reuse:** **Copy PNG** copies the transparent PNG to the clipboard, **Download PNG** saves it, **Download SVG** saves a PowerPoint-ready vector copy, **Source page** jumps back to the page it came from, and you can edit or delete each icon.
- **Backup:** backups now include your snipped icons. Backups made with Phase 1 still import normally. Deleting a sketchnote also removes the icons snipped from it.

### Phase 3: Printable Cheat-sheets and Handwriting OCR Search

- **Printable icon cheat-sheets (`/cheatsheet`):** open **Cheat-sheets** in the top bar (or tap **Print cheat-sheet** from the Icon Palette). Choose **A4** or **US Letter**, portrait or landscape, 3–6 columns, category grouping, labels, tags, and dashed grid guidelines, filter or pick specific icons, then tap **Print / Save PDF** or **Download PNG** to keep a visual vocabulary beside your sketchbook.
- **Local handwriting OCR search:** each newly uploaded scan is automatically indexed once on your device using a local same-origin OCR engine (your scans never leave your device, and OCR works offline once loaded). Search the library for words written inside your scans and see a highlighted handwriting snippet on matching cards.
- **Editable text & auto-tag suggestions:** open any sketchnote's **Details** panel in the viewer to run or re-run OCR, fix any misread words in the extracted text, and accept or dismiss suggested tags with one tap. Existing scans can also be indexed in one tap using **Scan handwriting** in the library.

### Phase 4B: Built-in phone and tablet camera scanner

- **Scan page:** in the Library, tap **Scan page** (camera icon) next to **Add**.
- **Take the photo:** if the browser can open the camera, a live view appears with a large shutter button. You can also tap **Take photo** (opens the device camera) or **Choose a photo** (picks a picture already on the device). If the camera is missing or blocked, those photo buttons still work.
- **Straighten the page:** drag the four round corners onto the corners of the paper. You can also tap a corner and nudge it with the arrow keys. Tap **Rotate 90°** if the page is sideways.
- **Paper boost:** this is on by default. It lightens grey or warm photographed paper toward white and keeps dark ink dark. Tap it to turn it off.
- **More than one page:** tap **Add page** to keep the current page and photograph the next one. After two or more pages, you can save them as separate sketchnotes or as one PDF sketchnote.
- **Save:** tap **Save**. One page is stored as a JPEG, titled like **Scan 2026-12-28 (1)**, with the tag **scan**. A batch of two or more pages opens a save step: **Save as separate pages** keeps those JPEG cards, or **Save as one sketchnote** joins the pages into one PDF. The PDF title starts as **Scan** and today’s date, and you can type a different title. You can also pick a notebook. Handwriting search then runs on the device, the same as for uploaded scans. If Auto-sync is on, the new pages upload to OneDrive a few seconds later.
- Closing the scanner turns the camera off. Photos stay on this device; nothing is sent to a Sketchnote Library server.

### Phase 4C: Notebooks

- **Notebooks** sit in a row above the gallery. Use them to group sketchnotes, for example **Books**, **Meetings**, **Talks**, or **Music**. Tags still work as well.
- **All** shows every sketchnote. **Unfiled** shows sketchnotes that are not in a notebook. Existing sketchnotes start as Unfiled.
- Tap a notebook card to show only the sketchnotes in that notebook. Search and tags still apply.
- Each notebook card shows a cover picture and how many sketchnotes it holds. The cover is the picture you chose, or the most recently updated sketchnote in that notebook.
- Deleting a notebook does **not** delete its sketchnotes. They move to **Unfiled**.

## Use notebooks

1. Open Sketchnote Library.
2. Above the gallery, tap **New notebook**.
3. Type a name, for example **Books**. You can also tap a colour circle.
4. Tap **Create notebook**. The new notebook appears in the row.
5. On a sketchnote card, tap the **notebook** icon (the small book). You can also open the sketchnote, tap **Details**, and use the **Notebook** list.
6. Choose the notebook, then tap **Move** (or **Save** / **Save details**).
7. Repeat for another sketchnote.
8. Tap the notebook card to see only those sketchnotes. Tap **All** to see everything again, or **Unfiled** to see sketchnotes that are not in a notebook.
9. To rename a notebook, change its cover, or delete it, tap the **⋯** button on that notebook card.
10. To rename, tap **Rename notebook**, type the new name, then tap **Save name**.
11. To choose a cover, pick a sketchnote in the **Cover** list, then tap **Save cover**.
12. To delete the notebook, tap **Delete notebook**, then confirm. The sketchnotes stay in the library and become Unfiled.

Notebooks are saved on this device, included in **Backup → Export backup**, and synced by OneDrive (including Auto-sync) when OneDrive is connected.

### Phase 4D: Recolour icons, SVG for PowerPoint, and ZIP export

- On the **Icon Palette**, tap an ink colour: **Original**, **Charcoal**, **Navy**, **Terracotta**, or **White**. White is for dark slides, so that preview sits on a dark square.
- The colour you tap is remembered on this device. **Copy PNG**, **Download PNG**, **Download SVG**, and **Export ZIP** all use that colour.
- Recolouring does **not** change the icon stored in the library. The original transparent PNG stays the master copy (including soft pencil shading). OneDrive and backups still keep that original PNG.
- **Download SVG** traces the drawing into clean vector shapes. The file has no embedded photo, so PowerPoint can turn it into a shape you can recolour, resize, and refill.
- **Export ZIP** packs the icons that are currently visible (the same search, category, and tag filters). Choose **PNG**, **SVG**, or **PNG + SVG**. If no icons match the filters, **Export ZIP** stays off.

## Recolour an icon and reuse it

1. Open Sketchnote Library.
2. Tap **Palette** in the top bar.
3. Find the icon you want. You can search, or tap a category or tag.
4. Tap an ink colour, for example **Navy**. You can tap the colour in the bar at the top, or on the icon card.
5. Check the preview. Soft shading becomes a lighter tint of that colour. If you tap **White**, the preview background turns dark so the white ink is easy to see.
6. Tap **Copy PNG** to copy the recoloured transparent picture, or tap **Download PNG** to save it.
7. Paste or insert the PNG into Notes, Keynote, PowerPoint, or another app.

The saved icon in the Palette is still the original. Tap **Original** to see and copy it unchanged.

## Download an SVG and recolour it in PowerPoint

1. Open Sketchnote Library and tap **Palette**.
2. Tap the ink colour you want the drawing to start as (for example **Charcoal** or **Navy**). **White** is fine for a dark slide.
3. On the icon card, tap **Download SVG**. A file named like `light-bulb.svg` is saved.
4. Open **Microsoft PowerPoint** and open your presentation.
5. Tap or click **Insert**.
6. Tap or click **Pictures**.
7. Choose **This Device** (or **Picture from File** on some versions).
8. Find the `.svg` file you downloaded and insert it.
9. Tap or click the picture so it is selected.
10. To change the colour: open **Graphics Format** (or **Shape Format**), tap or click **Graphics Fill**, and pick a colour.
11. To turn it into a PowerPoint shape you can edit more fully: with the picture selected, tap or click **Graphics Format**, then **Convert to Shape** (some versions say **Convert to Shapes**). After that you can use **Shape Fill**, drag the corners to resize, and change the outline.
12. If **Convert to Shape** is missing, your PowerPoint version may still let you recolour with **Graphics Fill**. You can also ungroup the graphic if PowerPoint offers **Ungroup**.

The SVG is a drawing made of shapes, not a photo. That is why PowerPoint can recolour it.

## Export several icons as a ZIP

1. Open Sketchnote Library and tap **Palette**.
2. If you only want some icons, search or tap a category or tag so only those icons are showing.
3. Tap the ink colour you want.
4. Under **ZIP export format**, tap **PNG**, **SVG**, or **PNG + SVG**.
5. Tap **Export ZIP**. A file named like `sketchnote-icons-2026-12-28.zip` is saved.
6. Open the ZIP on your computer. PNG files sit in folders named after the icon categories. If you chose **PNG + SVG**, the SVG files are in an extra `svg` folder.

### Phase 4E: Visual vocabulary practice

- **Practice (`/practice`):** tap **Practice** in the top bar. You see the name of one of your own Palette icons. Sketch it on paper (or picture it), then reveal the original drawing and mark **Got it** or **Practice again**.
- You can practise every icon, or only one category, or icons with certain tags. Session length can be 10 cards, 20 cards, or all matching icons.
- **Practice again** puts that icon back a few cards later, so tricky drawings come round again in the same session. At the end you can tap **Practice the tricky ones again**.
- Practice scores stay on this device only. They are **not** copied into backups and **not** synced to OneDrive.

### Phase 5A: Generate an outline with Gemini or Copilot

- **Generate (`/generate`):** tap **Generate** in the top bar. Paste a short article or notes, then tap **Copy prompt for Gemini** or **Copy prompt for Copilot**. After it says **Copied ✓**, tap **Open Gemini** or **Open Copilot**.
- The app copies a ready-made prompt first. It opens Gemini or Copilot only after the copy succeeds. You paste the prompt there, copy the answer, come back, and paste it into **Paste the answer**.
- No Azure setup, API key, or passphrase is needed. You use the Gemini or Copilot account you already have.
- If the phone or iPad cannot copy automatically, the prompt stays on screen with **Copy prompt** and **Select all**. The Copy button still finishes, even if the phone clipboard does not answer.
- If you leave Generate to use Gemini or Copilot, the draft stays on this device. Opening Generate again brings the paste, prompt, and answer back.

### Phase 5B: Article PDF and YouTube

- On **Generate**, tap **Article PDF** to choose a PDF from Files. The PDF stays on this device. The app reads the text and puts that text in the prompt.
- If the PDF is scanned images with no text layer, tap **Try local text reading** or **Paste the article**.
- Tap **YouTube** and paste a video link. Gemini’s prompt uses the link. Copilot’s prompt uses the link and still offers **Paste the transcript**.
- The draft still saves the extracted PDF text and the YouTube link if you leave and come back.

### Phase 5C: Optional Azure Generate from pasted text

- **Generate with Azure** sits under the Gemini and Copilot buttons. It is optional.
- If Azure is not set up on the site, Generate says so. **Gemini and Copilot still work.** You do not need Azure to summarise.
- After you finish the Azure and Vercel setup below, tap **Generate with Azure**, type your generator passphrase, and tap **Unlock**. Then paste text, load a PDF, or paste a YouTube link, and tap **Generate outline**. The same outline screen appears, including the suggested structure card.
- A PDF stays on this device. The app reads the text here and sends only that text to Azure.
- For YouTube, Azure tries to fetch the transcript. If YouTube does not give it, the page shows the steps under the Azure button: open the video, tap Show transcript, copy it, and paste it into **Paste the transcript**. You can also use Gemini with the link.
- A long source is read in parts. The page says **Asking Azure... chunk 2 of 5**, then combines the parts into one outline. Progress and any error also appear directly under the Azure button.
- Tap **Lock** when you want this device to forget the unlock.
- The Azure key stays in Vercel. It is never typed into Sketchnote Library.

### Phase 5E: One-page layout preview

- After an outline is ready, Generate draws a one-page sketchnote preview on screen. You can still draw the real page on paper from that preview.
- The page starts from the suggested structure: a numbered list can start as a grid, a comparison as two columns, and a radial or cycle idea as a hub.
- Tap **Radial**, **Linear flow**, or **Grid** to switch templates. This does not call Gemini, Copilot, or Azure again.
- Matched Palette icons appear in the boxes. If nothing matches, the box shows an empty frame and the suggested icon words.
- Use **Zoom in**, **Zoom out**, and **Fit page**. On a phone or iPad you can also pinch the preview.

### Phase 5F: Edit the layout

- After the outline is ready, drag a box on the one-page layout to move it. Tap a box to select it.
- Use the round handle to resize the selected box. On a computer, arrow keys nudge the selected box.
- Edit the title, phrase, and detail. Add, remove, or reorder ideas. Keep 5 to 12 ideas.
- Tap **Swap icon** and choose an icon from the Icon Palette, or tap **Clear icon**.
- Add or remove arrows, and edit an arrow label.
- **Undo**, **Redo**, and **Reset to generated** are under the preview.
- Switching template keeps your words and icons. If you moved boxes, the page asks before rearranging them.
- Edits stay in the Generate draft on this device, so a reload keeps them.

### Phase 5G: Save, export, and sync

- Tap **Download PNG**, **Download SVG**, or **Download PDF** to keep a copy of the page.
- Tap **Save to library**. The page is stored as a normal sketchnote tagged `generated`.
- Open **Library**. The saved card opens in the viewer. Tap **Edit layout** to reopen the editable draft.
- If OneDrive is connected, tap **Sync now**. The saved page and the editable draft appear on the other device after it syncs.
- Deleting the saved sketchnote also deletes its editable draft. A deletion stays deleted on the other device.
- If the same draft was edited on two devices, the newer edit is kept.
- Saving works offline. The next sync uploads it. If Microsoft asks you to sign in again, tap **Sign in again**.

### Phase 5H: Draft to draw on paper

- After the layout preview, tap **Draw on paper**. The draft is a light guide, not a finished poster.
- Choose **A4** or **Letter**, and **Portrait** or **Landscape**. The millimetres match Icon Cheat-sheets.
- Light dashed boxes show the numbered ideas, short phrases, icon suggestions, and the structure drawing hint. Leave the empty line for your own notes.
- Tap **Light guides** to switch to **Faint guides**. Tap **Outline only** to hide the extra detail. Tap **Checklist** to add a tick box beside each idea.
- Tap **Print**. On a computer, use the browser print dialog. On iPad Safari, tap **Print** or use Share, then Print. On Android, use the print or share-to-print choice. The printout is the draft page only.
- Tap **Download PDF** or **Download PNG** to keep the draft.
- Tap **Reference view** to prop the phone or tablet beside the paper. The text is large. Where the browser allows it, the screen stays awake. Tap **Close reference** when you finish.
- Save to library, export of the finished layout, and OneDrive sync stay the same as Phase 5G.

## How Generate works

This is the tap-by-tap guide. On Generate, tap **How Generate works** to read the same steps in the app. Gemini and Copilot need no Azure setup. Azure Generate is optional.

### Gemini or Copilot, pasted text

1. Open Sketchnote Library. If a banner says a newer version is available, tap **Reload**.
2. Tap **About** and check that **Version** is **1.1.17** or newer. Tap **Close**.
3. Tap **Generate**.
4. Tap **Paste text**.
5. Paste a short article or your notes.
6. Tap **Copy prompt for Gemini** or **Copy prompt for Copilot**.
7. Wait until the button says **Copied ✓**. If it does not, tap **Select all** and copy the prompt yourself.
8. Tap **Open Gemini** or **Open Copilot**. Sign in with your own account if asked.
9. Paste the prompt and send it. The paste should be the long prompt.
10. Copy the answer.
11. Come back to Sketchnote Library, paste the answer into **Paste the answer**, and tap **Read the outline**.
12. If you pasted the prompt by mistake, Generate says so. Copy the reply instead, then tap **Read the outline** again.

The source text and your Palette labels go to Google or Microsoft under your own signed-in account. Sketchnote Library does not receive that password, and this path does not use Azure.

### Gemini or Copilot, article PDF

1. Tap **Generate**, then **Article PDF**.
2. Choose a PDF. The PDF stays on this device.
3. Wait until the text is read. If the PDF is only a picture, tap **Try local text reading**, or tap **Paste the article**.
4. Copy the prompt, open Gemini or Copilot, paste the answer back, and tap **Read the outline**.

### Gemini or Copilot, YouTube

1. Tap **Generate**, then **YouTube**.
2. Paste the video link.
3. For Gemini, tap **Copy prompt for Gemini**, then **Open Gemini**, and paste the long prompt.
4. For Copilot, tap **Copy prompt for Copilot**. If Copilot cannot read the video, open the video, copy the transcript, paste it into **Paste the transcript**, copy the prompt again, then open Copilot.
5. Paste the answer back and tap **Read the outline**.

### Azure Generate

Azure Generate needs the setup later on this page. The key stays in Vercel. You type only the passphrase in Sketchnote Library.

1. Tap **Generate**.
2. Tap **Generate with Azure**.
3. If the page says Azure is not set up, Gemini and Copilot still work. Finish the setup, redeploy, then come back.
4. Type your generator passphrase and tap **Unlock**.
5. Tap **Paste text** and paste a short article, or tap **Article PDF** and choose a PDF, or tap **YouTube** and paste a link.
6. Tap **Generate outline**.
7. If YouTube does not give the transcript, open the video, tap the description, tap **Show transcript**, copy the words, paste them into **Paste the transcript**, and tap **Generate outline** again. You can also use Gemini with the link.
8. If the source is long, wait while the page says **Reading part 2 of 5**.
9. Read the title, key ideas, suggested structure, and drawing hint.
10. Tap **Lock** if this browser should ask for the passphrase again.

Azure receives the source text and Palette labels. A PDF file itself stays on this device. Azure OpenAI does not use those prompts to train the public OpenAI models.

### Layout, editing, save, and paper

1. After the outline, look at the one-page preview.
2. Tap **Radial**, **Linear flow**, or **Grid** to try another layout. This does not call Gemini, Copilot, or Azure again.
3. Drag a box to move it. Tap a box to edit the words or swap the icon. Use **Undo** if you change your mind.
4. Tap **Download PNG**, **Download SVG**, or **Download PDF** to keep a copy of the finished preview.
5. Tap **Save to library**. Open **Library** to see the page. Tap **Edit layout** to open the draft again.
6. If OneDrive is connected, tap **Sync now**. The saved page and the editable draft appear on the other device after it syncs.
7. Tap **Draw on paper**. Choose **A4** or **Letter**, and **Portrait** or **Landscape**.
8. Tap **Print**, or tap **Download PDF**. Draw the real sketchnote on paper, then scan it as usual.
9. Tap **Reference view** to prop the phone or tablet beside the paper. Tap **Close reference** when you finish.

### If something goes wrong

- **Sign in again.** OneDrive sign-in lasts about a day. Tap **Sign in again**. You do not need to disconnect first.
- **Failed to fetch.** The phone lost the connection, or the site could not be reached. Check Wi-Fi or mobile data, then try again. The library still opens offline. Gemini, Copilot, and Azure Generate need the internet.
- **Prompt pasted instead of the answer.** Generate says the paste is the prompt. Copy the reply from Gemini or Copilot, paste that, and tap **Read the outline**.
- **No transcript.** YouTube often blocks this site. Paste the transcript yourself, or use Gemini with the link.
- **Blocked or resting.** If Generate says it is resting, wait a few minutes. If a key may have leaked, rotate it with the steps below.
- **Wrong passphrase.** Type the generator passphrase from your notes, not the Azure key.

## Unlock Azure Generate

These steps work only after Phase 5C is merged, the site has updated, and you have finished **Azure and Vercel setup** below. Handoff does not need them.

1. Open Sketchnote Library and tap **Generate**.
2. If a banner says **A newer version is available — Reload**, tap **Reload**.
3. Tap **About** and check that **Version** is **1.1.17** or newer. Tap **Close**.
4. On **Generate**, find **Generate with Azure**.
5. If the page says Azure Generate is not set up yet, Gemini and Copilot still work. Finish the setup, redeploy, then come back.
6. Type your generator passphrase and tap **Unlock**.
7. Tap **Paste text**, paste a short article, and tap **Generate outline**.
8. Or tap **Article PDF**, choose a PDF, wait until the text is read, then tap **Generate outline**. The PDF stays on this device.
9. Or tap **YouTube**, paste a link, and tap **Generate outline**. If the page says YouTube did not give the transcript, paste the transcript or use Gemini.
10. If the source is long, wait while the page says **Asking Azure... chunk 2 of 5**.
11. Read the suggested structure, the drawing hint, the title, and the key ideas.
12. Tap **Lock** if you want this browser to ask for the passphrase again.

## Azure and Vercel setup

**Handoff with Gemini or Copilot needs none of these steps.** Skip this whole section if you only use Gemini or Copilot.

Do this **after Phase 5C is merged and the site has updated**, and only if you want **Generate with Azure**. Use a computer if you can. Do **not** open or copy keys from the Practice Pal Azure resource. Create a new Sketchnote resource.

Have a notes app ready. Copy values into those notes, then paste them into Vercel. Do not paste keys into email, chat, GitHub, or the Sketchnote Library page.

### Create a resource group

1. Open [https://portal.azure.com](https://portal.azure.com) and sign in with the Azure account you already use.
2. In the top search bar, type **Resource groups** and open **Resource groups**.
3. Click **Create**.
4. Choose your subscription.
5. For **Resource group**, type `sketchnote-library`.
6. For **Region**, pick a region close to you that also offers Azure OpenAI, for example **East US** or **Sweden Central**. Remember this region.
7. Click **Review + create**, then **Create**.
8. Wait until the portal says the resource group was created.

### Create the Sketchnote Azure OpenAI resource

1. In the Azure portal search bar, type **Azure OpenAI** and open **Azure OpenAI**.
2. Click **Create**.
3. **Subscription:** the same subscription you already use.
4. **Resource group:** `sketchnote-library`.
5. **Region:** the same region as the resource group.
6. **Name:** `sketchnote-openai`. If that name is taken, add a short suffix such as `sketchnote-openai-paul`.
7. **Pricing tier:** **Standard S0**.
8. Click **Next** until you reach **Network**.
9. Leave network access as **All networks**. The Vercel server must be able to reach it. The key still stays secret.
10. Click **Review + create**, then **Create**.
11. Wait until the resource is ready, then click **Go to resource**.

### Copy the endpoint and a key

1. Stay on the **sketchnote-openai** resource.
2. In the left menu, open **Keys and Endpoint**.
3. Copy **Endpoint**. It looks like `https://sketchnote-openai.openai.azure.com/`. Paste it into your notes as **Endpoint**.
4. Click **Show** next to **Key 1**, then copy **Key 1**. Paste it into your notes as **Key**. Treat this like a password.
5. Leave Key 2 unused for now.

### Deploy the model

1. Open [https://ai.azure.com](https://ai.azure.com) and sign in.
2. Open the **sketchnote-openai** resource or its project.
3. Open **Deployments**, or **Models + endpoints**, or **Models**.
4. Click **Deploy model**, then **Deploy base model**.
5. Search for **gpt-4.1-mini** and select it. If that model is missing, choose **gpt-4o-mini**. Azure currently lists gpt-4.1-mini as deprecated, with retirement on 14 April 2027. Existing customers can still deploy it until then.
6. Click **Confirm**.
7. Set **Deployment name** to `sketchnote-mini`. The app calls this name, not the model’s catalogue name.
8. Set **Deployment type** to **Global Standard**, or **Standard** if Global is not offered.
9. If you see **Tokens per Minute Rate Limit**, choose a small cap such as **20,000** to **50,000**.
10. Leave the default content filter on.
11. Click **Deploy** and wait until the status is **Succeeded**.
12. Write **sketchnote-mini** in your notes as **Deployment**.

If you stay in the Azure portal, open **sketchnote-openai**, click **Go to Foundry portal** if asked, then follow the same model and name.

### Create two secrets of your own

1. Invent a **generator passphrase** of at least 16 characters. Use words you can type on the iPad.
2. Invent a second long random string for the cookie secret, at least 32 characters.
3. Write both in your notes as **Passphrase** and **Cookie secret**.

### Add the five values to Vercel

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

6. Do **not** add a `NEXT_PUBLIC_` prefix. The five names must match exactly, including capital letters.
7. Open **Deployments**.
8. Open the latest Production deployment, click the **⋯** menu, and click **Redeploy**. Confirm.
9. Wait until the redeploy status is **Ready**.

If the page still says setup is not finished, a variable name may not match, or the redeploy may still be running. Gemini and Copilot should still work.

### Monthly cost alert

1. In the Azure portal search bar, type **Cost Management** and open it.
2. Open **Budgets**.
3. Click **Add**.
4. Scope the budget to the **sketchnote-library** resource group if you can.
5. Name: `sketchnote-openai-monthly`.
6. Reset period: **Monthly**.
7. Amount: **5** US dollars, or another small number you prefer.
8. Add alert emails at **50%**, **80%**, and **100%**.
9. Click **Create**.

Azure OpenAI does not use customer prompts to train the public OpenAI models. See [Microsoft’s data privacy note](https://learn.microsoft.com/en-us/azure/ai-foundry/responsible-ai/openai/data-privacy).

Handoff with Gemini or Copilot costs nothing extra beyond the account you already have. Azure Generate is paid per use on your Azure bill. The monthly budget email warns you. It does not stop spending by itself.

### If gpt-4.1-mini retires

Azure lists **gpt-4.1-mini** for retirement on **14 April 2027**. The app calls the deployment name `sketchnote-mini`, not the catalogue model name. You can switch the model and keep the same deployment name.

1. Open [https://ai.azure.com](https://ai.azure.com) and sign in.
2. Open the **sketchnote-openai** resource.
3. Open **Deployments**.
4. Open **sketchnote-mini**.
5. If the portal lets you change the model on that deployment, choose a current small model such as **gpt-4o-mini**, or the replacement Microsoft names for gpt-4.1-mini.
6. If the portal will not change the model, delete the deployment named `sketchnote-mini`, then deploy the new model with the deployment name `sketchnote-mini` again.
7. Wait until the status is **Succeeded**.
8. You do not need to change Vercel if the deployment name is still `sketchnote-mini`.
9. Open Sketchnote Library, unlock Azure Generate, and outline a short paste.

### Change the passphrase

1. Open Vercel → **sketchnote-library** → **Settings** → **Environment Variables**.
2. Edit `SKETCHNOTE_GENERATOR_PASSPHRASE` and save the new passphrase.
3. Redeploy Production and wait until it is **Ready**.
4. On each device, tap **Lock**, then unlock with the new passphrase.

### Rotate the Azure key

1. Azure → **sketchnote-openai** → **Keys and Endpoint**.
2. Copy **Key 2**.
3. Vercel → replace `SKETCHNOTE_AZURE_OPENAI_API_KEY` with Key 2 → Save → Redeploy.
4. After the site works, click **Regenerate Key 1** in Azure so the old key stops working.
5. Gemini and Copilot keep working during this.

## Summarise an article PDF

1. Open Sketchnote Library and tap **Generate**.
2. Tap **Article PDF**.
3. Tap the file button and choose a PDF. On the iPad, this opens the Files app.
4. Wait until the app says it read the text, or until it says the PDF is scanned images with no text layer.
5. If it is scanned images with no text layer, tap **Try local text reading**, or tap **Paste the article** and paste the words yourself.
6. Tap **Copy prompt for Gemini** or **Copy prompt for Copilot**. Wait until the button says **Copied ✓**.
7. Tap **Open Gemini** or **Open Copilot**. Press and hold the message box, tap **Paste**, and send it.
8. Copy the answer, come back, paste the answer, and tap **Read the outline**.

## Summarise a YouTube video

1. Open Sketchnote Library and tap **Generate**.
2. Tap **YouTube**.
3. Paste the video link.
4. Tap **Copy prompt for Gemini** if you want Gemini to try the video from the link. Wait until it says **Copied ✓**.
5. Tap **Open Gemini**. Press and hold the message box and tap **Paste**. The pasted text should be the long prompt, not only the YouTube link.
6. Or tap **Copy prompt for Copilot**, then **Open Copilot**. If Copilot cannot read the video, paste the transcript into **Paste the transcript**, copy the prompt again, then open Copilot.
7. Copy the answer, come back, paste it into **Paste the answer**, and tap **Read the outline**.

## Summarise pasted text with Gemini or Copilot

These steps work on iPad, Android, and Windows. You do not need Azure.

### iPad

1. Connect the iPad to Wi-Fi or mobile data.
2. Open Sketchnote Library. If you usually use the Home Screen icon, open it from there.
3. If a banner says **A newer version is available — Reload**, tap **Reload**.
4. Tap **About** and check that **Version** is **1.1.17** or newer. Tap **Close**.
5. Tap **Generate** in the top bar.
6. Tap the **Paste the text** box.
7. Paste a short article or your notes. Keep it shorter than a very long chapter.
8. Tap **Copy prompt for Gemini** or **Copy prompt for Copilot**.
9. Wait until the button says **Copied ✓**. If it does not, tap **Select all**, copy the prompt yourself.
10. Tap **Open Gemini** or **Open Copilot**. If the iPad asks you to sign in, sign in with your own account.
11. Press and hold the message box, tap **Paste**, then send it. The paste should be the long prompt, not an old YouTube link.
12. Wait for the answer. Select the answer and copy it.
13. Come back to Sketchnote Library. The Generate page should still show your paste. If the app reloaded, open **Generate** again; the draft comes back.
14. Tap **Paste the answer**, paste the answer, then tap **Read the outline**.
15. Read the suggested structure, the drawing hint, the title, and the key ideas. If the answer was not usable, tap **Copy try-again prompt**, paste that into Gemini or Copilot, and try once more.
16. To try another answer, tap **Clear answer and outline**. If an outline is showing, tap it again to confirm. The source and prompt stay. Paste the new answer and tap **Read the outline**.

### Android phone

1. Connect the phone to Wi-Fi or mobile data.
2. Open Sketchnote Library. Hold the phone in portrait.
3. If a banner says **A newer version is available — Reload**, tap **Reload**.
4. Tap **Generate** in the top bar. If you do not see it, swipe the top bar sideways.
5. Tap **Paste the text** and paste a short article.
6. Tap **Copy prompt for Gemini** or **Copy prompt for Copilot**. Wait until it says **Copied ✓**.
7. Tap **Open Gemini** or **Open Copilot**. Press and hold the message box, tap **Paste**, send it, and copy the answer.
8. Come back to Sketchnote Library, paste the answer into **Paste the answer**, and tap **Read the outline**. Check the suggested structure card above the ideas.

### Windows PC

1. Connect the computer to the internet.
2. Open Sketchnote Library in Chrome or Edge.
3. If a banner says **A newer version is available — Reload**, click **Reload**.
4. Click **Generate** in the top bar.
5. Click the **Paste the text** box and paste a short article.
6. Click **Copy prompt for Gemini** or **Copy prompt for Copilot**. Wait until it says **Copied ✓**.
7. Click **Open Gemini** or **Open Copilot**. Paste the prompt, send it, and copy the answer.
8. Come back to Sketchnote Library, paste the answer into **Paste the answer**, and click **Read the outline**. Check the suggested structure card above the ideas.

## Practise drawing your icons

1. Open Sketchnote Library.
2. If you have not snipped any icons yet, open a sketchnote, tap **Snip icon**, and save a few drawings to the Palette.
3. Tap **Practice** in the top bar.
4. If the page says there are no icons yet, tap **Open Icon Palette**, then come back to **Practice**.
5. Tap a **category** if you only want that group. Leave **All categories** selected to use every icon.
6. Tap one or more **tags** if you want a smaller set. Tap a tag again to turn it off.
7. Tap **10 cards**, **20 cards**, or **All matching**.
8. Tap **Start practice**.
9. Read the icon name (and its category and tags). On paper, sketch that icon from memory.
10. Tap **Reveal** (or press the Space bar or Enter). Your original snipped drawing appears.
11. If you remembered it well, tap **Got it** (or press the Right arrow or **G**).
12. If you want another try later in this session, tap **Practice again** (or press the Left arrow or **A**). That icon comes back a few cards later.
13. Keep going until the session ends. The last screen shows how many times you tapped **Got it** and **Practice again**.
14. If some icons were tricky, tap **Practice the tricky ones again**.
15. Tap **Back to setup** to choose a different category, tags, or session length.

On a phone or iPad, turn the device to portrait or landscape; the Reveal, Got it, and Practice again buttons stay large enough to tap. Practice still works if you reload the page with no internet, after you have opened the app once while online.

## Scan a paper page with the camera

1. Open Sketchnote Library.
2. Tap **Scan page** in the top bar (the camera icon, next to **Add**).
3. If the browser asks to use the camera, tap **Allow**.
4. Hold the phone or tablet above the paper page so the whole page is in view.
5. Tap the large round **shutter** button. If you do not see a live camera, tap **Take photo** or **Choose a photo**.
6. Drag each of the four round corners so they sit on the corners of the paper.
7. If the page is sideways, tap **Rotate 90°** until it is the right way up.
8. Leave **Paper boost** on unless you want the original photo colours.
9. To scan another page now, tap **Add page**, then photograph the next page.
10. Tap **Save**. If you are back on the camera screen after **Add page**, tap **Save N pages** instead.
11. If you scanned only one page, it saves straight away as its own JPEG card, titled like **Scan** and today’s date with a page number. There is no extra save choice.
12. If you scanned two or more pages, a save step appears. Choose how to save them:
    - Tap **Save as separate pages** to keep each page as its own JPEG card. The titles continue like **Scan** and today’s date with a page number.
    - Tap **Save as one sketchnote** to join the pages into one PDF. The title starts as **Scan** and today’s date. You can type a different title.
13. On that save step, pick a **Notebook** if you want these pages filed. Leave **Unfiled** if you do not.
14. Tap **Save N pages** or **Save as one sketchnote**, matching the choice you made.
15. Close the scanner if it is still open. The new card (or cards) appears in the library.
16. Tap the card to open it in the viewer. A one-sketchnote PDF uses **Previous** and **Next** to turn the photographed pages. You can snip icons from it, edit its details, and search its handwriting after a short wait.

## Roadmap

| Phase | What it adds |
| --- | --- |
| **Phase 1** | Sketchnote library: upload PDFs and page images, thumbnails, tags, search, sort, viewer with paper-contrast boost, backup, installable offline PWA. |
| **Phase 2** | **Icon Sniper:** snip hand-drawn icons from scanned pages with a rectangle or freehand lasso. The paper is removed smoothly into transparency while pencil and marker shading is kept, the snip is trimmed tightly to the outermost strokes, and a quick eraser removes stray marks. Snips go into a tagged **Icon Palette**, linked back to the source page, with one-tap copy as a transparent PNG. |
| **Phase 3** | Printable A4 / US Letter icon cheat-sheets (print / Save as PDF and PNG download), and local on-device handwriting OCR search with editable extracted text and one-tap automatic tag suggestions. |
| **Phase 4A** | Automatic OneDrive sync: PC, iPad, and phone stay in sync without tapping **Sync now**, with an Auto-sync switch and a quiet status next to the OneDrive button. |
| **Phase 4B** | Built-in camera scanner: photograph a paper page, drag the four corners, straighten and clean it, and save it into the library. |
| **Phase 4C** | Notebooks / Collections: group sketchnotes into notebooks such as Books, Meetings, Talks, and Music, and filter the gallery by notebook. |
| **Phase 4D** | One-tap ink recolouring on the Icon Palette, PowerPoint-ready SVG download, and bulk ZIP export of the icons currently showing. |
| **Phase 4E** | Visual vocabulary practice at `/practice`: recall and sketch your own Palette icons, reveal the drawing, and repeat the tricky ones. |
| **Phase 5A** | Generate an outline from pasted text with Gemini or Copilot. No Azure setup, key, or server. |
| **Phase 5B** | The same handoff flow also accepts an article PDF and a YouTube video. |
| **1.1.2** | Copy the Generate prompt first, then open Gemini or Copilot, so the paste is the full prompt. |
| **1.1.3** | Read the outline always shows the outline or a clear error, and scrolls it into view on a phone. |
| **1.1.4** | Generate suggests an overall sketchnote structure, with a reason and a drawing hint for paper. |
| **1.1.5** | Clear the Generate answer and outline without losing the source or prompt, then read a new answer. |
| **1.1.6** | Optional Azure Generate can outline pasted text after a passphrase unlock. Gemini and Copilot still work with no Azure setup. |
| **1.1.7** | OneDrive sync can download and upload files again after the browser security policy blocked Microsoft’s file hosts. |
| **1.1.8** | Azure Generate can outline a PDF or YouTube transcript, and long sources are read in parts. |
| **1.1.9** | Generate draws a one-page layout preview with Radial, Linear flow, and Grid templates, Palette icons, and zoom. |
| **1.1.10** | Copy prompt for Gemini or Copilot finishes on Android even if the phone clipboard write never answers. |
| **1.1.11** | Copy prompt always shows the result under the buttons on a phone, and a copy error is shown instead of failing silently. |
| **1.1.12** | Copy prompt writes the prompt once. Read the outline accepts Gemini’s phone formatting. If Azure cannot fetch a YouTube transcript, Generate shows the paste steps and still offers Gemini. |
| **1.1.13** | The one-page layout can be edited: move and resize boxes, change words and icons, and undo. |
| **1.1.14** | A generated page can be saved to the library, exported, and synced with its editable draft. |
| **1.1.15** | Generate can print a light paper draft on A4 or Letter, and show a large reference view beside the paper. |
| **1.1.16** | Generate has a tap-by-tap guide in the app and README, and the Azure YouTube lookup is capped. |
| **1.1.17 (this release)** | Generate with Azure reads a loaded PDF on the phone, including files with no .pdf name, and shows progress or the error under the Azure button. |

See [docs/v1-spec.md](docs/v1-spec.md) for the full specification.

## Run it locally

You need Node.js 20 or newer.

```bash
npm install
npm run dev
```

Then open http://localhost:43210.

Checks:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

## PWA install

Once Sketchnote Library is online at its web address, you can install it like an app, so it opens from its own icon on the Home Screen or desktop, without the browser bars. After the first visit it also works offline.

### iPad or iPhone (Safari)

1. Open the **Safari** app (the blue compass icon).
2. Go to the Sketchnote Library web address.
3. Tap the **Share** button. On an iPad it is at the top of the screen; on an iPhone it is at the bottom. It looks like a square with an arrow pointing up.
4. Scroll down the list and tap **Add to Home Screen**.
5. If you like, change the name to **Sketchnotes**, then tap **Add** in the top-right corner.
6. Close Safari. Tap the new **Sketchnotes** icon on your Home Screen to open the library.

If you do not see **Add to Home Screen**, scroll further down the Share list and tap **Edit Actions** to turn it on.

## See which version this device is running

Use **About** when a phone, iPad, or computer looks older than another device, or after a fix has been published.

1. Open Sketchnote Library. If you usually use the Home Screen icon, open it from there.
2. Look at the top bar. You will see **Library**, **Palette**, **Cheat-sheets**, **Practice**, and **Generate**.
3. Tap **About**. It is the button immediately to the right of **Generate**. On the library page you can also tap **Backup**, then **About this app**.
4. A box opens. On a phone it slides up from the bottom. Read the four lines:
   - **App** — Sketchnote Library
   - **Version** — the version number of this copy
   - **Built** — the date and time this copy was made, shown in this device’s local time
   - **Commit** — a short code for that build
5. To look for a newer copy, stay on Wi-Fi or mobile data and tap **Check for updates**.
6. If a newer copy is ready, the app reloads onto it. Your sketchnotes stay on this device.
7. If this device already has the newest copy, the box says **You're on the latest version.**
8. If the device is offline, the box says to connect to Wi-Fi or mobile data. Connect, then tap **Check for updates** again.
9. Tap **Close**, or tap the dimmed area outside the box, to go back. On a computer you can also press Escape.

If a banner near the bottom says **A newer version is available — Reload**, tap **Reload**. Checking for updates does not delete your library.

### If two devices show different versions

1. On each device, open the library and tap **About** (immediately to the right of **Generate**).
2. Compare **Version**, **Built**, and **Commit**. The older **Built** time is the older copy.
3. On the older device, connect to Wi-Fi or mobile data.
4. Tap **Check for updates**. If the banner appears, tap **Reload**.
5. Tap **About** again and check that **Version**, **Built**, and **Commit** now match the other device.

## Force an update on iPad, iPhone, Android, or PC

Use these steps when a new version has been published and this device still looks old.

### iPad or iPhone

1. Connect the iPad or iPhone to Wi-Fi or mobile data.
2. Open Sketchnote Library from the Home Screen icon, or from Safari.
3. If a banner says **A newer version is available — Reload**, tap **Reload**.
4. If there is no banner, tap **About** (immediately to the right of **Generate**), then tap **Check for updates**.
5. After it reloads, tap **About** again and check **Version**, **Built**, and **Commit**. Then tap **Close**.
6. If it still looks old, close the app fully: swipe up from the bottom of the screen (or double-click the Home button), then swipe the Sketchnote Library card up and away.
7. Open **Safari** (the blue compass icon).
8. Go to the Sketchnote Library web address and wait until the library appears.
9. Tap **About** and tap **Check for updates**. Tap **Reload** if the banner appears.
10. Close Safari. Open the **Sketchnotes** Home Screen icon and tap **About** once more.

These steps do not delete your sketchnotes.

### Android phone or tablet

1. Connect to Wi-Fi or mobile data.
2. Open Sketchnote Library from the Home Screen icon, or from Chrome.
3. If a banner says **A newer version is available — Reload**, tap **Reload**.
4. If there is no banner, tap **About** (immediately to the right of **Generate**), then tap **Check for updates**.
5. After it reloads, tap **About** again and check the version. Then tap **Close**.
6. If it still looks old, close the app fully from the recent-apps screen, then open it again and repeat steps 3 to 5.

### Desktop computer

1. Connect to the internet.
2. Open Sketchnote Library in the browser, or from the installed app icon.
3. If a banner says **A newer version is available — Reload**, click **Reload**.
4. If there is no banner, click **About** (immediately to the right of **Generate**), then click **Check for updates**.
5. After it reloads, click **About** again and check the version. Then click **Close**.
6. If it still looks old, refresh the page (Ctrl+R on Windows, Command+R on a Mac), then click **About** once more.

### Android phone or tablet (Chrome)

1. Open the **Chrome** app.
2. Go to the Sketchnote Library web address.
3. Tap the **three dots** (⋮) in the top-right corner.
4. Tap **Add to Home screen** (it may say **Install app**).
5. Tap **Install** (or **Add**), then confirm.
6. Tap the new **Sketchnotes** icon on your Home Screen to open the library.

### Desktop computer (Chrome or Edge)

1. Open **Chrome** or **Edge**.
2. Go to the Sketchnote Library web address.
3. Look at the right-hand end of the address bar for the install icon (a small screen with a down arrow).
4. Click it, then click **Install**.
5. If there is no icon: in Chrome click the **three dots** (⋮) → **Cast, save and share** → **Install page as app…**; in Edge click the **three dots** (⋯) → **Apps** → **Install this site as an app**.

## OneDrive sync setup

Sketchnote Library can connect directly to your personal Microsoft OneDrive from your browser — with no server or password stored anywhere — to sync your sketchnotes and snipped icons across devices, import new scans dropped into your OneDrive folder, or pick files with **Add from OneDrive…**.

Before connecting for the first time, create a free Microsoft App ID (takes about 2 minutes):

1. Open [portal.azure.com](https://portal.azure.com) and sign in with your Microsoft account.
2. In the top search bar, type **App registrations** and click **App registrations**.
3. Click **+ New registration** at the top left.
4. For **Name**, type **Sketchnote Library**.
5. Under **Supported account types**, choose **Personal Microsoft accounts only** (or **Accounts in any organizational directory and personal Microsoft accounts** if you also use Microsoft 365).
6. Under **Redirect URI (optional)**:
   - Change the platform dropdown from *Web* to **Single-page application (SPA)**.
   - Enter `https://sketchnotes.acrefind.com/` (include the trailing `/`).
7. Click **Register** at the bottom.
8. On the app overview page, copy the **Application (client) ID** (it looks like `12345678-abcd-1234-abcd-1234567890ab`).
9. *(Optional — add backup/local addresses)* In the left menu, click **Authentication** → under **Single-page application**, click **Add URI** to add `https://sketchnote-library.vercel.app/` (and `http://localhost:43210/` if you run locally), then click **Save**.
10. Connect the ID to Sketchnote Library in either of two ways:
    - **Best for all your devices (Vercel):** Open your project in Vercel → **Settings** → **Environment Variables** → add `NEXT_PUBLIC_ONEDRIVE_CLIENT_ID` with your Application (client) ID → click **Save** and redeploy.
    - **Quick test on one device:** Open Sketchnote Library → tap **OneDrive** in the top bar → paste your Application (client) ID → tap **Save Client ID**.
11. Tap **Connect OneDrive**, sign in to Microsoft, and accept the OneDrive permission prompt.

Once connected:
- **Auto-sync** is on by default. Sketchnote Library quietly syncs when you open the app, when you come back to it, and a few seconds after you add, edit, or delete a sketchnote or icon. You do not need to tap **Sync now** for everyday use.
- A small status next to **OneDrive** shows **Syncing…**, **Synced**, **Offline**, **Sign in again**, or **Sync issue**. If it says **Sign in again**, tap **OneDrive**, then tap **Sign in again**. You do not need to tap **Disconnect** first. If it says **Sync issue**, tap **OneDrive** to read the details.
- Microsoft keeps a browser OneDrive sign-in for about 24 hours. After that, Sketchnote Library renews the sign-in quietly if Microsoft still recognises you. If it cannot, the status changes to **Sign in again** instead of **Connected**.
- To turn automatic sync off: tap **OneDrive** → turn **Auto-sync** off. You can still tap **Sync now** whenever you like.
- Tap **Sync now** to sync your sketchnotes and snipped icons with the **Sketchnote Library** folder in OneDrive (and import any PDF or image scans you dropped directly into that folder).
- Tap **Add from OneDrive…** to browse any folder in your OneDrive and add scans straight into your library.
- If a PDF is skipped, the message says why in plain words (for example the PDF reader could not open it, or the file is not a real PDF). The same files can still sync on a Windows PC or Android phone.

### Retry sync on the iPad after a PDF skip

Use these steps on the iPad after the updated app is online. You do not need to upgrade iPadOS.

1. Connect the iPad to the internet.
2. If Sketchnote Library is open, close it fully: swipe up from the bottom of the screen (or double-click the Home button), then swipe the Sketchnote Library card up and away.
3. Open **Safari** (the blue compass icon). Do this even if you usually use the Home Screen icon.
4. Go to the Sketchnote Library web address.
5. Wait until the library appears.
6. Tap **OneDrive** in the top bar.
7. If it asks you to sign in, tap **Sign in again** or **Connect OneDrive** and sign in. You do not need to tap **Disconnect** first.
8. Tap **Sync now**.
9. Wait until the status says the sync finished.
10. If the iPad asks to reload or to use a new version, accept it, then tap **Sync now** once more.
11. Close Safari. If you use the Home Screen icon, open **Sketchnotes** from the Home Screen and tap **OneDrive** → **Sync now** there as well.

### If a file is still skipped

1. Read the skip message. It names the file and says why it was skipped.
2. On the Windows PC or Android phone, open Sketchnote Library and check that the same file opens in the viewer.
3. On the iPad, tap **OneDrive** → **Sync now** again while the iPad is online.
4. If the message says the file is not a real PDF, or is damaged, scan or export that page again as a PDF, PNG, or JPG, put the new file in the OneDrive **Sketchnote Library** folder, then tap **Sync now**.
5. If the message says to sign in again, tap **OneDrive** → **Sign in again**, sign in, then tap **Sync now**. You do not need to tap **Disconnect** first.
6. If one file still fails, tap **Add** and choose that PDF from the Files app, or tap **Add from OneDrive…** and pick it. If that also fails, use **Backup → Export backup** on the PC and **Backup → Import backup…** on the iPad.

### Turn Auto-sync on or off

1. Open Sketchnote Library.
2. Tap **OneDrive** in the top bar.
3. If you are not connected yet, tap **Connect OneDrive** and sign in.
4. Find the **Auto-sync** switch.
5. Tap the switch so it is on (the switch turns terracotta) or off (the switch turns pale).
6. Tap the **X** to close the OneDrive window.

Leave Auto-sync on if you use Sketchnote Library on a PC, iPad, and phone and want them to stay in step.

### If OneDrive says Sign in again

Microsoft ends a browser OneDrive sign-in after about 24 hours. Your sketchnotes stay on this device.

1. Open Sketchnote Library.
2. Look at the **OneDrive** button. If the sign-in has ended, it says **Sign in again**. It does not say **Connected**.
3. Tap **OneDrive**.
4. Tap **Sign in again**. You do not need to tap **Disconnect** first.
5. Sign in with the same Microsoft account if Microsoft asks.
6. Wait until the OneDrive window shows **Connected**.
7. Tap **Sync now** if you want to sync immediately. Auto-sync also starts again after you sign in.

## Moving your library to another device

1. On the first device, tap **Backup** → **Export backup**. A file named like `sketchnote-library-backup-2026-12-28.json` is saved.
2. Copy that file to the other device (for example with AirDrop, Files, or a USB drive).
3. On the other device, open Sketchnote Library, tap **Backup** → **Import backup…**, and choose the file.

Importing merges: new sketchnotes, notebooks, and snipped icons are added, and if the same sketchnote, notebook, or icon exists on both devices, the most recently edited copy is kept. Backups made before notebooks still import; those sketchnotes stay Unfiled.

## For developers and coding agents

- [docs/v1-spec.md](docs/v1-spec.md): the v1 specification, architecture, phases, data model, and non-goals.
- [SKILLS.md](SKILLS.md): engineering and coding-agent guidelines for this repo.
- [docs/v2-enhancements-plan.md](docs/v2-enhancements-plan.md): the phased v2 enhancements plan (auto-sync, camera scanner, notebooks, icon recolouring + SVG and ZIP export, practice mode) for coding agents.
- [docs/plans/ai-sketchnote-generator-plan.md](docs/plans/ai-sketchnote-generator-plan.md): the Phase 5 Generate plan. Phases 5A and 5B are handoff with Gemini or Copilot and need no Azure setup. Phase 5C adds optional Azure Generate.

## License

MIT. See [LICENSE](LICENSE).
