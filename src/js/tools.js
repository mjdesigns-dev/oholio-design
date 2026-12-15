/* Oholio Design — tools: select & transform, multi-select, artboards, crop, text, shapes, pen, brushes, wand, eyedropper, keyboard */
'use strict';

const TOOLS = [
  { id: 'move', label: 'Select', key: 'V', icon: 'move', slot: 'select', tip: 'Select, move, resize and rotate' },
  { id: 'direct', label: 'Direct', key: 'A', icon: 'direct', slot: 'select', tip: 'Direct Selection: edit anchor points' },
  { id: 'artboard', label: 'Artboard', key: '⇧O', icon: 'artboard', slot: 'artboard', tip: 'Add, move and resize artboards' },
  { id: 'crop', label: 'Crop', key: 'C', icon: 'crop', slot: 'crop', tip: 'Crop photos' },
  { id: 'text', label: 'Text', key: 'T', icon: 'text', slot: 'text', tip: 'Add and edit text' },
  { id: 'shape', label: 'Shapes', key: 'U', icon: 'shape', slot: 'shape', tip: 'Draw shapes' },
  { id: 'pen', label: 'Pen', key: 'P', icon: 'pen', slot: 'pen', tip: 'Pen: click for corners, drag for curves. On a selected path, click to add or delete points' },
  { id: 'curve', label: 'Curve', key: 'K', icon: 'curve', slot: 'pen', tip: 'Curvature: select a path, then click it to add points and drag points to bend smooth curves' },
  { id: 'pencil', label: 'Pencil', key: 'N', icon: 'pencil', slot: 'pen', tip: 'Pencil: draw smooth vector paths' },
  { id: 'brush', label: 'Brush', key: 'B', icon: 'brush', slot: 'brush', tip: 'Paint with brushes' },
  { id: 'eraser', label: 'Eraser', key: 'E', icon: 'eraser', slot: 'brush', tip: 'Erase (always undoable with Restore)' },
  { id: 'restore', label: 'Restore', key: 'Y', icon: 'restore', slot: 'brush', tip: 'Paint back erased areas' },
  { id: 'wand', label: 'Wand', key: 'W', icon: 'wand', slot: 'wand', tip: 'Wand: click a color to erase it, or switch to Restore to bring erased sections back' },
  { id: 'dropper', label: 'Picker', key: 'I', icon: 'dropper', slot: 'dropper', tip: 'Eyedropper: pick a color' },
  { id: 'hand', label: 'Hand', key: 'H', icon: 'hand', slot: 'hand', tip: 'Pan the canvas (or hold Space)' },
];
const DOCK_SLOTS = ['select', 'artboard', 'crop', 'text', 'shape', 'pen', 'brush', 'wand', 'dropper', 'hand'];
const slotLast = { select: 'move', pen: 'pen', brush: 'brush' };
const toolDef = (id) => TOOLS.find((t) => t.id === id);

const Drag = { mode: null };
let spaceHeld = false;

function initTools() {
  const cv = Stage.canvas;
  cv.addEventListener('pointerdown', onPointerDown);
  // a click that just opened text for editing mustn't take the focus back off the text box
  cv.addEventListener('mousedown', (e) => { if (App.editingTextId) e.preventDefault(); });
  cv.addEventListener('pointermove', onPointerMove);
  cv.addEventListener('pointerup', onPointerUp);
  cv.addEventListener('pointercancel', onPointerUp);
  cv.addEventListener('pointerleave', () => { if (Stage.pointer) Stage.pointer.inside = false; if (!Drag.mode) App.hoverId = null; Stage.abAdd = null; requestRender(); });
  cv.addEventListener('wheel', onWheel, { passive: false });
  cv.addEventListener('dblclick', onDoubleClick);
  cv.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', (e) => { if (e.code === 'Space') { spaceHeld = false; updateCursor(); } });
  window.addEventListener('blur', () => { spaceHeld = false; updateCursor(); });
  const ta = $('#textEditor');
  ta.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); commitTextEdit(); return; }
    textKeyDown(e);
  });
  for (const ev of ['select', 'selectionchange', 'keyup', 'focus']) ta.addEventListener(ev, () => { if (App.editingTextId && TextEd.canvas) textEditSync(getLayer(App.editingTextId)); });
  // typing ends when the hidden box loses focus, except to the list controls in the Text panel (their dropdown
  // and slider need focus); then it ends when those lose it to anything but the text
  const keeps = (n) => !!n?.closest?.('.keeps-typing');
  const endUnlessBack = () => setTimeout(() => {
    const a = document.activeElement;
    if (!App.editingTextId || a === ta) return;
    if (keeps(a)) { a.addEventListener('blur', endUnlessBack, { once: true }); return; }
    commitTextEdit();
  }, 0);
  ta.addEventListener('blur', endUnlessBack);
}

function setTool(t) {
  if (App.editingTextId) commitTextEdit();
  if (App.tool === 'pen' && t !== 'pen' && App.pen) finishPen();
  if (App.tool === 'curve' && t !== 'curve' && App.curve) finishCurve();
  if (App.crop && t !== 'crop') applyCrop();
  const def = toolDef(t);
  if (def && slotLast[def.slot] !== undefined) slotLast[def.slot] = t;
  App.tool = t;
  if (t === 'direct' || t === 'curve') {
    let L = selectedLayer();
    if (t === 'curve' && L && L.type === 'shape' && !L.locked) { L = convertShapeToVector(L); commit('Convert to vector'); UI.selectionChanged?.(); }
    App.direct = { id: L && L.type === 'vector' ? L.id : null, nodes: [] };
    if (t === 'curve') toast(App.direct.id ? 'Click the path to add a point, drag points to bend it, double-click a point for a sharp corner.' : 'Click a path to edit it, or click the canvas to draw a new smooth path (Enter finishes).', 'info', 4200);
  }
  if (t === 'artboard') { App.artboardSelected = true; App.sel = []; UI.selectionChanged?.(); }
  else if (App.artboardSelected && t !== 'move') App.artboardSelected = false;
  if (t === 'crop') { const L = selectedLayer(); if (L && L.type === 'image' && !App.crop) startCrop(L, true); }
  UI.refreshDock?.();
  UI.refreshOptions?.();
  UI.refreshHint?.();
  if (selectedLayer()?.type === 'image') UI.refreshProps?.(true);
  updateCursor();
  requestRender();
}
function updateCursor() {
  const cv = Stage.canvas;
  if (!cv) return;
  let c = 'default';
  if (spaceHeld || App.tool === 'hand') c = Drag.mode === 'pan' ? 'grabbing' : 'grab';
  else if (App.tool === 'text') c = 'text';
  else if (['brush', 'eraser', 'restore'].includes(App.tool)) c = 'none';
  else if (['wand', 'dropper', 'shape', 'pen', 'pencil', 'artboard', 'curve'].includes(App.tool)) c = Drag.cursor || 'crosshair';
  else if (Drag.cursor) c = Drag.cursor;
  cv.style.cursor = c;
}
function stagePoint(e) { const r = Stage.canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

/* ---------- picking ---------- */
function alphaAt(L, dx, dy) {
  const p = docToLocal(L, dx, dy);
  const img = imageRender(L);
  const x = Math.floor((p.x + L.w / 2) * img.width / L.w), y = Math.floor((p.y + L.h / 2) * img.height / L.h);
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return 0;
  try { return img.getContext('2d').getImageData(x, y, 1, 1).data[3]; } catch (_) { return 255; }
}
/* the most solid pixel near a spot on a picture (r is in design units), so thin or soft edges still count */
function alphaNear(L, dx, dy, r) {
  const img = imageRender(L);
  const p = docToLocal(L, dx, dy);
  const kx = img.width / L.w, ky = img.height / L.h;
  const cx = (p.x + L.w / 2) * kx, cy = (p.y + L.h / 2) * ky;
  const rx = Math.min(48, Math.max(1, r * kx)), ry = Math.min(48, Math.max(1, r * ky));
  const x0 = Math.max(0, Math.floor(cx - rx)), y0 = Math.max(0, Math.floor(cy - ry));
  const x1 = Math.min(img.width, Math.ceil(cx + rx)), y1 = Math.min(img.height, Math.ceil(cy + ry));
  if (x1 <= x0 || y1 <= y0) return 0;
  try {
    const d = img.getContext('2d', { willReadFrequently: true }).getImageData(x0, y0, x1 - x0, y1 - y0).data;
    let m = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > m) { m = d[i]; if (m >= 255) break; }
    return m;
  } catch (_) { return 255; }
}
/* What a click lands on, topmost first. Pictures with see-through parts count where they're solid (or within a
   few pixels of it); a picture that's selected or small on screen counts anywhere in its box; and a click in the
   see-through part of a picture's box still picks it over a much bigger layer underneath (like a background). */
function pickLayer(d, filter) {
  const z = App.view.zoom;
  const pad = 3 / z, minBox = 18 / z;
  let boxHit = null;
  for (let i = App.layers.length - 1; i >= 0; i--) {
    const L = App.layers[i];
    if (!L.visible || (filter && !filter(L))) continue;
    // trimmed (View on), what's past an artboard's edge can't be seen, so it can't be clicked either
    const ab = getAB(L.ab);
    if (App.opts.trimView && ab && (d.x < ab.x || d.x > ab.x + ab.w || d.y < ab.y || d.y > ab.y + ab.h)) continue;
    // tiny layers get a target about 18 pixels across, however far you're zoomed out
    const q = docToLocal(L, d.x, d.y);
    const ex = Math.max(L.type === 'shape' && L.shape === 'line' ? Math.max(pad, 8) : pad, (minBox - L.w) / 2);
    const ey = Math.max(L.type === 'shape' && L.shape === 'line' ? Math.max(pad, 8) : pad, (minBox - L.h) / 2);
    if (Math.abs(q.x) > L.w / 2 + ex || Math.abs(q.y) > L.h / 2 + ey) continue;
    if (L.type === 'image' && !L.frame && (L.mask || L.drawing || L.src.__hasAlpha || L.fade?.type !== 'none')) {
      const small = L.w * z < 90 || L.h * z < 90;
      if (!small && !isSelected(L.id) && alphaNear(L, d.x, d.y, 6 / z) < 12) { if (!boxHit) boxHit = L; continue; }
    }
    if (L.type === 'image' && L.frame) { const lp = docToLocal(L, d.x, d.y); const g = _mc; g.save(); g.setTransform(1, 0, 0, 1, 0, 0); const rule = framePath(g, L.frame, L.w, L.h, L); const inside = g.isPointInPath(lp.x, lp.y, rule || 'nonzero'); g.restore(); if (!inside) continue; }
    if (boxHit && L.w * L.h > boxHit.w * boxHit.h * 3) return boxHit;
    return L;
  }
  return boxHit;
}
/* The resize handle under the pointer. Inside a small selection a press moves it instead: on a small picture the
   handles cover most of it, which made it hard to drag. The outer half of each handle still resizes. */
