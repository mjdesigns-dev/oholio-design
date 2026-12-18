/* Oholio Design — interface: top bar, rail & drawers, tool dock, options bar, inspector, layers, menus, dialogs, home */
'use strict';

const UI = { bindings: [], propsKey: '', drawer: null, alignTo: 'page', _layersT: 0, localFonts: null };

/* ============ control kit ============ */
function bind(fn) { UI.bindings.push(fn); fn(); }
UI.syncProps = function () { for (const fn of UI.bindings) { try { fn(); } catch (_) { /* control gone */ } } };
function section(title, ...kids) {
  return el('section', { class: 'sec' }, title ? el('h3', { class: 'sec-head' }, title) : null, el('div', { class: 'sec-body' }, ...kids));
}
function row(...kids) { return el('div', { class: 'row' }, ...kids); }
function setRangeFill(r) { const p = ((r.value - r.min) / (r.max - r.min)) * 100; r.style.setProperty('--p', p + '%'); }
function slider({ label, min, max, step = 1, get, set, commitLabel, suffix = '', hardMin = min, hardMax = max, id }) {
  const rid = id || uid('s');
  const r = el('input', { type: 'range', class: 'range', id: rid, min, max, step, 'aria-label': label });
  const n = el('input', { type: 'number', class: 'num', min: hardMin, max: hardMax, step, 'aria-label': label + ' value' });
  const sync = () => { const v = get(); r.value = clamp(v, min, max); setRangeFill(r); if (document.activeElement !== n) n.value = +Number(v).toFixed(step < 1 ? 2 : 0); };
  r.addEventListener('input', () => { set(parseFloat(r.value)); n.value = r.value; setRangeFill(r); requestRender(); UI.syncProps(); });
  r.addEventListener('change', () => commit(commitLabel || label));
  n.addEventListener('input', () => { const t = parseFloat(n.value); if (!Number.isFinite(t)) return; set(clamp(t, hardMin, hardMax)); r.value = clamp(t, min, max); setRangeFill(r); requestRender(); });
  n.addEventListener('change', () => { const v = clamp(parseFloat(n.value) || 0, hardMin, hardMax); set(v); sync(); requestRender(); commit(commitLabel || label); UI.syncProps(); });
  n.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); n.blur(); } });
  bind(sync);
  return el('div', { class: 'ctl ctl-slider' },
    el('div', { class: 'ctl-top' }, el('label', { for: rid }, label), el('span', { class: 'num-wrap' }, n, suffix ? el('span', { class: 'suffix' }, suffix) : null)), r);
}
function colorField({ label, get, set, commitLabel, chips = true, onNone = null, noneLabel = 'No fill', allowTransparent = false }) {
  const inp = el('input', { type: 'color', class: 'color-native', 'aria-label': label });
  const sw = el('span', { class: 'swatch' }, inp);
  const hex = el('input', { type: 'text', class: 'hex', maxlength: 7, spellcheck: 'false', 'aria-label': label + ' hex' });
  const sync = () => {
    const v = get() || '#000000';
    const clear = v === 'transparent';
    inp.value = v.length === 7 ? v : '#000000';
    sw.style.setProperty('--c', clear ? 'transparent' : v);
    sw.classList.toggle('is-clear', clear);
    hex.classList.toggle('is-clear', clear);
    if (document.activeElement !== hex) hex.value = clear ? 'Transparent' : v.toUpperCase();
  };
  const done = () => { if (commitLabel !== false && commitLabel !== null) commit(commitLabel || label); };
  inp.addEventListener('input', () => { set(inp.value); sync(); requestRender(); });
  inp.addEventListener('change', () => { done(); UI.refreshLayersSoon(); });
  hex.addEventListener('change', () => {
    let v = hex.value.trim(); if (!v.startsWith('#')) v = '#' + v;
    if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) { if (v.length === 4) v = '#' + [...v.slice(1)].map((c) => c + c).join(''); set(v.toLowerCase()); done(); requestRender(); }
    sync();
  });
  bind(sync);
  const kit = brandKit().colors;
  const noneChip = onNone ? el('button', { class: 'chip chip-none', title: noneLabel, 'aria-label': noneLabel, onclick: () => onNone() })
    : allowTransparent ? el('button', { class: 'chip chip-clear', title: 'Transparent', 'aria-label': 'Transparent', onclick: () => { set('transparent'); sync(); requestRender(); done(); } }) : null;
  const chipRow = (chips && kit.length) || noneChip ? el('div', { class: 'kit-chips' }, noneChip, chips ? kit.slice(0, 10).map((c) =>
    el('button', { class: 'chip', title: c.toUpperCase(), 'aria-label': 'Use ' + c, style: { '--c': c }, onclick: () => { set(c); sync(); requestRender(); done(); } })) : null) : null;
  return el('div', { class: 'ctl ctl-color' }, el('div', { class: 'ctl-top' }, el('label', {}, label)), el('div', { class: 'color-row' }, sw, hex), chipRow);
}
function selectField({ label, options, get, set, commitLabel }) {
  const id = uid('sel');
  const s = el('select', { id, class: 'select' });
  for (const [v, t] of options) s.append(el('option', { value: v }, t));
  bind(() => { s.value = get(); });
  s.addEventListener('change', () => { set(s.value); if (commitLabel !== null && commitLabel !== false) commit(commitLabel || label); requestRender(); UI.refreshProps(true); });
  return el('div', { class: 'ctl' }, label ? el('div', { class: 'ctl-top' }, el('label', { for: id }, label)) : null, s);
}
function segmented({ label, options, get, set, commitLabel, iconOnly = false, cls = '' }) {
  const wrap = el('div', { class: 'seg ' + cls, role: 'group', 'aria-label': label || '' });
  const btns = options.map(([v, t, ic]) => {
    const b = el('button', { class: 'seg-btn', type: 'button', title: t, 'aria-label': t, onclick: () => { set(v); if (commitLabel !== null && commitLabel !== false) commit(commitLabel || label || t); requestRender(); UI.syncProps(); } });
    if (ic) b.innerHTML = icon(ic, 16) + (iconOnly ? '' : `<span>${t}</span>`); else b.textContent = t;
    return [v, b];
  });
  btns.forEach(([, b]) => wrap.append(b));
  bind(() => { const cur = get(); btns.forEach(([v, b]) => b.classList.toggle('on', v === cur)); });
  return el('div', { class: 'ctl' }, label ? el('div', { class: 'ctl-top' }, el('label', {}, label)) : null, wrap);
}
function numBox({ label, get, set, commitLabel, step = 1, min = -100000, max = 100000 }) {
  const id = uid('n');
  const n = el('input', { type: 'number', class: 'num num-box', id, step, min, max });
  bind(() => { if (document.activeElement !== n) n.value = +Number(get()).toFixed(1); });
  n.addEventListener('change', () => { const v = clamp(parseFloat(n.value) || 0, min, max); set(v); commit(commitLabel || label); requestRender(); UI.syncProps(); });
  return el('label', { class: 'numbox', for: id }, el('span', {}, label), n);
}
function iconButton(name, title, onclick, cls = '') { return el('button', { class: 'icon-btn ' + cls, title, 'aria-label': title, onclick, html: icon(name, 17) }); }
function textButton(label, onclick, cls = '', ic) { const b = el('button', { class: 'btn ' + cls, onclick }); b.innerHTML = (ic ? icon(ic, 16) : '') + `<span>${label}</span>`; return b; }
function tileButton(label, ic, onclick, cls = '') { return el('button', { class: 'tile-btn ' + cls, onclick, html: icon(ic, 18) + `<span>${label}</span>` }); }

/* ============ actions ============ */
const Actions = {
  duplicate() { if (!App.sel.length) return; duplicateLayers(App.sel); commit('Duplicate'); UI.selectionChanged(); },
  remove() {
    const Ls = selectedLayers();
    if (!Ls.length) return;
    if (Ls.some((l) => l.locked)) { toast('Unlock the selected layers before deleting them.'); return; }
    for (const L of Ls) removeLayer(L.id);
    commit(Ls.length > 1 ? 'Delete layers' : 'Delete'); UI.selectionChanged();
  },
  arrange(where) { if (!App.sel.length) return; arrangeSelection(where); commit('Arrange'); UI.refreshLayers(); requestRender(); },
  toggleLock(Ls = selectedLayers()) { if (!Ls.length) return; const to = !Ls.every((l) => l.locked); for (const L of Ls) L.locked = to; commit(to ? 'Lock' : 'Unlock'); UI.refreshLayers(); UI.refreshProps(true); requestRender(); },
  toggleVisible(Ls = selectedLayers()) { if (!Ls.length) return; const to = !Ls.every((l) => l.visible); for (const L of Ls) L.visible = to; commit(to ? 'Show' : 'Hide'); UI.refreshLayers(); requestRender(); },
  flip(axis) { const Ls = selectedLayers().filter((l) => !l.locked); if (!Ls.length) return; const bb = selectionBounds(Ls); for (const L of Ls) { if (axis === 'x') { L.flipX = !L.flipX; L.cx = bb.x + bb.w - (L.cx - bb.x); } else { L.flipY = !L.flipY; L.cy = bb.y + bb.h - (L.cy - bb.y); } L.rot = -L.rot; } commit('Flip'); requestRender(); },
  rotate90() { const L = selectedLayer(); if (!L || L.locked) return; L.rot = ((L.rot + 90 + 540) % 360) - 180; commit('Rotate'); requestRender(); UI.syncProps(); },
  align(edge) {
    const Ls = selectedLayers().filter((l) => !l.locked);
    if (!Ls.length) return;
    const useSel = Ls.length > 1 && UI.alignTo === 'selection' && !selectionGroup();
    const ref = useSel ? selectionBounds(Ls) : abOf(Ls[0]);
    const targets = useSel ? Ls.map((l) => [l]) : [Ls];
    for (const set of targets) {
      const bb = selectionBounds(set);
      const d = { left: ref.x - bb.x, right: ref.x + ref.w - (bb.x + bb.w), hcenter: ref.x + ref.w / 2 - (bb.x + bb.w / 2), top: ref.y - bb.y, bottom: ref.y + ref.h - (bb.y + bb.h), vcenter: ref.y + ref.h / 2 - (bb.y + bb.h / 2) }[edge];
      for (const L of set) { if (['left', 'right', 'hcenter'].includes(edge)) L.cx += d; else L.cy += d; }
    }
    commit('Align'); UI.syncProps(); requestRender();
  },
  distribute(axis) {
    const Ls = selectedLayers().filter((l) => !l.locked);
    if (Ls.length < 3) { toast('Select three or more layers to distribute them.'); return; }
    const items = Ls.map((L) => ({ L, b: layerAABB(L) })).sort((a, b) => (axis === 'h' ? a.b.x - b.b.x : a.b.y - b.b.y));
    const first = items[0].b, last = items[items.length - 1].b;
    const total = axis === 'h' ? last.x + last.w - first.x : last.y + last.h - first.y;
    const sizes = items.reduce((s, i) => s + (axis === 'h' ? i.b.w : i.b.h), 0);
    const gap = (total - sizes) / (items.length - 1);
    let pos = axis === 'h' ? first.x : first.y;
    for (const it of items) { const cur = axis === 'h' ? it.b.x : it.b.y; const d = pos - cur; if (axis === 'h') it.L.cx += d; else it.L.cy += d; pos += (axis === 'h' ? it.b.w : it.b.h) + gap; }
    commit('Distribute'); requestRender();
  },
  clip() { if (App.doc) clipSelection(); },
  releaseClip() { if (App.doc) releaseClipSelection(); },
  group() { if (groupSelection()) { commit('Group'); UI.selectionChanged(); } },
  ungroup() { if (ungroupSelection()) { commit('Ungroup'); UI.selectionChanged(); } else toast('Nothing grouped in the selection.'); },
  selectAll() { if (!App.doc) return; App.sel = layersOf(AB().id).filter((l) => l.visible && !l.locked).map((l) => l.id); UI.selectionChanged(); },
  /* Paste goes on the artboard you're on. Copied from another artboard (or another design), it lands in the
     same spot on this one, or in the middle if that spot is off its edges; on the same artboard, each paste
     sits a little below and right of the last. */
  pasteLayers() {
    if (!LayerClipboard?.length) return;
    const to = AB(), from = LayerClipboard.from;
    const here = !from || (from.ab === to.id && (from.doc || null) === (App.doc.uid || null));
    let dx = 24, dy = 24;
    if (!here) {
      dx = to.x - from.x; dy = to.y - from.y;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const L of LayerClipboard) { const b = layerAABB(L); x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
      x0 += dx; x1 += dx; y0 += dy; y1 += dy;
      const off = x1 <= to.x || x0 >= to.x + to.w || y1 <= to.y || y0 >= to.y + to.h;
      if (off) { dx += to.x + to.w / 2 - (x0 + x1) / 2; dy += to.y + to.h / 2 - (y0 + y1) / 2; }
    }
    const gmap = {};
    const ids = [];
    for (const src of LayerClipboard) {
      const D = cloneLayerState(src);
      D.id = uid(); D.cx += dx; D.cy += dy; D.ab = to.id;
      if (src.group) { if (!gmap[src.group]) { gmap[src.group] = uid('g'); App.groups[gmap[src.group]] = { name: 'Group', collapsed: false }; } D.group = gmap[src.group]; }
      App.layers.push(D); ids.push(D.id);
    }
    if (here) {
      const keep = LayerClipboard.from;
      LayerClipboard = LayerClipboard.map((l) => ({ ...cloneLayerState(l), cx: l.cx + 24, cy: l.cy + 24 }));
      LayerClipboard.from = keep;
    }
    cleanupGroups();
    setSelection(ids, { expand: false }); commit('Paste'); UI.selectionChanged();
  },
  rasterize(L = selectedLayer()) {
    if (!L || L.type === 'image') return;
    const fxShape = L.type === 'shape' && shapeHasEffects(L);
    const pad = L.type === 'text' ? Math.max(L.size * 0.9, 24) : (L.strokeWidth || 0) + 4 + (fxShape ? Math.max(L.w, L.h) * 0.16 : 0);
    const s = clamp(2400 / Math.max(L.w + pad * 2, L.h + pad * 2), 1, 3);
    const c = newCanvas((L.w + pad * 2) * s, (L.h + pad * 2) * s);
    const x = c.getContext('2d');
    x.setTransform(s, 0, 0, s, c.width / 2, c.height / 2);
    if (L.type === 'text') drawText(x, L); else if (L.type === 'vector') drawVector(x, L);
    else if (fxShape) { const img = shapeEffectCanvas(L, x, { stage: true }); x.drawImage(img, -L._shpW / 2, -L._shpH / 2, L._shpW, L._shpH); }
    else drawShape(x, L);
    const R = makeImageLayer(c, L.name, false);
    Object.assign(R, { cx: L.cx, cy: L.cy, rot: L.rot, flipX: L.flipX, flipY: L.flipY, opacity: L.opacity, blend: L.blend, visible: L.visible, w: L.w + pad * 2, h: L.h + pad * 2, ab: L.ab, group: L.group });
    // effects are baked into the pixels; the shadow and glow stay adjustable on the new photo
    if (fxShape) { if (L.shadow) R.shadow = { ...L.shadow }; if (L.glow) R.glow = { ...L.glow }; }
    R.src.__hasAlpha = true;
    App.layers[layerIndex(L.id)] = R;
    setSelection([R.id], { expand: false });
    commit('Convert to pixels'); UI.selectionChanged();
    toast('Converted to pixels. Erasers and cutout tools now work on it.');
  },
  addText(preset, k = 0.08) {
    if (!App.doc) return;
    const a = AB();
    const props = { ...preset, size: Math.max(12, Math.round(abMin(a) * k)) };
    if (!props.color) props.color = a.background && luminance(a.background) > 0.55 ? '#14173a' : '#ffffff';
    const L = makeTextLayer(props);
    addLayer(L, { index: App.layers.length });
    commit('Add text'); UI.selectionChanged(); setTool('move');
    return L;
  },
  addShape(kind, props = {}) {
    if (!App.doc) return;
    const s = Math.round(abMin() * 0.32);
    const L = makeShapeLayer(kind, { w: kind === 'line' ? s * 1.4 : s, h: kind === 'line' ? Math.max(4, Math.round(s * 0.03)) : kind === 'arrow' ? s * 0.55 : s, ...props });
    addLayer(L, { index: App.layers.length });
    commit('Add shape'); UI.selectionChanged(); setTool('move');
  },
  addFrame(kind) {
    if (!App.doc) return;
    const sel = selectedLayer();
    if (sel && sel.type === 'image' && !sel.locked && !sel.drawing) {
      sel.frame = kind === 'none' ? null : kind;
      if (sel.frame) {
        // round frames want a square box, arches and pills a portrait one
        const m = Math.min(sel.w, sel.h);
        if (['circle', 'star', 'hexagon', 'heart', 'diamond', 'blob'].includes(kind)) { sel.w = m; sel.h = m; }
        else if (kind === 'arch' || kind === 'pill') { sel.h = m; sel.w = m * (kind === 'pill' ? 0.55 : 0.8); }
        coverCrop(sel);
      }
      commit(sel.frame ? 'Frame' : 'Remove frame'); UI.refreshProps(true); requestRender();
      return;
    }
    if (kind === 'none') return;
    const L = makeFrameLayer(kind);
    addLayer(L, { index: App.layers.length });
    commit('Add frame'); UI.selectionChanged(); setTool('move');
    toast('Drag a photo onto the frame to fill it, from Photos, Uploads or the artboard.');
  },
  addBackground(id) {
    if (!App.doc) return;
    const L = makeBackgroundLayer(id);
    const first = App.layers.findIndex((l) => l.ab === AB().id);
    addLayer(L, { index: first < 0 ? App.layers.length : first });
    commit('Add background'); UI.selectionChanged(); setTool('move');
  },
  newDrawingLayer() { if (!App.doc) return; const L = makeDrawingLayer(); addLayer(L); commit('New drawing layer'); UI.selectionChanged(); setTool('brush'); },
  replacePhoto(L = selectedLayer()) {
    if (!L || L.type !== 'image') return;
    const inp = el('input', { type: 'file', accept: 'image/*', hidden: true });
    inp.addEventListener('change', async () => {
      const f = inp.files?.[0]; if (!f) return;
      const c = await blobToCanvas(f); c.__hasAlpha = hasTransparency(c);
      const name = f.name.replace(/\.[a-z0-9]+$/i, '');
      Uploads.add(c, name, f);
      if (L.frame) fillFrameWith(L, c, name); else { const ar = c.width / c.height; L.src = c; L.mask = null; L.crop = null; L.placeholder = false; L.h = L.w / ar; L.name = name; }
      commit('Replace photo'); UI.selectionChanged();
    });
    document.body.append(inp); inp.click(); setTimeout(() => inp.remove(), 60000);
  },
};

/* ============ brand kit ============ */
const BRAND_DEFAULT = { colors: ['#0b8433', '#19b34d', '#42fa7f', '#c8fbd8', '#0b2a16', '#ffffff'], heading: 'Plus Jakarta Sans', body: 'Plus Jakarta Sans', logo: null };
function brandKit() { const k = store.get('brandkit', null); return k ? { ...BRAND_DEFAULT, ...k } : { ...BRAND_DEFAULT, colors: [...BRAND_DEFAULT.colors] }; }
function saveBrandKit(k) { store.set('brandkit', k); }

