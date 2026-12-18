/* Oholio Design — vector artwork: path data, pen & pencil, direct selection, pathfinder, image trace, recolor, SVG export */
'use strict';

const fmt = (n) => (Math.round(n * 100) / 100).toString();

/* ---------- a canvas-like recorder that turns path calls into SVG path data ---------- */
class PathRecorder {
  constructor() { this.d = []; this.cx = 0; this.cy = 0; this.sx = 0; this.sy = 0; }
  beginPath() { this.d = []; }
  moveTo(x, y) { this.d.push(`M${fmt(x)} ${fmt(y)}`); this.cx = this.sx = x; this.cy = this.sy = y; }
  lineTo(x, y) { if (!this.d.length) return this.moveTo(x, y); this.d.push(`L${fmt(x)} ${fmt(y)}`); this.cx = x; this.cy = y; }
  bezierCurveTo(a, b, c, d, x, y) { if (!this.d.length) this.moveTo(this.cx, this.cy); this.d.push(`C${fmt(a)} ${fmt(b)} ${fmt(c)} ${fmt(d)} ${fmt(x)} ${fmt(y)}`); this.cx = x; this.cy = y; }
  quadraticCurveTo(qx, qy, x, y) {
    const c1x = this.cx + (2 / 3) * (qx - this.cx), c1y = this.cy + (2 / 3) * (qy - this.cy);
    const c2x = x + (2 / 3) * (qx - x), c2y = y + (2 / 3) * (qy - y);
    this.bezierCurveTo(c1x, c1y, c2x, c2y, x, y);
  }
  closePath() { this.d.push('Z'); this.cx = this.sx; this.cy = this.sy; }
  rect(x, y, w, h) { this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h); this.closePath(); }
  roundRect(x, y, w, h, r) {
    r = Array.isArray(r) ? r[0] : r;
    r = Math.max(0, Math.min(r || 0, Math.abs(w) / 2, Math.abs(h) / 2));
    if (!r) return this.rect(x, y, w, h);
    this.moveTo(x + r, y); this.lineTo(x + w - r, y);
    this.ellipse(x + w - r, y + r, r, r, 0, -Math.PI / 2, 0, false, true);
    this.lineTo(x + w, y + h - r);
    this.ellipse(x + w - r, y + h - r, r, r, 0, 0, Math.PI / 2, false, true);
    this.lineTo(x + r, y + h);
    this.ellipse(x + r, y + h - r, r, r, 0, Math.PI / 2, Math.PI, false, true);
    this.lineTo(x, y + r);
    this.ellipse(x + r, y + r, r, r, 0, Math.PI, Math.PI * 1.5, false, true);
    this.closePath();
  }
  arc(cx, cy, r, a0, a1, ccw) { this.ellipse(cx, cy, r, r, 0, a0, a1, ccw); }
  ellipse(cx, cy, rx, ry, _rot, a0, a1, ccw = false, cont = false) {
    let span = a1 - a0;
    if (Math.abs(span) >= Math.PI * 2 - 1e-9) span = ccw ? -Math.PI * 2 : Math.PI * 2;
    else if (!ccw && span < 0) span += Math.PI * 2;
    else if (ccw && span > 0) span -= Math.PI * 2;
    const sx = cx + Math.cos(a0) * rx, sy = cy + Math.sin(a0) * ry;
    if (!this.d.length) this.moveTo(sx, sy);
    else if (!cont && (Math.abs(sx - this.cx) > 1e-6 || Math.abs(sy - this.cy) > 1e-6)) this.lineTo(sx, sy);
    const n = Math.max(1, Math.ceil(Math.abs(span) / (Math.PI / 2) - 1e-9));
    const step = span / n, k = (4 / 3) * Math.tan(step / 4);
    let t = a0;
    for (let i = 0; i < n; i++) {
      const t2 = t + step;
      const c0 = Math.cos(t), s0 = Math.sin(t), c1 = Math.cos(t2), s1 = Math.sin(t2);
      this.bezierCurveTo(cx + (c0 - k * s0) * rx, cy + (s0 + k * c0) * ry, cx + (c1 + k * s1) * rx, cy + (s1 - k * c1) * ry, cx + c1 * rx, cy + s1 * ry);
      t = t2;
    }
  }
  fill() {} stroke() {} clip() {} save() {} restore() {} translate() {} rotate() {} scale() {} fillRect() {} strokeRect() {}
  toString() { return this.d.join(' '); }
}
function recordPath(fn) { const r = new PathRecorder(); fn(r); return r.toString(); }

/* ---------- path data ⇄ editable nodes ---------- */
const nd = (x, y) => ({ x, y, ix: x, iy: y, ox: x, oy: y });
/* SVG path data → subpaths of editable nodes. Reads every command, including elliptical arcs (turned into
   cubic curves) and compact arc flags like "a1 1 0 011 1" that icon sets use. */
const _NUM_RE = /[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/y;
function arcToCubics(x1, y1, rx, ry, phiDeg, fa, fs, x2, y2) {
  rx = Math.abs(rx); ry = Math.abs(ry);
  if ((x1 === x2 && y1 === y2) || !rx || !ry) return null;
  const phi = (phiDeg * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy, y1p = -sin * dx + cos * dy;
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) { const k = Math.sqrt(lam); rx *= k; ry *= k; }
  const rx2 = rx * rx, ry2 = ry * ry;
  const den = rx2 * y1p * y1p + ry2 * x1p * x1p;
  let coef = den ? Math.sqrt(Math.max(0, rx2 * ry2 - den) / den) : 0;
  if (fa === fs) coef = -coef;
  const cxp = (coef * rx * y1p) / ry, cyp = (-coef * ry * x1p) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2, cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!fs && dt > 0) dt -= Math.PI * 2; else if (fs && dt < 0) dt += Math.PI * 2;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9));
  const step = dt / n, k = (4 / 3) * Math.tan(step / 4);
  const P = (ex, ey) => [cx + cos * rx * ex - sin * ry * ey, cy + sin * rx * ex + cos * ry * ey];
  const out = [];
  let t = t1;
  for (let i = 0; i < n; i++) {
    const c0 = Math.cos(t), s0 = Math.sin(t), t2 = t + step, c1 = Math.cos(t2), s1 = Math.sin(t2);
    const end = i === n - 1 ? [x2, y2] : P(c1, s1);
    out.push([...P(c0 - k * s0, s0 + k * c0), ...P(c1 + k * s1, s1 - k * c1), ...end]);
    t = t2;
  }
  return out;
}
function parsePathD(d) {
  const str = String(d || ''), N = str.length;
  let p = 0;
  const ws = () => { while (p < N) { const c = str.charCodeAt(p); if (c === 32 || c === 44 || c === 9 || c === 10 || c === 13 || c === 12) p++; else break; } };
  const num = () => { ws(); _NUM_RE.lastIndex = p; const m = _NUM_RE.exec(str); if (!m) return NaN; p = _NUM_RE.lastIndex; return parseFloat(m[0]); };
  const flag = () => { ws(); const c = str[p]; if (c === '0' || c === '1') { p++; return c === '1' ? 1 : 0; } return NaN; };
  const sub = [];
  let cmd = '', cur = null, x = 0, y = 0, sx = 0, sy = 0, lastC = null, lastQ = null;
  const startSub = (px, py) => { cur = { closed: false, nodes: [nd(px, py)] }; sub.push(cur); sx = px; sy = py; };
  const lineTo = (px, py) => { if (!cur) startSub(x, y); cur.nodes.push(nd(px, py)); };
  const curveTo = (c1x, c1y, c2x, c2y, px, py) => {
    if (!cur) startSub(x, y);
    const prev = cur.nodes[cur.nodes.length - 1];
    prev.ox = c1x; prev.oy = c1y;
    cur.nodes.push({ x: px, y: py, ix: c2x, iy: c2y, ox: px, oy: py });
  };
  const close = () => {
    if (cur) {
      cur.closed = true;
      const n = cur.nodes;
      if (n.length > 1) {
        const a = n[0], b = n[n.length - 1];
        if (Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6) { a.ix = b.ix; a.iy = b.iy; n.pop(); }
      }
    }
    x = sx; y = sy; cur = null; lastC = lastQ = null;
  };
  while (p < N) {
    ws();
    if (p >= N) break;
    const ch = str[p];
    if (/[a-zA-Z]/.test(ch)) {
      p++;
      if (ch === 'z' || ch === 'Z') { close(); cmd = ''; continue; }
      cmd = ch;
    } else if (!cmd) { p++; continue; }
    const rel = cmd >= 'a';
    const ox = rel ? x : 0, oy = rel ? y : 0;
    const at = p;
    switch (cmd.toUpperCase()) {
      case 'M': { const px = num() + ox, py = num() + oy; if (Number.isNaN(px + py)) break; startSub(px, py); x = px; y = py; cmd = rel ? 'l' : 'L'; lastC = lastQ = null; break; }
      case 'L': { const px = num() + ox, py = num() + oy; if (Number.isNaN(px + py)) break; lineTo(px, py); x = px; y = py; lastC = lastQ = null; break; }
      case 'H': { const px = num() + (rel ? x : 0); if (Number.isNaN(px)) break; lineTo(px, y); x = px; lastC = lastQ = null; break; }
      case 'V': { const py = num() + (rel ? y : 0); if (Number.isNaN(py)) break; lineTo(x, py); y = py; lastC = lastQ = null; break; }
      case 'C': { const a = num() + ox, b = num() + oy, c = num() + ox, e = num() + oy, px = num() + ox, py = num() + oy; if (Number.isNaN(a + b + c + e + px + py)) break; curveTo(a, b, c, e, px, py); lastC = [c, e]; lastQ = null; x = px; y = py; break; }
      case 'S': { const c = num() + ox, e = num() + oy, px = num() + ox, py = num() + oy; if (Number.isNaN(c + e + px + py)) break; const a = lastC ? 2 * x - lastC[0] : x, b = lastC ? 2 * y - lastC[1] : y; curveTo(a, b, c, e, px, py); lastC = [c, e]; lastQ = null; x = px; y = py; break; }
      case 'Q': { const qx = num() + ox, qy = num() + oy, px = num() + ox, py = num() + oy; if (Number.isNaN(qx + qy + px + py)) break; curveTo(x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), px + (2 / 3) * (qx - px), py + (2 / 3) * (qy - py), px, py); lastQ = [qx, qy]; lastC = null; x = px; y = py; break; }
      case 'T': { const px = num() + ox, py = num() + oy; if (Number.isNaN(px + py)) break; const qx = lastQ ? 2 * x - lastQ[0] : x, qy = lastQ ? 2 * y - lastQ[1] : y; curveTo(x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), px + (2 / 3) * (qx - px), py + (2 / 3) * (qy - py), px, py); lastQ = [qx, qy]; lastC = null; x = px; y = py; break; }
      case 'A': {
        const rx = num(), ry = num(), rot = num(), fa = flag(), fs = flag(), px = num() + ox, py = num() + oy;
        if (Number.isNaN(rx + ry + rot + fa + fs + px + py)) break;
        const cubics = arcToCubics(x, y, rx, ry, rot, fa, fs, px, py);
        if (cubics) for (const c of cubics) curveTo(...c); else lineTo(px, py);
        x = px; y = py; lastC = lastQ = null; break;
      }
      default: p++;
    }
    if (p === at) p++;    // never stall on something unreadable
  }
  return sub.filter((s) => s.nodes.length > 0);
}
const isLine = (a, b) => a.ox === a.x && a.oy === a.y && b.ix === b.x && b.iy === b.y;
function subToD(sub) {
  const out = [];
  for (const s of sub) {
    const n = s.nodes;
    if (!n.length) continue;
    out.push(`M${fmt(n[0].x)} ${fmt(n[0].y)}`);
    const seg = (a, b) => out.push(isLine(a, b) ? `L${fmt(b.x)} ${fmt(b.y)}` : `C${fmt(a.ox)} ${fmt(a.oy)} ${fmt(b.ix)} ${fmt(b.iy)} ${fmt(b.x)} ${fmt(b.y)}`);
    for (let i = 1; i < n.length; i++) seg(n[i - 1], n[i]);
    if (s.closed) { if (n.length > 1) seg(n[n.length - 1], n[0]); out.push('Z'); }
  }
  return out.join(' ');
}
const _dcache = new WeakMap();
function pathD(p) {
  const rev = p.rev || 0;
  const e = _dcache.get(p);
  if (e && e.rev === rev) return e.d;
  const d = subToD(p.sub);
  _dcache.set(p, { rev, d });
  return d;
}
function touchPath(p) { p.rev = (p.rev || 0) + 1; }
function makePath(sub, style = {}) {
  return { sub, fill: null, stroke: null, strokeWidth: 0, cap: 'round', join: 'round', dash: 0, rule: 'nonzero', rev: 0, ...style };
}

/* exact bounds of cubic segments */
function cubicExtrema(p0, p1, p2, p3) {
  const a = -p0 + 3 * p1 - 3 * p2 + p3, b = 2 * (p0 - 2 * p1 + p2), c = p1 - p0;
  const ts = [];
  if (Math.abs(a) < 1e-12) { if (Math.abs(b) > 1e-12) ts.push(-c / b); }
  else { const disc = b * b - 4 * a * c; if (disc >= 0) { const s = Math.sqrt(disc); ts.push((-b + s) / (2 * a), (-b - s) / (2 * a)); } }
  return ts.filter((t) => t > 0 && t < 1).map((t) => { const u = 1 - t; return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3; });
}
function subBounds(subs) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
  for (const s of subs) {
    const n = s.nodes;
    n.forEach((p) => add(p.x, p.y));
    const segs = n.length - 1 + (s.closed && n.length > 1 ? 1 : 0);
    for (let i = 0; i < segs; i++) {
      const a = n[i], b = n[(i + 1) % n.length];
      if (isLine(a, b)) continue;
      for (const x of cubicExtrema(a.x, a.ox, b.ix, b.x)) add(x, a.y);
      for (const y of cubicExtrema(a.y, a.oy, b.iy, b.y)) add(a.x, y);
    }
  }
  if (x0 === Infinity) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