function moveHandleAt(p) {
  const h = hitHandles(currentHandles(), p);
  if (!h || h.id === 'rot') return h;
  const Ls = selectedLayers();
  if (!Ls.length) return h;
  const d = screenToDoc(p.x, p.y), z = App.view.zoom, m = 3 / z;
  let inside, minSide;
  if (Ls.length === 1) { const L = Ls[0]; const q = docToLocal(L, d.x, d.y); inside = Math.abs(q.x) <= L.w / 2 - m && Math.abs(q.y) <= L.h / 2 - m; minSide = Math.min(L.w, L.h) * z; }
  else { const b = selectionBounds(Ls); inside = d.x >= b.x + m && d.x <= b.x + b.w - m && d.y >= b.y + m && d.y <= b.y + b.h - m; minSide = Math.min(b.w, b.h) * z; }
  return inside && minSide < 64 ? null : h;
}
function hitHandles(list, p) {
  for (const h of list) { const r = h.id === 'rot' ? 12 : 9; if (Math.hypot(p.x - h.x, p.y - h.y) <= r) return h; }
  return null;
}
function handleCursor(h, rotDeg = 0) {
  if (h.id === 'rot') return 'grab';
  const ang = (Math.atan2(h.uy, h.ux) / DEG + rotDeg + 360) % 180;
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][Math.round(ang / 45) % 4];
}
function artboardLabelAt(p) {
  if (!App.doc || (App.doc.artboards.length < 2 && App.tool !== 'artboard')) return null;
  for (const ab of App.doc.artboards) {
    const s = docToScreen(ab.x, ab.y);
    const w = ab.name.length * 7 + 10;
    if (p.x >= s.x - 2 && p.x <= s.x + w && p.y >= s.y - 22 && p.y <= s.y - 2) return ab;
  }
  return null;
}
function currentHandles() {
  const Ls = selectedLayers();
  if (!Ls.length || Ls.some((l) => l.locked)) return [];
  if (Ls.length === 1) return handlesFor(Ls[0]);
  return handlesForBox(selectionBounds(Ls));
}

/* ---------- pointer ---------- */
function onPointerDown(e) {
  if (!App.doc || e.button === 2) return;
  closeContextMenu?.(); closePopover();
  const p = stagePoint(e);
  const d = screenToDoc(p.x, p.y);
  if (App.editingTextId) {
    // a click in the text being edited moves the cursor (or selects, when dragged)
    const E = getLayer(App.editingTextId);
    if (TextEd.canvas && E && !spaceHeld && e.button === 0 && hitLayer(E, d.x, d.y, 6 / App.view.zoom)) {
      Stage.canvas.setPointerCapture(e.pointerId);
      Drag.start = { p, d }; Drag.moved = false;
      textPointerDown(e, E, d);
      return;
    }
    commitTextEdit();
  }
  Stage.canvas.setPointerCapture(e.pointerId);
  Drag.start = { p, d };
  Drag.moved = false;
  if (e.button === 1 || spaceHeld || App.tool === 'hand') { Drag.mode = 'pan'; Drag.pan0 = { x: App.view.panX, y: App.view.panY }; updateCursor(); return; }
  const rh = rulerHit(p);
  if (rh) { if (!startGuideDrag(rh, p, d)) Drag.mode = null; return; }
  if (App.tool === 'move' && !App.crop) {
    const gh = guideHit(p);
    if (gh && !hitHandles(currentHandles(), p)) { startGuideMove(gh); return; }
  }
  if (gpPointerDown(e, p, d)) return;      // editing a Points gradient right on the shape
  switch (App.tool) {
    case 'move': return downMove(e, p, d);
    case 'direct': return directDown(e, p, d);
    case 'artboard': return downArtboard(e, p, d);
    case 'crop': return downCrop(e, p, d);
    case 'text': return downText(e, p, d);
    case 'shape': return downShape(e, p, d);
    case 'pen': if (!App.pen && penEditAt(p)) { Drag.mode = null; return; } return penDown(e, d);
    case 'curve': return curveDown(e, p, d);
    case 'pencil': return pencilDown(e, d);
    case 'brush': case 'eraser': case 'restore': return startStroke(e, d);
    case 'wand': Drag.mode = null; return wandAt(d, e.altKey);
    case 'dropper': Drag.mode = null; return pickColorAt(p);
  }
}

function beginTransform(mode, extra = {}) {
  const Ls = selectedLayers();
  Drag.mode = mode;
  Drag.layers = Ls;
  Drag.geo = Ls.map((L) => ({ id: L.id, cx: L.cx, cy: L.cy, w: L.w, h: L.h, rot: L.rot, size: L.size, boxW: L.boxW || 0, strokeWidth: L.strokeWidth, radius: L.radius, crop: L.crop ? { ...L.crop } : null, pathPts: L.pathText?.pts ? L.pathText.pts.map((p) => p.slice()) : null }));
  Drag.bb0 = selectionBounds(Ls);
  Drag.framePhoto = null;
  Object.assign(Drag, extra);
}
function downMove(e, p, d) {
  const Ls = selectedLayers();
  if (Ls.length && !Ls.some((l) => l.locked)) {
    const h = moveHandleAt(p);
    if (h) {
      const single = Ls.length === 1 ? Ls[0] : null;
      if (h.id === 'rot') {
        const bb = selectionBounds(Ls);
        const pivot = single ? { x: single.cx, y: single.cy } : { x: bb.x + bb.w / 2, y: bb.y + bb.h / 2 };
        beginTransform('rotate', { pivot, a0: Math.atan2(d.y - pivot.y, d.x - pivot.x) / DEG, cursor: 'grabbing' });
      } else beginTransform('resize', { handle: h, cursor: handleCursor(h, single ? single.rot : 0) });
      updateCursor();
      return;
    }
  }
  const lab = artboardLabelAt(p);
  if (lab) { selectArtboard(lab); Drag.mode = 'abMove'; Drag.ab0 = { x: lab.x, y: lab.y }; Drag.abLayers = layersOf(lab.id).map((l) => ({ l, cx: l.cx, cy: l.cy })); return; }
  const hit = pickLayer(d);
  if (!hit) {
    const ab = abAt(d.x, d.y);
    if (ab) setActiveAB(ab.id);
    if (!e.shiftKey && App.sel.length) { App.sel = []; UI.selectionChanged(); }
    App.artboardSelected = false;
    Drag.mode = 'marquee'; Drag.selBase = e.shiftKey ? App.sel.slice() : [];
    App.marquee = { x0: d.x, y0: d.y, x1: d.x, y1: d.y };
    requestRender();
    return;
  }
  // clicking text that's already selected (without dragging it) starts editing it, like Canva
  Drag.clickEdit = !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && hit.type === 'text' && App.sel.length === 1 && App.sel[0] === hit.id ? hit.id : null;
  if (e.metaKey || e.ctrlKey) {
    App.sel = isSelected(hit.id) ? App.sel.filter((id) => id !== hit.id) : [...App.sel, hit.id];
    UI.selectionChanged();
  } else if (e.shiftKey) {
    const ids = expandGroups([hit.id]);
    const all = ids.every((id) => isSelected(id));
    App.sel = all ? App.sel.filter((id) => !ids.includes(id)) : [...new Set([...App.sel, ...ids])];
    UI.selectionChanged();
    if (all) { Drag.mode = null; return; }
  } else if (!isSelected(hit.id)) { setSelection([hit.id]); UI.selectionChanged(); }
  if (selectedLayers().some((l) => l.locked)) { Drag.mode = null; requestRender(); return; }
  Drag.dup = false;
  if (e.altKey) { duplicateLayers(App.sel, 0); Drag.dup = true; UI.selectionChanged(); }
  beginTransform('move');
  const selIds = new Set(App.sel);
  const ab = abOf(selectedLayers()[0]);
  Drag.others = App.layers.filter((l) => l.visible && !selIds.has(l.id) && l.ab === ab.id).map(layerAABB);
  Drag.snapAB = ab;
  requestRender();
}

function downText(e, p, d) {
  const hit = pickLayer(d, (l) => l.type === 'text');
  if (hit && !hit.locked) { setSelection([hit.id], { expand: false }); UI.selectionChanged(); startTextEdit(hit, false, d); return; }
  const ab = abAt(d.x, d.y) || AB();
  setActiveAB(ab.id);
  const size = Math.round(Math.max(24, abMin(ab) * 0.07));
  const L = makeTextLayer({ text: 'Your text', size, color: ab.background && luminance(ab.background) > 0.55 ? '#14173a' : '#ffffff' });
  L.cx = d.x; L.cy = d.y; L.ab = ab.id;
  addLayer(L, { index: App.layers.length });
  commit('Add text');
  UI.selectionChanged();
  startTextEdit(L, true);
}
function downShape(e, p, d) {
  const ab = abAt(d.x, d.y) || AB();
  setActiveAB(ab.id);
  const L = makeShapeLayer(App.opts.shape.kind, { cx: d.x, cy: d.y, w: 1, h: App.opts.shape.kind === 'line' ? Math.max(4, ab.w * 0.008) : 1 });
  L.ab = ab.id;
  addLayer(L, { index: App.layers.length });
  Drag.mode = 'drawShape'; Drag.layer = L; Drag.anchor = d;
  UI.selectionChanged();
}

function onPointerMove(e) {
  const p = stagePoint(e);
  Stage.pointer = { x: p.x, y: p.y, inside: true };
  const d = screenToDoc(p.x, p.y);
  if (!Drag.mode) {
    if (App.editingTextId && TextEd.canvas) {
      const E = getLayer(App.editingTextId);
      const cur = E && hitLayer(E, d.x, d.y, 6 / App.view.zoom) ? 'text' : null;
      if (cur !== (Drag.cursor || null)) { Drag.cursor = cur; Stage.canvas.style.cursor = cur || (App.tool === 'text' ? 'text' : 'default'); }
      if (cur) return;
    }
    if (ViewAids.rulers) requestRender();
    if (rulerHit(p)) { Stage.inRuler = true; Stage.canvas.style.cursor = 'default'; UI.setCoords?.(d); return; }
    if (Stage.inRuler) { Stage.inRuler = false; Drag.cursor = null; updateCursor(); }
    if ((App.tool === 'move' || App.tool === 'direct') && App.doc) {
      const h = App.tool === 'move' ? moveHandleAt(p) : null;
      const gh = !h && App.tool === 'move' ? guideHit(p) : null;
      const lab = !h && !gh && App.tool === 'move' ? artboardLabelAt(p) : null;
      const cur = h ? handleCursor(h, selectedLayer()?.rot || 0) : gh ? (gh.g.axis === 'x' ? 'ew-resize' : 'ns-resize') : lab ? 'move' : null;
      if (cur !== (Drag.cursor || null)) { Drag.cursor = cur; updateCursor(); }
      const hov = h ? null : pickLayer(d);
      const id = hov ? hov.id : null;
      if (id !== App.hoverId) { App.hoverId = id; requestRender(); }
    } else if (App.tool === 'crop' && App.crop) {
      const h = cropHandleAt(p);
      const cur = h ? handleCursor({ id: 'x', ux: h.ux, uy: h.uy }, getLayer(App.crop.id).rot) : 'move';
      if (cur !== Drag.cursor) { Drag.cursor = cur; Stage.canvas.style.cursor = cur; }
    } else if (App.tool === 'artboard' && App.artboardSelected) {
      const side = abAddButtonAt(p);
      if (side !== (Stage.abAdd || null)) { Stage.abAdd = side; requestRender(); }
      const h = side ? null : hitHandles(handlesForBox(AB(), { rotate: false, sides: true }), p);
      Stage.canvas.style.cursor = side ? 'pointer' : h ? handleCursor(h) : 'crosshair';
    } else if (App.tool === 'pen' || App.tool === 'curve') {
      const L = App.tool === 'curve' ? directLayer() : null;
      const cur = App.tool === 'pen' ? (!App.pen ? penHoverCursor(p) : null)
        : App.curve ? null : L && isSelected(L.id) ? (hitDirect(L, p)?.kind === 'node' ? 'move' : nearestOnPath(L, p, 7) ? PEN_PLUS : null) : null;
      if (cur !== (Drag.cursor || null)) { Drag.cursor = cur; updateCursor(); }
      requestRender();
    } else if (['brush', 'eraser', 'restore'].includes(App.tool)) requestRender();
    UI.setCoords?.(d);
    return;
  }
  if (Drag.start && Math.hypot(p.x - Drag.start.p.x, p.y - Drag.start.p.y) > 2) Drag.moved = true;
  switch (Drag.mode) {
    case 'pan':
      App.view.panX = Drag.pan0.x + (p.x - Drag.start.p.x);
      App.view.panY = Drag.pan0.y + (p.y - Drag.start.p.y);
      positionTextEditor(); requestRender(); break;
    case 'move': moveDrag(e, d); break;
    case 'resize': resizeDrag(e, d); break;
    case 'rotate': rotateDrag(e, d); break;
    case 'marquee': App.marquee.x1 = d.x; App.marquee.y1 = d.y; marqueeSelect(); requestRender(); break;
    case 'drawShape': shapeDrag(e, d); break;
    case 'stroke': strokeTo(e, d); break;
    case 'penDrag': penDrag(e, d); break;
    case 'pencil': pencilMove(e, d); break;
    case 'nodeDrag': case 'handleDrag': directMove(e, d); break;
    case 'curveNode': curveMove(e, d); break;
    case 'abMove': case 'abResize': case 'abCreate': artboardDrag(e, d); break;
    case 'cropPan': case 'cropResize': case 'frameScale': cropDrag(e, d); break;
    case 'guide': guideDrag(p, d); break;
    case 'textSelect': textPointerMove(e, d); break;
    case 'gpDrag': gpPointerMove(d); break;
  }
}