/* ============ init ============ */
const RAIL = [['tools', 'Tools', 'tools'], ['design', 'Design', 'design'], ['elements', 'Elements', 'elements'], ['text', 'Text', 'type'], ['photos', 'Photos', 'photos'], ['ai', 'AI Image', 'sparkle'], ['qr', 'QR code', 'qr'], ['uploads', 'Uploads', 'uploads'], ['vector', 'Vector', 'vector'], ['brand', 'Brand', 'brand'], ['projects', 'Projects', 'projects']];
function initUI() {
  $('#homeBtn').innerHTML = logoImg('tb-logo') + '<span class="wordmark">Oholio <span class="wordmark-sub">Design</span></span>';
  $('#homeBtn').addEventListener('click', () => UI.showHome());
  $('#fileBtn').addEventListener('click', (e) => UI.showFileMenu(e.currentTarget));
  $('#editBtn').addEventListener('click', (e) => UI.showEditMenu(e.currentTarget));
  $('#resizeBtn').addEventListener('click', () => UI.openReframe());
  $('#undoBtn').innerHTML = icon('undo'); $('#undoBtn').addEventListener('click', () => undo());
  $('#redoBtn').innerHTML = icon('redo'); $('#redoBtn').addEventListener('click', () => redo());
  $('#exportBtn').innerHTML = '<span>Export</span>' + icon('arrowRight', 16);
  $('#exportBtn').addEventListener('click', () => UI.exportOrSave());
  $('#panelsBtn').innerHTML = icon('layers');
  $('#panelsBtn').addEventListener('click', () => $('#app').classList.toggle('show-inspector'));
  $('#themeBtn').addEventListener('click', () => applyTheme(document.documentElement.dataset.resolvedTheme === 'dark' ? 'light' : 'dark', true));
  const dn = $('#docName');
  dn.addEventListener('change', () => UI.renameDesign(dn.value));
  $('#saveState').addEventListener('click', () => IO.saveProject());
  dn.addEventListener('keydown', (e) => { if (e.key === 'Enter') dn.blur(); });
  if (isMac && isNative()) document.documentElement.classList.add('mac-native');

  const rail = $('#rail');
  for (const [id, label, ic] of RAIL) rail.append(el('button', { class: 'rail-btn', 'data-tab': id, title: label, onclick: () => UI.toggleDrawer(id), html: icon(ic, 21) + `<span>${label}</span>` }));

  // zoom pill
  $('#zoomOut').innerHTML = icon('minus', 16); $('#zoomOut').addEventListener('click', () => zoomStep(-1));
  $('#zoomIn').innerHTML = icon('plus', 16); $('#zoomIn').addEventListener('click', () => zoomStep(1));
  $('#zoomFit').innerHTML = icon('fit', 16); $('#zoomFit').addEventListener('click', () => fitView(App.doc?.artboards.length > 1 ? 'all' : 'active'));
  $('#zoomLabel').addEventListener('click', (e) => showMenu(e.currentTarget.getBoundingClientRect().left, e.currentTarget.getBoundingClientRect().top - 220, [
    { label: 'Fit artboard', key: MOD + '0', run: () => fitView('active') }, { label: 'Fit all artboards', key: '⇧' + MOD + '0', run: () => fitView('all') }, '-',
    { label: '50%', run: () => zoomAt(0.5) }, { label: '100%', key: MOD + '1', run: () => zoomAt(1) }, { label: '200%', run: () => zoomAt(2) },
  ]));

  UI.drawer = 'tools';
  const la = $('#layerActions');
  la.append(
    iconButton('plus', 'New drawing layer', () => Actions.newDrawingLayer()),
    iconButton('group', 'Group (' + MOD + 'G)', () => Actions.group()),
    iconButton('duplicate', 'Duplicate (' + MOD + 'D)', () => Actions.duplicate()),
    iconButton('up', 'Bring forward', () => Actions.arrange('forward')),
    iconButton('down', 'Send backward', () => Actions.arrange('backward')),
    el('span', { class: 'flex1' }),
    iconButton('trash', 'Delete (⌫)', () => Actions.remove(), 'danger'),
  );
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#ctxMenu') && !e.target.closest('[data-menu]')) closeContextMenu(); }, true);
  applyTheme(store.get('theme', 'light'), false);
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (store.get('theme', 'light') === 'system') applyTheme('system', false); });
  new MutationObserver(() => {
    const ex = document.documentElement.dataset.theme;
    const res = ex === 'light' || ex === 'dark' ? ex : (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    if (res !== document.documentElement.dataset.resolvedTheme) { document.documentElement.dataset.resolvedTheme = res; $('#themeBtn').innerHTML = icon(res === 'dark' ? 'sun' : 'moon'); requestRender(); }
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  UI.buildHome();
  UI.refreshDock();
  UI.refreshOptions();
}
function applyTheme(t, save) {
  const root = document.documentElement;
  if (save) store.set('theme', t);
  if (t === 'system') root.removeAttribute('data-theme'); else root.dataset.theme = t;
  const ex = root.dataset.theme;
  const resolved = ex === 'light' || ex === 'dark' ? ex : (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  root.dataset.resolvedTheme = resolved;
  $('#themeBtn').innerHTML = icon(resolved === 'dark' ? 'sun' : 'moon');
  $('#themeBtn').title = resolved === 'dark' ? 'Light theme' : 'Dark theme';
  if (UI.drawer) UI.refreshDrawer();
  requestRender();
}

/* ============ toolbar (a skinny vertical panel opened from the left menu) ============ */
UI.buildDock = function (dock = $('#drawer .toolbar')) {
  if (!dock) return;
  dock.innerHTML = '';
  for (const slot of DOCK_SLOTS) {
    const tools = TOOLS.filter((t) => t.slot === slot);
    const b = el('button', { class: 'dock-btn' + (tools.length > 1 ? ' has-more' : ''), 'data-slot': slot });
    let timer = 0;
    const openFly = () => UI.openToolFlyout(b, tools);
    b.addEventListener('pointerdown', () => { if (tools.length > 1) timer = setTimeout(() => { timer = -1; openFly(); }, 380); });
    b.addEventListener('pointerup', () => { if (timer > 0) clearTimeout(timer); });
    b.addEventListener('click', () => {
      if (timer === -1) { timer = 0; return; }
      const cur = slotLast[slot] || tools[0].id;
      const active = tools.some((t) => t.id === App.tool);
      if (active && tools.length > 1) openFly(); else setTool(cur);
    });
    b.addEventListener('contextmenu', (e) => { if (tools.length > 1) { e.preventDefault(); openFly(); } });
    dock.append(b);
  }
  // View, at the bottom: on shows the trimmed view (only what's inside the artboards); off shows everything
  App.opts.trimView = !!store.get('trimView', App.opts.trimView);
  dock.append(el('div', { class: 'dock-spacer' }), el('button', { class: 'dock-btn dock-view', id: 'viewToggle', 'aria-pressed': 'false', onclick: () => UI.setTrimView(!App.opts.trimView) }));
  UI.refreshViewToggle();
};
UI.setTrimView = function (on) {
  App.opts.trimView = !!on;
  store.set('trimView', App.opts.trimView);
  UI.refreshViewToggle();
  requestRender();
};
UI.refreshViewToggle = function () {
  const b = $('#viewToggle');
  if (!b) return;
  const on = !!App.opts.trimView;
  b.classList.toggle('on', on);
  b.setAttribute('aria-pressed', String(on));
  b.setAttribute('aria-label', 'View: trimmed');
  b.title = on ? 'Trimmed view: showing only what’s inside the artboards. Click to show everything, even what goes past their edges.' : 'Showing everything, even what goes past the artboards’ edges. Click for the trimmed view: only what’s inside them, the way it exports.';
  b.innerHTML = icon('trim', 20) + '<span class="dock-label">View</span>';
};
UI.openToolFlyout = function (anchor, tools) {
  const box = el('div', { class: 'flyout' });
  for (const t of tools) box.append(el('button', { class: 'fly-item' + (App.tool === t.id ? ' on' : ''), onclick: () => { closePopover(); setTool(t.id); }, html: icon(t.icon, 18) + `<span class="fly-name">${t.label}</span><kbd>${t.key}</kbd>` }));
  openPopover(anchor, box, { placement: 'right', cls: 'pop-fly' });
};
UI.refreshDock = function () {
  for (const b of $$('#drawer .toolbar .dock-btn[data-slot]')) {
    const slot = b.dataset.slot;
    const tools = TOOLS.filter((t) => t.slot === slot);
    const activeTool = tools.find((t) => t.id === App.tool);
    const t = activeTool || toolDef(slotLast[slot] || tools[0].id) || tools[0];
    b.classList.toggle('on', !!activeTool);
    b.title = `${t.tip} (${t.key})${tools.length > 1 ? ' · hold for more' : ''}`;
    b.setAttribute('aria-label', t.label);
    b.innerHTML = icon(t.icon, 20) + `<span class="dock-label">${t.label}</span>`;
  }
};

/* ============ refreshers ============ */
UI.refreshAll = function () {
  UI.refreshLayers(); UI.refreshProps(true); UI.refreshDocInfo(); UI.refreshHistory(); UI.refreshZoom(); UI.refreshOptions(); UI.refreshDrawer(); UI.refreshHint(); UI.refreshDock();
  requestRender();
};
UI.afterCommit = function () {
  UI.refreshLayers(); UI.refreshProps(); UI.refreshHistory(); UI.refreshDocInfo(); UI.refreshHint();
  if (isNative()) window.oholiNative.setDirty?.(true);
  setTimeout(() => UI.refreshSaveState(), 0);
};
UI.selectionChanged = function () {
  if (App.editingTextId && !isSelected(App.editingTextId)) commitTextEdit();
  if (App.crop && !isSelected(App.crop.id)) applyCrop();
  if (App.direct.id && !isSelected(App.direct.id)) App.direct = { id: null, nodes: [] };
  UI.refreshProps(true); UI.refreshLayers(); UI.refreshDocInfo(); requestRender();
  // the QR panel follows which code is selected
  if (UI.drawer === 'qr') { const S = selectedLayer(); const want = S?.qr ? S.id : null; if (want !== (QR.editing || null)) UI.refreshDrawer(); }
};
UI.refreshLayersSoon = function () { clearTimeout(UI._layersT); UI._layersT = setTimeout(() => UI.refreshLayers(), 120); };
UI.refreshZoom = function () { $('#zoomLabel').textContent = Math.round(App.view.zoom * 100) + '%'; };
UI.refreshHistory = function () {
  $('#undoBtn').disabled = History.index <= 0;
  $('#redoBtn').disabled = History.index >= History.stack.length - 1;
  const u = History.stack[History.index];
  $('#undoBtn').title = History.index > 0 ? `Undo ${u?.label || ''} (${MOD}Z)` : 'Undo';
};
/* the open design gets a new name (its tab, or the name box) */
UI.renameDesign = function (v) {
  if (!App.doc) return;
  App.doc.name = String(v || '').trim() || 'Untitled design';
  commit('Rename design');
  UI.refreshDocInfo();
};
UI.refreshDocInfo = function () {
  Tabs.render();
  if (!App.doc) return;
  if (document.activeElement !== $('#docName')) $('#docName').value = App.doc.name;
  const a = AB();
  $('#docSize').textContent = `${abUnit(a) === 'px' ? `${a.w} × ${a.h}` : abSizeLabel(a)}${App.doc.artboards.length > 1 ? ` · ${App.doc.artboards.length} artboards` : ''}`;
  document.title = `${App.doc.name} · Oholio Design`;
  UI.refreshSaveState();
};
UI.refreshHint = function () {
  const h = $('#stageHint');
  // (not with the Artboard tool: it would sit over the + below the artboard)
  h.hidden = !App.doc || App.layers.length > 0 || App.tool === 'artboard';
  h.innerHTML = `${logoImg('hint-logo')}<div><strong>Your canvas is ready.</strong><span>Drop in a photo, press T for text, or add shapes and icons from Elements.</span></div>`;
};
UI.setCoords = function (d) { if (App.doc) $('#coords').textContent = `${Math.round(d.x - AB().x)}, ${Math.round(d.y - AB().y)} px`; };

/* ============ options bar ============ */
UI.refreshOptions = function () {
  const bar = $('#optionsBar');
  bar.innerHTML = '';
  UI.bindings = UI.bindings.filter((b) => !b.__opt);
  const t = toolDef(App.tool);
  bar.append(el('span', { class: 'opt-title', html: icon(t.icon, 16) + `<span>${t.label === 'Direct' ? 'Direct selection' : t.label === 'Picker' ? 'Eyedropper' : t.label}</span>` }));
  const mini = (label, min, max, o, key, suffix = '') => {
    const r = el('input', { type: 'range', class: 'range range-mini', min, max, value: o[key], 'aria-label': label });
    const v = el('span', { class: 'opt-val' }, o[key] + suffix);
    setRangeFill(r);
    r.addEventListener('input', () => { o[key] = +r.value; v.textContent = r.value + suffix; setRangeFill(r); requestRender(); });
    return el('label', { class: 'opt' }, el('span', {}, label), r, v);
  };
  const swatch = (label, get, set) => {
    const inp = el('input', { type: 'color', class: 'color-native', value: get() || '#000000', 'aria-label': label });
    const sw = el('span', { class: 'swatch swatch-sm', style: { '--c': get() || 'transparent' } }, inp);
    inp.addEventListener('input', () => { set(inp.value); sw.style.setProperty('--c', inp.value); });
    return el('label', { class: 'opt' }, el('span', {}, label), sw);
  };
  const check = (label, o, key) => { const cb = el('input', { type: 'checkbox', checked: !!o[key] }); cb.addEventListener('change', () => { o[key] = cb.checked; }); return el('label', { class: 'opt opt-check' }, cb, el('span', {}, label)); };
  const hint = (txt) => el('span', { class: 'opt-hint' }, txt);
  switch (App.tool) {
    case 'move': bar.append(check('Smart guides', App.opts, 'snap'), hint('Shift-click or drag to select several · ' + MOD + 'G groups · Alt-drag duplicates · double-click a photo to crop')); break;
    case 'direct': bar.append(hint('Click a path to see its points · drag points or handles · Alt-drag breaks a handle · double-click a point to make it smooth or sharp · ⌫ deletes points')); break;
    case 'curve': {
      const o = App.opts.pen;
      bar.append(swatch('Stroke', () => o.stroke, (v) => { o.stroke = v; }), mini('Width', 0, 60, o, 'strokeWidth', 'px'),
        hint('Select a path, then click it to add points and drag them to bend curves · double-click a point for a corner · click empty canvas to draw a smooth path, Enter to finish'));
      break;
    }
    case 'artboard':
      bar.append(textButton('Add artboard', () => addArtboard(), 'btn-small', 'plus'), textButton('Duplicate', () => duplicateArtboard(), 'btn-small', 'duplicate'), textButton('Delete', () => deleteArtboard(), 'btn-small', 'trash'),
        hint('Click a + beside the artboard to add one on that side · drag on empty canvas to draw an artboard · drag an artboard to move it with its layers'));
      break;
    case 'crop': {
      if (!App.crop) { bar.append(hint('Click a photo to crop it. Double-clicking a photo with Select also crops.')); break; }
      const FL = getLayer(App.crop.id);
      if (FL?.frame) {
        // a photo inside a frame: move it, zoom it, or snap it to fill or fit
        const minZ = Math.max(1, Math.floor(frameFitZoom(FL) * 100));
        const r = el('input', { type: 'range', class: 'range range-mini', min: minZ, max: FRAME_ZOOM_MAX * 100, value: Math.round(frameZoom(FL) * 100), 'aria-label': 'Photo zoom' });
        const v = el('span', { class: 'opt-val' }, Math.round(frameZoom(FL) * 100) + '%');
        setRangeFill(r);
        r.addEventListener('input', () => { setFrameZoom(FL, +r.value / 100); v.textContent = r.value + '%'; setRangeFill(r); UI.syncProps?.(); requestRender(); });
        bar.append(el('label', { class: 'opt' }, el('span', {}, 'Zoom'), r, v),
          textButton('Fill', () => { coverCrop(FL); UI.refreshOptions(); UI.syncProps?.(); requestRender(); }, 'btn-small', 'fit'),
          textButton('Fit', () => { fitFrame(FL); UI.refreshOptions(); UI.syncProps?.(); requestRender(); }, 'btn-small', 'image'),
          hint('Drag to move the photo · drag a corner to resize it'),
          el('span', { class: 'flex1' }), textButton('Cancel', () => { cancelCrop(); setTool('move'); }, 'btn-small'), textButton('Done', () => { applyCrop(); setTool('move'); }, 'btn-small btn-primary', 'check'));
        break;
      }
      const seg = el('div', { class: 'seg' });
      for (const [id, label] of CROP_RATIOS) seg.append(el('button', { class: 'seg-btn' + (App.crop.ratio === id ? ' on' : ''), onclick: () => setCropRatio(id) }, label));
      bar.append(seg, textButton('Reset', () => resetCrop(), 'btn-small'), el('span', { class: 'flex1' }), textButton('Cancel', () => { cancelCrop(); setTool('move'); }, 'btn-small'), textButton('Done', () => { applyCrop(); setTool('move'); }, 'btn-small btn-primary', 'check'));
      break;
    }
    case 'text': bar.append(hint('Click anywhere to add text. Click existing text to edit it.')); break;
    case 'shape': {
      const seg = el('div', { class: 'seg' });
      for (const [k, label] of SHAPE_KINDS) { const b = el('button', { class: 'seg-btn' + (App.opts.shape.kind === k ? ' on' : ''), title: label, onclick: () => { App.opts.shape.kind = k; UI.refreshOptions(); } }); b.append(shapePreview(k, 18)); seg.append(b); }
      bar.append(seg, hint('Drag to draw. Hold Shift for a perfect square or circle.'));
      break;
    }
    case 'pen': {
      const o = App.opts.pen;
      bar.append(swatch('Stroke', () => o.stroke, (v) => { o.stroke = v; }), mini('Width', 0, 60, o, 'strokeWidth', 'px'), swatch('Fill', () => o.fill || BRAND.colors.accent, (v) => { o.fill = v; }),
        hint('Click for corners, drag for curves, click the first point to close · Enter finishes · on a selected path, click it to add a point or click a point to delete it'));
      break;
    }
    case 'pencil': { const o = App.opts.pencil; bar.append(swatch('Color', () => o.stroke, (v) => { o.stroke = v; }), mini('Width', 1, 80, o, 'strokeWidth', 'px'), mini('Smoothing', 0, 100, o, 'smoothing', '%'), hint('Draw freely; Oholio Design turns it into an editable vector path.')); break; }
    case 'brush': case 'eraser': case 'restore': {
      const o = App.opts[App.tool];
      const B = brushType(o.type);
      const pick = el('button', { class: 'brush-pick', 'aria-haspopup': 'true', title: 'Choose a brush' }, brushPreview(o.type, App.tool === 'brush' ? o.color : '#7a80a8', 70, 22), el('span', {}, B.label), el('span', { class: 'chev', html: icon('chevDown', 13) }));
      pick.addEventListener('click', () => openBrushMenu(pick, App.tool));
      bar.append(pick);
      if (App.tool === 'brush') bar.append(swatch('Color', () => o.color, (v) => { o.color = v; }));
      bar.append(mini('Size', 1, 400, o, 'size', 'px'));
      if (B.tip === 'round') bar.append(mini('Hardness', 0, 100, o, 'hardness', '%'));
      bar.append(mini('Opacity', 1, 100, o, 'opacity', '%'), mini('Flow', 1, 100, o, 'flow', '%'), mini('Smoothing', 0, 100, o, 'smoothing', '%'), check('Pen pressure', o, 'pressure'));
      break;
    }
    case 'wand': {
      const o = App.opts.wand;
      const seg = el('div', { class: 'seg' });
      for (const [v, t, ic] of [['erase', 'Erase', 'eraser'], ['restore', 'Restore', 'restore']]) seg.append(el('button', { class: 'seg-btn' + (o.mode === v ? ' on' : ''), onclick: () => { o.mode = v; UI.refreshOptions(); UI.refreshProps(true); requestRender(); }, html: icon(ic, 15) + `<span>${t}</span>` }));
      bar.append(seg, mini('Tolerance', 1, 100, o, 'tolerance'), check('Connected areas only', o, 'contiguous'), hint(o.mode === 'restore' ? 'Click an erased area to bring that section back · Alt-click erases' : 'Click a color to erase it · Alt-click restores'));
      break;
    }
    case 'dropper': {
      const btn = window.EyeDropper ? textButton('Pick from screen', async () => { try { const r = await new window.EyeDropper().open(); if (r?.sRGBHex) applyPickedColor(cssColorToHex(r.sRGBHex)); } catch (_) { /* cancelled */ } }, 'btn-small', 'dropper') : null;
      bar.append(hint('Click the design to pick a color for the selected text, shape or brush.'), btn);
      break;
    }
    case 'hand': bar.append(hint('Drag to pan · pinch or ' + MOD + 'scroll to zoom · hold Space with any tool to pan')); break;
  }
};

/* ============ drawers ============ */
UI.toggleDrawer = function (id) { UI.drawer = UI.drawer === id ? null : id; UI.refreshDrawer(); };
UI.openDrawer = function (id) { UI.drawer = id; UI.refreshDrawer(); };
UI.refreshDrawer = function () {
  const d = $('#drawer');
  $$('#rail .rail-btn').forEach((b) => b.classList.toggle('on', b.dataset.tab === UI.drawer));
  d.hidden = !UI.drawer;
  d.classList.toggle('drawer-tools', UI.drawer === 'tools');
  if (!UI.drawer) return;
  if (UI.drawer === 'tools') {
    if (d.querySelector('.toolbar')) { UI.refreshDock(); return; }
    d.innerHTML = '';
    const bar = el('div', { class: 'toolbar', role: 'toolbar', 'aria-label': 'Tools', 'aria-orientation': 'vertical' });
    d.append(bar);
    UI.buildDock(bar);
    UI.refreshDock();
    return;
  }
  const dkey = UI.drawer + '|' + (UI.drawer === 'elements' ? UI.elCat || '' : '');
  const scroll = dkey === UI._drawerKey ? d.querySelector('.drawer-body')?.scrollTop || 0 : 0;
  UI._drawerKey = dkey;
  d.innerHTML = '';
  const title = RAIL.find((r) => r[0] === UI.drawer)[1];
  const head = el('div', { class: 'drawer-head' }, el('h2', {}, title), iconButton('close', 'Close panel', () => UI.toggleDrawer(UI.drawer)));
  const body = el('div', { class: 'drawer-body' });
  d.append(head, body);
  ({ design: drawerDesign, elements: drawerElements, text: drawerText, photos: drawerPhotos, ai: drawerAI, qr: drawerQR, uploads: drawerUploads, vector: drawerVector, brand: drawerBrand, projects: drawerProjects })[UI.drawer](body);
  body.scrollTop = scroll;
};
const sub = (t) => el('h3', { class: 'drawer-sub' }, t);
const note = (t) => el('p', { class: 'drawer-note' }, t);

function templateThumb(t, maxSide = 240) {
  const saveDoc = App.doc, saveLayers = App.layers;
  const ab = makeArtboard({ w: t.w, h: t.h, background: t.background });
  App.doc = { name: t.name, artboards: [ab], active: ab.id };
  App.layers = t.build();
  for (const L of App.layers) L.ab = ab.id;
  const c = renderToCanvas(1, { abId: ab.id, maxSide });
  App.doc = saveDoc; App.layers = saveLayers;
  c.className = 'tpl-canvas';
  return c;
}
async function openTemplate(t, { w, h, dpi, unit, name, abName } = {}) {
  if ((await Library.flush({ leaving: true })) === false) return;
  const { ab, layers } = buildTemplateAt(t, w, h);
  if (dpi) ab.dpi = dpi;
  if (dpi && (unit === 'in' || unit === 'ft')) ab.unit = unit;
  if (abName) ab.name = abName;
  newDocument({ name: name || t.name, artboards: [ab], layers });
  UI.hideHome();
  setTool('move');
  const slots = layers.filter((l) => l.placeholder).length;
  toast(slots ? `Opened “${t.name}”. Drop your photo onto the frame, and double-click text to change it.` : `Opened “${t.name}”. Double-click any text to change it.`, 'info', 4600);
}
function drawerDesign(body) {
  UI.renderDrawerTemplates(body);
  if (!App.doc) return;
  body.append(sub('Artboards'));
  const list = el('div', { class: 'ab-list' });
  for (const ab of App.doc.artboards) {
    const thumb = renderToCanvas(1, { abId: ab.id, maxSide: 96 });
    list.append(el('button', { class: 'ab-row' + (ab.id === App.doc.active ? ' on' : ''), onclick: () => { selectArtboard(ab); fitView('active'); UI.refreshDrawer(); } },
      el('span', { class: 'ab-thumb' }, thumb), el('span', { class: 'ab-meta' }, el('span', { class: 'ab-name' }, ab.name), el('span', { class: 'tpl-size' }, abUnit(ab) === 'px' ? `${ab.w} × ${ab.h}` : abSizeLabel(ab)))));
  }
  body.append(list, row(textButton('Add artboard', () => addArtboard(), 'btn-small', 'plus'), textButton('Duplicate', () => duplicateArtboard(), 'btn-small', 'duplicate')));
}
function shapePreview(kind, size = 56, fill = null) {
  const c = document.createElement('canvas');
  const dpr = 2; c.width = c.height = size * dpr;
  c.style.width = c.style.height = size + 'px';
  const x = c.getContext('2d');
  x.setTransform(dpr, 0, 0, dpr, size * dpr / 2, size * dpr / 2);
  const L = { shape: kind, w: kind === 'line' ? size * 0.86 : size * 0.8, h: kind === 'line' ? Math.max(2, size * 0.06) : kind === 'arrow' ? size * 0.5 : size * 0.8, radius: fill?.round ? size * 0.16 : 0, fill: fill || { type: 'solid', color: cssVar('--fg') || '#ddd' }, strokeWidth: 0, points: 5, sides: 6 };
  drawShape(x, L);
  return c;
}
function framePreview(kind, size = 50, L = null) {
  const c = document.createElement('canvas');
  const dpr = 2; c.width = c.height = size * dpr;
  c.style.width = c.style.height = size + 'px';
  const x = c.getContext('2d');
  x.setTransform(dpr, 0, 0, dpr, size * dpr / 2, size * dpr / 2);
  let w = size * 0.8, h = kind === 'arch' || kind === 'pill' ? size * 0.9 : size * 0.8;
  if (kind === 'path' && L) { const k = Math.min(w / L.w, h / L.h); w = L.w * k; h = L.h * k; }
  const rule = framePath(x, kind, kind === 'pill' ? w * 0.6 : w, h, L);
  const g = x.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
  g.addColorStop(0, BRAND.colors.light); g.addColorStop(1, BRAND.colors.secondary);
  x.fillStyle = g; x.fill(rule || 'nonzero');
  return c;
}
/* the Photos panel (Unsplash and Pixabay search) lives in stock.js */
function printResOptions(A) {
  const opts = [['0', 'Screen (96 ppi)'], ['72', '72 ppi'], ['100', '100 ppi (banners)'], ['150', '150 ppi'], ['200', '200 ppi'], ['300', '300 ppi (print)']];
  if (A?.dpi && !opts.some((o) => +o[0] === A.dpi)) opts.push([String(A.dpi), `${A.dpi} ppi`]);
  return opts;
}
function drawerVector(body) {
  const L = selectedLayer();
  body.append(sub('Image Trace'), note('Turn a photo, logo or drawing into editable vector shapes, like Illustrator’s Image Trace.'),
    textButton(L && L.type === 'image' ? `Trace “${L.name}”` : 'Select a photo to trace', () => openImageTrace(), 'btn-primary btn-block', 'trace'));
  body.append(sub('Convert'), note('Turn shapes and text into vector paths you can reshape point by point.'),
    textButton('Convert to vector', () => convertSelectionToVector(), 'btn-block', 'outline'));
  body.append(sub('Simplify & smooth'), note('Fewer anchor points and smoother curves, great after Image Trace or the Pencil.'),
    textButton('Simplify path…', () => openSimplify(), 'btn-block', 'simplify'));
  body.append(sub('Clip photos with shapes'), note(`Select a photo and a shape, vector or text on top, then Clip (${MOD}7). A shape on its own becomes an empty photo frame.`),
    textButton('Clip with shape', () => Actions.clip(), 'btn-block', 'clip'));
  body.append(sub('Pathfinder'), note('Combine two or more shapes or vectors.'));
  const pf = el('div', { class: 'pf-grid' });
  for (const [op, label] of PATHFINDER) pf.append(el('button', { class: 'pf-btn', title: label, onclick: () => pathfinder(op), html: icon(op, 22) + `<span>${label}</span>` }));
  body.append(pf);
  body.append(sub('Drawing tools'), el('div', { class: 'tool-tips' },
    tileButton('Pen (P)', 'pen', () => setTool('pen')), tileButton('Pencil (N)', 'pencil', () => setTool('pencil')), tileButton('Direct select (A)', 'direct', () => setTool('direct')), tileButton('Artboard (⇧O)', 'artboard', () => setTool('artboard'))));
  body.append(sub('Export'), textButton('Export SVG', () => UI.openExport(false, 'svg'), 'btn-block', 'svg'));
}
function drawerBrand(body) {
  const kit = brandKit();
  const save = () => { saveBrandKit(kit); UI.refreshDrawer(); UI.refreshProps(true); };
  body.append(el('div', { class: 'brand-card', html: `${logoImg('brand-card-logo')}<div><strong>Brand Kit</strong><span>Your colors and fonts appear next to every color and font control.</span></div>` }));
  body.append(sub('Colors'));
  const sw = el('div', { class: 'kit-colors' });
  kit.colors.forEach((c, i) => {
    sw.append(el('div', { class: 'kit-color' },
      el('button', { class: 'kit-swatch', style: { '--c': c }, title: `Apply ${c.toUpperCase()}`, onclick: () => applyKitColor(c) }),
      el('span', { class: 'kit-hex' }, c.toUpperCase()),
      el('button', { class: 'kit-x', title: 'Remove color', 'aria-label': 'Remove color', onclick: () => { kit.colors.splice(i, 1); save(); }, html: icon('close', 12) })));
  });
  const add = el('input', { type: 'color', class: 'color-native', value: '#0b8433', 'aria-label': 'Add brand color' });
  add.addEventListener('change', () => { if (!kit.colors.includes(add.value)) { kit.colors.push(add.value); save(); } });
  sw.append(el('label', { class: 'kit-add', title: 'Add a color' }, add, el('span', { html: icon('plus', 16) + 'Add color' })));
  body.append(sw, sub('Fonts'));
  body.append(fontPicker({ label: 'Headings', get: () => kit.heading, set: (v) => { kit.heading = v; ensureFontLoaded(v, 700); saveBrandKit(kit); UI.refreshProps(true); } }));
  body.append(fontPicker({ label: 'Body text', get: () => kit.body, set: (v) => { kit.body = v; ensureFontLoaded(v, 400); saveBrandKit(kit); UI.refreshProps(true); } }));
  body.append(row(textButton('Add heading', () => Actions.addText({ text: 'Heading', font: kit.heading, weight: Math.max(...fontInfo(kit.heading).weights) }, 0.1), 'btn-small'),
    textButton('Add body', () => Actions.addText({ text: 'Body text', font: kit.body, weight: 400 }, 0.035), 'btn-small')));
  body.append(sub('Logo'));
  if (kit.logo) {
    body.append(el('button', { class: 'kit-logo-btn', title: 'Add logo to design', onclick: async () => { if (!App.doc) return; const c = await dataURLToCanvas(kit.logo); c.__hasAlpha = true; IO.addImageLayer(c, 'Logo'); } }, el('img', { src: kit.logo, alt: 'Brand logo', class: 'kit-logo' })),
      row(textButton('Remove logo', () => { kit.logo = null; save(); }, 'btn-small')));
  } else {
    const inp = el('input', { type: 'file', accept: 'image/png,image/svg+xml,image/jpeg,image/webp', hidden: true });
    inp.addEventListener('change', async () => {
      const f = inp.files?.[0]; if (!f) return;
      const c = await blobToCanvas(f);
      const s = Math.min(1, 800 / Math.max(c.width, c.height));
      const t = newCanvas(c.width * s, c.height * s); t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
      kit.logo = t.toDataURL('image/png'); save();
    });
    body.append(inp, textButton('Upload logo', () => inp.click(), 'btn-small btn-block', 'image'));
  }
}
function drawerProjects(body) {
  body.append(...[row(textButton('Your designs', () => UI.showHome('all'), 'btn-small btn-primary', 'projects'), textButton('Open…', () => IO.openDialog(), 'btn-small', 'folder')),
    row(textButton('Save', () => IO.saveProject(), 'btn-small', 'save'), textButton('Save a copy…', () => IO.saveCopyAs(), 'btn-small')),
    App.doc ? textButton('Save as template…', () => UI.saveAsTemplate(), 'btn-small btn-block', 'design') : null,
    note('Oholio Design saves your design as you work. Find everything on the home screen under Your designs.')].filter(Boolean));
  body.append(sub('Recent designs'));
  const list = Library.recent(12).filter((d) => d.id !== App.libId);
  if (!list.length) { body.append(el('div', { class: 'empty empty-logo', html: `${logoImg('empty-mark')}<span>Your other designs show up here.</span>` })); return; }
  const g = el('div', { class: 'mini-designs' });
  for (const d of list) g.append(el('button', { class: 'mini-design', title: 'Open ' + d.name, onclick: () => Library.openDesign(d.id) },
    el('span', { class: 'md-thumb' }, d.thumbUrl ? el('img', { src: d.thumbUrl, alt: '' }) : null), el('span', { class: 'md-name' }, d.name), el('span', { class: 'tpl-size' }, timeAgo(d.updated))));
  body.append(g);
}
function applyKitColor(c) {
  const Ls = selectedLayers().filter((l) => !l.locked);
  if (!Ls.length) { App.opts.brush.color = c; App.opts.pencil.stroke = c; toast('Set as brush and pencil color. Select text or a shape to recolor it.'); UI.refreshOptions(); return; }
  for (const L of Ls) {
    if (L.type === 'text') L.color = c;
    else if (L.type === 'shape') fillSetColor(L.fill, c);
    else if (L.type === 'vector') for (const p of L.paths) { if (p.fill) p.fill = { ...p.fill, color: c }; else p.stroke = c; touchPath(p); }
  }
  commit('Brand color'); UI.syncProps(); requestRender();
}

/* ============ inspector ============ */
UI.refreshProps = function (force) {
  const Ls = selectedLayers();
  const L = Ls.length === 1 ? Ls[0] : null;
  const key = !App.doc ? 'none' : Ls.length > 1 ? 'multi|' + App.sel.join(',') + '|' + Ls.map((l) => l.locked + l.type).join() : L ? `${L.id}|${L.type}|${L.effect?.type}|${L.fill?.type}|${L.shape}|${L.locked}|${!!L.mask}|${L.frame}|${L.placeholder}|${L.fade?.type}|${L.paths?.length}|${L.paths?.[0]?.fill?.type}|${L.paths?.every?.((p) => p.noFill)}|${(L.fx || []).map((f) => f.type + f.on).join()}|${L.shadow?.on}|${L.glow?.on}|${UI.photoTab}|${UI.openFX}|${UI.textTab}|${UI.shapeTab}|${L.type === 'text' ? textShapeKind(L) + (L.pathText?.shape || '') : ''}` : 'ab|' + AB().id + '|' + AB().background + '|' + AB().dpi + '|' + abUnit(AB());
  if (!force && key === UI.propsKey) { UI.syncProps(); return; }
  UI.propsKey = key;
  const box = $('#props');
  const scroll = box.scrollTop;
  box.innerHTML = '';
  UI.bindings = UI.bindings.filter((b) => b.__opt);
  if (!App.doc) return;
  if (Ls.length > 1) buildMultiProps(box, Ls);
  else if (!L) buildArtboardProps(box);
  else {
    const kinds = { image: L.drawing ? 'Drawing' : L.frame ? 'Frame' : 'Photo', text: 'Text', shape: 'Shape', vector: L.traced ? 'Traced vector' : 'Vector' };
    box.append(el('div', { class: 'props-title' }, el('span', { class: 'props-kind' }, kinds[L.type]), el('span', { class: 'props-name' }, L.name)));
    if (L.locked) box.append(section(null, el('p', { class: 'locked-note' }, 'This layer is locked.'), textButton('Unlock', () => Actions.toggleLock([L]), 'btn-small', 'unlock')));
    else {
      if (L.type === 'text') buildTextProps(box, L);
      if (L.type === 'shape') buildShapeProps(box, L);
      if (L.type === 'image') buildImageProps(box, L);
      if (L.type === 'vector') buildVectorProps(box, L);
      if (L.type !== 'image' && !(L.type === 'text' && UI.textTab === 'effects') && !(L.type === 'shape' && UI.shapeTab === 'effects')) buildArrangeProps(box, [L]);
    }
  }
  const who = App.sel.join(',') || 'ab:' + AB().id;
  box.scrollTop = who === UI.propsWho ? scroll : 0;
  UI.propsWho = who;
  UI.refreshLayerControls();
};
function buildArtboardProps(box) {
  const A = AB();
  box.append(el('div', { class: 'props-title' }, el('span', { class: 'props-kind' }, 'Artboard'), el('span', { class: 'props-name' }, A.name)));
  const name = el('input', { class: 'text-input', value: A.name, 'aria-label': 'Artboard name' });
  name.addEventListener('change', () => { A.name = name.value.trim() || A.name; commit('Rename artboard'); UI.refreshDrawer(); requestRender(); });
  const u = abUnit(A);
  // width and height in the artboard's units (pixels, inches or feet)
  const sizeBox = (dim) => {
    const n = el('input', { type: 'number', class: 'num num-box', min: 0, 'aria-label': dim === 'w' ? 'Width' : 'Height' });
    bind(() => {
      if (document.activeElement === n) return;
      const a = AB(), un = abUnit(a);
      n.value = un === 'px' ? a[dim] : abNum(a[dim] / abUnitPx(a, un));
      n.step = un === 'px' ? '1' : un === 'in' ? '0.25' : '0.5';
    });
    n.addEventListener('change', () => resizeArtboardTo(dim, parseFloat(n.value)));
    return el('label', { class: 'numbox' }, el('span', {}, dim === 'w' ? 'W' : 'H'), n);
  };
  const units = segmented({ label: 'Units', options: [['px', 'Pixels'], ['in', 'Inches'], ['ft', 'Feet']], get: () => abUnit(AB()), set: (v) => setArtboardUnit(v), commitLabel: 'Artboard units', cls: 'seg-units' });
  const pxLine = u === 'px' ? `Prints at ${inchesLabel(A)}. PDF pages use this size.` : `${abSizeLabel(A)} at ${abDPI(A)} ppi = ${A.w.toLocaleString()} × ${A.h.toLocaleString()} px. PDF pages use this size.`;
  box.append(section('Artboard', name, units,
    el('div', { class: 'grid2' }, sizeBox('w'), sizeBox('h')),
    selectField({ label: 'Print resolution', options: printResOptions(A), get: () => String(AB().dpi || 0), set: (v) => setArtboardPPI(+v), commitLabel: 'Print resolution' }),
    el('p', { class: 'help' }, pxLine),
    textButton('Resize for another format…', () => UI.openReframe(), 'btn-block', 'resize'),
    el('div', { class: 'btn-row-text' }, textButton('Add', () => addArtboard(), 'btn-small', 'plus'), textButton('Duplicate', () => duplicateArtboard(), 'btn-small', 'duplicate'), App.doc.artboards.length > 1 ? textButton('Delete', () => deleteArtboard(), 'btn-small', 'trash') : null)));
  box.append(section('Background',
    segmented({ options: [['color', 'Color'], ['none', 'Transparent']], get: () => (AB().background ? 'color' : 'none'), set: (v) => { const a = AB(); if (v === 'color') a.background = a._lastBg || '#ffffff'; else { a._lastBg = a.background; a.background = null; } UI.refreshProps(true); }, commitLabel: 'Background' }),
    A.background ? colorField({ label: 'Color', get: () => AB().background, set: (v) => { AB().background = v; }, commitLabel: 'Background color' }) : null));
  box.append(section('Tips', el('ul', { class: 'tips' },
    el('li', {}, 'Drop photos anywhere on the window, or onto a frame.'),
    el('li', {}, 'Shift-click or drag across layers to select several, then ' + MOD + 'G to group.'),
    el('li', {}, 'Double-click a photo to crop it, a shape to edit its points.'),
    el('li', {}, textButton('Keyboard shortcuts', () => UI.openShortcuts(), 'btn-link')))));
}
/* ---- artboard sizes in pixels, inches or feet ----
   Inches and feet are the artboard's printed size: its pixels ÷ its print resolution (ppi). */
const AB_FIRST_PPI = { in: 300, ft: 100 };
/* show and type the artboard's size in another unit. Inches or feet need a print resolution: an artboard made
   for screens gets the one last used (300 ppi for inches, 100 for feet), and keeps its pixels. */
function setArtboardUnit(u) {
  const a = AB();
  if (u !== 'px' && !a.dpi) a.dpi = +store.getRaw(u === 'ft' ? 'sizePpiFt' : 'sizePpiIn', AB_FIRST_PPI[u]) || AB_FIRST_PPI[u];
  a.unit = u;
  setTimeout(() => { UI.refreshProps(true); UI.refreshDocInfo(); requestRender(); }, 0);
}
/* the most ppi a print size can have and stay quick to work on (as when a design is made in inches or feet) */
function printFitPPI(wi, hi, want) {
  const most = Math.max(10, Math.floor(Math.min(SIZE_MAX_SIDE / Math.max(wi, hi), Math.sqrt(SIZE_MAX_AREA / Math.max(1, wi * hi)))));
  return Math.min(want, most);
}
/* a new print resolution. In inches or feet, the printed size stays and the pixels (with everything on the
   artboard) scale to match. In pixels, the pixels stay and the printed size changes. */
function setArtboardPPI(ppi) {
  const a = AB(), from = abDPI(a);
  let to = ppi || 96;
  if (abUnit(a) !== 'px' && to !== from) {
    const wi = a.w / from, hi = a.h / from;
    const fit = printFitPPI(wi, hi, to);
    if (fit < to) { toast(`At ${abSizeLabel(a)} the most is ${fit} ppi, so it uses that.`, 'info', 5200); to = fit; }
    const k = to / from;
    reframe(Math.max(16, Math.round(a.w * k)), Math.max(16, Math.round(a.h * k)), true);
  }
  if (ppi || to !== 96) a.dpi = to; else delete a.dpi;
  UI.refreshDocInfo();
}
/* the width or height typed in the artboard's units. What's on it stays centered, as before. A print size too
   big for its resolution gets a lower one, so the artboard stays quick to work on. */
function resizeArtboardTo(dim, v) {
  const a = AB(), u = abUnit(a);
  if (!(v > 0)) { UI.syncProps(); return; }
  if (u === 'px') {
    const px = clamp(Math.round(v), 16, SIZE_MAX_SIDE);
    reframe(dim === 'w' ? px : a.w, dim === 'h' ? px : a.h, false);
  } else {
    const per = ABUNIT_INCHES[u], d = abDPI(a);
    const wi = dim === 'w' ? v * per : a.w / d, hi = dim === 'h' ? v * per : a.h / d;
    const fit = printFitPPI(wi, hi, d);
    if (fit < d) {
      const k = fit / d;
      reframe(Math.max(16, Math.round(a.w * k)), Math.max(16, Math.round(a.h * k)), true);
      a.dpi = fit;
      toast(`At this size Oholio Design uses ${fit} ppi instead of ${d}, so it stays quick. ` + (fit >= 150 ? 'It still prints sharp.' : 'That’s plenty for a banner or sign seen from a few feet away.'), 'info', 6500);
    }
    const k = abDPI(a);
    reframe(Math.max(16, Math.round(wi * k)), Math.max(16, Math.round(hi * k)), false);
  }
  commit('Artboard size');
  requestRender(); UI.refreshProps(true); UI.refreshDocInfo();
}
function buildMultiProps(box, Ls) {
  const g = selectionGroup();
  box.append(el('div', { class: 'props-title' }, el('span', { class: 'props-kind' }, g ? 'Group' : `${Ls.length} layers`), el('span', { class: 'props-name' }, g ? App.groups[g].name : 'selected')));
  if (g) {
    const name = el('input', { class: 'text-input', value: App.groups[g].name, 'aria-label': 'Group name' });
    name.addEventListener('change', () => { App.groups[g].name = name.value.trim() || App.groups[g].name; commit('Rename group'); UI.refreshLayers(); });
    box.append(section('Group', name, row(textButton('Ungroup', () => Actions.ungroup(), 'btn-small', 'ungroup'))));
  } else box.append(section('Group', row(textButton('Group layers', () => Actions.group(), 'btn-small btn-primary', 'group'), el('span', { class: 'help' }, MOD + 'G'))));
  if (Ls.some((l) => ['vector', 'shape', 'text'].includes(l.type))) { const cs = paintColorsSection(Ls); if (cs) box.append(cs); }
  const clipOK = Ls.length === 2 && Ls.some((l) => l.type === 'image' && !l.drawing) && Ls.some((l) => ['shape', 'vector', 'text'].includes(l.type));
  if (clipOK) box.append(section('Clip', textButton('Clip photo with shape', () => Actions.clip(), 'btn-primary btn-block', 'clip'), el('p', { class: 'help' }, `The shape becomes the photo’s frame (${MOD}7). Release it any time from the photo’s Frame section.`)));
  const pathOK = Ls.length === 2 && Ls.some((l) => l.type === 'text') && Ls.some((l) => l.type === 'vector' || l.type === 'shape');
  if (pathOK) box.append(section('Text on a path', textButton('Put text on path', () => Actions.textOnPath(), 'btn-primary btn-block', 'textPath'), el('p', { class: 'help' }, 'The words follow the line, and the line itself becomes their path.')));
  if (Ls.some((l) => l.type === 'text')) box.append(section('Outlines', textButton('Create outlines', () => createOutlinesFor(Ls), 'btn-block', 'outline'), el('p', { class: 'help' }, 'Turns the selected text into vector shapes that look exactly the same.')));
  if (Ls.every((l) => l.type === 'shape' || l.type === 'vector')) {
    const pf = el('div', { class: 'pf-grid' });
    for (const [op, label] of PATHFINDER) pf.append(el('button', { class: 'pf-btn', title: label, onclick: () => pathfinder(op), html: icon(op, 20) + `<span>${label}</span>` }));
    box.append(section('Pathfinder', pf));
  }
  const allOp = el('input', { type: 'range', class: 'range', min: 0, max: 100, value: Math.round(Ls[0].opacity * 100), 'aria-label': 'Opacity' });
  setRangeFill(allOp);
  allOp.addEventListener('input', () => { for (const L of Ls) L.opacity = allOp.value / 100; setRangeFill(allOp); requestRender(); });
  allOp.addEventListener('change', () => commit('Opacity'));
  box.append(section('Opacity', allOp));
  buildArrangeProps(box, Ls);
}
function buildArrangeProps(box, Ls) {
  const single = Ls.length === 1 ? Ls[0] : null;
  const kids = [];
  if (single) {
    const L = single;
    kids.push(el('div', { class: 'grid2' },
      numBox({ label: 'X', get: () => L.cx - L.w / 2 - abOf(L).x, set: (v) => { L.cx = v + L.w / 2 + abOf(L).x; }, commitLabel: 'Position' }),
      numBox({ label: 'Y', get: () => L.cy - L.h / 2 - abOf(L).y, set: (v) => { L.cy = v + L.h / 2 + abOf(L).y; }, commitLabel: 'Position' }),
      numBox({ label: 'W', min: 1, get: () => L.w, set: (v) => setLayerSize(L, v, null), commitLabel: 'Size' }),
      L.type !== 'text' ? numBox({ label: 'H', min: 1, get: () => L.h, set: (v) => setLayerSize(L, null, v), commitLabel: 'Size' }) : null,
      numBox({ label: '°', get: () => L.rot, set: (v) => { L.rot = ((v % 360) + 540) % 360 - 180; }, commitLabel: 'Rotate' })));
  }
  if (Ls.length > 1 && !selectionGroup()) kids.push(segmented({ options: [['page', 'To artboard'], ['selection', 'To selection']], get: () => UI.alignTo, set: (v) => { UI.alignTo = v; }, commitLabel: 'Align target' }));
  kids.push(el('div', { class: 'btn-row' },
    iconButton('alignL', 'Align left', () => Actions.align('left')), iconButton('alignCH', 'Center horizontally', () => Actions.align('hcenter')), iconButton('alignR', 'Align right', () => Actions.align('right')),
    iconButton('alignT', 'Align top', () => Actions.align('top')), iconButton('alignCV', 'Center vertically', () => Actions.align('vcenter')), iconButton('alignB', 'Align bottom', () => Actions.align('bottom'))));
  if (Ls.length > 2) kids.push(el('div', { class: 'btn-row' }, iconButton('distH', 'Distribute horizontally', () => Actions.distribute('h')), iconButton('distV', 'Distribute vertically', () => Actions.distribute('v'))));
  kids.push(el('div', { class: 'btn-row' },
    iconButton('flipH', 'Flip horizontal', () => Actions.flip('x')), iconButton('flipV', 'Flip vertical', () => Actions.flip('y')),
    iconButton('front', 'Bring to front', () => Actions.arrange('front')), iconButton('back', 'Send to back', () => Actions.arrange('back')),
    iconButton('duplicate', 'Duplicate', () => Actions.duplicate()), iconButton('lock', 'Lock', () => Actions.toggleLock())));
  box.append(section('Arrange', ...kids));
}
function setLayerSize(L, w, h) {
  if (L.type === 'text') { if (w) { const k = Math.max(4, L.size * (w / L.w)) / L.size; L.size *= k; if (L.pathText?.pts) L.pathText.pts = L.pathText.pts.map(([x, y]) => [x * k, y * k]); measureTextLayer(L); } return; }
  const lock = L.type === 'image' && !L.frame;
  const c0 = L.crop ? { ...L.crop } : null, w0 = L.w, h0 = L.h;
  if (w != null) { if (lock) L.h *= w / L.w; L.w = w; }
  if (h != null) { if (lock) L.w *= h / L.h; L.h = h; }
  if (L.type === 'image' && L.frame && L.crop) {
    // typed sizes keep the photo's zoom in the frame (and its center)
    if (L.placeholder) coverCrop(L);
    else { const z0 = Math.min(L.src.width, L.src.height * w0 / h0) / c0.w; setFrameZoom(L, z0, { x: c0.x + c0.w / 2, y: c0.y + c0.h / 2 }); }
  }
}

function fxPreview(type, L) {
  const c = document.createElement('canvas');
  const dpr = 2; c.width = 64 * dpr; c.height = 40 * dpr;
  const x = c.getContext('2d');
  const P = { ...L, text: 'Ag', size: 26, curve: 0, warp: null, pathText: null, _layout: null, tracking: 0, lineHeight: 1, upper: false, align: 'center', effect: effectDefaults(type), color: cssVar('--fg') || '#222' };
  if (type === 'splice' || type === 'background') P.effect.color = BRAND.colors.primary;
  if (type === 'outline') P.effect.color = BRAND.colors.secondary;
  if (type === 'echo') P.effect.color = '';
  if (type === 'background') P.color = '#ffffff';
  measureTextLayer(P);
  x.setTransform(dpr, 0, 0, dpr, c.width / 2, c.height / 2 + 1);
  drawText(x, P);
  return c;
}
function fillControls(f, commitLabel, w, refresh, onNone, L = null) {
  const grad = f.type === 'linear' || f.type === 'radial';
  const kids = [segmented({ cls: 'seg-fill', options: [['solid', 'Solid'], ['linear', 'Linear'], ['radial', 'Radial'], ['points', 'Points'], ['none', 'None']], get: () => f.type, set: (v) => {
    const was = f.type;
    f.type = v;
    if (v === 'none') onNone?.();
    if (v === 'solid' && f.color === 'transparent') f.color = f.color2 !== 'transparent' ? f.color2 : '#0b8433';
    // Points: start with four points and put them right on the shape to click and change
    if (v === 'points' && was !== 'points') { if (L) gpStart(L, true); else if (!f.points?.length) gpSeed(f); }
    if (v !== 'points' && L && GP.id === L.id) GP.on = false;
    if (L?.type === 'vector') touchFill(L);
    refresh();
  }, commitLabel: commitLabel || 'Fill' })];
  if (f.type === 'points') return kids.concat(gradientPointsControls(f, L, commitLabel, w));
  if (f.type === 'none') kids.push(el('p', { class: 'help' }, 'The inside is transparent. Set the border or stroke below to keep the outline visible.'));
  if (grad) kids.push(...gradientEditor(f, commitLabel, w, L));
  else if (f.type !== 'none') kids.push(colorField({ label: 'Color', get: () => f.color, set: (v) => { f.color = v; w?.(); }, commitLabel }));
  if (grad && !(Array.isArray(f.stops) && f.stops.length >= 2)) kids.push(slider({ label: 'Transition point', min: 2, max: 98, get: () => f.mid ?? 50, set: (v) => { f.mid = v; w?.(); }, suffix: '%', commitLabel }));
  if (f.type === 'linear') kids.push(slider({ label: 'Angle', min: 0, max: 360, get: () => f.angle, set: (v) => { f.angle = v; w?.(); }, suffix: '°', commitLabel }));
  if (f.type === 'radial') {
    const c = () => (Array.isArray(f.center) ? f.center : [0.5, 0.5]);
    kids.push(slider({ label: 'Center across', min: 0, max: 100, get: () => Math.round(c()[0] * 100), set: (v) => { f.center = [v / 100, c()[1]]; w?.(); }, suffix: '%', commitLabel }));
    kids.push(slider({ label: 'Center down', min: 0, max: 100, get: () => Math.round(c()[1] * 100), set: (v) => { f.center = [c()[0], v / 100]; w?.(); }, suffix: '%', commitLabel }));
    kids.push(slider({ label: 'Size', min: 10, max: 300, hardMax: 2000, get: () => Math.round((f.radius > 0 ? f.radius : 1) * 100), set: (v) => { f.radius = Math.max(0.01, v / 100); w?.(); }, suffix: '%', commitLabel }));
  }
  if (grad) kids.push(el('p', { class: 'help' }, 'Click the bar to add a color, drag a color to move it, and click one to change it. Lower a color’s opacity to fade into what’s behind.'));
  return kids;
}
/* The gradient bar: each color of the gradient is a stop under the bar. Click the bar to add a color, drag a stop
   to move it, click a stop to change its color, opacity and location below. */
const GRAD_SEL = new WeakMap();
/* the stops the bar shows: a plain two-color gradient shows two, one with its meeting point moved shows three */
function gradEditStops(f) {
  if (Array.isArray(f.stops) && f.stops.length >= 2) return f.stops;
  const s = gradientStops(f);
  const plain = Math.abs(s[1].at - 0.5) < 0.005 && Math.abs(s[1].alpha - (s[0].alpha + s[2].alpha) / 2) < 0.01;
  return (plain ? [s[0], s[2]] : s).map((q) => ({ at: q.at, color: q.hex, alpha: q.alpha }));
}
/* make the gradient's stops its own (the first time one is edited), keeping its two end colors in step */
function gradOwnStops(f) { if (!(Array.isArray(f.stops) && f.stops.length >= 2)) { f.stops = gradEditStops(f).map((q) => ({ ...q })); delete f.mid; } return f.stops; }
function gradSyncEnds(f) {
  const s = [...f.stops].sort((a, b) => a.at - b.at), a = s[0], b = s[s.length - 1];
  f.color = (a.alpha ?? 1) <= 0 ? 'transparent' : a.color;
  f.color2 = (b.alpha ?? 1) <= 0 ? 'transparent' : b.color;
}
function gradientEditor(f, commitLabel, w, L) {
  const label = commitLabel || 'Gradient';
  const changed = () => { gradSyncEnds(f); if (L?.type === 'vector') touchFill(L); w?.(); requestRender(); };
  const bar = el('div', { class: 'grad-bar grad-bar-edit', title: 'Click to add a color' });
  const track = el('div', { class: 'grad-stops' });
  const wrap = el('div', { class: 'grad-edit' }, bar, track);
  const pos = (e) => { const r = bar.getBoundingClientRect(); return clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1); };
  const drawBar = () => {
    const s = gradientStops(f);
    bar.style.setProperty('--g', `linear-gradient(90deg, ${s.map((q) => `${q.css} ${(q.at * 100).toFixed(2)}%`).join(', ')})`);
  };
  const draw = () => {
    drawBar();
    const stops = gradEditStops(f), sel = clamp(GRAD_SEL.get(f) ?? 0, 0, stops.length - 1);
    // while a stop is being dragged, the handles stay put (replacing them would drop the drag)
    if (track.dataset.drag) { [...track.children].forEach((b, i) => { if (stops[i]) b.style.left = `${stops[i].at * 100}%`; }); return; }
    track.replaceChildren(...stops.map((q, i) => {
      const b = el('button', { class: 'grad-stop' + (i === sel ? ' on' : ''), type: 'button', title: `Color ${i + 1} at ${Math.round(q.at * 100)}%`, 'aria-label': `Gradient color ${i + 1}, ${Math.round(q.at * 100)} percent`,
        style: { left: `${q.at * 100}%`, '--c': rgba(q.color === 'transparent' ? '#ffffff' : q.color, q.color === 'transparent' ? 0 : q.alpha ?? 1) } });
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation();
        const own = gradOwnStops(f), stop = own[i];
        GRAD_SEL.set(f, i);
        let moved = false;
        track.dataset.drag = '1';
        try { b.setPointerCapture(e.pointerId); } catch (_) { /* not capturable */ }
        const move = (ev) => { moved = true; stop.at = Math.round(pos(ev) * 1000) / 1000; changed(); b.style.left = `${stop.at * 100}%`; drawBar(); };
        const up = () => { b.removeEventListener('pointermove', move); b.removeEventListener('pointerup', up); b.removeEventListener('pointercancel', up); delete track.dataset.drag; if (moved) commit(label); UI.refreshProps(true); };
        b.addEventListener('pointermove', move); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
      });
      b.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); const own = gradOwnStops(f); own[i].at = clamp(own[i].at + (e.key === 'ArrowLeft' ? -0.01 : 0.01) * (e.shiftKey ? 10 : 1), 0, 1); changed(); commit(label); draw(); track.children[i]?.focus(); }
        else if ((e.key === 'Delete' || e.key === 'Backspace') && stops.length > 2) { e.preventDefault(); gradOwnStops(f).splice(i, 1); GRAD_SEL.set(f, Math.max(0, i - 1)); changed(); commit(label); UI.refreshProps(true); }
      });
      return b;
    }));
  };
  bar.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const at = Math.round(pos(e) * 1000) / 1000, c = gradientColorAt(f, at), own = gradOwnStops(f);
    own.push({ at, color: c.hex, alpha: Math.round(c.alpha * 1000) / 1000 });
    GRAD_SEL.set(f, own.length - 1);
    changed(); commit(label); UI.refreshProps(true);
  });
  bind(draw);
  const stops = gradEditStops(f), i = clamp(GRAD_SEL.get(f) ?? 0, 0, stops.length - 1);
  const cur = () => gradEditStops(f)[clamp(GRAD_SEL.get(f) ?? 0, 0, gradEditStops(f).length - 1)];
  const edit = (fn) => { const own = gradOwnStops(f); fn(own[clamp(GRAD_SEL.get(f) ?? 0, 0, own.length - 1)]); changed(); };
  const out = [wrap,
    colorField({ label: `Color ${i + 1}`, allowTransparent: true, get: () => { const q = cur(); return (q.alpha ?? 1) <= 0 ? 'transparent' : q.color; }, set: (v) => edit((q) => { if (v === 'transparent') q.alpha = 0; else { q.color = v; if ((q.alpha ?? 1) <= 0) q.alpha = 1; } }), commitLabel: label }),
    slider({ label: 'Opacity', min: 0, max: 100, get: () => Math.round((cur().alpha ?? 1) * 100), set: (v) => edit((q) => { q.alpha = v / 100; }), suffix: '%', commitLabel: label }),
    slider({ label: 'Location', min: 0, max: 100, get: () => Math.round(cur().at * 100), set: (v) => edit((q) => { q.at = v / 100; }), suffix: '%', commitLabel: label }),
    el('div', { class: 'btn-row-text' },
      stops.length > 2 ? textButton('Remove this color', () => { const own = gradOwnStops(f); own.splice(clamp(GRAD_SEL.get(f) ?? 0, 0, own.length - 1), 1); GRAD_SEL.set(f, 0); changed(); commit(label); UI.refreshProps(true); }, 'btn-small', 'trash') : null,
      textButton('Reverse', () => { for (const q of gradOwnStops(f)) q.at = Math.round((1 - q.at) * 1000) / 1000; changed(); commit(label); UI.refreshProps(true); }, 'btn-small', 'flipH')),
  ];
  return out;
}
UI.shapeTab = store.get('shapeTab', 'design');
const SHAPE_TABS = [['design', 'Design', 'design'], ['effects', 'Effects', 'fx']];
function buildShapeProps(box, L) {
  const tabs = el('div', { class: 'ptabs', role: 'tablist', 'aria-label': 'Shape settings' });
  for (const [id, label, ic] of SHAPE_TABS) {
    tabs.append(el('button', { class: 'ptab' + (UI.shapeTab === id ? ' on' : ''), role: 'tab', 'aria-selected': String(UI.shapeTab === id), onclick: () => { UI.shapeTab = id; store.set('shapeTab', id); UI.refreshProps(true); $('#props').scrollTop = 0; }, html: icon(ic, 16) + `<span>${label}</span>` }));
  }
  box.append(el('div', { class: 'ptabs-wrap' }, tabs));
  if (UI.shapeTab === 'effects') { buildPhotoEffect(box, L); return; }
  box.append(section('Shape',
    selectField({ label: 'Type', options: SHAPE_KINDS, get: () => L.shape, set: (v) => { L.shape = v; L.name = (SHAPE_KINDS.find((k) => k[0] === v) || ['', 'Shape'])[1]; } }),
    L.shape === 'rect' ? slider({ label: 'Corner radius', min: 0, max: Math.round(Math.min(L.w, L.h) / 2), hardMax: 5000, get: () => L.radius, set: (v) => { L.radius = v; } }) : null,
    L.shape === 'star' ? slider({ label: 'Points', min: 3, max: 24, get: () => L.points || 5, set: (v) => { L.points = v; } }) : null,
    L.shape === 'polygon' ? slider({ label: 'Sides', min: 3, max: 24, get: () => L.sides || 6, set: (v) => { L.sides = v; } }) : null,
    el('div', { class: 'btn-row-text' }, textButton('Convert to vector path', () => convertSelectionToVector(), 'btn-small', 'outline'), textButton('Make photo frame', () => Actions.clip(), 'btn-small', 'frame'))));
  box.append(section('Fill', ...fillControls(L.fill, 'Fill', null, () => UI.refreshProps(true), () => { if (ensureVisibleStroke(L, Math.min(L.w, L.h), L.fill.color === '#ffffff' ? '#14173a' : L.fill.color)) toast('No fill. Oholio Design added a border so the shape stays visible.'); }, L)));
  box.append(section('Border',
    slider({ label: 'Width', min: 0, max: 80, hardMax: 1000, get: () => L.strokeWidth, set: (v) => { L.strokeWidth = v; }, suffix: 'px', commitLabel: 'Border' }),
    colorField({ label: 'Color', get: () => L.stroke, set: (v) => { L.stroke = v; }, commitLabel: 'Border' })));
  box.append(section(null, el('p', { class: 'help' }, 'Blur, grain, halftone, shadow, glow, blend and fade are in the Effects tab.')));
}
function buildVectorProps(box, L) {
  const sc = Math.sqrt((L.w / L.vw) * (L.h / L.vh));
  const touchAll = () => L.paths.forEach(touchPath);
  if (L.paths.length === 1 && !L.traced) {
    const p = L.paths[0];
    if (!p.fill) p.fill = { type: 'none', color: BRAND.colors.accent, color2: BRAND.colors.primary, angle: 90 };
    if (p.noFill) { p.noFill = false; p.fill.type = 'none'; }
    box.append(section('Fill', ...fillControls(p.fill, 'Fill', touchAll, () => UI.refreshProps(true), () => { const t = { stroke: p.stroke, strokeWidth: (p.strokeWidth || 0) * sc }; if (ensureVisibleStroke(t, Math.min(L.w, L.h), p.fill.color === '#ffffff' ? '#14173a' : p.fill.color)) { p.stroke = t.stroke; p.strokeWidth = t.strokeWidth / sc; p.seam = false; touchAll(); toast('No fill. Oholio Design added a stroke so the path stays visible.'); } }, L)));
    box.append(section('Stroke',
      slider({ label: 'Width', min: 0, max: 60, hardMax: 2000, get: () => (p.stroke ? (p.strokeWidth || 0) * sc : 0), set: (v) => { p.strokeWidth = v / sc; if (!p.stroke && v > 0) p.stroke = '#14173a'; p.seam = false; }, suffix: 'px', commitLabel: 'Stroke' }),
      colorField({ label: 'Color', get: () => p.stroke || '#14173a', set: (v) => { p.stroke = v; p.seam = false; if (!p.strokeWidth) p.strokeWidth = 2 / sc; }, commitLabel: 'Stroke' }),
      segmented({ label: 'Ends', options: [['round', 'Round'], ['butt', 'Flat'], ['square', 'Square']], get: () => p.cap || 'round', set: (v) => { p.cap = v; }, commitLabel: 'Stroke ends' }),
      segmented({ label: 'Style', options: [[0, 'Solid'], [2, 'Dashed'], [0.01, 'Dotted']], get: () => p.dash || 0, set: (v) => { p.dash = v; if (v === 0.01) p.cap = 'round'; }, commitLabel: 'Stroke style' })));
  } else box.append(paintColorsSection([L], { fillToggle: true }));
  box.append(section('Vector', el('div', { class: 'cut-grid' },
    textButton('Edit points', () => { setTool('direct'); App.direct = { id: L.id, nodes: [] }; requestRender(); }, '', 'direct'),
    textButton('Simplify…', () => openSimplify(L), '', 'simplify'),
    textButton('Make photo frame', () => { setSelection([L.id], { expand: false }); Actions.clip(); }, '', 'frame'),
    L.paths.length > 1 ? textButton('Split colors', () => splitVectorColors(L), '', 'split') : null,
    textButton('Convert to pixels', () => Actions.rasterize(L), '', 'image'),
    textButton('Export SVG', () => UI.openExport(false, 'svg'), '', 'svg'))));
  buildBlendSection(box, L);
}
/* Colors: every fill color and every outline color of the selection is a swatch (an outline shows as a ring).
   Click one, then change it with the picker, a hex code or a Brand Kit color: every part painted that color
   changes with it, fills and outlines separately. Double-click a swatch to go straight to the picker. */
