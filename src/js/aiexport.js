/* Oholio Design — Illustrator (.ai) export.
   An .ai file that Illustrator opens with everything editable: like the .ai files Inkscape saves, it's a PDF inside
   (Illustrator reads the PDF part of any .ai). Each artboard becomes one file the same size (1 px = 1 pt).
     · every layer is its own named layer, in the same order
     · shapes and vector paths → vector paths with their fill (solid, linear or radial gradient) and stroke
     · text → real text in its font, one piece per line (the letters used are embedded, so it shows right even
       without the font; with the font installed it can be retyped). Curved and warped text → letter outlines.
     · photos → images placed and turned like the layer; frames → clipping masks
     · Points gradients → the blend as an image inside the shape (a clipping mask), the shape stays a path
     · opacity and blend modes carry over
   Shadows, glows, photo filters and fades have no plain vector form, so they go in as pictures under the vector
   parts, the way Illustrator itself writes its effects into a PDF. */
'use strict';

const AI_BLEND = {
  multiply: 'Multiply', screen: 'Screen', overlay: 'Overlay', darken: 'Darken', lighten: 'Lighten', 'color-dodge': 'ColorDodge',
  'color-burn': 'ColorBurn', 'hard-light': 'HardLight', 'soft-light': 'SoftLight', difference: 'Difference', exclusion: 'Exclusion',
  hue: 'Hue', saturation: 'Saturation', color: 'Color', luminosity: 'Luminosity',
};
const aiN = (v) => { const r = Math.round(v * 1000) / 1000; return Object.is(r, -0) ? '0' : String(r); };
const aiRGB = (hex) => { const c = hexToRgb(hex && hex !== 'transparent' ? hex : '#000000'); return [c.r / 255, c.g / 255, c.b / 255].map(aiN).join(' '); };
/* 'rgba(r,g,b,a)' or '#hex' → [r g b] (0–1) and alpha */
function aiColor(s) {
  const m = String(s).match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+))?\)/);
  if (m) return { rgb: [+m[1], +m[2], +m[3]].map((v) => aiN(v / 255)).join(' '), a: m[4] == null ? 1 : +m[4] };
  return { rgb: aiRGB(s), a: s === 'transparent' ? 0 : 1 };
}
/* a PDF text string: plain when it's simple ASCII, UTF-16 otherwise (names with accents or emoji) */
function aiText(s) {
  s = String(s ?? '');
  if (/^[\x20-\x7e]*$/.test(s)) return '(' + s.replace(/[\\()]/g, (c) => '\\' + c) + ')';
  let h = 'FEFF';
  for (let i = 0; i < s.length; i++) h += s.charCodeAt(i).toString(16).padStart(4, '0');
  return `<${h.toUpperCase()}>`;
}
/* 2D affine matrices as [a b c d e f] */
const aiMul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const aiCM = (m) => `${m.map(aiN).join(' ')} cm`;
function aiInv(m) {
  const d = m[0] * m[3] - m[1] * m[2] || 1e-9;
  return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d];
}
/* Unicode → the standard Western PDF encoding (WinAnsi, the same as Windows-1252). Text in it uses one byte per
   letter that every app reads as that letter, which is what Illustrator needs to keep text editable. */
const AI_WINANSI = (() => {
  const m = new Map();
  for (let c = 0x20; c <= 0x7e; c++) m.set(c, c);
  for (let c = 0xa0; c <= 0xff; c++) m.set(c, c);
  const hi = { 0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e,
    0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f };
  for (const [u, c] of Object.entries(hi)) m.set(+u, c);
  return m;
})();
function aiLayerMatrix(L, ab) {
  const a = (L.rot || 0) * DEG, c = Math.cos(a), s = Math.sin(a), fx = L.flipX ? -1 : 1, fy = L.flipY ? -1 : 1;
  return [c * fx, s * fx, -s * fy, c * fy, L.cx - ab.x, L.cy - ab.y];
}

/* ---------- the PDF file ---------- */
class AIWriter {
  constructor() { this.objs = [null]; this.enc = new TextEncoder(); }
  reserve() { this.objs.push(null); return this.objs.length - 1; }
  set(n, dict, stream = null) { this.objs[n] = { dict, stream }; return n; }
  add(dict, stream = null) { const n = this.reserve(); return this.set(n, dict, stream); }
  async stream(dict, bytes, compress = true) {
    const raw = typeof bytes === 'string' ? this.enc.encode(bytes) : bytes;
    const z = compress ? await deflateBytes(raw) : null;
    const body = z || raw;
    return this.add(`<< ${dict}${z ? ' /Filter /FlateDecode' : ''} /Length ${body.length} >>`, body);
  }
  bytes(root, info) {
    const parts = [], offs = [];
    let len = 0;
    const push = (x) => { const b = typeof x === 'string' ? this.enc.encode(x) : x; parts.push(b); len += b.length; };
    push('%PDF-1.6\n');
    push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
    for (let i = 1; i < this.objs.length; i++) {
      const o = this.objs[i];
      offs[i] = len;
      push(`${i} 0 obj\n${o ? o.dict : 'null'}\n`);
      if (o && o.stream) { push('stream\n'); push(o.stream); push('\nendstream\n'); }
      push('endobj\n');
    }
    const xref = len;
    let x = `xref\n0 ${this.objs.length}\n0000000000 65535 f \n`;
    for (let i = 1; i < this.objs.length; i++) x += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
    push(x + `trailer\n<< /Size ${this.objs.length} /Root ${root} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(len); let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
}

/* the page: its resources (named as they're used) and what went in as pictures */
class AIPage {
  constructor(W, ab) {
    this.W = W; this.ab = ab; this.H = ab.h; this.n = 0; this.gsCache = new Map(); this.forms = []; this.notes = new Set();
    this.res = { ExtGState: {}, Font: {}, XObject: {}, Pattern: {}, Properties: {} };
  }
  name(kind, prefix, ref) { const k = prefix + (++this.n); this.res[kind][k] = ref; return k; }
  gs({ ca = 1, CA = ca, bm = null } = {}) {
    const key = `${aiN(ca)}|${aiN(CA)}|${bm || ''}`;
    if (this.gsCache.has(key)) return this.gsCache.get(key);
    const ref = this.W.add(`<< /Type /ExtGState /ca ${aiN(ca)} /CA ${aiN(CA)}${bm ? ` /BM /${bm}` : ''} >>`);
    const k = this.name('ExtGState', 'GS', ref);
    this.gsCache.set(key, k);
    return k;
  }
  resDict() {
    const sec = (k) => { const e = Object.entries(this.res[k]); return e.length ? ` /${k} << ${e.map(([n, r]) => `/${n} ${r} 0 R`).join(' ')} >>` : ''; };
    return `<< /ProcSet [/PDF /Text /ImageB /ImageC]${['ExtGState', 'Font', 'XObject', 'Pattern', 'Properties'].map(sec).join('')} >>`;
  }
}

/* ---------- paths ---------- */
function aiPathOps(sub) {
  const o = [];
  for (const s of sub || []) {
    const n = s.nodes; if (!n?.length) continue;
    o.push(`${aiN(n[0].x)} ${aiN(n[0].y)} m`);
    const seg = (a, b) => (isLine(a, b) ? o.push(`${aiN(b.x)} ${aiN(b.y)} l`) : o.push(`${aiN(a.ox)} ${aiN(a.oy)} ${aiN(b.ix)} ${aiN(b.iy)} ${aiN(b.x)} ${aiN(b.y)} c`));
    for (let i = 1; i < n.length; i++) seg(n[i - 1], n[i]);
    if (s.closed) { if (n.length > 1) seg(n[n.length - 1], n[0]); o.push('h'); }
  }
  return o.join('\n');
}
const aiPathFromD = (d) => aiPathOps(parsePathD(d));

/* ---------- images ---------- */
async function aiImage(P, canvas, { jpeg = false } = {}) {
  const W = P.W, w = canvas.width, h = canvas.height;
  // in a PDF, viewers smooth the picture when they show it bigger or smaller than its pixels (without this, some
  // show it with jagged, blocky edges)
  const smooth = P.pdf ? ' /Interpolate true' : '';
  const x = canvas.getContext('2d', { willReadFrequently: true });
  const d = x.getImageData(0, 0, w, h).data;
  let alpha = false;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 255) { alpha = true; break; }
  let ref;
  if (jpeg && !alpha) {
    const b = await canvasToBlob(canvas, 'image/jpeg', P.pdf?.small ? 0.86 : 0.92);
    const bytes = new Uint8Array(await b.arrayBuffer());
    ref = W.add(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8${smooth} /Filter /DCTDecode /Length ${bytes.length} >>`, bytes);
  } else {
    const rgb = new Uint8Array(w * h * 3), a = alpha ? new Uint8Array(w * h) : null;
    for (let i = 0, j = 0, k = 0; i < d.length; i += 4, j += 3, k++) {
      rgb[j] = d[i]; rgb[j + 1] = d[i + 1]; rgb[j + 2] = d[i + 2];
      if (a) a[k] = d[i + 3];
    }
    if (a) aiBleed(rgb, a, w, h);
    const sm = a ? await W.stream(`/Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceGray /BitsPerComponent 8${smooth}`, a) : 0;
    ref = await W.stream(`/Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8${smooth}${sm ? ` /SMask ${sm} 0 R` : ''}`, rgb);
  }
  return P.name('XObject', 'Im', ref);
}
/* Fully clear pixels have no real color. When a viewer scales a picture it blends neighbors, so a clear pixel's
   color would bleed into the soft edge next to it (a light or dark fringe). Give each clear pixel near an edge the
   color of the pixels beside it instead. */
