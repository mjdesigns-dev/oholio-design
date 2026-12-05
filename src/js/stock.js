/* Oholio Design — Photos: search free photos on Unsplash and Pixabay and put them straight into designs.
   Each library gives a free key, added or changed under API keys at the bottom of the panel. Searching and downloading
   happen in the desktop app (main process); the browser preview explains that. */
'use strict';

const STOCK_NAMES = { unsplash: 'Unsplash', pixabay: 'Pixabay' };
const STOCK_SUGGEST = ['Worship', 'Church', 'Cross', 'Bible', 'Sunrise', 'Mountains', 'Light', 'Texture', 'Youth', 'Christmas'];
const STOCK_KINDS = [['photo', 'Photos'], ['illustration', 'Illustrations'], ['vector', 'Vectors']];
const STOCK_ORIENT = [['all', 'Any shape'], ['landscape', 'Landscape'], ['portrait', 'Portrait'], ['square', 'Square']];

const Stock = {
  q: '', source: 'all', kind: 'photo', orient: 'all',
  items: [], pages: {}, more: {}, errors: {}, loading: false, searched: false, seq: 0, placing: null,
  available() { return isNative() && typeof window.oholiNative.stock === 'function'; },
  keys() { return { ...(store.getRaw('stockKeys', null) || {}) }; },
  hasKeys() { const k = this.keys(); return !!(k.unsplash || k.pixabay); },
  /* the libraries this search goes to: ones with a key, the chosen source, and Unsplash only has photos */
  active() {
    const k = this.keys();
    return ['unsplash', 'pixabay'].filter((s) => k[s] && (this.source === 'all' || this.source === s) && (s !== 'unsplash' || this.kind === 'photo'));
  },
  async search(reset = true) {
    const srcs = this.active().filter((s) => reset || this.more[s]);
    if (reset) { this.items = []; this.pages = {}; this.more = {}; this.errors = {}; }
    this.searched = true;
    if (!srcs.length) { this.refresh(); return; }
    const my = ++this.seq;
    this.loading = true; this.refresh();
    const key = this.keys();
    const res = await Promise.all(srcs.map(async (s) => {
      const page = (this.pages[s] || 0) + 1;
      const r = await window.oholiNative.stock({ op: 'search', source: s, key: key[s], q: this.q, page, kind: this.kind, orient: this.orient });
      return [s, page, r];
    }));
    if (my !== this.seq) return;   // a newer search started meanwhile
    const batches = [];
    for (const [s, page, r] of res) {
      if (r.ok) { this.pages[s] = page; this.more[s] = r.hasMore; batches.push(r.items); delete this.errors[s]; }
      else { this.errors[s] = r.error; this.more[s] = false; }
    }
    // take turns between the libraries so both show near the top
    const seen = new Set(this.items.map((i) => i.id));
    for (let i = 0; batches.some((b) => i < b.length); i++) {
      for (const b of batches) if (b[i] && !seen.has(b[i].id)) { seen.add(b[i].id); this.items.push(b[i]); }
    }
    this.loading = false; this.refresh();
  },
  hasMore() { return this.active().some((s) => this.more[s]); },
  refresh() { if (UI.drawer === 'photos') UI.refreshDrawer(); },
  /* download the full-size photo and put it in the design: added, as the background, or dropped at a point */
  async place(item, mode = 'add', at = null) {
    if (!App.doc || !item) return;
    if (this.placing) { toast('One moment, the last photo is still downloading.', 'info', 1800); return; }
    this.placing = item.id;
    const card = $(`.stock-card[data-id="${item.id}"]`);
    card?.classList.add('loading');
    try {
      const r = await window.oholiNative.stock({ op: 'image', source: item.source, url: item.full, track: item.track, key: this.keys()[item.source] });
      if (!r.ok) throw new Error(r.error);
      const c = await blobToCanvas(new Blob([r.bytes], { type: r.type || 'image/jpeg' }));
      c.__hasAlpha = item.source === 'pixabay' && item.kind && item.kind !== 'photo' ? hasTransparency(c) : false;
      const name = `Photo by ${item.author} · ${STOCK_NAMES[item.source]}`;
      if (mode === 'background') { placeImageAsBackground(c, name, 'Add photo background'); return; }
      const frame = at ? pickLayer(at, (l) => l.type === 'image' && !!l.frame && !l.locked) : null;
      if (frame) { fillFrameWith(frame, c, name); setSelection([frame.id], { expand: false }); commit('Fill frame'); UI.selectionChanged(); return; }
      IO.addImageLayer(c, name, at);
    } catch (err) {
      toast(err?.message || String(err), 'error', 7000);
    } finally {
      this.placing = null;
      $(`.stock-card[data-id="${item.id}"]`)?.classList.remove('loading');
    }
  },
};