function paintColorsSection(Ls, { fillToggle = false } = {}) {
  const pal = paintPalette(Ls);
  const vecs = Ls.filter((l) => l.type === 'vector' && !l.locked);
  if (!pal.fills.length && !pal.strokes.length && !vecs.length) return null;
  const swatches = [];
  let pick = null, targets = null;
  const kindName = (k) => (k === 'fill' ? 'Fill' : 'Outline');
  const field = colorField({
    label: 'Fill color',
    get: () => pick?.color || '#000000',
    set: (v) => {
      if (!pick) return;
      if (!targets) targets = paintTargets(Ls, pick.kind, pick.color);
      for (const t of targets) t(v);
      pick.color = v;
      pick.el.style.setProperty('--c', v);
      pick.el.title = v.toUpperCase();
      UI.paintPick = { kind: pick.kind, color: v };
    },
    commitLabel: 'Recolor',
  });
  const fieldLabel = field.querySelector('.ctl-top label');
  const choose = (sw) => {
    pick = sw; targets = null;
    UI.paintPick = { kind: sw.kind, color: sw.color };
    for (const o of swatches) { o.el.classList.toggle('on', o === sw); o.el.setAttribute('aria-pressed', String(o === sw)); }
    fieldLabel.textContent = kindName(sw.kind) + ' color';
    UI.syncProps();
  };
  const row = (kind, colors) => {
    const wrap = el('div', { class: 'recolor', role: 'group', 'aria-label': kindName(kind) + ' colors' });
    for (const c of colors) {
      const sw = { kind, color: c };
      sw.el = el('button', { type: 'button', class: 'recolor-swatch' + (kind === 'stroke' ? ' is-outline' : ''), style: { '--c': c }, title: c.toUpperCase(), 'aria-label': `${kindName(kind)} color ${c.toUpperCase()}`, 'aria-pressed': 'false', onclick: () => choose(sw) });
      sw.el.addEventListener('dblclick', () => { choose(sw); field.querySelector('input[type=color]')?.click(); });
      swatches.push(sw);
      wrap.append(sw.el);
    }
    return wrap;
  };
  const head = (t, n) => el('div', { class: 'ctl-top' }, el('label', {}, t), n ? el('span', { class: 'opt-val' }, String(n)) : null);
  const kids = [];
  if (pal.fills.length) kids.push(el('div', { class: 'ctl' }, head('Fill', pal.fills.length), row('fill', pal.fills)));
  if (pal.strokes.length) kids.push(el('div', { class: 'ctl' }, head('Outline', pal.strokes.length), row('stroke', pal.strokes)));
  else if (vecs.length) kids.push(el('div', { class: 'ctl' }, head('Outline'), el('p', { class: 'help' }, 'No outlines yet. Drag Outline width to add them.')));
  if (swatches.length) {
    kids.push(field, el('p', { class: 'help' }, 'Click a color, then change it. Every part painted that color changes with it.'));
    const was = UI.paintPick;
    choose(swatches.find((o) => was && o.kind === was.kind && o.color === String(was.color).toLowerCase()) || swatches[0]);
  }
  if (vecs.length) kids.push(outlineWidthSlider(vecs));
  if (fillToggle && vecs.length === 1) {
    const L = vecs[0];
    kids.push(segmented({ label: 'Fill', options: [['on', 'Filled'], ['off', 'No fill']], get: () => (L.paths.some(pathHasFill) ? 'on' : 'off'), set: (v) => { setVectorFillOff(L, v === 'off'); UI.refreshProps(true); }, commitLabel: 'Fill' }));
  }
  if (pal.fills.length) {
    kids.push(textButton('Recolor with Brand Kit', () => {
      const kit = brandKit().colors;
      if (!kit.length) return;
      // every color's places first, so one change never catches another
      const plan = pal.fills.map((c, i) => [paintTargets(Ls, 'fill', c), kit[i % kit.length]]);
      for (const [ts, v] of plan) for (const t of ts) t(v);
      commit('Recolor'); UI.refreshProps(true); requestRender();
    }, 'btn-small', 'brand'));
  }
  return section('Colors', ...kids);
}
/* how thick the outlines are: ones there already keep their proportions; with none, every shape gets one */
function outlineWidthSlider(vecs) {
  const scOf = (L) => Math.sqrt((L.w / L.vw) * (L.h / L.vh)) || 1;
  const stroked = [];
  for (const L of vecs) for (const p of L.paths) if (!p.hidden && p.stroke && !p.seam && p.strokeWidth > 0) stroked.push({ L, p, w: p.strokeWidth * scOf(L) });
  const ref = stroked.reduce((m, o) => Math.max(m, o.w), 0);
  let added = false;
  const ctl = slider({
    label: 'Outline width', min: 0, max: 40, hardMax: 1000, suffix: 'px', commitLabel: 'Outline',
    get: () => {
      if (stroked.length) return stroked.reduce((m, o) => Math.max(m, o.p.strokeWidth * scOf(o.L)), 0);
      for (const L of vecs) { const p = L.paths.find((q) => q.stroke && !q.seam && q.strokeWidth > 0); if (p) return p.strokeWidth * scOf(L); }
      return 0;
    },
    set: (v) => {
      if (stroked.length && ref > 0) { for (const o of stroked) { o.p.strokeWidth = (o.w * v) / ref / scOf(o.L); touchPath(o.p); } return; }
      for (const L of vecs) {
        const sc = scOf(L);
        for (const p of L.paths) {
          if (p.hidden) continue;
          if (!p.stroke || p.seam) p.stroke = p.fill?.type === 'solid' ? p.fill.color : '#14173a';
          p.seam = false; p.strokeWidth = v / sc; touchPath(p);
        }
      }
      added = v > 0;
    },
  });
  // outlines just added: show their colors
  for (const i of ctl.querySelectorAll('input')) i.addEventListener('change', () => { if (added) { added = false; setTimeout(() => UI.refreshProps(true), 0); } });
  return ctl;
}
function buildBlendSection(box, L, title = 'Blend') {
  box.append(section(title,
    selectField({ label: 'Blend mode', options: BLEND_MODES, get: () => L.blend, set: (v) => { L.blend = v; }, commitLabel: 'Blend mode' }),
    slider({ label: 'Opacity', min: 0, max: 100, get: () => Math.round(L.opacity * 100), set: (v) => { L.opacity = v / 100; }, suffix: '%', commitLabel: 'Opacity' })));
}
function lookSource(L) {
  const key = `${L.src.__v}|${L.mask?.__v || 0}|${JSON.stringify(L.crop)}`;
  if (L._lookSrc && L._lookSrcKey === key) return L._lookSrc;
  const c0 = imgCrop(L);
  const s = 72 / Math.max(c0.w, c0.h);
  const c = newCanvas(Math.max(1, Math.round(c0.w * s)), Math.max(1, Math.round(c0.h * s)));
  const x = c.getContext('2d');
  x.drawImage(L.src, c0.x, c0.y, c0.w, c0.h, 0, 0, c.width, c.height);
  if (L.mask) { x.globalCompositeOperation = 'destination-in'; x.drawImage(L.mask, c0.x, c0.y, c0.w, c0.h, 0, 0, c.width, c.height); }
  L._lookSrc = c; L._lookSrcKey = key;
  return c;
}
function lookThumb(L, look) {
  const small = lookSource(L);
  const out = imageRender({ src: small, mask: null, adj: { ...ADJ_DEFAULTS, ...look.adj }, crop: null, fade: null, _live: null });
  const c = document.createElement('canvas'); c.width = small.width; c.height = small.height;
  c.getContext('2d').drawImage(out, 0, 0);
  return c;
}
/* ============ layers panel ============ */
UI.refreshLayerControls = function () {
  const box = $('#layerControls');
  const Ls = selectedLayers();
  const L = Ls[0];
  box.innerHTML = '';
  const sel = el('select', { class: 'select select-small', 'aria-label': 'Blend mode', disabled: !L || Ls.some((l) => l.locked) });
  for (const [v, t] of BLEND_MODES) sel.append(el('option', { value: v }, t));
  sel.value = L ? L.blend : 'source-over';
  sel.addEventListener('change', () => { for (const l of Ls) l.blend = sel.value; commit('Blend mode'); requestRender(); UI.syncProps(); });
  const r = el('input', { type: 'range', class: 'range range-mini', min: 0, max: 100, value: L ? Math.round(L.opacity * 100) : 100, disabled: !L || Ls.some((l) => l.locked), 'aria-label': 'Layer opacity' });
  const v = el('span', { class: 'opt-val' }, (L ? Math.round(L.opacity * 100) : 100) + '%');
  setRangeFill(r);
  r.addEventListener('input', () => { for (const l of Ls) l.opacity = r.value / 100; v.textContent = r.value + '%'; setRangeFill(r); requestRender(); });
  r.addEventListener('change', () => { commit('Opacity'); UI.syncProps(); });
  box.append(sel, el('label', { class: 'opt' }, el('span', {}, 'Opacity'), r, v));
};
const _thumbs = new Map();
function thumbSig(L) { return JSON.stringify(L, (k, v) => (k.startsWith('_') ? undefined : v instanceof HTMLCanvasElement ? v.__v : v)) + _fontEpoch; }
function layerThumb(L) {
  const sig = thumbSig(L);
  const hit = _thumbs.get(L.id);
  if (hit && hit.sig === sig) return hit.canvas;
  const c = document.createElement('canvas');
  const size = 34, dpr = 2;
  c.width = c.height = size * dpr;
  const x = c.getContext('2d');
  try {
    const r = renderToCanvas(1, { layerId: L.id, maxSide: size * dpr });
    const s = Math.min(1, (size * dpr) / Math.max(r.width, r.height));
    x.drawImage(r, (c.width - r.width * s) / 2, (c.height - r.height * s) / 2, r.width * s, r.height * s);
  } catch (_) { /* empty layer */ }
  _thumbs.set(L.id, { sig, canvas: c });
  if (_thumbs.size > 400) _thumbs.clear();
  return c;
}
function layerRow(L, inGroup) {
  const name = el('span', { class: 'lname', title: 'Double-click to rename' }, L.name);
  const eye = el('button', { class: 'lbtn', title: L.visible ? 'Hide' : 'Show', 'aria-label': L.visible ? 'Hide layer' : 'Show layer', html: icon(L.visible ? 'eye' : 'eyeOff', 15), onclick: (e) => { e.stopPropagation(); Actions.toggleVisible([L]); } });
  const lock = el('button', { class: 'lbtn' + (L.locked ? ' on' : ''), title: L.locked ? 'Unlock' : 'Lock', 'aria-label': L.locked ? 'Unlock layer' : 'Lock layer', html: icon(L.locked ? 'lock' : 'unlock', 15), onclick: (e) => { e.stopPropagation(); Actions.toggleLock([L]); } });
  const badge = L.type === 'text' ? el('span', { class: 'lkind', title: 'Text' }, 'T')
    : L.type === 'vector' ? el('span', { class: 'lkind', title: 'Vector', html: icon('vector', 10) })
    : L.frame ? el('span', { class: 'lkind', title: 'Frame', html: icon('frame', 10) })
    : L.mask ? el('span', { class: 'lkind', title: 'Has cutout', html: icon('scissors', 10) }) : null;
  const li = el('li', { class: 'layer-row' + (isSelected(L.id) ? ' sel' : '') + (L.visible ? '' : ' hidden-layer') + (inGroup ? ' in-group' : ''), draggable: 'true', 'data-id': L.id },
    el('span', { class: 'lthumb' }, layerThumb(L)), el('span', { class: 'lmeta' }, name, badge), eye, lock);
  li.addEventListener('click', (e) => {
    if (e.shiftKey || e.metaKey || e.ctrlKey) App.sel = isSelected(L.id) ? App.sel.filter((i) => i !== L.id) : [...App.sel, L.id];
    else setSelection([L.id], { expand: false });
    UI.selectionChanged();
  });
  li.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!isSelected(L.id)) setSelection([L.id], { expand: false }); UI.selectionChanged(); UI.showContextMenu(e.clientX, e.clientY, L); });
  name.addEventListener('dblclick', (e) => { e.stopPropagation(); renameInline(name, L.name, (v) => { L.name = v; commit('Rename layer'); }); });
  wireLayerDrag(li, { id: L.id });
  return li;
}
function groupRow(gid, members) {
  const G = App.groups[gid];
  const allSel = members.every((m) => isSelected(m.id));
  const vis = members.some((m) => m.visible), locked = members.every((m) => m.locked);
  const name = el('span', { class: 'lname' }, G.name);
  const chev = el('button', { class: 'lchev' + (G.collapsed ? '' : ' open'), 'aria-label': G.collapsed ? 'Expand group' : 'Collapse group', html: icon('chevRight', 14), onclick: (e) => { e.stopPropagation(); G.collapsed = !G.collapsed; UI.refreshLayers(); } });
  const eye = el('button', { class: 'lbtn', title: vis ? 'Hide group' : 'Show group', html: icon(vis ? 'eye' : 'eyeOff', 15), onclick: (e) => { e.stopPropagation(); Actions.toggleVisible(members); } });
  const lock = el('button', { class: 'lbtn' + (locked ? ' on' : ''), title: locked ? 'Unlock group' : 'Lock group', html: icon(locked ? 'lock' : 'unlock', 15), onclick: (e) => { e.stopPropagation(); Actions.toggleLock(members); } });
  const li = el('li', { class: 'layer-row group-row' + (allSel ? ' sel' : '') + (vis ? '' : ' hidden-layer'), draggable: 'true', 'data-group': gid },
    chev, el('span', { class: 'lthumb lthumb-group', html: icon('group', 18) }), el('span', { class: 'lmeta' }, name, el('span', { class: 'lcount' }, String(members.length))), eye, lock);
  li.addEventListener('click', () => { setSelection(members.map((m) => m.id)); UI.selectionChanged(); });
  li.addEventListener('contextmenu', (e) => { e.preventDefault(); setSelection(members.map((m) => m.id)); UI.selectionChanged(); UI.showContextMenu(e.clientX, e.clientY, members[0]); });
  name.addEventListener('dblclick', (e) => { e.stopPropagation(); renameInline(name, G.name, (v) => { G.name = v; commit('Rename group'); }); });
  wireLayerDrag(li, { group: gid });
  return li;
}
function renameInline(span, value, done) {
  const inp = el('input', { class: 'rename', value });
  span.replaceWith(inp); inp.focus(); inp.select();
  const end = () => { const v = inp.value.trim(); if (v && v !== value) done(v); UI.refreshLayers(); UI.refreshProps(true); };
  inp.addEventListener('blur', end);
  inp.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') inp.blur(); if (ev.key === 'Escape') { inp.value = value; inp.blur(); } });
}
function wireLayerDrag(li, src) {
  li.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-oholi-layer', JSON.stringify(src)); e.dataTransfer.effectAllowed = 'move'; li.classList.add('dragging'); });
  li.addEventListener('dragend', () => li.classList.remove('dragging'));
  li.addEventListener('dragover', (e) => {
    if (!e.dataTransfer.types.includes('text/x-oholi-layer')) return;
    e.preventDefault();
    const r = li.getBoundingClientRect();
    li.classList.toggle('drop-above', e.clientY < r.top + r.height / 2);
    li.classList.toggle('drop-below', e.clientY >= r.top + r.height / 2);
  });
  li.addEventListener('dragleave', () => li.classList.remove('drop-above', 'drop-below'));
  li.addEventListener('drop', (e) => {
    const raw = e.dataTransfer.getData('text/x-oholi-layer');
    if (!raw) return;
    e.preventDefault(); e.stopPropagation();
    const above = li.classList.contains('drop-above');
    li.classList.remove('drop-above', 'drop-below');
    const from = JSON.parse(raw);
    const ids = from.group ? groupMembers(from.group).map((l) => l.id) : [from.id];
    const targetMembers = li.dataset.group ? groupMembers(li.dataset.group) : [getLayer(li.dataset.id)];
    if (targetMembers.some((t) => ids.includes(t.id))) return;
    const tIdx = targetMembers.map((t) => layerIndex(t.id));
    const header = !!li.dataset.group;
    const to = above || header ? Math.max(...tIdx) + 1 : Math.min(...tIdx);
    moveBlockTo(ids, to);
    if (!from.group) {
      const L = getLayer(from.id);
      const target = getLayer(li.dataset.id);
      L.group = header ? (above ? null : li.dataset.group) : (target?.group || null);
      L.ab = AB().id;
      cleanupGroups();
    }
    commit('Reorder'); UI.refreshLayers(); requestRender();
  });
}
UI.refreshLayers = function () {
  const list = $('#layerList');
  list.innerHTML = '';
  if (!App.doc) return;
  const A = AB();
  const mine = App.layers.filter((l) => l.ab === A.id);
  $('#layerCount').textContent = mine.length ? String(mine.length) : '';
  $('#layerAb').textContent = App.doc.artboards.length > 1 ? A.name : '';
  if (!mine.length) { list.append(el('li', { class: 'empty empty-logo', html: `${logoImg('empty-mark')}<span>No layers yet. Everything you add appears here, top layer first.</span>` })); UI.refreshLayerControls(); return; }
  const shown = new Set();
  for (let i = mine.length - 1; i >= 0; i--) {
    const L = mine[i];
    if (shown.has(L.id)) continue;
    if (L.group && App.groups[L.group]) {
      const members = groupMembers(L.group).filter((m) => m.ab === A.id).sort((a, b) => layerIndex(b.id) - layerIndex(a.id));
      members.forEach((m) => shown.add(m.id));
      list.append(groupRow(L.group, members));
      if (!App.groups[L.group].collapsed) for (const m of members) list.append(layerRow(m, true));
    } else { shown.add(L.id); list.append(layerRow(L, false)); }
  }
  UI.refreshLayerControls();
};

