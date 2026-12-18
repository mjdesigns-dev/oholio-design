# Oholio Design

**Design with purpose.** A desktop design studio for the Mac: Photoshop-style photo editing, Canva-style layout, and Illustrator-style vector tools in one app. Formerly called Oholi. Made by [MJ Designs](https://mjdesigns.media).

**Download:** https://mjdesigns-dev.github.io/oholio-design/

## Install it

On the download page, click **Download for Mac** (Apple silicon Macs, macOS 12 or later) or **Download for Windows** (Windows 10 and 11).

- **Mac:** open **Oholio-Design-Mac.dmg** from Downloads and drag **Oholio Design** onto **Applications**. Open it from Applications. The first time, your Mac says it can't verify the app: click **Done**, then go to **System Settings › Privacy & Security**, scroll down, click **Open Anyway** and enter your Mac password. After that it opens normally.
- **Windows:** open **Oholio-Design-Setup.exe** from Downloads. If a blue box says **Windows protected your PC**, click **More info**, then **Run anyway**. It installs and opens by itself; next time, open it from the Start menu or the desktop icon.

Coming from Oholi: everything carries over the first time Oholio Design opens (profiles, designs, templates, brand kit, API keys). Drag the old **Oholi** app from Applications to the Trash afterwards.

## Updates

Every time it opens, Oholio Design asks GitHub for a newer version. When there is one, a notice appears at the bottom right with what's new: **Update now** downloads it, checks it matches the release exactly, swaps it in and reopens the app (your work is saved first). **Later** hides it until the next launch. The same is under your profile picture (**Check for updates**, or **Update to version …** with a red dot when one is waiting), and in the menu bar under **Oholio Design › Check for Updates…**.

The app isn't signed with an Apple Developer ID, so it can't use macOS's own updater; the one-click update works when the app is in your Applications folder. If it's run from the disk image or Downloads, the notice says so and offers the download instead. On Windows, **Update now** downloads the new installer, checks it against the release and runs it quietly; the app reopens on the new version.

## Putting out a new version

1. Change `"version"` in `package.json` (for example to `0.13.2`).
2. Write what changed in `RELEASE_NOTES.md`, one line per change starting with `- `. The first four lines show in the app's update notice.
3. Commit and push to `main`. Because `package.json` changed, the **Build and release** action builds the Mac and Windows apps on GitHub (about 10 to 15 minutes) and publishes the new version on the Releases page with the Mac disk image, the Windows installer, and the files the apps use to update themselves.
4. The download page always links the newest release, and installed copies see it the next time they open.

## Where your designs are kept

Designs, templates and uploads live together in one folder, **iCloud Drive › Oholio Designs** once it has moved there:

- `Oholio Designs/*.od`: your designs, one file each (unless you saved one in a folder of your own: it's listed with the rest).
- `Oholio Designs/Uploads/`: every picture you've uploaded, as ordinary image files.
- `Oholio Designs/App Data/`: the library list (names, folders, dates), thumbnails, templates and the uploads list. Leave this folder as it is.

The first time Oholio Design opens with designs somewhere else (Oholi kept them in **Documents › Oholi Designs**), it offers to move them to iCloud Drive in one click. You can move them any time from your profile picture › **Design storage…** (also **Oholio Design › Design Storage…** in the menu bar), to iCloud Drive or any folder you choose. On the same disk a move is instant and never makes a second copy.

**Saving space on your Mac:** iCloud Drive only frees space when macOS may keep older files in iCloud alone. Turn on **System Settings › your name › iCloud › Drive › Optimize Mac Storage**. Designs you haven't opened in a while then show a small cloud in Finder and download by themselves when you open them (Oholio Design waits for the download).

You no longer need the old project folder (Documents › Projects › Oholi) once Oholio Design is installed from the download page: the code lives on GitHub and the app is built there.

## Run it from the code (for testing)

```bash
npm install      # first time only
npm start        # opens Oholio Design from this folder
```

## Profiles

Each person who uses Oholio Design on this Mac signs in with a **username and password** and gets their own designs, templates, template categories, brand kit and settings.

- The first time Oholio Design opens, you create your profile. **The first profile keeps everything made before profiles existed.**
- Add more people from the sign-in screen (**Add profile**). Their designs go in their own folder: **Oholio Designs – Name** (in iCloud Drive when it's on).
- **Keep me signed in on this computer** skips the sign-in screen next time. Switch people with the avatar at the bottom of the home menu (or in the top bar, or **File › Switch Profile…**).
- The avatar menu also has **Change password** and **Delete profile** (deleting moves that person's designs folder and templates to the Trash).
- Forgot a password? The sign-in screen shows the hint you set.
- Passwords are stored only as salted scrypt hashes. Sign-in keeps profiles separate inside Oholio Design. It is not encryption: the design files are ordinary files that anyone using this Mac account can open in Finder.

## Your designs (saved automatically)

Oholio Design saves as you work, like Canva. Every design is a `.od` file, in your profile's designs folder (see *Where your designs are kept*) or a folder you picked for it, and the home screen lists them all. Move or rename a design's file in Finder and the list follows it; rename a design in the app and its file is renamed too.

- **Your designs** on Home shows your most recent designs, with **Load more** at the bottom for the next ones; **Projects** shows everything, with search and sorting.
- **Folders** live in Projects. Drag a design onto a folder, or use ⋯ › Move to. Folders only organize the list; the files stay in the designs folder.
- Rename, duplicate, save as a template, show in Finder or delete (deleting moves the file to the Trash).
- ⌘S saves right away. File › Save a copy as file… writes a separate `.od` anywhere you like.
- Closing the window or quitting saves any last changes first.
- **Pick several at once**: hover a design and tick the box in its corner (Shift-click ticks a whole run; clicking a card while picking ticks it too). A bar at the bottom then lets you **Move to folder** (an existing one or a **New folder…**) or **Delete** them together. Esc clears the picks. Dragging one of the picked designs onto a folder moves them all.

## Templates and categories

Oholio Design no longer comes with built-in templates; **Templates** holds the ones you make. Home › **Templates** shows **My templates** and any categories you add.

- **Create a template** (the button by the categories, or the dashed **+ Create template** card at the end of every list) asks two things in one window: the **size** (any preset, or **Custom size** in pixels, inches or feet) and the **category** (one you have, or **+ New category…** to name a new one). **Create template** then opens a blank template at that size to design.
- While you're editing a template, the **Export** button becomes **Save Template** (⌘S does the same) and a *Template* badge sits by the name. The first save asks for a name and a category. If you leave with unsaved changes, Oholio Design asks first. Export is still in the File menu.
- Every template card has a **⋯** menu (or right-click): Use, Edit, Rename, **Move to category**, Delete.
- **Categories**: the **+** chip adds one. The **⋯** chip turns on editing: hover a category for the **pencil** (rename) and **–** (delete, with an *Are you sure?*). Deleting a category moves its templates to My templates. My templates can be renamed but not deleted.
- **Save as template** also works on any finished design: **File › Save as template…** or **⋯ › Save as template…** on its card.
- Using a template always starts a **new design**, so the template never changes.
- **Picking a size** (on Home, in the **Create** menu, or a **Custom size**) first asks for the **design's name**, which also names its artboard (rename the artboard any time in the Artboard panel on the right). Then it asks how to start: **Start from scratch** (a blank page; Enter in the name box does this too) or **Start with a template**, which shows your templates made in that shape, with category chips when they're in more than one category. Picking one opens it as a new design at the size you chose. With no templates for that size, the option says *No templates available. Start from scratch.*
- Templates live in the designs folder's **App Data** folder, so they move to iCloud Drive with your designs.

## AI Image

The **AI Image** panel (left menu) makes pictures for your designs with **OpenAI's GPT Image 2.5**, the model behind ChatGPT's pictures and the top-rated image model as of October 2026. It uses your own OpenAI API key; each picture costs a few cents, billed by OpenAI.

**Set it up once** (about 10 minutes):

1. Go to [platform.openai.com](https://platform.openai.com) and sign in with your ChatGPT account. The API is billed separately from a ChatGPT plan.
2. **Settings › Billing**: add a card and buy $5–10 of credit. Leave auto-recharge off, so it can never spend more than that.
3. **Settings › Organization › General › Verify Organization**: a quick ID check with a government photo ID. OpenAI requires it for its image models; access can take up to 30 minutes to switch on afterwards.
4. [API keys](https://platform.openai.com/api-keys) › **Create new secret key**, name it "Oholio Design", and copy it (it's shown only once).
5. In Oholio Design, open **AI Image**, open **Settings & API key** at the bottom, paste the key and press **Save key**. Oholio Design checks it with OpenAI.

**Write a detailed prompt first** (on by default) works the way ChatGPT does behind the scenes. ChatGPT has its text model turn your request into a fuller, more specific prompt before it draws, which is likely a big part of why its pictures look richer than short prompts sent straight to the picture model. Oholio Design now does the same. Your description, your reference images and your last couple of requests (so "make it warmer" or "same but at night" changes the last picture) go to the writing model, which works out the subject, setting, framing, lens or art style, lighting, colors and mood, keeping any exact words you want in the picture. GPT Image then draws that prompt. It adds about 1¢ and a few seconds. Open **The prompt Oholio Design wrote** to read it; **Edit it as my description** puts it in the box (and turns the option off) so you can change it word by word. If the prompt can't be written, your description is used as it is.

**Reference images** work like attaching pictures in ChatGPT. Add up to 8 under the description and say how to use them:
- **Add images** (or drop image files on the box, or paste an image into the description) for photos, logos, a flyer whose style you like, and so on. iPhone HEIC photos work too.
- **Add from your design: Selection** uses the selected layer (or layers), **Artboard** uses the whole current artboard.
- **Refine** on any picture under *Your pictures* adds it as a reference, so you can ask for changes ("make the sky warmer", "move the title to the top") just like in a ChatGPT conversation.
- The thumbnails are numbered, so the description can say "in the style of image 1" or "put the logo from image 2 on a banner". Each reference adds roughly a cent to the picture. References are scaled to 1280 px before they're sent.

**Settings** sit folded at the bottom of the panel (**Settings & API key**), so the description, reference images and Generate come first. The panel has no style buttons: describe the look you want in your own words ("a watercolor of…", "a 3D render of…").

**Options:**
- **Model**: *Flare* (fast, the one ChatGPT uses by default) or *Sunburst* (more precise, slower; best for careful edits with references).
- **Quality**: Draft, Standard, High (the default) or Best. Each choice shows about what one picture costs at the current size (High is about 10¢ for a portrait picture, Standard about 2¢, Best about 40¢). Standard looks noticeably flatter, so v0.12 moves an old Standard setting up to High once; you can switch back. Pictures are 1536 px on the long side, or 2048 px with *Larger pictures*.
- **Writing model**: the text model that writes the detailed prompt before each picture. *GPT-6 Sol* is recommended; *GPT-6 Luna* is cheapest.
- **Transparent background** makes PNGs with no background, for graphics and cut-outs.
- The first picture of each Generate goes straight into your design (or fills the selected photo frame); turn that off with *Put each new picture in my design*. Every picture also stays under **Your pictures** with **Add**, **Background** and **Refine**.
- **This month** in the panel adds up what your pictures cost (from OpenAI's token counts when it sends them, otherwise Oholio Design's estimate). OpenAI's [usage page](https://platform.openai.com/usage) has the official total.
- The key is stored only on this Mac, in a private file in Oholio Design's app data, and is shared by all profiles. **Change key** replaces it and **Remove key** deletes it.
- If something's missing (verification, credit, a mistyped key) or OpenAI's safety filter turns a prompt down, the panel says so in plain words.

Pictures you make are yours to use in church and client work under OpenAI's terms. Your description and reference images go to OpenAI to make the picture.

## Photos: free photos from Unsplash and Pixabay

The **Photos** panel searches **Unsplash** and **Pixabay** together. **Click** a photo to put it on the artboard (it fills the selected empty photo frame), or **drag** it onto the canvas or into any photo frame: while you hover a frame, it lights up and shows the photo inside it, and letting go fills it. Before you search, it shows popular photos and a few starting words (Worship, Church, Cross, Bible, Sunrise…).

- Filters: **All / Unsplash / Pixabay**, **Photos / Illustrations / Vectors** (illustrations and vectors come from Pixabay), and **shape** (landscape, portrait, square).
- Each photo's layer is named after the photographer (for example *Photo by Ana Ruiz · Unsplash*), so you always know where it came from.
- Photos are downloaded at full size only when you use them: up to 2400 px wide from Unsplash, up to 1280 px from Pixabay (Pixabay's limit for free keys). For large prints, Unsplash photos are the better pick.

**Connect the libraries once** (free, about two minutes each). The first time, the Photos panel asks for the keys; after that, **API keys** at the bottom of the panel has an **Unsplash** and a **Pixabay** button to add or change each key (a green dot means it's connected):
- **Unsplash:** open [unsplash.com/oauth/applications](https://unsplash.com/oauth/applications), sign up or log in, click **New Application**, accept the terms, name it "Oholio Design", and copy the **Access Key**. A new key allows 50 searches an hour, which is plenty for one person.
- **Pixabay:** sign up at [pixabay.com](https://pixabay.com/accounts/register/), then open [pixabay.com/api/docs](https://pixabay.com/api/docs/). Your key is shown under **Parameters**, next to "key".

Oholio Design checks each key when you save it. Keys are stored only on this Mac and are shared by all profiles.

**Licenses:** both libraries' photos are free to use in designs, including commercially (church and client work), without asking or paying. Credit is appreciated but not required. Don't sell the photos on their own, unchanged, and take care with recognizable people, logos and trademarks in commercial work. See the [Unsplash License](https://unsplash.com/license) and the [Pixabay Content License](https://pixabay.com/service/license-summary/).

## Photo frames: zoom and move the photo inside

Fill a frame by dropping a photo on it: from Photos, Uploads or Finder, or **a photo that's already on the artboard**. Drag that photo with the Select tool over the frame: the photo fades back, the frame lights up with the photo inside, and letting go puts it in (the loose photo becomes the frame's photo, with its crop, erased areas, adjustments and effects; Alt-drag puts in a copy). Let go anywhere else and it just moves. Then, in the photo's **Design** tab under **Frame**:
- **Photo zoom** makes the photo bigger or smaller inside the frame, from **Fit** (the whole photo shows) up to 600%. **Fill** snaps it back to cover the frame edge to edge.
- **Move** (or double-click the frame) shows the whole photo faintly around the frame: drag to slide it, drag a round corner handle to resize it, and use the Zoom slider, Fill and Fit in the bar at the top. **Done** keeps it.
- Resizing a frame keeps the photo's zoom.

## Shapes: Design and Effects

Select a shape and the panel on the right has two tabs:
- **Design**: the shape type, corner radius (or points and sides), fill, border, and position.
- **Effects**: the same effects photos have. **Add an effect** stacks blurs, film grain, halftone, color halftone, mosaic, oil paint, posterize, duotone, glitch, glow, emboss, retro VHS and the rest, each with its own settings, eye and order. Then **Shadow**, **Outer glow**, and **Blend** (blend mode, opacity and fade edges).

The shape stays a shape: change its color, size or corners and the effects follow. Blurs soften the shape's outline too. PNG, JPG and PDF show it just as it looks on the canvas; in SVG a shape with effects goes out as a picture of itself, like a photo with effects. Converting it to a vector path (or double-clicking it to edit points) leaves the effects off, and Oholio Design says so; undo brings them back. **Convert to pixels** keeps the look, with the shadow and glow still adjustable.

## Text: Design and Effects

With the **Text** tool (T), click anywhere to add text, or click any text that's already there to edit it.

Select text and the panel on the right has two tabs:
- **Design**: the words, font, weight, size, alignment, color, **Lists**, letter spacing and line height, and **Create outlines** at the end.

**Lists while typing**: start a line with `- ` or `* ` for bullets, `1. ` `a. ` `i. ` (or `1) ` `A. ` `I. `) for numbers, letters and roman numerals. Enter carries the list on, Enter on an empty item ends it, Tab and Shift+Tab change the level, Backspace at the start of an item makes it plain text again.
- **Effects**: **Style** (shadow, lift, outline, hollow, splice, echo, glitch, neon, background), **Shape** and **Text on a path**.

**Shape** has *Curve* plus Illustrator-style warps: **Arc, Arc Lower, Arc Upper, Arch, Bulge, Shell Lower, Shell Upper, Flag, Wave, Fish, Rise, Fisheye, Inflate, Squeeze** and **Twist**, each with **Bend**, **Horizontal distortion** and **Vertical distortion**. Warped text stays editable. Warps use the font's real letter shapes, so they work with Oholio Design's fonts, Satoshi and the fonts installed on your Mac.

**Text on a path**: run words around a **Circle** (or **Circle, bottom** for the lower half of a badge), along a **Wave**, or over a **Rainbow** arc, with **Size**, **Position/Turn** and **Flip**. For your own line, draw it with the Pen or Pencil, select it together with some text, and choose **Put text on path** (in the panel, the right-click menu, or **My path** in the Text panel). A dashed line shows the path while the text is selected.

**Create outlines** turns text into vector shapes using the font's own outlines, so the letters keep their shape and have a quarter to a sixth of the points the old traced conversion made. Points are only combined on straight edges and smooth curves, where the difference is a fraction of a pixel; corners always stay. Curved, warped and path text keep their shape. The same conversion is used by Vector › Convert to vector and the right-click menu. Pathfinder results are tidied the same way.

## Text presets

The **Text** panel has a heading, subheading, body text and a small spaced-out label, then **Text on a path**, **Font combinations** and **Shaped and styled**. The combinations follow a few type habits: big display type set tight, small all-caps labels spaced wide, contrasting voices (serif with sans, script with caps, one family at two weights) and a clear size step between levels. There are twelve (Sermon series, Editorial, Big & bold, Script & caps, Modern minimal, Poster, Classic, Scripture, Friendly, Worship night, Elegant, Announcement), each added as a group you can edit. Previews sit on light grey with dark ink.

## Elements and icons

The **Elements** panel works like Photos: search at the top, then categories with a peek at each. Click a category (or **See all**) to open it:
- **Shapes** (28: squares, circles, polygons, stars, diamond, ring, half and quarter circles, chevron, cloud, moon, shield, tag, burst…), **Lines & arrows** (14), **Graphics** (19), **Faith** (cross variants, crown, dove, flame, fish, church, open book, candle, Bethlehem star, glory rays), **Icons**, **Photo frames**, **Gradients** and **Fade overlays**.
- Click to add, or drag a shape or icon onto the canvas.
- **Icons** searches 100,000+ free icons from sets that need no credit and allow commercial use (Material Design, Phosphor, Tabler, Lucide, Fluent, Carbon, Heroicons, Bootstrap, Icons8's Line Awesome and Windows 10 sets, and more), through Iconify's free API. Each icon comes in as an editable vector you can recolor. Icons8's own icon search needs a paid API key, which is why Oholio Design uses these open sets instead. Icons need an internet connection.

## QR codes

**QR code** in the left menu makes a code for a **Link**, **Text**, **Email**, **Phone** number or **Wi-Fi** login, with a live preview. Choose **Classic**, **Rounded** or **Dots**, the code and background colors (or a transparent background), the margin and the damage tolerance, then **Add to design**. It's a crisp vector, so it prints sharp at any size. Select a QR code later and **Edit QR code** changes it in place. Dark on light scans best; test it with your phone before printing.

## Custom sizes in pixels, inches or feet

**Custom size** (on Home), **Create a template › Start from scratch › Custom** and **Resize › Custom** take a width and height in **px**, **in** or **ft**.

- Inches and feet are turned into pixels at a **resolution**: 300 ppi for print (the default for inches), 100 ppi for banners (the default for feet), or 72, 150 or 200 ppi. Oholio Design remembers your choice.
- The artboard keeps that resolution, so PDFs come out at the real size (a 2 × 6 ft banner exports as a 2 × 6 ft PDF page), and **Print resolution** in the Artboard panel shows it.
- Very large prints get a lower resolution so Oholio Design stays quick. A design is kept under 12,000 px on its longest side and about 64 megapixels in total. A 10 × 20 ft banner, for example, uses 47 ppi, which is fine for something seen from across a room. Oholio Design says when it does this.

## Fonts

- **Every font installed on your Mac** shows up in the font menu under "On this computer", searchable and previewed in its own face.
- **Satoshi** (the interface font): Oholio Design uses your installed copy. If it isn't installed, Oholio Design downloads it once from Fontshare on first launch and keeps it for offline use. Until then the interface falls back to Plus Jakarta Sans.
- 29 open-license design fonts ship inside the app, so designs look the same on any computer.

## What's new in v0.33.0

- **SVGs come in as vectors you can recolor.** Upload, drop, open or paste an SVG and every shape stays a real vector instead of a picture.
  - Select it and the **Colors** section lists every **Fill** color and every **Outline** color separately. Outlines show as rings so you can tell them apart.
  - Click a color, then change it with the color picker, a hex code or a Brand Kit color. Every part painted that color changes, and fills and outlines never affect each other. Double-click a color to go straight to the picker.
  - **Outline width** makes the outlines thicker or thinner and keeps their proportions. An SVG without outlines gets them when you drag it up.
  - **Fill** turns fills on or off. An outline-only icon gets a light fill in its own color, which you can then change.
  - **Recolor with Brand Kit** recolors all the fills at once.
- **The SVG looks like it did.** The importer keeps:
  - gradients
  - see-through parts
  - dashed lines and cut-outs
  - reused symbols
  - styles from the file's own stylesheet
  - text, which becomes real, editable text in the closest font you have; a word in another color becomes its own text layer
  - pictures inside the file
- **Effects that can't be edited come in as pictures, in place, so nothing is lost:**
  - blurs and shadows
  - masks
  - clipping that cuts something
  - gradient outlines
- A small icon (a 24 px SVG, say) becomes a useful size. When it's placed it fits on the artboard, and when it's opened on its own it gets a 1000 px design. It stays sharp because it's vector.
- **SVG code you copy from Figma or Illustrator** ("Copy as SVG") can be pasted with Cmd+V and comes in as vectors too.
- **Uploads:** SVGs are kept there as before, now with a sharp thumbnail, and clicking one places it as vectors again. Drop an SVG onto a photo frame (or add it with an empty frame selected) and it fills the frame as a sharp picture.
- **Safe:** nothing in an SVG file can run (scripts, links, animations), and nothing is loaded from the internet.

## What's new in v0.32.0

- **PNGs at their best.** Export now starts on a new **Best** resolution: 300 ppi (print quality), or the design's own ppi when that's higher.
  - A design made in pixels comes out a little over 3× its size (a 1080 × 1350 post becomes 3375 × 4219), sharp on any screen and in print.
  - A design opened from Illustrator, InDesign or a PDF comes out at 300 ppi instead of 72 (an 8.5 × 11 flyer is 2550 × 3300, not 612 × 792).
  - **Original** (the design's own size) and 150, 300, 600 or any other ppi are still there. Whatever you pick last is remembered.
- **Every PNG is marked sRGB**, so the colors show the same in Preview, Photoshop and print shops' software.
- **Solid PNGs are plain RGB.** A PNG with a background has no see-through channel, so files are smaller and print shops don't flag transparency. Transparent exports, and artboards with no background color, keep their transparency.
- PNGs stay lossless, drawn at full resolution: text and shapes come out exactly as sharp as in the vector PDF at the same ppi.
- PDF resolution choices are now 150, 300 and 600 (300 is right for print).

## What's new in v0.31.0

- **PDFs are sharp now.** A PDF export used to turn each page into one big picture, so text and shapes became pixels and looked soft or jagged, especially zoomed in or in Preview. Now a PDF is a real vector PDF, like one from Illustrator or InDesign:
  - Text, shapes and lines stay sharp at any zoom and print crisp. The text can be searched and copied, and the fonts are embedded so it looks right on any computer.
  - Photos go in at their own resolution, up to the ppi you pick (300 is right for print). Shadows, glows and photo filters go in as pictures at that ppi.
  - **Best quality** keeps photos lossless. **Smaller file** packs photos like JPEGs, for email and screens.
  - Pictures in the PDF are marked to be smoothed, so viewers no longer show them with blocky edges.
  - Layers parked beside a page (outside the artboard) are left out of that page, so the file is smaller.
- **Bold in fonts without a bold face.** When a font only has a regular style and you set it to bold, Oholio Design thickens the letters on screen. PDF and Illustrator exports now thicken them the same way, so the text keeps its weight.

## What's new in v0.30.0

- **Finder opens on your export.** When an export finishes, a Finder window opens on the folder it went to, with the new file selected. This works for every export: PNG, JPG, SVG, PDF, Photoshop and Illustrator. When several files export at once (each artboard as its own file, say), Finder opens on that folder with the first one selected. Cancelling the save box opens nothing.

## What's new in v0.29.0

- **Add an artboard on any side.** With the **Artboard** tool (⇧O), the selected artboard shows a round **+** on each side: top, right, bottom and left. Click one to add a new artboard the same size on that side, with the usual gap. Point at a **+** first and a dashed outline shows where the new artboard will go.
  - The new artboard matches the one you clicked from: same size, background, print resolution and units (inches or feet stay inches or feet).
  - If another artboard is already in that spot, the new one goes just past it, so artboards never overlap.
  - In the page order (PDF pages, for example), one added on the right or below comes right after the artboard you clicked from; one added on the left or above comes right before it.
  - The view stays put unless the new artboard would be off screen. Then it zooms out just enough to show both. **Undo** (⌘Z) takes the new artboard away.

## What's new in v0.28.0

- **Tabs: several designs open at once.** Each design you open or start gets a tab in a row under the top bar, with a small picture of it. Click a tab to switch. Each design keeps its own undo history, selection and zoom, and is saved before you switch away from it.
  - **+** at the end of the row starts a new design, opens a file, or opens one of your recent designs. The house button goes Home, where the open designs are listed at the top so you can go back to any of them.
  - **Close a tab** with its **×**, **File › Close Tab** (⌘W), or a middle-click. The design is saved first. A template with unsaved changes asks before it closes.
  - **Switch tabs** with **Control-Tab** (add Shift to go back), or **Window › Show Next Tab**.
  - **Rename** a design by double-clicking its tab. **Drag** tabs to reorder them. Right-click a tab for Rename, Show in Finder, Close, and Close other tabs.
  - Opening a design that's already open, from Your designs or from Finder, shows its tab rather than opening it twice.
  - Editing a template no longer has to be finished first: start or open another design and the template stays open in its own tab.
- **Exports start in the design's folder.** Export, Export as PDF, SVG, Illustrator and Photoshop, and **Save a Copy as File…** open the save box in the folder where the design's file is, so exports land next to it. You can still pick any other folder in the box. A design opened from a Photoshop, Illustrator or InDesign file starts in that file's folder. A design not saved anywhere yet starts where you last exported.

## What's new in v0.27.0

- **Open InDesign files.** In Finder, right-click an .idml or .indd file and choose **Open With › Oholio Design**, or use **File › Open…**, or drag it onto the home screen. InDesign stays the default app for these files.
- **IDML files open fully editable**, the same way Affinity opens them. IDML is the copy InDesign saves with **File › Save As…**, **Format: InDesign Markup (IDML)**.
  - **Every page** becomes an artboard the same size. Print documents show their size in inches.
  - **Text** stays editable, with each paragraph's font, size, weight, color, line spacing, letter spacing, alignment and spacing. It flows through columns and linked text frames, and around pictures with text wrap, the way it's set in InDesign. Text the same style carries on in one text box.
  - **Shapes**: rectangles (rounded corners too), ellipses, polygons and lines come in with their fill, gradient and stroke.
  - **Pictures** come in cropped by their frames: photos, PDFs, Illustrator files, PSDs, TIFFs and SVGs. Pictures saved inside the file come with it. Linked pictures are found next to the file, in its **Links** folder, or where the link points. A picture that can't be found shows as an outline with an X, and the note lists it.
  - **Master pages** (headers, footers, page numbers), groups, hidden layers, opacity, blend modes and drop shadows carry over.
  - If a font isn't on your Mac, the note says which one was used instead.
- **.indd files** are closed to every app except InDesign (Affinity can't open them either), so Oholio Design opens the page previews InDesign saves inside them, as pictures, with a note on how to get the editable IDML. If an .idml with the same name sits next to the .indd, that opens instead. Even huge .indd files open in seconds.

## What's new in v0.26.0

- **Open Photoshop files.** In Finder, right-click a .psd file and choose **Open With › Oholio Design**, or drag it onto Oholio Design in the Dock. **File › Open…** and dragging onto the home screen work too. Photoshop stays the default app for .psd files; Oholio Design is offered as an option.
  - **Text** comes in as text you can retype, with its font, size, weight, color, letter spacing, line spacing, alignment and rotation. Text boxes wrap at the same width. Text that mixes colors or fonts on a line comes in piece by piece, in the same spots, grouped. Drop shadow, Stroke and Outer Glow become text effects.
  - **Shape layers** come in as vector shapes with their fill (color or gradient) and border. Rectangles, rounded rectangles and ellipses made with Photoshop's shape tools come in as Oholio shapes.
  - **Pixel layers and smart objects** come in as pictures, with layer masks, clipping masks, and color and gradient overlays applied.
  - **Folders** become groups, **Photoshop artboards** become artboards, and hidden layers stay hidden. Opacity, blend modes, drop shadows and outer glows carry over. A plain Background layer becomes the artboard's color.
  - **Print files keep their size:** a 300 ppi file opens with its size in inches.
  - Big files (hundreds of MB) are read in parts.
  - If something can't come over exactly, a note says what. Adjustment layers (Levels, Curves and so on) are left out, as are some layer styles (bevels, inner shadows, satin). Warped or on-a-path text comes in as a picture. If a font isn't on your Mac, the note says which font was used instead.
- **Drop a PSD onto a design** that's open to place it there as one group, sized to fit.

## What's new in v0.25.0

- **View toggle.** At the bottom of the Tools panel there's a new **View** button.
  - **Off (the default):** you see everything, including the parts of your elements that hang past the edge of an artboard. A thin line marks each artboard's edge, and you can click the outside parts to select and move them.
  - **On (green):** the trimmed view. Everything is cut off at the artboard's edge, so you see exactly how the finished design looks.
- Exports, previews and Finder thumbnails are always trimmed, whichever way View is set.
- Oholio Design remembers your choice.

## What's new in v0.24.0

- **Paste from Canva.** Copy something in Canva (⌘C, or Copy in its ⋯ menu), click into your design in Oholio Design, and press ⌘V. Each item comes in where it was on the Canva page:
  - **Text** stays editable, with its words, font, size, weight, italic, color, letter spacing, line spacing, capitals, alignment and rotation. A text box that mixes styles (like "Sunday **Service**") comes in as matching pieces, grouped.
  - **Shapes** come in as vector shapes with Canva's exact outlines and colors; **lines** as lines, with their thickness.
  - **Groups** stay grouped, and transparency carries over.
  - **Photos and graphics:** Canva doesn't share the picture itself when you copy, only which one it was, so each one comes in as a photo placeholder of the same size and spot. Drop your picture onto it (download it from Canva first, or use your own).
- **Canva fonts:** Canva names its fonts by code. The first time a font comes in that Oholio Design can't show, it asks which font it is, and remembers. Fonts you have installed on your Mac (like Kollektif or Arimo) are used directly.
- On an artboard the same shape as the Canva page, everything lands at the same size and spot. On a print artboard, items keep their printed size.

## What's new in v0.23.0

- **Artboard sizes in inches or feet.** With the Artboard tool (⇧O), the panel on the right has **Units: Pixels · Inches · Feet**. Width and height show and type in that unit, and each artboard remembers its unit, so a design you made in inches stays in inches. The top bar, the Design panel's artboard list, and each artboard's name on the canvas show its size the same way (for example 24 × 36 in).
- **New artboards match the one you're on.** Add, Duplicate and drawing an artboard with the tool keep its units and print resolution (they used to become pixel artboards).
- **Draw and resize in real units.** A tag under the artboard shows its size as you drag, and in inches or feet the size snaps to ⅛ in or ¼ ft.
- **Print resolution keeps the printed size.** In inches or feet, changing the print resolution keeps the size (24 × 36 in stays 24 × 36 in) and scales the pixels and everything on the artboard to match. A size too big for its resolution gets a lower one automatically, with a note saying so.
- **Paste onto another artboard.** Copy something, click another artboard (or its name), and paste: it lands in the same spot on that artboard, or in the middle if that spot is off its edges. It used to stay over the original artboard, so it didn't show. Pasting on the same artboard still puts each copy a little below and right of the last.

## What's new in v0.22.1

- The menu on the left of the home screen has a new look: round buttons, with the logo and the **+** glowing and a ring around the page you're on. Hover over a button to see its name. Everything does what it did before.

## What's new in v0.22.0

- **Pick the resolution (ppi) when you export.** PNG, JPG, WebP, Photoshop and PDF exports have a **Resolution** row: **Original**, **72**, **150**, **300** or **600** ppi, or type any number from 30 to 2400 in **Other**. Each artboard card shows the size in pixels it'll come out at, and the line underneath explains it (for example, 11.25 × 11.25 in at 300 ppi = 3,375 × 3,375 px).
- **How ppi works here:** an artboard set up in inches or feet has a printed size, so 300 ppi gives exactly 300 pixels per inch of it. An artboard set up in pixels counts as 96 ppi (a 1080 px post is 11.25 in), so 300 ppi makes it about 3× as many pixels across.
- **Files say their ppi.** PNG, JPG and Photoshop files are marked with the ppi you picked, so printers and apps like Photoshop show the right physical size instead of guessing 72 ppi.
- **Big prints keep their full sharpness.** PDFs used to cap each page at 9,000 pixels, which quietly lowered the resolution of posters and banners. PNGs and Best quality PDFs are now drawn a strip at a time, so a 24 × 18 in poster at 600 ppi (14,400 × 10,800 px) comes out at the full 600 ppi. If a file would be bigger than its type can hold, the export window says so and shows the ppi you'll get.
- **PDF choices:** pick the resolution, then **Best quality** (lossless, for printing) or **Smaller file** (JPEG, for email). Your old Print / Standard choice carries over.
- **Illustrator:** shapes and text are vectors and stay sharp at any size; **Picture resolution** sets how sharp shadows, glows and photo filters are (Automatic keeps them at about twice the design size, as before).
- Grain, blurs and other effects are drawn at the size they're exported, so they stay crisp at high ppi too.

## What's new in v0.21.0

- **Design files end in .od now.** New designs are saved as .od files. The first time this version opens, your design files from before (.oholi) are renamed to .od: the ones in Your designs, your templates, and other .oholi files in your folders. It's a rename only, so nothing inside them changes. Older .oholi files still open, and become .od when you open them.
- **Move or rename a design in Finder, and Oholio Design keeps up.** Each design keeps track of its file the way Finder's Recent items do. Move it to another folder, rename it, or rename the folder it's in, and Your designs follows it: the design takes the file's new name and opens from where it is now, with no Find File needed. This works while the design is open too: its name updates in the editor and your changes keep saving to the moved file. Your designs updates when you switch back to the app.
- **Renaming in the app renames the file in Finder.** The name box at the top of the editor now renames the file too (before, only Rename on the dashboard did), for every design, wherever it's saved. If another file in that folder already has the name, the design gets a number ("Poster 2") and a message says so. Designs you renamed with the name box before this version get their file renamed to match.
- **The Trash works both ways.** A design whose file you move to the Trash in Finder leaves Your designs, and comes back if you put it back. Emptying the Trash removes it for good. Deleting a design in the app still moves its file to the Trash.
- Older designs now get their Finder preview too (they were waiting until they were saved again).

## What's new in v0.20.0

- **Your designs show a preview in Finder.** A .oholi file's icon is now a picture of its first page, like a photo or a Keynote file, instead of a plain white page. The icon updates a few seconds after each save. Designs you made before this update get their preview the next time you open Oholio Design and its home screen shows Your designs.
- **Choose where each new design is saved.** When you start a new design (a blank size, a template, or an Illustrator file, PDF or photo you open), Oholio Design asks for a name and a folder on your Mac. The design is saved there as one .oholi file, and it still shows in **Your designs** with all your other designs, wherever its folder is. There's no second copy to get out of step: Your designs points to the file in your folder. Click **Cancel** to save it in Oholio Designs as before.
- **Move a design to another folder.** **File › Move To…**, or **Move File To…** in a design's **⋯** menu in Your designs, moves the file and keeps the design in Your designs. If you move or rename a file in Finder, its card says the file can't be found; **Find File…** in its **⋯** menu (or just opening the file again) links it back up.
- Renaming a design you made in Oholio Design renames its file too, wherever it is, and **Duplicate** puts the copy in the same folder as the original.
- Don't want to be asked? Turn off **Ask where to save each new design** in your profile picture › **Design storage…**.

## What's new in v0.19.1

- **Nothing from an Illustrator file or PDF comes in as a frame any more.** A photo inside a clipping mask comes in as a plain photo: trimmed to what showed, and when the mask was a shape (a circle, a heart, a rounded corner) that shape becomes the photo's cutout, so it looks the same but won't catch other photos you drag over it. **Photo › Reset cutout** shows the whole photo again. Gradients that can't be rebuilt come in as plain pictures, and inside borders come in as the shape's own border. Designs you opened with an earlier version keep their frames; open the .ai again to get the new version.

## What's new in v0.19.0

- **Illustrator effects come in as effects you can change.** Oholio Design now reads Illustrator's own data inside an .ai file, not just the picture of it. A shape with **Grain** comes in as the shape with Oholio's Film grain on it (Shape › Effects), so you can lower it, raise it or remove it. **Drop shadows** on photos and on text come in as Oholio shadows, **Feather** on ellipses comes in as soft edges, and **Outer Glow**, **Gaussian Blur** and **Round Corners** carry over too. Effects Oholio can't redo yet (like Grain on a placed photo, or effects on a drawn path) stay as they looked, and the message after opening says which.
- **Rectangles and ellipses come in as shapes**, not drawn paths or frames, so you get the corner radius and the rest of the Shape controls.
- **Gradients with any number of colors.** Gradients aren't limited to two colors any more: click the gradient bar to add a color, drag a color to move it, and give each color its own opacity. Radial gradients can be moved off center and resized. Illustrator gradients (with their extra colors, midpoints and see-through stops) come in exactly, instead of as a picture inside a frame, and export back to Illustrator, Photoshop and SVG with all their colors.

## What's new in v0.18.4

- **Big designs no longer turn the window white.** Opening a big Illustrator file worked, but the design it made (hundreds of MB of photos) was then saved to Your designs in one piece, and anything over 256 MB in one piece crashes the window. Big designs are now saved and opened in small pieces, so a design of any size saves and reopens safely. Big photos in a design also reopen faster and with less memory.
- **Opening a file from Finder brings the app up right away.** When Oholio Design was running with its window closed, double-clicking a file (or using **Open With › Oholio Design**) waited until you clicked the Dock icon. A window now opens by itself and the file opens in it. On Windows, double-clicking a .oholi file now opens it too.

## What's new in v0.18.3

- **Huge Illustrator files and PDFs open without crashing.** Files of 1–2 GB (big print files full of photos) used to turn the window white. Oholio Design now reads only the parts of the file it needs, one page at a time, straight from the disk, and keeps each photo at the size your design needs (about 4 pixels per point it's shown at, up to 8,192 pixels across) instead of its full original size. A 1.6 GB test file with five pages of 8,000-pixel photos opens in under 20 seconds and stays under 2 GB of memory. Dragging a big file onto a design works the same way.
- Opening any Illustrator file or PDF no longer leaves memory in use afterwards.

## What's new in v0.18.2

- **Text in fonts installed on your Mac now exports as editable text in Illustrator.** Fonts you've installed yourself (like Nohemi), Adobe Fonts and Mac system fonts couldn't be read for their letter shapes, so their text went into .ai files as pictures. It now goes in as real text in that font. The same fix makes **Create outlines**, warped text and text on a path work with installed fonts, and variable fonts use the weight you picked.

## What's new in v0.18.1

- **Text stays editable in Illustrator.** Text in exported .ai files is now written the way most apps write Western text (one standard code per letter, with an upright position), so Illustrator can tell which letters it is and keeps it as live text instead of turning it into shapes. Letters outside the Western set (like Ő) still come through.
- **Illustrator files can be picked in File › Open on a Mac.** macOS could grey out .ai files in the Open box when more than one app on the computer claims the .ai type. The Open box now lets you pick any file, and Oholio Design tells you if it can't read one.
- **Open With.** In Finder, right-click an .ai or PDF file and choose **Open With › Oholio Design**, or drag it onto Oholio Design in the Dock. Oholio Design is offered as an option only; it doesn't take over as the default app for these files.

## What's new in v0.18

- **Export for Illustrator (.ai).** In **Export**, choose **AI** (or **File › Export for Illustrator…**). Each artboard becomes an Illustrator file the same size (1 pixel = 1 point). Inside, it's a PDF, the same way Inkscape saves .ai files, and Illustrator opens it with everything editable:
  - Every layer is its own named Illustrator layer, in the same order.
  - Shapes and vector shapes are vector paths with their fill (solid, linear or radial gradient, including see-through ends) and border.
  - Text is real text in its font, one piece per line. Illustrator shows it in that font when the font is installed on your computer (most of the app's fonts are free at fonts.google.com). Choose **Text as outlines** for letter shapes that look exactly right on any computer but can't be retyped. Curved and warped text always comes in as outlines.
  - Photos are images, placed and turned like your layer; frames are clipping masks; Points gradients are the blend clipped to the shape.
  - Opacity and blend modes carry over. Shadows, glows, photo filters and fades come in as pictures under the vector parts.
- **Open Illustrator files and PDFs.** **File › Open…** (or drag the file onto the home screen) opens a .ai or .pdf as a new design, with an artboard for each page. Drag one onto an open design to place its artwork there as a group, sized to fit.
  - Paths come in as vector shapes you can edit, photos as photo layers (clipping masks become frames), text as editable text joined into lines and paragraphs, and Illustrator layers as named groups. Gradients and page colors come through.
  - Text uses the same font if your computer has it (installed fonts included), or the closest match; a note lists any fonts that were swapped. Gradients with more than two colors and pattern fills come in as pictures inside their shapes; opacity masks are left out.
  - The .ai has to have been saved with **Create PDF Compatible File** ticked (Illustrator's normal setting). If not, open it in Illustrator, choose **File › Save As**, pick **Illustrator**, tick that box and save. Very old .ai files and EPS files can't be opened.
- Text outlines (Create outlines, warps) and Photoshop font names now use the same weight the canvas shows when a font doesn't have the exact one (asking for 700 when only 600 and 800 exist picks 800, like the browser).

## What's new in v0.17

- **Export to Photoshop (PSD).** In **Export**, choose **PSD**. Each artboard becomes a Photoshop file the same size, with one Photoshop layer for each layer in your design, in the same order, and groups as folders. Opacity, blend modes and hidden layers carry over, and the artboard color is its own layer.
  - **Shapes and vector shapes** become Photoshop **shape layers**: the path, fill (solid, linear or radial gradient) and border can all be changed in Photoshop.
  - **Text** becomes Photoshop **type layers** with the same font, size, color, letter spacing, line height, alignment, all caps and list markers. To retype it in Photoshop, the font has to be installed on your computer (most are free from Google Fonts). Choose **Text as pictures** for text that matches your design exactly but can't be retyped.
  - **Effects become Photoshop layer styles you can tweak**: drop shadows and glows on photos and shapes; text Shadow and Lift (Drop Shadow), Outline (Stroke), Hollow and Splice (Stroke with Fill at 0%, plus a Drop Shadow), Echo and Glitch (two Drop Shadows), Neon (Outer Glow); photo frame borders (Stroke, inside). Text **Background** becomes its own rounded-rectangle shape layer under the text.
  - Things Photoshop has no match for are drawn into that layer's pixels, so they look the same: photo filters and adjustments, fades, erased areas, crops, Points gradients, and curved, warped or path text.

## What's new in v0.16

- **Points gradients.** Select a shape (or a vector shape), then in **Fill** choose **Points**. Four colored points appear right on the shape. Click anywhere on the shape to add a point, then pick its color in **Point color**; drag points to move them; **Delete** removes the chosen point; **Escape** or a click outside the shape finishes. The box in the panel works the same way (double-click a point there to remove it), and **Smoothness** sets how much the colors blend. **Edit on the design** brings the points back on the shape any time. Points gradients export to PNG, JPG, PDF and SVG.
- **Letter spacing up to 3,000.** Drag the slider, or click the number next to it, type any amount from -500 to 3,000 and press Enter. Every slider's number is now a box you can type in, and it changes the design as you type.
- **Easier to grab small and see-through pictures.** A picture with see-through parts (like a logo) can be clicked anywhere in its box, unless a smaller layer is underneath; thin edges count from a few pixels away; tiny layers always have a target about 18 pixels across; and dragging from the middle of a small selected picture moves it instead of resizing it.

## What's new in v0.15

- **A new logo**: the white pen on bright green. It's the app icon on Mac and Windows (drawn by macOS Tahoe in its own shape, with no gray tile), and it's on the sign-in screen, the home screen, the top bar, the update notice and the download page.
- **A brighter green look**, taken from the new logo, in light and dark mode: **#0B8433** (main green: buttons, selections, highlights; dark enough for white text), **#19B34D** (bright green), **#42FA7F** (the logo's green: outlines and glows) and **#C8FBD8** (light mint).
- Profile pictures in the earlier blues or greens switch to the matching new green by themselves. New shapes, the brush, text effects, the **Oholio green** background and the Brand Kit's starting colors use the new greens. A Brand Kit you've already changed keeps your colors.

## What's new in v0.14.1

- **The Mac icon looks right before the app is opened.** On macOS Tahoe, the green pen used to sit on a gray tile in the Dock and Finder until Oholio Design opened. The icon is now made in Apple's newest icon format (an Icon Composer file, `build/icon.icon`), so macOS draws it in its own shape everywhere, open or not. Older macOS versions get a matching icon made from the same file.

## What's new in v0.14

- **A new logo**: the green pen. It's the app icon on Mac and Windows, and it's on the sign-in screen, the home screen, the top bar, the update notice and the download page.
- **A new green look**, taken from the logo, in light and dark mode: **#08875A** (main green: buttons, selections, highlights), **#12B47A** (bright green), **#5FE0A8** (mint: hover outlines) and **#BDF5DA** (light mint).
- Profile pictures in the old blues switch to the matching greens by themselves. New shapes, the brush, text effects, the **Oholio green** background and the Brand Kit's starting colors use the greens too. A Brand Kit you've already changed keeps your colors.

## What's new in v0.13.2

- **Lists as you type**, like Word and Canva. While typing in a text box, start a line with **-** or **\*** and a space for bullets, **1.** or **1)** for numbers, **a.** or **A.** for letters, **i.** or **I.** for roman numerals (also **--** for dashes, **>** for arrows, **[]** for checkmarks). **Enter** starts the next item; **Enter** on an empty item ends the list (or steps an indented item back out). **Tab** and **Shift+Tab** move an item in and out a level.
- **Each line is its own**: a heading, a numbered list and a bulleted list can share one text box. Typing **3.** starts that list at 3.
- **Backspace** at the start of an item turns it back into plain text. **⌘Z** straight after a line turns into a list brings back what you typed.
- The list buttons, **Style** and **Start at** in the Text panel work on the line you're typing in (or the whole box when it's just selected), and they follow the cursor from line to line.

## What's new in v0.13.1

- **Windows version**: Oholio Design installs on Windows 10 and 11 from the same download page, and updates itself there too.
- The download page is simpler: one button for Mac and one for Windows.

## What's new in v0.13

- **Oholio Design** is Oholi's new name. It downloads from its own page (via GitHub) and updates itself: a notice at the bottom right on launch, and **Check for updates** under your profile picture.
- **Designs in iCloud Drive**: designs, templates and uploads move together to **iCloud Drive › Oholio Designs** (one click the first time, or profile picture › **Design storage…**).
- **Uploads in every design**: every picture you upload is kept in **Uploads** for all your designs, newest first, with search, **Load more**, and right-click to remove one. The same picture uploaded twice is kept once.
- **Text boxes like Canva**: the round corners make the letters bigger or smaller with the box; the bars on the sides make the box wider or narrower while the letters keep their size and the lines wrap. **Text box › Fit to text** goes back to a box as wide as its text.
- **Lists**: bullets (round, hollow, square, dash, check, arrow), numbers (1. and 1)), roman numerals (I. and i.) and letters (A. and a.), with **Start at** for numbered lists. Tab moves a line in a level and Shift+Tab back (levels change the marker: • ◦ ▪, 1. a. i.); Enter keeps the level. ⇧⌘8 and ⇧⌘7 turn bullets and numbers on and off. (Since v0.13.2 lists also start as you type; see above.)
- **Formatting**: **Bold** (⌘B), *Italic* (⌘I), Underline (⌘U), Strikethrough (⇧⌘X), Uppercase, and **Justify** alongside left, center and right.
- **Typing on the canvas**: straight text is edited right where it is, with a cursor where you click, drag to select, double-click for a word and triple-click for a line. Clicking text that's already selected starts editing it. Curved, warped and path text still use the floating box.
- **Load more** replaces *See all*: at the bottom of Your designs on Home, and under each category in Elements.


- **Effects for shapes**: shapes have **Design** and **Effects** tabs. Effects has everything photos have: the effect stack (blur, grain, halftone, glitch…), shadow, outer glow, blend mode, opacity and fade.
- **Drag a photo from the artboard into a frame**: it previews inside the frame while you hover, and letting go fills the frame.
- **Name your design first**: picking a size asks for a name, and the artboard is named the same (still editable in the Artboard panel).
- **The Text tool edits text you click**: with the Text tool, clicking existing text opens it for typing. Clicking empty space adds new text. (Before, the text box closed as soon as it opened.)
- **Picking a size asks how to start**: *Start from scratch* or *Start with a template* (your templates for that size, by category). With none, it says *No templates available. Start from scratch.*
- **Create a template is one simple window**: pick the size and the category (or make a new category right there), then design it. *Upload a design* is gone.
- **AI Image writes a detailed prompt first, like ChatGPT does.** Your description (and reference images, and what you asked just before, so "make it warmer" works) goes to OpenAI's text model, which writes the full prompt: subject, setting, framing, lighting, colors and mood. Then GPT Image draws it. About 1¢ more per Generate. *The prompt Oholi wrote* shows under the panel, with *Edit it as my description* to change it by hand.
- **Pictures default to High quality** (an old Standard setting moves up once).
- **AI Image › Settings › Writing model** picks the text model that writes those prompts.

## What was new in v0.11

- **Photos into frames**: drag a photo from Photos (or Uploads, or Finder) onto a frame and it lights up with the photo previewed inside; let go to fill it. Then zoom the photo bigger or smaller in the frame, Fit or Fill it, or drag it around. Clicking a photo in Photos puts it on the artboard; the photographer link and Background button are gone from the cards.
- **Text has Design and Effects tabs**, with **15 Illustrator-style warps** (Arc, Bulge, Flag, Wave, Fisheye, Twist…), **text on a path** (circle, wave, rainbow or your own line) and **Create outlines** at the end of Design.
- **Cleaner vectors**: Create outlines and Convert to vector use the font's real letter shapes instead of tracing a picture of them, with a quarter to a sixth of the points.
- **New text presets**: twelve font combinations and eight shaped and styled looks, on light grey cards.
- **Elements, reorganized**: categories you open one at a time, many more shapes, lines, graphics and faith symbols, and **free icons**.
- **QR code maker** in the left menu.
- **Your designs**: tick several and move them to a folder or delete them together.
- **AI Image**: settings and the API key fold away at the bottom; the style buttons are gone.
- **Built-in templates are gone.** Templates is now just yours.

## What was new in v0.10

- **A new look: minimal and glassy.** No more gradients: one solid brand blue, quiet neutral backgrounds, and frosted-glass panels, menus, dialogs and toasts, in light and dark mode. In the editor, the side panels and canvas float as rounded cards.
- **Home puts your designs first.** A big "Welcome" headline with search beside it, a scrolling strip of sizes (each drawn at its real shape, with arrows to scroll), then large cards of your designs.

## What was new in v0.9

- **AI Image is OpenAI only now** (GPT Image 2.5); the Draw Things and Ollama options are gone.
- **Reference images**: add up to 8 pictures (files, your selection, the artboard, or a picture you just made with **Refine**) and the AI reads them like ChatGPT does with attached pictures.

## What was new in v0.8

- **AI Image can use OpenAI's GPT Image 2.5**, the model behind ChatGPT's pictures, with your own API key: pick Flare or Sunburst and a quality, see the cost per picture, keep a running total for the month, and make transparent PNGs.

## What's new in v0.7.1

- **Export shows a preview card for every artboard** with a checkbox, plus **Select all**. PDFs can be **one PDF** with a page per artboard or **separate PDFs**.
- The bottom of **Photos** is now just **API keys**: an Unsplash and a Pixabay button to add or change each key.

## What's new in v0.7

- **Photos** now searches **Unsplash and Pixabay**: free photos, illustrations and vectors you can click, drag or drop into frames. The old generated backgrounds are gone from the panel, and photo frames live in Elements.
- **Custom sizes in px, inches or feet**, with a print resolution, in Custom size, Create a template and Resize.
- **AI Image opens Draw Things for you** in the background, asks for the fast settings the model is made for, and **puts the picture straight into your design**.

## What was new in v0.6.2

- **AI Image now runs through Draw Things**, because Ollama paused image generation. The panel shows which model Draw Things is using, and Ollama's "not currently supported" error now explains what happened and offers a one-click switch.
- **Install Oholi.command** builds Oholi and puts it in Applications (added in 0.6.1).

## What was new in v0.6

- The home screen greets you by name.
- **Upload a Design is rebuilt as Magic Layers**: text, shapes, lines, vector graphics, cut-out images, photo frames and an editable background. The text reader now ships inside Oholi, so it works with no extra install and no internet, in the desktop app and the web preview. HEIC, PDF and TIFF open on the Mac.
- **AI Image** panel: free image generation on your Mac.

## What was new in v0.5

- **Profiles** with username and password; each person's designs, templates and settings stay in their profile.
- **Create a Template** with two starts, *Start from scratch* and *Upload a Design* (image → editable template).
- **Template editing mode**: Export becomes **Save Template** while you work on a template.
- **Categories**: add (+), rename (pencil) and delete (–) categories; move any template between categories; delete built-in templates (and restore them).
- A dashed **+ Create template** card ends every template list.
- Darker, easier-to-see **⋯** on design cards.

## What was new in v0.4.1

**My templates**: save your own designs as reusable templates.

## What was new in v0.4

**A new home screen**, laid out like Canva's in Oholi's colors: a slim menu (Create, Home, Projects, Templates, and a Light/Dark switch), a big *What will you design today?* header with **Home** and **Templates** tabs and a search bar, and a row of **size circles** (Sermon slide, Quote post, Thumbnail, Story, Instagram, Portrait post, Facebook post, Cover, Bulletin, Flyer, Poster, Custom size). Below it is only *Continue designing*, your most recent designs.

**Pick a size, then a template or a blank page.** Choosing a size (from a circle, Create, or Custom size) opens a chooser: *Start from scratch*, templates made for that size, and every other template rearranged to fit.

**All-new templates**, styled after your examples (bold condensed type, editorial serifs, mono details, soft gradients, lime and black):
- **Sermon Title** (1920 × 1080): Come Alive, Romans, Peace, Where Are We Going?
- **Quote Post** (1200 × 1200): Love Is Patient, Grace & Effort, Be Still, First Step
- **Thumbnails** (1920 × 1080): Podcast Episode, 5 Signs, Read the Bible, Worship Night
- **Stories** (1080 × 1920): Youth Night, This Sunday, Week 09, Heart of the Father

Their photo frames are ready for your pictures: drop a photo on one and its built-in look (duotone, grain, black and white) switches on.

**Curvature tool** (K, in the Pen slot): select a path, choose Curve, then click the path to add a point and drag points to bend smooth curves. Double-click a point to switch between sharp and smooth; ⌫ deletes. Click empty canvas to draw a new smooth path (Enter finishes, click the first point to close). The **Pen** also edits a selected path: click the path to add a point, click a point to delete it.

**Transparent gradients**: gradient colors have a Transparent swatch, and a **Transition point** slider moves where the colors meet. Elements › *Fade overlays* adds ready-made fades for text over photos.

**The toolbar moved into the left menu.** Click **Tools** to open a slim vertical toolbar (it opens by default); like the other panels, opening another panel swaps it out.

New bundled fonts: Instrument Serif, Big Shoulders Display, Space Mono and Syne.

## What was new in v0.3

**Your designs and folders**: autosave, recent designs on the home screen, folders you organize by dragging (see above).

**Export** (⌘E) shows every artboard as a preview card with a checkbox. Tick the ones you want, or **Select all**; Oholi remembers your picks while the design is open. Several images download into a folder you choose, one file per artboard, named after the design and artboard.

**PDF export**: Export › PDF, or File › Export as PDF (⌥⌘P). With more than one artboard ticked, choose **One PDF** (a page per artboard, in order) or **Separate PDFs** (one file per artboard). *Print* is 300 ppi and lossless; *Standard* is 150 ppi and smaller. Page size comes from the artboard's print resolution (set it in the Artboard panel: the Flyer, Half-letter and Poster presets are already 300 or 200 ppi).

**Rulers, grid and guides** (File menu, under Rulers & guides)
- Rulers (⇧⌘R) measure from the artboard's top-left corner and highlight the selection.
- Drag from a ruler onto the artboard to make a guide; drag a guide back onto a ruler to remove it. *Add guide…* adds exact positions, center lines, thirds or margins.
- Grid (⌘'), with *Grid settings…* for the square size.
- Moving layers snaps to guides and the grid (*Snap to grid and guides*). *Lock guides* keeps them from moving.

**Resize makes new designs**: Resize lets you pick one or more sizes. Each becomes a new design in Your designs, resized to fit: backgrounds cover the new size, edge-to-edge bands stretch, and headlines grow into the extra space. The original stays as it is.

**Vector**
- **Clip a photo with a shape** (⌘7): select a photo and a shape, vector or text, then Clip. The shape becomes the photo's frame (double-click to reposition the photo inside it). Release it with ⌥⌘7. A shape on its own becomes an empty photo frame.
- **Simplify path**: fewer anchor points with a live before/after count; *Smoothness* turns corners into curves; *Straight lines only* for a polygon look.
- **No fill**: shapes and paths can have a transparent fill. Oholi adds a border when needed so the shape stays visible. Traced art can switch to outlines, and text has a transparent-fill (outline only) swatch.

**Photos: Design · Adjust · Effect tabs**
- *Design*: crop, frame, **Remove background** (AI Cutout, Color Cutout, a **Wand that erases or restores** whole sections, Erase/Restore brushes), a **Brush** section to paint on the photo, Image Trace, position and size.
- *Adjust*: Looks, light and color sliders.
- *Effect*: **Add an effect**: Gaussian, motion and zoom blur, tilt-shift, film grain, halftone, color halftone, mosaic, pointillize, crystallize, oil paint, cutout, pencil sketch, duotone, posterize, stamp, glitch, glow, emboss, sharpen and retro VHS. Effects stack, can be hidden or reordered, and never change the original photo. Also **Shadow**, **Outer glow** and **Blend** (mode, opacity, fade edges).

## What was new in v0.2

**Brand and interface**
- Renamed to Oholi with the new logo and palette (#5465FF, #788BFF, #9BB1FF, #BFD7FF), light and dark themes
- Canva-style labeled panels on the left: Design, Elements, Text, Photos, Uploads, Vector, Brand, Projects
- A compact floating tool dock with each tool's name under it. Related tools share a slot; hold or click an active slot to switch (Select/Direct, Pen/Pencil, Brush/Eraser/Restore)

**Photos**
- **Crop** with Free, Original, 1:1, 4:5, 3:2, 16:9 and 9:16 (double-click a photo, or press C)
- **Frames**: circle, rounded, arch, pill, heart, star, hexagon, diamond, blob. Drop a photo onto a frame to fill it; crop to reposition it inside
- **Blend**: all 16 blend modes plus opacity, and **Fade edges** (bottom, top, left, right, or all edges)
- New adjustments: Temperature and Vignette, plus three new Looks
- Procedural backgrounds: brand blue mesh, sunrise, clouds, starry night, bokeh, paper and more

**Brushes**
- Round, Airbrush, Marker, Pencil, Calligraphy, Highlighter, Spray and Chalk
- Size, hardness, opacity, flow, smoothing and pen pressure. Each brush remembers its own settings

**Selection and grouping**
- Shift-click or drag a box to select several layers; ⌘-click selects a single layer inside a group
- Group / Ungroup (⌘G / ⇧⌘G), with collapsible groups in the Layers panel
- Move, resize and rotate several layers at once; align to the artboard or to the selection; distribute

**Artboards**
- Several artboards in one design (Artboard tool, ⇧O), each with its own size and background
- Export one artboard or all of them at once; resize into a new artboard copy

**Vector (Illustrator-style)**
- **Image Trace** with presets: Auto color, Logo, Black and white, Silhouette, 3/6/16 colors, Shades of gray, Photo. Adjust colors, paths and noise with a live preview
- **Pen** (P) for corners and curves, **Pencil** (N) for freehand paths that become smooth vectors
- **Direct Selection** (A): drag anchor points and handles, double-click a point to make it smooth or sharp, delete points
- **Pathfinder**: Unite, Minus front, Intersect, Exclude
- Convert shapes and text to vector outlines; Recolor traced art (or apply your Brand Kit colors); split colors into a group
- Vector graphics in Elements: wave, blob, badge, banner, speech bubble, cross, heart, sparkle
- **SVG export**

Everything from v0.1 is still here: layers, masks, AI Cutout, Color Cutout, Wand eraser, text effects, curved text, templates, Brand Kit, undo history, PNG/JPG/WebP export.

## How it's built

| Piece | Where |
| --- | --- |
| Mac app shell, menus, file dialogs, design library files, Satoshi download, AI Cutout | `main.js`, `preload.js` |
| Your designs: autosave, folders, home dashboard | `src/js/library.js`, `src/js/ui.js` |
| Photo panel tabs, background remover, FX menu | `src/js/photo.js` |
| Image effects (FX), shadow and glow | `src/js/fx.js` |
| Rulers, grid, guides | `src/js/guides.js` |
| Resize to new designs | `src/js/resize.js` |
| PDF export | `src/js/pdf.js` |
| Interface and styles | `src/index.html`, `src/styles.css`, `src/js/ui.js` |
| Document model: artboards, layers, groups, undo | `src/js/model.js` |
| Rendering: crop, frames, fades, adjustments, photo and shape effects | `src/js/render.js` |
| Brush engine | `src/js/brushes.js` |
| Vector tools, Image Trace, Pathfinder, clipping, Simplify, SVG | `src/js/vector.js` |
| Letter outlines, warps, text on a path, Create outlines | `src/js/textshape.js` |
| Text panel and text inspector (Design and Effects) | `src/js/textui.js` |
| Elements panel and icons | `src/js/elements.js` |
| QR codes | `src/js/qr.js` |
| Tools and keyboard shortcuts | `src/js/tools.js` |
| Fonts and the font menu | `src/js/fonts.js` |
| Size presets, text presets, backgrounds | `src/js/templates.js` |
| Template categories, Create a Template, the start chooser, template editing | `src/js/catalog.js` |
| AI Image panel (OpenAI GPT Image 2.5, the prompt writer, reference images) | `src/js/ai.js` |
| Photos panel (Unsplash, Pixabay) | `src/js/stock.js` |
| Profiles and sign-in | `src/js/profiles.js` |
| Uploads library and panel | `src/js/uploads.js`, `main.js` (`uploads`) |
| Updates and design storage (iCloud Drive) | `src/js/system.js`, `main.js` (`update`, `storage`) |
| Text layout: wrapping, lists, alignment | `src/js/model.js` (`layoutTextLines`) |
| Editing text on the canvas (cursor, selection, Tab levels) | `src/js/tools.js` (`TextEd`) |
| Download page | `index.html` and `docs/` (GitHub Pages, from the main branch) |
| Build and release on GitHub | `.github/workflows/release.yml`, `RELEASE_NOTES.md` |
| App icons | `build/icon.icon` (Mac, Icon Composer; built on macOS 26 with Xcode 26), `build/icon-win.png` (Windows), `build/icon.png` (when run from source) |
| Open, save, export, clipboard | `src/js/io.js` |

The editor is plain JavaScript with no build step: edit a file in `src/`, then choose View › Reload (⌘R) in the Oholio Design window.

`npm run web` builds `dist-web/oholi-preview.html`, a single-file browser version for quick previews. It does everything except AI Cutout, AI Image and reading installed fonts. It keeps designs in the browser's storage instead of files.

## Licensing notes

- **AI Cutout** uses `@imgly/background-removal-node` (AGPL-3.0). Fine for your own and in-house use. Before selling Oholio Design or giving it to others, buy IMG.LY's commercial license or swap in a permissively licensed model such as BiRefNet (MIT). The swap only touches the `remove-bg` handler in `main.js`.
- **Image Trace** uses imagetracer.js (public domain). **Pathfinder** uses paper.js (MIT).
- **Letter outlines** (warps, Create outlines) use fontkit (MIT), bundled for the browser in `src/vendor/fontkit.min.js`. **QR codes** use qrcode-generator (MIT). **Photoshop export** uses ag-psd (MIT), in `src/vendor/ag-psd.js` (to update it: `npm install ag-psd@<version> --save-dev`, then copy `node_modules/ag-psd/dist/bundle.js` there). **Opening Illustrator files and PDFs** uses pdf.js 6.5.438 (Mozilla, Apache 2.0), in `src/vendor/pdfjs/` (to update it: `npm pack pdfjs-dist@<version>`, then copy `build/pdf.min.mjs` and `build/pdf.worker.min.mjs` from the package there). Licenses are next to each file in `src/vendor`.
- **Icons** come from Iconify's public API, limited to sets licensed MIT, Apache 2.0 or ISC (no credit required, commercial use allowed).
- **AI Image** talks to OpenAI with your own API key; pictures are yours to use under OpenAI's terms. Your description and reference images go to OpenAI only when you press Generate.
- Bundled fonts are SIL Open Font License, packaged from Fontsource. Satoshi is downloaded from Fontshare under the ITF Free Font License and isn't redistributed in this project.

## Ideas for what's next

Selection tools (marquee, lasso) · clone and healing brush · gradient text · vector PDF with live text · bleed and crop marks · AI object eraser and generative fill · icon recoloring presets.
