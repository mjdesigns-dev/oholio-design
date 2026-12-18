/* Oholio Design — open, save, export, drag & drop, clipboard, recent projects */
'use strict';

const CLIP_MARK = 'oholi-layers:';
let LayerClipboard = null;
/* copy layers, and the artboard they're on, so paste can put them in the same spot on another artboard */
function copyLayers(Ls) {
  const list = Ls.slice().sort((a, b) => layerIndex(a.id) - layerIndex(b.id));
  LayerClipboard = list.map(cloneLayerState);
  const src = list.length ? abOf(list[0]) : null;
  LayerClipboard.from = src ? { ab: src.id, x: src.x, y: src.y, doc: App.doc?.uid || null } : null;
}

/* PNG data URLs are cached per canvas version, so autosave only re-encodes images that changed. */
const _dataURLs = new WeakMap();
function canvasDataURL(c) {
  const v = c.__v;
  const hit = _dataURLs.get(c);
  if (hit && v != null && hit.v === v) return hit.u;
  const u = c.toDataURL('image/png');
  if (v != null) _dataURLs.set(c, { v, u });
  return u;
}

const IO = {
  async openDialog() {
    if (isNative()) {
      // On a Mac every file can be picked: macOS matches a list of extensions to file types and can grey out files
      // (like .ai when several apps claim it) that it pairs with a different type. Anything unreadable gets a note.
      const kinds = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'svg', 'ai', 'pdf', 'psd', 'idml', 'indd', PROJECT_EXT, 'oholi', 'ochre', 'json'];
      const filters = isMac ? [] : [{ name: 'Images, Photoshop, Illustrator and InDesign files, PDFs and Oholio Design projects', extensions: kinds }, { name: 'All files', extensions: ['*'] }];
      const f = await window.oholiNative.openFile({ filters });
      if (f) await IO.handleBlob(IO.fromNative(f), f.name, f.path);
      return;
    }
    const inp = $('#fileInput');
    inp.value = '';
    inp.click();
  },
  /* a file from the desktop app: its bytes, or (for very big ones) a note to read it in parts */
  fromNative(f) { return f.data ? new Blob([f.data]) : { lazy: !!f.lazy, tooBig: !!f.tooBig, size: f.size || 0, path: f.path, name: f.name }; },
  async handleFiles(files, at) { for (const f of files) await IO.handleBlob(f, f.name, null, at); },

  async handleBlob(blob, name = 'image', path = null, at = null) {
    const lower = (name || '').toLowerCase();
    if (blob && !(blob instanceof Blob)) {
      // a very big file from the desktop app: projects, Illustrator files and PDFs are read in parts; anything else is too big
      if (blob.lazy && /\.(od|oholi|ochre|json)$/.test(lower)) return IO.openProjectSource(pdfSourceFromPath(blob.path, blob.size), path);
      if (blob.lazy && /\.idml$/.test(lower)) return openIDMLFile(blob, name, path);
      if (blob.lazy && /\.indd$/.test(lower)) return openINDDFile(blob, name, path);
      if (blob.lazy && /\.psd$/.test(lower)) {
        if (!App.doc || UI.homeOpen() || (path && !at)) await openPSDFile(blob, name, path);
        else await placePSDFile(blob, name, at);
        return;
      }
      if (blob.lazy && /\.(ai|pdf)$/.test(lower)) {
        const src = pdfSourceFromPath(blob.path, blob.size);
        if (!App.doc || UI.homeOpen() || (path && !at)) await openVectorFile(src, name, path);
        else await placeVectorFile(src, name, at);
      } else toast(`“${name}” is ${(blob.size / 1073741824).toFixed(1)} GB, too big to open as a picture. Save a smaller copy and open that.`, 'error', 9000);
      return;
    }
    if (/\.(od|oholi|ochre|json)$/.test(lower)) {
      if (blob.size > 64 * 1024 * 1024) return IO.openProjectSource(pdfSourceFromBlob(blob), path);
      if (path && (await Tabs.showOpen({ path, libId: Library.data.designs.find((d) => d.path === path)?.id }))) return;
      try {
        const data = JSON.parse(await blob.text());
        if ((await Library.flush({ leaving: true })) === false) return;
        const known = path ? Library.data.designs.find((d) => d.path === path) : null;
        await IO.loadProject(data, path, known ? { libId: known.id, name: known.name, folder: known.folder } : {});
        if (!known) { await Library.adoptFile(isProjectName(path) ? path : null, App.doc.name); if (!App.libId) Library.save(); }
      }
      catch (err) { console.error(err); toast('That file isn’t a project Oholio Design can read.', 'error'); }
      return;
    }
    // Illustrator files and PDFs: opened as a new design, or placed into the open one when dropped onto it
    if (/\.(ai|pdf)$/.test(lower) || blob.type === 'application/pdf') {
      // read in parts straight from the file, however big it is
      const src = pdfSourceFromBlob(blob);
      if (!App.doc || UI.homeOpen() || (path && !at)) await openVectorFile(src, name, path);
      else await placeVectorFile(src, name, at);
      return;
    }
    // InDesign files: IDML opens as a design you can edit; .indd (closed to other apps) shows its page previews
    if (/\.idml$/.test(lower)) { await openIDMLFile(blob, name, path); return; }
    if (/\.indd$/.test(lower)) { await openINDDFile(blob, name, path); return; }
    // Photoshop files: opened as a new design, or placed into the open one when dropped onto it (see psdimport.js)
    if (/\.psd$/.test(lower) || blob.type === 'image/vnd.adobe.photoshop') {
      if (!App.doc || UI.homeOpen() || (path && !at)) await openPSDFile(blob, name, path);
      else await placePSDFile(blob, name, at);
      return;
    }
    if (/\.(eps|ps)$/.test(lower)) { toast(`“${name}” is an EPS file, which can’t be opened here. In Illustrator, save it as a PDF, or as an .ai file with “Create PDF Compatible File” ticked.`, 'error', 9000); return; }
    let c = null;
    const typed = blob.type ? blob : new Blob([blob], { type: mimeFromName(lower) });
    // SVG drawings come in as vectors, so their fills and outlines can be recolored (see svgimport.js)
    if (looksLikeSVG(lower, typed)) {
      const out = await IO.handleSVG(typed, name, path, at);
      if (out === true) return;
      c = out;   // one that can't be read as vectors comes in as a picture, drawn big enough to stay sharp
    }
    if (!c) {
      try { c = await blobToCanvas(typed); }
      catch (_) { toast(`Couldn’t open “${name}”. Try a PNG, JPG, WebP or SVG image.`, 'error'); return; }
    }
    c.__hasAlpha = c.__hasAlpha ?? hasTransparency(c);
    const base = (name || 'Photo').replace(/\.[a-z0-9]+$/i, '');
    // every upload is kept in Uploads for all your designs
    Uploads.add(c, base, typed);
    if (!App.doc || UI.homeOpen()) {
      if ((await Library.flush({ leaving: true })) === false) return;
      newDocument({ width: c.width, height: c.height, background: null, name: base, placeHint: typeof path === 'string' ? path : null });
      const L = makeImageLayer(c, base, false);
      App.layers.push(L);
      setSelection([L.id], { expand: false });
      resetHistory('Open image');
      UI.hideHome(); UI.refreshAll(); fitView();
      Library.changed();
      return;
    }
    // dropped onto a frame → fill it
    const target = at ? pickLayer(at, (l) => l.type === 'image' && !!l.frame && !l.locked) : null;
    const sel = selectedLayer();
    const frame = target || (!at && sel && sel.type === 'image' && sel.placeholder ? sel : null);
    if (frame && !frame.locked) { fillFrameWith(frame, c, base); setSelection([frame.id], { expand: false }); commit('Fill frame'); UI.selectionChanged(); return; }
    IO.addImageLayer(c, base, at);
  },

  /* an SVG: its shapes become vector layers (fills and outlines you can recolor), its text real text.
     Dropped onto a frame, or with an empty frame selected, it fills the frame as a picture instead.
     true when done; otherwise the picture to use (or null), for it to come in as a picture as before */
  async handleSVG(typed, name, path = null, at = null) {
    let text;
    try { text = await typed.text(); } catch (_) { return null; }
    const base = (name || 'SVG').replace(/\.svg$/i, '') || 'SVG';
    const big = typed.size > 400 * 1024;
    if (big) busy(true, `Opening “${base}”…`);
    let c = null, r = null;
    try {
      try { c = await svgRaster(text); } catch (_) { /* a drawing no browser can show */ }
      const opening = !App.doc || UI.homeOpen();
      const sel = opening ? null : selectedLayer();
      const frame = opening ? null : at ? pickLayer(at, (l) => l.type === 'image' && !!l.frame && !l.locked) : sel && sel.type === 'image' && sel.placeholder && !sel.locked ? sel : null;
      if (frame) return c;
      r = await svgParse(text, base);
      if (!r) return c;
      if (c) Uploads.add(c, base, typed);   // kept in Uploads like every upload
      if (opening) await openSVGDesign(r, base + '.svg', path);
      else placeSVGLayers(r, base, at);
      return true;
    } finally { if (big) busy(false); }
  },

  /* a big project file, read in parts */
  async openProjectSource(src, path) {
    if (path && (await Tabs.showOpen({ path, libId: Library.data.designs.find((d) => d.path === path)?.id }))) return;
    busy(true, 'Opening project…');
    try {
      const data = await readProjectSource(src);
      if ((await Library.flush({ leaving: true })) === false) return;
      const known = path ? Library.data.designs.find((d) => d.path === path) : null;
      await IO.loadProject(data, path, known ? { libId: known.id, name: known.name, folder: known.folder } : {});
      if (!known) { await Library.adoptFile(isProjectName(path) ? path : null, App.doc.name); if (!App.libId) Library.save(); }
    } catch (err) { console.error(err); toast('That file isn’t a project Oholio Design can read.', 'error'); }
    finally { busy(false); }
  },

  addImageLayer(c, name = 'Photo', at = null) {
    const sel = selectedLayer();
    if (!at && sel && sel.type === 'image' && sel.placeholder && !sel.locked) { fillFrameWith(sel, c, name); commit('Fill frame'); UI.selectionChanged(); return; }
    const L = makeImageLayer(c, name, true);
    if (at) { L.cx = at.x; L.cy = at.y; const ab = abAt(at.x, at.y); if (ab) L.ab = ab.id; }
    addLayer(L, { index: App.layers.length });
    commit('Add image');
    UI.selectionChanged();
    setTool('move');
  },

  /* The design file, in parts: the design's details on the first line, then each layer on a line of its own. It's
     ordinary JSON, but a design too big to hold as one piece of text (over about 512 MB) can still be saved and
     read back a line at a time. */
  serializeParts() {
    const head = JSON.stringify({ app: 'oholi', version: 3, doc: App.doc, groups: App.groups || {} });
    const parts = [head.slice(0, -1) + ',"layers":[\n'];
    App.layers.forEach((L, i) => {
      const o = cloneLayerState(L);
      if (L.src) o.src = canvasDataURL(L.src);
      if (L.mask) o.mask = canvasDataURL(L.mask);
      parts.push(JSON.stringify(o) + (i < App.layers.length - 1 ? ',\n' : '\n'));
    });
    parts.push(']}\n');
    return parts;
  },
  serialize() { return IO.serializeParts().join(''); },
  /* what a save sends to the desktop app: the text itself, or (for big designs) an upload sent in pieces */
  async projectPayload() {
    const parts = IO.serializeParts();
    const chars = parts.reduce((s, p) => s + p.length, 0);
    if (!isNative() || chars < 24 * 1024 * 1024) return { json: parts.join('') };
    return { jsonToken: await nativeUpload(parts) };
  },

  async loadProject(data, path = null, lib = {}) {
    if (!data || !['oholi', 'ochre'].includes(data.app) || !data.doc) throw new Error('not a project');
    busy(true, 'Opening project…');
    try {
      let doc = data.doc;
      if (!doc.artboards) {   // v1 (Ochre) project: one page → one artboard
        const ab = makeArtboard({ name: 'Artboard 1', w: doc.width, h: doc.height, background: doc.background });
        doc = { name: doc.name, artboards: [ab], active: ab.id };
      }
      const layers = [];
      for (const o of data.layers || []) {
        const L = { ...o };
        if (o.src) { L.src = await dataURLToCanvas(o.src); L.src.__hasAlpha = hasTransparency(L.src); }
        if (o.mask) L.mask = await dataURLToCanvas(o.mask);
        if (L.type === 'image') {
          L.adj = { ...ADJ_DEFAULTS, ...(L.adj || {}) };
          L.fade = L.fade || { type: 'none', amount: 45 };
          L.frameBorder = L.frameBorder || { width: 0, color: '#ffffff' };
          L.crop = L.crop || null; L.frame = L.frame || null;
          L.fx = Array.isArray(L.fx) ? L.fx : [];
          if (L.adj.blur) { L.fx.unshift(makeFX('gblur', { radius: clamp(Math.round(L.adj.blur * 2.5), 1, 100) })); L.adj.blur = 0; }
        }
        if (L.type === 'text' && (!L.effect || !L.effect.type)) L.effect = effectDefaults('none');
        if (!L.ab) L.ab = doc.artboards[0].id;
        L.group = L.group || null;
        layers.push(L);
      }
      if (lib.abName) nameArtboards(doc.artboards, lib.abName);
      // a design from Your designs or a file keeps its place; one started from a template asks where to save it
      newDocument({ name: lib.name || doc.name, artboards: doc.artboards, active: doc.active, layers, groups: data.groups || {}, place: !path && !lib.libId, docUid: doc.uid || null });
      App.filePath = isProjectName(path) ? path : null;
      App.libId = lib.libId || null; App.libFolder = lib.folder || null;
      App.libName = lib.libId ? App.doc.name : null;   // the name Your designs has for it (see Library.save)
      Library.seq = Library.savedSeq = 0;
      UI.hideHome();
      if (!lib.quiet) toast(`Opened “${App.doc.name}”`);
    } finally { busy(false); }
  },

  /* ⌘S: save to Your designs (autosave does this too) */
  async saveProject() {
    if (!App.doc) return;
    if (App.tplEdit) return UI.saveTemplateNow();
    if (App.editingTextId) commitTextEdit();
    if (App.crop) applyCrop();
    await Library.save({ quiet: false, force: true });
  },
  /* Save a copy as a .od file somewhere else; the library keeps the original */
  async saveCopyAs() {
    if (!App.doc) return;
    if (App.editingTextId) commitTextEdit();
    if (App.crop) applyCrop();
    const fname = safeName(App.doc.name) + '.' + PROJECT_EXT;
    if (isNative()) {
      const p = await IO.projectPayload();
      const thumb = await (await canvasToBlob(Library.thumbCanvas(), 'image/jpeg', 0.85)).arrayBuffer();
      const res = await window.oholiNative.saveFile({ defaultName: fname, path: null, near: IO.near(), filters: [{ name: 'Oholio Design project', extensions: [PROJECT_EXT] }], data: p.json, token: p.jsonToken, thumb });
      if (res) toast(`Saved a copy as ${res.path.split(/[\\/]/).pop()}`, 'ok');
      return;
    }
    download(new Blob(IO.serializeParts(), { type: 'application/json' }), fname);
    toast('Project file downloaded. If nothing appeared, this preview can’t download files; the desktop app can.', 'info', 5200);
  },

  async renderExport(format, opts) {
    RENDER_EXPORT.on = true;
    try { return await IO._renderExport(format, opts); } finally { RENDER_EXPORT.on = false; }
  },
  /* ppi: what the file says its resolution is (PNG and JPG), so printing apps know its real size */
  async _renderExport(format, { abId, scale, quality, transparent, layerOnly, ppi = 0, progress }) {
    if (format === 'svg') return new Blob([exportSVGString(abId)], { type: 'image/svg+xml' });
    const type = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[format];
    const ab = getAB(abId) || AB();
    // a PNG is drawn in bands and packed as it goes (any size fits in memory); a solid one is plain RGB.
    // (An artboard with no background color keeps its see-through parts, as always.)
    if (format === 'png' && !layerOnly) {
      return withExportDetail(Math.max(ab.w, ab.h) * scale, () => pngFromBands(ab, scale, { transparent, alpha: transparent || !ab.background, ppi, progress }));
    }
    return withExportDetail(Math.max(ab.w, ab.h) * scale, async () => {
      let c = renderToCanvas(scale, { abId, transparent: transparent && format !== 'jpg', layerId: layerOnly ? App.selectedId : null });
      if (format === 'jpg') {
        const flat = newCanvas(c.width, c.height);
        const x = flat.getContext('2d');
        x.fillStyle = ab.background || '#ffffff'; x.fillRect(0, 0, flat.width, flat.height);
        x.drawImage(c, 0, 0);
        c.width = c.height = 1;
        c = flat;
      }
      const blob = await canvasToBlob(c, type, quality);
      c.width = c.height = 1;
      if (!blob) throw new Error('That’s too big to make in one go. Try a lower resolution.');
      return format === 'png' ? pngWithPPI(blob, ppi) : format === 'jpg' ? jpegWithPPI(blob, ppi) : blob;
    });
  },

  /* which artboards an export covers: explicit ids (in artboard order), or 'all' / 'current' */
  exportArtboards(ids, which = 'current') {
    if (Array.isArray(ids) && ids.length) return App.doc.artboards.filter((a) => ids.includes(a.id));
    return which === 'all' ? App.doc.artboards : [AB()];
  },
  /* one file name per artboard, never two the same */
  exportNames(abs, ext, suffix = '') {
    const multi = abs.length > 1 || App.doc.artboards.length > 1;
    const used = new Map();
    return abs.map((ab) => {
      let n = safeName(App.doc.name) + (multi ? '-' + safeName(ab.name) : '') + suffix;
      const k = n.toLowerCase(); const c = (used.get(k) || 0) + 1; used.set(k, c);
      if (c > 1) n += '-' + c;
      return n + '.' + ext;
    });
  },
  /* where the open design is (its file, or the file it was opened from): exports start in that folder */
  near() {
    if (!App.doc) return null;
    const p = App.filePath || App.savePath || App.placeHint;
    return typeof p === 'string' && p ? p : null;
  },
  async saveFiles(files, label) {
    if (isNative()) {
      if (files.length > 1) {
        const dir = await window.oholiNative.chooseFolder({ near: IO.near() });
        if (!dir) return null;
        let first = null;
        for (const f of files) { const r = await window.oholiNative.writeFile(dir, f.name, ...(await nativeFileData(f.blob))); first = first || r?.path; }
        toast(`Exported ${files.length} ${label}`, 'ok');
        // Finder opens on the folder, the first one selected
        if (first) window.oholiNative.showSaved?.(first).catch(() => {});
      } else {
        const f = files[0];
        const ext = f.name.split('.').pop();
        const [data, token] = await nativeFileData(f.blob);
        // reveal: Finder opens on the file once it's written
        const res = await window.oholiNative.saveFile({ defaultName: f.name, near: IO.near(), filters: [{ name: ext.toUpperCase(), extensions: [ext] }], data, token, reveal: true });
        if (res) toast(`Exported ${res.path.split(/[\\/]/).pop()}`, 'ok');
      }
      return files;
    }
    for (const f of files) download(f.blob, f.name);
    return files;
  },

  async exportPDF({ ids, which = 'all', quality = 'print', ppi, small, mode = 'combined' }) {
    if (App.editingTextId) commitTextEdit();
    if (App.crop) applyCrop();
    const abs = IO.exportArtboards(ids, which);
    if (!abs.length) return null;
    const separate = mode === 'separate' && abs.length > 1;
    const files = [];
    if (ppi == null) { ppi = (PDF_QUALITY[quality] || PDF_QUALITY.print).ppi; small = !(PDF_QUALITY[quality] || PDF_QUALITY.print).lossless; }
    const label = small ? 'Making a PDF' : 'Making a print-quality PDF';
    const pct = (lead) => (f) => busy(true, `${lead}… ${Math.round(f * 100)}%`);
    busy(true, label + '…'); await nextFrame();
    try {
      if (separate) {
        const names = IO.exportNames(abs, 'pdf');
        for (let i = 0; i < abs.length; i++) {
          busy(true, `Making PDF ${i + 1} of ${abs.length}…`); await nextFrame();
          files.push({ blob: await makePDF([abs[i]], { ppi, small, title: `${App.doc.name} – ${abs[i].name}`, progress: pct(`Making PDF ${i + 1} of ${abs.length}`) }), name: names[i] });
        }
      } else {
        const blob = await makePDF(abs, { ppi, small, title: App.doc.name, progress: pct(label) });
        const name = safeName(App.doc.name) + (abs.length === 1 && App.doc.artboards.length > 1 ? '-' + safeName(abs[0].name) : '') + '.pdf';
        files.push({ blob, name });
      }
    } catch (err) { console.error(err); toast('Couldn’t make the PDF: ' + (err?.message || err), 'error', 6000); return null; }
    finally { busy(false); }
    return IO.saveFiles(files, 'PDFs');
  },

  /* Photoshop: one PSD per artboard, with layers (see psd.js) */
  async exportPSD({ ids, which = 'current', scale, ppi = 'best', textMode = 'editable' }) {
    if (App.editingTextId) commitTextEdit();
    if (App.crop) applyCrop();
    const abs = IO.exportArtboards(ids, which);
    if (!abs.length) return null;
    const names = IO.exportNames(abs, 'psd');
    const files = [], notes = new Set();
    busy(true, 'Making a Photoshop file…'); await nextFrame();
    try {
      for (let i = 0; i < abs.length; i++) {
        if (abs.length > 1) { busy(true, `Making Photoshop file ${i + 1} of ${abs.length}…`); await nextFrame(); }
        const z = exportSizeAB(abs[i], ppi, 'psd');
        const r = await withExportDetail(Math.max(z.W, z.H), () => buildPSD(abs[i], { scale: scale || z.s, ppi: scale ? abDPI(abs[i]) * scale : z.ppi, textMode }));
        r.notes.forEach((n) => notes.add(n));
        files.push({ blob: r.blob, name: names[i] });
      }
    } catch (err) { console.error(err); toast('Couldn’t make the Photoshop file: ' + (err?.message || err), 'error', 7000); return null; }
    finally { busy(false); }
    const saved = await IO.saveFiles(files, 'Photoshop files');
    if (saved && notes.size) toast(`In Photoshop, ${[...notes].join(', ')} are part of the layer’s pixels; everything else stays editable.`, 'info', 7000);
    return saved;
  },

  /* Illustrator: one .ai per artboard, vectors and text editable (see aiexport.js) */
  async exportAI({ ids, which = 'current', textMode = 'editable', ppi = 'auto' }) {
    if (App.editingTextId) commitTextEdit();
    if (App.crop) applyCrop();
    const abs = IO.exportArtboards(ids, which);
    if (!abs.length) return null;
    const names = IO.exportNames(abs, 'ai');
    const files = [], notes = new Set();
    busy(true, 'Making an Illustrator file…'); await nextFrame();
    try {
      for (let i = 0; i < abs.length; i++) {
        if (abs.length > 1) { busy(true, `Making Illustrator file ${i + 1} of ${abs.length}…`); await nextFrame(); }
        const pick = ppi && ppi !== 'auto' ? exportSizeAB(abs[i], ppi, 'pdf') : null;
        const r = await withExportDetail(pick ? Math.max(pick.W, pick.H) : 0, () => buildAI(abs[i], { textMode, ppi }));
        r.notes.forEach((n) => notes.add(n));
        files.push({ blob: r.blob, name: names[i] });
      }
    } catch (err) { console.error(err); toast('Couldn’t make the Illustrator file: ' + (err?.message || err), 'error', 7000); return null; }
    finally { busy(false); }
    const saved = await IO.saveFiles(files, 'Illustrator files');
    if (saved && notes.size) {
      const list = [...notes], out = list.filter((n) => n.includes('outlines')), pics = list.filter((n) => !n.includes('outlines'));
      const say = (a) => a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a[0];
      toast(`In Illustrator, everything stays editable${pics.length ? `; ${say(pics)} come in as pictures` : ''}${out.length ? `; ${say(out.map((n) => n.replace(' (as outlines)', '')))} come in as letter outlines` : ''}.`, 'info', 8000);
    }
    return saved;
  },

  /* ppi: the resolution for PNG, JPG, WebP and Photoshop ('best' = 300 or the artboard's own if higher; 'orig' =
     each artboard's own; see exportres.js);
     pdfPpi / pdfSmall for PDFs; aiPpi for the parts of an Illustrator file that go in as pictures.
     scale (older callers): a plain multiple of the design size instead of a ppi. */
  async exportImage({ format = 'png', scale, ppi = 'best', quality = 0.92, transparent = false, layerOnly = false, ids, which = 'current', pdfQuality, pdfPpi, pdfSmall, pdfMode = 'combined', psdText = 'editable', aiText = 'editable', aiPpi = 'auto' }) {
    if (App.editingTextId) commitTextEdit();
    if (App.crop) applyCrop();
    if (format === 'pdf') return IO.exportPDF({ ids, which, quality: pdfQuality, ppi: pdfPpi, small: pdfSmall, mode: pdfMode });
    if (format === 'psd') return IO.exportPSD({ ids, which, scale, ppi, textMode: psdText });
    if (format === 'ai') return IO.exportAI({ ids, which, textMode: aiText, ppi: aiPpi });
    const abs = layerOnly ? [AB()] : IO.exportArtboards(ids, which);
    if (!abs.length) return null;
    const names = layerOnly ? [safeName(App.doc.name) + '-layer.' + format] : IO.exportNames(abs, format);
    const files = [];
    const L = layerOnly ? getLayer(App.selectedId) : null;
    const sizes = abs.map((ab) => {
      if (scale) return { s: scale, ppi: abDPI(ab) * scale, W: Math.round(ab.w * scale), H: Math.round(ab.h * scale) };
      if (L) { const bb = layerAABB(L); return exportSize(bb.w, bb.h, abDPI(ab), ppi, format); }
      return exportSizeAB(ab, ppi, format);
    });
    const big = sizes.some((z) => z.W * z.H > 30e6);
    if (abs.length > 2 || big) { busy(true, abs.length > 1 ? `Exporting ${abs.length} artboards…` : 'Exporting…'); await nextFrame(); }
    try {
      for (let i = 0; i < abs.length; i++) {
        const lead = abs.length > 1 ? `Exporting ${i + 1} of ${abs.length}` : 'Exporting';
        const blob = await IO.renderExport(format, { abId: abs[i].id, scale: sizes[i].s, quality, transparent, layerOnly, ppi: sizes[i].ppi, progress: big ? (f) => busy(true, `${lead}… ${Math.round(f * 100)}%`) : null });
        files.push({ blob, name: names[i] });
      }
    } catch (err) { console.error(err); busy(false); toast('Couldn’t export: ' + (err?.message || err), 'error', 6000); return null; }
    finally { busy(false); }
    return IO.saveFiles(files, 'files');
  },

  async pasteImageFromItems(items) {
    for (const it of items) {
      if (it.kind === 'file' && it.type.startsWith('image/')) {
        const f = it.getAsFile();
        if (f) { await IO.handleBlob(f, f.name || 'Pasted image'); return true; }
      }
    }
    return false;
  },
};