function onPointerUp(e) {
  const mode = Drag.mode;
  Drag.mode = null;
  try { Stage.canvas.releasePointerCapture(e.pointerId); } catch (_) { /* not captured */ }
  App.guides = [];
  if (mode === 'gpDrag') { gpPointerUp(); updateCursor(); requestRender(); return; }
  if (mode === 'move' && !Drag.moved && !Drag.dup && Drag.clickEdit) { const T = getLayer(Drag.clickEdit); Drag.clickEdit = null; if (T && !T.locked) startTextEdit(T, !textCanvasEdit(T), Drag.start.d); }
  else if (mode === 'move' && App.dropFrame?.dragId) { if (!dropPhotoInFrame()) commit('Move'); }
  else if (mode === 'move' && (Drag.moved || Drag.dup)) { reassignArtboards(); commit(Drag.dup ? 'Duplicate' : 'Move'); }
  else if (mode === 'resize' && Drag.moved) commit('Resize');
  else if (mode === 'rotate' && Drag.moved) commit('Rotate');
  else if (mode === 'marquee') { App.marquee = null; UI.selectionChanged(); }
  else if (mode === 'drawShape') {
    const L = Drag.layer;
    if (!Drag.moved || L.w < 4 || (L.shape !== 'line' && L.h < 4)) {
      const s = Math.round(abMin(abOf(L)) * 0.3);
      L.w = s; L.h = L.shape === 'line' ? Math.max(4, Math.round(s * 0.03)) : s;
      L.cx = Drag.anchor.x; L.cy = Drag.anchor.y;
    }
    commit('Add shape');
    setTool('move');
  } else if (mode === 'stroke') endStroke();
  else if (mode === 'pencil') pencilUp();
  else if (mode === 'nodeDrag' || mode === 'handleDrag') directUp();
  else if (mode === 'curveNode') curveUp();
  else if (mode === 'abMove' || mode === 'abResize' || mode === 'abCreate') artboardUp();
  else if (mode === 'cropPan' || mode === 'cropResize' || mode === 'frameScale') { /* applied on Done */ }
  else if (mode === 'guide') guideUp();
  Drag.cursor = null;
  updateCursor();
  UI.syncProps?.();
  UI.refreshLayersSoon?.();
  requestRender();
}

/* ---------- marquee ---------- */
function marqueeSelect() {
  const m = App.marquee;
  const r = { x: Math.min(m.x0, m.x1), y: Math.min(m.y0, m.y1), w: Math.abs(m.x1 - m.x0), h: Math.abs(m.y1 - m.y0) };
  if (r.w * App.view.zoom < 3 && r.h * App.view.zoom < 3) return;
  const hits = App.layers.filter((l) => l.visible && !l.locked && rectsIntersect(layerAABB(l), r)).map((l) => l.id);
  App.sel = [...new Set([...(Drag.selBase || []), ...expandGroups(hits)])];
}

/* ---------- move with smart guides ---------- */
function moveDrag(e, d) {
  let dx = d.x - Drag.start.d.x, dy = d.y - Drag.start.d.y;
  if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
  App.guides = [];
  if (App.opts.snap && !(e.metaKey || e.ctrlKey)) {
    const thr = 6 / App.view.zoom;
    const bb = Drag.bb0, A = Drag.snapAB;
    const xs = [A.x, A.x + A.w / 2, A.x + A.w], ys = [A.y, A.y + A.h / 2, A.y + A.h];
    for (const o of Drag.others) { xs.push(o.x, o.x + o.w / 2, o.x + o.w); ys.push(o.y, o.y + o.h / 2, o.y + o.h); }
    const gl = guideSnapLines(A); xs.push(...gl.xs); ys.push(...gl.ys);
    for (const c of [bb.x + dx, bb.x + bb.w + dx]) { const g = gridSnap(A, c, 'x'); if (g != null) xs.push(g); }
    for (const c of [bb.y + dy, bb.y + bb.h + dy]) { const g = gridSnap(A, c, 'y'); if (g != null) ys.push(g); }
    const snap = (cands, targets) => {
      let best = null;
      for (const c of cands) for (const t of targets) { const diff = t - c; if (Math.abs(diff) <= thr && (!best || Math.abs(diff) < Math.abs(best.diff))) best = { diff, t }; }
      return best;
    };
    const bx = snap([bb.x + dx, bb.x + bb.w / 2 + dx, bb.x + bb.w + dx], xs);
    const by = snap([bb.y + dy, bb.y + bb.h / 2 + dy, bb.y + bb.h + dy], ys);
    if (bx) { dx += bx.diff; App.guides.push({ axis: 'x', v: bx.t }); }
    if (by) { dy += by.diff; App.guides.push({ axis: 'y', v: by.t }); }
  }
  Drag.layers.forEach((L, i) => { L.cx = Drag.geo[i].cx + dx; L.cy = Drag.geo[i].cy + dy; });
  // a loose photo dragged over a frame shows inside it; let go to drop it in
  const P = Drag.layers.length === 1 ? Drag.layers[0] : null;
  if (P && P.type === 'image' && !P.frame && !P.drawing && !P.placeholder) {
    const F = frameAt(d);
    if (F && F.id !== P.id) {
      if (!Drag.framePhoto) Drag.framePhoto = photoForFrame(P);
      setDropFrame(F, Drag.framePhoto);
      App.dropFrame.dragId = P.id;
    } else setDropFrame(null);
  }
  UI.syncProps?.();
  requestRender();
}
/* the part of a photo that goes into a frame: its crop, with erased areas left out */
function photoForFrame(P) {
  const c0 = imgCrop(P);
  const full = c0.x === 0 && c0.y === 0 && c0.w === P.src.width && c0.h === P.src.height;
  if (full && !P.mask) return P.src;
  const c = newCanvas(Math.max(1, Math.round(c0.w)), Math.max(1, Math.round(c0.h)));
  const x = c.getContext('2d');
  x.drawImage(P.src, c0.x, c0.y, c0.w, c0.h, 0, 0, c.width, c.height);
  if (P.mask) { x.globalCompositeOperation = 'destination-in'; x.drawImage(P.mask, c0.x, c0.y, c0.w, c0.h, 0, 0, c.width, c.height); }
  if (P.mask || P.src.__hasAlpha) c.__hasAlpha = true;
  return c;
}
function dropPhotoInFrame() {
  const { id, dragId } = App.dropFrame || {};
  setDropFrame(null);
  const F = getLayer(id), P = getLayer(dragId);
  if (!F || !P || F.locked) return false;
  const src = Drag.framePhoto || photoForFrame(P);
  fillFrameWith(F, src, Drag.dup ? P.name.replace(/ copy( \d+)?$/, '') : P.name);
  // the photo's own look comes with it
  if (P.adj && !adjIsDefault(P.adj)) F.adj = { ...P.adj };
  if (P.look && P.look !== 'none') F.look = P.look;
  if (activeFX(P).length) F.fx = JSON.parse(JSON.stringify(P.fx));
  removeLayer(P.id);
  setSelection([F.id], { expand: false });
  commit('Fill frame');
  UI.selectionChanged();
  return true;
}
function reassignArtboards() {
  const bb = selectionBounds();
  if (!bb) return;
  const target = abAt(bb.x + bb.w / 2, bb.y + bb.h / 2);
  if (!target) return;
  for (const L of selectedLayers()) L.ab = target.id;
  setActiveAB(target.id);
}

