/* Oholio Design — Resize: copy a design into other formats.
   Each new size becomes its own design in Your designs; the original stays as it is.
   Layout rules: full-bleed backgrounds cover the new size, edge-to-edge bands stretch along their edge,
   everything else scales evenly and keeps its place relative to the artboard (and to edges it touches). */
'use strict';

/* Keep a photo's content undistorted when its box changes shape: re-crop around the same center. */
function refitImageCrop(L, newW, newH) {
  if (L.frame && !L.placeholder) { const c0 = { ...imgCrop(L) }, w0 = L.w, h0 = L.h; L.w = newW; L.h = newH; refitFrame(L, c0, w0, h0); return; }
  const c = imgCrop(L);
  const sc = c.w / L.w;
  let cw = newW * sc, ch = newH * sc;
  const fit = Math.min(1, L.src.width / cw, L.src.height / ch);
  cw *= fit; ch *= fit;
  const cx = c.x + c.w / 2, cy = c.y + c.h / 2;
  L.crop = { x: clamp(cx - cw / 2, 0, L.src.width - cw), y: clamp(cy - ch / 2, 0, L.src.height - ch), w: cw, h: ch };
  L.w = newW; L.h = newH;
}
function scaleLayerBy(L, k) {
  if (L.type === 'text') { L.size = Math.max(1, L.size * k); if (L.pathText?.pts) L.pathText.pts = L.pathText.pts.map(([x, y]) => [x * k, y * k]); measureTextLayer(L); return; }
  L.w = Math.max(0.5, L.w * k); L.h = Math.max(0.5, L.h * k);
  if (L.type === 'shape') { L.strokeWidth *= k; L.radius *= k; }
  if (L.type === 'image' && L.frameBorder) L.frameBorder.width *= k;
}
const nearlyUpright = (L) => { const r = ((L.rot % 180) + 180) % 180; return r < 0.5 || r > 179.5; };