/* ============ menus ============ */
function closeContextMenu() {
  const m = $('#ctxMenu');
  if (!m || m.hidden) return false;
  m.hidden = true; m.innerHTML = '';
  return true;
}
function showMenu(x, y, items) {
  const m = $('#ctxMenu');
  m.innerHTML = '';
  const checks = items.some((it) => it && it !== '-' && 'checked' in it);
  let lastSep = true;
  for (const it of items) {
    if (it === '-') { if (!lastSep) m.append(el('div', { class: 'ctx-sep' })); lastSep = true; continue; }
    if (!it) continue;
    if (it.heading) { m.append(el('div', { class: 'ctx-head' }, it.heading)); lastSep = false; continue; }
    lastSep = false;
    const lead = 'thumb' in it ? el('span', { class: 'ctx-thumb' }, it.thumb ? el('img', { src: it.thumb, alt: '', draggable: 'false' }) : null) : it.icon ? el('span', { class: 'ctx-ic', html: icon(it.icon, 16) }) : null;
    m.append(el('button', { class: 'ctx-item' + (it.danger ? ' danger' : '') + (checks ? ' has-check' : '') + (lead ? ' has-lead' : ''), role: 'checked' in it ? 'menuitemcheckbox' : 'menuitem', 'aria-checked': 'checked' in it ? String(!!it.checked) : null, disabled: it.disabled, onclick: () => { closeContextMenu(); it.run(); } },
      checks ? el('span', { class: 'ctx-check', html: it.checked ? icon('check', 14) : '' }) : null, lead, el('span', { class: 'ctx-label' }, it.label), it.badge ? el('span', { class: 'ctx-badge', 'aria-hidden': 'true' }) : null, it.key ? el('kbd', {}, it.key) : null));
  }
  if (m.lastChild?.classList.contains('ctx-sep')) m.lastChild.remove();
  m.hidden = false;
  const r = m.getBoundingClientRect();
  m.style.left = clamp(x, 8, window.innerWidth - r.width - 8) + 'px';
  m.style.top = clamp(y, 8, window.innerHeight - r.height - 8) + 'px';
}
UI.showContextMenu = function (x, y, L) {
  if (!L) {
    showMenu(x, y, [
      LayerClipboard?.length ? { label: 'Paste', key: MOD + 'V', run: () => Actions.pasteLayers() } : null,
      { label: 'Select all', key: MOD + 'A', run: () => Actions.selectAll() },
      { label: 'Add text', key: 'T', run: () => Actions.addText({ text: 'Your text' }) },
      { label: 'Add image…', run: () => IO.openDialog() },
      '-',
      { label: 'Add artboard', run: () => addArtboard() },
      { label: 'Fit to screen', key: MOD + '0', run: () => fitView() },
      { label: 'Resize design…', run: () => UI.openReframe() },
    ]);
    return;
  }
  const many = App.sel.length > 1;
  const items = [
    !many && L.type === 'text' ? { label: 'Edit text', key: '↵', run: () => startTextEdit(L, true), disabled: L.locked } : null,
    !many && L.type === 'image' && !L.placeholder ? { label: 'Crop', key: 'C', run: () => startCrop(L), disabled: L.locked } : null,
    { label: 'Copy', key: MOD + 'C', run: () => { copyLayers(selectedLayers()); toast('Copied'); } },
    { label: 'Duplicate', key: MOD + 'D', run: () => Actions.duplicate() },
    { label: 'Delete', key: '⌫', danger: true, run: () => Actions.remove() },
    '-',
    many && !selectionGroup() ? { label: 'Group', key: MOD + 'G', run: () => Actions.group() } : null,
    selectedLayers().some((l) => l.group) ? { label: 'Ungroup', key: '⇧' + MOD + 'G', run: () => Actions.ungroup() } : null,
    { label: 'Bring to front', key: '⇧' + MOD + ']', run: () => Actions.arrange('front') },
    { label: 'Bring forward', key: MOD + ']', run: () => Actions.arrange('forward') },
    { label: 'Send backward', key: MOD + '[', run: () => Actions.arrange('backward') },
    { label: 'Send to back', key: '⇧' + MOD + '[', run: () => Actions.arrange('back') },
    '-',
    { label: selectedLayers().every((l) => l.locked) ? 'Unlock' : 'Lock', run: () => Actions.toggleLock() },
    { label: selectedLayers().every((l) => l.visible) ? 'Hide' : 'Show', run: () => Actions.toggleVisible() },
  ];
  if (!many) {
    if (L.type === 'image' && !L.placeholder) items.push('-', { label: 'AI Cutout', run: () => aiCutout(L), disabled: L.locked }, { label: 'Color Cutout', run: () => colorCutout(L), disabled: L.locked }, L.mask ? { label: 'Reset cutout', run: () => resetMask(L) } : null, L.frame === 'path' ? { label: 'Release clipping shape', key: '⌥' + MOD + '7', run: () => Actions.releaseClip() } : null, { label: 'Image Trace…', run: () => openImageTrace(L) });
    else if (L.type === 'shape' || L.type === 'text') items.push('-', { label: L.type === 'text' ? 'Create outlines' : 'Convert to vector', run: () => convertSelectionToVector(), disabled: L.locked }, { label: 'Simplify path…', run: () => openSimplify(L), disabled: L.locked }, { label: 'Make photo frame', run: () => Actions.clip(), disabled: L.locked }, { label: 'Convert to pixels', run: () => Actions.rasterize(L), disabled: L.locked });
    else if (L.type === 'vector') items.push('-', { label: 'Edit points', key: 'A', run: () => { setTool('direct'); App.direct = { id: L.id, nodes: [] }; } }, { label: 'Simplify path…', run: () => openSimplify(L), disabled: L.locked }, { label: 'Make photo frame', run: () => Actions.clip(), disabled: L.locked }, L.paths.length > 1 ? { label: 'Split colors into group', run: () => splitVectorColors(L) } : null, { label: 'Convert to pixels', run: () => Actions.rasterize(L) });
  } else {
    const Ls2 = selectedLayers();
    if (Ls2.length === 2 && Ls2.some((l) => l.type === 'image' && !l.drawing) && Ls2.some((l) => ['shape', 'vector', 'text'].includes(l.type))) items.push('-', { label: 'Clip photo with shape', key: MOD + '7', run: () => Actions.clip() });
    if (Ls2.length === 2 && Ls2.some((l) => l.type === 'text') && Ls2.some((l) => l.type === 'vector' || l.type === 'shape')) items.push('-', { label: 'Put text on path', run: () => Actions.textOnPath() });
    if (Ls2.every((l) => l.type === 'shape' || l.type === 'vector')) items.push('-', ...PATHFINDER.map(([op, label]) => ({ label, run: () => pathfinder(op) })));
  }
  items.push('-', { label: 'Export selection…', run: () => UI.openExport(true) });
  showMenu(x, y, items);
};
UI.showFileMenu = function (btn) {
  const r = btn.getBoundingClientRect();
  const none = !App.doc;
  showMenu(r.left, r.bottom + 6, [
    { label: 'New design…', key: MOD + 'N', run: () => UI.showHome('home') },
    { label: 'Open…', key: MOD + 'O', run: () => IO.openDialog() },
    { label: 'Your designs', key: '⇧' + MOD + 'H', run: () => UI.showHome('all') },
    '-',
    App.tplEdit ? { label: 'Save template', key: MOD + 'S', run: () => UI.saveTemplateNow() } : { label: 'Save', key: MOD + 'S', run: () => IO.saveProject(), disabled: none },
    { label: 'Save a copy as file…', key: '⇧' + MOD + 'S', run: () => IO.saveCopyAs(), disabled: none },
    { label: App.tplEdit ? 'Save as a new template…' : 'Save as template…', run: () => UI.saveAsTemplate(), disabled: none },
    { label: 'Export…', key: MOD + 'E', run: () => UI.openExport(), disabled: none },
    { label: 'Export as PDF…', key: '⌥' + MOD + 'P', run: () => UI.openExport(false, 'pdf'), disabled: none },
    { label: 'Export SVG…', run: () => UI.openExport(false, 'svg'), disabled: none },
    { label: 'Export for Illustrator…', run: () => UI.openExport(false, 'ai'), disabled: none },
    '-',
    { heading: 'Rulers & guides' },
    { label: 'Rulers', key: '⇧' + MOD + 'R', checked: ViewAids.rulers, run: () => toggleViewAid('rulers'), disabled: none },
    { label: 'Grid', key: MOD + "'", checked: ViewAids.grid, run: () => toggleViewAid('grid'), disabled: none },
    { label: 'Guides', key: MOD + ';', checked: ViewAids.guides, run: () => toggleViewAid('guides'), disabled: none },
    { label: 'Snap to grid and guides', checked: ViewAids.snapGrid, run: () => toggleViewAid('snapGrid'), disabled: none },
    { label: 'Lock guides', checked: ViewAids.lockGuides, run: () => toggleViewAid('lockGuides'), disabled: none },
    { label: 'Add guide…', run: () => UI.openAddGuide(), disabled: none },
    { label: 'Grid settings…', run: () => UI.openGridSettings(), disabled: none },
    { label: 'Clear guides', run: () => clearGuides(false), disabled: none || !AB()?.guides?.length },
    '-',
    { label: 'Add artboard', run: () => addArtboard(), disabled: none },
    { label: 'Resize design…', run: () => UI.openReframe(), disabled: none },
    { label: 'Keyboard shortcuts', run: () => UI.openShortcuts() },
  ]);
};
UI.showEditMenu = function (btn) {
  const r = btn.getBoundingClientRect();
  showMenu(r.left, r.bottom + 6, [
    { label: 'Undo', key: MOD + 'Z', run: () => undo() }, { label: 'Redo', key: '⇧' + MOD + 'Z', run: () => redo() }, '-',
    { label: 'Select all', key: MOD + 'A', run: () => Actions.selectAll() },
    { label: 'Duplicate', key: MOD + 'D', run: () => Actions.duplicate(), disabled: !App.sel.length },
    { label: 'Group', key: MOD + 'G', run: () => Actions.group(), disabled: App.sel.length < 2 },
    { label: 'Ungroup', key: '⇧' + MOD + 'G', run: () => Actions.ungroup(), disabled: !selectedLayers().some((l) => l.group) },
    { label: 'Delete', key: '⌫', run: () => Actions.remove(), disabled: !App.sel.length },
    '-',
    { label: 'Clip photo with shape', key: MOD + '7', run: () => Actions.clip(), disabled: !App.sel.length },
    { label: 'Release clipping shape', key: '⌥' + MOD + '7', run: () => Actions.releaseClip(), disabled: !(selectedLayer()?.frame === 'path') },
    { label: 'Simplify path…', run: () => openSimplify(), disabled: !['vector', 'shape', 'text'].includes(selectedLayer()?.type) },
  ]);
};