function mimeFromName(n) {
  if (n.endsWith('.png')) return 'image/png';
  if (n.endsWith('.webp')) return 'image/webp';
  if (n.endsWith('.gif')) return 'image/gif';
  if (n.endsWith('.avif')) return 'image/avif';
  if (n.endsWith('.bmp')) return 'image/bmp';
  if (n.endsWith('.svg')) return 'image/svg+xml';
  return 'image/jpeg';
}
function safeName(s) { return (s || 'design').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'design'; }
function hasTransparency(c) {
  try {
    const s = Math.min(1, 256 / Math.max(c.width, c.height));
    const t = document.createElement('canvas'); t.width = Math.max(1, Math.round(c.width * s)); t.height = Math.max(1, Math.round(c.height * s));
    const x = t.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0, t.width, t.height);
    const d = x.getImageData(0, 0, t.width, t.height).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  } catch (_) { /* unreadable */ }
  return false;
}

function initIO() {
  $('#fileInput').addEventListener('change', (e) => IO.handleFiles(Array.from(e.target.files || [])));
  let depth = 0;
  const dz = $('#dropZone');
  window.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types?.includes('Files')) { depth++; dz.hidden = false; e.preventDefault(); } });
  window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) dz.hidden = true; });
  // places with their own drop target (like AI reference images) take the files themselves
  const ownDrop = (e) => !!e.target?.closest?.('[data-own-drop]');
  // over a photo frame, the overlay steps aside so the frame's highlight shows
  window.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); if (ownDrop(e) || App.dropFrame) dz.hidden = true; else if (depth) dz.hidden = false; } });
  window.addEventListener('drop', async (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault(); depth = 0; dz.hidden = true;
    if (ownDrop(e)) return;
    const at = dragDocPoint(e) || null;
    await IO.handleFiles(Array.from(e.dataTransfer.files), at);
  });
  const copySel = () => copyLayers(selectedLayers());
  document.addEventListener('copy', (e) => {
    if (isTypingTarget(document.activeElement) || !App.sel.length) return;
    copySel(); e.clipboardData.setData('text/plain', CLIP_MARK + App.sel.length); e.preventDefault();
    toast(App.sel.length > 1 ? `${App.sel.length} layers copied` : 'Layer copied');
  });
  document.addEventListener('cut', (e) => {
    if (isTypingTarget(document.activeElement) || !App.sel.length) return;
    copySel(); e.clipboardData.setData('text/plain', CLIP_MARK + App.sel.length); e.preventDefault();
    for (const id of App.sel.slice()) removeLayer(id);
    commit('Cut'); UI.selectionChanged();
  });
  document.addEventListener('paste', async (e) => {
    if (isTypingTarget(document.activeElement)) return;
    const cd = e.clipboardData;
    if (!cd) return;
    // copied in Canva: its items, rebuilt (see canvapaste.js)
    const html = cd.getData('text/html');
    if (typeof CanvaPaste !== 'undefined' && CanvaPaste.is(html)) {
      e.preventDefault();
      if (!App.doc) { toast('Open or start a design first, then paste.', 'info'); return; }
      try { if (await CanvaPaste.paste(html)) return; } catch (err) { console.error(err); toast('Couldn’t paste that from Canva: ' + (err?.message || err), 'error', 6000); return; }
    }
    if (await IO.pasteImageFromItems(Array.from(cd.items || []))) { e.preventDefault(); return; }
    const text = cd.getData('text/plain');
    if (!App.doc) return;
    e.preventDefault();
    if (text && text.startsWith(CLIP_MARK) && LayerClipboard) Actions.pasteLayers();
    // SVG code (Figma's or Illustrator's "Copy as SVG"): the drawing, as vectors
    else if (looksLikeSVGText(text)) await IO.handleBlob(new Blob([text.trim()], { type: 'image/svg+xml' }), 'Pasted SVG.svg');
    else if (text && text.trim()) {
      const L = makeTextLayer({ text: text.trim().slice(0, 2000), size: Math.round(abMin() * 0.05), font: brandKit().body, weight: 400, color: '#14173a' });
      addLayer(L, { index: App.layers.length }); commit('Paste text'); UI.selectionChanged();
    }
  });
}

