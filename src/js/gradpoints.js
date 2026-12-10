/* Oholio Design — "Points" gradients (Fill › Points).
   Colors pinned to spots on a shape and blended between them, like Illustrator's freeform gradient.
   In the Fill panel, a small preview shows the points: click an empty spot to add one, drag to move it, click a
   point to choose its color, double-click it to remove it. "Edit on the design" does the same right on the shape:
   click inside it to add a point, drag points around, Delete removes the chosen point, Escape or a click outside
   the shape finishes. Points are stored as fill.points [{x, y, color}] with x and y from 0 to 1 across the box. */
'use strict';

const GP = { id: null, on: false, sel: 0 };

/* the fill a layer's Points gradient lives in (shapes, and vector shapes made of one path) */
function gpFillOf(L) {
  if (!L) return null;
  if (L.type === 'shape') return L.fill || null;
  if (L.type === 'vector' && L.paths?.length === 1 && !L.traced) return L.paths[0].fill || null;
  return null;
}
function gpLayer() {
  const L = selectedLayer();
  return L && L.id === GP.id && gpFillOf(L)?.type === 'points' ? L : null;
}
function gpEditing() {
  if (GP.on && selectedLayer()?.id !== GP.id) GP.on = false;     // picking something else finishes
  return GP.on && !!gpLayer() && App.tool === 'move' && !App.crop && !App.editingTextId;
}
/* starting points when a fill turns into Points: the colors it had, plus two lighter and darker ones */
function gpSeed(f) {
  const a = f.color && f.color !== 'transparent' ? f.color : BRAND.colors.secondary;
  const b = f.color2 && f.color2 !== 'transparent' ? f.color2 : BRAND.colors.primary;
  f.points = [
    { x: 0.18, y: 0.2, color: a },
    { x: 0.82, y: 0.22, color: BRAND.colors.accent },
    { x: 0.25, y: 0.82, color: b },
    { x: 0.8, y: 0.78, color: mixHex(a, '#ffffff', 0.55) },
  ];
  if (f.smooth == null) f.smooth = 50;
  GP.sel = 0;
}
function gpStart(L, on = true) {
  GP.id = L.id; GP.on = on;
  const f = gpFillOf(L);
  if (f && (!f.points || !f.points.length)) gpSeed(f);
  GP.sel = clamp(GP.sel, 0, Math.max(0, (f?.points?.length || 1) - 1));
  requestRender();
}
function gpStop() { if (!GP.on) return false; GP.on = false; requestRender(); UI.refreshProps?.(true); return true; }
function gpSelected(f) { return f?.points?.[GP.sel] || null; }
/* the color pickers and brand chips set the chosen point's color */
function gpSetColor(f, c) { const p = gpSelected(f); if (p) p.color = c; }
/* a fill's "main color" changed from elsewhere (brand chip, color picker tool) */
function fillSetColor(f, c) {
  if (!f) return;
  if (f.type === 'points') { gpSetColor(f, c); return; }
  f.color = c;
  if (f.type === 'none') f.type = 'solid';
}

/* where a point sits on the canvas */
function gpScreen(L, p) { const q = localToDoc(L, (p.x - 0.5) * L.w, (p.y - 0.5) * L.h); return docToScreen(q.x, q.y); }
function gpUV(L, d) { const q = docToLocal(L, d.x, d.y); return { x: clamp(q.x / L.w + 0.5, 0, 1), y: clamp(q.y / L.h + 0.5, 0, 1) }; }
function gpHit(L, f, p) {
  let best = -1, bd = 11;
  (f.points || []).forEach((pt, i) => { const s = gpScreen(L, pt); const dd = Math.hypot(s.x - p.x, s.y - p.y); if (dd <= bd) { bd = dd; best = i; } });
  return best;
}
function gpAdd(f, uv, aspect) {
  const color = pointsColorAt(f, uv.x, uv.y, aspect);
  f.points.push({ x: uv.x, y: uv.y, color });
  GP.sel = f.points.length - 1;
}
function gpRemove(f, i = GP.sel) {
  if (!f?.points || f.points.length <= 1) { toast('A Points gradient needs at least one point.', 'info', 2600); return false; }
  f.points.splice(i, 1);
  GP.sel = clamp(GP.sel >= i ? GP.sel - 1 : GP.sel, 0, f.points.length - 1);
  return true;
}