/* ============ artboard size (in place; Resize to another format lives in resize.js) ============ */
function reframe(nw, nh, scaleContent = true) {
  const A = AB(), ow = A.w, oh = A.h;
  if (nw === ow && nh === oh) return;
  const mine = layersOf(A.id);
  const cx0 = A.x, cy0 = A.y;
  if (scaleContent) {
    const fit = Math.min(nw / ow, nh / oh), cover = Math.max(nw / ow, nh / oh);
    const offX = (nw - ow * fit) / 2, offY = (nh - oh * fit) / 2;
    for (const L of mine) {
      const bb = layerAABB(L);
      const isBackdrop = !L.drawing && bb.w >= ow * 0.95 && bb.h >= oh * 0.95;
      const k = isBackdrop ? cover : fit;
      if (isBackdrop) { L.cx = cx0 + nw / 2 + (L.cx - cx0 - ow / 2) * cover; L.cy = cy0 + nh / 2 + (L.cy - cy0 - oh / 2) * cover; }
      else { L.cx = cx0 + (L.cx - cx0) * fit + offX; L.cy = cy0 + (L.cy - cy0) * fit + offY; }
      if (L.type === 'text') { L.size *= k; measureTextLayer(L); }
      else { L.w *= k; L.h *= k; if (L.type === 'shape') { L.strokeWidth *= k; L.radius *= k; } }
    }
  } else {
    const dx = (nw - ow) / 2, dy = (nh - oh) / 2;
    for (const L of mine) { L.cx += dx; L.cy += dy; }
  }
  A.w = nw; A.h = nh;
  UI.refreshDocInfo();
  fitView();
}
/* ============ export ============ */
/* Pick the file type, tick the artboards to download (each one shows as a preview card), and for PDFs
   choose one PDF with a page per artboard or a separate PDF for each. */
