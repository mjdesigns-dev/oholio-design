/* Oholio Design — design library: autosave, recent designs and folders.
   Desktop: .od files in the designs folder (iCloud Drive › Oholio Designs), index and thumbnails in its App Data folder.
   Web preview: IndexedDB in this browser (falls back to memory if storage is blocked). */
'use strict';

/* ---------- desktop backend ---------- */
const NativeLib = {
  kind: 'native',
  call: (req) => window.oholiNative.lib(req),
  async list() { return this.call({ op: 'list' }); },
  async save(o) { return this.call({ op: 'save', ...o }); },
  async open(id) { return NativeLib.unpack(await this.call({ op: 'open', id })); },
  /* a design file from the desktop app: inline text, or a big one read in parts */
  async unpack(r) {
    if (r.big) return { entry: r.entry, project: await readProjectSource(pdfSourceFromPath(r.path, r.size)) };
    return { entry: r.entry, text: new TextDecoder().decode(r.data) };
  },
  async register(path, name, uid) { return this.call({ op: 'register', path, name, uid }); },
  async relocate(id) { return this.call({ op: 'relocate', id }); },
  async locate(id) { return this.call({ op: 'locate', id }); },
  async rename(id, name) { return this.call({ op: 'rename', id, name }); },
  async duplicate(id, name) { return this.call({ op: 'duplicate', id, name }); },
  async remove(id) { return this.call({ op: 'delete', id }); },
  async move(ids, folder) { return this.call({ op: 'move', ids, folder }); },
  async folder(action, o = {}) { return this.call({ op: 'folder', action, ...o }); },
  async reveal(id) { return this.call({ op: 'reveal', id }); },
  async catalog(c) { return this.call({ op: 'catalog', catalog: c }); },
  async tpl(action, o = {}) {
    const r = await this.call({ op: 'tpl', action, ...o });
    return action === 'open' ? NativeLib.unpack(r) : r;
  },
};