function eachNode(subs, fn) { for (const s of subs) for (const n of s.nodes) fn(n, s); }
function shiftNodes(subs, dx, dy) { eachNode(subs, (n) => { n.x += dx; n.y += dy; n.ix += dx; n.iy += dy; n.ox += dx; n.oy += dy; }); }
function mapNodes(subs, f) { eachNode(subs, (n) => { [n.x, n.y] = f(n.x, n.y); [n.ix, n.iy] = f(n.ix, n.iy); [n.ox, n.oy] = f(n.ox, n.oy); }); }

/* vector-space ⇄ document */
function vecToDoc(L, vx, vy) { return localToDoc(L, (vx - L.vw / 2) * (L.w / L.vw), (vy - L.vh / 2) * (L.h / L.vh)); }
function docToVec(L, x, y) { const p = docToLocal(L, x, y); return { x: p.x * (L.vw / L.w) + L.vw / 2, y: p.y * (L.vh / L.h) + L.vh / 2 }; }

/* Tighten a vector layer's box to its artwork without moving anything on screen. */
function normalizeVector(L) {
  const all = L.paths.flatMap((p) => p.sub);
  const b = subBounds(all);
  if (b.w < 1e-6 && b.h < 1e-6) return;
  const bw = Math.max(b.w, 0.01), bh = Math.max(b.h, 0.01);
  if (Math.abs(b.x) < 1e-4 && Math.abs(b.y) < 1e-4 && Math.abs(bw - L.vw) < 1e-4 && Math.abs(bh - L.vh) < 1e-4) return;
  const sx = L.w / L.vw, sy = L.h / L.vh;
  const c = vecToDoc(L, b.x + bw / 2, b.y + bh / 2);
  for (const p of L.paths) { shiftNodes(p.sub, -b.x, -b.y); touchPath(p); }
  L.vw = bw; L.vh = bh; L.w = bw * sx; L.h = bh * sy; L.cx = c.x; L.cy = c.y;
}

/* Build a vector layer from document-space subpaths */
function vectorFromDocSubs(paths, name = 'Vector', extra = {}) {
  const b = subBounds(paths.flatMap((p) => p.sub));
  const w = Math.max(b.w, 1), h = Math.max(b.h, 1);
  for (const p of paths) shiftNodes(p.sub, -b.x + (w - b.w) / 2, -b.y + (h - b.h) / 2);
  const L = makeVectorLayer({ paths, vw: w, vh: h, w, h, cx: b.x + b.w / 2, cy: b.y + b.h / 2, name, ...extra });
  L.ab = (abAt(L.cx, L.cy) || AB()).id;
  return L;
}

/* ---------- shapes and text → vectors ---------- */
function shapeSubs(L) {
  const d = recordPath((r) => shapePath(r, L));
  const sub = parsePathD(d);
  shiftNodes(sub, L.w / 2, L.h / 2);
  return sub;
}
function convertShapeToVector(L) {
  const sub = shapeSubs(L);
  const p = makePath(sub, { fill: L.fill?.type === 'none' ? null : JSON.parse(JSON.stringify(L.fill)), stroke: L.strokeWidth > 0 ? L.stroke : null, strokeWidth: L.strokeWidth, join: 'round' });
  const V = makeVectorLayer({ paths: [p], vw: L.w, vh: L.h, w: L.w, h: L.h, cx: L.cx, cy: L.cy, name: L.name });
  Object.assign(V, { rot: L.rot, flipX: L.flipX, flipY: L.flipY, opacity: L.opacity, blend: L.blend, visible: L.visible, ab: L.ab, group: L.group, id: L.id });
  App.layers[layerIndex(L.id)] = V;
  if (shapeHasEffects(L)) toast(`Vector paths don’t take effects, so the shape’s effects were left off. Undo (${MOD}Z) to get them back.`, 'info', 5200);
  return V;
}
async function convertTextToVector(L) {
  const pad = Math.ceil(L.size * 0.6);
  const s = clamp(1400 / Math.max(L.w + pad * 2, L.h + pad * 2), 1, 6);
  const cw = Math.round((L.w + pad * 2) * s), ch = Math.round((L.h + pad * 2) * s);
  const c = newCanvas(cw, ch);
  const x = c.getContext('2d');
  x.setTransform(s, 0, 0, s, cw / 2, ch / 2);
  const T = { ...L, effect: { type: 'none' }, color: '#000000' };
  T._layout = null;
  drawText(x, T);
  const id = x.getImageData(0, 0, cw, ch);
  const d = id.data;
  for (let i = 0; i < d.length; i += 4) { const on = d[i + 3] > 110; d[i] = d[i + 1] = d[i + 2] = on ? 0 : 255; d[i + 3] = 255; }
  const paths = traceToPaths(id, { ltres: 0.5, qtres: 0.5, pathomit: 2, numberofcolors: 2, pal: [{ r: 0, g: 0, b: 0, a: 255 }, { r: 255, g: 255, b: 255, a: 255 }], colorquantcycles: 1, rightangleenhance: false }, { ignoreWhite: true });
  if (!paths.length) return null;
  for (const p of paths) { p.fill = { type: 'solid', color: L.color, color2: L.color, angle: 90 }; p.stroke = null; p.strokeWidth = 0; }
  const V = makeVectorLayer({ paths, vw: cw, vh: ch, w: cw / s, h: ch / s, cx: L.cx, cy: L.cy, name: L.name });
  Object.assign(V, { rot: L.rot, flipX: L.flipX, flipY: L.flipY, opacity: L.opacity, blend: L.blend, ab: L.ab, group: L.group, id: L.id });
  normalizeVector(V);
  App.layers[layerIndex(L.id)] = V;
  return V;
}
async function convertSelectionToVector() {
  const Ls = selectedLayers().filter((l) => (l.type === 'shape' || l.type === 'text') && !l.locked);
  if (!Ls.length) { toast('Select a shape or text to convert. For photos, use Image Trace.'); return; }
  busy(true, 'Converting to vector paths…'); await nextFrame();
  try {
    // text uses the font's own outlines (exact, with the designer's points); tracing is only a fallback
    for (const L of Ls) { if (L.type === 'shape') convertShapeToVector(L); else if (!(await createTextOutlines(L).catch(() => null))) await convertTextToVector(L); }
    commit('Convert to vector');
    UI.selectionChanged();
    toast('Converted to vector paths. Use Direct Selection (A) to edit the points.', 'ok');
  } finally { busy(false); }
}

/* ---------- Image Trace (imagetracer.js, public domain) ---------- */
const TRACE_PRESETS = [
  { id: 'auto', label: 'Auto color', colors: 8, paths: 60, noise: 8, blur: 0 },
  { id: 'logo', label: 'Logo (few colors)', colors: 4, paths: 75, noise: 12, blur: 0, corners: true },
  { id: 'bw', label: 'Black and white', mode: 'bw', colors: 2, paths: 70, noise: 10, threshold: 50 },
  { id: 'silhouette', label: 'Silhouette', mode: 'silhouette', colors: 2, paths: 55, noise: 25, threshold: 50 },
  { id: 'c3', label: '3 colors', colors: 3, paths: 60, noise: 10, blur: 1 },
  { id: 'c6', label: '6 colors', colors: 6, paths: 60, noise: 8, blur: 1 },
  { id: 'c16', label: '16 colors', colors: 16, paths: 65, noise: 6, blur: 1 },
  { id: 'gray', label: 'Shades of gray', mode: 'gray', colors: 6, paths: 60, noise: 8, blur: 1 },
  { id: 'photo', label: 'Photo (high fidelity)', colors: 24, paths: 85, noise: 3, blur: 0 },
];
function traceSourceCanvas(L, maxSide) {
  const s = Math.min(maxSide / Math.max(L.w, L.h), imgCrop(L).w / L.w * 1.0001, 4);
  const c = newCanvas(Math.max(2, Math.round(L.w * s)), Math.max(2, Math.round(L.h * s)));
  const x = c.getContext('2d');
  x.setTransform(s, 0, 0, s, c.width / 2, c.height / 2);
  paintImage(x, L);
  return c;
}
function prepTraceImageData(c, o) {
  const x = c.getContext('2d', { willReadFrequently: true });
  const id = x.getImageData(0, 0, c.width, c.height);
  const d = id.data;
  if (o.mode === 'bw' || o.mode === 'silhouette') {
    const t = (o.threshold ?? 50) * 2.55;
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3] / 255;
      const lum = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) * a + 255 * (1 - a);
      const on = o.mode === 'silhouette' ? (d[i + 3] > 128 && (lum < 250 || a > 0.9)) : lum < t;
      d[i] = d[i + 1] = d[i + 2] = on ? 0 : 255; d[i + 3] = 255;
    }
  } else {
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3] / 255;
      if (o.mode === 'gray') { const g = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; d[i] = d[i + 1] = d[i + 2] = g; }
      if (a < 0.5) { d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = 0; } else d[i + 3] = 255;
    }
  }
  return id;
}
/* Pick a palette with k-means++ so small but distinct colors (a thin blue stripe, an accent) get their own swatch. */
function kmeansPalette(imgd, k) {
  const d = imgd.data, n = d.length / 4;
  const step = Math.max(1, Math.floor(n / 24000));
  const px = [];
  for (let i = 0; i < n; i += step) { const o = i * 4; if (d[o + 3] > 128) px.push([d[o], d[o + 1], d[o + 2]]); }
  if (!px.length) return null;
  const dist = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const R = rng(px.length + k);
  const centers = [px[Math.floor(R() * px.length)].slice()];
  const dmin = px.map((p) => dist(p, centers[0]));
  while (centers.length < k) {
    let total = 0; for (const v of dmin) total += v;
    if (total <= 0) break;
    let r = R() * total, idx = 0;
    for (; idx < px.length - 1; idx++) { r -= dmin[idx]; if (r <= 0) break; }
    centers.push(px[idx].slice());
    for (let i = 0; i < px.length; i++) dmin[i] = Math.min(dmin[i], dist(px[i], centers[centers.length - 1]));
  }
  for (let it = 0; it < 8; it++) {
    const acc = centers.map(() => [0, 0, 0, 0]);
    for (const p of px) {
      let bi = 0, bd = Infinity;
      for (let c = 0; c < centers.length; c++) { const dd = dist(p, centers[c]); if (dd < bd) { bd = dd; bi = c; } }
      const a = acc[bi]; a[0] += p[0]; a[1] += p[1]; a[2] += p[2]; a[3]++;
    }
    acc.forEach((a, c) => { if (a[3]) centers[c] = [a[0] / a[3], a[1] / a[3], a[2] / a[3]]; });
  }
  const pal = centers.map((c) => ({ r: Math.round(c[0]), g: Math.round(c[1]), b: Math.round(c[2]), a: 255 }));
  for (let i = 3; i < d.length; i += 4) if (d[i] === 0) { pal.push({ r: 255, g: 255, b: 255, a: 0 }); break; }
  return pal;
}
function traceOptions(o, imgd) {
  const fid = clamp(o.paths, 1, 100) / 100;
  const base = {
    ltres: lerp(3, 0.2, fid), qtres: lerp(3, 0.2, fid), pathomit: Math.round(clamp(o.noise, 0, 100)),
    rightangleenhance: !!o.corners, colorsampling: 2, numberofcolors: clamp(Math.round(o.colors), 2, 64),
    mincolorratio: 0, colorquantcycles: 3, layering: 0, strokewidth: 0, linefilter: false, scale: 1, roundcoords: 2,
    viewbox: true, desc: false, blurradius: o.blur || 0, blurdelta: 20,
  };
  if (o.mode === 'bw' || o.mode === 'silhouette') Object.assign(base, { numberofcolors: 2, colorquantcycles: 1, pal: [{ r: 0, g: 0, b: 0, a: 255 }, { r: 255, g: 255, b: 255, a: 255 }] });
  else if (imgd) { const pal = kmeansPalette(imgd, base.numberofcolors); if (pal) Object.assign(base, { pal, numberofcolors: pal.length, colorquantcycles: 1 }); }
  return base;
}
function isNearWhite(hex) { const { r, g, b } = hexToRgb(hex); return luminance(hex) > 0.87 && Math.max(r, g, b) - Math.min(r, g, b) < 34; }
function traceToPaths(imgd, options, { ignoreWhite = false } = {}) {
  const svg = ImageTracer.imagedataToSVG(imgd, options);
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const groups = new Map();
  for (const n of doc.querySelectorAll('path')) {
    const fill = n.getAttribute('fill');
    const op = parseFloat(n.getAttribute('opacity') ?? n.getAttribute('fill-opacity') ?? '1');
    if (!fill || fill === 'none' || op < 0.5) continue;
    const hex = cssColorToHex(fill);
    if (ignoreWhite && isNearWhite(hex)) continue;
    const d = n.getAttribute('d');
    if (!d) continue;
    if (!groups.has(hex)) groups.set(hex, []);
    groups.get(hex).push(...parsePathD(d));
  }
  const out = [];
  for (const [hex, sub] of groups) {
    if (!sub.length) continue;
    out.push(makePath(sub, { fill: { type: 'solid', color: hex, color2: hex, angle: 90 }, stroke: hex, strokeWidth: 0.6, seam: true, rule: 'evenodd', join: 'round' }));
  }
  // paint darker colors last so thin dark details stay on top
  out.sort((a, b) => luminance(b.fill.color) - luminance(a.fill.color));
  return out;
}
function vectorPreviewCanvas(paths, vw, vh, w, h, bg) {
  const c = document.createElement('canvas');
  const dpr = 2; c.width = w * dpr; c.height = h * dpr;
  const x = c.getContext('2d');
  if (bg) { x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height); }
  const s = Math.min(c.width / vw, c.height / vh) * 0.98;
  x.translate(c.width / 2, c.height / 2); x.scale(s, s);
  drawVector(x, { w: vw, h: vh, vw, vh, paths });
  return c;
}
function openImageTrace(L = selectedLayer()) {
  if (!L || L.type !== 'image' || L.placeholder) { toast('Select a photo, logo or drawing to trace.'); return; }
  if (typeof ImageTracer === 'undefined') { toast('Image Trace isn’t available in this build.', 'error'); return; }
  const st = { ...TRACE_PRESETS[0], preset: 'auto', ignoreWhite: true, keep: true, ...store.get('traceLast', {}) };
  const body = el('div', { class: 'trace' });
  const preview = el('div', { class: 'trace-preview' }, el('div', { class: 'trace-wait' }, 'Tracing preview…'));
  const ctl = el('div', { class: 'trace-controls' });
  const presetSel = el('select', { class: 'select', id: 'tracePreset' });
  for (const p of TRACE_PRESETS) presetSel.append(el('option', { value: p.id }, p.label));
  presetSel.value = st.preset;
  const sliders = {};
  const mk = (key, label, min, max, help) => {
    const r = el('input', { type: 'range', class: 'range', min, max, id: 'trace-' + key, value: st[key] ?? min });
    const v = el('span', { class: 'opt-val' }, String(r.value));
    setRangeFill(r);
    r.addEventListener('input', () => { st[key] = +r.value; v.textContent = r.value; setRangeFill(r); schedule(); });
    sliders[key] = { r, v };
    return el('div', { class: 'ctl' }, el('div', { class: 'ctl-top' }, el('label', { for: 'trace-' + key }, label), v), r, help ? el('p', { class: 'help' }, help) : null);
  };
  const colorsCtl = mk('colors', 'Colors', 2, 32);
  const thrCtl = mk('threshold', 'Threshold', 1, 99, 'Darker pixels than this become black.');
  const ign = el('input', { type: 'checkbox', checked: st.ignoreWhite, id: 'traceIgnore' });
  const keep = el('input', { type: 'checkbox', checked: st.keep, id: 'traceKeep' });
  ign.addEventListener('change', () => { st.ignoreWhite = ign.checked; schedule(); });
  keep.addEventListener('change', () => { st.keep = keep.checked; });
  const info = el('p', { class: 'help trace-info' });
  ctl.append(
    el('div', { class: 'ctl' }, el('div', { class: 'ctl-top' }, el('label', { for: 'tracePreset' }, 'Preset')), presetSel),
    colorsCtl, thrCtl,
    mk('paths', 'Paths', 1, 100, 'Higher follows the edges more closely.'),
    mk('noise', 'Noise', 0, 100, 'Higher ignores small specks.'),
    el('label', { class: 'opt-check' }, ign, el('span', {}, 'Ignore white')),
    el('label', { class: 'opt-check' }, keep, el('span', {}, 'Keep the original photo (hidden)')),
    info);
  body.append(preview, ctl);
  const syncMode = () => {
    const bw = st.mode === 'bw' || st.mode === 'silhouette';
    colorsCtl.hidden = bw; thrCtl.hidden = st.mode !== 'bw';
    for (const k of Object.keys(sliders)) { sliders[k].r.value = st[k] ?? sliders[k].r.min; sliders[k].v.textContent = sliders[k].r.value; setRangeFill(sliders[k].r); }
  };
  presetSel.addEventListener('change', () => {
    const p = TRACE_PRESETS.find((x) => x.id === presetSel.value);
    Object.assign(st, { mode: undefined, corners: false, blur: 0, threshold: 50 }, p, { preset: p.id });
    syncMode(); schedule();
  });
  const small = traceSourceCanvas(L, 300);
  let token = 0;
  const run = () => {
    const my = ++token;
    setTimeout(() => {
      if (my !== token) return;
      const t0 = performance.now();
      const id = prepTraceImageData(cloneCanvas(small), st);
      const paths = traceToPaths(id, traceOptions(st, id), { ignoreWhite: st.ignoreWhite });
      const nodes = paths.reduce((n, p) => n + p.sub.reduce((m, s) => m + s.nodes.length, 0), 0);
      preview.replaceChildren(vectorPreviewCanvas(paths, small.width, small.height, 300, 300));
      info.textContent = `${paths.length} color${paths.length === 1 ? '' : 's'} · ${nodes.toLocaleString()} anchor points · preview in ${Math.round(performance.now() - t0)} ms`;
    }, 30);
  };
  const schedule = debounce(run, 180);
  syncMode(); run();
  openModal({
    title: 'Image Trace', body, wide: true, cls: 'modal-trace',
    actions: [{ label: 'Cancel' }, { label: 'Trace', primary: true, onClick: async () => {
      store.set('traceLast', st);
      busy(true, 'Tracing… larger images take a few seconds'); await nextFrame();
      try {
        const src = traceSourceCanvas(L, st.colors > 12 ? 900 : 1100);
        const id = prepTraceImageData(src, st);
        const paths = traceToPaths(id, traceOptions(st, id), { ignoreWhite: st.ignoreWhite });
        if (!paths.length) { toast('Nothing to trace with these settings. Try lowering Noise or turning off Ignore white.', 'error', 5200); return; }
        const V = makeVectorLayer({ paths, vw: src.width, vh: src.height, w: L.w, h: L.h, cx: L.cx, cy: L.cy, name: 'Traced ' + L.name });
        Object.assign(V, { rot: L.rot, flipX: L.flipX, flipY: L.flipY, ab: L.ab, group: L.group, traced: true });
        normalizeVector(V);
        App.layers.splice(layerIndex(L.id) + 1, 0, V);
        if (st.keep) L.visible = false; else removeLayer(L.id);
        setSelection([V.id], { expand: false });
        commit('Image Trace');
        UI.selectionChanged();
        toast('Traced. Click a color swatch in Recolor to change it, or use Direct Selection (A) to edit points.', 'ok', 5200);
      } finally { busy(false); }
    } }],
  });
}