function aiBleed(rgb, a, w, h) {
  // state: 1 = has a color, 2 = waiting its turn, 0 = not reached
  const st = new Uint8Array(w * h);
  for (let k = 0; k < a.length; k++) if (a[k]) st[k] = 1;
  let ring = [];
  const queue = (q) => { if (st[q] === 0) { st[q] = 2; ring.push(q); } };
  const around = (k, fn) => { const x = k % w, y = (k / w) | 0; if (x > 0) fn(k - 1); if (x < w - 1) fn(k + 1); if (y > 0) fn(k - w); if (y < h - 1) fn(k + w); };
  for (let k = 0; k < a.length; k++) if (st[k] === 1) around(k, queue);
  for (let pass = 0; pass < 3 && ring.length; pass++) {
    const cur = ring; ring = [];
    for (const k of cur) {
      const x = k % w, y = (k / w) | 0;
      let r = 0, g = 0, b = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy;
        if ((dx || dy) && X >= 0 && Y >= 0 && X < w && Y < h && st[Y * w + X] === 1) { const q = (Y * w + X) * 3; r += rgb[q]; g += rgb[q + 1]; b += rgb[q + 2]; n++; }
      }
      if (n) { rgb[k * 3] = r / n; rgb[k * 3 + 1] = g / n; rgb[k * 3 + 2] = b / n; }
    }
    for (const k of cur) st[k] = 1;
    for (const k of cur) around(k, queue);
  }
}
/* a picture placed at x, y (y down) with size w × h */
const aiDrawImage = (name, x, y, w, h) => `q ${aiN(w)} 0 0 ${aiN(-h)} ${aiN(x)} ${aiN(y + h)} cm /${name} Do Q`;
/* how much room a layer's shadow or glow needs around it */
function aiFxPad(L) {
  let p = (L.strokeWidth || 0) / 2 + (L.frameBorder?.width || 0);
  if (L.shadow?.on) p = Math.max(p, (L.shadow.distance || 0) + (L.shadow.blur || 0) * 1.6);
  if (L.glow?.on) p = Math.max(p, (L.glow.size || 0) * 1.6);
  if (L.type === 'text') {
    const e = L.effect || {}, k = L.size / 100;
    let t = L.size * 0.35;
    if (e.type === 'shadow') t += ((e.distance || 0) + (e.blur || 0) * 1.6) * k;
    if (e.type === 'lift') t += L.size * 0.6;
    if (e.type === 'neon') t += L.size * 0.9 * ((e.intensity ?? 100) / 100);
    p = Math.max(p, t);
  }
  return p;
}
/* how sharp pictures are: about twice the design size (Automatic), or the ppi picked when exporting; more for
   big photos shown small; never huge */
const AI_PICTURES = { base: 2, cap: 5000, most: 6 };
function aiRasterScale(L, base = AI_PICTURES.base) {
  let s = base;
  if (L.type === 'image' && L.src) { const c = imgCrop(L); s = Math.max(s, Math.min(c.w / Math.max(1, L.w), c.h / Math.max(1, L.h))); }
  const bb = layerAABB(L);
  const cap = AI_PICTURES.cap;
  return clamp(Math.min(s, cap / Math.max(1, bb.w + 40), cap / Math.max(1, bb.h + 40)), 0.5, AI_PICTURES.most);
}
/* a whole layer as a picture (with `tweak` applied), placed where it sits on the page (page space, y down) */
async function aiRasterLayer(P, L, tweak = {}, pad = aiFxPad(L)) {
  const s = aiRasterScale(L);
  const r = psdRaster(L, { ab: P.ab, s }, tweak, pad);
  const name = await aiImage(P, r.canvas);
  return aiDrawImage(name, r.left / s, r.top / s, r.canvas.width / s, r.canvas.height / s);
}
/* only what an effect adds (a shadow or glow): the layer with it, minus the layer without it */
async function aiEffectOnly(P, L, without, pad = aiFxPad(L)) {
  const s = Math.min(aiRasterScale(L), Math.max(2, AI_PICTURES.base));
  const A = psdRaster(L, { ab: P.ab, s }, {}, pad), B = psdRaster(L, { ab: P.ab, s }, without, pad);
  const x = A.canvas.getContext('2d');
  x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'destination-out';
  x.drawImage(B.canvas, B.left - A.left, B.top - A.top);
  x.globalCompositeOperation = 'source-over';
  const name = await aiImage(P, A.canvas);
  return aiDrawImage(name, A.left / s, A.top / s, A.canvas.width / s, A.canvas.height / s);
}

/* ---------- fills ---------- */
/* a gradient as a PDF shading (Illustrator turns it into an editable gradient), in the box's own coordinates */
function aiShading(W, f, box, gray = false) {
  // every color of the gradient, from 0 to 1 (a stop not at an end gets a flat run out to the end)
  const st = gradientStops(f).map((q) => ({ at: q.at, c: aiColor(q.css) }));
  if (st[0].at > 0) st.unshift({ at: 0, c: st[0].c });
  if (st[st.length - 1].at < 1) st.push({ at: 1, c: st[st.length - 1].c });
  const v = gray ? (c) => aiN(c.a) : (c) => c.rgb;
  const parts = [], bounds = [];
  for (let i = 1; i < st.length; i++) {
    parts.push(`<< /FunctionType 2 /Domain [0 1] /C0 [${v(st[i - 1].c)}] /C1 [${v(st[i].c)}] /N 1 >>`);
    if (i < st.length - 1) bounds.push(aiN(clamp(Math.max(st[i].at, (bounds.length ? +bounds[bounds.length - 1] : 0) + 1e-4), 0, 1)));
  }
  const fn = parts.length === 1 ? parts[0] : `<< /FunctionType 3 /Domain [0 1] /Functions [${parts.join(' ')}] /Bounds [${bounds.join(' ')}] /Encode [${parts.map(() => '0 1').join(' ')}] >>`;
  const cs = gray ? '/DeviceGray' : '/DeviceRGB';
  if (f.type === 'radial') { const R = radialGeom(f, box.w, box.h, box.cx, box.cy); return W.add(`<< /ShadingType 3 /ColorSpace ${cs} /Coords [${aiN(R.x)} ${aiN(R.y)} 0 ${aiN(R.x)} ${aiN(R.y)} ${aiN(R.r)}] /Function ${fn} /Extend [true true] >>`); }
  const a = (f.angle ?? 90) * DEG, vx = Math.sin(a), vy = -Math.cos(a), len = Math.abs((box.w / 2) * vx) + Math.abs((box.h / 2) * vy);
  return W.add(`<< /ShadingType 2 /ColorSpace ${cs} /Coords [${aiN(box.cx - vx * len)} ${aiN(box.cy - vy * len)} ${aiN(box.cx + vx * len)} ${aiN(box.cy + vy * len)}] /Function ${fn} /Extend [true true] >>`);
}
/* how a fill is set: { ops } to paint with (+ `mask` when part of the gradient is see-through), { points } for a
   Points gradient (drawn as a picture), or null for no fill. `M` maps the box's space to the page. */