/* layers: clones belonging to `ab` (old geometry). Returns nothing; edits layers in place to fit `nab`. */
function resizeArtboardContent(ab, nab, layers, groups) {
  const ow = ab.w, oh = ab.h, nw = nab.w, nh = nab.h;
  const kx = nw / ow, ky = nh / oh, s = Math.min(kx, ky), S = Math.max(kx, ky);
  const units = [];
  const seen = new Set();
  for (const L of layers) {
    if (seen.has(L.id)) continue;
    if (L.group && groups[L.group]) { const m = layers.filter((l) => l.group === L.group); m.forEach((x) => seen.add(x.id)); units.push(m); }
    else { seen.add(L.id); units.push([L]); }
  }
  const geo = new Map(units.map((u) => { const b0 = unionBounds(u.map(layerAABB)); return [u, { x: b0.x - ab.x, y: b0.y - ab.y, w: b0.w, h: b0.h }]; }));
  const isBand = (b) => b.w >= ow * 0.9 || b.h >= oh * 0.9;
  const mid = Math.sqrt(kx * ky);
  /* An element alone in its row (or column) can grow into the new space without bumping a neighbor. */
  const growth = (u, bb) => {
    if (Math.abs(kx - ky) < 1e-3 || isBand(bb)) return s;
    const rowWise = kx < ky;
    const crowded = units.some((v) => {
      if (v === u) return false;
      const o = geo.get(v);
      if (isBand(o)) return false;
      return rowWise ? (o.y < bb.y + bb.h && o.y + o.h > bb.y) : (o.x < bb.x + bb.w && o.x + o.w > bb.x);
    });
    if (crowded) return s;
    return clamp(Math.min(mid, (nw * 0.92) / bb.w, (nh * 0.92) / bb.h), s, S);
  };
  for (const u of units) {
    const bb = geo.get(u);
    const cx = bb.x + bb.w / 2, cy = bb.y + bb.h / 2;
    const single = u.length === 1 ? u[0] : null;
    const isText = !!single && single.type === 'text';
    const canStretch = !!single && !isText && nearlyUpright(single) && (single.type === 'shape' || single.type === 'vector' || (single.type === 'image' && !single.drawing));
    const fullW = bb.w >= ow * 0.9, fullH = bb.h >= oh * 0.9;
    const g = growth(u, bb);
    let sx = g, sy = g, ncx, ncy;
    if (fullW && fullH && !isText) {
      // background: cover the new artboard
      if (canStretch) { sx = kx; sy = ky; } else { sx = sy = S; }
      ncx = cx * kx; ncy = cy * ky;
    } else {
      // edge-to-edge bands stretch along their edge and keep a balanced thickness
      if (fullW && !isText && canStretch) { sx = kx; sy = clamp(mid, s, S); }
      else if (fullH && !isText && canStretch) { sx = clamp(mid, s, S); sy = ky; }
      const W = bb.w * sx, H = bb.h * sy;
      // horizontal placement
      const L0 = bb.x <= ow * 0.03, R0 = bb.x + bb.w >= ow * 0.97;
      if (fullW && sx === kx) ncx = bb.x * kx + W / 2;
      else if (L0 && !R0) ncx = Math.max(0, bb.x) * sx + W / 2;
      else if (R0 && !L0) ncx = nw - Math.max(0, ow - (bb.x + bb.w)) * sx - W / 2;
      else ncx = cx * kx;
      // vertical placement
      const T0 = bb.y <= oh * 0.03, B0 = bb.y + bb.h >= oh * 0.97;
      if (fullH && sy === ky) ncy = bb.y * ky + H / 2;
      else if (T0 && !B0) ncy = Math.max(0, bb.y) * sy + H / 2;
      else if (B0 && !T0) ncy = nh - Math.max(0, oh - (bb.y + bb.h)) * sy - H / 2;
      else ncy = cy * ky;
      // keep it on the artboard when it fits
      if (W <= nw) ncx = clamp(ncx, W / 2, nw - W / 2);
      if (H <= nh) ncy = clamp(ncy, H / 2, nh - H / 2);
    }
    if (single && sx !== sy) {
      const L = single;
      const nwid = L.w * sx, nhei = L.h * sy;
      if (L.type === 'image') refitImageCrop(L, nwid, nhei);
      else { L.w = nwid; L.h = nhei; if (L.type === 'shape') { L.strokeWidth *= Math.min(sx, sy); L.radius *= Math.min(sx, sy); } }
      L.cx = nab.x + ncx; L.cy = nab.y + ncy;
    } else {
      const k = sx;
      for (const L of u) {
        const rx = (L.cx - ab.x) - cx, ry = (L.cy - ab.y) - cy;
        scaleLayerBy(L, k);
        L.cx = nab.x + ncx + rx * k; L.cy = nab.y + ncy + ry * k;
      }
    }
    for (const L of u) L.ab = nab.id;
  }
}

/* Build a resized copy of the open design (all artboards → w × h). */
function buildResizedDesign(w, h, { scale = true, dpi, unit } = {}) {
  const groups = JSON.parse(JSON.stringify(App.groups));
  const artboards = [];
  const layers = [];
  let x = 0;
  const gap = Math.max(80, Math.round(Math.min(w, h) * 0.12));
  for (const ab of App.doc.artboards) {
    const nab = makeArtboard({ name: ab.name, x, y: 0, w, h, background: ab.background, dpi: dpi || ab.dpi || 0, unit: unit || (dpi ? null : ab.unit) });
    nab.guides = (ab.guides || []).map((g) => ({ ...g, id: uid('gd'), pos: Math.round(g.pos * (g.axis === 'x' ? w / ab.w : h / ab.h) * 10) / 10 }));
    x += w + gap;
    artboards.push(nab);
    const mine = App.layers.filter((l) => l.ab === ab.id).map((l) => cloneLayerState(l));
    for (const L of mine) if (L.type === 'text') measureTextLayer(L);
    if (scale) resizeArtboardContent(ab, nab, mine, groups);
    else for (const L of mine) { L.cx += nab.x - ab.x + (w - ab.w) / 2; L.cy += nab.y - ab.y + (h - ab.h) / 2; L.ab = nab.id; }
    layers.push(...mine);
  }
  return { artboards, layers, groups, grid: App.doc.grid ? { ...App.doc.grid } : undefined };
}