/* ---------- recolor & split ---------- */
function vectorColors(L) {
  const set = new Map();
  for (const p of L.paths) {
    if (p.fill && p.fill.type === 'solid') set.set(p.fill.color, (set.get(p.fill.color) || 0) + 1);
    if (p.stroke && !p.seam && p.strokeWidth > 0) set.set(p.stroke, (set.get(p.stroke) || 0) + 1);
  }
  return [...set.keys()];
}
function recolorVector(L, from, to) {
  for (const p of L.paths) {
    if (p.fill && p.fill.type === 'solid' && p.fill.color === from) { p.fill.color = to; p.fill.color2 = to; if (p.seam) p.stroke = to; }
    if (p.stroke === from && !p.seam) p.stroke = to;
  }
}
/* The colors the selected layers are painted with, split into fills and outlines, most used first.
   Fills count gradient colors too, and text color; outlines are the strokes that show. */
const HEX6 = /^#[0-9a-f]{6}$/i;
function paintPalette(Ls) {
  const fills = new Map(), strokes = new Map();
  const add = (m, c) => { if (typeof c !== 'string' || !HEX6.test(c)) return; c = c.toLowerCase(); m.set(c, (m.get(c) || 0) + 1); };
  const addFill = (f) => {
    if (!f || f.type === 'none') return;
    if (f.type === 'solid') add(fills, f.color);
    else if (Array.isArray(f.stops) && f.stops.length >= 2) for (const st of f.stops) add(fills, st.color);
    else { add(fills, f.color); add(fills, f.color2); }
  };
  for (const L of Ls) {
    if (!L || L.locked) continue;
    if (L.type === 'vector') {
      for (const p of L.paths) {
        if (p.hidden) continue;
        if (!p.noFill) addFill(p.fill);
        if (p.stroke && !p.seam && p.strokeWidth > 0) add(strokes, p.stroke);
      }
    } else if (L.type === 'shape') { addFill(L.fill); if (L.stroke && L.strokeWidth > 0) add(strokes, L.stroke); }
    else if (L.type === 'text') add(fills, L.color);
  }
  const order = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  return { fills: order(fills), strokes: order(strokes) };
}
/* the places painted one color: every fill (kind 'fill') or every outline (kind 'stroke') of it, as setters,
   so a color can be changed again and again without catching other areas it passes on the way */
function paintTargets(Ls, kind, color) {
  const was = String(color).toLowerCase();
  const same = (c) => typeof c === 'string' && c.toLowerCase() === was;
  const out = [];
  const fillTargets = (f, also = null) => {
    if (!f || f.type === 'none') return;
    if (f.type === 'solid') { if (same(f.color)) out.push((v) => { f.color = v; f.color2 = v; if (also) also(v); }); return; }
    if (Array.isArray(f.stops) && f.stops.length >= 2) for (const st of f.stops) if (same(st.color)) out.push((v) => { st.color = v; });
    if (same(f.color)) out.push((v) => { f.color = v; });
    if (same(f.color2)) out.push((v) => { f.color2 = v; });
  };
  for (const L of Ls) {
    if (!L || L.locked) continue;
    if (L.type === 'vector') {
      for (const p of L.paths) {
        if (p.hidden) continue;
        if (kind === 'fill') { if (!p.noFill) fillTargets(p.fill, p.seam ? (v) => { p.stroke = v; } : null); }
        else if (p.stroke && !p.seam && p.strokeWidth > 0 && same(p.stroke)) out.push((v) => { p.stroke = v; });
      }
    } else if (L.type === 'shape') {
      if (kind === 'fill') fillTargets(L.fill);
      else if (L.stroke && L.strokeWidth > 0 && same(L.stroke)) out.push((v) => { L.stroke = v; });
    } else if (L.type === 'text' && kind === 'fill' && same(L.color)) out.push((v) => { L.color = v; });
  }
  return out;
}
function recolorPaint(Ls, kind, from, to) { for (const set of paintTargets(Ls, kind, from)) set(to); }
/* outlines on the shapes of the selected vector layers that have none (each in its own fill color, or one color) */
function addOutlines(Ls, color = null, width = 2) {
  for (const L of Ls) {
    if (!L || L.locked || L.type !== 'vector') continue;
    const sc = Math.sqrt((L.w / L.vw) * (L.h / L.vh)) || 1;
    for (const p of L.paths) {
      if (p.hidden || (p.stroke && !p.seam && p.strokeWidth > 0)) continue;
      p.stroke = color || (p.fill && p.fill.type === 'solid' ? p.fill.color : '#14173a');
      p.strokeWidth = width / sc; p.seam = false; p.join = p.join || 'round';
      touchPath(p);
    }
  }
}

function splitVectorColors(L) {
  if (L.paths.length < 2) { toast('This vector has a single color already.'); return; }
  const gid = uid('g');
  App.groups[gid] = { name: L.name, collapsed: true };
  const idx = layerIndex(L.id);
  const parts = L.paths.map((p, i) => {
    const V = makeVectorLayer({ paths: [JSON.parse(JSON.stringify(p))], vw: L.vw, vh: L.vh, w: L.w, h: L.h, cx: L.cx, cy: L.cy, name: `${L.name} ${i + 1}` });
    Object.assign(V, { rot: L.rot, flipX: L.flipX, flipY: L.flipY, opacity: L.opacity, blend: L.blend, ab: L.ab, group: gid });
    normalizeVector(V);
    return V;
  });
  App.layers.splice(idx, 1, ...parts);
  setSelection(parts.map((p) => p.id));
  commit('Split colors');
  UI.selectionChanged();
}

/* ---------- Pathfinder (paper.js, MIT) ---------- */
let _paper = false;
function paperReady() {
  if (typeof paper === 'undefined') return false;
  if (!_paper) { paper.setup(new paper.Size(16, 16)); _paper = true; }
  return true;
}
function layerDocSubs(L) {
  if (L.type === 'shape') {
    const sub = shapeSubs(L);
    const V = { ...L, vw: L.w, vh: L.h };
    mapNodes(sub, (x, y) => { const p = vecToDoc(V, x, y); return [p.x, p.y]; });
    return sub;
  }
  const out = [];
  for (const p of L.paths) {
    const sub = JSON.parse(JSON.stringify(p.sub));
    mapNodes(sub, (x, y) => { const q = vecToDoc(L, x, y); return [q.x, q.y]; });
    out.push(...sub);
  }
  return out;
}
function layerStyle(L) {
  if (L.type === 'shape') return { fill: L.fill?.type === 'none' ? null : JSON.parse(JSON.stringify(L.fill)), stroke: L.strokeWidth > 0 ? L.stroke : null, strokeWidth: L.strokeWidth };
  const p = L.paths.find((q) => q.fill && !q.noFill) || L.paths[0];
  const sx = Math.sqrt((L.w / L.vw) * (L.h / L.vh));
  return { fill: p.fill && !p.noFill && p.fill.type !== 'none' ? JSON.parse(JSON.stringify(p.fill)) : null, stroke: p.seam ? null : p.stroke, strokeWidth: p.seam ? 0 : (p.strokeWidth || 0) * sx };
}
const PATHFINDER = [['unite', 'Unite'], ['minusFront', 'Minus front'], ['intersect', 'Intersect'], ['exclude', 'Exclude']];
function pathfinder(op) {
  const Ls = selectedLayers().filter((l) => l.type === 'shape' || l.type === 'vector').sort((a, b) => layerIndex(a.id) - layerIndex(b.id));
  if (Ls.length < 2 || Ls.length !== App.sel.length) { toast('Select two or more shapes or vector paths. For text, use Create outlines first.'); return; }
  if (Ls.some((l) => l.locked)) { toast('Unlock the selected layers first.'); return; }
  if (!paperReady()) { toast('Pathfinder isn’t available in this build.', 'error'); return; }
  try {
    const items = Ls.map((L) => {
      const it = paper.PathItem.create(subToD(layerDocSubs(L)));
      it.fillRule = L.type === 'vector' && L.paths.some((p) => p.rule === 'evenodd') ? 'evenodd' : 'nonzero';
      return it.unite(new paper.Path());
    });
    let res;
    if (op === 'minusFront') { const front = items.slice(1).reduce((a, b) => a.unite(b)); res = items[0].subtract(front); }
    else res = items.reduce((a, b) => (op === 'unite' ? a.unite(b) : op === 'intersect' ? a.intersect(b) : a.exclude(b)));
    const d = res.pathData;
    paper.project.clear();
    if (!d || !d.trim()) { toast('The result is empty: these shapes don’t overlap that way.'); return; }
    const styleFrom = op === 'minusFront' ? Ls[0] : Ls[Ls.length - 1];
    const st = layerStyle(styleFrom);
    const subs = parsePathD(d);
    const bb = subBounds(subs);
    tidySubs(subs, Math.max(0.02, Math.hypot(bb.w, bb.h) * 0.0002));   // join the pieces the boolean cut apart, without moving the outline
    const V = vectorFromDocSubs([makePath(subs, { ...st, rule: 'evenodd' })], PATHFINDER.find((p) => p[0] === op)[1] + ' result');
    Object.assign(V, { opacity: styleFrom.opacity, blend: styleFrom.blend, ab: styleFrom.ab });
    const top = layerIndex(Ls[Ls.length - 1].id);
    App.layers.splice(top + 1, 0, V);
    for (const L of Ls) removeLayer(L.id);
    setSelection([V.id], { expand: false });
    commit(PATHFINDER.find((p) => p[0] === op)[1]);
    UI.selectionChanged();
  } catch (err) {
    console.error(err);
    paper.project?.clear();
    toast('Pathfinder couldn’t combine these shapes.', 'error');
  }
}