/* a picture that fills the current artboard, behind everything else (also used by AI Image) */
function placeImageAsBackground(c, name, label = 'Add background') {
  const a = AB();
  const L = makeImageLayer(c, name, false);
  Object.assign(L, { w: a.w, h: a.h, cx: a.x + a.w / 2, cy: a.y + a.h / 2, frame: 'rect', ab: a.id });
  coverCrop(L);
  const first = App.layers.findIndex((l) => l.ab === a.id);
  addLayer(L, { index: first < 0 ? App.layers.length : first });
  commit(label); UI.selectionChanged(); setTool('move');
}

/* ---------- API keys: paste the free keys ---------- */
function stockKeysForm() {
  const k = Stock.keys();
  const field = (id, label, steps, ph) => {
    const inp = el('input', { class: 'text-input stock-key', value: k[id] || '', placeholder: ph, spellcheck: 'false', autocomplete: 'off', 'data-src': id, 'aria-label': `${label} key` });
    return el('section', { class: 'stock-lib' },
      el('h3', {}, label),
      el('ol', { class: 'stock-steps' }, ...steps.map((s) => el('li', {}, ...s))),
      inp, el('p', { class: 'stock-key-msg', 'data-msg': id }));
  };
  const link = (href, text) => el('a', { href, target: '_blank', rel: 'noopener' }, text);
  return el('div', { class: 'stock-keys' },
    el('p', { class: 'modal-text' }, 'Both libraries are free and give you a key in a couple of minutes. Add one or both.'),
    field('unsplash', 'Unsplash', [
      ['Open ', link('https://unsplash.com/oauth/applications', 'unsplash.com/oauth/applications'), ' and sign up or log in (free).'],
      ['Click ', el('b', {}, 'New Application'), ', accept the terms, and name it “Oholio Design”.'],
      ['Copy the ', el('b', {}, 'Access Key'), ' (not the Secret key) and paste it here.'],
    ], 'Unsplash Access Key'),
    field('pixabay', 'Pixabay', [
      ['Sign up or log in free at ', link('https://pixabay.com/accounts/register/', 'pixabay.com'), '.'],
      ['Open ', link('https://pixabay.com/api/docs/', 'pixabay.com/api/docs'), '. Your key is shown under ', el('b', {}, 'Parameters'), ', next to “key”.'],
      ['Copy it and paste it here.'],
    ], 'Pixabay API key'));
}
UI.openStockKeys = function (focus) {
  const form = stockKeysForm();
  const before = Stock.keys();
  const wrap = openModal({
    title: 'Unsplash and Pixabay keys', body: form, cls: 'stock-modal',
    actions: [
      { label: 'Cancel' },
      { label: 'Save', primary: true, onClick: async (wrap) => {
        const next = {};
        let bad = false;
        for (const inp of wrap.querySelectorAll('.stock-key')) {
          const src = inp.dataset.src, key = inp.value.trim();
          const msg = wrap.querySelector(`[data-msg="${src}"]`);
          msg.textContent = ''; msg.className = 'stock-key-msg';
          if (!key) continue;
          if (key === before[src]) { next[src] = key; continue; }   // unchanged: no need to check again
          msg.textContent = 'Checking…';
          const r = await window.oholiNative.stock({ op: 'test', source: src, key });
          if (r.ok) { next[src] = key; msg.textContent = 'Connected'; msg.classList.add('ok'); }
          else { bad = true; msg.textContent = r.error.replace(/ Check it under .*$/, ''); msg.classList.add('bad'); }
        }
        if (bad) return false;
        store.setRaw('stockKeys', next);
        Stock.source = 'all'; Stock.searched = false;
        const changed = ['unsplash', 'pixabay'].filter((k) => next[k] !== before[k]);
        if (changed.length) toast(changed.every((k) => next[k]) ? 'Keys saved' : 'Keys updated', 'ok');
        Stock.search(true);
        return true;
      } },
    ],
  });
  if (focus) {
    const inp = wrap.querySelector(`.stock-key[data-src="${focus}"]`);
    setTimeout(() => { inp?.closest('.stock-lib')?.scrollIntoView({ block: 'nearest' }); inp?.focus(); inp?.select(); }, 60);
  }
};