let _exportPick = null;   // the artboards last ticked, kept while the same design is open
UI.openExport = function (layerOnly = false, format) {
  if (!App.doc) return;
  const st = { format: 'png', ppi: 'best', quality: 92, transparent: false, which: 'current', pdfPpi: 300, pdfSmall: false, pdfMode: 'combined', psdText: 'editable', aiText: 'editable', aiPpi: 'auto', ...store.get('export', {}) };
  // from before the ppi choice: PDF quality Standard was 150 ppi and smaller
  if (st.pdfQuality && st.pdfPpiSet == null) { if (st.pdfQuality === 'standard') { st.pdfPpi = 150; st.pdfSmall = true; } st.pdfPpiSet = 1; }
  // Best became the usual choice: one left on Original moves to it once (a ppi typed or picked stays)
  if (st.ppi === 'orig' && !st.ppiBestSet) st.ppi = 'best';
  st.ppiBestSet = 1;
  if (st.pdfPpi === 'orig' || st.pdfPpi === 'best') st.pdfPpi = 300;
  if (format) st.format = format;
  const abs = App.doc.artboards;
  const multiAb = abs.length > 1;
  const kept = _exportPick && _exportPick.doc === App.doc ? _exportPick.ids.filter((id) => abs.some((a) => a.id === id)) : [];
  const chosen = new Set(kept.length ? kept : st.which === 'all' || (format === 'pdf' && multiAb) ? abs.map((a) => a.id) : [AB().id]);
  const Ls = selectedLayers();
  const L = Ls.length === 1 ? Ls[0] : null;
  const body = el('div', { class: 'export' });
  const fmt = el('div', { class: 'seg' });
  const info = el('p', { class: 'help' });
  const q = el('input', { type: 'range', class: 'range', min: 40, max: 100, value: st.quality, 'aria-label': 'Quality' });
  const qv = el('span', { class: 'opt-val' }, st.quality + '%');
  const qRow = el('label', { class: 'opt' }, el('span', {}, 'Quality'), q, qv);
  const tr = el('input', { type: 'checkbox', checked: st.transparent });
  const trRow = el('label', { class: 'opt-check' }, tr, el('span', {}, 'Transparent background'));
  const lo = el('input', { type: 'checkbox', checked: layerOnly && !!L, disabled: !L });
  const loRow = el('label', { class: 'opt-check' }, lo, el('span', {}, L ? `Only the selected layer (${L.name})` : 'Only the selected layer'));
  /* Resolution: pixels per inch of the artboard's printed size (an artboard made in pixels counts as 96 ppi).
     PNG, JPG, WebP and Photoshop share one choice; PDFs and Illustrator pictures keep their own. */
  const resKey = () => (st.format === 'pdf' ? 'pdfPpi' : st.format === 'ai' ? 'aiPpi' : 'ppi');
  const resSeg = el('div', { class: 'seg seg-res' });
  const resOther = el('input', { type: 'number', class: 'text-input res-other-in', min: PPI_MIN, max: PPI_MAX, step: 1, placeholder: 'Other', 'aria-label': 'Other resolution in ppi' });
  const resInfo = el('p', { class: 'help' });
  const resLabel = el('label', {}, 'Resolution');
  const scaleCtl = el('div', { class: 'ctl' }, el('div', { class: 'ctl-top' }, resLabel),
    el('div', { class: 'res-row' }, resSeg, el('label', { class: 'res-other' }, resOther, el('span', {}, 'ppi'))), resInfo, info);
  let resFor = '';
  const resButtons = () => {
    const key = st.format === 'ai' ? 'ai' : st.format === 'pdf' ? 'pdf' : 'img';
    if (resFor === key) return;
    resFor = key;
    const list = key === 'ai' ? ['auto', ...EXPORT_PPI] : key === 'pdf' ? EXPORT_PPI : ['best', 'orig', ...EXPORT_PPI];
    resSeg.replaceChildren(...list.map((v) => el('button', {
      class: 'seg-btn', 'data-v': v, onclick: () => { st[resKey()] = v; resOther.value = ''; update(); },
    }, v === 'auto' ? 'Automatic' : v === 'orig' ? 'Original' : v === 'best' ? 'Best' : `${v}`)));
  };
  resOther.addEventListener('input', () => {
    const v = Math.round(+resOther.value);
    if (v >= PPI_MIN && v <= PPI_MAX) { st[resKey()] = v; update(); }
  });
  resOther.addEventListener('change', () => { const v = Math.round(+resOther.value); if (resOther.value && !(v >= PPI_MIN && v <= PPI_MAX)) { resOther.value = clamp(v || PPI_MIN, PPI_MIN, PPI_MAX); st[resKey()] = +resOther.value; update(); } });
  const preview = el('div', { class: 'export-preview' });
  const pdfSeg = el('div', { class: 'seg' });
  const pdfInfo = el('p', { class: 'help' });
  const pdfCtl = el('div', { class: 'ctl' }, el('div', { class: 'ctl-top' }, el('label', {}, 'PDF file')), pdfSeg, pdfInfo);
  for (const [v, t] of [['best', 'Best quality'], ['small', 'Smaller file']]) pdfSeg.append(el('button', { class: 'seg-btn', 'data-v': v, onclick: () => { st.pdfSmall = v === 'small'; update(); } }, t));
  const modeSeg = el('div', { class: 'seg' });
  const modeCtl = el('div', { class: 'ctl' }, el('div', { class: 'ctl-top' }, el('label', {}, 'PDF files')), modeSeg);
  const modeBtns = {};
  for (const v of ['combined', 'separate']) { modeBtns[v] = el('button', { class: 'seg-btn', 'data-v': v, onclick: () => { st.pdfMode = v; update(); } }); modeSeg.append(modeBtns[v]); }
  // Photoshop: text as type layers you can retype, or as pictures that match exactly
  const psdSeg = el('div', { class: 'seg' });
  const psdInfo = el('p', { class: 'help' });
  const psdCtl = el('div', { class: 'ctl' }, el('div', { class: 'ctl-top' }, el('label', {}, 'Text in Photoshop')), psdSeg, psdInfo);
  for (const [v, t] of [['editable', 'Editable text'], ['pictures', 'Text as pictures']]) psdSeg.append(el('button', { class: 'seg-btn', 'data-v': v, onclick: () => { st.psdText = v; update(); } }, t));
  // Illustrator: text you can retype (needs the fonts installed) or outlines that look exact everywhere
  const aiSeg = el('div', { class: 'seg' });
  const aiInfo = el('p', { class: 'help' });
  const aiCtl = el('div', { class: 'ctl' }, el('div', { class: 'ctl-top' }, el('label', {}, 'Text in Illustrator')), aiSeg, aiInfo);
  for (const [v, t] of [['editable', 'Editable text'], ['outlines', 'Text as outlines']]) aiSeg.append(el('button', { class: 'seg-btn', 'data-v': v, onclick: () => { st.aiText = v; update(); } }, t));

  // artboard cards: a live preview of each, with a checkbox
  const all = el('input', { type: 'checkbox', 'aria-label': 'Select all artboards' });
  const countLbl = el('span', { class: 'exp-count' });
  const grid = el('div', { class: 'exp-grid' + (abs.length === 1 ? ' exp-grid-one' : '') });
  const cards = new Map();
  for (const ab of abs) {
    const cb = el('input', { type: 'checkbox', class: 'exp-cb', checked: chosen.has(ab.id), 'aria-label': `Export ${ab.name}` });
    const thumb = el('span', { class: 'exp-thumb' });
    const size = el('span', { class: 'exp-size' });
    const card = el('label', { class: 'exp-card', title: ab.name }, el('span', { class: 'exp-frame' + (ab.background ? '' : ' exp-clear') }, thumb), cb, el('span', { class: 'exp-tick', html: icon('check', 13) }),
      el('span', { class: 'exp-name' }, ab.name), size);
    cb.addEventListener('change', () => { if (cb.checked) chosen.add(ab.id); else chosen.delete(ab.id); update(); });
    cards.set(ab.id, { card, cb, size, thumb, ab });
    grid.append(card);
  }
  all.addEventListener('change', () => { chosen.clear(); if (all.checked) abs.forEach((a) => chosen.add(a.id)); for (const c of cards.values()) c.cb.checked = chosen.has(c.ab.id); update(); });
  const abCtl = el('div', { class: 'ctl exp-abs' },
    el('div', { class: 'ctl-top' }, el('label', {}, multiAb ? 'Artboards' : 'Artboard'), countLbl,
      multiAb ? el('label', { class: 'exp-all' }, all, el('span', {}, 'Select all')) : null),
    grid);
  // draw the previews once the dialog is open, one at a time so it stays responsive
  setTimeout(async () => {
    for (const c of cards.values()) {
      if (!c.thumb.isConnected) return;
      try { const t = renderToCanvas(1, { abId: c.ab.id, transparent: !c.ab.background, maxSide: 280 }); t.className = 'exp-canvas'; c.thumb.append(t); } catch (_) { /* preview only */ }
      await new Promise((r) => setTimeout(r, 0));
    }
  }, 40);

  let exportBtn = null;
  const ext = () => ({ png: 'PNG', jpg: 'JPG', webp: 'WebP', pdf: 'PDF', svg: 'SVG', psd: 'PSD', ai: 'AI' })[st.format];
  const update = () => {
    const pdf = st.format === 'pdf', psd = st.format === 'psd', ai = st.format === 'ai';
    const layer = lo.checked && !!L && !pdf && !psd && !ai && st.format !== 'svg';
    const n = chosen.size;
    $$('.seg-btn', fmt).forEach((b) => b.classList.toggle('on', b.dataset.v === st.format));
    $$('.seg-btn', pdfSeg).forEach((b) => b.classList.toggle('on', b.dataset.v === (st.pdfSmall ? 'small' : 'best')));
    $$('.seg-btn', modeSeg).forEach((b) => b.classList.toggle('on', b.dataset.v === st.pdfMode));
    $$('.seg-btn', psdSeg).forEach((b) => b.classList.toggle('on', b.dataset.v === st.psdText));
    psdCtl.hidden = !psd;
    aiCtl.hidden = !ai;
    $$('.seg-btn', aiSeg).forEach((b) => b.classList.toggle('on', b.dataset.v === st.aiText));
    aiInfo.textContent = (st.aiText === 'editable'
      ? 'Text comes in as real text you can retype. Illustrator shows it in its font only when that font is installed on your computer (most of the app’s fonts are free at fonts.google.com); curved or warped text comes in as outlines.'
      : 'Text comes in as letter shapes that look exactly right on any computer, but can’t be retyped.')
      + ' Shapes, paths and gradients stay editable vectors and every layer keeps its name; shadows, glows and photo filters come in as pictures.';
    psdInfo.textContent = st.psdText === 'editable'
      ? 'Text comes in as Photoshop type layers you can retype. Install the same fonts on your computer to edit them; curved or warped text comes in as pictures.'
      : 'Text comes in as pictures that match your design exactly, with its shadows and outlines still editable.';
    modeBtns.combined.textContent = `One PDF · ${n} page${n === 1 ? '' : 's'}`;
    modeBtns.separate.textContent = `${n} separate PDF${n === 1 ? '' : 's'}`;
    qRow.hidden = st.format === 'png' || st.format === 'svg' || pdf || psd || ai;
    trRow.hidden = st.format === 'jpg' || st.format === 'svg' || pdf || psd || ai;
    scaleCtl.hidden = st.format === 'svg';
    loRow.hidden = st.format === 'svg' || pdf || psd || ai;
    pdfCtl.hidden = !pdf;
    modeCtl.hidden = !pdf || n < 2;
    abCtl.hidden = layer;
    all.checked = n === abs.length; all.indeterminate = n > 0 && n < abs.length;
    countLbl.textContent = multiAb ? `${n} of ${abs.length} selected` : '';
    // resolution
    resButtons();
    const rk = resKey(), rv = st[rk];
    const preset = (v) => v === 'orig' || v === 'auto' || v === 'best' || EXPORT_PPI.includes(+v);
    $$('.seg-btn', resSeg).forEach((b) => b.classList.toggle('on', String(b.dataset.v) === String(rv)));
    if (!preset(rv) && document.activeElement !== resOther) resOther.value = rv;
    if (preset(rv) && document.activeElement !== resOther) resOther.value = '';
    resLabel.textContent = ai ? 'Picture resolution' : 'Resolution';
    const firstAb = layer ? AB() : getAB([...chosen][0]) || AB();
    const dpis = [...new Set((layer ? [AB()] : abs.filter((a) => chosen.has(a.id))).map(abDPI))];
    const origBtn = resSeg.querySelector('[data-v="orig"]');
    if (origBtn) origBtn.textContent = dpis.length === 1 ? `Original · ${dpis[0]}` : 'Original';
    const bestBtn = resSeg.querySelector('[data-v="best"]');
    if (bestBtn) bestBtn.textContent = dpis.length === 1 ? `Best · ${Math.max(dpis[0], BEST_PPI)}` : 'Best';
    const sizeOf = (ab) => (layer ? (() => { const bb = layerAABB(L); return exportSize(bb.w, bb.h, abDPI(ab), rv, st.format); })() : exportSizeAB(ab, rv, st.format));
    for (const c of cards.values()) {
      c.card.classList.toggle('on', chosen.has(c.ab.id));
      const z = exportSizeAB(c.ab, rv, st.format);
      c.size.textContent = ai || st.format === 'svg' ? `${c.ab.w} × ${c.ab.h}${ai ? ' pt' : ''}` : pdf ? `${inchesLabel(c.ab)} · ${Math.round(z.ppi)} ppi` : `${z.W.toLocaleString()} × ${z.H.toLocaleString()} px`;
    }
    qv.textContent = q.value + '%'; setRangeFill(q);
    const z = sizeOf(firstAb);
    const inches = (w, h) => { const d = abDPI(firstAb); const f = (v) => (Math.round(v * 100) / 100).toString(); return `${f(w / d)} × ${f(h / d)} in`; };
    const bb = layer ? layerAABB(L) : firstAb;
    const px = `${z.W.toLocaleString()} × ${z.H.toLocaleString()} px`;
    let t;
    if (pdf) {
      const r = Math.round(+rv || 300);
      t = `Text, shapes and lines stay sharp at any size and print crisp. Photos go in at up to ${r} ppi (at their own resolution when that’s lower); shadows, glows and photo filters as pictures at ${r} ppi.`;
    } else if (ai) {
      t = rv === 'auto'
        ? 'Shapes and text stay sharp vectors at any size. Shadows, glows and photo filters go in as pictures, about twice the design’s size; pick a ppi to make them sharper for print.'
        : `Shapes and text stay sharp vectors at any size. Shadows, glows and photo filters go in as pictures at ${Math.round(+rv)} ppi.`;
    } else {
      t = (layer ? 'This layer: ' : n > 1 && !pdf ? `${firstAb.name}: ` : '') + `${inches(bb.w, bb.h)} at ${Math.round(z.ppi)} ppi = ${px}`;
      // a design made in pixels counts as 96 ppi
      t += !firstAb.dpi && Math.abs(z.s - 1) > 0.01 ? ` (${(Math.round(z.s * 10) / 10).toString()}× its ${Math.round(bb.w)} × ${Math.round(bb.h)} px design).` : '.';
      if (rv === 'best' && !z.capped) t += ' Best is print quality, sharp up close: 300 ppi, or the design’s own when that’s higher.';
      if (z.capped) t += ` That’s the most a ${z.max.label} file can hold at this size, so it comes out at ${Math.round(z.ppi)} ppi instead of ${Math.round(z.want)}.` + (['jpg', 'webp', 'psd'].includes(st.format) ? ' PNG and PDF can go bigger.' : '');
      if (st.format === 'png') t += ' PNGs are lossless, with every color kept exactly.';
      else if (z.W * z.H > 150e6) t += ' A file this big takes a little while to make.';
      if (['png', 'jpg', 'psd'].includes(st.format)) t += ' Printing apps will see it as ' + Math.round(z.ppi) + ' ppi.';
    }
    resInfo.textContent = t;
    info.hidden = true;
    pdfInfo.textContent = (st.pdfSmall ? 'Photos packed like JPEGs: much smaller, good for email and screens.' : 'Photos kept lossless, every pixel as designed. Best for printing.') +
      ' Each page is its artboard’s printed size' + (dpis.includes(96) ? '; an artboard made in pixels prints at 96 ppi (set a print size in the Artboard panel to change it).' : '.');
    if (exportBtn) {
      exportBtn.disabled = !layer && !n;
      exportBtn.textContent = layer ? `Export ${ext()}` : !n ? 'Pick an artboard'
        : pdf ? (n > 1 && st.pdfMode === 'separate' ? `Export ${n} PDFs` : `Export PDF${n > 1 ? ` · ${n} pages` : ''}`)
        : n > 1 ? `Export ${n} ${ext()}s` : `Export ${ext()}`;
    }
  };
  for (const [v, t] of [['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WebP'], ['pdf', 'PDF'], ['svg', 'SVG'], ['psd', 'PSD'], ['ai', 'AI']]) fmt.append(el('button', { class: 'seg-btn', 'data-v': v, title: v === 'psd' ? 'Photoshop file with layers' : v === 'ai' ? 'Illustrator file with editable vectors and text' : undefined, onclick: () => { st.format = v; update(); } }, t));
  q.addEventListener('input', () => { st.quality = +q.value; update(); });
  tr.addEventListener('change', () => { st.transparent = tr.checked; });
  lo.addEventListener('change', update);
  body.append(el('div', { class: 'ctl' }, el('div', { class: 'ctl-top' }, el('label', {}, 'File type')), fmt), abCtl, modeCtl, scaleCtl, pdfCtl, psdCtl, aiCtl, qRow, trRow, loRow, preview);
  const wrap = openModal({
    title: 'Export', body, wide: true, cls: 'modal-export',
    actions: [{ label: 'Cancel' }, { label: 'Export', primary: true, onClick: async () => {
      const layer = lo.checked && !!L && !['svg', 'pdf', 'psd', 'ai'].includes(st.format);
      if (!layer && !chosen.size) return false;
      const ids = abs.filter((a) => chosen.has(a.id)).map((a) => a.id);   // in artboard order
      store.set('export', { ...st, which: ids.length === abs.length && multiAb ? 'all' : 'current' });
      _exportPick = { doc: App.doc, ids };
      const files = await IO.exportImage({ format: st.format, ppi: st.ppi, quality: st.quality / 100, transparent: st.transparent, layerOnly: layer, ids, pdfPpi: st.pdfPpi, pdfSmall: st.pdfSmall, pdfMode: st.pdfMode, psdText: st.psdText, aiText: st.aiText, aiPpi: st.aiPpi });
      if (!isNative() && files?.length === 1 && !['pdf', 'psd', 'ai'].includes(st.format)) {
        const url = URL.createObjectURL(files[0].blob);
        preview.replaceChildren(el('img', { src: url, alt: 'Exported image' }), el('p', { class: 'help' }, 'If the download didn’t start, right-click the image to copy or save it.'));
        return false;
      }
    } }],
  });
  exportBtn = wrap.parentElement.querySelector('.modal-foot .btn-primary');
  update();
};

