/* Oholio Design — brush engine: stamped tips with hardness, flow, spacing, smoothing and pen pressure */
'use strict';

const BRUSH_TYPES = [
  { id: 'round', label: 'Round', tip: 'round', spacing: 0.08, defaults: { size: 24, hardness: 85, opacity: 100, flow: 100 } },
  { id: 'soft', label: 'Airbrush', tip: 'round', spacing: 0.06, soft: true, defaults: { size: 90, hardness: 0, opacity: 100, flow: 18 } },
  { id: 'marker', label: 'Marker', tip: 'round', spacing: 0.05, defaults: { size: 18, hardness: 96, opacity: 90, flow: 100 } },
  { id: 'pencil', label: 'Pencil', tip: 'grain', spacing: 0.12, defaults: { size: 5, hardness: 100, opacity: 95, flow: 85 } },
  { id: 'calligraphy', label: 'Calligraphy', tip: 'ellipse', ratio: 0.22, angle: -40, spacing: 0.03, defaults: { size: 30, hardness: 100, opacity: 100, flow: 100 } },
  { id: 'highlighter', label: 'Highlighter', tip: 'chisel', ratio: 0.32, angle: 0, spacing: 0.04, blend: 'multiply', defaults: { size: 34, hardness: 100, opacity: 45, flow: 100 } },
  { id: 'spray', label: 'Spray', tip: 'spray', spacing: 0.22, defaults: { size: 70, hardness: 100, opacity: 100, flow: 100 } },
  { id: 'chalk', label: 'Chalk', tip: 'chalk', spacing: 0.1, jitter: 0.45, defaults: { size: 26, hardness: 100, opacity: 100, flow: 90 } },
];
const brushType = (id) => BRUSH_TYPES.find((b) => b.id === id) || BRUSH_TYPES[0];

/* per-brush memory of the last settings the person used */
function chooseBrushType(tool, id) {
  const o = App.opts[tool];
  const mem = store.get('brushPresets', {});
  mem[`${tool}:${o.type}`] = { size: o.size, hardness: o.hardness, opacity: o.opacity, flow: o.flow };
  const next = mem[`${tool}:${id}`] || brushType(id).defaults;
  Object.assign(o, { type: id }, next);
  store.set('brushPresets', mem);
}