/* ---------- browser backend (IndexedDB, guarded) ---------- */
const WebLib = {
  kind: 'web', db: null, mem: null,
  async connect(name = 'oholi-library') {
    this.db = null; this.mem = null;
    try {
      this.db = await new Promise((res, rej) => {
        const r = indexedDB.open(name, 1);
        r.onupgradeneeded = () => { r.result.createObjectStore('files'); r.result.createObjectStore('meta'); };
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
        setTimeout(() => rej(new Error('timeout')), 2500);
      });
    } catch (_) { this.db = null; this.mem = { files: new Map(), meta: new Map() }; }
    return this;
  },
  async tx(store, mode, fn) {
    if (!this.db) return fn(null);
    return new Promise((res, rej) => {
      const t = this.db.transaction(store, mode);
      const s = t.objectStore(store);
      let out;
      Promise.resolve(fn(s)).then((v) => { out = v; });
      t.oncomplete = () => res(out);
      t.onerror = () => rej(t.error);
    });
  },
  req: (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }),
  async get(store, key) {
    if (!this.db) return this.mem[store].get(key);
    return this.tx(store, 'readonly', (s) => this.req(s.get(key)));
  },
  async put(store, key, val) {
    if (!this.db) { this.mem[store].set(key, val); return; }
    return this.tx(store, 'readwrite', (s) => this.req(s.put(val, key)));
  },
  async del(store, key) {
    if (!this.db) { this.mem[store].delete(key); return; }
    return this.tx(store, 'readwrite', (s) => this.req(s.delete(key)));
  },
  async index() { return (await this.get('meta', 'index')) || { version: 1, folders: [], designs: [] }; },
  async saveIndex(ix) { await this.put('meta', 'index', ix); },
  async list() { const ix = await this.index(); return { folders: ix.folders, designs: ix.designs.map((d) => ({ ...d, thumbUrl: d.thumb || null })), templates: (ix.templates || []).map((t) => ({ ...t, thumbUrl: t.thumb || null })), catalog: ix.catalog || null, dir: null }; },
  async catalog(c) { const ix = await this.index(); ix.catalog = c || null; await this.saveIndex(ix); return ix.catalog; },
  async save(o) {
    const ix = await this.index();
    let e = o.id ? ix.designs.find((d) => d.id === o.id) : null;
    const now = Date.now();
    if (!e) { e = { id: uid('d'), name: o.name, folder: o.folder || null, created: now, owned: true }; ix.designs.push(e); }
    await this.put('files', e.id, o.json);
    Object.assign(e, { name: o.name || e.name, updated: now, opened: now, w: o.meta?.w, h: o.meta?.h, pages: o.meta?.pages || 1, thumb: o.thumbURL || e.thumb || null });
    await this.saveIndex(ix);
    return { ...e, thumbUrl: e.thumb };
  },
  async open(id) {
    const ix = await this.index();
    const e = ix.designs.find((d) => d.id === id);
    const text = await this.get('files', id);
    if (!e || !text) throw new Error('That design is no longer in this browser.');
    e.opened = Date.now(); await this.saveIndex(ix);
    return { entry: { ...e, thumbUrl: e.thumb }, text };
  },
  async register() { return null; },
  async rename(id, name) { const ix = await this.index(); const e = ix.designs.find((d) => d.id === id); if (e) { e.name = name; await this.saveIndex(ix); } return e; },
  async duplicate(id, name) {
    const ix = await this.index(); const e = ix.designs.find((d) => d.id === id); if (!e) return null;
    const text = await this.get('files', id);
    const d = { ...e, id: uid('d'), name: name || e.name + ' copy', created: Date.now(), updated: Date.now(), opened: 0 };
    let json = text;
    try { const o = JSON.parse(text); o.doc.name = d.name; json = JSON.stringify(o); } catch (_) { /* keep as is */ }
    await this.put('files', d.id, json);
    ix.designs.push(d); await this.saveIndex(ix);
    return d;
  },
  async remove(id) { const ix = await this.index(); ix.designs = ix.designs.filter((d) => d.id !== id); await this.del('files', id); await this.saveIndex(ix); return true; },
  async move(ids, folder) { const ix = await this.index(); for (const d of ix.designs) if (ids.includes(d.id)) d.folder = folder || null; await this.saveIndex(ix); return true; },
  async folder(action, o = {}) {
    const ix = await this.index();
    if (action === 'create') { const f = { id: uid('f'), name: o.name || 'New folder', created: Date.now() }; ix.folders.push(f); await this.saveIndex(ix); return f; }
    const f = ix.folders.find((x) => x.id === o.id); if (!f) return null;
    if (action === 'rename') f.name = o.name || f.name;
    if (action === 'delete') { ix.folders = ix.folders.filter((x) => x.id !== f.id); for (const d of ix.designs) if (d.folder === f.id) d.folder = null; }
    await this.saveIndex(ix);
    return f;
  },
  async reveal() { return false; },
  /* My templates: files stored under 'tpl:<id>', listed in the index */
  async tpl(action, o = {}) {
    const ix = await this.index();
    ix.templates = ix.templates || [];
    const find = (id) => ix.templates.find((t) => t.id === id);
    const out = (t) => ({ ...t, thumbUrl: t.thumb || null });
    if (action === 'save' || action === 'from-design') {
      let json = o.json, thumb = o.thumbURL || null, meta = o.meta || {};
      if (action === 'from-design') {
        const d = ix.designs.find((x) => x.id === o.designId);
        json = await this.get('files', o.designId);
        if (!d || !json) throw new Error('That design is no longer in this browser.');
        thumb = d.thumb || null; meta = { w: d.w, h: d.h, pages: d.pages || 1 };
      }
      const now = Date.now();
      let t = o.replaceId ? find(o.replaceId) : null;
      if (!t) { t = { id: uid('t'), created: now, cat: 'mine' }; ix.templates.push(t); }
      Object.assign(t, { name: String(o.name || 'My template').slice(0, 120), updated: now, w: meta.w, h: meta.h, pages: meta.pages || 1, thumb });
      if (o.cat) t.cat = String(o.cat).slice(0, 80);
      await this.put('files', 'tpl:' + t.id, json);
      await this.saveIndex(ix);
      return out(t);
    }
    if (action === 'open') {
      const t = find(o.id), text = await this.get('files', 'tpl:' + o.id);
      if (!t || !text) throw new Error('That template is no longer in this browser.');
      return { entry: out(t), text };
    }
    if (action === 'rename') { const t = find(o.id); if (t) { t.name = String(o.name || t.name).slice(0, 120); await this.saveIndex(ix); } return t ? out(t) : null; }
    if (action === 'delete') { ix.templates = ix.templates.filter((t) => t.id !== o.id); await this.del('files', 'tpl:' + o.id); await this.saveIndex(ix); return true; }
    if (action === 'move') { const ids = Array.isArray(o.ids) ? o.ids : [o.id]; for (const t of ix.templates) if (ids.includes(t.id)) t.cat = String(o.cat || 'mine').slice(0, 80); await this.saveIndex(ix); return true; }
    throw new Error('Unknown template request');
  },
};