/* ---------- the Photos panel ---------- */
function drawerPhotos(body) {
  if (!Stock.available()) {
    body.append(el('div', { class: 'ai-card ai-card-info' }, el('span', { class: 'ai-ic', html: icon('photos', 22) }),
      el('div', {}, el('b', {}, 'Free photos from Unsplash and Pixabay'), el('p', {}, 'Search millions of free photos and put them straight into your design. Photo search works in the Oholio Design app on your Mac.'))));
    return;
  }
  if (!Stock.hasKeys()) {
    body.append(el('div', { class: 'ai-card ai-card-info stock-connect' }, el('span', { class: 'ai-ic', html: icon('photos', 22) }),
      el('div', {}, el('b', {}, 'Free photos from Unsplash and Pixabay'),
        el('p', {}, 'Search millions of free photos and put them straight into your design. Each library gives you a free key; adding them takes about two minutes.'),
        textButton('Connect photo libraries', () => UI.openStockKeys(), 'btn-small btn-primary'))));
    return;
  }
  const keys = Stock.keys();
  if (!Stock.searched && !Stock.loading) setTimeout(() => Stock.search(true), 0);

  // search box
  const input = el('input', { class: 'text-input stock-q', type: 'search', placeholder: 'Search free photos', value: Stock.q, 'aria-label': 'Search free photos' });
  const go = () => { Stock.q = input.value.trim(); Stock.search(true); };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  input.addEventListener('search', () => { if (!input.value && Stock.q) { Stock.q = ''; Stock.search(true); } });
  body.append(el('div', { class: 'stock-search' }, el('span', { class: 'stock-search-ic', html: icon('search', 16) }), input));

  // filters
  const both = keys.unsplash && keys.pixabay;
  if (both) {
    const chips = el('div', { class: 'tpl-chips tpl-chips-sm stock-chips' });
    for (const [id, label] of [['all', 'All'], ['unsplash', 'Unsplash'], ['pixabay', 'Pixabay']]) {
      chips.append(el('button', { class: 'tpl-chip' + (Stock.source === id ? ' on' : ''), onclick: () => { Stock.source = id; Stock.search(true); } }, label));
    }
    body.append(chips);
  }
  const row = el('div', { class: 'row stock-opts' });
  if (keys.pixabay) {
    const kind = el('select', { class: 'select select-small', 'aria-label': 'Kind of image' });
    for (const [v, t] of STOCK_KINDS) kind.append(el('option', { value: v }, t));
    kind.value = Stock.kind;
    kind.addEventListener('change', () => { Stock.kind = kind.value; Stock.search(true); });
    row.append(kind);
  }
  const orient = el('select', { class: 'select select-small', 'aria-label': 'Shape' });
  for (const [v, t] of STOCK_ORIENT) orient.append(el('option', { value: v }, t));
  orient.value = Stock.orient;
  orient.addEventListener('change', () => { Stock.orient = orient.value; Stock.search(true); });
  row.append(orient);
  body.append(row);

  if (!Stock.q) {
    const sug = el('div', { class: 'tpl-chips tpl-chips-sm stock-suggest' });
    for (const w of STOCK_SUGGEST) sug.append(el('button', { class: 'tpl-chip', onclick: () => { Stock.q = w; Stock.search(true); } }, w));
    body.append(sug);
  }

  const srcs = Stock.active();
  if (!srcs.length) {
    body.append(note(Stock.kind !== 'photo' ? 'Illustrations and vectors come from Pixabay. Add a Pixabay key below, or switch back to Photos.' : 'Add a key for this library below.'));
  } else {
    const from = srcs.map((s) => STOCK_NAMES[s]).join(' and ');
    body.append(sub(Stock.q ? `“${Stock.q}”` : (Stock.kind === 'photo' ? 'Popular photos' : Stock.kind === 'vector' ? 'Popular vectors' : 'Popular illustrations')));
    for (const s of Object.keys(Stock.errors)) body.append(el('div', { class: 'ai-error stock-err', role: 'alert' }, Stock.errors[s]));
    if (Stock.items.length) {
      const grid = el('div', { class: 'stock-grid' });
      for (const it of Stock.items) grid.append(stockCard(it));
      body.append(grid);
    } else if (!Stock.loading && Stock.searched && !Object.keys(Stock.errors).length) {
      body.append(el('div', { class: 'empty' }, el('span', {}, `No ${Stock.kind === 'photo' ? 'photos' : 'images'} found on ${from}. Try another word.`)));
    }
    if (Stock.loading) body.append(el('div', { class: 'stock-loading' }, el('span', { class: 'spinner' }), el('span', {}, 'Searching…')));
    else if (Stock.hasMore()) body.append(textButton('Show more', () => Stock.search(false), 'btn-small btn-block'));
  }
  // API keys, pinned to the bottom of the panel
  const keyBtn = (src) => el('button', { class: 'stock-keybtn' + (keys[src] ? ' set' : ''), title: keys[src] ? `Change your ${STOCK_NAMES[src]} key` : `Add your ${STOCK_NAMES[src]} key`, onclick: () => UI.openStockKeys(src) },
    el('span', { class: 'stock-keydot' }), el('span', {}, STOCK_NAMES[src]), el('span', { class: 'stock-keyact', html: icon(keys[src] ? 'pencil' : 'plus', 13) }));
  body.append(el('div', { class: 'stock-keysbar' }, el('span', { class: 'stock-keysbar-l' }, 'API keys'), keyBtn('unsplash'), keyBtn('pixabay')));
}
function stockCard(it) {
  const img = el('img', { src: it.thumb, alt: it.alt || `Photo by ${it.author}`, loading: 'lazy', draggable: 'false', referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => card.classList.add('broken'));
  const card = el('div', { class: 'stock-card', 'data-id': it.id, draggable: 'true', role: 'button', tabindex: '0', title: `Click to add, or drag onto your design or into a frame · ${it.author}, ${STOCK_NAMES[it.source]}`, style: `aspect-ratio:${it.w || 4}/${it.h || 3};background:${it.color || '#e8ebf5'}` },
    img, el('span', { class: 'stock-spin spinner' }));
  card.addEventListener('click', () => Stock.place(it));
  card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); Stock.place(it); } });
  card.addEventListener('dragstart', (e) => panelDragStart(e, 'stock', it.id, img.complete && img.naturalWidth ? img : null));
  return card;
}