/* ---------- resize ---------- */
function resizeDrag(e, d) {
  if (Drag.layers.length > 1) return resizeMulti(e, d);
  const L = Drag.layers[0], g = Drag.geo[0], h = Drag.handle;
  const c = Math.cos(g.rot * DEG), s = Math.sin(g.rot * DEG);
  const rx = d.x - g.cx, ry = d.y - g.cy;
  const qx = rx * c + ry * s, qy = -rx * s + ry * c;
  const fromCenter = e.altKey;
  const ax = fromCenter ? 0 : -h.ux * g.w / 2, ay = fromCenter ? 0 : -h.uy * g.h / 2;
  const k = fromCenter ? 2 : 1;
  let nw = h.ux ? (qx - ax) * h.ux * k : g.w;
  let nh = h.uy ? (qy - ay) * h.uy * k : g.h;
  const corner = h.ux && h.uy;
  if (L.type === 'text' && !corner && h.ux) {
    // a side bar: the box gets wider or narrower, the letters stay the same size and the lines rewrap
    L.boxW = Math.max(L.size * 0.8, nw);
    measureTextLayer(L);
    const fx = fromCenter ? 0 : ax + h.ux * L.w / 2;
    const fy = (L.h - g.h) / 2;             // the top edge stays put; the box grows downward
    L.cx = g.cx + fx * c - fy * s;
    L.cy = g.cy + fx * s + fy * c;
    UI.syncProps?.();
    requestRender();
    return;
  }
  const lockAspect = L.type === 'text' || (corner && ((L.type === 'image' || L.type === 'vector') ? !e.shiftKey : e.shiftKey));
  if (lockAspect) {
    let sc;
    if (corner) { const vx = (qx - ax) * h.ux * k, vy = (qy - ay) * h.uy * k; sc = (vx * g.w + vy * g.h) / (g.w * g.w + g.h * g.h); }
    else sc = h.ux ? nw / g.w : nh / g.h;
    sc = Math.max(sc, 4 / Math.min(g.w, g.h));
    nw = g.w * sc; nh = g.h * sc;
  }
  nw = Math.max(2, nw); nh = Math.max(2, nh);
  let fx = 0, fy = 0;
  if (!fromCenter) { fx = h.ux ? ax + h.ux * nw / 2 : 0; fy = h.uy ? ay + h.uy * nh / 2 : 0; }
  L.cx = g.cx + fx * c - fy * s;
  L.cy = g.cy + fx * s + fy * c;
  if (L.type === 'text') {
    // a corner: the letters and the box scale together, so the lines break in the same places
    L.size = Math.max(4, g.size * (nw / g.w));
    if (g.boxW) L.boxW = g.boxW * (L.size / g.size);
    if (g.pathPts && L.pathText) L.pathText.pts = g.pathPts.map(([x, y]) => [x * L.size / g.size, y * L.size / g.size]);
    measureTextLayer(L);
  }
  else {
    L.w = nw; L.h = nh;
    if (L.type === 'image' && L.frame && g.crop && !corner) refitFrameCrop(L, g);
  }
  UI.syncProps?.();
  requestRender();
}
/* Frames crop instead of stretching when a side handle is dragged */
function refitFrameCrop(L, g) { refitFrame(L, g.crop, g.w, g.h); }
function resizeMulti(e, d) {
  const bb = Drag.bb0, h = Drag.handle;
  const anchor = e.altKey ? { x: bb.x + bb.w / 2, y: bb.y + bb.h / 2 } : { x: bb.x + bb.w / 2 - h.ux * bb.w / 2, y: bb.y + bb.h / 2 - h.uy * bb.h / 2 };
  const k = e.altKey ? 2 : 1;
  const vx = (d.x - anchor.x) * h.ux * k, vy = (d.y - anchor.y) * h.uy * k;
  let sc = (vx * bb.w + vy * bb.h) / (bb.w * bb.w + bb.h * bb.h);
  sc = Math.max(sc, 4 / Math.min(bb.w, bb.h));
  Drag.layers.forEach((L, i) => {
    const g = Drag.geo[i];
    L.cx = anchor.x + (g.cx - anchor.x) * sc; L.cy = anchor.y + (g.cy - anchor.y) * sc;
    if (L.type === 'text') { L.size = Math.max(2, g.size * sc); if (g.boxW) L.boxW = g.boxW * (L.size / g.size); if (g.pathPts && L.pathText) L.pathText.pts = g.pathPts.map(([x, y]) => [x * L.size / g.size, y * L.size / g.size]); measureTextLayer(L); }
    else {
      L.w = Math.max(1, g.w * sc); L.h = Math.max(1, g.h * sc);
      if (L.type === 'shape') { L.strokeWidth = g.strokeWidth * sc; L.radius = g.radius * sc; }
    }
  });
  UI.syncProps?.();
  requestRender();
}
function rotateDrag(e, d) {
  const pv = Drag.pivot;
  const a = Math.atan2(d.y - pv.y, d.x - pv.x) / DEG;
  let delta = a - Drag.a0;
  if (Drag.layers.length === 1) {
    let r = Drag.geo[0].rot + delta;
    r = ((r % 360) + 540) % 360 - 180;
    if (e.shiftKey) r = Math.round(r / 15) * 15;
    else for (const t of [-180, -90, 0, 90, 180]) if (Math.abs(r - t) < 3) r = t;
    Drag.layers[0].rot = r === -180 ? 180 : r;
  } else {
    if (e.shiftKey) delta = Math.round(delta / 15) * 15;
    const c = Math.cos(delta * DEG), s = Math.sin(delta * DEG);
    Drag.layers.forEach((L, i) => {
      const g = Drag.geo[i];
      const rx = g.cx - pv.x, ry = g.cy - pv.y;
      L.cx = pv.x + rx * c - ry * s; L.cy = pv.y + rx * s + ry * c;
      L.rot = ((g.rot + delta) % 360 + 540) % 360 - 180;
    });
  }
  UI.syncProps?.();
  requestRender();
}
function shapeDrag(e, d) {
  const L = Drag.layer, a = Drag.anchor;
  if (L.shape === 'line') {
    const len = Math.hypot(d.x - a.x, d.y - a.y);
    let ang = Math.atan2(d.y - a.y, d.x - a.x) / DEG;
    if (e.shiftKey) ang = Math.round(ang / 45) * 45;
    L.w = Math.max(1, len); L.rot = ang;
    L.cx = a.x + Math.cos(ang * DEG) * len / 2; L.cy = a.y + Math.sin(ang * DEG) * len / 2;
  } else {
    let w = d.x - a.x, h = d.y - a.y;
    if (e.shiftKey) { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m; }
    L.w = Math.max(1, Math.abs(w)); L.h = Math.max(1, Math.abs(h));
    L.cx = a.x + w / 2; L.cy = a.y + h / 2;
  }
  requestRender();
}

/* ---------- artboards ---------- */
function selectArtboard(ab) {
  setActiveAB(ab.id);
  App.sel = [];
  App.artboardSelected = true;
  UI.selectionChanged();
}
function downArtboard(e, p, d) {
  const cur = AB();
  const side = abAddButtonAt(p);
  if (side && cur) { Drag.mode = null; Stage.abAdd = null; addArtboardBeside(cur, side); return; }
  if (App.artboardSelected && cur) {
    const h = hitHandles(handlesForBox(cur, { rotate: false, sides: true }), p);
    if (h) { Drag.mode = 'abResize'; Drag.handle = h; Drag.ab0 = { ...cur }; return; }
  }
  const ab = artboardLabelAt(p) || abAt(d.x, d.y);
  if (ab) {
    selectArtboard(ab);
    Drag.mode = 'abMove'; Drag.ab0 = { x: ab.x, y: ab.y };
    Drag.abLayers = layersOf(ab.id).map((l) => ({ l, cx: l.cx, cy: l.cy }));
    return;
  }
  Drag.mode = 'abCreate';
  App.marquee = { x0: d.x, y0: d.y, x1: d.x, y1: d.y };
}
function artboardDrag(e, d) {
  const dx = d.x - Drag.start.d.x, dy = d.y - Drag.start.d.y;
  if (Drag.mode === 'abMove') {
    const ab = AB();
    ab.x = Math.round(Drag.ab0.x + dx); ab.y = Math.round(Drag.ab0.y + dy);
    const rx = ab.x - Drag.ab0.x, ry = ab.y - Drag.ab0.y;
    for (const o of Drag.abLayers) { o.l.cx = o.cx + rx; o.l.cy = o.cy + ry; }
  } else if (Drag.mode === 'abResize') {
    const ab = AB(), a0 = Drag.ab0, h = Drag.handle;
    let x0 = a0.x, y0 = a0.y, x1 = a0.x + a0.w, y1 = a0.y + a0.h;
    if (h.ux < 0) x0 = Math.min(d.x, x1 - 16); if (h.ux > 0) x1 = Math.max(d.x, x0 + 16);
    if (h.uy < 0) y0 = Math.min(d.y, y1 - 16); if (h.uy > 0) y1 = Math.max(d.y, y0 + 16);
    // in inches or feet, the size steps by ⅛ in or ¼ ft, so it lands on numbers you can read
    const st = abSnapStep(ab);
    if (st) {
      const snap = (v) => Math.max(st, Math.round(v / st) * st);
      if (h.ux < 0) x0 = x1 - snap(x1 - x0); else if (h.ux > 0) x1 = x0 + snap(x1 - x0);
      if (h.uy < 0) y0 = y1 - snap(y1 - y0); else if (h.uy > 0) y1 = y0 + snap(y1 - y0);
    }
    Object.assign(ab, { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) });
    UI.refreshDocInfo?.();
  } else if (Drag.mode === 'abCreate') {
    const m = App.marquee, st = abSnapStep(AB());
    m.x1 = d.x; m.y1 = d.y;
    if (st) { const snap = (v) => Math.sign(v || 1) * Math.max(st, Math.round(Math.abs(v) / st) * st); m.x1 = m.x0 + snap(d.x - m.x0); m.y1 = m.y0 + snap(d.y - m.y0); }
  }
  UI.syncProps?.();
  requestRender();
}
function artboardUp() {
  const m = App.marquee;
  if (m) {
    App.marquee = null;
    let w = Math.abs(m.x1 - m.x0), h = Math.abs(m.y1 - m.y0), x = Math.min(m.x0, m.x1), y = Math.min(m.y0, m.y1);
    if (w * App.view.zoom < 12 || h * App.view.zoom < 12) { const a = AB(); w = a.w; h = a.h; x = m.x0 - w / 2; y = m.y0 - h / 2; }
    addArtboard({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) });
    return;
  }
  if (Drag.moved) commit(Drag.handle ? 'Resize artboard' : 'Move artboard');
}
/* a step the artboard's size snaps to while dragging: ⅛ inch, or ¼ foot (none in pixels) */
function abSnapStep(a) {
  const u = abUnit(a);
  return u === 'in' ? abDPI(a) / 8 : u === 'ft' ? abDPI(a) * 3 : 0;
}
/* a new artboard is set up like the one you're on: same print resolution and units */
function addArtboard(opts = {}) {
  const a = AB();
  const w = opts.w || a.w, h = opts.h || a.h;
  const spot = opts.x != null ? { x: opts.x, y: opts.y } : nextArtboardSpot(w, h);
  const ab = makeArtboard({ name: `Artboard ${App.doc.artboards.length + 1}`, x: spot.x, y: spot.y, w, h, background: opts.background !== undefined ? opts.background : (a.background || '#ffffff'), dpi: a.dpi || 0, unit: a.unit || (a.dpi ? abUnit(a) : null) });
  if (opts.at != null) App.doc.artboards.splice(clamp(opts.at, 0, App.doc.artboards.length), 0, ab);
  else App.doc.artboards.push(ab);
  App.doc.active = ab.id;
  App.sel = []; App.artboardSelected = true;
  commit('Add artboard');
  UI.refreshAll();
  if (!opts.noFit) fitView('all');
  return ab;
}
/* a + beside an artboard: a new one the same size on that side. In the page order it comes after this one
   (right, below) or before it (left, above). The view only moves if the new one would be off screen. */
function addArtboardBeside(a, side) {
  const spot = artboardSpotBeside(a, side);
  const i = App.doc.artboards.indexOf(a);
  const ab = addArtboard({ x: spot.x, y: spot.y, w: a.w, h: a.h, at: side === 'left' || side === 'top' ? i : i + 1, noFit: true });
  const p0 = docToScreen(ab.x, ab.y), p1 = docToScreen(ab.x + ab.w, ab.y + ab.h), m = AB_ADD_TOP + AB_ADD_R + 4;
  const r = typeof ViewAids !== 'undefined' && ViewAids.rulers ? RULER : 0;
  if (p0.x < r + m || p0.y < r + m || p1.x > Stage.w - m || p1.y > Stage.h - DOCK_SPACE - m) fitView(unionBounds([a, ab]), 72);
  return ab;
}
function duplicateArtboard() {
  const a = AB();
  const spot = nextArtboardSpot(a.w, a.h);
  const ab = makeArtboard({ name: a.name + ' copy', x: spot.x, y: spot.y, w: a.w, h: a.h, background: a.background, dpi: a.dpi || 0, unit: a.unit || (a.dpi ? abUnit(a) : null) });
  App.doc.artboards.push(ab);
  const dx = ab.x - a.x, dy = ab.y - a.y;
  const gmap = {};
  for (const L of layersOf(a.id)) {
    const D = cloneLayerState(L);
    D.id = uid(); D.cx += dx; D.cy += dy; D.ab = ab.id;
    if (L.group) { if (!gmap[L.group]) { gmap[L.group] = uid('g'); App.groups[gmap[L.group]] = { ...App.groups[L.group] }; } D.group = gmap[L.group]; }
    App.layers.push(D);
  }
  App.doc.active = ab.id;
  commit('Duplicate artboard');
  UI.refreshAll();
  fitView('all');
}
async function deleteArtboard() {
  if (App.doc.artboards.length < 2) { toast('A design needs at least one artboard.'); return; }
  const a = AB();
  const n = layersOf(a.id).length;
  if (n && !(await confirmBox('Delete artboard?', `“${a.name}” and its ${n} layer${n === 1 ? '' : 's'} will be removed. You can undo this.`, 'Delete', true))) return;
  App.layers = App.layers.filter((l) => l.ab !== a.id);
  App.doc.artboards = App.doc.artboards.filter((x) => x.id !== a.id);
  App.doc.active = App.doc.artboards[0].id;
  cleanupGroups();
  App.sel = []; App.artboardSelected = false;
  commit('Delete artboard');
  UI.refreshAll();
  fitView('all');
}