/* ---------- Pen, Pencil, Direct Selection ---------- */
const PEN_SNAP = 9;
function penDown(e, d) {
  const z = App.view.zoom;
  if (!App.pen) App.pen = { nodes: [] };
  const P = App.pen;
  if (P.nodes.length >= 2) {
    const f = P.nodes[0];
    if (Math.hypot(d.x - f.x, d.y - f.y) * z < PEN_SNAP) { P.closed = true; finishPen(); return; }
  }
  P.nodes.push(nd(d.x, d.y));
  Drag.mode = 'penDrag';
  requestRender();
}
function penDrag(e, d) {
  const P = App.pen; if (!P) return;
  const n = P.nodes[P.nodes.length - 1];
  let hx = d.x, hy = d.y;
  if (e.shiftKey) { const a = Math.round(Math.atan2(hy - n.y, hx - n.x) / (Math.PI / 4)) * (Math.PI / 4), r = Math.hypot(hx - n.x, hy - n.y); hx = n.x + Math.cos(a) * r; hy = n.y + Math.sin(a) * r; }
  n.ox = hx; n.oy = hy; n.ix = 2 * n.x - hx; n.iy = 2 * n.y - hy;
  requestRender();
}
function finishPen() {
  const P = App.pen;
  App.pen = null;
  if (!P || P.nodes.length < 2) { requestRender(); return; }
  const o = App.opts.pen;
  const closed = !!P.closed;
  const style = closed
    ? { fill: { type: 'solid', color: o.fill || BRAND.colors.accent, color2: BRAND.colors.primary, angle: 90 }, stroke: o.stroke, strokeWidth: o.strokeWidth, join: 'round' }
    : { fill: null, stroke: o.stroke, strokeWidth: o.strokeWidth, cap: 'round', join: 'round' };
  const V = vectorFromDocSubs([makePath([{ closed, nodes: P.nodes }], style)], closed ? 'Pen shape' : 'Pen path');
  addLayer(V, { index: App.layers.length });
  commit('Pen path');
  UI.selectionChanged();
}
function cancelPen() { App.pen = null; requestRender(); }

function pencilDown(e, d) { App.pen = { pencil: true, pts: [d] }; Drag.mode = 'pencil'; }
function pencilMove(e, d) {
  const P = App.pen; if (!P) return;
  const last = P.pts[P.pts.length - 1];
  if (Math.hypot(d.x - last.x, d.y - last.y) * App.view.zoom >= 1.5) P.pts.push(d);
  requestRender();
}
function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  const a = pts[0], b = pts[pts.length - 1];
  let idx = 0, max = 0;
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const dist = Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len;
    if (dist > max) { max = dist; idx = i; }
  }
  if (max > eps) return [...rdp(pts.slice(0, idx + 1), eps).slice(0, -1), ...rdp(pts.slice(idx), eps)];
  return [a, b];
}
function smoothNodes(pts, closed) {
  const n = pts.length;
  return pts.map((p, i) => {
    const prev = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], next = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const ends = !closed && (i === 0 || i === n - 1);
    const tx = ends ? 0 : (next.x - prev.x) / 6, ty = ends ? 0 : (next.y - prev.y) / 6;
    return { x: p.x, y: p.y, ix: p.x - tx, iy: p.y - ty, ox: p.x + tx, oy: p.y + ty };
  });
}
function pencilUp() {
  const P = App.pen;
  App.pen = null;
  if (!P || P.pts.length < 2) { requestRender(); return; }
  const o = App.opts.pencil;
  const z = App.view.zoom;
  let pts = rdp(P.pts, (0.8 + (o.smoothing / 100) * 5) / z);
  const first = pts[0], last = pts[pts.length - 1];
  const closed = pts.length > 3 && Math.hypot(first.x - last.x, first.y - last.y) * z < 14;
  if (closed) pts = pts.slice(0, -1);
  const V = vectorFromDocSubs([makePath([{ closed, nodes: smoothNodes(pts, closed) }], { fill: null, stroke: o.stroke, strokeWidth: o.strokeWidth, cap: 'round', join: 'round' })], 'Pencil path');
  addLayer(V, { index: App.layers.length });
  commit('Pencil path');
  UI.selectionChanged();
}

/* direct selection */
const nodeKey = (pi, si, ni) => `${pi}:${si}:${ni}`;
function directLayer() { const L = getLayer(App.direct.id); return L && L.type === 'vector' ? L : null; }
function nodeRef(L, k) { const [pi, si, ni] = k.split(':').map(Number); return L.paths[pi]?.sub[si]?.nodes[ni]; }
function hitDirect(L, p) {
  const sel = new Set(App.direct.nodes);
  for (const k of App.direct.nodes) {
    const n = nodeRef(L, k); if (!n) continue;
    for (const [hx, hy, which] of [[n.ix, n.iy, 'i'], [n.ox, n.oy, 'o']]) {
      if (hx === n.x && hy === n.y) continue;
      const s = docToScreen(...Object.values(vecToDoc(L, hx, hy)));
      if (Math.hypot(p.x - s.x, p.y - s.y) <= 7) return { kind: 'handle', key: k, which };
    }
  }
  let best = null;
  L.paths.forEach((path, pi) => path.sub.forEach((s, si) => s.nodes.forEach((n, ni) => {
    const q = vecToDoc(L, n.x, n.y); const sp = docToScreen(q.x, q.y);
    const dd = Math.hypot(p.x - sp.x, p.y - sp.y);
    if (dd <= 7 && (!best || dd < best.dd)) best = { kind: 'node', key: nodeKey(pi, si, ni), dd };
  })));
  void sel;
  return best;
}
function directDown(e, p, d) {
  let L = directLayer();
  if (L && !L.locked) {
    const h = hitDirect(L, p);
    if (h) {
      if (h.kind === 'node') {
        if (e.shiftKey) { App.direct.nodes = App.direct.nodes.includes(h.key) ? App.direct.nodes.filter((k) => k !== h.key) : [...App.direct.nodes, h.key]; }
        else if (!App.direct.nodes.includes(h.key)) App.direct.nodes = [h.key];
        Drag.mode = 'nodeDrag';
      } else { Drag.mode = 'handleDrag'; Drag.handle = h; }
      Drag.layer = L;
      Drag.v0 = docToVec(L, d.x, d.y);
      Drag.nodes0 = App.direct.nodes.map((k) => ({ k, n: { ...nodeRef(L, k) } }));
      requestRender();
      return;
    }
  }
  const hit = pickLayer(d);
  if (!hit) { App.direct = { id: null, nodes: [] }; setSelection([]); UI.selectionChanged(); return; }
  setSelection([hit.id], { expand: false });
  if (hit.type === 'shape' && !hit.locked) { L = convertShapeToVector(hit); commit('Convert to vector'); toast('Converted the shape to a vector path so you can edit its points.'); }
  else L = hit.type === 'vector' ? hit : null;
  if (!L) { App.direct = { id: null, nodes: [] }; toast('Direct Selection edits vector paths. Convert text from the Vector panel, or trace photos with Image Trace.', 'info', 4800); UI.selectionChanged(); return; }
  App.direct = { id: L.id, nodes: [] };
  const count = L.paths.reduce((n, q) => n + q.sub.reduce((m, s) => m + s.nodes.length, 0), 0);
  if (count > 4000) toast(`This artwork has ${count.toLocaleString()} points. Editing works, but it may feel slow.`);
  UI.selectionChanged();
}
function directMove(e, d) {
  const L = Drag.layer; if (!L) return;
  const v = docToVec(L, d.x, d.y);
  if (Drag.mode === 'nodeDrag') {
    let dx = v.x - Drag.v0.x, dy = v.y - Drag.v0.y;
    if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    for (const { k, n: n0 } of Drag.nodes0) {
      const n = nodeRef(L, k); if (!n) continue;
      n.x = n0.x + dx; n.y = n0.y + dy; n.ix = n0.ix + dx; n.iy = n0.iy + dy; n.ox = n0.ox + dx; n.oy = n0.oy + dy;
    }
  } else if (Drag.mode === 'handleDrag') {
    const n = nodeRef(L, Drag.handle.key); if (!n) return;
    const w = Drag.handle.which;
    if (w === 'o') { n.ox = v.x; n.oy = v.y; if (!e.altKey) { const r = Math.hypot(n.ix - n.x, n.iy - n.y) || Math.hypot(v.x - n.x, v.y - n.y); const a = Math.atan2(v.y - n.y, v.x - n.x) + Math.PI; n.ix = n.x + Math.cos(a) * r; n.iy = n.y + Math.sin(a) * r; } }
    else { n.ix = v.x; n.iy = v.y; if (!e.altKey) { const r = Math.hypot(n.ox - n.x, n.oy - n.y) || Math.hypot(v.x - n.x, v.y - n.y); const a = Math.atan2(v.y - n.y, v.x - n.x) + Math.PI; n.ox = n.x + Math.cos(a) * r; n.oy = n.y + Math.sin(a) * r; } }
  }
  for (const p of L.paths) touchPath(p);
  requestRender();
}
function directUp() {
  const L = Drag.layer; if (!L) return;
  if (Drag.moved) {
    const keys = App.direct.nodes.slice();
    normalizeVector(L);
    App.direct.nodes = keys;
    commit('Edit points');
  }
}
function directDeleteNodes() {
  const L = directLayer();
  if (!L || !App.direct.nodes.length) return false;
  const kill = new Set(App.direct.nodes);
  L.paths.forEach((p, pi) => {
    p.sub.forEach((s, si) => { s.nodes = s.nodes.filter((n, ni) => !kill.has(nodeKey(pi, si, ni))); if (s.nodes.length < 3) s.closed = s.closed && s.nodes.length >= 3; });
    p.sub = p.sub.filter((s) => s.nodes.length >= 2);
    touchPath(p);
  });
  L.paths = L.paths.filter((p) => p.sub.length);
  App.direct.nodes = [];
  if (!L.paths.length) { removeLayer(L.id); App.direct = { id: null, nodes: [] }; }
  else normalizeVector(L);
  commit('Delete points');
  UI.selectionChanged();
  return true;
}
function directToggleSmooth(p) {
  const L = directLayer(); if (!L) return;
  const h = hitDirect(L, p);
  if (!h || h.kind !== 'node') return;
  const [pi, si, ni] = h.key.split(':').map(Number);
  const s = L.paths[pi].sub[si], n = s.nodes[ni];
  const corner = isCornerNode(n) || (n.ix === n.x && n.iy === n.y && n.ox === n.x && n.oy === n.y);
  if (corner) {
    const len = s.nodes.length;
    const prev = s.nodes[s.closed ? (ni - 1 + len) % len : Math.max(0, ni - 1)], next = s.nodes[s.closed ? (ni + 1) % len : Math.min(len - 1, ni + 1)];
    const tx = (next.x - prev.x) / 6, ty = (next.y - prev.y) / 6;
    n.ix = n.x - tx; n.iy = n.y - ty; n.ox = n.x + tx; n.oy = n.y + ty;
    n.s = 1;
  } else { n.ix = n.ox = n.x; n.iy = n.oy = n.y; delete n.s; }
  touchPath(L.paths[pi]);
  normalizeVector(L);
  commit(corner ? 'Smooth point' : 'Corner point');
}
function nudgeDirect(dx, dy) {
  const L = directLayer(); if (!L || !App.direct.nodes.length) return false;
  const k = L.vw / L.w;
  for (const key of App.direct.nodes) { const n = nodeRef(L, key); if (!n) continue; for (const [a, b] of [['x', 'y'], ['ix', 'iy'], ['ox', 'oy']]) { n[a] += dx * k; n[b] += dy * k; } }
  for (const p of L.paths) touchPath(p);
  normalizeVector(L);
  return true;
}