/* ============ shortcuts ============ */
UI.openShortcuts = function () {
  const rows = [
    ...TOOLS.map((t) => [t.label === 'Picker' ? 'Eyedropper' : t.label === 'Direct' ? 'Direct selection' : t.label, t.key]),
    ['Brush size', '[  ]'], ['Undo / Redo', `${MOD}Z / ⇧${MOD}Z`], ['Select all', `${MOD}A`], ['Group / Ungroup', `${MOD}G / ⇧${MOD}G`], ['Duplicate', `${MOD}D`], ['Delete', '⌫'], ['Copy / Paste', `${MOD}C / ${MOD}V`],
    ['Bring forward / back', `${MOD}] / ${MOD}[`], ['To front / back', `⇧${MOD}] / ⇧${MOD}[`], ['Nudge', 'Arrows (Shift = 10px)'],
    ['Zoom in / out', `${MOD}+ / ${MOD}−`], ['Fit artboard / all', `${MOD}0 / ⇧${MOD}0`], ['Save project', `${MOD}S`], ['Export', `${MOD}E`], ['Open', `${MOD}O`],
    ['Close tab', `${MOD}W`], ['Next / previous tab', isMac ? '⌃Tab / ⌃⇧Tab' : 'Ctrl+Tab / Ctrl+Shift+Tab'],
    ['Rulers / Grid / Guides', `⇧${MOD}R / ${MOD}' / ${MOD};`], ['Clip photo with shape / Release', `${MOD}7 / ⌥${MOD}7`], ['Your designs', `⇧${MOD}H`], ['Export as PDF', `⌥${MOD}P`],
    ['Add to selection', 'Shift-click'], ['Select inside a group', `${MOD}-click`], ['Duplicate while dragging', 'Alt-drag'], ['Crop a photo', 'Double-click'], ['Finish crop / pen path', '↵'],
  ];
  openModal({ title: 'Keyboard shortcuts', wide: true, body: el('div', { class: 'shortcuts' }, rows.map(([a, b]) => el('div', { class: 'sc-row' }, el('span', {}, a), el('kbd', {}, b)))) });
};

/* ============ home: dashboard with recent designs and folders ============ */
UI.home = { view: 'home', folder: null, query: '', sort: 'updated' };
UI.homeOpen = () => !$('#home').hidden;
UI.showHome = async function (view) {
  if (App.editingTextId) commitTextEdit();
  if (view) { UI.home.view = view; if (view !== 'folder') UI.home.folder = null; }
  $('#home').hidden = false;
  UI._homeLastView = null;
  UI.renderHome();
  await Library.flush();
  await Library.refresh();
  if (UI.homeOpen()) UI.renderHome();
};
UI.hideHome = function () { if (App.doc) $('#home').hidden = true; };
UI.buildHome = function () {
  const home = $('#home');
  home.innerHTML = '';
  home.append(el('div', { class: 'home-shell' }, el('aside', { class: 'home-rail', id: 'homeRail', 'aria-label': 'Oholio Design' }), el('main', { class: 'home-main', id: 'homeMain' })));
  home.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('text/x-oholi-design')) e.preventDefault(); });
};
UI.renderHome = function () {
  if (!$('#homeRail')) UI.buildHome();
  UI.renderHomeRail();
  const main = $('#homeMain');
  const keep = $('#home').scrollTop;
  main.innerHTML = '';
  const v = UI.home.view;
  const back = UI.homeBack();
  if (v === 'home' || v === 'templates') {
    main.append(UI.homeHero(back));
    if (UI.home.query.trim()) UI.renderSearchResults(main);
    else if (v === 'home') UI.renderHomeMain(main);
    else UI.renderTemplatesView(main);
  } else {
    const title = v === 'folder' ? (Library.data.folders.find((f) => f.id === UI.home.folder)?.name || 'Folder') : 'Projects';
    main.append(el('header', { class: 'home-nav' },
      el('div', { class: 'home-crumbs' }, v === 'folder' ? textButton('Projects', () => { UI.home.view = 'all'; UI.home.folder = null; UI.renderHome(); }, 'btn-link btn-small crumb-back') : null, el('h1', { class: 'home-title' }, title)),
      el('div', { class: 'home-nav-right' }, back)));
    UI.renderLibraryView(main);
  }
  $('#home').scrollTop = v !== UI._homeLastView ? 0 : keep;
  if (v !== UI._homeLastView || (v === 'folder' && UI.home.folder !== UI._homeLastFolder)) UI.picked.clear();
  UI._homeLastView = v; UI._homeLastFolder = UI.home.folder;
  UI.syncPicks();
};
/* narrow icon rail, like Canva's */
UI.renderHomeRail = function () {
  const rail = $('#homeRail');
  rail.innerHTML = '';
  const nav = (id, label, ic) => el('button', { class: 'hr-item' + (UI.home.view === id || (id === 'all' && UI.home.view === 'folder') ? ' on' : ''), title: label, 'aria-label': label, onclick: () => { UI.home.view = id; UI.home.folder = null; UI.home.query = ''; UI.renderHome(); }, html: `<span class="hr-ic">${icon(ic, 21)}</span><span class="hr-label">${label}</span>` });
  const projects = nav('all', 'Projects', 'projects');
  dropTarget(projects, null);
  const create = el('button', { class: 'hr-create', title: 'Create a design', 'aria-label': 'Create a design', html: `<span class="hr-plus">${icon('plus', 22)}</span><span class="hr-label">Create</span>` });
  create.addEventListener('click', () => UI.openCreateMenu(create));
  const dark = document.documentElement.dataset.resolvedTheme === 'dark';
  rail.append(
    el('button', { class: 'hr-logo', title: 'Oholio Design home', onclick: () => { UI.home.view = 'home'; UI.home.query = ''; UI.renderHome(); }, html: logoImg('hr-logo-img') }),
    create,
    el('nav', { class: 'hr-nav' }, nav('home', 'Home', 'home'), projects, nav('templates', 'Templates', 'design')),
    el('div', { class: 'flex1' }),
    Profiles.current ? el('button', { class: 'hr-item hr-profile', title: `Signed in as ${Profiles.current.username}`, 'aria-label': 'Profile menu', onclick: (e) => UI.openProfileMenu(e.currentTarget) },
      el('span', { class: 'hr-ic hr-avatar' }, avatar(Profiles.current, 'avatar-sm'), typeof Updates !== 'undefined' && Updates.found ? el('span', { class: 'update-dot', title: `Oholio Design ${Updates.found.version} is available` }) : null), el('span', { class: 'hr-pname hr-label' }, Profiles.current.username)) : null,
    el('button', { class: 'hr-item hr-theme', title: dark ? 'Switch to light mode' : 'Switch to dark mode', 'aria-label': dark ? 'Switch to light mode' : 'Switch to dark mode', onclick: () => { applyTheme(dark ? 'light' : 'dark', true); UI.renderHomeRail(); }, html: `<span class="hr-ic">${icon(dark ? 'sun' : 'moon', 20)}</span><span class="hr-label">${dark ? 'Light' : 'Dark'}</span>` }));
};
/* header: a big, quiet headline with search beside it, then (on Home) the scroller of sizes */
UI.homeHero = function (back) {
  const v = UI.home.view;
  const search = el('input', { type: 'search', placeholder: 'Search designs, templates and sizes', value: UI.home.query, 'aria-label': 'Search' });
  search.addEventListener('input', debounce(() => {
    UI.home.query = search.value;
    const main = $('#homeMain');
    [...main.children].slice(1).forEach((n) => n.remove());
    if (UI.home.query.trim()) UI.renderSearchResults(main);
    else if (UI.home.view === 'home') UI.renderHomeMain(main);
    else UI.renderTemplatesView(main);
  }, 150));
  const name = Profiles.current ? Profiles.current.username : '';
  const title = v === 'templates' ? 'Templates' : name ? `Welcome, ${name}` : 'Welcome';
  const subline = v === 'templates' ? 'Start from a design, or make one of your own.' : 'What are we making today?';
  const hero = el('header', { class: 'hx' },
    back ? el('div', { class: 'hx-top' }, back) : null,
    el('div', { class: 'hx-row' },
      el('div', {}, el('h1', { class: 'hx-title' }, title), el('p', { class: 'hx-sub' }, subline)),
      el('label', { class: 'hx-search', html: icon('search', 18) }, search)));
  if (v === 'home') hero.append(sizeScroller());
  return hero;
};
/* the row of formats, like a store's product strip: each one drawn at its real shape */
function sizeScroller() {
  const track = el('div', { class: 'sz-track', role: 'list', 'aria-label': 'Start a design' });
  for (const p of PRESETS) track.append(sizeItem(p));
  track.append(el('button', { class: 'sz-item sz-custom', role: 'listitem', title: 'Pick any size in pixels, inches or feet', onclick: (e) => UI.openCustomSize(e.currentTarget) },
    el('span', { class: 'sz-vis' }, el('span', { class: 'sz-frame', style: { width: '74px', height: '74px' }, html: icon('custom', 24) })),
    el('span', { class: 'sz-name' }, 'Custom size'), el('span', { class: 'sz-dim' }, 'px · in · ft')));
  const prev = el('button', { class: 'sz-arrow prev', title: 'Back', 'aria-label': 'Scroll sizes back', html: icon('chevRight', 20), onclick: () => track.scrollBy({ left: -track.clientWidth * 0.8 }) });
  const next = el('button', { class: 'sz-arrow next', title: 'More sizes', 'aria-label': 'Scroll sizes forward', html: icon('chevRight', 20), onclick: () => track.scrollBy({ left: track.clientWidth * 0.8 }) });
  const sync = () => { prev.hidden = track.scrollLeft < 8; next.hidden = track.scrollLeft + track.clientWidth >= track.scrollWidth - 8; };
  track.addEventListener('scroll', sync, { passive: true });
  new ResizeObserver(sync).observe(track);
  setTimeout(sync, 0);
  return el('section', { class: 'sz' }, track, prev, next);
}
function sizeItem(p) {
  // the frame keeps the format's real shape, fitted into the same little stage
  const a = p.w / p.h;
  const fw = a >= 1 ? 104 : Math.max(40, Math.round(84 * a)), fh = a >= 1 ? Math.max(40, Math.round(104 / a)) : 84;
  return el('button', { class: 'sz-item', role: 'listitem', title: `${p.label} · ${p.note || p.w + ' × ' + p.h + ' px'}`, onclick: () => UI.chooseStart(p) },
    el('span', { class: 'sz-vis' }, el('span', { class: 'sz-frame', style: { width: fw + 'px', height: fh + 'px' }, html: icon(p.icon || 'square', 22) })),
    el('span', { class: 'sz-name' }, p.short || p.label),
    el('span', { class: 'sz-dim' }, p.dpi ? (p.note || '').split(' · ')[0] : `${p.w} × ${p.h}`));
}
UI.openCreateMenu = function (anchor) {
  const box = el('div', { class: 'create-menu' }, el('div', { class: 'pop-title' }, 'Create a design'));
  for (const p of PRESETS) box.append(el('button', { class: 'cm-item', onclick: () => { closePopover(); UI.chooseStart(p); } },
    el('span', { class: 'cm-ic', html: icon(p.icon || 'square', 18) }), el('span', { class: 'cm-name' }, p.label), el('span', { class: 'cm-size' }, p.note || `${p.w} × ${p.h}`)));
  box.append(el('button', { class: 'cm-item', onclick: () => { closePopover(); UI.openCustomSize(anchor); } }, el('span', { class: 'cm-ic', html: icon('custom', 18) }), el('span', { class: 'cm-name' }, 'Custom size'), el('span', { class: 'cm-size' }, '')));
  openPopover(anchor, box, { placement: 'right', width: 320 });
};
/* ---------- sizes in pixels, inches or feet ----------
   Inches and feet become pixels at a print resolution (ppi), which is also stored on the artboard so
   PDFs come out at that physical size. Very large prints get a lower ppi so the canvas stays workable. */
const SIZE_UNITS = [['px', 'px'], ['in', 'in'], ['ft', 'ft']];
const SIZE_PPI = [[300, '300 ppi (print)'], [200, '200 ppi'], [150, '150 ppi'], [100, '100 ppi (banners)'], [72, '72 ppi']];
const SIZE_MAX_SIDE = 12000, SIZE_MAX_AREA = 64e6;
const fmtNum = (v) => String(Math.round(v * 100) / 100);
const SIZE_START = { px: [1080, 1080], in: [8.5, 11], ft: [2, 6] };   // a fresh dialog starts here in each unit
function sizeInput({ w = 1080, h = 1080, dpi = 0, unit = null, fresh = false, compact = false } = {}) {
  const st = { unit: unit || store.getRaw('sizeUnit', 'px'), ppi: { in: +store.getRaw('sizePpiIn', 300) || 300, ft: +store.getRaw('sizePpiFt', 100) || 100 } };
  if (!['px', 'in', 'ft'].includes(st.unit)) st.unit = 'px';
  const perUnit = (u) => (u === 'ft' ? 12 : 1);            // inches in one unit
  const W = el('input', { type: 'number', class: 'num num-box', 'aria-label': 'Width' });
  const H = el('input', { type: 'number', class: 'num num-box', 'aria-label': 'Height' });
  const unitSel = el('select', { class: 'select select-small szi-unit', 'aria-label': 'Units' });
  for (const [v, t] of SIZE_UNITS) unitSel.append(el('option', { value: v }, t));
  const ppiSel = el('select', { class: 'select select-small szi-ppi', 'aria-label': 'Print resolution' });
  for (const [v, t] of SIZE_PPI) ppiSel.append(el('option', { value: v }, t));
  const out = el('p', { class: 'szi-out' });
  const ppiWrap = el('label', { class: 'szi-ppi-wrap' }, el('span', {}, 'Resolution'), ppiSel);
  let touched = false;
  const setValues = (a, b) => { W.value = st.unit === 'px' ? Math.round(a) : fmtNum(a); H.value = st.unit === 'px' ? Math.round(b) : fmtNum(b); };
  const setUnit = (u) => {
    st.unit = u; unitSel.value = u;
    for (const inp of [W, H]) { inp.step = u === 'px' ? '1' : u === 'in' ? '0.25' : '0.5'; inp.min = u === 'px' ? '16' : '0.1'; }
    if (u !== 'px') ppiSel.value = String(st.ppi[u]);
    ppiWrap.hidden = u === 'px';
  };
  const read = () => {
    const u = st.unit, a = +W.value, b = +H.value;
    if (!(a > 0) || !(b > 0)) return null;
    if (u === 'px') {
      const w2 = clamp(Math.round(a), 16, SIZE_MAX_SIDE), h2 = clamp(Math.round(b), 16, SIZE_MAX_SIDE);
      return { w: w2, h: h2, dpi: 0, label: `${w2} × ${h2}`, unit: u };
    }
    const wi = a * perUnit(u), hi = b * perUnit(u);
    const want = st.ppi[u];
    const most = Math.max(10, Math.floor(Math.min(SIZE_MAX_SIDE / Math.max(wi, hi), Math.sqrt(SIZE_MAX_AREA / (wi * hi)))));
    const ppi = Math.min(want, most);
    const w2 = clamp(Math.round(wi * ppi), 16, SIZE_MAX_SIDE), h2 = clamp(Math.round(hi * ppi), 16, SIZE_MAX_SIDE);
    return { w: w2, h: h2, dpi: ppi, lowered: ppi < want ? want : 0, label: `${fmtNum(a)} × ${fmtNum(b)} ${u}`, unit: u };
  };
  function update() {
    const r = read();
    out.hidden = false;
    if (!r) { out.textContent = 'Enter a width and height.'; return; }
    out.textContent = r.unit === 'px' ? (compact ? '' : `${r.w} × ${r.h} pixels`)
      : `${r.w} × ${r.h} px at ${r.dpi} ppi` + (!r.lowered ? '' : `. Oholio Design uses ${r.dpi} ppi instead of ${r.lowered} at this size so it stays quick; ` + (r.dpi >= 150 ? 'it still prints sharp.' : 'that’s plenty for a banner or sign seen from a few feet away.'));
    out.hidden = !out.textContent;
  }
  unitSel.addEventListener('change', () => {
    const from = st.unit, to = unitSel.value, a = +W.value, b = +H.value, cur = read();
    store.setRaw('sizeUnit', to);
    setUnit(to);
    if (fresh && !touched) setValues(...SIZE_START[to]);
    else if (!cur) setValues(...SIZE_START[to]);
    else if (to === 'px') setValues(cur.w, cur.h);                                   // the pixels it would make
    else if (from === 'px') setValues(a / st.ppi[to] / perUnit(to), b / st.ppi[to] / perUnit(to));
    else setValues(a * perUnit(from) / perUnit(to), b * perUnit(from) / perUnit(to)); // same physical size
    update();
  });
  ppiSel.addEventListener('change', () => {
    st.ppi[st.unit] = +ppiSel.value;
    store.setRaw(st.unit === 'in' ? 'sizePpiIn' : 'sizePpiFt', st.ppi[st.unit]);
    update();
  });
  for (const inp of [W, H]) inp.addEventListener('input', () => { touched = true; update(); });
  const node = el('div', { class: 'szi' + (compact ? ' szi-compact' : '') },
    el('div', { class: 'szi-row' },
      el('label', { class: 'numbox' }, el('span', {}, 'W'), W), el('span', { class: 'szi-x' }, '×'),
      el('label', { class: 'numbox' }, el('span', {}, 'H'), H), unitSel),
    ppiWrap, out);
  // start: a fresh dialog shows a typical size in the remembered unit; otherwise the given size
  if (st.unit !== 'px' && dpi && SIZE_PPI.some((o) => o[0] === dpi)) st.ppi[st.unit] = dpi;
  setUnit(st.unit);
  if (fresh) setValues(...SIZE_START[st.unit]);
  else if (st.unit === 'px') setValues(w, h);
  else setValues(w / (dpi || st.ppi[st.unit]) / perUnit(st.unit), h / (dpi || st.ppi[st.unit]) / perUnit(st.unit));
  update();
  return { node, read, focus: () => W.focus() };
}
UI.openCustomSize = function () {
  const size = sizeInput({ fresh: true });
  openModal({
    title: 'Custom size',
    body: el('div', { class: 'guide-dlg' }, size.node, el('p', { class: 'help szi-help' }, 'Use inches or feet for print: flyers, posters, banners and signs. Pixels are best for screens and social media.')),
    actions: [{ label: 'Cancel' }, { label: 'Next', primary: true, onClick: () => {
      const r = size.read();
      if (!r) { toast('Enter a width and height.', 'info'); return false; }
      setTimeout(() => UI.chooseStart({ id: 'custom', label: r.unit === 'px' ? 'Custom size' : r.label, w: r.w, h: r.h, dpi: r.dpi || undefined, unit: r.unit, note: r.label }), 30);
    } }],
  });
  setTimeout(() => size.focus(), 40);
};