/* ---------- crop ---------- */
const CROP_RATIOS = [['free', 'Free'], ['original', 'Original'], ['1:1', '1:1'], ['4:5', '4:5'], ['3:2', '3:2'], ['16:9', '16:9'], ['9:16', '9:16']];
function startCrop(L, quiet = false) {
  if (!L || L.type !== 'image') { if (!quiet) toast('Select a photo to crop.'); return; }
  if (L.locked) { toast('Unlock this layer to crop it.'); return; }
  if (L.placeholder) { toast('Drop a photo into this frame first.'); return; }
  App.crop = { id: L.id, before: { crop: L.crop ? { ...L.crop } : null, w: L.w, h: L.h, cx: L.cx, cy: L.cy }, ratio: 'free' };
  setSelection([L.id], { expand: false });
  if (App.tool !== 'crop') { App.tool = 'crop'; UI.refreshDock?.(); }
  UI.refreshOptions?.(); UI.selectionChanged?.();
  requestRender();
}
function applyCrop() {
  const C = App.crop;
  if (!C) return;
  App.crop = null;
  const L = getLayer(C.id);
  const b = C.before;
  if (L && (JSON.stringify(b.crop) !== JSON.stringify(L.crop) || b.w !== L.w || b.h !== L.h)) commit('Crop');
  UI.refreshOptions?.(); UI.refreshProps?.(true);
  requestRender();
}
function cancelCrop() {
  const C = App.crop;
  if (!C) return;
  const L = getLayer(C.id);
  if (L) Object.assign(L, { crop: C.before.crop, w: C.before.w, h: C.before.h, cx: C.before.cx, cy: C.before.cy });
  App.crop = null;
  UI.refreshOptions?.(); UI.syncProps?.();
  requestRender();
}
function resetCrop() {
  const L = App.crop && getLayer(App.crop.id);
  if (!L) return;
  const s = L.w / imgCrop(L).w;
  const c = localToDoc(L, ...(() => { const g = cropGeometry(L); return [g.left + g.iw / 2, g.top + g.ih / 2]; })());
  L.crop = null; L.w = L.src.width * s; L.h = L.src.height * s; L.cx = c.x; L.cy = c.y;
  if (L.frame) coverCrop(L);
  requestRender(); UI.syncProps?.(); UI.refreshOptions?.();
}
function setCropRatio(id) {
  const L = App.crop && getLayer(App.crop.id);
  if (!L) return;
  App.crop.ratio = id;
  const r = cropRatioValue(L, id);
  if (r) {
    const g = cropGeometry(L);
    let w = L.w, h = w / r;
    if (h > L.h) { h = L.h; w = h * r; }
    if (w > g.iw) { w = g.iw; h = w / r; }
    if (h > g.ih) { h = g.ih; w = h * r; }
    const c = imgCrop(L);
    const cx = c.x + c.w / 2, cy = c.y + c.h / 2;
    const ncw = w / g.sx, nch = h / g.sy;
    const nx = clamp(cx - ncw / 2, 0, L.src.width - ncw), ny = clamp(cy - nch / 2, 0, L.src.height - nch);
    const lc = { x: g.left + (nx + ncw / 2) * g.sx, y: g.top + (ny + nch / 2) * g.sy };
    const dc = localToDoc(L, lc.x, lc.y);
    L.crop = { x: nx, y: ny, w: ncw, h: nch }; L.w = w; L.h = h; L.cx = dc.x; L.cy = dc.y;
  }
  UI.refreshOptions?.(); UI.syncProps?.();
  requestRender();
}
function cropRatioValue(L, id) {
  if (id === 'free') return 0;
  if (id === 'original') return L.src.width / L.src.height;
  const [a, b] = id.split(':').map(Number);
  return a / b;
}
function frameImageCorners(L) {
  const g = cropGeometry(L);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([ux, uy]) => ({ ux, uy, x: ux < 0 ? g.left : g.left + g.iw, y: uy < 0 ? g.top : g.top + g.ih }));
}
function cropHandleAt(p) {
  const L = App.crop && getLayer(App.crop.id);
  if (!L) return null;
  if (L.frame) {
    for (const k of frameImageCorners(L)) {
      const q = localToDoc(L, k.x * (L.flipX ? -1 : 1), k.y * (L.flipY ? -1 : 1));
      const s = docToScreen(q.x, q.y);
      if (Math.hypot(p.x - s.x, p.y - s.y) <= 12) return { ux: k.ux, uy: k.uy, img: true };
    }
    return null;
  }
  for (const id of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
    const [ux, uy] = HMAP[id];
    const q = localToDoc(L, ux * L.w / 2 * (L.flipX ? -1 : 1), uy * L.h / 2 * (L.flipY ? -1 : 1));
    const s = docToScreen(q.x, q.y);
    if (Math.hypot(p.x - s.x, p.y - s.y) <= 12) return { ux, uy };
  }
  return null;
}
function downCrop(e, p, d) {
  if (!App.crop) {
    const hit = pickLayer(d, (l) => l.type === 'image');
    if (hit) startCrop(hit); else toast('Click a photo to crop it.');
    return;
  }
  const L = getLayer(App.crop.id);
  const h = cropHandleAt(p);
  const snap = { cx: L.cx, cy: L.cy, w: L.w, h: L.h, rot: L.rot, flipX: L.flipX, flipY: L.flipY, crop: { ...imgCrop(L) }, src: L.src };
  if (h) { Drag.mode = h.img ? 'frameScale' : 'cropResize'; Drag.ch = h; Drag.crop0 = snap; Drag.g0 = cropGeometry(L); return; }
  const lp = docToLocal(L, d.x, d.y);
  const g = cropGeometry(L);
  if ((Math.abs(lp.x) <= L.w / 2 && Math.abs(lp.y) <= L.h / 2) || (lp.x >= g.left && lp.x <= g.left + g.iw && lp.y >= g.top && lp.y <= g.top + g.ih)) {
    Drag.mode = 'cropPan'; Drag.crop0 = snap; Drag.g0 = g; return;
  }
  const other = pickLayer(d, (l) => l.type === 'image' && l.id !== L.id);
  applyCrop();
  if (other) startCrop(other); else setTool('move');
}
function cropDrag(e, d) {
  const L = getLayer(App.crop.id), s = Drag.crop0, g = Drag.g0;
  const lp = docToLocal(s, d.x, d.y), lp0 = docToLocal(s, Drag.start.d.x, Drag.start.d.y);
  if (Drag.mode === 'cropPan') {
    const c = s.crop;
    if (L.frame) { L.crop = { ...c, x: c.x - (lp.x - lp0.x) / g.sx, y: c.y - (lp.y - lp0.y) / g.sy }; clampFrameCrop(L); }
    else L.crop = { ...c, x: clamp(c.x - (lp.x - lp0.x) / g.sx, 0, L.src.width - c.w), y: clamp(c.y - (lp.y - lp0.y) / g.sy, 0, L.src.height - c.h) };
  } else if (Drag.mode === 'frameScale') {
    // drag a corner of the photo to make it bigger or smaller inside the frame; the opposite corner stays put
    const h = Drag.ch;
    const ax = h.ux < 0 ? g.left + g.iw : g.left, ay = h.uy < 0 ? g.top + g.ih : g.top;
    const k = Math.max(0.02, Math.max(((lp.x - ax) * h.ux) / g.iw, ((lp.y - ay) * h.uy) / g.ih));
    const iw = g.iw * k, ih = g.ih * k;
    const left = h.ux > 0 ? ax : ax - iw, top = h.uy > 0 ? ay : ay - ih;
    const sp = iw / L.src.width;                       // design units per photo pixel
    L.crop = { x: (-L.w / 2 - left) / sp, y: (-L.h / 2 - top) / sp, w: L.w / sp, h: L.h / sp };
    const z = frameZoom(L);
    if (z < frameFitZoom(L) || z > FRAME_ZOOM_MAX) setFrameZoom(L, z);
    else clampFrameCrop(L);
    UI.refreshOptions?.();
  } else {
    const h = Drag.ch;
    const minS = 12 / App.view.zoom;
    let l = -s.w / 2, r = s.w / 2, t = -s.h / 2, b = s.h / 2;
    if (h.ux < 0) l = clamp(lp.x, g.left, r - minS); if (h.ux > 0) r = clamp(lp.x, l + minS, g.left + g.iw);
    if (h.uy < 0) t = clamp(lp.y, g.top, b - minS); if (h.uy > 0) b = clamp(lp.y, t + minS, g.top + g.ih);
    const ratio = cropRatioValue(L, App.crop.ratio) || (e.shiftKey ? s.w / s.h : 0);
    if (ratio) {
      let w = r - l, hh = b - t;
      if (h.ux && h.uy) { if (w / hh > ratio) w = hh * ratio; else hh = w / ratio; }
      else if (h.ux) hh = w / ratio; else w = hh * ratio;
      if (h.ux < 0) l = r - w; else if (h.ux > 0) r = l + w; else { const cx = (l + r) / 2; l = cx - w / 2; r = cx + w / 2; }
      if (h.uy < 0) t = b - hh; else if (h.uy > 0) b = t + hh; else { const cy = (t + b) / 2; t = cy - hh / 2; b = cy + hh / 2; }
      if (l < g.left || r > g.left + g.iw || t < g.top || b > g.top + g.ih) return;
    }
    const w = r - l, hh = b - t;
    const c = localToDoc(s, (l + r) / 2, (t + b) / 2);
    L.crop = { x: (l - g.left) / g.sx, y: (t - g.top) / g.sy, w: w / g.sx, h: hh / g.sy };
    L.w = w; L.h = hh; L.cx = c.x; L.cy = c.y;
  }
  UI.syncProps?.();
  requestRender();
}

/* ---------- eyedropper ---------- */
function pickColorAt(p) {
  const dpr = Stage.dpr;
  let px;
  try { px = Stage.compCtx.getImageData(Math.floor(p.x * dpr), Math.floor(p.y * dpr), 1, 1).data; } catch (_) { return; }
  if (px[3] < 8) { toast('No color there. Click on the design.'); return; }
  applyPickedColor(rgbToHex(px[0], px[1], px[2]));
}
function applyPickedColor(hex) {
  App.opts.brush.color = hex;
  const L = selectedLayer();
  if (L && !L.locked && L.type === 'text') { L.color = hex; commit('Color'); }
  else if (L && !L.locked && L.type === 'shape') { fillSetColor(L.fill, hex); commit('Color'); }
  else if (L && !L.locked && L.type === 'vector' && L.paths.length === 1) { const p = L.paths[0]; if (p.fill) { p.fill = { ...p.fill, type: 'solid', color: hex }; } else p.stroke = hex; commit('Color'); }
  UI.refreshOptions?.(); UI.refreshProps?.(true);
  requestRender();
  toast(`Picked ${hex.toUpperCase()}`);
}

/* ---------- editing text ----------
   Straight text is edited right on the canvas, like Canva: the letters you see are the real ones, with a
   blinking cursor and the selection drawn over them, so wrapping, lists and alignment look exactly as
   they'll come out. A hidden text box takes the typing, so copy, paste, undo and accented letters work as
   usual. Curved, warped and path text are typed in a floating box instead. */