/* ---------- tips (white alpha masks, tinted on demand) ---------- */
const _tips = new Map();
function brushTip(type, size, hardness, color) {
  const B = brushType(type);
  const s = Math.max(1, Math.round(size * 2) / 2);
  const key = `${type}|${s}|${hardness}|${color}`;
  let t = _tips.get(key);
  if (t) return t;
  if (_tips.size > 120) _tips.clear();
  const D = Math.ceil(s) + 4;
  const c = document.createElement('canvas'); c.width = c.height = D;
  const x = c.getContext('2d');
  const r = s / 2, cx = D / 2;
  const R = rng(Math.round(s * 13) + 7);
  x.fillStyle = '#fff';
  switch (B.tip) {
    case 'ellipse': case 'chisel': {
      x.translate(cx, cx); x.rotate((B.angle || 0) * DEG);
      x.beginPath();
      if (B.tip === 'ellipse') x.ellipse(0, 0, r, Math.max(0.6, r * B.ratio), 0, 0, Math.PI * 2);
      else x.rect(-Math.max(0.6, r * B.ratio), -r, Math.max(1.2, r * B.ratio * 2), r * 2);
      x.fill(); break;
    }
    case 'grain': case 'chalk': {
      x.beginPath(); x.arc(cx, cx, r, 0, Math.PI * 2); x.fill();
      const id = x.getImageData(0, 0, D, D); const d = id.data;
      const heavy = B.tip === 'chalk';
      for (let i = 3; i < d.length; i += 4) if (d[i]) {
        const n = R();
        d[i] = heavy ? (n < 0.42 ? 0 : d[i] * (0.55 + n * 0.45)) : d[i] * (0.35 + n * 0.65);
      }
      x.putImageData(id, 0, 0); break;
    }
    case 'spray': break;
    default: {
      const hard = B.soft ? 0 : hardness / 100;
      if (hard >= 0.99 || r < 1.5) { x.beginPath(); x.arc(cx, cx, r, 0, Math.PI * 2); x.fill(); }
      else {
        const g = x.createRadialGradient(cx, cx, r * hard, cx, cx, r);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        if (B.soft) g.addColorStop(0.5, 'rgba(255,255,255,0.45)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g; x.fillRect(0, 0, D, D);
      }
    }
  }
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = color; x.fillRect(0, 0, D, D);
  t = { c, half: D / 2 };
  _tips.set(key, t);
  return t;
}

function placeDab(lv, x, y, size) {
  const B = brushType(lv.type);
  const g = lv.ctx;
  if (B.tip === 'spray') {
    const n = Math.max(3, Math.round(size * 0.35));
    g.fillStyle = lv.color;
    g.globalAlpha = lv.flow;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * size / 2;
      const dot = Math.max(0.5, (0.5 + Math.random()) * Math.max(0.6, size * 0.018));
      g.beginPath(); g.arc(x + Math.cos(a) * rr, y + Math.sin(a) * rr, dot, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
    return;
  }
  const tip = brushTip(lv.type, size, lv.hardness, lv.color);
  g.globalAlpha = B.jitter ? lv.flow * (1 - Math.random() * B.jitter) : lv.flow;
  if (B.tip === 'chalk' || B.tip === 'grain') {
    g.save(); g.translate(x, y); g.rotate(Math.random() * Math.PI * 2); g.drawImage(tip.c, -tip.half, -tip.half); g.restore();
  } else g.drawImage(tip.c, x - tip.half, y - tip.half);
  g.globalAlpha = 1;
}

/* Lay dabs from the last point to p (source pixels), honoring spacing. */
function strokeSegment(lv, p, size) {
  if (!lv.last) { placeDab(lv, p.x, p.y, size); lv.last = { ...p }; lv.lastSize = size; lv.residue = 0; return; }
  const B = brushType(lv.type);
  const dx = p.x - lv.last.x, dy = p.y - lv.last.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.01) return;
  const step = Math.max(0.35, Math.min(size, lv.lastSize) * B.spacing);
  let t = lv.residue > 0 ? lv.residue : step;
  while (t <= dist) {
    const k = t / dist;
    placeDab(lv, lv.last.x + dx * k, lv.last.y + dy * k, lerp(lv.lastSize, size, k));
    t += step;
  }
  lv.residue = t - dist;
  lv.last = { ...p }; lv.lastSize = size;
}

/* ---------- strokes on layers ---------- */
function startStroke(e, d) {
  const tool = App.tool;
  let L = selectedLayer();
  if (tool === 'brush') {
    if (!L || L.type !== 'image' || L.locked || !L.visible || L.placeholder) {
      L = makeDrawingLayer();
      addLayer(L, { index: App.layers.length });
      UI.selectionChanged();
    }
  } else {
    if (!L || L.type !== 'image') {
      toast(L ? 'The eraser works on photos and drawings. Right-click this layer and choose “Convert to pixels” first.' : 'Select a photo or drawing to erase.', 'info', 4200);
      return false;
    }
    if (L.locked) { toast('This layer is locked. Unlock it in the Layers panel to edit it.'); return false; }
    if (tool === 'restore' && !L.mask) { toast('Nothing to restore yet. The restore brush paints back areas you erased.'); return false; }
  }
  if (tool === 'brush') { L.src = cloneCanvas(L.src); L.src.__hasAlpha = true; }
  else if (L.mask) L.mask = cloneCanvas(L.mask);
  else { L.mask = newCanvas(L.src.width, L.src.height); const mx = L.mask.getContext('2d'); mx.fillStyle = '#000'; mx.fillRect(0, 0, L.mask.width, L.mask.height); }
  const o = App.opts[tool];
  const B = brushType(o.type);
  const buf = newCanvas(L.src.width, L.src.height);
  const scale = imgCrop(L).w / L.w;
  L._live = {
    kind: tool === 'brush' ? 'brush' : tool === 'eraser' ? 'erase' : 'restore',
    type: o.type, buf, ctx: buf.getContext('2d'), scale,
    size: Math.max(0.5, o.size * scale), hardness: o.hardness, flow: o.flow / 100,
    alpha: o.opacity / 100, color: tool === 'brush' ? o.color : '#000000',
    blend: tool === 'brush' ? (B.blend || 'source-over') : null,
    smoothing: o.smoothing / 100, pressureOn: o.pressure, last: null, sm: null, ver: 1,
  };
  Drag.mode = 'stroke'; Drag.layer = L;
  strokeTo(e, d);
  return true;
}
function strokeTo(e, d) {
  const L = Drag.layer, lv = L && L._live;
  if (!lv) return;
  const raw = docToSrc(L, d.x, d.y);
  lv.raw = raw;
  if (!lv.sm) lv.sm = { x: raw.x, y: raw.y };
  else { const k = 1 - lv.smoothing * 0.88; lv.sm.x += (raw.x - lv.sm.x) * k; lv.sm.y += (raw.y - lv.sm.y) * k; }
  const pen = e && e.pointerType === 'pen' && lv.pressureOn;
  const size = lv.size * (pen ? 0.2 + 0.8 * (e.pressure || 0.5) : 1);
  strokeSegment(lv, lv.sm, size);
  lv.ver++;
  requestRender();
}
function endStroke() {
  const L = Drag.layer, lv = L && L._live;
  if (!lv) return;
  if (lv.raw && lv.last) strokeSegment(lv, lv.raw, lv.lastSize || lv.size);
  const target = lv.kind === 'brush' ? L.src : L.mask;
  const x = target.getContext('2d');
  x.save();
  x.globalAlpha = lv.alpha;
  x.globalCompositeOperation = lv.kind === 'erase' ? 'destination-out' : lv.kind === 'brush' ? (lv.blend || 'source-over') : 'source-over';
  x.drawImage(lv.buf, 0, 0);
  x.restore();
  touch(target);
  L._live = null;
  commit(lv.kind === 'brush' ? 'Brush stroke' : lv.kind === 'erase' ? 'Erase' : 'Restore');
}

/* ---------- brush picker (options bar) ---------- */
function brushPreview(typeId, color, w = 132, h = 40) {
  const c = document.createElement('canvas');
  const dpr = 2; c.width = w * dpr; c.height = h * dpr;
  const B = brushType(typeId);
  const lv = { type: typeId, ctx: c.getContext('2d'), hardness: B.defaults.hardness, flow: B.defaults.flow / 100, color, last: null };
  const size = clamp(B.defaults.size, 6, 26) * dpr;
  const N = 60;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const px = (10 + t * (w - 20)) * dpr;
    const py = (h / 2 + Math.sin(t * Math.PI * 2) * (h * 0.22)) * dpr;
    strokeSegment(lv, { x: px, y: py }, size * (B.id === 'pencil' ? 0.5 : 1) * (0.75 + 0.25 * Math.sin(t * Math.PI)));
  }
  if (B.defaults.opacity < 100) c.style.opacity = B.defaults.opacity / 100;
  c.className = 'brush-preview';
  return c;
}
function openBrushMenu(anchor, tool) {
  const o = App.opts[tool];
  const grid = el('div', { class: 'brush-grid' });
  const color = tool === 'brush' ? o.color : (document.documentElement.dataset.resolvedTheme === 'dark' ? '#e9ecff' : '#1d2142');
  for (const B of BRUSH_TYPES) {
    const b = el('button', { class: 'brush-card' + (o.type === B.id ? ' on' : ''), onclick: () => { chooseBrushType(tool, B.id); closePopover(); UI.refreshOptions(); } },
      brushPreview(B.id, color), el('span', {}, B.label));
    grid.append(b);
  }
  openPopover(anchor, el('div', { class: 'brush-menu' }, el('div', { class: 'pop-title' }, 'Brushes'), grid), { width: 320 });
}