/* ---------- on the canvas ---------- */
function gpPointerDown(e, p, d) {
  if (!gpEditing() || e.button !== 0 || e.altKey || e.metaKey || e.ctrlKey) return false;
  const L = gpLayer(), f = gpFillOf(L);
  const i = gpHit(L, f, p);
  if (i >= 0) {
    GP.sel = i;
    Drag.mode = 'gpDrag'; Drag.gp = { L, f, i };
    UI.syncProps(); requestRender();
    return true;
  }
  if (hitLayer(L, d.x, d.y, 2 / App.view.zoom)) {
    gpAdd(f, gpUV(L, d), L.w / Math.max(1, L.h));
    Drag.mode = 'gpDrag'; Drag.gp = { L, f, i: GP.sel, added: true };
    touchFill(L); requestRender(); UI.syncProps();
    return true;
  }
  gpStop();        // a click outside the shape finishes editing points and does what it normally does
  return false;
}
function gpPointerMove(d) {
  const g = Drag.gp; if (!g) return;
  const uv = gpUV(g.L, d);
  g.f.points[g.i].x = uv.x; g.f.points[g.i].y = uv.y;
  touchFill(g.L); requestRender(); UI.syncProps?.();
}
function gpPointerUp() {
  const g = Drag.gp; Drag.gp = null;
  if (g && (Drag.moved || g.added)) commit(g.added ? 'Add gradient point' : 'Move gradient point');
}
function gpKeyDown(e) {
  if (!gpEditing()) return false;
  if (e.key === 'Escape') { e.preventDefault(); gpStop(); return true; }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    const L = gpLayer(), f = gpFillOf(L);
    if (gpRemove(f)) { touchFill(L); commit('Remove gradient point'); UI.syncProps(); requestRender(); }
    return true;
  }
  return false;
}
/* vector shapes keep a drawn copy of each path; a changed fill needs it redrawn */
function touchFill(L) { if (L?.type === 'vector' && typeof touchPath === 'function') L.paths.forEach(touchPath); }
function drawGradientPointsOverlay(ctx, accent) {
  if (!gpEditing()) return;
  const L = gpLayer(), f = gpFillOf(L);
  (f.points || []).forEach((pt, i) => {
    const s = gpScreen(L, pt), on = i === GP.sel, r = on ? 9 : 7;
    ctx.beginPath(); ctx.arc(s.x, s.y, r + 2, 0, Math.PI * 2); ctx.fillStyle = on ? accent : 'rgba(0,0,0,.28)'; ctx.fill();
    ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.beginPath(); ctx.arc(s.x, s.y, r - 2.5, 0, Math.PI * 2);
    ctx.fillStyle = pt.color === 'transparent' ? '#ffffff' : pt.color; ctx.fill();
    if (pt.color === 'transparent') { ctx.strokeStyle = '#e5484d'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(s.x - 4, s.y + 4); ctx.lineTo(s.x + 4, s.y - 4); ctx.stroke(); }
  });
}