/* an exported file for the desktop app: [data, null], or [null, token] for a big one sent in pieces */
async function nativeFileData(blob) {
  if (blob.size < 64 * 1024 * 1024) return [await blob.arrayBuffer(), null];
  const N = window.oholiNative, id = await N.uploadBegin();
  const STEP = 16 * 1024 * 1024;
  for (let o = 0; o < blob.size; o += STEP) await N.uploadChunk(id, new Uint8Array(await blob.slice(o, o + STEP).arrayBuffer()));
  return [null, id];
}

/* ---------- big designs ----------
   Sending a design to the desktop app in pieces of about 16 MB (a single message over 256 MB stops the window). */
async function nativeUpload(parts) {
  const N = window.oholiNative, id = await N.uploadBegin(), enc = new TextEncoder();
  const STEP = 8 * 1024 * 1024;
  let batch = [], size = 0;
  const send = async () => {
    if (!size) return;
    const buf = new Uint8Array(size); let o = 0;
    for (const b of batch) { buf.set(b, o); o += b.length; }
    batch = []; size = 0;
    await N.uploadChunk(id, buf);
  };
  for (const p of parts) {
    for (let i = 0; i < p.length;) {
      let j = Math.min(p.length, i + STEP);
      const c = p.charCodeAt(j - 1);
      if (j < p.length && c >= 0xd800 && c <= 0xdbff) j--;      // never split a letter written as two halves
      const b = enc.encode(p.slice(i, j));
      batch.push(b); size += b.length; i = j;
      if (size >= 16 * 1024 * 1024) await send();
    }
  }
  await send();
  return id;
}
/* A design file read in parts ({ size, read(begin, end) }). Smaller ones are parsed whole; big ones (saved with
   a layer per line) a line at a time, so no single piece of text gets too long for the browser. */