async function aiFill(P, f, box, M) {
  const W = P.W;
  if (!f || f.type === 'none') return null;
  if (f.type === 'solid') return f.color === 'transparent' ? null : { ops: `${aiRGB(f.color)} rg` };
  if (f.type !== 'linear' && f.type !== 'radial') return { points: true };
  const alphas = gradientStops(f).map((q) => q.alpha);
  if (alphas.every((a) => a <= 0)) return null;
  const sh = aiShading(W, f, box);
  const pat = W.add(`<< /Type /Pattern /PatternType 2 /Shading ${sh} 0 R /Matrix [${M.map(aiN).join(' ')}] >>`);
  const out = { ops: `/Pattern cs /${P.name('Pattern', 'P', pat)} scn` };
  if (alphas.some((a) => a < 0.999)) {
    // the see-through part: a soft mask with the same gradient in gray
    const g = aiShading(W, f, box, true), m = Math.max(box.w, box.h) * 3 + 10;
    const form = await W.stream(`/Type /XObject /Subtype /Form /BBox [${aiN(box.cx - m)} ${aiN(box.cy - m)} ${aiN(box.cx + m)} ${aiN(box.cy + m)}] /Group << /S /Transparency /CS /DeviceGray >> /Resources << /Shading << /Sh ${g} 0 R >> >>`, '/Sh sh');
    const gs = W.add(`<< /Type /ExtGState /SMask << /Type /Mask /S /Luminosity /G ${form} 0 R >> >>`);
    out.mask = P.name('ExtGState', 'GS', gs);
  }
  return out;
}
/* one path: fill, stroke, or both (path ops in the current space; `box` is the fill's box there) */
async function aiPaintPath(P, ops, { fill, stroke, strokeWidth, cap = 'round', join = 'round', dash = 0, rule = 'nonzero' }, box, M) {
  const out = [];
  const eo = rule === 'evenodd';
  const F = await aiFill(P, fill, box, M);
  const hasStroke = !!stroke && stroke !== 'transparent' && strokeWidth > 0;
  const strokeSet = hasStroke ? `${aiRGB(stroke)} RG ${aiN(strokeWidth)} w ${{ butt: 0, round: 1, square: 2 }[cap] ?? 1} J ${{ miter: 0, round: 1, bevel: 2 }[join] ?? 1} j${dash ? ` [${aiN(dash * strokeWidth)} ${aiN(dash * strokeWidth * 0.8)}] 0 d` : ''}` : '';
  if (F?.points) {
    // the blend as a picture inside the path (a clipping mask in Illustrator)
    const c = pointsGradientCanvas(fill, box.w, box.h, 480, 0);
    const name = await aiImage(P, c);
    out.push(`q\n${ops}\n${eo ? 'W*' : 'W'} n\n${aiDrawImage(name, box.cx - box.w / 2, box.cy - box.h / 2, box.w, box.h)}\nQ`);
    P.notes.add('Points gradients');
  } else if (F && (F.mask || !hasStroke)) out.push(`q ${F.mask ? `/${F.mask} gs ` : ''}${F.ops}\n${ops}\n${eo ? 'f*' : 'f'} Q`);
  else if (F) return `q ${F.ops} ${strokeSet}\n${ops}\n${eo ? 'B*' : 'B'} Q`;
  if (hasStroke) out.push(`q ${strokeSet}\n${ops}\nS Q`);
  return out.join('\n');
}

/* ---------- fonts: the letters used, as a small TrueType font ----------
   (fontkit's own subsetter can't read the compressed .woff2 files the app ships, so the font is rebuilt here
   from the letter outlines: the shapes are exactly the same, just without hinting.) */