const TextEd = { canvas: false, blink: true, timer: 0, goalX: null, clicks: 0 };
const textCanvasEdit = (L) => !!L && Math.abs(L.curve || 0) < 1 && !textOnPath(L) && !(L.warp && L.warp.type && L.warp.type !== 'none');
function startTextEdit(L, selectAll, at = null) {
  if (!L || L.type !== 'text' || L.locked) return;
  App.editingTextId = L.id;
  Drag.textBefore = L.text;
  // a box-wide list from an older version becomes a list code on each line, so lines can differ
  if (L.list && L.list !== 'none' && textCanvasEdit(L)) { unboxList(L); remeasureText(L); }
  const ta = $('#textEditor');
  ta.value = L.text;
  ta.hidden = false;
  TextEd.canvas = textCanvasEdit(L);
  TextEd.goalX = null; TextEd.started = performance.now(); TextEd.lastClick = 0;
  ta.classList.toggle('ghost', TextEd.canvas);
  ta.focus();
  if (selectAll) ta.select();
  else if (at && TextEd.canvas) { const i = textIndexAt(L, at); ta.setSelectionRange(i, i); }
  else ta.setSelectionRange(ta.value.length, ta.value.length);
  ta.oninput = () => { L.text = ta.value; textEditSync(L, true); L.name = textLayerName(L); UI.syncProps?.(); UI.refreshLayersSoon?.(); };
  textEditSync(L, true);
  if (TextEd.canvas) caretBlink(true);
  requestRender();
}
/* after any change: re-lay out (a new list item shows its marker), follow the cursor, restart the blink */
function textEditSync(L, relayout = false) {
  if (!L) return;
  const ta = $('#textEditor');
  const para = TextEd.canvas ? (L.text.slice(0, ta.selectionStart).match(/\n/g) || []).length : -1;
  if (para !== (L._editPara ?? -1) || relayout) { L._editPara = para; remeasureText(L); }
  // the Lists buttons show the lines with the cursor, so they follow it from line to line
  const span = para + ':' + (TextEd.canvas ? (L.text.slice(0, ta.selectionEnd).match(/\n/g) || []).length : -1);
  if (span !== TextEd.span) { TextEd.span = span; UI.syncProps?.(); }
  positionTextEditor();
  TextEd.blink = true;
  requestRender();
}
function caretBlink(on) {
  clearInterval(TextEd.timer);
  TextEd.blink = true;
  if (on) TextEd.timer = setInterval(() => { if (!App.editingTextId || !TextEd.canvas) { clearInterval(TextEd.timer); return; } TextEd.blink = !TextEd.blink; requestRender(); }, 530);
}
function positionTextEditor() {
  const ta = $('#textEditor');
  if (!App.editingTextId) { if (ta) ta.hidden = true; return; }
  const L = getLayer(App.editingTextId);
  if (!L) return;
  const z = App.view.zoom;
  if (TextEd.canvas) {
    // the hidden box sits at the cursor, so accented-letter and emoji pickers open in the right place
    const lay = textLayout(L);
    const k = textLineAt(lay, ta.selectionEnd);
    const ln = lay.lines[k];
    const x = -L.w / 2 + textCaretX(L, ln, ta.selectionEnd), y = -L.h / 2 + ln.top;
    const d = localToDoc(L, x, y), s = docToScreen(d.x, d.y);
    Object.assign(ta.style, { font: fontCss(L, Math.max(8, L.size * z)), lineHeight: String(L.lineHeight), letterSpacing: '0px', textAlign: 'left', textTransform: 'none', color: 'transparent', width: '2px', height: Math.max(12, lay.lh * z) + 'px', left: s.x + 'px', top: s.y + 'px', transform: 'none', webkitTextStroke: '' });
    return;
  }
  let w = L.w, h = L.h;
  if (Math.abs(L.curve) >= 1 || L._layout?.warped) { const T = { ...L, curve: 0, warp: null, pathText: null }; measureTextLayer(T); w = T.w; h = T.h; }
  const ls = trackingPx(L) * z;
  const s = docToScreen(L.cx, L.cy);
  const W = w * z + Math.abs(ls) + 6, H = h * z + 2;
  Object.assign(ta.style, {
    font: fontCss(L, L.size * z), lineHeight: String(L.lineHeight), letterSpacing: ls + 'px', textAlign: L.align === 'justify' ? 'left' : L.align,
    textTransform: L.upper ? 'uppercase' : 'none', color: L.effect?.type === 'hollow' ? 'transparent' : L.color,
    width: W + 'px', height: H + 'px', left: (s.x - W / 2) + 'px', top: (s.y - H / 2) + 'px',
    transform: `rotate(${L.rot}deg) scale(${L.flipX ? -1 : 1}, ${L.flipY ? -1 : 1})`,
    webkitTextStroke: L.effect?.type === 'hollow' ? `1px ${L.color}` : '',
  });
}
function commitTextEdit() {
  if (!App.editingTextId) return;
  const L = getLayer(App.editingTextId);
  const ta = $('#textEditor');
  App.editingTextId = null;
  clearInterval(TextEd.timer);
  ta.hidden = true; ta.oninput = null; ta.classList.remove('ghost');
  if (L) {
    L._editPara = -1; remeasureText(L);
    if (!L.text.trim()) { removeLayer(L.id); commit('Delete text'); }
    else if (L.text !== Drag.textBefore) { L.name = textLayerName(L); commit('Edit text'); }
  }
  UI.refreshAll?.();
  requestRender();
}