async function createResizedCopies(targets, { scale = true } = {}) {
  if (!App.doc || !targets.length) return;
  if (App.editingTextId) commitTextEdit();
  if (App.tplEdit && (await Library.flush({ leaving: true })) === false) return;
  if (App.crop) applyCrop();
  busy(true, targets.length > 1 ? `Making ${targets.length} resized copies…` : 'Making a resized copy…');
  await nextFrame();
  try {
    // the original is saved first so it’s safe in Your designs
    await Library.save({ quiet: true, force: !App.libId || Library.pending() });
    const origName = App.doc.name, folder = App.libFolder;
    const made = targets.map((t) => ({ ...buildResizedDesign(t.w, t.h, { scale, dpi: t.dpi, unit: t.unit }), name: `${origName} · ${t.label}` }));
    for (let i = 1; i < made.length; i++) {
      const m = made[i];
      await saveDetachedDesign({ name: m.name, artboards: m.artboards, layers: m.layers, groups: m.groups, folder });
    }
    const first = made[0];
    newDocument({ name: first.name, artboards: first.artboards, layers: first.layers, groups: first.groups, place: false });
    if (first.grid) App.doc.grid = first.grid;
    App.libFolder = folder;
    Library.seq = 1;
    await Library.save({ quiet: true, force: true });
    await Library.refresh();
    fitView(App.doc.artboards.length > 1 ? 'all' : 'active');
    const rest = made.length - 1;
    toast(`Saved as a new design: “${first.name}”${rest ? ` (+${rest} more in Your designs)` : ''}. “${origName}” is unchanged.`, 'ok', 6500);
  } catch (err) {
    console.error(err);
    toast('Couldn’t make the resized copy: ' + (err?.message || err), 'error', 6000);
  } finally { busy(false); }
}

UI.openReframe = function () {
  if (!App.doc) return;
  const A = AB();
  const chosen = new Map();
  const list = el('div', { class: 'preset-list preset-list-check' });
  const label = el('span', {}, 'Create copy');
  const refresh = () => {
    const n = chosen.size;
    label.textContent = n > 1 ? `Create ${n} copies` : 'Create copy';
    createBtn.disabled = !n;
  };
  const addRow = (p, isCustom = false) => {
    const cb = el('input', { type: 'checkbox', 'aria-label': p.label });
    const current = p.w === A.w && p.h === A.h;
    const b = el('label', { class: 'preset-row' + (current ? ' current' : '') },
      cb, el('span', { class: 'ar', style: { aspectRatio: `${p.w} / ${p.h}` } }), el('span', { class: 'pr-name' }, p.label), el('span', { class: 'pr-size' }, current ? 'Current size' : (p.note || `${p.w} × ${p.h}`)));
    cb.addEventListener('change', () => { if (cb.checked) chosen.set(p.id, p); else chosen.delete(p.id); b.classList.toggle('on', cb.checked); refresh(); });
    if (isCustom) { cb.checked = true; chosen.set(p.id, p); b.classList.add('on'); }
    list.append(b);
  };
  for (const p of PRESETS) addRow(p);
  const size = sizeInput({ w: A.w, h: A.h, dpi: A.dpi || 0, unit: abUnit(A), compact: true });
  const addCustom = textButton('Add size', () => {
    const r = size.read();
    if (!r) { toast('Enter a width and height.', 'info'); return; }
    addRow({ id: 'c' + r.w + 'x' + r.h + uid(''), label: r.label, w: r.w, h: r.h, dpi: r.dpi || undefined, unit: r.unit, note: r.unit === 'px' ? undefined : `${r.label} · ${r.w} × ${r.h} px` }, true);
    refresh();
  }, 'btn-small', 'plus');
  const scale = el('input', { type: 'checkbox', checked: true });
  const createBtn = el('button', { class: 'btn btn-primary', disabled: true, onclick: async () => {
    const targets = [...chosen.values()];
    closeModal();
    await createResizedCopies(targets, { scale: scale.checked });
  } }, label);
  const body = el('div', { class: 'reframe' },
    el('p', { class: 'modal-text' }, 'Pick one or more sizes. Oholio Design resizes the whole design to fit each one and saves it as a new design in Your designs. This design stays exactly as it is.'),
    list,
    el('div', { class: 'row reframe-custom' }, el('span', { class: 'ctl-top' }, 'Custom'), size.node, addCustom),
    el('label', { class: 'opt-check' }, scale, el('span', {}, 'Resize and rearrange the content to fit (recommended)')));
  const box = openModal({ title: 'Resize to another format', body, wide: true, actions: [{ label: 'Cancel' }] });
  box.parentElement.querySelector('.modal-foot').append(createBtn);
  refresh();
};