function aiGlyphContours(path) {
  const cs = [];
  let cur = null, px = 0, py = 0, sx = 0, sy = 0;
  const pt = (x, y, on) => cur.push({ x, y, on });
  const start = () => { if (!cur) { cur = []; pt(px, py, 1); } };
  const end = () => {
    if (cur && cur.length > 1) {
      const a = cur[0], b = cur[cur.length - 1];
      if (b.on && Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6) cur.pop();
      if (cur.length > 1) cs.push(cur);
    }
    cur = null;
  };
  for (const c of path?.commands || []) {
    const a = c.args;
    switch (c.command) {
      case 'moveTo': end(); cur = []; px = sx = a[0]; py = sy = a[1]; pt(px, py, 1); break;
      case 'lineTo': start(); pt(a[0], a[1], 1); px = a[0]; py = a[1]; break;
      case 'quadraticCurveTo': start(); pt(a[0], a[1], 0); pt(a[2], a[3], 1); px = a[2]; py = a[3]; break;
      case 'bezierCurveTo': {
        // OpenType (CFF) fonts curve differently: each curve becomes four TrueType curves, too close to see
        start();
        const p0 = [px, py], p1 = [a[0], a[1]], p2 = [a[2], a[3]], p3 = [a[4], a[5]];
        const at = (t) => { const u = 1 - t; return [0, 1].map((i) => u * u * u * p0[i] + 3 * u * u * t * p1[i] + 3 * u * t * t * p2[i] + t * t * t * p3[i]); };
        const d = (t) => { const u = 1 - t; return [0, 1].map((i) => 3 * u * u * (p1[i] - p0[i]) + 6 * u * t * (p2[i] - p1[i]) + 3 * t * t * (p3[i] - p2[i])); };
        const N = 4;
        for (let k = 0; k < N; k++) {
          const t0 = k / N, t1 = (k + 1) / N, A = at(t0), B = at(t1), dA = d(t0), dB = d(t1), h = t1 - t0;
          const c1 = [A[0] + dA[0] * h / 3, A[1] + dA[1] * h / 3], c2 = [B[0] - dB[0] * h / 3, B[1] - dB[1] * h / 3];
          pt((3 * (c1[0] + c2[0]) - A[0] - B[0]) / 4, (3 * (c1[1] + c2[1]) - A[1] - B[1]) / 4, 0);
          pt(B[0], B[1], 1);
        }
        px = a[4]; py = a[5]; break;
      }
      case 'closePath': end(); px = sx; py = sy; break;
    }
  }
  end();
  // a curve point exactly between two control points is implied in TrueType; leave it out like the original font
  for (const ct of cs) {
    for (let i = ct.length - 1; i >= 0 && ct.length > 2; i--) {
      const p = ct[i], a = ct[(i - 1 + ct.length) % ct.length], b = ct[(i + 1) % ct.length];
      if (p.on && !a.on && !b.on && Math.abs((a.x + b.x) / 2 - p.x) < 1e-6 && Math.abs((a.y + b.y) / 2 - p.y) < 1e-6 && Number.isInteger(a.x + b.x) && Number.isInteger(a.y + b.y)) ct.splice(i, 1);
    }
  }
  return cs.map((ct) => ct.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y), on: p.on })));
}
function aiGlyf(cs) {
  const pts = cs.flat();
  if (!pts.length) return { bytes: new Uint8Array(0), bbox: null, n: 0, c: 0 };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  const size = 10 + cs.length * 2 + 2 + pts.length * 5;
  const buf = new Uint8Array(size + ((4 - (size % 4)) % 4)), dv = new DataView(buf.buffer);
  let o = 0;
  const i16 = (v) => { dv.setInt16(o, v); o += 2; };
  i16(cs.length); i16(x0); i16(y0); i16(x1); i16(y1);
  let end = -1;
  for (const ct of cs) { end += ct.length; dv.setUint16(o, end); o += 2; }
  dv.setUint16(o, 0); o += 2;                                   // no hinting instructions
  for (const p of pts) buf[o++] = p.on ? 1 : 0;                  // every coordinate as a 16-bit step
  let last = 0;
  for (const p of pts) { i16(p.x - last); last = p.x; }
  last = 0;
  for (const p of pts) { i16(p.y - last); last = p.y; }
  return { bytes: buf, bbox: [x0, y0, x1, y1], n: pts.length, c: cs.length };
}
function aiBuildTTF(font, glyphs, psName, uni = new Map()) {
  const glyf = [], loca = [0], hm = [];
  let off = 0, maxPts = 0, maxCt = 0, bx0 = 0, by0 = 0, bx1 = 0, by1 = 0, any = false, advMax = 0, minL = 0, minR = 0, maxX = 0;
  for (const g of glyphs) {
    let G = { bytes: new Uint8Array(0), bbox: null, n: 0, c: 0 };
    try { G = aiGlyf(aiGlyphContours(g.path)); } catch (err) { console.warn('Letter outline skipped', err); }
    glyf.push(G.bytes); off += G.bytes.length; loca.push(off);
    const adv = Math.max(0, Math.round(g.advanceWidth || 0));
    hm.push([adv, G.bbox ? G.bbox[0] : 0]);
    advMax = Math.max(advMax, adv);
    maxPts = Math.max(maxPts, G.n); maxCt = Math.max(maxCt, G.c);
    if (G.bbox) {
      const [x0, y0, x1, y1] = G.bbox;
      if (!any) { bx0 = x0; by0 = y0; bx1 = x1; by1 = y1; minL = x0; minR = adv - x1; maxX = x1; any = true; }
      bx0 = Math.min(bx0, x0); by0 = Math.min(by0, y0); bx1 = Math.max(bx1, x1); by1 = Math.max(by1, y1);
      minL = Math.min(minL, x0); minR = Math.min(minR, adv - x1); maxX = Math.max(maxX, x1);
    }
  }
  const n = glyphs.length, upem = font.unitsPerEm || 1000;
  const T = (size, fill) => { const b = new Uint8Array(size), d = new DataView(b.buffer); fill(d, b); return b; };
  const os2 = font['OS/2'] || {}, weight = os2.usWeightClass || 400, italic = !!(font.italicAngle || 0) || /italic|oblique/i.test(font.subfamilyName || '');
  const secs = Math.floor(Date.now() / 1000) + 2082844800;   // fonts count seconds from 1904
  const head = T(54, (d) => {
    d.setUint32(0, 0x00010000); d.setUint32(4, 0x00010000); d.setUint32(8, 0); d.setUint32(12, 0x5f0f3cf5);
    d.setUint16(16, 0x000b); d.setUint16(18, upem);
    for (const at of [20, 28]) { d.setUint32(at, Math.floor(secs / 4294967296)); d.setUint32(at + 4, secs % 4294967296); }
    d.setInt16(36, bx0); d.setInt16(38, by0); d.setInt16(40, bx1); d.setInt16(42, by1);
    d.setUint16(44, (weight >= 700 ? 1 : 0) | (italic ? 2 : 0)); d.setUint16(46, 8); d.setInt16(48, 2); d.setInt16(50, 1); d.setInt16(52, 0);
  });
  const asc = Math.round(font.ascent ?? upem * 0.8), desc = Math.round(font.descent ?? -upem * 0.2);
  const hhea = T(36, (d) => {
    d.setUint32(0, 0x00010000); d.setInt16(4, asc); d.setInt16(6, desc); d.setInt16(8, Math.round(font.lineGap || 0));
    d.setUint16(10, advMax); d.setInt16(12, minL); d.setInt16(14, minR); d.setInt16(16, maxX);
    d.setInt16(18, 1); d.setInt16(20, 0); d.setInt16(22, 0); d.setInt16(32, 0); d.setUint16(34, n);
  });
  const maxp = T(32, (d) => { d.setUint32(0, 0x00010000); d.setUint16(4, n); d.setUint16(6, maxPts); d.setUint16(8, maxCt); d.setUint16(14, 2); });
  const hmtx = T(n * 4, (d) => hm.forEach(([a, l], i) => { d.setUint16(i * 4, a); d.setInt16(i * 4 + 2, l); }));
  const locaT = T((n + 1) * 4, (d) => loca.forEach((v, i) => d.setUint32(i * 4, v)));
  const glyfT = new Uint8Array(off); { let o = 0; for (const g of glyf) { glyfT.set(g, o); o += g.length; } }
  // the letters' Unicode values (cmap) and the standard font details (OS/2), copied from the original
  const codes = [...uni.entries()].map(([g, str]) => [str.codePointAt(0), g]).filter(([c, g]) => c < 0xffff && [...(uni.get(g) || '')].length === 1).sort((a, b) => a[0] - b[0]);
  const uniqCodes = codes.filter((c, i) => !i || c[0] !== codes[i - 1][0]);
  const segs = [...uniqCodes.map(([c, g]) => [c, c, (g - c + 65536) % 65536]), [0xffff, 0xffff, 1]];
  const sc = segs.length, sr2 = 2 * (1 << Math.floor(Math.log2(sc)));
  const sub4Len = 16 + sc * 8;
  const cmap = T(4 + 8 + sub4Len, (d) => {
    d.setUint16(0, 0); d.setUint16(2, 1); d.setUint16(4, 3); d.setUint16(6, 1); d.setUint32(8, 12);
    const o = 12;
    d.setUint16(o, 4); d.setUint16(o + 2, sub4Len); d.setUint16(o + 4, 0); d.setUint16(o + 6, sc * 2);
    d.setUint16(o + 8, sr2); d.setUint16(o + 10, Math.log2(sr2 / 2)); d.setUint16(o + 12, sc * 2 - sr2);
    segs.forEach(([a, b, delta], i) => {
      d.setUint16(o + 14 + i * 2, b);
      d.setUint16(o + 16 + sc * 2 + i * 2, a);
      d.setUint16(o + 16 + sc * 4 + i * 2, delta);
      d.setUint16(o + 16 + sc * 6 + i * 2, 0);
    });
  });
  const pick = (v, f) => (Number.isFinite(v) ? Math.round(v) : f);
  const avgW = Math.round(hm.filter(([a]) => a > 0).reduce((s, [a], _, arr) => s + a / arr.length, 0)) || Math.round(upem / 2);
  const OS2 = T(96, (d, b) => {
    d.setUint16(0, 4); d.setInt16(2, avgW); d.setUint16(4, weight); d.setUint16(6, pick(os2.usWidthClass, 5)); d.setUint16(8, 0);
    const em = upem;
    [em * 0.65, em * 0.6, 0, em * 0.075, em * 0.65, em * 0.6, 0, em * 0.35].forEach((v, i) => d.setInt16(10 + i * 2, Math.round(v)));
    d.setInt16(26, pick(os2.yStrikeoutSize, Math.round(em * 0.05))); d.setInt16(28, pick(os2.yStrikeoutPosition, Math.round(em * 0.26)));
    if (Array.isArray(os2.panose) || os2.panose?.length === 10) for (let i = 0; i < 10; i++) b[32 + i] = os2.panose[i] || 0;
    d.setUint32(42, 1); // Basic Latin
    for (let i = 0; i < 4; i++) b[58 + i] = 'OHIO'.charCodeAt(i);
    d.setUint16(62, (italic ? 0x01 : 0) | (weight >= 700 ? 0x20 : 0) | (!italic && weight < 700 ? 0x40 : 0));
    d.setUint16(64, uniqCodes.length ? Math.min(uniqCodes[0][0], 0xffff) : 0x20); d.setUint16(66, uniqCodes.length ? uniqCodes[uniqCodes.length - 1][0] : 0x20);
    d.setInt16(68, pick(os2.typoAscender, asc)); d.setInt16(70, pick(os2.typoDescender, desc)); d.setInt16(72, pick(os2.typoLineGap, 0));
    d.setUint16(74, Math.max(0, pick(os2.winAscent, Math.max(asc, by1)))); d.setUint16(76, Math.max(0, pick(os2.winDescent, Math.max(-desc, -by0))));
    d.setUint32(78, 1); d.setUint32(82, 0);
    d.setInt16(86, pick(os2.xHeight, Math.round(em * 0.5))); d.setInt16(88, pick(os2.capHeight, Math.round(font.capHeight || em * 0.7)));
    d.setUint16(90, 0); d.setUint16(92, 32); d.setUint16(94, 2);
  });
  const post = T(32, (d) => { d.setUint32(0, 0x00030000); d.setInt32(4, Math.round((font.italicAngle || 0) * 65536)); d.setInt16(8, Math.round(font.underlinePosition || -upem * 0.1)); d.setInt16(10, Math.round(font.underlineThickness || upem * 0.05)); });
  // names, so apps that look inside see which font it is
  const fam = String(font.familyName || psName), sub = String(font.subfamilyName || 'Regular'), full = String(font.fullName || `${fam} ${sub}`);
  const names = [[1, fam], [2, sub], [4, full], [6, psName]];
  const strs = names.map(([, s]) => { const b = new Uint8Array(s.length * 2); for (let i = 0; i < s.length; i++) { b[i * 2] = s.charCodeAt(i) >> 8; b[i * 2 + 1] = s.charCodeAt(i) & 255; } return b; });
  const nameT = T(6 + names.length * 12 + strs.reduce((s, b) => s + b.length, 0), (d, b) => {
    d.setUint16(0, 0); d.setUint16(2, names.length); d.setUint16(4, 6 + names.length * 12);
    let so = 0;
    names.forEach(([id], i) => { const r = 6 + i * 12; d.setUint16(r, 3); d.setUint16(r + 2, 1); d.setUint16(r + 4, 0x409); d.setUint16(r + 6, id); d.setUint16(r + 8, strs[i].length); d.setUint16(r + 10, so); b.set(strs[i], 6 + names.length * 12 + so); so += strs[i].length; });
  });
  const tables = [['OS/2', OS2], ['cmap', cmap], ['glyf', glyfT], ['head', head], ['hhea', hhea], ['hmtx', hmtx], ['loca', locaT], ['maxp', maxp], ['name', nameT], ['post', post]];
  const sum = (b) => { let s = 0; for (let i = 0; i < b.length; i += 4) { let v = 0; for (let k = 0; k < 4; k++) v = (v * 256) + (i + k < b.length ? b[i + k] : 0); s = (s + v) % 4294967296; } return s; };
  const nt = tables.length, dirLen = 12 + nt * 16;
  let total = dirLen; for (const [, b] of tables) total += (b.length + 3) & ~3;
  const out = new Uint8Array(total), dv = new DataView(out.buffer);
  const es = Math.floor(Math.log2(nt)), sr = (1 << es) * 16;
  dv.setUint32(0, 0x00010000); dv.setUint16(4, nt); dv.setUint16(6, sr); dv.setUint16(8, es); dv.setUint16(10, nt * 16 - sr);
  let o = dirLen, headAt = 0;
  tables.forEach(([tag, b], i) => {
    const r = 12 + i * 16;
    for (let k = 0; k < 4; k++) out[r + k] = tag.charCodeAt(k);
    dv.setUint32(r + 4, sum(b)); dv.setUint32(r + 8, o); dv.setUint32(r + 12, b.length);
    out.set(b, o); if (tag === 'head') headAt = o;
    o += (b.length + 3) & ~3;
  });
  dv.setUint32(headAt + 8, (0xb1b0afba - sum(out) + 4294967296) % 4294967296);
  return out;
}
class AIFonts {
  constructor(P) { this.P = P; this.map = new Map(); this.ansi = new Map(); this.n = 0; }
  tag() { return String(++this.n).padStart(6, '0').split('').map((d) => String.fromCharCode(65 + +d)).join(''); }
  rec(font) {
    let r = this.map.get(font);
    if (!r) {
      r = { font, tag: this.tag(), glyphs: [font.getGlyph(0)], gids: new Map(), uni: new Map(), ref: this.P.W.reserve() };
      r.name = this.P.name('Font', 'F', r.ref);
      this.map.set(font, r);
    }
    return r;
  }
  /* the same font as a plain TrueType font with the standard Western encoding (most text goes this way) */
  recAnsi(font) {
    let r = this.ansi.get(font);
    if (!r) {
      r = { font, tag: this.tag(), codes: new Map(), ref: this.P.W.reserve() };
      r.name = this.P.name('Font', 'F', r.ref);
      this.ansi.set(font, r);
    }
    return r;
  }
  /* a letter in an ANSI font: its byte, and its width in 1000ths of the size */
  codeAnsi(r, cp) {
    const code = AI_WINANSI.get(cp);
    if (!r.codes.has(code)) r.codes.set(code, { cp, glyph: r.font.glyphForCodePoint(cp) });
    return code;
  }
  widthAnsi(r, code) { const e = r.codes.get(code); return e ? Math.round((e.glyph.advanceWidth || 0) * 1000 / (r.font.unitsPerEm || 1000)) : 0; }
  /* `cps`: the characters this glyph stands for (fontkit caches glyphs by id, so a glyph's own list can be empty
     when it was first looked up without them) */
  gid(r, glyph, cps = glyph.codePoints) {
    let g = r.gids.get(glyph.id);
    if (g == null) { g = r.glyphs.length; r.glyphs.push(glyph); r.gids.set(glyph.id, g); }
    if (!r.uni.has(g) && cps?.length) r.uni.set(g, String.fromCodePoint(...cps));
    return g;
  }
  width(r, g) { return Math.round((r.glyphs[g].advanceWidth || 0) * 1000 / (r.font.unitsPerEm || 1000)); }
  async finish() {
    const W = this.P.W;
    for (const r of this.ansi.values()) {
      const f = r.font, k = 1000 / (f.unitsPerEm || 1000);
      const ps = String(f.postscriptName || f.fullName || 'Font').replace(/[^A-Za-z0-9-]/g, '') || 'Font';
      const base = `${r.tag}+${ps}`;
      const codes = [...r.codes.keys()].sort((a, b) => a - b);
      // glyph 0 is the empty box; then one glyph per letter used, found through the font's Unicode table
      const glyphs = [f.getGlyph(0)], uni = new Map();
      codes.forEach((c, i) => { glyphs.push(r.codes.get(c).glyph); uni.set(i + 1, String.fromCodePoint(r.codes.get(c).cp)); });
      const data = aiBuildTTF(f, glyphs, ps, uni);
      const ff = await W.stream(`/Length1 ${data.length}`, data);
      const bb = f.bbox || { minX: 0, minY: -200, maxX: 1000, maxY: 800 };
      const flags = 32 | ((f.italicAngle || 0) ? 64 : 0);
      const desc = W.add(`<< /Type /FontDescriptor /FontName /${base} /FontFamily ${aiText(f.familyName || ps)} /Flags ${flags} /FontBBox [${[bb.minX, bb.minY, bb.maxX, bb.maxY].map((v) => Math.round(v * k)).join(' ')}] /ItalicAngle ${aiN(f.italicAngle || 0)} /Ascent ${Math.round((f.ascent || 800) * k)} /Descent ${Math.round((f.descent || -200) * k)} /CapHeight ${Math.round((f.capHeight || 700) * k)} /StemV 80 /MissingWidth 0 /FontFile2 ${ff} 0 R >>`);
      const fc = codes[0] ?? 32, lc = codes[codes.length - 1] ?? 32;
      const widths = [];
      for (let c = fc; c <= lc; c++) widths.push(this.widthAnsi(r, c));
      const hex2 = (v) => v.toString(16).padStart(2, '0');
      const hex4 = (v) => v.toString(16).padStart(4, '0');
      let cmap = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<00> <FF>\nendcodespacerange\n';
      const pairs = codes.map((c) => `<${hex2(c)}> <${hex4(r.codes.get(c).cp)}>`);
      for (let i = 0; i < pairs.length; i += 100) { const chunk = pairs.slice(i, i + 100); cmap += `${chunk.length} beginbfchar\n${chunk.join('\n')}\nendbfchar\n`; }
      cmap += 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n';
      const tu = await W.stream('', cmap);
      W.set(r.ref, `<< /Type /Font /Subtype /TrueType /BaseFont /${base} /FirstChar ${fc} /LastChar ${lc} /Widths [${widths.join(' ')}] /Encoding /WinAnsiEncoding /FontDescriptor ${desc} 0 R /ToUnicode ${tu} 0 R >>`);
    }
    for (const r of this.map.values()) {
      const f = r.font, k = 1000 / (f.unitsPerEm || 1000);
      const ps = String(f.postscriptName || f.fullName || 'Font').replace(/[^A-Za-z0-9-]/g, '') || 'Font';
      const base = `${r.tag}+${ps}`;
      const data = aiBuildTTF(f, r.glyphs, ps, r.uni);
      const ff = await W.stream(`/Length1 ${data.length}`, data);
      const bb = f.bbox || { minX: 0, minY: -200, maxX: 1000, maxY: 800 };
      const flags = 4 | ((f.italicAngle || 0) ? 64 : 0);
      const desc = W.add(`<< /Type /FontDescriptor /FontName /${base} /FontFamily ${aiText(f.familyName || ps)} /Flags ${flags} /FontBBox [${[bb.minX, bb.minY, bb.maxX, bb.maxY].map((v) => Math.round(v * k)).join(' ')}] /ItalicAngle ${aiN(f.italicAngle || 0)} /Ascent ${Math.round((f.ascent || 800) * k)} /Descent ${Math.round((f.descent || -200) * k)} /CapHeight ${Math.round((f.capHeight || 700) * k)} /StemV 80 /FontFile2 ${ff} 0 R >>`);
      const ws = r.glyphs.map((_, g) => `${g} [${this.width(r, g)}]`).join(' ');
      const cid = W.add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${base} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${desc} 0 R /DW 1000 /W [${ws}] /CIDToGIDMap /Identity >>`);
      // which letters the glyphs are, so Illustrator (and search, and copy) read the text right
      const hex4 = (v) => v.toString(16).padStart(4, '0');
      const utf16 = (s) => [...s].map((ch) => { const c = ch.codePointAt(0); if (c < 0x10000) return hex4(c); const v = c - 0x10000; return hex4(0xd800 + (v >> 10)) + hex4(0xdc00 + (v & 0x3ff)); }).join('');
      const pairs = [...r.uni.entries()].map(([g, s]) => `<${hex4(g)}> <${utf16(s)}>`);
      let cmap = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';
      for (let i = 0; i < pairs.length; i += 100) { const chunk = pairs.slice(i, i + 100); cmap += `${chunk.length} beginbfchar\n${chunk.join('\n')}\nendbfchar\n`; }
      cmap += 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n';
      const tu = await W.stream('', cmap);
      W.set(r.ref, `<< /Type /Font /Subtype /Type0 /BaseFont /${base} /Encoding /Identity-H /DescendantFonts [${cid} 0 R] /ToUnicode ${tu} 0 R >>`);
    }
  }
}

/* ---------- text ---------- */
/* One string as text on the baseline at (x, y) in layer space (y down). `base` maps layer space to the PDF page
   (y up), so each piece gets a plain upright text matrix, the way most PDF apps write text. */
function aiTextRun(FX, F, str, size, track, x, y, { skew = 0, mode = 0, base = [1, 0, 0, 1, 0, 0] } = {}) {
  const out = [];
  const chars = Array.from(str);
  const noLig = Math.abs(track) > 0.001;
  const tm = (px) => aiMul(base, [1, 0, skew, -1, px, y]).map(aiN).join(' ');
  const ansiOK = (f, ch) => { const cp = ch.codePointAt(0); return AI_WINANSI.has(cp) && f.hasGlyphForCodePoint(cp); };
  let pen = 0, i = 0;
  while (i < chars.length) {
    const f = fontForChar(F, chars[i].codePointAt(0));
    const ansi = ansiOK(f, chars[i]);
    let j = i + 1;
    while (j < chars.length && fontForChar(F, chars[j].codePointAt(0)) === f && ansiOK(f, chars[j]) === ansi) j++;
    const part = chars.slice(i, j);
    if (ansi) {
      // plain letters: one byte each, kerning as small nudges between them
      const run = f.layout(part.join(''), { liga: false, clig: false, dlig: false, calt: false });
      const r = FX.recAnsi(f);
      const k = size / f.unitsPerEm;
      const same = run.glyphs.length === part.length;
      const items = [];
      let adv = 0, hex = '';
      part.forEach((ch, n) => {
        const code = FX.codeAnsi(r, ch.codePointAt(0));
        hex += code.toString(16).padStart(2, '0');
        const w = FX.widthAnsi(r, code) * size / 1000;
        const want = (same ? run.positions[n].xAdvance * k : w) + track;
        const nudge = (w + track - want) * 1000 / size;
        if (Math.abs(nudge) > 0.05 && n < part.length - 1) { items.push(`<${hex}>`, aiN(nudge)); hex = ''; }
        adv += want;
      });
      if (hex) items.push(`<${hex}>`);
      out.push(`BT /${r.name} ${aiN(size)} Tf ${aiN(track)} Tc ${mode} Tr ${tm(x + pen)} Tm [${items.join(' ')}] TJ ET`);
      pen += adv;
      i = j;
      continue;
    }
    const run = f.layout(part.join(''), noLig ? { liga: false, clig: false, dlig: false, calt: false } : undefined);
    const r = FX.rec(f);
    const k = size / f.unitsPerEm;
    const items = [];
    let adv = 0;
    // which character each glyph is: one glyph per character lines up with the text itself
    const oneToOne = run.glyphs.length === part.length;
    run.glyphs.forEach((g, n) => {
      const cps = oneToOne ? [part[n].codePointAt(0)] : g.codePoints?.length ? g.codePoints : (f._cmapProcessor?.codePointsForGlyph?.(g.id) || []).slice(0, 1);
      const gid = FX.gid(r, g, cps);
      const p = run.positions[n];
      items.push(`<${gid.toString(16).padStart(4, '0')}>`);
      // the font's own width is what Illustrator uses; kerning goes in as a small nudge after the letter
      const want = p.xAdvance * k + track * Math.max(1, (g.codePoints || []).length || 1);
      const has = FX.width(r, gid) * size / 1000 + track;
      const nudge = (has - want) * 1000 / size;
      if (Math.abs(nudge) > 0.05 && n < run.glyphs.length - 1) items.push(aiN(nudge));
      adv += want;
    });
    out.push(`BT /${r.name} ${aiN(size)} Tf ${aiN(track)} Tc ${mode} Tr ${tm(x + pen)} Tm [${items.join(' ')}] TJ ET`);
    pen += adv;
    i = j;
  }
  return out.join('\n');
}
/* a straight text layer's letters (layer space), each line (or word, when justified) where the canvas puts it */
function aiTextOps(FX, L, F, { mode = 0, dx = 0, dy = 0, base } = {}) {
  const lay = textLayout(L);
  const track = trackingPx(L), left = -L.w / 2, skew = F.synthItalic ? FAKE_ITALIC : 0;
  const text = [], shapes = [];
  for (const ln of lay.lines) {
    const y = lineBaseline(L, lay, ln) + dy;
    for (const g of ln.segs || []) if (g.t) text.push(aiTextRun(FX, F, L.upper ? g.t.toUpperCase() : g.t, L.size, track, left + g.x + dx, y, { skew, mode, base }));
    const m = ln.marker;
    if (m && m.kind === 'text') text.push(aiTextRun(FX, F, m.text, L.size, 0, left + m.x + dx, y, { skew, mode, base }));
    else if (m) shapes.push(aiPathFromD(bulletPathD(m.shape, left + m.x + dx, y, L.size)));
    for (const [x, yy, w, h] of textDecorations(L, lay, ln)) shapes.push(`${aiN(x + dx)} ${aiN(yy + dy)} ${aiN(w)} ${aiN(h)} re`);
  }
  // the text is written in page space: undo the layer's drawing space around it
  return { text: text.length ? `q ${aiCM(aiInv(base))}\n${text.join('\n')}\nQ` : '', shapes: shapes.join('\n') };
}
async function aiTextLayer(P, FX, L, local) {
  const base = aiMul([1, 0, 0, -1, 0, P.H], aiLayerMatrix(L, P.ab));
  const asOutlines = P.textMode === 'outlines';
  const e = L.effect || { type: 'none' }, k = L.size / 100;
  const F = await TextOutlines.ready(L);
  // no font file to read (rare): the text goes in as a picture
  if (!F) { P.notes.add('text in fonts that couldn’t be read'); return aiRasterLayer(P, L); }
  const lay = textLayout(L);
  const parts = [], body = [];
  if (e.type === 'background') {
    const pad = (e.spread / 100) * L.size * 0.7, bw = L.w + pad * 2, bh = L.h + pad * 1.2, r = (e.roundness / 100) * Math.min(bw, bh) / 2;
    body.push(`q /${P.gs({ ca: e.opacity / 100 })} gs ${aiRGB(e.color)} rg\n${aiPathFromD(recordPath((p) => { p.beginPath(); p.roundRect(-bw / 2, -bh / 2, bw, bh, r); }))}\nf Q`);
  }
  // soft effects (shadow, lift, neon glow) go in as a picture underneath; the letters stay text
  const light = mixHex(L.color, '#ffffff', 0.65);
  if (['shadow', 'lift', 'neon'].includes(e.type)) {
    parts.push(await aiEffectOnly(P, L, { effect: { type: 'none' }, ...(e.type === 'neon' ? { color: light } : {}) }));
    P.notes.add('text shadows and glows');
  }
  const color = e.type === 'neon' ? light : L.color;
  const vec = (d, ang) => [Math.cos(ang * DEG) * d * k, Math.sin(ang * DEG) * d * k];
  // bold from a font with no bold face: thickened with an outline the same color, as the browser draws it
  const fake = F.synthBold && !lay.warped ? fakeBoldWidth(L.size) : 0;
  const thick = (c) => (fake ? `${aiRGB(c)} RG ${aiN(fake)} w 0 j 4 M ` : '');
  let fillT, strokeT;
  // a font whose license says it can't be embedded goes in as outlines too
  const locked = F.fonts.some((f) => { const t = f['OS/2']?.fsType; return typeof t === 'number' ? (t & 0xf) === 2 : !!t?.noEmbedding; });
  if (lay.warped || lay.glyphs || locked || asOutlines) {
    // curved, warped and path text (or all text, when asked): the letters' outlines
    if (!asOutlines) P.notes.add(locked && !(lay.warped || lay.glyphs) ? 'text in fonts that don’t allow embedding (as outlines)' : 'curved and warped text (as outlines)');
    const ops = aiPathOps(lay.warped ? lay.warped.subs : textOutlineSubs(L, lay, F));
    fillT = (c, dx = 0, dy = 0, a = 1) => `q ${a < 1 ? `/${P.gs({ ca: a })} gs ` : ''}1 0 0 1 ${aiN(dx)} ${aiN(dy)} cm ${aiRGB(c)} rg ${thick(c)}\n${ops}\n${fake ? 'B' : 'f'} Q`;
    strokeT = (c, w) => `q ${aiRGB(c)} RG ${aiN(Math.max(0.5, w + fake))} w 1 j 1 J\n${ops}\nS Q`;
  } else {
    fillT = (c, dx = 0, dy = 0, a = 1) => { const t = aiTextOps(FX, L, F, { dx, dy, base, mode: fake ? 2 : 0 }); return `q ${a < 1 ? `/${P.gs({ ca: a })} gs ` : ''}${aiRGB(c)} rg ${thick(c)}\n${t.text}${t.shapes ? `\n${t.shapes}\nf` : ''}\nQ`; };
    strokeT = (c, w) => { const t = aiTextOps(FX, L, F, { mode: 1, base }); return `q ${aiRGB(c)} RG ${aiN(Math.max(0.5, w + fake))} w 1 j 1 J\n${t.text}${t.shapes ? `\n${t.shapes}\nS` : ''}\nQ`; };
  }
  switch (e.type) {
    case 'outline': body.push(strokeT(e.color, e.thickness * k * 2), fillT(L.color)); break;
    case 'hollow': body.push(strokeT(L.color, e.thickness * k)); break;
    case 'splice': { const [ox, oy] = vec(e.distance, e.angle); body.push(fillT(e.color, ox, oy), strokeT(L.color, e.thickness * k)); break; }
    case 'echo': { const [ox, oy] = vec(e.distance, e.angle); const c = e.color || L.color; body.push(fillT(c, ox * 2, oy * 2, 0.28), fillT(c, ox, oy, 0.55), fillT(L.color)); break; }
    case 'glitch': { const o = e.offset * k; body.push(fillT(e.color1, -o, -o * 0.25), fillT(e.color2, o, o * 0.25), fillT(L.color)); break; }
    default: body.push(fillT(color));
  }
  parts.push(local(body.join('\n')));
  return parts.join('\n');
}

/* ---------- one layer → page content (page space, y down) ---------- */
async function aiLayerOps(P, FX, L) {
  const Mfl = [1, 0, 0, -1, 0, P.H];                  // the page, with y running down like the design
  const ML = aiLayerMatrix(L, P.ab);
  const local = (ops) => `q ${aiCM(ML)}\n${ops}\nQ`;
  if (L.type === 'image') {
    const parts = [];
    if (L.shadow?.on || L.glow?.on) { parts.push(await aiEffectOnly(P, L, { shadow: null, glow: null })); P.notes.add('photo shadows and glows'); }
    if (activeFX(L).length) P.notes.add('photo filters (applied to the photo)');
    // the photo at its own resolution (as cropped, filtered and erased), placed and turned like the layer
    let img = imageRender(L);
    const c = imgCrop(L);
    const needCrop = img === L.src && !!L.crop;
    const sw = needCrop ? c.w : img.width, sh = needCrop ? c.h : img.height;
    // its own pixels, but no more than it needs (an .ai: 4 per design pixel; a PDF: the ppi picked)
    const most = P.pdf ? P.pdf.photoScale : 4, biggest = P.pdf ? 12000 : 6000;
    const k = Math.min(1, biggest / Math.max(sw, sh), Math.max(most * L.w / sw, most * L.h / sh));
    if (needCrop || k < 0.999) {
      const t = newCanvas(Math.max(1, Math.round(sw * k)), Math.max(1, Math.round(sh * k)));
      const tx = t.getContext('2d'); tx.imageSmoothingQuality = 'high';
      if (needCrop) tx.drawImage(img, c.x, c.y, c.w, c.h, 0, 0, t.width, t.height); else tx.drawImage(img, 0, 0, t.width, t.height);
      img = t;
    }
    const opaque = !L.src?.__hasAlpha && !L.mask && !(L.fade && L.fade.type !== 'none');
    // a PDF at Best quality keeps every photo lossless; Smaller file (and an .ai) packs photos like JPEGs
    const name = await aiImage(P, img, { jpeg: opaque && (!P.pdf || P.pdf.small) });
    let body = aiDrawImage(name, -L.w / 2, -L.h / 2, L.w, L.h);
    if (L.frame) {
      let rule = 'nonzero';
      const ops = aiPathFromD(recordPath((r) => { rule = framePath(r, L.frame, L.w, L.h, L) || 'nonzero'; }));
      const clip = rule === 'evenodd' ? 'W*' : 'W';
      body = `q\n${ops}\n${clip} n\n${body}\nQ`;
      const b = L.frameBorder;
      if (b && b.width > 0) body += `\nq\n${ops}\n${clip} n ${aiRGB(b.color)} RG ${aiN(b.width * 2)} w 1 j\n${ops}\nS Q`;
    }
    parts.push(local(body));
    return parts.join('\n');
  }
  if (L.type === 'shape') {
    const plain = !activeFX(L).length && !(L.fade && L.fade.type !== 'none');
    if (!plain) { P.notes.add('shape filters and fades'); return aiRasterLayer(P, L); }
    const parts = [];
    if (L.shadow?.on || L.glow?.on) { parts.push(await aiEffectOnly(P, L, { shadow: null, glow: null })); P.notes.add('shape shadows and glows'); }
    const ops = aiPathFromD(recordPath((r) => shapePath(r, L)));
    parts.push(local(await aiPaintPath(P, ops, { fill: L.fill, stroke: L.stroke, strokeWidth: L.strokeWidth, cap: 'butt', join: 'round' }, { w: L.w, h: L.h, cx: 0, cy: 0 }, aiMul(Mfl, ML))));
    return parts.join('\n');
  }
  if (L.type === 'vector') {
    const MV = aiMul(ML, [L.w / L.vw, 0, 0, L.h / L.vh, -L.w / 2, -L.h / 2]);
    const box = { w: L.vw, h: L.vh, cx: L.vw / 2, cy: L.vh / 2 };
    const parts = [];
    for (const p of L.paths) {
      if (p.hidden) continue;
      parts.push(await aiPaintPath(P, aiPathOps(p.sub), { fill: p.fill && !p.noFill ? p.fill : null, stroke: p.stroke, strokeWidth: p.strokeWidth, cap: p.cap || 'round', join: p.join || 'round', dash: p.dash, rule: p.rule }, box, aiMul(Mfl, MV)));
    }
    return `q ${aiCM(MV)}\n${parts.join('\n')}\nQ`;
  }
  if (L.type === 'text') return aiTextLayer(P, FX, L, local);
  return '';
}

/* the whole artboard → an .ai file (Blob); `notes` lists what went in as pictures or outlines */
async function buildAI(ab, { textMode = 'editable', ppi = 'auto' } = {}) {
  // pictures (shadows, glows, photo filters) at the ppi picked, or about twice the design size
  const pick = ppi && ppi !== 'auto' ? clamp(+ppi, PPI_MIN, PPI_MAX) / abDPI(ab) : 0;
  Object.assign(AI_PICTURES, pick ? { base: pick, cap: 8000, most: Math.max(6, pick) } : { base: 2, cap: 5000, most: 6 });
  const W = new AIWriter();
  const catalog = W.reserve(), pages = W.reserve();
  const P = new AIPage(W, ab);
  P.textMode = textMode;
  const FX = new AIFonts(P);
  const flip = `1 0 0 -1 0 ${aiN(ab.h)} cm`;
  const blocks = [], ocgs = [];
  // each layer is a PDF layer, which Illustrator opens as its own named layer
  const layerMark = (name) => {
    const ref = W.add(`<< /Type /OCG /Name ${aiText(name)} >>`);
    ocgs.push(ref);
    return P.name('Properties', 'oc', ref);
  };
  RENDER_EXPORT.on = true;
  try {
    if (ab.background) blocks.push(`/OC /${layerMark('Background color')} BDC\nq ${flip} ${aiRGB(ab.background)} rg 0 0 ${aiN(ab.w)} ${aiN(ab.h)} re f Q\nEMC`);
    for (const L of App.layers) {
      if (L.ab !== ab.id || !L.visible) continue;
      let ops;
      try { ops = await aiLayerOps(P, FX, L); }
      catch (err) { console.warn('Illustrator export drew a layer as a picture:', L.name, err); ops = await aiRasterLayer(P, L, {}, Math.max(L.w, L.h) * 0.2); P.notes.add('a few layers'); }
      if (!ops) continue;
      const name = L.name || (L.type === 'text' ? textLayerName(L) : 'Layer');
      const alpha = clamp(L.opacity ?? 1, 0, 1), bm = AI_BLEND[L.blend];
      let content;
      if (alpha < 0.999 || bm) {
        // see-through or blended: the layer as one group, so its parts don't show through each other
        const form = await W.stream(`/Type /XObject /Subtype /Form /BBox [0 0 ${aiN(ab.w)} ${aiN(ab.h)}] /Group << /S /Transparency /CS /DeviceRGB >> /Resources RES`, `${flip}\n${ops}`);
        P.forms.push(form);
        content = `q /${P.gs({ ca: alpha, bm })} gs /${P.name('XObject', 'Fm', form)} Do Q`;
      } else content = `q ${flip}\n${ops}\nQ`;
      blocks.push(`/OC /${layerMark(name)} BDC\n${content}\nEMC`);
    }
    await FX.finish();
  } finally { RENDER_EXPORT.on = false; }
  // every part of the page shares one set of resources
  const res = W.add(P.resDict());
  for (const f of P.forms) W.objs[f].dict = W.objs[f].dict.replace('/Resources RES', `/Resources ${res} 0 R`);
  const content = await W.stream('', blocks.join('\n'));
  const page = W.add(`<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 ${aiN(ab.w)} ${aiN(ab.h)}] /TrimBox [0 0 ${aiN(ab.w)} ${aiN(ab.h)}] /Resources ${res} 0 R /Contents ${content} 0 R >>`);
  W.set(pages, `<< /Type /Pages /Kids [${page} 0 R] /Count 1 >>`);
  const refs = ocgs.map((r) => `${r} 0 R`).join(' ');
  W.set(catalog, `<< /Type /Catalog /Pages ${pages} 0 R${ocgs.length ? ` /OCProperties << /OCGs [${refs}] /D << /Order [${ocgs.slice().reverse().map((r) => `${r} 0 R`).join(' ')}] /ON [${refs}] >> >>` : ''} >>`);
  const d = new Date(), pad = (n) => String(n).padStart(2, '0');
  const title = (App.doc?.name || 'Design') + ((App.doc?.artboards?.length || 0) > 1 ? ' – ' + (ab.name || '') : '');
  const info = W.add(`<< /Title ${aiText(title)} /Creator (Oholio Design) /Producer (Oholio Design) /CreationDate (D:${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}) >>`);
  return { blob: new Blob([W.bytes(catalog, info)], { type: 'application/postscript' }), notes: [...P.notes] };
}