/* ----- where the cursor goes: text index ↔ position, using the same layout the canvas draws ----- */
/* the line showing text index i (an index between two lines belongs to the line before) */
function textLineAt(lay, i) {
  let k = 0;
  lay.lines.forEach((ln, n) => { const rawStart = ln.first ? ln.start - (ln.prefix ?? ln.level) : ln.start; if (rawStart <= i) k = n; });
  return k;
}
function textAdvance(L, t) {
  if (!t) return 0;
  _mc.font = fontCss(L, L.size);
  _mc.letterSpacing = trackingPx(L) + 'px';
  const w = _mc.measureText(L.upper ? t.toUpperCase() : t).width;
  _mc.letterSpacing = '0px';
  return w;
}
/* x of the cursor at index i on line ln, from the box's left edge */
function textCaretX(L, ln, i) {
  i = clamp(i, ln.start, ln.end);
  let g = ln.segs[0];
  for (const s of ln.segs) if (s.s <= i) g = s;
  const n = clamp(i - g.s, 0, g.t.length);
  return g.x + textAdvance(L, L.text.slice(g.s, g.s + n));
}
/* the text index nearest a point in the design */
function textIndexAt(L, d) {
  const lay = textLayout(L);
  const p = docToLocal(L, d.x, d.y);
  const y = p.y + L.h / 2, x = p.x + L.w / 2;
  const k = clamp(Math.floor(y / lay.lh), 0, lay.lines.length - 1);
  return textIndexOnLine(L, lay.lines[k], x);
}
function textIndexOnLine(L, ln, x) {
  let best = ln.start, bd = Infinity;
  for (let i = ln.start; i <= ln.end; i++) {
    const dx = Math.abs(textCaretX(L, ln, i) - x);
    if (dx < bd) { bd = dx; best = i; } else if (dx > bd + L.size) break;
  }
  return best;
}
/* the word (or run of spaces) around index i */
function textWordAt(t, i) {
  const isW = (c) => /[\p{L}\p{N}_'’-]/u.test(c || '');
  let a = i, b = i;
  if (!isW(t[i]) && isW(t[i - 1])) { a = i - 1; b = i - 1; }
  const w = isW(t[a]);
  while (a > 0 && isW(t[a - 1]) === w && t[a - 1] !== '\n') a--;
  while (b < t.length && isW(t[b]) === w && t[b] !== '\n') b++;
  return [a, b];
}

/* ----- the mouse inside the text being edited ----- */
function textPointerDown(e, L, d) {
  const ta = $('#textEditor');
  const i = textIndexAt(L, d);
  const now = performance.now();
  TextEd.clicks = now - (TextEd.lastClick || 0) < 400 && Math.abs((TextEd.lastIdx ?? -9) - i) < 3 ? TextEd.clicks + 1 : 1;
  TextEd.lastClick = now; TextEd.lastIdx = i;
  let a = i, b = i;
  if (TextEd.clicks === 2) [a, b] = textWordAt(L.text, i);
  else if (TextEd.clicks >= 3) { a = L.text.lastIndexOf('\n', i - 1) + 1; b = L.text.indexOf('\n', i); if (b < 0) b = L.text.length; }
  else if (e.shiftKey) { const anc = ta.selectionDirection === 'backward' ? ta.selectionEnd : ta.selectionStart; a = Math.min(anc, i); b = Math.max(anc, i); Drag.textAnchor = anc; }
  if (!e.shiftKey || TextEd.clicks > 1) Drag.textAnchor = a;
  Drag.textRange = [a, b];
  ta.focus();
  ta.setSelectionRange(a, b, i < Drag.textAnchor ? 'backward' : 'forward');
  TextEd.goalX = null;
  Drag.mode = 'textSelect';
  textEditSync(L);
}
function textPointerMove(e, d) {
  const L = getLayer(App.editingTextId); if (!L) return;
  const ta = $('#textEditor');
  const i = textIndexAt(L, d);
  let a = Drag.textAnchor, b = i;
  if (TextEd.clicks === 2) { const [wa, wb] = textWordAt(L.text, i); const [ra, rb] = Drag.textRange; a = Math.min(ra, wa); b = Math.max(rb, wb); }
  ta.setSelectionRange(Math.min(a, b), Math.max(a, b), b < a ? 'backward' : 'forward');
  textEditSync(L);
}

/* ----- keys that depend on how the lines are laid out, plus list and style shortcuts ----- */
function textKeyDown(e) {
  const L = getLayer(App.editingTextId);
  const ta = $('#textEditor');
  if (!L) return;
  const mod = e.metaKey || e.ctrlKey;
  const after = () => setTimeout(() => { textEditSync(getLayer(App.editingTextId)); }, 0);
  // ⌘Z straight after a line became a list item brings back what was typed, with the cursor after it
  const undoAuto = TextEd.autoList && mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z';
  if (!['Control', 'Meta', 'Shift', 'Alt'].includes(e.key)) TextEd.autoList = false;
  if (undoAuto) { setTimeout(() => { ta.setSelectionRange(ta.selectionEnd, ta.selectionEnd); textEditSync(getLayer(App.editingTextId), true); UI.refreshProps?.(true); }, 0); return; }
  // style shortcuts work for both kinds of editing
  if (mod && !e.altKey) {
    const k = e.key.toLowerCase();
    if (k === 'b' && !e.shiftKey) { e.preventDefault(); toggleTextBold(L); return; }
    if (k === 'i' && !e.shiftKey) { e.preventDefault(); setTextStyle(L, 'italic', !L.italic, 'Italic'); return; }
    if (k === 'u' && !e.shiftKey) { e.preventDefault(); setTextStyle(L, 'underline', !L.underline, 'Underline'); return; }
    if (e.shiftKey && (e.code === 'Digit8' || k === '*')) { e.preventDefault(); applyListStyle(L, listStateOf(L) === 'bullets' ? 'none' : 'disc'); return; }
    if (e.shiftKey && (e.code === 'Digit7' || k === '&')) { e.preventDefault(); applyListStyle(L, listStateOf(L) === 'numbers' ? 'none' : 'decimal'); return; }
    if (e.shiftKey && k === 'x') { e.preventDefault(); setTextStyle(L, 'strike', !L.strike, 'Strikethrough'); return; }
  }
  if (!TextEd.canvas) return;
  const lay = textLayout(L);
  const s0 = ta.selectionStart, s1 = ta.selectionEnd;
  const back = ta.selectionDirection === 'backward';
  const head = back ? s0 : s1, anchor = back ? s1 : s0;
  const moveTo = (i, extend) => {
    if (extend) ta.setSelectionRange(Math.min(anchor, i), Math.max(anchor, i), i < anchor ? 'backward' : 'forward');
    else ta.setSelectionRange(i, i);
    textEditSync(L);
  };
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    if (mod) { after(); return; }      // top / bottom of the text: the browser does it
    e.preventDefault();
    const k = textLineAt(lay, head);
    const ln = lay.lines[k];
    if (TextEd.goalX == null) TextEd.goalX = textCaretX(L, ln, head);
    const nk = k + (e.key === 'ArrowUp' ? -1 : 1);
    const target = nk < 0 ? 0 : nk >= lay.lines.length ? L.text.length : textIndexOnLine(L, lay.lines[nk], TextEd.goalX);
    const g = TextEd.goalX;
    moveTo(target, e.shiftKey);
    TextEd.goalX = g;
    return;
  }
  TextEd.goalX = null;
  if (e.key === 'Home' || e.key === 'End' || (mod && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'))) {
    e.preventDefault();
    const ln = lay.lines[textLineAt(lay, head)];
    moveTo(e.key === 'Home' || e.key === 'ArrowLeft' ? ln.start : ln.end, e.shiftKey);
    return;
  }
  if (e.key === 'Tab') { e.preventDefault(); indentParagraphs(L, e.shiftKey ? -1 : 1); return; }
  const t = L.text;
  const ps = t.lastIndexOf('\n', s0 - 1) + 1;
  let pe = t.indexOf('\n', s0); if (pe < 0) pe = t.length;
  const para = t.slice(ps, pe), parts = paraParts(para), pre = parts.prefix, style = parts.style;
  const atStart = s0 === s1 && s0 === ps + pre;
  // type "1." "-" "*" "a." "i." … then a space at the start of a line: it becomes a list item, like Word and Canva
  if (e.key === ' ' && !mod && !e.altKey && s0 === s1 && !style) {
    const typed = t.slice(ps + pre, s0);
    const auto = autoListFor(typed);
    if (auto) {
      e.preventDefault();
      // the space goes in first as typed, so ⌘Z right after brings back "1. " as plain text, like Word
      document.execCommand('insertText', false, ' ');
      ta.setSelectionRange(ps + pre, s0 + 1);
      const code = listCode(auto.style) + (BULLET_LISTS.has(auto.style) ? '' : listStartCode(auto.start));
      document.execCommand('insertText', false, code);
      ta.setSelectionRange(ps + pre + code.length, ps + pre + code.length);
      TextEd.autoList = true;
      L.text = ta.value;
      textEditSync(L, true);
      UI.refreshProps?.(true);
      return;
    }
  }
  if (e.key === 'Backspace' && atStart && pre) {
    // at the start of a list item, Backspace turns it back into plain text; then it steps an indent back
    e.preventDefault();
    if (style) { ta.setSelectionRange(ps + parts.tabs, ps + pre); document.execCommand('delete'); ta.setSelectionRange(ps + parts.tabs, ps + parts.tabs); L.text = ta.value; textEditSync(L, true); UI.refreshProps?.(true); }
    else indentParagraphs(L, -1);
    return;
  }
  if (e.key === 'Delete' && s0 === s1 && t[s0] === '\n') {
    // joining the next line on: its hidden indent and list code go, not into the middle of this line
    const next = t.slice(s0 + 1, (t.indexOf('\n', s0 + 1) + 1 || t.length + 1) - 1);
    const np = paraPrefix(next);
    if (np) { e.preventDefault(); ta.setSelectionRange(s0, s0 + 1 + np); document.execCommand('delete'); ta.setSelectionRange(s0, s0); L.text = ta.value; textEditSync(L, true); return; }
  }
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.shiftKey && !e.altKey && s0 === s1) {
    // step over the hidden start of a line in one press
    if (e.key === 'ArrowLeft' && atStart && ps > 0) { e.preventDefault(); moveTo(ps - 1, false); return; }
    if (e.key === 'ArrowRight' && s0 === pe && pe < t.length) { e.preventDefault(); const np = paraPrefix(t.slice(pe + 1)); moveTo(pe + 1 + np, false); return; }
  }
  if (e.key === 'Enter' && !e.shiftKey && !mod && pre && s0 >= ps + pre && s1 <= pe) {
    const body = para.slice(pre);
    if (!body.trim() && s0 === s1) {
      // Enter on an empty item: an indented one steps back a level, otherwise the list ends here
      e.preventDefault();
      if (para.startsWith('\t')) indentParagraphs(L, -1);
      else if (style) { ta.setSelectionRange(ps + parts.tabs, ps + pre); document.execCommand('delete'); ta.setSelectionRange(ps + parts.tabs, ps + parts.tabs); L.text = ta.value; textEditSync(L, true); UI.refreshProps?.(true); }
      return;
    }
    // the next item starts with the same marker at the same level (and carries on counting)
    e.preventDefault();
    const next = '\n' + para.slice(0, parts.tabs + (style ? 1 : 0));
    document.execCommand('insertText', false, next);
    ta.setSelectionRange(s0 + next.length, s0 + next.length);
    return;
  }
  after();
}
/* what you typed before the space, as a list style: "-" "*" "•" bullets, "1." "1)" numbers, "a." letters, "i." roman */
function autoListFor(typed) {
  if (/^[-*•+]$/.test(typed)) return { style: 'disc' };
  if (typed === '–' || typed === '—' || typed === '--') return { style: 'dash' };
  if (typed === '>' || typed === '->' || typed === '→') return { style: 'arrow' };
  if (typed === '[]' || typed === '[ ]' || typed === '✓' || typed === '✔') return { style: 'check' };
  if (typed === 'o' || typed === '◦') return null;
  let m;
  if ((m = typed.match(/^(\d{1,4})([.)])$/))) return { style: m[2] === ')' ? 'decimal-paren' : 'decimal', start: +m[1] };
  const roman = (r) => { const v = { i: 1, v: 5, x: 10, l: 50, c: 100 }; let n = 0; const a = r.toLowerCase(); for (let k = 0; k < a.length; k++) { const x = v[a[k]], y = v[a[k + 1]] || 0; n += x < y ? -x : x; } return n; };
  if ((m = typed.match(/^(i|[ivx]{2,})\.$/))) return { style: 'lower-roman', start: roman(m[1]) };
  if ((m = typed.match(/^(I|[IVX]{2,})\.$/))) return { style: 'upper-roman', start: roman(m[1]) };
  if ((m = typed.match(/^([a-z])[.)]$/))) return { style: 'lower-alpha', start: m[1].charCodeAt(0) - 96 };
  if ((m = typed.match(/^([A-Z])[.)]$/))) return { style: 'upper-alpha', start: m[1].charCodeAt(0) - 64 };
  return null;
}
/* an older box-wide list turned into list codes on each line (its Start at goes on the first numbered item) */
function convertBoxList(L) {
  if (!L.list || L.list === 'none') return L.text;
  let first = (L.listStart || 1) > 1 && !BULLET_LISTS.has(L.list);
  return L.text.split('\n').map((p) => {
    if (paraListStyle(p) || !p.replace(/^\t*/, '').trim()) return p;
    let q = setParaList(p, L.list);
    if (first && !p.startsWith('\t')) { q = setParaStart(q, L.listStart); first = false; }
    return q;
  }).join('\n');
}
function unboxList(L) { L.text = convertBoxList(L); L.list = 'none'; L.listStart = 1; }
/* which kind of list the lines being worked on are: 'bullets', 'numbers', 'none' or 'mixed' */
function listStateOf(L) {
  const paras = listTargetParas(L).paras;
  const kinds = new Set(paras.filter((p) => p.replace(/^\t*/, '').trim() || paras.length === 1).map((p) => { const st = paraListStyle(p) || (L.list && L.list !== 'none' ? L.list : null); return !st ? 'none' : BULLET_LISTS.has(st) ? 'bullets' : 'numbers'; }));
  return kinds.size === 1 ? [...kinds][0] : kinds.size ? 'mixed' : 'none';
}
function listTargetParas(L) {
  const t = L.text;
  if (App.editingTextId === L.id && TextEd.canvas) {
    const ta = $('#textEditor');
    const a = ta.selectionStart, b = ta.selectionEnd;
    const ps = t.lastIndexOf('\n', a - 1) + 1;
    let pe = t.indexOf('\n', Math.max(a, b - (b > a && t[b - 1] === '\n' ? 1 : 0))); if (pe < 0) pe = t.length;
    return { ps, pe, paras: t.slice(ps, pe).split('\n') };
  }
  return { ps: 0, pe: t.length, paras: t.split('\n') };
}
/* set the list style of the lines with the cursor (while typing) or of every line */
function applyListStyle(L, style) {
  if (L.list && L.list !== 'none') unboxList(L);
  const { ps, pe, paras } = listTargetParas(L);
  const all = paras.length > 1;
  // across several lines, only the first keeps a start number, so the new list counts straight through
  let first = true;
  const out = paras.map((p) => {
    if (all && !p.replace(/^[\t\uFE00-\uFE0F]*/, '').trim()) return p;
    const q = setParaList(p, style);
    if (first) { first = false; return q; }
    return setParaStart(q, 0);
  }).join('\n');
  const editing = App.editingTextId === L.id && TextEd.canvas;
  if (editing) {
    const ta = $('#textEditor');
    const a = ta.selectionStart, b = ta.selectionEnd, before = L.text.length;
    if (ta.value !== L.text) ta.value = L.text;
    ta.focus();         // the change goes in through the text box, so ⌘Z undoes it while typing
    ta.setSelectionRange(ps, pe);
    document.execCommand('insertText', false, out);
    const d = ta.value.length - before;
    L.text = ta.value;
    ta.setSelectionRange(Math.max(ps, a + (a > ps ? d : 0)), Math.max(ps, b + d));
    textEditSync(L, true);
  } else {
    L.text = L.text.slice(0, ps) + out + L.text.slice(pe);
    remeasureText(L);
    commit(style === 'none' ? 'Remove list' : 'List');
  }
  UI.refreshProps?.(true);
  requestRender();
}
/* "Start at": the first item of the numbered list with the cursor (or the box's first numbered list) */
function listRunHead(L) {
  const paras = L.text.split('\n');
  const { ps } = listTargetParas(L);
  let k = (L.text.slice(0, ps).match(/\n/g) || []).length;
  const numbered = (p) => { const st = paraListStyle(p); return st && !BULLET_LISTS.has(st); };
  if (!(App.editingTextId === L.id && TextEd.canvas) || !numbered(paras[k])) k = paras.findIndex(numbered);
  if (k < 0) return -1;
  const lvl = paraParts(paras[k]).tabs;
  // back up to where this list starts at its level
  while (k > 0 && !(paraParts(paras[k]).start > 1 && paraParts(paras[k]).tabs === lvl)) {
    const q = paraParts(paras[k - 1]);
    if (!q.style || q.tabs < lvl) break;
    if (q.tabs === lvl && BULLET_LISTS.has(q.style)) break;
    k--;
    if (q.tabs === lvl && q.start > 1) break;
  }
  while (paraParts(paras[k]).tabs > lvl) k++;
  return k;
}
function listStartOf(L) {
  const k = listRunHead(L);
  if (k < 0) return Math.max(1, L.listStart || 1);
  return paraParts(L.text.split('\n')[k]).start || (paraParts(L.text.split('\n')[k]).tabs ? 1 : Math.max(1, L.listStart || 1));
}
function setListStart(L, n) {
  if (L.list && L.list !== 'none') { L.listStart = Math.max(1, Math.round(n)); remeasureText(L); return; }
  const k = listRunHead(L);
  if (k < 0) return;
  const paras = L.text.split('\n');
  paras[k] = setParaStart(paras[k], n);
  const editing = App.editingTextId === L.id && TextEd.canvas;
  const ta = $('#textEditor');
  const a = editing ? ta.selectionStart : 0, b = editing ? ta.selectionEnd : 0, before = L.text.length;
  const at = paras.slice(0, k).join('\n').length + (k ? 1 : 0);
  L.text = paras.join('\n');
  if (editing) { const d = L.text.length - before; ta.value = L.text; ta.setSelectionRange(a > at ? a + d : a, b > at ? b + d : b); textEditSync(L, true); }
  else remeasureText(L);
}
/* Tab / Shift+Tab: move the paragraphs in the selection in or out one level (kept as tabs at their start) */
function indentParagraphs(L, dir) {
  const ta = $('#textEditor');
  const t = L.text;
  let s0 = ta.selectionStart, s1 = ta.selectionEnd;
  const ps = t.lastIndexOf('\n', s0 - 1) + 1;
  let pe = t.indexOf('\n', Math.max(s0, s1 - (s1 > s0 && t[s1 - 1] === '\n' ? 1 : 0))); if (pe < 0) pe = t.length;
  const block = t.slice(ps, pe).split('\n');
  let d0 = 0, d1 = 0;
  const out = block.map((p, n) => {
    if (dir > 0) { if ((p.match(/^\t*/) || [''])[0].length >= 6) return p; if (n === 0) d0 = 1; d1 += 1; return '\t' + p; }
    if (p.startsWith('\t')) { if (n === 0) d0 = -1; d1 -= 1; return p.slice(1); }
    return p;
  }).join('\n');
  if (out === t.slice(ps, pe)) return;
  ta.setSelectionRange(ps, pe);
  document.execCommand('insertText', false, out);      // keeps ⌘Z working
  ta.setSelectionRange(Math.max(ps, s0 + d0), Math.max(ps, s1 + d1));
  L.text = ta.value;
  textEditSync(L, true);
  UI.syncProps?.();
}
function setTextStyle(L, key, value, label) {
  L[key] = value;
  remeasureText(L);
  if (key === 'italic') ensureFontLoaded(L.font, L.weight, L.italic);
  commit(label);
  UI.refreshProps?.(true);
  if (App.editingTextId === L.id) textEditSync(L, true);
  requestRender();
}
function toggleTextBold(L) {
  const ws = fontInfo(L.font).weights;
  const bold = L.weight >= 600;
  const want = bold ? 400 : 700;
  const w = ws.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a), ws[0] || want);
  if (w === L.weight) { toast(`${L.font} only comes in one weight.`, 'info'); return; }
  L.weight = w;
  ensureFontLoaded(L.font, L.weight, L.italic);
  setTextStyle(L, 'weight', w, 'Bold');
}
/* the cursor, the selection and the box outline, drawn over the canvas while editing (screen space) */
function drawTextEditOverlay(ctx, accent) {
  const L = getLayer(App.editingTextId);
  if (!L || !TextEd.canvas) return;
  const ta = $('#textEditor');
  const lay = textLayout(L);
  const S = (x, y) => { const d = localToDoc(L, x, y); return docToScreen(d.x, d.y); };
  const quad = (x0, y0, x1, y1) => { const a = S(x0, y0), b = S(x1, y0), c = S(x1, y1), d = S(x0, y1); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.closePath(); };
  const W2 = L.w / 2, H2 = L.h / 2;
  quad(-W2, -H2, W2, H2); ctx.strokeStyle = rgba(accent, 0.75); ctx.lineWidth = 1; ctx.setLineDash([4, 3]); ctx.stroke(); ctx.setLineDash([]);
  const a = Math.min(ta.selectionStart, ta.selectionEnd), b = Math.max(ta.selectionStart, ta.selectionEnd);
  if (a !== b) {
    ctx.fillStyle = rgba(accent, 0.3);
    lay.lines.forEach((ln, k) => {
      const next = lay.lines[k + 1];
      const lo = Math.max(a, ln.first ? ln.start - (ln.prefix ?? ln.level) : ln.start), hi = Math.min(b, next ? (next.first ? next.start - (next.prefix ?? next.level) : next.start) : L.text.length);
      if (lo > hi || (lo === hi && !(a <= lo && b > lo))) return;
      let x0 = textCaretX(L, ln, lo), x1 = textCaretX(L, ln, hi);
      if (b > ln.end && next) x1 = Math.max(x1, textCaretX(L, ln, ln.end) + L.size * 0.25);   // the line break is selected too
      if (x1 - x0 < 1) x1 = x0 + 1;
      quad(-W2 + x0, -H2 + ln.top, -W2 + x1, -H2 + ln.top + lay.lh); ctx.fill();
    });
  } else if (TextEd.blink && document.activeElement === ta) {
    const ln = lay.lines[textLineAt(lay, a)];
    const x = -W2 + textCaretX(L, ln, a);
    const top = S(x, -H2 + ln.top + lay.lh * 0.08), bot = S(x, -H2 + ln.top + lay.lh * 0.92);
    ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.lineTo(bot.x, bot.y);
    ctx.strokeStyle = accent; ctx.lineWidth = Math.max(1.5, Math.min(3, L.size * App.view.zoom * 0.04)); ctx.stroke();
  }
}