async function readProjectSource(src) {
  const CH = 16 * 1024 * 1024;
  if (src.size <= 256 * 1024 * 1024) {
    const all = new Uint8Array(src.size);
    for (let b = 0; b < src.size; b += CH) all.set(await src.read(b, Math.min(src.size, b + CH)), b);
    return JSON.parse(new TextDecoder().decode(all));
  }
  const dec = new TextDecoder();
  let head = null;
  const layers = [], pieces = [];
  const line = (text) => {
    if (head === null) { head = text; return; }
    const t = text.trim();
    if (!t || t.startsWith(']')) return;
    layers.push(JSON.parse(t.endsWith(',') ? t.slice(0, -1) : t));
  };
  for (let b = 0; b < src.size; b += CH) {
    let piece = dec.decode(await src.read(b, Math.min(src.size, b + CH)), { stream: b + CH < src.size });
    let i;
    while ((i = piece.indexOf('\n')) >= 0) {
      pieces.push(piece.slice(0, i));
      line(pieces.length === 1 ? pieces[0] : pieces.join(''));
      pieces.length = 0;
      piece = piece.slice(i + 1);
    }
    if (piece) pieces.push(piece);
  }
  if (pieces.length) line(pieces.join(''));
  if (!layers.length && head && !head.trimEnd().endsWith('[')) return JSON.parse(head);   // an older one-line file
  const data = JSON.parse(head.trimEnd() + ']}');
  data.layers = layers;
  return data;
}
