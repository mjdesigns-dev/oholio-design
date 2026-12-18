/* Oholio Design — Uploads: every picture you upload stays in your library, ready for all your designs.
   Desktop: the files are kept in the designs folder's Uploads folder (in iCloud Drive with everything else),
   listed newest first with a thumbnail each, and searchable by name. Web preview: kept for this session. */
'use strict';

const UPLOAD_EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'image/avif': '.avif', 'image/bmp': '.bmp', 'image/svg+xml': '.svg' };
const Uploads = {
  items: [],          // { id, name, added, w, h, thumbUrl }, newest first
  loaded: false, loading: null, q: '', shown: 48,
  cache: new Map(),   // id → canvas, the last few used
  native: () => isNative() && typeof window.oholiNative.uploads === 'function',
  reset() { this.items = []; this.loaded = false; this.loading = null; this.q = ''; this.shown = 48; this.cache.clear(); },
  load() {
    if (!this.native()) { this.loaded = true; return Promise.resolve(); }
    if (this.loading) return this.loading;
    this.loading = (async () => {
      try { this.items = (await window.oholiNative.uploads({ op: 'list' })).items || []; }
      catch (err) { console.warn(err); this.items = []; }
      this.loaded = true; this.loading = null;
      if (UI.drawer === 'uploads') UI.refreshDrawer?.();
    })();
    return this.loading;
  },
  remember(id, c) {
    this.cache.delete(id); this.cache.set(id, c);
    while (this.cache.size > 12) this.cache.delete(this.cache.keys().next().value);
  },
  /* a picture was just uploaded (opened, dropped or pasted): keep it for every design */
  async add(canvas, name = 'Photo', blob = null) {
    const w = canvas.width, h = canvas.height;
    const thumb = await uploadThumb(canvas);
    if (!this.native()) {
      const it = { id: uid('up'), name, added: Date.now(), w, h, thumbUrl: thumb.url };
      this.items.unshift(it); this.remember(it.id, canvas);
      if (UI.drawer === 'uploads') UI.refreshDrawer?.();
      return it;
    }
    try {
      const type = (blob && blob.type) || '';
      let data, ext;
      if (blob && UPLOAD_EXT[type]) { data = new Uint8Array(await blob.arrayBuffer()); ext = UPLOAD_EXT[type]; }
      else { data = new Uint8Array(await (await canvasToBlob(canvas, 'image/png')).arrayBuffer()); ext = '.png'; }
      const r = await window.oholiNative.uploads({ op: 'add', name, ext, data, w, h, thumb: thumb.bytes });
      const it = r.item;
      this.remember(it.id, canvas);
      this.items = [it, ...this.items.filter((x) => x.id !== it.id)];
      if (UI.drawer === 'uploads') UI.refreshDrawer?.();
      return it;
    } catch (err) {
      console.warn(err);
      toast('The picture is in your design, but it couldn’t be kept in Uploads: ' + (err.message || err), 'error', 5200);
      return null;
    }
  },
  async canvas(id) {
    if (this.cache.has(id)) { const c = this.cache.get(id); this.remember(id, c); return c; }
    const it = this.items.find((x) => x.id === id);
    if (!this.native()) throw new Error('That upload is no longer here.');
    const r = await window.oholiNative.uploads({ op: 'read', id });
    let c = null;
    // an SVG: drawn big enough to stay sharp, and kept as a drawing so it's placed as vectors
    if (r.type === 'image/svg+xml') { try { c = await svgRaster(new TextDecoder().decode(r.data)); } catch (_) { c = null; } }
    if (!c) c = await blobToCanvas(new Blob([r.data], { type: r.type }));
    c.__hasAlpha = c.__hasAlpha ?? hasTransparency(c);
    this.remember(id, c);
    if (it && !it.w) { it.w = c.width; it.h = c.height; }
    return c;
  },
  async remove(ids) {
    if (this.native()) await window.oholiNative.uploads({ op: 'delete', ids });
    this.items = this.items.filter((x) => !ids.includes(x.id));
    for (const id of ids) this.cache.delete(id);
  },
  matches() {
    const q = this.q.trim().toLowerCase();
    return q ? this.items.filter((it) => String(it.name || '').toLowerCase().includes(q)) : this.items;
  },
  /* put an upload into the design: into the frame under the pointer, the selected empty frame, or as a photo */
  async place(id, at = null) {
    if (!App.doc || UI.homeOpen()) { toast('Open a design first, then click a picture to add it.', 'info'); return; }
    const it = this.items.find((x) => x.id === id);
    let c;
    try { c = await this.canvas(id); }
    catch (err) { toast(err.message || String(err), 'error', 5200); return; }
    const name = it?.name || 'Photo';
    // an SVG is placed as vectors you can recolor, unless it's going into a frame
    if (c.__svg) {
      const sel = selectedLayer();
      const intoFrame = at ? frameAt(at) : sel && sel.type === 'image' && sel.placeholder && !sel.locked;
      if (!intoFrame) { const r = await svgParse(c.__svg, name); if (r) { placeSVGLayers(r, name, at); return; } }
    }
    if (at) placeUpload({ canvas: c, name }, at);
    else IO.addImageLayer(c, name);
  },
};