/* ---------- wheel, double click, context menu ---------- */
function onWheel(e) {
  e.preventDefault();
  if (!App.doc) return;
  const p = stagePoint(e);
  if (e.ctrlKey || e.metaKey) {
    const dy = clamp(e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY, -60, 60);
    zoomAt(App.view.zoom * Math.exp(-dy * 0.01), p.x, p.y);
  } else {
    const k = e.deltaMode === 1 ? 16 : 1;
    App.view.panX -= (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * k;
    App.view.panY -= (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * k;
    positionTextEditor();
    requestRender();
  }
}
function onDoubleClick(e) {
  const p = stagePoint(e);
  const d = screenToDoc(p.x, p.y);
  if (App.tool === 'pen') { if (App.pen) { const n = App.pen.nodes; if (n.length > 2) n.pop(); finishPen(); } return; }
  if (App.tool === 'direct') { directToggleSmooth(p); return; }
  if (App.tool === 'curve') { if (App.curve) { App.curve.nodes.pop(); finishCurve(); } else directToggleSmooth(p); return; }
  if (App.tool !== 'move') return;
  const L = pickLayer(d);
  if (!L || L.locked) return;
  if (L.type === 'text') {
    if (App.editingTextId === L.id) {
      // editing began on the first click of this double-click: select the word, like Canva
      if (performance.now() - (TextEd.started || 0) < 700 && textCanvasEdit(L)) { const ta = $('#textEditor'); const [a, b] = textWordAt(L.text, textIndexAt(L, d)); ta.setSelectionRange(a, b); textEditSync(L); }
      return;
    }
    startTextEdit(L, !textCanvasEdit(L), d);
    if (textCanvasEdit(L)) { const ta = $('#textEditor'); const [a, b] = textWordAt(L.text, textIndexAt(L, d)); ta.setSelectionRange(a, b); textEditSync(L); }
  }
  else if (L.type === 'image' && !L.placeholder) startCrop(L);
  else if (L.type === 'vector' || L.type === 'shape') { setSelection([L.id], { expand: false }); setTool('direct'); App.direct = { id: L.type === 'vector' ? L.id : null, nodes: [] }; if (L.type === 'shape') { convertShapeToVector(L); App.direct.id = L.id; commit('Convert to vector'); } UI.selectionChanged(); }
}
function onContextMenu(e) {
  e.preventDefault();
  if (!App.doc) return;
  if (App.editingTextId) commitTextEdit();
  const p = stagePoint(e);
  const L = pickLayer(screenToDoc(p.x, p.y));
  if (L && !isSelected(L.id)) { setSelection([L.id]); UI.selectionChanged(); }
  UI.showContextMenu(e.clientX, e.clientY, L);
}

/* ---------- keyboard ---------- */
function isTypingTarget(t) { return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable); }
function onKeyDown(e) {
  // Ctrl+Tab: the next open design (with Shift, the one before), even while typing
  if (e.key === 'Tab' && e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); Tabs.cycle(e.shiftKey ? -1 : 1); return; }
  if (isTypingTarget(e.target)) return;
  if ($('#modalBack') && e.key !== 'Escape') return;
  const mod = e.metaKey || e.ctrlKey;
  const k = e.key.toLowerCase();
  if (e.code === 'Space' && !mod) { if (!spaceHeld) { spaceHeld = true; updateCursor(); } e.preventDefault(); return; }
  if (mod) {
    // In the desktop app the menu bar owns these shortcuts; handling them here too would run them twice.
    if (isNative() && !['{', '}', '+'].includes(k)) return;
    const map = {
      z: () => (e.shiftKey ? redo() : undo()), y: () => redo(),
      d: () => Actions.duplicate(), s: () => (e.shiftKey ? IO.saveCopyAs() : IO.saveProject()),
      o: () => IO.openDialog(), e: () => UI.openExport(), n: () => UI.showHome('home'),
      g: () => (e.shiftKey ? Actions.ungroup() : Actions.group()),
      r: () => (e.shiftKey ? toggleViewAid('rulers') : null),
      "'": () => toggleViewAid('grid'), ';': () => toggleViewAid('guides'),
      7: () => (e.altKey ? Actions.releaseClip() : Actions.clip()),
      a: () => Actions.selectAll(),
      0: () => fitView(e.shiftKey ? 'all' : 'active'), 1: () => zoomAt(1), '=': () => zoomStep(1), '+': () => zoomStep(1), '-': () => zoomStep(-1),
      ']': () => Actions.arrange(e.shiftKey ? 'front' : 'forward'), '[': () => Actions.arrange(e.shiftKey ? 'back' : 'backward'),
      '}': () => Actions.arrange('front'), '{': () => Actions.arrange('back'),
    };
    const fn = map[k];
    if (fn) { e.preventDefault(); fn(); }
    return;
  }
  if (e.key === 'Escape') {
    if ($('#modalBack')) { closeModal(); return; }
    if (closePopover() || closeContextMenu?.()) return;
    if (gpKeyDown(e)) return;
    if (App.crop) { cancelCrop(); setTool('move'); return; }
    if (App.pen) { App.pen.nodes?.length >= 2 ? finishPen() : cancelPen(); return; }
    if (App.curve) { finishCurve(); return; }
    if (App.direct.nodes.length) { App.direct.nodes = []; requestRender(); return; }
    if (App.sel.length || App.artboardSelected) { App.sel = []; App.artboardSelected = false; UI.selectionChanged(); }
    return;
  }
  if (e.key === 'Enter') {
    if (App.crop) { e.preventDefault(); applyCrop(); setTool('move'); return; }
    if (App.pen) { e.preventDefault(); finishPen(); return; }
    if (App.curve) { e.preventDefault(); finishCurve(); return; }
    const L = selectedLayer();
    if (L && L.type === 'text') { e.preventDefault(); startTextEdit(L, true); }
    return;
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    if (gpKeyDown(e)) return;
    if ((App.tool === 'direct' || App.tool === 'curve') && directDeleteNodes()) return;
    if (App.sel.length) { Actions.remove(); return; }
    if (App.artboardSelected) deleteArtboard();
    return;
  }
  if (e.key.startsWith('Arrow')) {
    const step = e.shiftKey ? 10 : 1;
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    e.preventDefault();
    if ((App.tool === 'direct' || App.tool === 'curve') && nudgeDirect(dx, dy)) { clearTimeout(Drag.nudgeT); Drag.nudgeT = setTimeout(() => commit('Nudge points'), 400); requestRender(); return; }
    const Ls = selectedLayers().filter((l) => !l.locked);
    if (!Ls.length) return;
    for (const L of Ls) { L.cx += dx; L.cy += dy; }
    clearTimeout(Drag.nudgeT); Drag.nudgeT = setTimeout(() => commit('Nudge'), 400);
    UI.syncProps?.(); requestRender(); return;
  }
  if (k === '[' || k === ']') {
    const o = App.opts[App.tool];
    if (o && 'size' in o) { o.size = clamp(Math.round(o.size * (k === ']' ? 1.15 : 0.87)), 1, 1000); UI.refreshOptions?.(); requestRender(); }
    return;
  }
  if (k === 'o' && e.shiftKey) { setTool('artboard'); e.preventDefault(); return; }
  const t = TOOLS.find((x) => x.key.length === 1 && x.key.toLowerCase() === k);
  if (t && !e.shiftKey && !e.altKey) { setTool(t.id); e.preventDefault(); }
}