/* ---------- library state + autosave ---------- */
const Library = {
  backend: null,
  data: { folders: [], designs: [], templates: [], catalog: null, dir: null },
  seq: 0, savedSeq: 0, timer: 0, saving: null, lastError: 0,
  /* opens the signed-in profile's library */
  async init(profile = null) {
    clearTimeout(this.timer);
    if (!this.listening && isNative() && typeof window.oholiNative.onLibChanged === 'function') {
      this.listening = true;
      window.oholiNative.onLibChanged((m) => this.externalChange(m).catch((err) => console.error(err)));
    }
    this.seq = this.savedSeq = 0;
    this.data = { folders: [], designs: [], templates: [], catalog: null, dir: null };
    this.backend = isNative() && typeof window.oholiNative.lib === 'function' ? NativeLib : await WebLib.connect(profile?.db || 'oholi-library');
    await this.refresh();
  },
  get persistent() { return this.backend && (this.backend.kind === 'native' || !!this.backend.db); },
  async refresh() {
    try { this.data = await this.backend.list(); this.data.templates = this.data.templates || []; } catch (err) { console.error(err); }
    return this.data;
  },
  entry(id) { return this.data.designs.find((d) => d.id === id) || null; },
  recent(n = 8) { return this.data.designs.slice().sort((a, b) => (b.updated || 0) - (a.updated || 0)).slice(0, n); },
  inFolder(fid) { return this.data.designs.filter((d) => (d.folder || null) === (fid || null)); },
  count(fid) { return this.data.designs.filter((d) => d.folder === fid).length; },

  /* something in the open design changed */
  changed() {
    if (!App.doc) return;
    if (typeof Tabs !== 'undefined') Tabs.touch();
    // a template being edited saves only with Save Template
    if (App.tplEdit) { if (!App.tplEdit.dirty) { App.tplEdit.dirty = true; UI.refreshTemplateMode?.(); } return; }
    this.seq++;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.save({ quiet: true }), 2200);
  },
  pending() { return !!App.doc && !App.tplEdit && this.seq !== this.savedSeq && (App.layers.length > 0 || !!App.libId); },

  /* thumbnail of the first artboard, white behind transparent areas */
  thumbCanvas() {
    const ab = App.doc.artboards[0];
    const r = renderToCanvas(1, { abId: ab.id, maxSide: 420 });
    const c = newCanvas(r.width, r.height);
    const x = c.getContext('2d');
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height);
    x.drawImage(r, 0, 0);
    return c;
  },

  /* write the open design to the library */
  async save({ quiet = true, force = false } = {}) {
    if (!App.doc || !this.backend || App.tplEdit) return null;
    // a new design's save box is open: its first save goes where it says
    if (this.placing) await this.placing;
    if (this.saving) { await this.saving; if (!force && !this.pending()) return this.entry(App.libId); }
    if (!force && !this.pending()) return this.entry(App.libId);
    clearTimeout(this.timer);
    const seq = this.seq;
    const job = (async () => {
      try {
        const payload = this.backend.kind === 'native' ? await IO.projectPayload() : { json: IO.serialize() };
        const thumb = this.thumbCanvas();
        const meta = { w: App.doc.artboards[0].w, h: App.doc.artboards[0].h, pages: App.doc.artboards.length };
        // knownName: the name Your designs had when this window last heard. If the design has a different name there
        // now, it was renamed in Finder, and that name stays; otherwise a new name here renames its file.
        const o = { id: App.libId, name: App.doc.name, knownName: App.libId ? (App.libName ?? null) : null, ...payload, meta, folder: App.libFolder || null, uid: App.doc.uid || null };
        if (!App.libId && App.savePath) o.path = App.savePath;
        if (this.backend.kind === 'native') o.thumb = await (await canvasToBlob(thumb, 'image/jpeg', 0.82)).arrayBuffer();
        else o.thumbURL = thumb.toDataURL('image/jpeg', 0.72);
        const e = await this.backend.save(o);
        App.libId = e.id; App.savePath = null;
        if (e.path) App.filePath = e.path;
        this.savedSeq = seq;
        if (this.seq === seq) { App.dirty = false; if (isNative()) window.oholiNative.setDirty?.(false); }
        this.adoptName(e, o.name);
        if (e.nameTaken) toast(`Another file in that folder is already called “${e.nameTaken}”, so this design is “${e.name}”.`, 'info', 6000);
        if (e.renewUid && App.doc) { App.doc.uid = uid('doc'); this.changed(); }
        this.noteTrash(e);
        const i = this.data.designs.findIndex((d) => d.id === e.id);
        if (e.trashed) { if (i >= 0) this.data.designs.splice(i, 1); }
        else if (i >= 0) this.data.designs[i] = e; else this.data.designs.push(e);
        UI.refreshSaveState?.();
        if (!quiet) toast(this.persistent ? 'Saved to Your designs' : 'Saved for this session. This browser blocks storage, so use File › Save a copy to keep it.', 'ok');
        return e;
      } catch (err) {
        console.error(err);
        if (!quiet || Date.now() - this.lastError > 60000) toast('Couldn’t save the design: ' + (err?.message || err), 'error', 6000);
        this.lastError = Date.now();
        return null;
      }
    })();
    this.saving = job;
    try { return await job; } finally { this.saving = null; }
  },
  /* save what's waiting. Opening another design keeps this one open in its tab, so nothing asks then; leaving: 'ask'
     (this design is going for good) lets an edited template ask first (false means stay). */
  async flush({ leaving = false, discard = false } = {}) {
    if (leaving === 'ask' && App.tplEdit?.dirty && !discard) { if (!(await UI.guardTemplateLeave())) return false; }
    if (this.pending()) await this.save({ quiet: true }); else if (this.saving) await this.saving;
    return true;
  },

  async openDesign(id) {
    // open already: its tab is shown
    if (typeof Tabs !== 'undefined' && (await Tabs.showOpen({ libId: id }))) return;
    if ((await this.flush({ leaving: true })) === false) return;
    busy(true, 'Opening design…');
    try {
      const { entry, text, project } = await this.backend.open(id);
      await IO.loadProject(project || JSON.parse(text), entry.path || null, { libId: entry.id, name: entry.name, folder: entry.folder });
      const i = this.data.designs.findIndex((d) => d.id === entry.id);
      if (i >= 0) this.data.designs[i] = entry;
    } catch (err) {
      console.error(err);
      toast('Couldn’t open that design. ' + (err?.message || ''), 'error', 5200);
    } finally { busy(false); }
  },
  /* a project file opened from disk joins the library */
  async adoptFile(path, name) {
    if (!path || this.backend.kind !== 'native') { App.libId = null; this.seq++; return; }
    try {
      const e = await this.backend.register(path, name, App.doc?.uid);
      App.libId = e.id; App.libFolder = e.folder;
      if (e.path) App.filePath = e.path;
      // it's called what its file is called
      App.libName = e.name;
      if (App.doc && e.name && e.name !== App.doc.name) { App.doc.name = e.name; UI.refreshDocInfo?.(); }
      if (e.renewUid && App.doc) { App.doc.uid = uid('doc'); this.changed(); }
      await this.refresh();
    } catch (err) { console.error(err); }
  },
  /* the name Your designs has for the open design (its file's name): the window shows it, unless the name was
     changed here while the save was on its way */
  adoptName(e, sentName) {
    if (!App.doc || App.libId !== e.id || !e.name) return;
    App.libName = e.name;
    if (App.doc.name !== e.name && App.doc.name === sentName) { App.doc.name = e.name; UI.refreshDocInfo?.(); }
  },
  noteTrash(e) {
    if (!e?.trashed || App.libId !== e.id || this.trashNoted === e.id) return;
    this.trashNoted = e.id;
    toast(`“${e.name}” is in the Trash, so it’s not in Your designs. Your changes are still being saved. To keep it, put it back in Finder (right-click it in the Trash › Put Back).`, 'info', 9000);
  },
  /* something changed in Finder: a design moved, was renamed, went to the Trash, or the Trash was emptied */
  async externalChange(m) {
    const list = Array.isArray(m?.designs) ? m.designs : [];
    // designs open in other tabs follow too
    for (const c of list) {
      Tabs.eachParked(c.id, (s) => {
        if (c.removed) { s.libId = null; s.libName = null; s.filePath = null; return; }
        if (c.path) s.filePath = c.path;
        if (!c.trashed && c.name && c.name !== s.libName) { s.libName = c.name; s.doc.name = c.name; }
      });
    }
    const mine = list.find((c) => c.id === App.libId);
    if (mine && App.doc) {
      if (mine.removed) { App.libId = null; App.libName = null; App.filePath = null; this.seq++; this.changed(); }
      else {
        if (mine.path) App.filePath = mine.path;
        if (mine.trashed) this.noteTrash(mine);
        else {
          if (this.trashNoted === mine.id) this.trashNoted = null;
          if (mine.name && mine.name !== App.libName) { App.libName = mine.name; App.doc.name = mine.name; UI.refreshDocInfo?.(); }
        }
      }
    }
    await this.refresh();
    Tabs.render();
    if (UI.homeOpen?.()) UI.renderHome?.();
    if (m?.odRenamed) toast(`Your design files now end in .od (${m.odRenamed} renamed). Nothing inside them changed.`, 'ok', 7000);
  },
  /* a brand-new design: where should it be saved? A folder on the Mac (it also shows in Your designs), or, if the
     box is cancelled, Oholio Designs as before */
  placing: null,
  async askPlace() {
    if (this.placing) { App.placeAsk = false; return; }   // one save box at a time; the open one is for this design
    if (!App.placeAsk) return;
    App.placeAsk = false;
    if (!App.doc || App.libId || App.tplEdit || this.backend?.kind !== 'native' || typeof window.oholiNative?.designPlace !== 'function') return;
    if (!store.get('askPlace', true)) return;   // turned off in Design storage
    const job = window.oholiNative.designPlace({ name: App.doc.name, hint: App.placeHint || null }).catch((err) => { console.error(err); return null; });
    this.placing = job;
    let p = null;
    try { p = await job; } finally { this.placing = null; }
    if (!App.doc || App.libId || App.tplEdit) return;
    if (p) {
      App.savePath = p;
      const parts = p.split(/[\\/]/), base = parts.pop().replace(/\.(od|oholi)$/i, ''), where = parts.pop() || '';
      if (base && base !== App.doc.name) { App.doc.name = base; UI.refreshDocInfo?.(); }
      const e = await this.save({ quiet: true, force: true });
      if (e) toast(`Saved “${App.doc.name}” in ${where ? `“${where}”` : 'your folder'}. It’s in Your designs too.`, 'ok', 4200);
    } else toast('This design will save in Your designs. To keep it in a folder of your own, choose File › Move To…', 'info', 5600);
  },
  /* Move To…: the design's file goes to a folder you pick; it stays in Your designs */
  async relocate(id) {
    if (!id || this.backend?.kind !== 'native') return;
    if (id === App.libId) await this.flush();
    try {
      const e = await this.backend.relocate(id);
      if (!e) return;
      if (App.libId === id && e.path) App.filePath = e.path;
      Tabs.eachParked(id, (s) => { if (e.path) s.filePath = e.path; });
      await this.refresh();
      const where = (e.path || '').split(/[\\/]/).slice(-2, -1)[0];
      if (where) toast(`“${e.name}” is saved in “${where}” now.`, 'ok');
    } catch (err) { toast('Couldn’t move the design: ' + (err?.message || err), 'error', 6000); }
  },
  /* a design whose file was moved in Finder: find it again */
  async locate(id) {
    try { const e = await this.backend.locate(id); if (e) { await this.refresh(); toast(`Found “${e.name}”.`, 'ok'); } }
    catch (err) { toast('Couldn’t use that file: ' + (err?.message || err), 'error', 6000); }
  },
  async rename(id, name) {
    name = String(name || '').trim(); if (!name) return;
    if (id === App.libId) await this.flush();
    const e = await this.backend.rename(id, name);
    const now = e?.name || name;
    if (App.libId === id && App.doc) { App.libName = now; App.doc.name = now; UI.refreshDocInfo(); this.changed(); }
    Tabs.eachParked(id, (s) => { s.libName = now; s.doc.name = now; });
    Tabs.render();
    await this.refresh();
    if (e && e.name && e.name !== name && e.name !== safeName(name)) toast(`Another file in that folder is already called “${name}”, so this one is “${e.name}”.`, 'info', 6000);
  },
  async duplicate(id) { const e = this.entry(id); await this.flush(); await this.backend.duplicate(id, (e?.name || 'Design') + ' copy'); await this.refresh(); },
  async remove(id) {
    if (App.libId === id) { App.libId = null; }
    Tabs.eachParked(id, (s) => { s.libId = null; });
    await this.backend.remove(id);
    await this.refresh();
  },
  async removeMany(ids) {
    for (const id of ids) { if (App.libId === id) App.libId = null; Tabs.eachParked(id, (s) => { s.libId = null; }); await this.backend.remove(id); }
    await this.refresh();
  },
  async move(ids, folder) {
    ids = Array.isArray(ids) ? ids : [ids];
    await this.backend.move(ids, folder);
    if (ids.includes(App.libId)) App.libFolder = folder || null;
    for (const id of ids) Tabs.eachParked(id, (s) => { s.libFolder = folder || null; });
    await this.refresh();
  },

  /* My templates */
  templates() { return (this.data.templates || []).slice().sort((a, b) => (b.updated || 0) - (a.updated || 0)); },
  async thumbPayload(o) {
    const thumb = this.thumbCanvas();
    if (this.backend.kind === 'native') o.thumb = await (await canvasToBlob(thumb, 'image/jpeg', 0.85)).arrayBuffer();
    else o.thumbURL = thumb.toDataURL('image/jpeg', 0.78);
    return o;
  },
  /* the open design → a template (the design itself is untouched) */
  async saveTemplate({ name, replaceId = null, cat = null }) {
    const ab = App.doc.artboards[0];
    const payload = this.backend.kind === 'native' ? await IO.projectPayload() : { json: IO.serialize() };
    const o = await this.thumbPayload({ name, replaceId, cat, ...payload, meta: { w: ab.w, h: ab.h, pages: App.doc.artboards.length } });
    const t = await this.backend.tpl('save', o);
    await this.refresh();
    return t;
  },
  /* a design in the library → a template, without opening it */
  async templateFromDesign(designId, { name, replaceId = null, cat = null }) {
    if (designId === App.libId) await this.flush();
    const t = await this.backend.tpl('from-design', { designId, name, replaceId, cat });
    await this.refresh();
    return t;
  },
  async openTemplateText(id) { return this.backend.tpl('open', { id }); },
  async renameTemplate(id, name) { name = String(name || '').trim(); if (!name) return; await this.backend.tpl('rename', { id, name }); await this.refresh(); },
  async removeTemplate(id) { await this.backend.tpl('delete', { id }); await this.refresh(); },
  async createFolder(name) { const f = await this.backend.folder('create', { name }); await this.refresh(); return f; },
  async renameFolder(id, name) { await this.backend.folder('rename', { id, name }); await this.refresh(); },
  async deleteFolder(id) { await this.backend.folder('delete', { id }); await this.refresh(); },
};