/* a small thumbnail: JPEG for photos, PNG when the picture has see-through parts */
async function uploadThumb(canvas) {
  const s = Math.min(1, 320 / Math.max(canvas.width, canvas.height));
  const t = document.createElement('canvas');
  t.width = Math.max(1, Math.round(canvas.width * s)); t.height = Math.max(1, Math.round(canvas.height * s));
  t.getContext('2d').drawImage(canvas, 0, 0, t.width, t.height);
  const alpha = canvas.__hasAlpha ?? hasTransparency(canvas);
  const b = await canvasToBlob(t, alpha ? 'image/png' : 'image/jpeg', 0.84);
  return { bytes: new Uint8Array(await b.arrayBuffer()), url: t.toDataURL(alpha ? 'image/png' : 'image/jpeg', 0.84) };
}

/* ---------- the Uploads panel ---------- */
function drawerUploads(body) {
  body.append(textButton('Upload files', () => IO.openDialog(), 'btn-primary btn-block', 'uploads'));
  if (!Uploads.loaded) {
    Uploads.load();
    body.append(el('div', { class: 'stock-loading' }, el('span', { class: 'spinner' }), el('span', {}, 'Loading your uploads…')));
    return;
  }
  if (!Uploads.items.length) {
    body.append(note('You can also drag photos onto the canvas or onto a frame, or paste them with ' + MOD + 'V.'),
      el('div', { class: 'empty empty-logo', html: `${logoImg('empty-mark')}<span>Pictures you upload show up here, in every design.</span>` }));
    return;
  }
  const input = el('input', { class: 'text-input stock-q', type: 'search', placeholder: `Search ${Uploads.items.length} upload${Uploads.items.length === 1 ? '' : 's'}`, value: Uploads.q, 'aria-label': 'Search uploads' });
  const results = el('div', { class: 'up-results' });
  const render = () => {
    const list = Uploads.matches();
    results.replaceChildren();
    if (!list.length) { results.append(el('div', { class: 'empty' }, el('span', {}, `No uploads match “${Uploads.q.trim()}”.`))); return; }
    results.append(el('p', { class: 'up-count' }, Uploads.q.trim() ? `${list.length} match${list.length === 1 ? '' : 'es'}` : 'Newest first · in all your designs'));
    const g = el('div', { class: 'upload-grid' });
    for (const it of list.slice(0, Uploads.shown)) g.append(uploadCard(it));
    results.append(g);
    if (list.length > Uploads.shown) results.append(textButton('Load more', () => { Uploads.shown += 48; render(); }, 'btn-small btn-block load-more'));
  };
  let tmr = 0;
  input.addEventListener('input', () => { clearTimeout(tmr); tmr = setTimeout(() => { Uploads.q = input.value; Uploads.shown = 48; render(); }, 120); });
  body.append(el('div', { class: 'stock-search' }, el('span', { class: 'stock-search-ic', html: icon('search', 16) }), input), results);
  render();
  body.append(note('Click a picture to add it, or drag it onto your design or into a frame. Right-click to remove one.'));
}
function uploadCard(it) {
  const img = el('img', { src: it.thumbUrl || '', alt: it.name, loading: 'lazy', draggable: 'false' });
  const card = el('button', { class: 'upload-card', draggable: 'true', title: `${it.name} · click to add, or drag onto your design or into a frame`, onclick: () => Uploads.place(it.id) }, img);
  if (!it.thumbUrl) card.classList.add('no-thumb');
  card.addEventListener('dragstart', (e) => panelDragStart(e, 'upload', it.id, img.complete && img.naturalWidth ? img : null));
  card.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    showMenu(e.clientX, e.clientY, [
      { heading: it.name },
      { label: 'Add to design', run: () => Uploads.place(it.id) },
      '-',
      { label: 'Remove from Uploads…', danger: true, run: async () => {
        const ok = await confirmBox('Remove this upload?', Uploads.native() ? `“${it.name}” leaves Uploads and its file goes to the Trash. Designs that already use it keep their copy.` : `“${it.name}” leaves Uploads. Designs that already use it keep their copy.`, 'Remove', true);
        if (!ok) return;
        await Uploads.remove([it.id]);
        UI.refreshDrawer();
      } },
    ]);
  });
  return card;
}