/* ---------- in the Fill panel ---------- */
function gradientPointsControls(f, L, commitLabel, w) {
  if (!f.points || !f.points.length) gpSeed(f);
  GP.sel = clamp(GP.sel, 0, f.points.length - 1);
  const aspect = L ? L.w / Math.max(1, L.h) : 1;
  const PW = 248, PH = Math.round(clamp(PW / aspect, 90, 200));
  const cv = el('canvas', { class: 'gp-pad-canvas', width: PW * 2, height: PH * 2, style: { width: PW + 'px', height: PH + 'px' }, 'aria-label': 'Gradient points. Click to add a point, drag to move it, double-click to remove it.' });
  const pad = el('div', { class: 'gp-pad', style: { width: PW + 'px' } }, cv);
  const changed = () => { w?.(); if (L) touchFill(L); requestRender(); };
  const draw = () => {
    const x = cv.getContext('2d');
    x.setTransform(2, 0, 0, 2, 0, 0);
    x.clearRect(0, 0, PW, PH);
    x.save(); x.beginPath(); x.roundRect(0, 0, PW, PH, 10); x.clip();
    const c = pointsGradientCanvas(f, PW, PH, 160, 0);
    x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, PW, PH);
    x.restore();
    f.points.forEach((pt, i) => {
      const px = pt.x * PW, py = pt.y * PH, on = i === GP.sel, r = on ? 8 : 6;
      x.beginPath(); x.arc(px, py, r + 2, 0, Math.PI * 2); x.fillStyle = on ? (cssVar('--primary') || '#0b8433') : 'rgba(0,0,0,.3)'; x.fill();
      x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.fillStyle = '#fff'; x.fill();
      x.beginPath(); x.arc(px, py, r - 2.5, 0, Math.PI * 2); x.fillStyle = pt.color === 'transparent' ? '#fff' : pt.color; x.fill();
    });
  };
  bind(draw);
  const uvOf = (e) => { const r = cv.getBoundingClientRect(); return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) }; };
  const hitPad = (e) => { const r = cv.getBoundingClientRect(); let best = -1, bd = 10; f.points.forEach((pt, i) => { const dd = Math.hypot(pt.x * r.width + r.left - e.clientX, pt.y * r.height + r.top - e.clientY); if (dd <= bd) { bd = dd; best = i; } }); return best; };
  let drag = null;
  const lastDown = GP.lastDown || (GP.lastDown = { i: -1, t: 0 });   // kept outside the panel, which can be rebuilt between clicks
  cv.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    cv.setPointerCapture(e.pointerId);
    let i = hitPad(e), added = false;
    // a second quick press on the same point removes it (a double-click)
    if (i >= 0 && lastDown.i === i && e.timeStamp - lastDown.t < 400) {
      lastDown.i = -1; lastDown.t = 0;
      if (gpRemove(f, i)) { changed(); commit('Remove gradient point'); UI.syncProps(); }
      return;
    }
    if (i < 0) { gpAdd(f, uvOf(e), aspect); i = GP.sel; added = true; changed(); }
    GP.sel = i;
    lastDown.i = added ? -1 : i; lastDown.t = e.timeStamp;     // pressing a point you just added doesn't remove it
    drag = { i, moved: false, added };
    draw(); requestRender(); UI.syncProps();
  });
  cv.addEventListener('pointermove', (e) => {
    if (!drag) { cv.style.cursor = hitPad(e) >= 0 ? 'grab' : 'copy'; return; }
    const uv = uvOf(e);
    f.points[drag.i].x = uv.x; f.points[drag.i].y = uv.y; drag.moved = true; lastDown.i = -1;
    changed(); draw();
  });
  const up = () => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.moved || d.added) commit(d.added ? 'Add gradient point' : 'Move gradient point');
    UI.syncProps();
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);

  const kids = [pad];
  const cf = colorField({ label: 'Point color', get: () => gpSelected(f)?.color || '#000000', set: (v) => { gpSetColor(f, v); changed(); draw(); }, commitLabel: commitLabel || 'Gradient point', allowTransparent: true });
  const lab = cf.querySelector('label');
  bind(() => { if (lab) lab.textContent = `Point ${GP.sel + 1} color`; });
  kids.push(cf);
  const editing = GP.on && L && GP.id === L.id;
  kids.push(el('div', { class: 'btn-row-text gp-btns' },
    L ? textButton(editing ? 'Done editing on the design' : 'Edit on the design', () => { if (editing) gpStop(); else { gpStart(L, true); UI.refreshProps(true); } }, 'btn-small' + (editing ? ' btn-primary' : ''), 'vector') : null,
    textButton('Remove point', () => { if (gpRemove(f)) { changed(); commit('Remove gradient point'); UI.syncProps(); } }, 'btn-small', 'trash')));
  kids.push(slider({ label: 'Smoothness', min: 0, max: 100, get: () => f.smooth ?? 50, set: (v) => { f.smooth = v; changed(); }, suffix: '%', commitLabel: 'Gradient smoothness' }));
  kids.push(el('p', { class: 'help' }, editing
    ? 'Click anywhere on the shape to add a point, then pick its color above. Drag points to move them. Delete removes the chosen point; Escape or a click outside the shape finishes.'
    : 'Click an empty spot in the box to add a point, then pick its color. Drag points to move them, click one to change its color, double-click to remove it. Edit on the design does the same right on the shape.'));
  return kids;
}
