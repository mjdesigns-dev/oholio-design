/* Oholio Design — rulers, grid and guides (File › Rulers / Grid / Guides).
   Rulers measure from the active artboard's top-left corner. Drag out of a ruler to make a guide;
   drag a guide back onto a ruler to remove it. Guides belong to an artboard and are saved with it. */
'use strict';

const RULER = 20;
const GUIDE_COLOR = () => (document.documentElement.dataset.resolvedTheme === 'dark' ? '#33d1ff' : '#00a3e6');

function syncViewAids() {
  store.set('viewAids', ViewAids);
  if (isNative()) window.oholiNative.viewState?.({ ...ViewAids });
  $('#app')?.classList.toggle('has-rulers', !!ViewAids.rulers);
  requestRender();
}
function toggleViewAid(key) {
  ViewAids[key] = !ViewAids[key];
  syncViewAids();
  if (key === 'rulers' && ViewAids.rulers && App.doc && !App.doc.artboards.some((a) => a.guides?.length)) toast('Drag from a ruler onto the artboard to add a guide.');
  if (key === 'guides' && ViewAids.guides && !ViewAids.rulers && App.doc && !App.doc.artboards.some((a) => a.guides?.length)) toast('Add guides with File › Add guide…, or turn on rulers and drag from them.');
  if (key === 'grid' && ViewAids.grid) toast(`Grid on · ${gridSize(AB())} px squares. Change it in File › Grid settings…`);
}

/* ---------- grid ---------- */
function niceStep(v) {
  const steps = [1, 2, 4, 5, 8, 10, 12, 16, 20, 24, 25, 30, 32, 40, 48, 50, 60, 64, 75, 80, 100, 120, 125, 150, 200, 250, 300, 400, 500];
  return steps.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
}
function gridSize(ab) { return App.doc?.grid?.size || niceStep(Math.min(ab.w, ab.h) / 24); }
function gridEvery() { return App.doc?.grid?.every || 4; }
function drawGrid(ctx) {
  if (!ViewAids.grid || !App.doc) return;
  const z = App.view.zoom;
  const dark = document.documentElement.dataset.resolvedTheme === 'dark';
  for (const ab of App.doc.artboards) {
    let g = gridSize(ab);
    const every = gridEvery();
    let k = 1;
    while (g * k * z < 6) k *= 2;
    const p0 = docToScreen(ab.x, ab.y), p1 = docToScreen(ab.x + ab.w, ab.y + ab.h);
    ctx.save();
    ctx.beginPath(); ctx.rect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y); ctx.clip();
    const minor = dark ? 'rgba(160,175,255,0.16)' : 'rgba(84,101,255,0.13)';
    const major = dark ? 'rgba(160,175,255,0.34)' : 'rgba(84,101,255,0.3)';
    const x0 = Math.max(0, Math.floor((screenToDoc(0, 0).x - ab.x) / g)), x1 = Math.min(Math.ceil(ab.w / g), Math.ceil((screenToDoc(Stage.w, 0).x - ab.x) / g));
    const y0 = Math.max(0, Math.floor((screenToDoc(0, 0).y - ab.y) / g)), y1 = Math.min(Math.ceil(ab.h / g), Math.ceil((screenToDoc(0, Stage.h).y - ab.y) / g));
    for (const pass of [0, 1]) {
      ctx.beginPath();
      for (let i = x0; i <= x1; i++) {
        if (i % k) continue;
        const isMajor = i % every === 0;
        if ((pass === 1) !== isMajor) continue;
        const sx = Math.round(docToScreen(ab.x + i * g, 0).x) + 0.5;
        ctx.moveTo(sx, p0.y); ctx.lineTo(sx, p1.y);
      }
      for (let j = y0; j <= y1; j++) {
        if (j % k) continue;
        const isMajor = j % every === 0;
        if ((pass === 1) !== isMajor) continue;
        const sy = Math.round(docToScreen(0, ab.y + j * g).y) + 0.5;
        ctx.moveTo(p0.x, sy); ctx.lineTo(p1.x, sy);
      }
      ctx.strokeStyle = pass ? major : minor; ctx.lineWidth = 1; ctx.stroke();
    }
    ctx.restore();
  }
}