/* Save a design that isn't the open one (used by Resize to create copies). */
async function saveDetachedDesign({ name, artboards, layers, groups, folder }) {
  const keep = { doc: App.doc, layers: App.layers, groups: App.groups, libId: App.libId, libFolder: App.libFolder };
  try {
    App.doc = { name, artboards, active: artboards[0].id };
    App.layers = layers; App.groups = groups || {};
    App.libId = null; App.libFolder = folder || null;
    const payload = Library.backend.kind === 'native' ? await IO.projectPayload() : { json: IO.serialize() };
    const thumb = Library.thumbCanvas();
    const meta = { w: artboards[0].w, h: artboards[0].h, pages: artboards.length };
    const o = { id: null, name, ...payload, meta, folder: folder || null };
    if (Library.backend.kind === 'native') o.thumb = await (await canvasToBlob(thumb, 'image/jpeg', 0.82)).arrayBuffer();
    else o.thumbURL = thumb.toDataURL('image/jpeg', 0.72);
    return await Library.backend.save(o);
  } finally {
    Object.assign(App, { doc: keep.doc, layers: keep.layers, groups: keep.groups, libId: keep.libId, libFolder: keep.libFolder });
  }
}

function timeAgo(t) {
  if (!t) return '';
  const s = (Date.now() - t) / 1000;
  if (s < 50) return 'just now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  if (s < 172800) return 'yesterday';
  if (s < 7 * 86400) return Math.round(s / 86400) + ' days ago';
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}