function drawVectorOverlays(ctx, accent) {
  // pen in progress
  const P = App.pen;
  if (P && !P.pencil && P.nodes.length) {
    const sp = (x, y) => docToScreen(x, y);
    ctx.beginPath();
    const n0 = sp(P.nodes[0].x, P.nodes[0].y); ctx.moveTo(n0.x, n0.y);
    for (let i = 1; i < P.nodes.length; i++) {
      const a = P.nodes[i - 1], b = P.nodes[i];
      const c1 = sp(a.ox, a.oy), c2 = sp(b.ix, b.iy), e = sp(b.x, b.y);
      ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, e.x, e.y);
    }
    const H = Stage.pointer;
    if (H && Drag.mode !== 'penDrag') { const last = P.nodes[P.nodes.length - 1]; const c1 = sp(last.ox, last.oy); ctx.bezierCurveTo(c1.x, c1.y, H.x, H.y, H.x, H.y); }
    ctx.strokeStyle = accent; ctx.lineWidth = 1.5; ctx.stroke();
    P.nodes.forEach((n, i) => {
      const s = sp(n.x, n.y);
      if (n.ox !== n.x || n.oy !== n.y) {
        const a = sp(n.ix, n.iy), b = sp(n.ox, n.oy);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.strokeStyle = rgba(accent, 0.7); ctx.lineWidth = 1; ctx.stroke();
        for (const q of [a, b]) { ctx.beginPath(); ctx.arc(q.x, q.y, 3.2, 0, Math.PI * 2); ctx.fillStyle = accent; ctx.fill(); }
      }
      ctx.fillStyle = i === 0 ? accent : '#fff'; ctx.strokeStyle = accent; ctx.lineWidth = 1.5;
      ctx.fillRect(s.x - 4, s.y - 4, 8, 8); ctx.strokeRect(s.x - 4, s.y - 4, 8, 8);
    });
  }
  if (P && P.pencil && P.pts.length > 1) {
    ctx.beginPath();
    P.pts.forEach((q, i) => { const s = docToScreen(q.x, q.y); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); });
    ctx.strokeStyle = App.opts.pencil.stroke; ctx.lineWidth = Math.max(1, App.opts.pencil.strokeWidth * App.view.zoom); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
  }
  drawCurvePreview(ctx, accent);
  // anchors: Direct Selection, Curvature, or the Pen hovering a selected path
  const penSel = App.tool === 'pen' && !App.pen && selectedLayer()?.type === 'vector' ? selectedLayer() : null;
  const L = App.tool === 'direct' || App.tool === 'curve' ? directLayer() : penSel;
  if (L && L.visible) {
    const sel = new Set(App.direct.nodes);
    let count = 0;
    ctx.save();
    const s = docToScreen(L.cx, L.cy), z = App.view.zoom;
    ctx.translate(s.x, s.y); ctx.rotate(L.rot * DEG); ctx.scale((L.flipX ? -1 : 1) * z * L.w / L.vw, (L.flipY ? -1 : 1) * z * L.h / L.vh); ctx.translate(-L.vw / 2, -L.vh / 2);
    const px = 1 / (z * Math.sqrt((L.w / L.vw) * (L.h / L.vh)));
    for (const p of L.paths) { ctx.lineWidth = 1.2 * px; ctx.strokeStyle = accent; ctx.stroke(vectorPath2D(p)); }
    ctx.restore();
    L.paths.forEach((p, pi) => p.sub.forEach((sub, si) => sub.nodes.forEach((n, ni) => {
      if (++count > 6000) return;
      const k = nodeKey(pi, si, ni);
      const q = docToScreen(...Object.values(vecToDoc(L, n.x, n.y)));
      if (sel.has(k)) {
        for (const [hx, hy] of [[n.ix, n.iy], [n.ox, n.oy]]) {
          if (hx === n.x && hy === n.y) continue;
          const h = docToScreen(...Object.values(vecToDoc(L, hx, hy)));
          ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(h.x, h.y); ctx.strokeStyle = accent; ctx.lineWidth = 1; ctx.stroke();
          ctx.beginPath(); ctx.arc(h.x, h.y, 3.5, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill(); ctx.stroke();
        }
      }
      ctx.fillStyle = sel.has(k) ? accent : '#ffffff'; ctx.strokeStyle = accent; ctx.lineWidth = 1.2;
      if (App.tool === 'curve' && !isCornerNode(n)) { ctx.beginPath(); ctx.arc(q.x, q.y, 4.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      else { ctx.fillRect(q.x - 3.5, q.y - 3.5, 7, 7); ctx.strokeRect(q.x - 3.5, q.y - 3.5, 7, 7); }
    })));
  }
}

/* ---------- vector elements (Elements panel) ---------- */
const VECTOR_ELEMENTS = [
  { id: 'wave', label: 'Wave', build: (w) => { const h = w * 0.28; return recordPath((r) => { r.moveTo(0, h * 0.45); r.bezierCurveTo(w * 0.2, h * 0.05, w * 0.32, h * 0.05, w * 0.5, h * 0.42); r.bezierCurveTo(w * 0.68, h * 0.8, w * 0.82, h * 0.78, w, h * 0.3); r.lineTo(w, h); r.lineTo(0, h); r.closePath(); }); } },
  { id: 'blob', label: 'Blob', build: (w) => recordPath((r) => framePath(r, 'blob', w, w * 0.86)) },
  { id: 'burst', label: 'Badge', build: (w) => recordPath((r) => { const n = 24; for (let i = 0; i < n * 2; i++) { const t = -Math.PI / 2 + i * Math.PI / n, rr = i % 2 ? 0.86 : 1; const x = Math.cos(t) * w / 2 * rr, y = Math.sin(t) * w / 2 * rr; i ? r.lineTo(x, y) : r.moveTo(x, y); } r.closePath(); }) },
  { id: 'ribbon', label: 'Banner', build: (w) => { const h = w * 0.22, k = w * 0.07; return recordPath((r) => { r.moveTo(0, 0); r.lineTo(w, 0); r.lineTo(w - k, h / 2); r.lineTo(w, h); r.lineTo(0, h); r.lineTo(k, h / 2); r.closePath(); }); } },
  { id: 'bubble', label: 'Speech', build: (w) => { const h = w * 0.62; return recordPath((r) => { r.moveTo(w * 0.12, 0); r.lineTo(w * 0.88, 0); r.bezierCurveTo(w * 0.95, 0, w, h * 0.05, w, h * 0.16); r.lineTo(w, h * 0.62); r.bezierCurveTo(w, h * 0.72, w * 0.95, h * 0.78, w * 0.88, h * 0.78); r.lineTo(w * 0.36, h * 0.78); r.lineTo(w * 0.16, h); r.lineTo(w * 0.2, h * 0.78); r.lineTo(w * 0.12, h * 0.78); r.bezierCurveTo(w * 0.05, h * 0.78, 0, h * 0.72, 0, h * 0.62); r.lineTo(0, h * 0.16); r.bezierCurveTo(0, h * 0.05, w * 0.05, 0, w * 0.12, 0); r.closePath(); }); } },
  { id: 'cross', label: 'Cross', build: (w) => { const t = w * 0.16, h = w * 1.35, arm = h * 0.3; return recordPath((r) => { r.moveTo((w - t) / 2, 0); r.lineTo((w + t) / 2, 0); r.lineTo((w + t) / 2, arm); r.lineTo(w, arm); r.lineTo(w, arm + t); r.lineTo((w + t) / 2, arm + t); r.lineTo((w + t) / 2, h); r.lineTo((w - t) / 2, h); r.lineTo((w - t) / 2, arm + t); r.lineTo(0, arm + t); r.lineTo(0, arm); r.lineTo((w - t) / 2, arm); r.closePath(); }); } },
  { id: 'heart', label: 'Heart', build: (w) => recordPath((r) => framePath(r, 'heart', w, w * 0.9)) },
  { id: 'sparkle', label: 'Sparkle', build: (w) => recordPath((r) => { const c = w / 2; r.moveTo(c, 0); r.bezierCurveTo(c * 1.08, c * 0.85, c * 1.15, c * 0.92, w, c); r.bezierCurveTo(c * 1.15, c * 1.08, c * 1.08, c * 1.15, c, w); r.bezierCurveTo(c * 0.92, c * 1.15, c * 0.85, c * 1.08, 0, c); r.bezierCurveTo(c * 0.85, c * 0.92, c * 0.92, c * 0.85, c, 0); r.closePath(); }) },
];
function addVectorElement(id, fill) {
  const E = VECTOR_ELEMENTS.find((e) => e.id === id);
  if (!E || !App.doc) return;
  const a = AB();
  const w = Math.round(abMin(a) * (id === 'wave' ? 1 : 0.42)) * (id === 'wave' ? a.w / abMin(a) : 1);
  const sub = parsePathD(E.build(w));
  const b = subBounds(sub);
  shiftNodes(sub, -b.x, -b.y);
  const p = makePath(sub, { fill: fill || { type: 'linear', color: BRAND.colors.secondary, color2: BRAND.colors.primary, angle: 135 }, join: 'round' });
  const c = abCenter(a);
  const V = makeVectorLayer({ paths: [p], vw: b.w, vh: b.h, w: b.w, h: b.h, cx: c.x, cy: id === 'wave' ? a.y + a.h - b.h / 2 : c.y, name: E.label });
  addLayer(V, { index: App.layers.length });
  commit('Add ' + E.label.toLowerCase());
  UI.selectionChanged();
  setTool('move');
}
function elementPreview(id, size = 46) {
  const E = VECTOR_ELEMENTS.find((e) => e.id === id);
  const sub = parsePathD(E.build(100));
  const b = subBounds(sub);
  shiftNodes(sub, -b.x, -b.y);
  return vectorPreviewCanvas([makePath(sub, { fill: { type: 'linear', color: BRAND.colors.secondary, color2: BRAND.colors.primary, angle: 135 } })], b.w, b.h, size, size);
}

/* ---------- SVG export ---------- */
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function exportSVGString(abId = AB().id) {
  const ab = getAB(abId);
  const defs = [], body = [];
  let gid = 0;
  const paint = (f, w, h, cx = 0, cy = 0) => {
    if (!f || f.type === 'none') return 'none';
    if (f.type === 'solid') return f.color === 'transparent' ? 'none' : f.color;
    if (f.type === 'points') {
      // SVG has no freeform gradient, so the blend goes in as a picture that fills the shape's box
      const id = 'g' + (++gid), c = pointsGradientCanvas(f, w, h, 480, 0);
      defs.push(`<pattern id="${id}" patternUnits="userSpaceOnUse" x="${fmt(cx - w / 2)}" y="${fmt(cy - h / 2)}" width="${fmt(w)}" height="${fmt(h)}"><image href="${c.toDataURL('image/png')}" x="0" y="0" width="${fmt(w)}" height="${fmt(h)}" preserveAspectRatio="none"/></pattern>`);
      return `url(#${id})`;
    }
    const id = 'g' + (++gid);
    const stops = gradientStops(f).map((q) => `<stop offset="${fmt(q.at)}" stop-color="${q.hex}" stop-opacity="${fmt(q.alpha)}"/>`).join('');
    if (f.type === 'radial') { const R = radialGeom(f, w, h, cx, cy); defs.push(`<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${fmt(R.x)}" cy="${fmt(R.y)}" r="${fmt(R.r)}">${stops}</radialGradient>`); }
    else {
      const a = (f.angle ?? 90) * DEG, vx = Math.sin(a), vy = -Math.cos(a), len = Math.abs((w / 2) * vx) + Math.abs((h / 2) * vy);
      defs.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${fmt(cx - vx * len)}" y1="${fmt(cy - vy * len)}" x2="${fmt(cx + vx * len)}" y2="${fmt(cy + vy * len)}">${stops}</linearGradient>`);
    }
    return `url(#${id})`;
  };
  if (ab.background) body.push(`<rect width="${ab.w}" height="${ab.h}" fill="${ab.background}"/>`);
  for (const L of App.layers) {
    if (L.ab !== ab.id || !L.visible) continue;
    const tf = `translate(${fmt(L.cx - ab.x)} ${fmt(L.cy - ab.y)})${L.rot ? ` rotate(${fmt(L.rot)})` : ''}${L.flipX || L.flipY ? ` scale(${L.flipX ? -1 : 1} ${L.flipY ? -1 : 1})` : ''}`;
    const st = `${L.opacity < 1 ? ` opacity="${fmt(L.opacity)}"` : ''}${L.blend !== 'source-over' ? ` style="mix-blend-mode:${L.blend}"` : ''}`;
    if (L.type === 'image') {
      const img = imageRender(L);
      const c = img === L.src && L.crop ? (() => { const k = newCanvas(imgCrop(L).w, imgCrop(L).h); k.getContext('2d').drawImage(L.src, ...Object.values(imgCrop(L)), 0, 0, k.width, k.height); return k; })() : img;
      const href = c.toDataURL(L.src.__hasAlpha || L.mask || L.frame || L.fade?.type !== 'none' ? 'image/png' : 'image/jpeg', 0.92);
      let clip = '';
      if (L.frame) { const id = 'c' + (++gid); let rule = 'nonzero'; const d = recordPath((r) => { rule = framePath(r, L.frame, L.w, L.h, L) || 'nonzero'; }); defs.push(`<clipPath id="${id}"><path d="${d}" clip-rule="${rule}"/></clipPath>`); clip = ` clip-path="url(#${id})"`; }
      body.push(`<g transform="${tf}"${st}><image href="${href}" x="${fmt(-L.w / 2)}" y="${fmt(-L.h / 2)}" width="${fmt(L.w)}" height="${fmt(L.h)}" preserveAspectRatio="none"${clip}/></g>`);
    } else if (L.type === 'shape' && (activeFX(L).length || (L.fade && L.fade.type !== 'none'))) {
      // a shape with effects goes out as a picture of itself, like a photo with effects
      const sc = Math.min(4, 2400 / Math.max(L.w, L.h, 1));
      const img = shapeEffectCanvas(L, { getTransform: () => ({ a: sc, b: 0 }) }, { stage: true });
      body.push(`<g transform="${tf}"${st}><image href="${img.toDataURL('image/png')}" x="${fmt(-L._shpW / 2)}" y="${fmt(-L._shpH / 2)}" width="${fmt(L._shpW)}" height="${fmt(L._shpH)}" preserveAspectRatio="none"/></g>`);
    } else if (L.type === 'shape') {
      const d = recordPath((r) => shapePath(r, L));
      body.push(`<path transform="${tf}"${st} d="${d}" fill="${paint(L.fill, L.w, L.h)}"${L.strokeWidth > 0 ? ` stroke="${L.stroke}" stroke-width="${fmt(L.strokeWidth)}" stroke-linejoin="round"` : ''}/>`);
    } else if (L.type === 'vector') {
      const inner = L.paths.filter((p) => !p.hidden).map((p) => `<path d="${pathD(p)}" fill="${p.noFill ? 'none' : paint(p.fill, L.vw, L.vh, L.vw / 2, L.vh / 2)}" fill-rule="${p.rule || 'nonzero'}"${p.stroke && p.strokeWidth > 0 ? ` stroke="${p.stroke}" stroke-width="${fmt(p.strokeWidth)}" stroke-linecap="${p.cap || 'round'}" stroke-linejoin="${p.join || 'round'}"` : ''}/>`).join('');
      body.push(`<g transform="${tf} scale(${fmt(L.w / L.vw)} ${fmt(L.h / L.vh)}) translate(${fmt(-L.vw / 2)} ${fmt(-L.vh / 2)})"${st}>${inner}</g>`);
    } else if (L.type === 'text') {
      const fxOK = ['none', 'outline', 'hollow', 'background'].includes(L.effect?.type || 'none');
      const lay0 = textLayout(L);
      // curved, warped and path text go out as the letters' real outlines when the font can be read
      const F = fxOK && (lay0.warped || lay0.glyphs) ? TextOutlines.get(L) : null;
      if (F) {
        const subs = lay0.warped ? lay0.warped.subs : textOutlineSubs(L, lay0, F);
        const e = L.effect || { type: 'none' }, k = L.size / 100;
        let pre = '';
        if (e.type === 'background') { const pad = (e.spread / 100) * L.size * 0.7, bw = L.w + pad * 2, bh = L.h + pad * 1.2; pre = `<rect x="${fmt(-bw / 2)}" y="${fmt(-bh / 2)}" width="${fmt(bw)}" height="${fmt(bh)}" rx="${fmt((e.roundness / 100) * Math.min(bw, bh) / 2)}" fill="${e.color}" opacity="${fmt(e.opacity / 100)}"/>`; }
        const d = subToD(subs);
        const out = e.type === 'outline' ? `<path d="${d}" fill="none" stroke="${e.color}" stroke-width="${fmt(e.thickness * k * 2)}" stroke-linejoin="round"/><path d="${d}" fill="${L.color}"/>`
          : e.type === 'hollow' ? `<path d="${d}" fill="none" stroke="${L.color}" stroke-width="${fmt(e.thickness * k)}" stroke-linejoin="round"/>` : `<path d="${d}" fill="${L.color}"/>`;
        body.push(`<g transform="${tf}"${st}>${pre}${out}</g>`);
        continue;
      }
      const simple = Math.abs(L.curve) < 1 && !lay0.warped && !lay0.glyphs && fxOK;
      if (!simple) {
        const bb = layerAABB(L);
        const r = renderToCanvas(2, { layerId: L.id });
        body.push(`<image href="${r.toDataURL('image/png')}" x="${fmt(bb.x - ab.x)}" y="${fmt(bb.y - ab.y)}" width="${fmt(bb.w)}" height="${fmt(bb.h)}"/>`);
        continue;
      }
      const lay = textLayout(L), e = L.effect || { type: 'none' }, k = L.size / 100;
      let pre = '';
      if (e.type === 'background') { const pad = (e.spread / 100) * L.size * 0.7, bw = L.w + pad * 2, bh = L.h + pad * 1.2; pre = `<rect x="${fmt(-bw / 2)}" y="${fmt(-bh / 2)}" width="${fmt(bw)}" height="${fmt(bh)}" rx="${fmt((e.roundness / 100) * Math.min(bw, bh) / 2)}" fill="${e.color}" opacity="${fmt(e.opacity / 100)}"/>`; }
      const fill = e.type === 'hollow' ? 'none' : L.color;
      const stroke = e.type === 'outline' ? ` stroke="${e.color}" stroke-width="${fmt(e.thickness * k * 2)}" paint-order="stroke" stroke-linejoin="round"` : e.type === 'hollow' ? ` stroke="${L.color}" stroke-width="${fmt(e.thickness * k)}"` : '';
      // each line (or each word, when justified) placed exactly where the canvas puts it
      const left = -L.w / 2;
      const runs = [], extras = [];
      for (const ln of lay.lines) {
        const y = fmt(lineBaseline(L, lay, ln));
        for (const g of ln.segs) if (g.t) runs.push(`<tspan x="${fmt(left + g.x)}" y="${y}">${esc(L.upper ? g.t.toUpperCase() : g.t)}</tspan>`);
        const m = ln.marker;
        if (m && m.kind === 'text') runs.push(`<tspan x="${fmt(left + m.x)}" y="${y}" letter-spacing="0">${esc(m.text)}</tspan>`);
        else if (m) extras.push(`<path d="${bulletPathD(m.shape, left + m.x, lineBaseline(L, lay, ln), L.size)}" fill="${fill}"${stroke}/>`);
        for (const [x, yy, w, h] of textDecorations(L, lay, ln)) extras.push(`<rect x="${fmt(x)}" y="${fmt(yy)}" width="${fmt(w)}" height="${fmt(h)}" fill="${fill}"${stroke}/>`);
      }
      body.push(`<g transform="${tf}"${st}>${pre}<text font-family="${esc(L.font)}, ${esc(fontFallback(L.font))}" font-size="${fmt(L.size)}" font-weight="${L.weight}"${L.italic ? ' font-style="italic"' : ''}${L.tracking ? ` letter-spacing="${fmt(trackingPx(L))}"` : ''} xml:space="preserve" fill="${fill}"${stroke}>${runs.join('')}</text>${extras.join('')}</g>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${ab.w}" height="${ab.h}" viewBox="0 0 ${ab.w} ${ab.h}">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${body.join('')}</svg>`;
}

/* ---------- fill on/off (no fill keeps the stroke visible) ---------- */
function ensureVisibleStroke(target, sizeHint, colorHint) {
  // used when a fill is turned off: a shape with no fill and no stroke would vanish
  if (target.strokeWidth > 0 && target.stroke) return false;
  target.stroke = target.stroke || colorHint || '#14173a';
  target.strokeWidth = Math.max(2, Math.round(sizeHint * 0.015 * 10) / 10);
  return true;
}
const pathHasFill = (p) => !p.noFill && !!p.fill && p.fill.type !== 'none';
function setVectorFillOff(L, off) {
  const sc = Math.sqrt((L.w / L.vw) * (L.h / L.vh)) || 1;
  for (const p of L.paths) {
    // turned on for a shape that never had a fill (an outline icon): a light tint of its outline color
    if (!off && (!p.fill || p.fill.type === 'none')) { const c = mixHex(p.stroke && HEX6.test(p.stroke) ? p.stroke : '#14173a', '#ffffff', 0.75); p.fill = { type: 'solid', color: c, color2: c, angle: 90 }; }
    p.noFill = !!off;
    if (off && (!p.stroke || !(p.strokeWidth > 0) || p.seam)) { p.stroke = p.fill?.color || p.stroke || '#14173a'; p.strokeWidth = 2 / sc; p.seam = false; }
    touchPath(p);
  }
}

/* ---------- clipping: a shape, vector or text becomes a photo's frame ---------- */
function unitedDocSubs(S) {
  if (S.type === 'shape') return { subs: layerDocSubs(S), rule: 'nonzero' };
  const per = S.paths.filter((p) => !p.hidden).map((p) => {
    const sub = JSON.parse(JSON.stringify(p.sub));
    for (const s of sub) s.closed = true;
    mapNodes(sub, (x, y) => { const q = vecToDoc(S, x, y); return [q.x, q.y]; });
    return { sub, rule: p.rule || 'nonzero' };
  });
  const flat = per.flatMap((p) => p.sub);
  if ((per.length === 1 && flat.length === 1) || !paperReady()) return { subs: flat, rule: per.length === 1 ? per[0].rule : 'nonzero' };
  try {
    const items = per.map((p) => { const it = paper.PathItem.create(subToD(p.sub)); it.fillRule = p.rule; return it.unite(new paper.Path()); });
    const res = items.reduce((a, b) => a.unite(b));
    const d = res.pathData;
    paper.project.clear();
    if (d && d.trim()) return { subs: parsePathD(d), rule: 'evenodd' };
  } catch (err) { console.error(err); paper.project?.clear(); }
  return { subs: flat, rule: 'nonzero' };
}
async function clipSelection() {
  const Ls = selectedLayers();
  if (!Ls.length) { toast('Select a photo and a shape (or vector or text) on top of it, then choose Clip.'); return; }
  if (Ls.some((l) => l.locked)) { toast('Unlock the selected layers first.'); return; }
  const imgs = Ls.filter((l) => l.type === 'image' && !l.drawing);
  const shapes = Ls.filter((l) => l.type === 'shape' || l.type === 'vector' || l.type === 'text');
  if (!imgs.length && shapes.length === 1 && Ls.length === 1) return makeShapeFrame(shapes[0]);
  if (imgs.length !== 1 || shapes.length !== 1 || Ls.length !== 2) { toast('Select one photo and one shape, vector or text. The shape becomes the photo’s frame.', 'info', 4800); return; }
  const I = imgs[0];
  let S = shapes[0];
  busy(true, 'Clipping…'); await nextFrame();
  try {
    if (S.type === 'text') { S = await convertTextToVector(S); if (!S) { toast('Couldn’t turn that text into a shape.', 'error'); return; } }
    const { subs, rule } = unitedDocSubs(S);
    const B = subBounds(subs);
    if (B.w < 2 || B.h < 2) { toast('That shape is too small to use as a frame.'); return; }
    const prev = { crop: I.crop ? { ...I.crop } : null, w: I.w, h: I.h, cx: I.cx, cy: I.cy, rot: I.rot, flipX: I.flipX, flipY: I.flipY };
    const ib = layerAABB(I);
    const covers = !I.placeholder && Math.abs(I.rot) < 0.01 && !I.flipX && !I.flipY && ib.x <= B.x + 1 && ib.y <= B.y + 1 && ib.x + ib.w >= B.x + B.w - 1 && ib.y + ib.h >= B.y + B.h - 1;
    if (covers) {
      // Illustrator-style: the photo stays exactly where it is; the shape cuts it
      const c = imgCrop(I), sx = c.w / I.w, sy = c.h / I.h, x0 = I.cx - I.w / 2, y0 = I.cy - I.h / 2;
      I.crop = { x: c.x + (B.x - x0) * sx, y: c.y + (B.y - y0) * sy, w: B.w * sx, h: B.h * sy };
      I.w = B.w; I.h = B.h;
    } else {
      // the photo fills the shape
      I.rot = 0; I.flipX = I.flipY = false; I.w = B.w; I.h = B.h; coverCrop(I);
    }
    I.cx = B.x + B.w / 2; I.cy = B.y + B.h / 2;
    mapNodes(subs, (x, y) => [(x - B.x) / B.w, (y - B.y) / B.h]);
    I.frame = 'path';
    I.framePath = { d: subToD(subs), rule };
    I.clipSrc = { name: S.name, style: layerStyle(S), prev, box: { cx: I.cx, cy: I.cy, w: I.w, h: I.h }, crop: I.crop ? { ...I.crop } : null };
    I._cache = null; I._framed = null;
    const top = Math.max(layerIndex(I.id), layerIndex(S.id));
    I.ab = S.ab || I.ab;
    removeLayer(S.id);
    moveLayerTo(I.id, Math.min(top, App.layers.length - 1));
    if (S.group) I.group = S.group;
    cleanupGroups();
    setSelection([I.id], { expand: false });
    commit('Clip with shape');
    UI.selectionChanged();
    toast('Clipped. Double-click the photo to move or zoom it inside the shape.', 'ok', 4800);
  } finally { busy(false); }
}
/* A shape on its own becomes an empty photo frame */
async function makeShapeFrame(S) {
  if (S.type === 'text') { S = await convertTextToVector(S); if (!S) return; }
  const { subs, rule } = unitedDocSubs(S);
  const B = subBounds(subs);
  if (B.w < 2 || B.h < 2) return;
  const F = makeFrameLayer('rect');
  F.cx = B.x + B.w / 2; F.cy = B.y + B.h / 2; F.w = B.w; F.h = B.h; F.ab = S.ab; F.group = S.group;
  coverCrop(F);
  mapNodes(subs, (x, y) => [(x - B.x) / B.w, (y - B.y) / B.h]);
  F.frame = 'path'; F.framePath = { d: subToD(subs), rule };
  F.clipSrc = { name: S.name, style: layerStyle(S) };
  F.name = S.name + ' frame';
  App.layers[layerIndex(S.id)] = F;
  setSelection([F.id], { expand: false });
  commit('Make photo frame');
  UI.selectionChanged();
  toast('Made a photo frame from the shape. Drop a photo onto it.', 'ok', 4600);
}
function releaseClipSelection() {
  const L = selectedLayer();
  if (!L || L.type !== 'image' || L.frame !== 'path') { toast('Select a photo that’s clipped by a shape.'); return; }
  if (L.locked) { toast('Unlock this layer first.'); return; }
  const sub = JSON.parse(JSON.stringify(framePathSubs(L.framePath)));
  mapNodes(sub, (x, y) => { const q = localToDoc(L, (x - 0.5) * L.w * (L.flipX ? -1 : 1), (y - 0.5) * L.h * (L.flipY ? -1 : 1)); return [q.x, q.y]; });
  const st = L.clipSrc?.style || { fill: null, stroke: BRAND.colors.primary, strokeWidth: 2 };
  const V = vectorFromDocSubs([makePath(sub, { ...st, rule: L.framePath.rule || 'nonzero', join: 'round' })], L.clipSrc?.name || 'Clipping shape');
  V.ab = L.ab; V.group = L.group;
  // give the photo back its full picture when it hasn't been re-cropped since
  const cs = L.clipSrc;
  if (cs?.prev && cs.box && JSON.stringify(cs.crop) === JSON.stringify(L.crop) && !L.placeholder) {
    const k = L.w / cs.box.w;
    const off = { x: (cs.prev.cx - cs.box.cx) * k, y: (cs.prev.cy - cs.box.cy) * k };
    const c = Math.cos(L.rot * DEG), s = Math.sin(L.rot * DEG);
    L.cx += off.x * c - off.y * s; L.cy += off.x * s + off.y * c;
    L.w = cs.prev.w * k; L.h = cs.prev.h * k; L.crop = cs.prev.crop;
  }
  L.frame = null; L.framePath = null; L.clipSrc = null; L._cache = null; L._framed = null;
  App.layers.splice(layerIndex(L.id) + 1, 0, V);
  setSelection([L.id, V.id], { expand: false });
  commit('Release clipping shape');
  UI.selectionChanged();
}

/* ---------- Simplify & Smooth (fewer anchor points, smoother curves) ---------- */
function nodeCount(paths) { return paths.reduce((n, p) => n + p.sub.reduce((m, s) => m + s.nodes.length, 0), 0); }
function cornerAngleAt(sub, i) {
  const n = sub.nodes, N = n.length, p = n[i];
  const prev = n[(i - 1 + N) % N], next = n[(i + 1) % N];
  let ax = p.x - p.ix, ay = p.y - p.iy;
  if (Math.hypot(ax, ay) < 1e-6) { ax = p.x - prev.ox; ay = p.y - prev.oy; if (Math.hypot(ax, ay) < 1e-6) { ax = p.x - prev.x; ay = p.y - prev.y; } }
  let bx = p.ox - p.x, by = p.oy - p.y;
  if (Math.hypot(bx, by) < 1e-6) { bx = next.ix - p.x; by = next.iy - p.y; if (Math.hypot(bx, by) < 1e-6) { bx = next.x - p.x; by = next.y - p.y; } }
  const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
  if (la < 1e-9 || lb < 1e-9) return 0;
  return Math.acos(clamp((ax * bx + ay * by) / (la * lb), -1, 1)) / DEG;
}
function paperPathFromNodes(nodes, closed) {
  const path = new paper.Path({ insert: false, closed });
  for (let i = 0; i < nodes.length; i++) {
    const q = nodes[i];
    const hin = (!closed && i === 0) ? [0, 0] : [q.ix - q.x, q.iy - q.y];
    const hout = (!closed && i === nodes.length - 1) ? [0, 0] : [q.ox - q.x, q.oy - q.y];
    path.add(new paper.Segment(new paper.Point(q.x, q.y), new paper.Point(...hin), new paper.Point(...hout)));
  }
  return path;
}
function nodesFromPaper(path) {
  return path.segments.map((sg) => ({ x: sg.point.x, y: sg.point.y, ix: sg.point.x + sg.handleIn.x, iy: sg.point.y + sg.handleIn.y, ox: sg.point.x + sg.handleOut.x, oy: sg.point.y + sg.handleOut.y }));
}
function simplifyRun(nodes, closed, tol) {
  const path = paperPathFromNodes(nodes, closed);
  if (tol > 0) { path.flatten(Math.max(tol * 0.3, 0.01)); path.simplify(tol); }
  return nodesFromPaper(path);
}
function simplifySub(sub, tol, cornerDeg, straight) {
  const n = sub.nodes, N = n.length;
  if (N < 3) return JSON.parse(JSON.stringify(sub));
  const corners = [];
  for (let i = 0; i < N; i++) {
    if (!sub.closed && (i === 0 || i === N - 1)) { corners.push(i); continue; }
    if (cornerDeg < 180 && cornerAngleAt(sub, i) > cornerDeg) corners.push(i);
  }
  let out;
  if (sub.closed && !corners.length) out = simplifyRun(n, true, tol);
  else {
    const order = sub.closed ? [...n.slice(corners[0]), ...n.slice(0, corners[0])] : n.slice();
    const cs = sub.closed ? corners.map((c) => (c - corners[0] + N) % N) : corners;
    if (sub.closed) cs.push(N);
    const ring = sub.closed ? [...order, order[0]] : order;
    out = [];
    for (let k = 0; k < cs.length - 1; k++) {
      const run = ring.slice(cs[k], cs[k + 1] + 1).map((q) => ({ ...q }));
      run[0] = { ...run[0], ix: run[0].x, iy: run[0].y };
      run[run.length - 1] = { ...run[run.length - 1], ox: run[run.length - 1].x, oy: run[run.length - 1].y };
      const res = run.length > 2 ? simplifyRun(run, false, tol) : run;
      if (out.length) { const last = out[out.length - 1]; last.ox = res[0].ox; last.oy = res[0].oy; out.push(...res.slice(1)); }
      else out.push(...res);
    }
    if (sub.closed && out.length > 1) { const last = out.pop(); out[0].ix = last.ix; out[0].iy = last.iy; }
  }
  if (cornerDeg >= 180 && out.length > 2) {
    // smooth every point: continuous handles through each anchor
    const sm = smoothNodes(out, sub.closed);
    out = out.map((q, i) => {
      const hasIn = Math.hypot(q.ix - q.x, q.iy - q.y) > 1e-6, hasOut = Math.hypot(q.ox - q.x, q.oy - q.y) > 1e-6;
      return hasIn && hasOut ? alignHandles(q) : { ...sm[i] };
    });
  }
  if (straight) out = out.map((q) => ({ x: q.x, y: q.y, ix: q.x, iy: q.y, ox: q.x, oy: q.y }));
  return { closed: sub.closed, nodes: out };
}
/* Tidy points without changing the shape: drop points that sit in the middle of a straight edge, and join
   curve pieces that meet smoothly when one curve can redraw them within `tol` (a fraction of a pixel).
   Corners and the designer's key points always stay. */
function tidySubs(subs, tol) {
  const cub = (a, b, c, d, t) => { const u = 1 - t; return [u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0], u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1]]; };
  const segOf = (a, b) => [[a.x, a.y], [a.ox, a.oy], [b.ix, b.iy], [b.x, b.y]];
  const straight = (a, b) => isLine(a, b);
  const smoothAt = (q) => {
    const ax = q.x - q.ix, ay = q.y - q.iy, bx = q.ox - q.x, by = q.oy - q.y;
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    if (la < 1e-9 || lb < 1e-9) return false;
    return (ax * bx + ay * by) / (la * lb) > 0.9995;          // within ~1.8° of a straight line through the point
  };
  const distToPoly = (p, poly) => {
    let best = Infinity;
    for (let i = 1; i < poly.length; i++) {
      const a = poly[i - 1], b = poly[i], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1e-12;
      const t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2, 0, 1);
      const d = Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
      if (d < best) best = d;
    }
    return best;
  };
  /* one cubic from P0 to P3 that keeps the end directions, fitted to sample points (Schneider's method) */
  const fit = (pts, P0, P3, t0, t3) => {
    const n = pts.length;
    const len = [0];
    for (let i = 1; i < n; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const L = len[n - 1] || 1;
    let C11 = 0, C12 = 0, C22 = 0, X1 = 0, X2 = 0;
    for (let i = 0; i < n; i++) {
      const u = len[i] / L, v = 1 - u;
      const b0 = v * v * v, b1 = 3 * v * v * u, b2 = 3 * v * u * u, b3 = u * u * u;
      const A1 = [t0[0] * b1, t0[1] * b1], A2 = [t3[0] * b2, t3[1] * b2];
      const tx = pts[i][0] - (P0[0] * (b0 + b1) + P3[0] * (b2 + b3)), ty = pts[i][1] - (P0[1] * (b0 + b1) + P3[1] * (b2 + b3));
      C11 += A1[0] * A1[0] + A1[1] * A1[1]; C12 += A1[0] * A2[0] + A1[1] * A2[1]; C22 += A2[0] * A2[0] + A2[1] * A2[1];
      X1 += A1[0] * tx + A1[1] * ty; X2 += A2[0] * tx + A2[1] * ty;
    }
    const det = C11 * C22 - C12 * C12;
    let a1 = det ? (X1 * C22 - X2 * C12) / det : 0, a2 = det ? (C11 * X2 - C12 * X1) / det : 0;
    const chord = Math.hypot(P3[0] - P0[0], P3[1] - P0[1]);
    if (!(a1 > 1e-6) || !(a2 > 1e-6) || a1 > chord * 3 || a2 > chord * 3) return null;
    return [P0, [P0[0] + t0[0] * a1, P0[1] + t0[1] * a1], [P3[0] + t3[0] * a2, P3[1] + t3[1] * a2], P3];
  };
  const unit = (x, y) => { const l = Math.hypot(x, y); return l > 1e-12 ? [x / l, y / l] : null; };
  for (const s of subs) {
    const N = s.nodes.length;
    if (N < 3) continue;
    // start from a corner, so every run begins and ends at a point that must stay
    let start = 0;
    if (s.closed) { const c = s.nodes.findIndex((q, i) => !smoothAt(q) && !(straight(s.nodes[(i - 1 + N) % N], q) && straight(q, s.nodes[(i + 1) % N]))); start = c < 0 ? 0 : c; }
    const ring = s.closed ? [...s.nodes.slice(start), ...s.nodes.slice(0, start), s.nodes[start]].map((q) => ({ ...q })) : s.nodes.map((q) => ({ ...q }));
    const out = [ring[0]];
    let i = 0;
    while (i < ring.length - 1) {
      const A = out[out.length - 1];
      // straight edges: skip points that lie on the line
      if (straight(ring[i], ring[i + 1])) {
        let j = i + 1;
        while (j < ring.length - 1 && straight(ring[j], ring[j + 1])) {
          const p = ring[j], q = ring[j + 1];
          const cr = (p.x - A.x) * (q.y - A.y) - (p.y - A.y) * (q.x - A.x);
          if (Math.abs(cr) / (Math.hypot(q.x - A.x, q.y - A.y) || 1) > tol * 0.25) break;
          j++;
        }
        const B = { ...ring[j] };
        A.ox = A.x; A.oy = A.y; B.ix = B.x; B.iy = B.y;
        out.push(B); i = j; continue;
      }
      // curves: grow the run while the joins are smooth and one cubic still fits
      let j = i + 1, best = null;
      const samples = [];
      const addSeg = (k) => { const g = segOf(ring[k], ring[k + 1]); for (let t = k === i ? 0 : 1; t <= 24; t++) samples.push(cub(...g, t / 24)); };
      addSeg(i);
      while (j < ring.length - 1 && smoothAt(ring[j]) && !straight(ring[j], ring[j + 1])) {
        const trial = samples.slice();
        { const g = segOf(ring[j], ring[j + 1]); for (let t = 1; t <= 24; t++) trial.push(cub(...g, t / 24)); }
        const P0 = [A.x, A.y], P3 = [ring[j + 1].x, ring[j + 1].y];
        const t0 = unit(A.ox - A.x, A.oy - A.y), t3 = unit(ring[j + 1].ix - ring[j + 1].x, ring[j + 1].iy - ring[j + 1].y);
        if (!t0 || !t3) break;
        const c = fit(trial, P0, P3, t0, t3);
        if (!c) break;
        const poly = []; for (let t = 0; t <= 96; t++) poly.push(cub(...c, t / 96));
        let err = 0;
        for (const p of trial) { err = Math.max(err, distToPoly(p, poly)); if (err > tol) break; }
        if (err > tol) break;
        best = { c, j: j + 1 };
        samples.length = 0; samples.push(...trial);
        j++;
      }
      if (best) {
        const B = { ...ring[best.j] };
        A.ox = best.c[1][0]; A.oy = best.c[1][1]; B.ix = best.c[2][0]; B.iy = best.c[2][1];
        out.push(B); i = best.j;
      } else { out.push({ ...ring[i + 1] }); i++; }
    }
    if (s.closed) { const last = out.pop(); out[0].ix = last.ix; out[0].iy = last.iy; }
    s.nodes = out;
  }
  return subs;
}
function alignHandles(q) {
  const ax = q.x - q.ix, ay = q.y - q.iy, bx = q.ox - q.x, by = q.oy - q.y;
  const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
  const dx = ax / la + bx / lb, dy = ay / la + by / lb, l = Math.hypot(dx, dy) || 1;
  return { x: q.x, y: q.y, ix: q.x - dx / l * la, iy: q.y - dy / l * la, ox: q.x + dx / l * lb, oy: q.y + dy / l * lb };
}
function simplifyPaths(paths, { amount = 40, smooth = 30, straight = false, vw = 100, vh = 100 }) {
  const diag = Math.hypot(vw, vh);
  const tol = amount <= 0 ? 0 : diag * (0.0004 + Math.pow(amount / 100, 1.7) * 0.022);
  const cornerDeg = smooth >= 100 ? 180 : 22 + (smooth / 100) * 150;
  return paths.map((p) => {
    const q = { ...JSON.parse(JSON.stringify(p)), rev: (p.rev || 0) + 1 };
    q.sub = p.sub.map((s) => simplifySub(s, tol, cornerDeg, straight)).filter((s) => s.nodes.length >= 2);
    return q;
  }).filter((p) => p.sub.length);
}
async function openSimplify(L0 = selectedLayer()) {
  if (!L0 || !['vector', 'shape', 'text'].includes(L0.type)) { toast('Select a vector path, shape or text to simplify.'); return; }
  if (L0.locked) { toast('Unlock this layer first.'); return; }
  if (!paperReady()) { toast('Simplify isn’t available in this build.', 'error'); return; }
  let L = L0;
  if (L.type === 'shape') { L = convertShapeToVector(L); commit('Convert to vector'); UI.selectionChanged(); }
  else if (L.type === 'text') { busy(true, 'Converting text…'); await nextFrame(); try { L = await convertTextToVector(L); } finally { busy(false); } if (!L) return; commit('Convert to vector'); UI.selectionChanged(); }
  const st = { amount: 45, smooth: 30, straight: false, ...store.get('simplifyLast', {}) };
  const before = nodeCount(L.paths);
  const preview = el('div', { class: 'trace-preview simplify-preview' });
  const info = el('p', { class: 'help trace-info' });
  const mk = (key, label, help) => {
    const r = el('input', { type: 'range', class: 'range', min: 0, max: 100, value: st[key], id: 'simp-' + key });
    const v = el('span', { class: 'opt-val' }, String(st[key]));
    setRangeFill(r);
    r.addEventListener('input', () => { st[key] = +r.value; v.textContent = r.value; setRangeFill(r); schedule(); });
    return el('div', { class: 'ctl' }, el('div', { class: 'ctl-top' }, el('label', { for: 'simp-' + key }, label), v), r, el('p', { class: 'help' }, help));
  };
  const straight = el('input', { type: 'checkbox', checked: st.straight });
  straight.addEventListener('change', () => { st.straight = straight.checked; schedule(); });
  let result = L.paths;
  const run = () => {
    result = simplifyPaths(L.paths, { ...st, vw: L.vw, vh: L.vh });
    const after = nodeCount(result);
    const c = document.createElement('canvas');
    const dpr = 2, S = 300; c.width = c.height = S * dpr;
    const x = c.getContext('2d');
    const k = Math.min(c.width / L.vw, c.height / L.vh) * 0.92;
    x.save(); x.translate(c.width / 2, c.height / 2); x.scale(k, k);
    x.globalAlpha = 0.22; drawVector(x, { w: L.vw, h: L.vh, vw: L.vw, vh: L.vh, paths: L.paths }); x.restore();
    x.setTransform(1, 0, 0, 1, 0, 0); x.translate(c.width / 2, c.height / 2); x.scale(k, k); x.translate(-L.vw / 2, -L.vh / 2);
    for (const p of result) { const P = new Path2D(subToD(p.sub)); x.lineWidth = 1.6 / k; x.strokeStyle = BRAND.colors.primary; x.stroke(P); }
    if (after < 1500) for (const p of result) for (const s of p.sub) for (const q of s.nodes) { x.fillStyle = '#fff'; x.strokeStyle = BRAND.colors.primary; x.lineWidth = 1.2 / k; const r = 3 / k; x.fillRect(q.x - r, q.y - r, r * 2, r * 2); x.strokeRect(q.x - r, q.y - r, r * 2, r * 2); }
    preview.replaceChildren(c);
    info.textContent = `Anchor points: ${before.toLocaleString()} → ${after.toLocaleString()} (${before ? Math.round((1 - after / before) * 100) : 0}% fewer)`;
  };
  const schedule = debounce(run, 60);
  const body = el('div', { class: 'trace' }, preview, el('div', { class: 'trace-controls' },
    mk('amount', 'Simplify', 'Higher removes more anchor points. Shapes stay close to the original.'),
    mk('smooth', 'Smoothness', 'Higher turns sharp corners into smooth curves. 100 makes every point smooth.'),
    el('label', { class: 'opt-check' }, straight, el('span', {}, 'Straight lines only')),
    info));
  run();
  openModal({
    title: 'Simplify path', body, wide: true, cls: 'modal-trace',
    actions: [{ label: 'Cancel' }, { label: 'Apply', primary: true, onClick: () => {
      store.set('simplifyLast', st);
      L.paths = result.map((p) => ({ ...p }));
      for (const p of L.paths) touchPath(p);
      normalizeVector(L);
      commit('Simplify path');
      UI.selectionChanged();
      toast(`Simplified to ${nodeCount(L.paths).toLocaleString()} anchor points.`, 'ok');
    } }],
  });
}

/* ---------- Curvature tool (and Pen add/delete points on a selected path) ----------
   Select a path, choose Curve (K): click the path to add a point, drag points to bend smooth curves,
   double-click a point to switch corner/smooth, ⌫ deletes. Click empty canvas to draw a new smooth path. */
const _cursorSvg = (extra) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='white' stroke='black' stroke-width='1.4' stroke-linejoin='round'><path d='M3 2l4.5 13 3.2-1.2L13 21l2-.8-2.3-6.9 3.4-1.3z'/>${extra}</svg>`)}") 3 2, crosshair`;
const PEN_PLUS = _cursorSvg("<path d='M17 17h6 M20 14v6' stroke-width='2'/>");
const PEN_MINUS = _cursorSvg("<path d='M17 17h6' stroke-width='2'/>");
const lerpPt = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
function cubicAt(a, b, t) {
  const P0 = { x: a.x, y: a.y }, P1 = { x: a.ox, y: a.oy }, P2 = { x: b.ix, y: b.iy }, P3 = { x: b.x, y: b.y };
  const u = 1 - t;
  return { x: u * u * u * P0.x + 3 * u * u * t * P1.x + 3 * u * t * t * P2.x + t * t * t * P3.x, y: u * u * u * P0.y + 3 * u * u * t * P1.y + 3 * u * t * t * P2.y + t * t * t * P3.y };
}
/* closest point on any segment of L, in screen pixels */
function nearestOnPath(L, p, maxDist = 6) {
  let best = null;
  const scr = (q) => { const dd = vecToDoc(L, q.x, q.y); return docToScreen(dd.x, dd.y); };
  L.paths.forEach((path, pi) => path.sub.forEach((s, si) => {
    const n = s.nodes, segs = n.length - 1 + (s.closed && n.length > 1 ? 1 : 0);
    for (let i = 0; i < segs; i++) {
      const a = n[i], b = n[(i + 1) % n.length];
      const N = 28;
      let bt = 0, bd = Infinity;
      for (let k = 0; k <= N; k++) { const t = k / N; const q = scr(cubicAt(a, b, t)); const dd = Math.hypot(q.x - p.x, q.y - p.y); if (dd < bd) { bd = dd; bt = t; } }
      let lo = Math.max(0, bt - 1 / N), hi = Math.min(1, bt + 1 / N);
      for (let it = 0; it < 18; it++) {
        const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
        const q1 = scr(cubicAt(a, b, m1)), q2 = scr(cubicAt(a, b, m2));
        if (Math.hypot(q1.x - p.x, q1.y - p.y) < Math.hypot(q2.x - p.x, q2.y - p.y)) hi = m2; else lo = m1;
      }
      const t = (lo + hi) / 2, q = scr(cubicAt(a, b, t)), dd = Math.hypot(q.x - p.x, q.y - p.y);
      if (dd <= maxDist && (!best || dd < best.dist) && t > 0.01 && t < 0.99) best = { pi, si, i, t, dist: dd };
    }
  }));
  return best;
}
/* insert a point at t without changing the shape; points on straight lines become smooth so they can bend */
function splitSegment(L, hit) {
  const s = L.paths[hit.pi].sub[hit.si], n = s.nodes;
  const a = n[hit.i], b = n[(hit.i + 1) % n.length], t = hit.t;
  let node;
  if (isLine(a, b)) {
    const S = lerpPt(a, b, t), dx = b.x - a.x, dy = b.y - a.y;
    node = { x: S.x, y: S.y, ix: S.x - dx * t / 3, iy: S.y - dy * t / 3, ox: S.x + dx * (1 - t) / 3, oy: S.y + dy * (1 - t) / 3, s: 1 };
  } else {
    const P0 = { x: a.x, y: a.y }, P1 = { x: a.ox, y: a.oy }, P2 = { x: b.ix, y: b.iy }, P3 = { x: b.x, y: b.y };
    const Q0 = lerpPt(P0, P1, t), Q1 = lerpPt(P1, P2, t), Q2 = lerpPt(P2, P3, t), R0 = lerpPt(Q0, Q1, t), R1 = lerpPt(Q1, Q2, t), S = lerpPt(R0, R1, t);
    a.ox = Q0.x; a.oy = Q0.y; b.ix = Q2.x; b.iy = Q2.y;
    node = { x: S.x, y: S.y, ix: R0.x, iy: R0.y, ox: R1.x, oy: R1.y, s: 1 };
  }
  n.splice(hit.i + 1, 0, node);
  touchPath(L.paths[hit.pi]);
  return nodeKey(hit.pi, hit.si, hit.i + 1);
}
const isCornerNode = (q) => !q.s && q.ix === q.x && q.iy === q.y && q.ox === q.x && q.oy === q.y;
/* smooth handles from the neighbors (Catmull-Rom style), so curves flow through the point */
function autoSmoothNode(s, i) {
  const n = s.nodes, N = n.length, p = n[i];
  if (N < 2 || isCornerNode(p)) return;
  const open = !s.closed;
  if (open && (i === 0 || i === N - 1)) {
    const nb = n[i === 0 ? 1 : N - 2];
    const hx = (nb.x - p.x) / 3, hy = (nb.y - p.y) / 3;
    if (i === 0) { p.ox = p.x + hx * 0.5; p.oy = p.y + hy * 0.5; p.ix = p.x; p.iy = p.y; }
    else { p.ix = p.x + hx * 0.5; p.iy = p.y + hy * 0.5; p.ox = p.x; p.oy = p.y; }
    return;
  }
  const prev = n[(i - 1 + N) % N], next = n[(i + 1) % N];
  let dx = next.x - prev.x, dy = next.y - prev.y;
  const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
  const li = Math.hypot(p.x - prev.x, p.y - prev.y) / 3, lo = Math.hypot(next.x - p.x, next.y - p.y) / 3;
  p.ix = p.x - dx * li; p.iy = p.y - dy * li; p.ox = p.x + dx * lo; p.oy = p.y + dy * lo;
  p.s = 1;
}
function autoHandles(pts, closed) {
  const s = { closed, nodes: pts.map((q) => ({ x: q.x, y: q.y, ix: q.x, iy: q.y, ox: q.x, oy: q.y, s: 1 })) };
  s.nodes.forEach((_, i) => autoSmoothNode(s, i));
  return s.nodes;
}
function curveEditTarget(d) {
  const hit = pickLayer(d, (l) => (l.type === 'vector' || l.type === 'shape') && !l.locked);
  if (!hit) return null;
  let L = hit;
  if (hit.type === 'shape') { L = convertShapeToVector(hit); commit('Convert to vector'); }
  setSelection([L.id], { expand: false });
  App.direct = { id: L.id, nodes: [] };
  UI.selectionChanged();
  return L;
}
function curveDown(e, p, d) {
  const C = App.curve;
  if (C) {
    const f = C.nodes[0];
    if (C.nodes.length >= 2) { const s0 = docToScreen(f.x, f.y); if (Math.hypot(s0.x - p.x, s0.y - p.y) < 9) { C.closed = true; finishCurve(); return; } }
    C.nodes.push({ x: d.x, y: d.y });
    Drag.mode = null;
    requestRender();
    return;
  }
  const L = directLayer();
  if (L && !L.locked && isSelected(L.id)) {
    const h = hitDirect(L, p);
    if (h) {
      if (h.kind === 'node') {
        if (e.shiftKey) App.direct.nodes = App.direct.nodes.includes(h.key) ? App.direct.nodes.filter((k) => k !== h.key) : [...App.direct.nodes, h.key];
        else if (!App.direct.nodes.includes(h.key)) App.direct.nodes = [h.key];
        Drag.mode = 'curveNode';
      } else { Drag.mode = 'handleDrag'; Drag.handle = h; }
      Drag.layer = L; Drag.v0 = docToVec(L, d.x, d.y);
      Drag.nodes0 = App.direct.nodes.map((k) => ({ k, n: { ...nodeRef(L, k) } }));
      Drag.inserted = false;
      requestRender();
      return;
    }
    const seg = nearestOnPath(L, p, 7);
    if (seg) {
      const key = splitSegment(L, seg);
      App.direct.nodes = [key];
      Drag.mode = 'curveNode'; Drag.layer = L; Drag.v0 = docToVec(L, d.x, d.y);
      Drag.nodes0 = [{ k: key, n: { ...nodeRef(L, key) } }];
      Drag.inserted = true;
      requestRender();
      return;
    }
  }
  if (curveEditTarget(d)) return;
  // nothing under the pointer: start drawing a new smooth path
  App.direct = { id: null, nodes: [] };
  if (App.sel.length) { App.sel = []; UI.selectionChanged(); }
  App.curve = { nodes: [{ x: d.x, y: d.y }], closed: false };
  requestRender();
}
function curveMove(e, d) {
  const L = Drag.layer; if (!L) return;
  const v = docToVec(L, d.x, d.y);
  let dx = v.x - Drag.v0.x, dy = v.y - Drag.v0.y;
  if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
  const touched = new Map();
  for (const { k, n: n0 } of Drag.nodes0) {
    const q = nodeRef(L, k); if (!q) continue;
    q.x = n0.x + dx; q.y = n0.y + dy; q.ix = n0.ix + dx; q.iy = n0.iy + dy; q.ox = n0.ox + dx; q.oy = n0.oy + dy;
    const [pi, si, ni] = k.split(':').map(Number);
    const s = L.paths[pi].sub[si];
    if (!touched.has(s)) touched.set(s, new Set());
    const N = s.nodes.length;
    for (const j of [ni - 1, ni, ni + 1]) if (s.closed || (j >= 0 && j < N)) touched.get(s).add((j + N) % N);
  }
  for (const [s, idx] of touched) for (const j of idx) autoSmoothNode(s, j);
  for (const p of L.paths) touchPath(p);
  requestRender();
}
function curveUp() {
  const L = Drag.layer; if (!L) return;
  if (Drag.moved || Drag.inserted) {
    const keys = App.direct.nodes.slice();
    normalizeVector(L);
    App.direct.nodes = keys;
    commit(Drag.inserted && !Drag.moved ? 'Add point' : 'Curvature edit');
  }
}
function finishCurve() {
  const C = App.curve;
  App.curve = null;
  if (!C || C.nodes.length < 2) { requestRender(); return; }
  const o = App.opts.pen;
  const style = C.closed
    ? { fill: { type: 'solid', color: o.fill || BRAND.colors.accent, color2: BRAND.colors.primary, angle: 90 }, stroke: o.stroke, strokeWidth: o.strokeWidth, join: 'round' }
    : { fill: null, stroke: o.stroke, strokeWidth: Math.max(1, o.strokeWidth), cap: 'round', join: 'round' };
  const V = vectorFromDocSubs([makePath([{ closed: C.closed, nodes: autoHandles(C.nodes, C.closed) }], style)], C.closed ? 'Curve shape' : 'Curve path');
  addLayer(V, { index: App.layers.length });
  App.direct = { id: V.id, nodes: [] };
  commit('Curvature path');
  UI.selectionChanged();
}
/* Pen on a selected path: click a point to delete it, click the path to add one */
function penEditAt(p) {
  const L = selectedLayer();
  if (!L || L.type !== 'vector' || L.locked) return false;
  const h = hitDirect(L, p);
  if (h && h.kind === 'node') {
    const [pi, si, ni] = h.key.split(':').map(Number);
    const s = L.paths[pi].sub[si];
    if (s.nodes.length <= 2) { toast('A path needs at least two points.'); return true; }
    s.nodes.splice(ni, 1);
    touchPath(L.paths[pi]); normalizeVector(L);
    commit('Delete point'); requestRender();
    return true;
  }
  const seg = nearestOnPath(L, p, 6);
  if (seg) { splitSegment(L, seg); normalizeVector(L); commit('Add point'); requestRender(); return true; }
  return false;
}
function penHoverCursor(p) {
  const L = selectedLayer();
  if (!L || L.type !== 'vector' || L.locked) return null;
  const h = hitDirect(L, p);
  if (h && h.kind === 'node') return PEN_MINUS;
  return nearestOnPath(L, p, 6) ? PEN_PLUS : null;
}
function drawCurvePreview(ctx, accent) {
  const C = App.curve;
  if (!C) return;
  const P = Stage.pointer;
  const pts = C.nodes.slice();
  if (P && P.inside) { const d = screenToDoc(P.x, P.y); pts.push({ x: d.x, y: d.y }); }
  if (pts.length >= 2) {
    const nodes = autoHandles(pts, false);
    ctx.beginPath();
    const s0 = docToScreen(nodes[0].x, nodes[0].y); ctx.moveTo(s0.x, s0.y);
    for (let i = 1; i < nodes.length; i++) {
      const a = nodes[i - 1], b = nodes[i];
      const c1 = docToScreen(a.ox, a.oy), c2 = docToScreen(b.ix, b.iy), e = docToScreen(b.x, b.y);
      ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, e.x, e.y);
    }
    ctx.strokeStyle = accent; ctx.lineWidth = 1.6; ctx.stroke();
  }
  C.nodes.forEach((q, i) => {
    const s = docToScreen(q.x, q.y);
    ctx.beginPath(); ctx.arc(s.x, s.y, i === 0 ? 5.5 : 4.5, 0, Math.PI * 2);
    ctx.fillStyle = i === 0 ? accent : '#ffffff'; ctx.fill(); ctx.strokeStyle = accent; ctx.lineWidth = 1.5; ctx.stroke();
  });
}