/* ---------- guides ---------- */
function allGuides() {
  const out = [];
  for (const ab of App.doc?.artboards || []) for (const g of ab.guides || []) out.push({ ab, g, v: g.axis === 'x' ? ab.x + g.pos : ab.y + g.pos });
  return out;
}
function drawGuides(ctx) {
  if (!App.doc) return;
  const col = GUIDE_COLOR();
  const live = Drag.guide;
  if (ViewAids.guides) {
    for (const { ab, g, v } of allGuides()) {
      if (live && live.g === g) continue;
      const on = ab.id === App.doc.active;
      ctx.strokeStyle = col; ctx.globalAlpha = on ? 0.95 : 0.45; ctx.lineWidth = 1;
      ctx.beginPath();
      if (g.axis === 'x') { const s = Math.round(docToScreen(v, 0).x) + 0.5; ctx.moveTo(s, 0); ctx.lineTo(s, Stage.h); }
      else { const s = Math.round(docToScreen(0, v).y) + 0.5; ctx.moveTo(0, s); ctx.lineTo(Stage.w, s); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  if (live && live.pos != null) {
    const ab = getAB(live.abId) || AB();
    const v = live.axis === 'x' ? ab.x + live.pos : ab.y + live.pos;
    const del = live.remove;
    ctx.strokeStyle = del ? (cssVar('--danger') || '#e5484d') : col; ctx.lineWidth = 1.5; ctx.setLineDash(del ? [5, 4] : []);
    ctx.beginPath();
    let lx, ly;
    if (live.axis === 'x') { const s = docToScreen(v, 0).x; ctx.moveTo(s, 0); ctx.lineTo(s, Stage.h); lx = s + 6; ly = (Stage.pointer?.y ?? 40) + 14; }
    else { const s = docToScreen(0, v).y; ctx.moveTo(0, s); ctx.lineTo(Stage.w, s); lx = (Stage.pointer?.x ?? 40) + 12; ly = s - 8; }
    ctx.stroke(); ctx.setLineDash([]);
    const label = del ? 'Remove guide' : `${live.axis === 'x' ? 'X' : 'Y'} ${Math.round(live.pos)} px`;
    ctx.font = '600 11px Satoshi, "Plus Jakarta Sans", system-ui, sans-serif';
    const tw = ctx.measureText(label).width + 12;
    ctx.fillStyle = del ? (cssVar('--danger') || '#e5484d') : col;
    ctx.beginPath(); ctx.roundRect(lx, ly - 13, tw, 18, 5); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.textBaseline = 'middle'; ctx.fillText(label, lx + 6, ly - 4);
  }
}
function rulerHit(p) {
  if (!ViewAids.rulers || !App.doc) return null;
  if (p.y < RULER && p.x < RULER) return 'corner';
  if (p.y < RULER) return 'top';
  if (p.x < RULER) return 'left';
  return null;
}
function guideHit(p) {
  if (!ViewAids.guides || ViewAids.lockGuides || !App.doc) return null;
  let best = null;
  for (const it of allGuides()) {
    const d = it.g.axis === 'x' ? Math.abs(docToScreen(it.v, 0).x - p.x) : Math.abs(docToScreen(0, it.v).y - p.y);
    if (d <= 4 && (!best || d < best.d)) best = { ...it, d };
  }
  return best;
}
function startGuideDrag(kind, p, d) {
  if (kind === 'corner') return false;
  const ab = abAt(d.x, d.y) || AB();
  if (!ViewAids.guides) { ViewAids.guides = true; syncViewAids(); }
  Drag.mode = 'guide';
  Drag.guide = { axis: kind === 'top' ? 'y' : 'x', abId: ab.id, pos: null, isNew: true };
  return true;
}
function startGuideMove(hit) {
  Drag.mode = 'guide';
  Drag.guide = { axis: hit.g.axis, abId: hit.ab.id, pos: hit.g.pos, g: hit.g, isNew: false };
}
function guideDrag(p, d) {
  const G = Drag.guide; if (!G) return;
  const ab = getAB(G.abId) || AB();
  let v = G.axis === 'x' ? d.x - ab.x : d.y - ab.y;
  const snap = 5 / App.view.zoom;
  const cand = G.axis === 'x' ? [0, ab.w / 2, ab.w] : [0, ab.h / 2, ab.h];
  if (ViewAids.grid) { const g = gridSize(ab); cand.push(Math.round(v / g) * g); }
  for (const c of cand) if (Math.abs(v - c) <= snap) { v = c; break; }
  G.pos = Math.round(v * 10) / 10;
  G.remove = ViewAids.rulers ? (G.axis === 'x' ? p.x < RULER : p.y < RULER) : false;
  requestRender();
}
function guideUp() {
  const G = Drag.guide;
  Drag.guide = null;
  if (!G || G.pos == null) { requestRender(); return; }
  const ab = getAB(G.abId) || AB();
  ab.guides = ab.guides || [];
  if (G.isNew) {
    if (G.remove) { requestRender(); return; }
    ab.guides.push({ id: uid('gd'), axis: G.axis, pos: G.pos });
    commit('Add guide');
  } else if (G.remove) {
    ab.guides = ab.guides.filter((g) => g !== G.g);
    commit('Remove guide');
  } else if (G.g.pos !== G.pos) { G.g.pos = G.pos; commit('Move guide'); }
  requestRender();
}
function clearGuides(all = false) {
  if (!App.doc) return;
  const list = all ? App.doc.artboards : [AB()];
  const n = list.reduce((m, a) => m + (a.guides?.length || 0), 0);
  if (!n) { toast('There are no guides to clear.'); return; }
  for (const a of list) a.guides = [];
  commit('Clear guides');
  requestRender();
}
/* snapping candidates for moving layers */
function guideSnapLines(ab) {
  const xs = [], ys = [];
  if (ViewAids.guides && ViewAids.snapGrid) for (const g of ab.guides || []) (g.axis === 'x' ? xs : ys).push((g.axis === 'x' ? ab.x : ab.y) + g.pos);
  return { xs, ys };
}
function gridSnap(ab, v, axis) {
  if (!ViewAids.grid || !ViewAids.snapGrid) return null;
  const g = gridSize(ab), o = axis === 'x' ? ab.x : ab.y;
  return o + Math.round((v - o) / g) * g;
}

/* ---------- rulers ---------- */
function drawRulers(ctx) {
  if (!ViewAids.rulers || !App.doc) return;
  const z = App.view.zoom, A = AB();
  const dark = document.documentElement.dataset.resolvedTheme === 'dark';
  const bg = cssVar('--panel') || '#fff', bg2 = cssVar('--panel-2') || '#f5f7ff', line = cssVar('--line-2') || '#d6dbf1', ink = cssVar('--muted') || '#5b618e';
  const accent = cssVar('--primary') || '#5465ff';
  ctx.save();
  ctx.fillStyle = bg2;
  ctx.fillRect(0, 0, Stage.w, RULER); ctx.fillRect(0, 0, RULER, Stage.h);
  // the active artboard's extent is brighter
  const a0 = docToScreen(A.x, A.y), a1 = docToScreen(A.x + A.w, A.y + A.h);
  ctx.fillStyle = bg;
  ctx.fillRect(a0.x, 0, a1.x - a0.x, RULER); ctx.fillRect(0, a0.y, RULER, a1.y - a0.y);
  // selection extent
  const sb = selectedLayers().length ? selectionBounds() : null;
  if (sb) {
    const s0 = docToScreen(sb.x, sb.y), s1 = docToScreen(sb.x + sb.w, sb.y + sb.h);
    ctx.fillStyle = rgba(accent, dark ? 0.32 : 0.16);
    ctx.fillRect(s0.x, 0, s1.x - s0.x, RULER); ctx.fillRect(0, s0.y, RULER, s1.y - s0.y);
  }
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000];
  const step = steps.find((s) => s * z >= 54) || 20000;
  const div = step * z / 10 >= 5 ? 10 : step * z / 5 >= 5 ? 5 : 2;
  const minor = step / div;
  ctx.font = '500 9.5px ' + (cssVar('--mono') || 'monospace');
  ctx.fillStyle = ink; ctx.strokeStyle = line; ctx.lineWidth = 1;
  ctx.textBaseline = 'top';
  // top
  ctx.beginPath();
  let v = Math.floor((screenToDoc(RULER, 0).x - A.x) / minor) * minor;
  const vEnd = screenToDoc(Stage.w, 0).x - A.x;
  for (let i = 0; v <= vEnd && i < 4000; v += minor, i++) {
    const sx = Math.round(docToScreen(A.x + v, 0).x) + 0.5;
    const isMajor = Math.abs(v / step - Math.round(v / step)) < 1e-6;
    const half = !isMajor && div === 10 && Math.abs((v / step) * 2 - Math.round((v / step) * 2)) < 1e-6;
    const h = isMajor ? RULER : half ? 8 : 5;
    ctx.moveTo(sx, RULER - h); ctx.lineTo(sx, RULER);
    if (isMajor && sx > RULER) ctx.fillText(String(Math.round(v)), sx + 3, 2);
  }
  // left
  v = Math.floor((screenToDoc(0, RULER).y - A.y) / minor) * minor;
  const hEnd = screenToDoc(0, Stage.h).y - A.y;
  for (let i = 0; v <= hEnd && i < 4000; v += minor, i++) {
    const sy = Math.round(docToScreen(0, A.y + v).y) + 0.5;
    const isMajor = Math.abs(v / step - Math.round(v / step)) < 1e-6;
    const half = !isMajor && div === 10 && Math.abs((v / step) * 2 - Math.round((v / step) * 2)) < 1e-6;
    const w = isMajor ? RULER : half ? 8 : 5;
    ctx.moveTo(RULER - w, sy); ctx.lineTo(RULER, sy);
    if (isMajor && sy > RULER) { ctx.save(); ctx.translate(2, sy + 3); ctx.rotate(-Math.PI / 2); ctx.textBaseline = 'top'; ctx.textAlign = 'right'; ctx.fillText(String(Math.round(v)), 0, 0); ctx.restore(); }
  }
  ctx.stroke();
  // edges + pointer marks
  ctx.beginPath(); ctx.moveTo(0, RULER + 0.5); ctx.lineTo(Stage.w, RULER + 0.5); ctx.moveTo(RULER + 0.5, 0); ctx.lineTo(RULER + 0.5, Stage.h); ctx.strokeStyle = line; ctx.stroke();
  const P = Stage.pointer;
  if (P && P.inside) {
    ctx.strokeStyle = accent; ctx.beginPath();
    ctx.moveTo(Math.round(P.x) + 0.5, 0); ctx.lineTo(Math.round(P.x) + 0.5, RULER);
    ctx.moveTo(0, Math.round(P.y) + 0.5); ctx.lineTo(RULER, Math.round(P.y) + 0.5); ctx.stroke();
  }
  // corner
  ctx.fillStyle = bg; ctx.fillRect(0, 0, RULER, RULER);
  ctx.strokeStyle = line; ctx.strokeRect(0.5, 0.5, RULER, RULER);
  ctx.fillStyle = ink; ctx.font = '700 8px ' + (cssVar('--mono') || 'monospace'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('px', RULER / 2, RULER / 2 + 0.5);
  ctx.restore();
}

/* ---------- dialogs ---------- */
UI.openAddGuide = function () {
  if (!App.doc) return;
  const A = AB();
  let axis = 'y';
  const pos = el('input', { type: 'number', class: 'num num-box', value: Math.round(A.h / 2), 'aria-label': 'Position' });
  const seg = el('div', { class: 'seg' });
  const setAxis = (a) => { axis = a; $$('.seg-btn', seg).forEach((b) => b.classList.toggle('on', b.dataset.v === a)); pos.value = Math.round(a === 'x' ? A.w / 2 : A.h / 2); };
  for (const [v, t] of [['y', 'Horizontal'], ['x', 'Vertical']]) seg.append(el('button', { class: 'seg-btn', 'data-v': v, onclick: () => setAxis(v) }, t));
  setAxis('y');
  const margin = el('input', { type: 'number', class: 'num num-box', value: Math.round(Math.min(A.w, A.h) * 0.06), 'aria-label': 'Margin' });
  const addMany = (list, label) => {
    A.guides = A.guides || [];
    for (const [ax, p] of list) if (!A.guides.some((g) => g.axis === ax && Math.abs(g.pos - p) < 0.5)) A.guides.push({ id: uid('gd'), axis: ax, pos: Math.round(p * 10) / 10 });
    if (!ViewAids.guides) ViewAids.guides = true;
    syncViewAids(); commit(label); closeModal();
  };
  const body = el('div', { class: 'guide-dlg' },
    el('p', { class: 'modal-text' }, `Guides for “${A.name}” (${A.w} × ${A.h}). Positions are measured from the artboard’s top-left corner.`),
    el('div', { class: 'ctl' }, el('div', { class: 'ctl-top' }, el('label', {}, 'Direction')), seg),
    el('label', { class: 'numbox' }, el('span', {}, 'Position (px)'), pos),
    el('div', { class: 'ctl' }, el('div', { class: 'ctl-top' }, el('label', {}, 'Quick guides')),
      el('div', { class: 'btn-row-text' },
        textButton('Center lines', () => addMany([['x', A.w / 2], ['y', A.h / 2]], 'Add center guides'), 'btn-small'),
        textButton('Thirds', () => addMany([['x', A.w / 3], ['x', A.w * 2 / 3], ['y', A.h / 3], ['y', A.h * 2 / 3]], 'Add thirds guides'), 'btn-small'))),
    el('div', { class: 'row' }, el('label', { class: 'numbox' }, el('span', {}, 'Margin (px)'), margin),
      textButton('Add margins', () => { const m = clamp(+margin.value || 0, 0, Math.min(A.w, A.h) / 2); addMany([['x', m], ['x', A.w - m], ['y', m], ['y', A.h - m]], 'Add margin guides'); }, 'btn-small')));
  openModal({
    title: 'Add guide', body,
    actions: [{ label: 'Cancel' }, { label: 'Add guide', primary: true, onClick: () => { const p = clamp(+pos.value || 0, -100000, 100000); addMany([[axis, p]], 'Add guide'); } }],
  });
};
UI.openGridSettings = function () {
  if (!App.doc) return;
  const A = AB();
  const size = el('input', { type: 'number', class: 'num num-box', value: gridSize(A), min: 2, max: 2000, 'aria-label': 'Grid size' });
  const every = el('input', { type: 'number', class: 'num num-box', value: gridEvery(), min: 1, max: 20, 'aria-label': 'Major line every' });
  const presets = el('div', { class: 'btn-row-text' }, ...[8, 10, 20, 40, 50, 100].map((v) => textButton(v + ' px', () => { size.value = v; }, 'btn-small')));
  openModal({
    title: 'Grid settings',
    body: el('div', { class: 'guide-dlg' },
      el('label', { class: 'numbox' }, el('span', {}, 'Square size (px)'), size), presets,
      el('label', { class: 'numbox' }, el('span', {}, 'Darker line every'), every),
      el('p', { class: 'help' }, 'Moving layers snaps to the grid while it’s showing. Turn snapping off in File › Snap to grid and guides.')),
    actions: [{ label: 'Cancel' }, { label: 'Apply', primary: true, onClick: () => {
      App.doc.grid = { size: clamp(+size.value || 20, 2, 2000), every: clamp(Math.round(+every.value || 4), 1, 20) };
      ViewAids.grid = true; syncViewAids(); commit('Grid settings');
    } }],
  });
};