/* ---------- dragging pictures from the side panels (or files from Finder) onto the design or into a frame ---------- */
const PanelDrag = { kind: null, id: null, preview: null };
const PANEL_DRAG_TYPES = ['text/x-oholi-stock', 'text/x-oholi-upload'];
function panelDragStart(e, kind, id, preview) {
  e.dataTransfer.setData('text/x-oholi-' + kind, id);
  e.dataTransfer.effectAllowed = 'copy';
  Object.assign(PanelDrag, { kind, id, preview });
}
/* where a drag is over the design, in design units; null over a panel or off the canvas */
function dragDocPoint(e) {
  if (!App.doc || UI.homeOpen()) return null;
  const t = e.target;
  if (!t?.closest?.('#stageWrap') || t.closest('.zoom-pill')) return null;
  const r = Stage.canvas.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return null;
  return screenToDoc(e.clientX - r.left, e.clientY - r.top);
}
function frameAt(d) { return d ? pickLayer(d, (l) => l.type === 'image' && !!l.frame && !l.locked) : null; }
/* light up the frame a dragged picture would fill, with the picture previewed inside it */
function setDropFrame(L, preview = null) {
  const id = L?.id || null;
  if ((App.dropFrame?.id || null) === id) return;
  App.dropFrame = id ? { id, preview } : null;
  requestRender();
}
function placeUpload(u, at) {
  const frame = frameAt(at);
  if (frame) { fillFrameWith(frame, u.canvas, u.name); setSelection([frame.id], { expand: false }); commit('Fill frame'); UI.selectionChanged(); setTool('move'); return; }
  IO.addImageLayer(u.canvas, u.name, at);
}
function initStockDrop() {
  const ours = (e) => PANEL_DRAG_TYPES.find((t) => e.dataTransfer?.types?.includes(t));
  window.addEventListener('dragover', (e) => {
    const t = ours(e);
    const files = e.dataTransfer?.types?.includes('Files');
    if (!t && !files) return;
    const d = dragDocPoint(e);
    if (t) { e.preventDefault(); e.dataTransfer.dropEffect = d ? 'copy' : 'none'; }
    setDropFrame(frameAt(d), t ? PanelDrag.preview : null);
  });
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) setDropFrame(null); });
  window.addEventListener('dragend', () => { setDropFrame(null); PanelDrag.preview = null; });
  window.addEventListener('drop', (e) => {
    setDropFrame(null);
    const t = ours(e);
    if (!t) return;
    e.preventDefault();
    const id = e.dataTransfer.getData(t);
    const at = dragDocPoint(e);
    PanelDrag.preview = null;
    if (!at || !id) return;          // let go over a panel: nothing happens
    if (t === 'text/x-oholi-stock') { const it = Stock.items.find((i) => i.id === id); if (it) Stock.place(it, 'add', at); }
    else Uploads.place(id, at);
  });
}