/* After picking a size: start from scratch, or from a template made for (or adapted to) that size */
const _tplThumbs = new Map();
function buildTemplateAt(t, w, h) {
  const ab = makeArtboard({ name: 'Artboard 1', w: t.w, h: t.h, background: t.background });
  const save = App.doc;
  App.doc = { name: t.name, artboards: [ab], active: ab.id };
  try {
    const layers = t.build();
    for (const L of layers) L.ab = ab.id;
    if (!w || (w === t.w && h === t.h)) return { ab, layers };
    const nab = makeArtboard({ name: 'Artboard 1', w, h, background: t.background });
    App.doc = { name: t.name, artboards: [nab], active: nab.id };
    resizeArtboardContent(ab, nab, layers, {});
    return { ab: nab, layers };
  } finally { App.doc = save; }
}
function templateThumbAt(t, w, h, maxSide = 320) {
  const key = `${t.id}|${w || t.w}x${h || t.h}|${maxSide}|${_fontEpoch}`;
  let c = _tplThumbs.get(key);
  if (!c) {
    const { ab, layers } = buildTemplateAt(t, w, h);
    const saveDoc = App.doc, saveLayers = App.layers;
    App.doc = { name: t.name, artboards: [ab], active: ab.id }; App.layers = layers;
    try { c = renderToCanvas(1, { abId: ab.id, maxSide }); } finally { App.doc = saveDoc; App.layers = saveLayers; }
    if (_tplThumbs.size > 120) _tplThumbs.clear();
    _tplThumbs.set(key, c);
  }
  const out = document.createElement('canvas'); out.width = c.width; out.height = c.height;
  out.getContext('2d').drawImage(c, 0, 0);
  out.className = 'tpl-canvas';
  return out;
}
/* Home: recent designs only */
UI.homeShown = 12;
UI.renderHomeMain = function (main) {
  const recent = Library.recent(UI.homeShown);
  const head = el('div', { class: 'home-row-head' }, el('h2', { class: 'home-h2' }, 'Your designs. ', el('span', { class: 'soft' }, 'Pick up where you left off.')));
  main.append(head, designGrid(recent, 'Designs you make show up here. Pick a size above to start one.'));
  // Load more at the bottom brings in the next designs right here
  const total = Library.data.designs.length;
  if (total > recent.length) {
    main.append(el('div', { class: 'home-more' }, textButton('Load more', () => { UI.homeShown += 12; UI.renderHome(); }, 'btn load-more-home'), el('span', { class: 'soft home-more-n' }, `Showing ${recent.length} of ${total}`)));
  }
};
UI.renderHomeTemplates = function () { if (UI.homeOpen()) UI.renderHome(); };
function dropTarget(node, folderId) {
  node.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/x-oholi-design')) { e.preventDefault(); node.classList.add('drop-on'); } });
  node.addEventListener('dragleave', () => node.classList.remove('drop-on'));
  node.addEventListener('drop', async (e) => {
    const id = e.dataTransfer.getData('text/x-oholi-design');
    node.classList.remove('drop-on');
    if (!id) return;
    e.preventDefault();
    // dragging one of several selected designs moves them all
    const ids = UI.picked.has(id) ? [...UI.picked] : [id];
    await Library.move(ids, folderId);
    const f = Library.data.folders.find((x) => x.id === folderId);
    const what = ids.length > 1 ? `${ids.length} designs` : '';
    toast(f ? `Moved ${what ? what + ' ' : ''}to “${f.name}”` : `Moved ${what ? what + ' ' : ''}out of the folder`);
    if (ids.length > 1) UI.picked.clear();
    UI.renderHome();
  });
}

/* ---------- picking several designs: hover a card and tick its box ---------- */
UI.picked = new Set();
UI.lastPick = null;
UI.togglePick = function (id, range = false) {
  const cards = [...document.querySelectorAll('#homeMain .dc')].map((c) => c.dataset.id);
  if (range && UI.lastPick && cards.includes(UI.lastPick) && cards.includes(id)) {
    const [a, b] = [cards.indexOf(UI.lastPick), cards.indexOf(id)].sort((x, y) => x - y);
    for (const k of cards.slice(a, b + 1)) UI.picked.add(k);
  } else if (UI.picked.has(id)) UI.picked.delete(id);
  else UI.picked.add(id);
  UI.lastPick = id;
  UI.syncPicks();
};
UI.clearPicks = function () { UI.picked.clear(); UI.lastPick = null; UI.syncPicks(); };
UI.syncPicks = function () {
  for (const id of [...UI.picked]) if (!Library.entry(id)) UI.picked.delete(id);
  for (const c of document.querySelectorAll('#homeMain .dc')) {
    const p = UI.picked.has(c.dataset.id);
    c.classList.toggle('picked', p);
    const b = c.querySelector('.dc-check'); if (b) { b.setAttribute('aria-checked', String(p)); b.title = p ? 'Unselect' : 'Select'; }
  }
  $('#home')?.classList.toggle('picking', UI.picked.size > 0);
  UI.renderPickBar();
};
UI.renderPickBar = function () {
  let bar = $('#pickBar');
  const n = UI.picked.size;
  if (!n || !UI.homeOpen()) { bar?.remove(); $('#home')?.classList.remove('picking'); return; }
  if (!bar) { bar = el('div', { class: 'pick-bar', id: 'pickBar', role: 'toolbar', 'aria-label': 'Selected designs' }); $('#home').append(bar); }
  const visible = [...document.querySelectorAll('#homeMain .dc')].map((c) => c.dataset.id);
  const allOn = visible.length && visible.every((id) => UI.picked.has(id));
  const move = textButton('Move to folder', () => { const r = move.getBoundingClientRect(); UI.movePickedMenu(r.left, r.top - 8); }, 'btn-small', 'folder');
  bar.replaceChildren(...[
    el('button', { class: 'icon-btn pick-x', title: 'Clear selection (Esc)', 'aria-label': 'Clear selection', html: icon('close', 16), onclick: () => UI.clearPicks() }),
    el('span', { class: 'pick-n' }, `${n} selected`),
    allOn ? null : textButton('Select all', () => { visible.forEach((id) => UI.picked.add(id)); UI.syncPicks(); }, 'btn-small btn-ghost'),
    el('span', { class: 'pick-sep' }),
    move,
    textButton('Delete', () => UI.deletePicked(), 'btn-small pick-del', 'trash')].filter(Boolean));
  $('#home').classList.add('picking');
};
UI.movePickedMenu = function (x, y) {
  const ids = [...UI.picked];
  const done = async (folder, label) => { await Library.move(ids, folder); UI.picked.clear(); UI.renderHome(); toast(`Moved ${ids.length} design${ids.length === 1 ? '' : 's'} ${label}`, 'ok'); };
  const anyIn = ids.some((id) => Library.entry(id)?.folder);
  const items = [
    { label: 'New folder…', run: async () => { const name = await promptBox('New folder', 'Folder name', 'New folder'); if (!name) return; const f = await Library.createFolder(name); await done(f.id, `to “${f.name}”`); } },
    ...(Library.data.folders.length ? ['-', { heading: 'Move to' }] : []),
    ...Library.data.folders.slice().sort((a, b) => a.name.localeCompare(b.name)).map((f) => ({ label: f.name, run: () => done(f.id, `to “${f.name}”`) })),
    anyIn ? '-' : null,
    anyIn ? { label: 'Take out of folders', run: () => done(null, 'out of their folders') } : null,
  ].filter(Boolean);
  showMenu(x, y, items);
  // open upward from the bar
  const m = $('#ctxMenu');
  if (m && !m.hidden) { const h = m.getBoundingClientRect().height; m.style.top = Math.max(8, y - h) + 'px'; }
};
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && UI.picked.size && UI.homeOpen() && !$('#modalBack') && $('#ctxMenu').hidden && !isTypingTarget(document.activeElement)) { e.preventDefault(); UI.clearPicks(); }
});
UI.deletePicked = async function () {
  const ids = [...UI.picked].filter((id) => Library.entry(id));
  if (!ids.length) return;
  const n = ids.length;
  const native = Library.backend?.kind === 'native';
  const text = native ? `${n === 1 ? 'This design' : `These ${n} designs`} will be removed from Your designs. Designs Oholio Design saved go to the Trash, so you can still get them back; files you opened from elsewhere stay where they are.` : `${n === 1 ? 'This design' : `These ${n} designs`} will be deleted from this browser.`;
  if (!(await confirmBox(`Delete ${n} design${n === 1 ? '' : 's'}?`, text, 'Delete', true))) return;
  await Library.removeMany(ids);
  UI.picked.clear();
  UI.renderHome();
  toast(`Deleted ${n} design${n === 1 ? '' : 's'}`);
};
UI.newFolder = async function () {
  const name = await promptBox('New folder', 'Folder name', 'Sermon series');
  if (!name) return;
  const f = await Library.createFolder(name);
  UI.home.view = 'folder'; UI.home.folder = f.id;
  UI.renderHome();
};
UI.folderMenu = function (x, y, f) {
  showMenu(x, y, [
    { label: 'Open folder', run: () => { UI.home.view = 'folder'; UI.home.folder = f.id; UI.renderHome(); } },
    { label: 'Rename…', run: async () => { const n = await promptBox('Rename folder', 'Folder name', f.name); if (n) { await Library.renameFolder(f.id, n); UI.renderHome(); } } },
    '-',
    { label: 'Delete folder', danger: true, run: async () => { if (await confirmBox('Delete folder?', `“${f.name}” will be removed. The designs inside stay in Your designs.`, 'Delete folder', true)) { await Library.deleteFolder(f.id); if (UI.home.folder === f.id) { UI.home.view = 'all'; UI.home.folder = null; } UI.renderHome(); } } },
  ]);
};
function designCard(d) {
  const open = !!Tabs.find({ libId: d.id });   // open in a tab
  const thumb = d.thumbUrl ? el('img', { src: d.thumbUrl, alt: '', draggable: 'false', loading: 'lazy' }) : el('span', { class: 'dc-noimg', html: logoImg('empty-mark') });
  const more = el('button', { class: 'dc-more', title: 'More', 'aria-label': 'More actions for ' + d.name, html: icon('more', 18) });
  const name = el('span', { class: 'dc-name', title: d.name }, d.name);
  const picked = UI.picked.has(d.id);
  const check = el('button', { class: 'dc-check', role: 'checkbox', 'aria-checked': String(picked), title: picked ? 'Unselect' : 'Select', 'aria-label': 'Select ' + d.name, html: icon('check', 15) });
  check.addEventListener('click', (e) => { e.stopPropagation(); UI.togglePick(d.id, e.shiftKey); });
  const card = el('div', { class: 'dc' + (d.missing ? ' dc-missing' : '') + (picked ? ' picked' : ''), draggable: 'true', 'data-id': d.id },
    el('button', { class: 'dc-thumb', title: d.missing ? 'This file was moved or deleted' : 'Open ' + d.name, onclick: (e) => {
      // while picking (or with Shift / ⌘), a click selects instead of opening
      if (UI.picked.size || e.shiftKey || e.metaKey || e.ctrlKey) { UI.togglePick(d.id, e.shiftKey); return; }
      if (d.missing) toast('This design’s file was moved or deleted. Find it again with ⋯ › Find File…, or remove it from the list.', 'error', 6000); else Library.openDesign(d.id);
    } }, thumb,
      open ? el('span', { class: 'dc-badge' }, 'Open now') : null),
    check,
    el('div', { class: 'dc-meta' }, name, el('span', { class: 'dc-sub' }, [d.missing ? 'File missing' : 'Edited ' + timeAgo(d.updated || d.created), d.w ? `${d.w} × ${d.h}` : null, d.pages > 1 ? `${d.pages} artboards` : null].filter(Boolean).join(' · ')),
      d.folder && UI.home.view !== 'folder' ? el('span', { class: 'dc-folder', html: icon('folder', 12) + `<span>${esc(Library.data.folders.find((f) => f.id === d.folder)?.name || '')}</span>` }) : null),
    more);
  more.addEventListener('click', (e) => { e.stopPropagation(); const r = more.getBoundingClientRect(); UI.designMenu(r.left - 160, r.bottom + 4, d); });
  card.addEventListener('contextmenu', (e) => { e.preventDefault(); UI.designMenu(e.clientX, e.clientY, d); });
  name.addEventListener('dblclick', () => renameInline(name, d.name, async (v) => { await Library.rename(d.id, v); UI.renderHome(); }));
  card.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-oholi-design', d.id); e.dataTransfer.effectAllowed = 'move'; card.classList.add('dragging'); document.body.classList.add('dragging-design'); });
  card.addEventListener('dragend', () => { card.classList.remove('dragging'); document.body.classList.remove('dragging-design'); });
  return card;
}
UI.designMenu = function (x, y, d) {
  const folders = Library.data.folders.filter((f) => f.id !== d.folder).sort((a, b) => a.name.localeCompare(b.name));
  showMenu(x, y, [
    { label: 'Open', run: () => Library.openDesign(d.id), disabled: d.missing },
    { label: 'Rename…', run: async () => { const n = await promptBox('Rename design', 'Design name', d.name); if (n) { await Library.rename(d.id, n); UI.renderHome(); } } },
    { label: 'Duplicate', run: async () => { await Library.duplicate(d.id); UI.renderHome(); toast('Duplicated'); }, disabled: d.missing },
    { label: 'Save as template…', run: () => UI.saveAsTemplate(d.id), disabled: d.missing },
    '-',
    ...folders.map((f) => ({ label: 'Move to “' + f.name + '”', run: async () => { await Library.move([d.id], f.id); UI.renderHome(); toast(`Moved to “${f.name}”`); } })),
    { label: 'Move to a new folder…', run: async () => { const n = await promptBox('New folder', 'Folder name', 'New folder'); if (!n) return; const f = await Library.createFolder(n); await Library.move([d.id], f.id); UI.renderHome(); toast(`Moved to “${n}”`); } },
    d.folder ? { label: 'Remove from folder', run: async () => { await Library.move([d.id], null); UI.renderHome(); } } : null,
    '-',
    Library.backend?.kind === 'native' && !d.missing ? { label: 'Show in Finder', run: () => Library.backend.reveal(d.id) } : null,
    Library.backend?.kind === 'native' && !d.missing ? { label: 'Move File To…', run: async () => { await Library.relocate(d.id); UI.renderHome(); } } : null,
    Library.backend?.kind === 'native' && d.missing ? { label: 'Find File…', run: async () => { await Library.locate(d.id); UI.renderHome(); } } : null,
    { label: d.missing ? 'Remove from list' : 'Delete', danger: true, run: async () => {
      const text = d.missing ? `“${d.name}” will be removed from Your designs.` : Library.backend?.kind === 'native' ? (d.owned ? `“${d.name}” will move to the Trash.` : `“${d.name}” will be removed from Your designs. The file itself stays where it is.`) : `“${d.name}” will be deleted from this browser.`;
      if (await confirmBox('Delete design?', text, 'Delete', true)) { await Library.remove(d.id); UI.renderHome(); toast('Deleted'); }
    } },
  ]);
};
function designGrid(list, emptyText) {
  if (!list.length) return el('div', { class: 'home-empty', html: `${logoImg('empty-mark')}<span>${emptyText}</span>` });
  const g = el('div', { class: 'dc-grid' });
  for (const d of list) g.append(designCard(d));
  return g;
}
function sortDesigns(list) {
  const q = UI.home.query.trim().toLowerCase();
  if (q) list = list.filter((d) => d.name.toLowerCase().includes(q));
  if (UI.home.sort === 'name') return list.slice().sort((a, b) => a.name.localeCompare(b.name));
  if (UI.home.sort === 'created') return list.slice().sort((a, b) => (b.created || 0) - (a.created || 0));
  return list.slice().sort((a, b) => (b.updated || 0) - (a.updated || 0));
}
UI.renderLibraryView = function (main) {
  const inFolder = UI.home.view === 'folder';
  const f = inFolder ? Library.data.folders.find((x) => x.id === UI.home.folder) : null;
  const search = el('input', { class: 'home-search', type: 'search', placeholder: 'Search designs', value: UI.home.query, 'aria-label': 'Search designs' });
  search.addEventListener('input', debounce(() => { UI.home.query = search.value; const g = $('#libGrid'); if (g) g.replaceChildren(designGrid(sortDesigns(inFolder ? Library.inFolder(f?.id) : Library.data.designs), 'No designs match that search.')); }, 120));
  const sort = el('select', { class: 'select select-small', 'aria-label': 'Sort designs' });
  for (const [v, t] of [['updated', 'Last edited'], ['created', 'Newest'], ['name', 'Name']]) sort.append(el('option', { value: v }, t));
  sort.value = UI.home.sort;
  sort.addEventListener('change', () => { UI.home.sort = sort.value; UI.renderHome(); });
  const tools = el('div', { class: 'lib-tools' },
    el('label', { class: 'home-search-wrap', html: icon('search', 16) }, search), sort,
    inFolder && f ? textButton('Rename', async () => { const n = await promptBox('Rename folder', 'Folder name', f.name); if (n) { await Library.renameFolder(f.id, n); UI.renderHome(); } }, 'btn-small') : textButton('New folder', () => UI.newFolder(), 'btn-small', 'folder'),
    inFolder && f ? textButton('Delete folder', () => UI.folderMenu(innerWidth / 2 - 110, 160, f), 'btn-small') : null,
    Library.backend?.kind === 'native' ? textButton('Show in Finder', () => Library.backend.reveal(null), 'btn-small btn-ghost', 'folder') : null);
  main.append(tools);
  if (!inFolder && Library.data.folders.length) {
    const fg = el('div', { class: 'folder-grid' });
    for (const fo of Library.data.folders.slice().sort((a, b) => a.name.localeCompare(b.name))) {
      const c = el('button', { class: 'folder-card', onclick: () => { UI.home.view = 'folder'; UI.home.folder = fo.id; UI.renderHome(); } },
        el('span', { class: 'fc-ic', html: icon('folder', 26) }), el('span', { class: 'fc-name' }, fo.name), el('span', { class: 'fc-count' }, `${Library.count(fo.id)} design${Library.count(fo.id) === 1 ? '' : 's'}`));
      c.addEventListener('contextmenu', (e) => { e.preventDefault(); UI.folderMenu(e.clientX, e.clientY, fo); });
      dropTarget(c, fo.id);
      fg.append(c);
    }
    main.append(el('h2', { class: 'home-h' }, 'Folders'), fg, el('h2', { class: 'home-h' }, 'All designs'));
  }
  const list = inFolder ? Library.inFolder(f?.id) : Library.data.designs;
  main.append(el('div', { id: 'libGrid' }, designGrid(sortDesigns(list), inFolder ? 'This folder is empty. Drag designs onto it in the sidebar, or use ⋯ › Move to.' : 'Designs you make are saved here automatically.')));
};
/* `named`: the name was typed for this design, so the artboard takes it too */
UI.startBlank = async function (w, h, name, dpi, named = false, unit = null) {
  if ((await Library.flush({ leaving: true })) === false) return;
  newDocument({ width: w, height: h, background: '#ffffff', name, dpi, unit, abName: named ? name : null });
  $('#home').hidden = true;
  setTool('move');
};
UI.refreshSaveState = function () {
  const b = $('#saveState');
  if (!b || !App.doc) return;
  if (App.tplEdit) {
    const d = !!App.tplEdit.dirty;
    b.classList.toggle('pending', d);
    b.title = d ? `Template changes aren’t saved yet. Press Save Template (${MOD}S).` : 'Template saved';
    b.innerHTML = icon(d ? 'cloudUp' : 'cloudOk', 17);
    return;
  }
  const saving = Library.pending();
  const fresh = !App.libId && !saving;
  b.classList.toggle('pending', saving);
  b.title = saving ? 'Saving…' : fresh ? `Not in Your designs yet. It saves as soon as you change something (or press ${MOD}S).` : Library.persistent ? 'Saved to Your designs' : 'Saved for this session';
  b.innerHTML = icon(saving || fresh ? 'cloudUp' : 'cloudOk', 17);
};
function promptBox(title, label, value = '') {
  return new Promise((res) => {
    let done = false;
    const inp = el('input', { class: 'text-input', value, 'aria-label': label });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done = true; res(inp.value.trim() || null); closeModal(); } });
    openModal({
      title, body: el('div', { class: 'ctl' }, el('label', { class: 'ctl-top' }, label), inp),
      actions: [{ label: 'Cancel', onClick: () => { done = true; res(null); } }, { label: 'OK', primary: true, onClick: () => { done = true; res(inp.value.trim() || null); } }],
      onClose: () => { if (!done) res(null); },
    });
    setTimeout(() => { inp.focus(); inp.select(); }, 40);
  });
}
