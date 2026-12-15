/* Oholio Design — text shapes: real letter outlines from the font files (fontkit), warps like Illustrator's
   (Arc, Bulge, Flag, Fisheye…), text on a path, and Create outlines that keep the letters exactly as designed. */
'use strict';

/* ============ font outlines ============
   A family/weight/style's font files, parsed once. The desktop app reads bundled fonts (and Satoshi) from disk;
   fonts installed on the Mac come from the system font list. */
const TextOutlines = {
  epoch: 0,
  cache: new Map(),
  key(font, weight, italic) { return `${font}|${weight}|${italic ? 1 : 0}`; },
  /* ready font set for a layer, or null (and starts loading it) */
  get(L) {
    if (typeof window.fontkit === 'undefined') return null;
    const k = this.key(L.font, L.weight, L.italic);
    let e = this.cache.get(k);
    if (!e) { e = { state: 'loading', fonts: [], synthItalic: false }; this.cache.set(k, e); e.promise = this.load(L.font, L.weight, L.italic, e); }
    return e.state === 'ready' ? e : null;
  },
  async ready(L) {
    this.get(L);
    const e = this.cache.get(this.key(L.font, L.weight, L.italic));
    if (e?.promise) await e.promise;
    return e?.state === 'ready' ? e : null;
  },
  async load(font, weight, italic, e) {
    try {
      const files = await fontFilesFor(font, weight, italic);
      for (const f of files) {
        try {
          // open the file as it is (fontkit only accepts a name for collections and variable fonts), then pick
          // the face from a collection, or the weight from a variable font
          let ft = window.fontkit.create(f.data);
          if (ft && ft.fonts && !ft.glyphForCodePoint) ft = ft.fonts.find((x) => x.postscriptName === f.postscript) || ft.fonts[0];
          const variable = !!ft?.variationAxes?.wght;
          // asked for bold (600+) from a family without a bold face: the browser thickens the letters itself
          if (!variable && weight >= 600 && (ft?.['OS/2']?.usWeightClass || 400) < 600) e.synthBold = true;
          ft = fontInstance(ft, f.postscript, weight);
          if (ft && ft.glyphForCodePoint) e.fonts.push(ft);
          if (italic && !f.italic) e.synthItalic = true;
        } catch (err) { console.warn('Couldn’t read font file', f.name, err); }
      }
      e.state = e.fonts.length ? 'ready' : 'none';
    } catch (err) { console.warn('Letter outlines unavailable for', font, err); e.state = 'none'; }
    if (e.state === 'ready') {
      this.epoch++;
      // text that waits for outlines (warps) gets its real shape now
      if (Array.isArray(App.layers)) for (const L of App.layers) if (L.type === 'text' && L.font === font && textNeedsOutlines(L)) measureTextLayer(L);
      requestRender();
      // previews in the Text panel and the inspector's notes catch up
      clearTimeout(this._redraw);
      this._redraw = setTimeout(() => { if (UI.drawer === 'text') UI.refreshDrawer(); const S = selectedLayer?.(); if (S && S.type === 'text') UI.refreshProps(true); else UI.syncProps?.(); }, 120);
    } else if (e.state === 'none') {
      const S = typeof selectedLayer === 'function' ? selectedLayer() : null;
      if (S && S.type === 'text' && S.font === font) UI.refreshProps(true);
    }
  },
};
async function fontFilesFor(font, weight, italic) {
  // fonts installed on this computer
  if (fontInfo(font).local && window.queryLocalFonts) {
    const faces = (await window.queryLocalFonts()).filter((f) => f.family === font);
    if (faces.length) {
      const isIt = (f) => /italic|oblique/i.test(f.style);
      const pool = faces.filter((f) => isIt(f) === !!italic).length ? faces.filter((f) => isIt(f) === !!italic) : faces;
      // the same face the browser picks for this weight (CSS font matching), so outlines match the page
      const pickW = cssWeightPick(pool.map((f) => styleToWeight(f.style)), weight);
      const best = pool.find((f) => styleToWeight(f.style) === pickW) || pool[0];
      const data = new Uint8Array(await (await best.blob()).arrayBuffer());
      return [{ name: best.fullName, data, italic: isIt(best), postscript: best.postscriptName }];
    }
  }
  if (isNative() && typeof window.oholiNative.fontFiles === 'function') {
    return (await window.oholiNative.fontFiles({ family: font, weight, italic })).map((f) => ({ ...f, data: f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data) }));
  }
  // the web preview: the same open fonts from Google Fonts
  const fam = font.replace(/ /g, '+');
  const css = await (await fetch(`https://fonts.googleapis.com/css2?family=${fam}:ital,wght@${italic ? 1 : 0},${weight}&display=swap`)).text();
  const urls = [...css.matchAll(/\/\*\s*(latin(?:-ext)?)\s*\*\/[^}]*?url\(([^)]+)\)/g)].sort((a, b) => (a[1] === 'latin' ? -1 : 1) - (b[1] === 'latin' ? -1 : 1)).map((m) => m[2]);
  return Promise.all(urls.slice(0, 2).map(async (u) => ({ name: u, italic, data: new Uint8Array(await (await fetch(u)).arrayBuffer()) })));
}
/* A variable font (one file holding every weight): the instance for this weight, or the named one asked for. */
function fontInstance(ft, postscript, weight) {
  const axes = ft?.variationAxes;
  if (!axes || !Object.keys(axes).length || typeof ft.getVariation !== 'function') return ft;
  try {
    const named = ft.namedVariations || {};
    for (const [name, coords] of Object.entries(named)) {
      const ps = `${String(ft.familyName || '').replace(/\s+/g, '')}-${String(name).replace(/\s+/g, '')}`;
      if (postscript && (ps === postscript || name === postscript)) return ft.getVariation(coords);
    }
    if (axes.wght) return ft.getVariation({ wght: clamp(weight, axes.wght.min, axes.wght.max) });
  } catch (err) { console.warn('Variable font instance', err); }
  return ft;
}
function textNeedsOutlines(L) { return !!(L.warp && L.warp.type && L.warp.type !== 'none'); }

/* ============ letters → path data ============ */
const FAKE_ITALIC = 0.25;        // the slant (about 14°) Chromium uses when a font has no italic
/* how much Chromium thickens letters for a bold its font doesn't have: an outline this wide (in the text's own
   units) drawn with the letters, 1/24 of the size for small text down to 1/32 from 36 px up */
function fakeBoldWidth(size) {
  const t = clamp((size - 9) / (36 - 9), 0, 1);
  return size * (1 / 24 + (1 / 32 - 1 / 24) * t);
}
function fontForChar(F, cp) { return F.fonts.find((f) => f.hasGlyphForCodePoint(cp)) || F.fonts[0]; }
/* lay out a string with the fonts (kerning and ligatures, like the browser), split into runs by which file has the letter */
function outlineRun(F, str, size, track) {
  const out = [];
  let pen = 0;
  const chars = Array.from(str);
  let i = 0;
  const noLig = Math.abs(track) > 0.001;
  while (i < chars.length) {
    const f = fontForChar(F, chars[i].codePointAt(0));
    let j = i + 1;
    while (j < chars.length && fontForChar(F, chars[j].codePointAt(0)) === f) j++;
    const run = f.layout(chars.slice(i, j).join(''), noLig ? { liga: false, clig: false, dlig: false, calt: false } : undefined);
    const k = size / f.unitsPerEm;
    run.glyphs.forEach((g, n) => {
      const p = run.positions[n];
      out.push({ font: f, glyph: g, x: pen + p.xOffset * k, y: -p.yOffset * k, k });
      pen += p.xAdvance * k + track * Math.max(1, (g.codePoints || []).length || 1);
    });
    i = j;
  }
  return { glyphs: out, width: Math.max(0, pen - track) };
}
/* one glyph's outline as path data, placed by tf(x, y) (font units, y up → layer space) */
function glyphD(glyph, tf) {
  const cmds = glyph.path?.commands || [];
  if (!cmds.length) return '';
  const d = [];
  const P = (x, y) => { const [X, Y] = tf(x, y); return `${fmt(X)} ${fmt(Y)}`; };
  for (const c of cmds) {
    const a = c.args;
    switch (c.command) {
      case 'moveTo': d.push('M' + P(a[0], a[1])); break;
      case 'lineTo': d.push('L' + P(a[0], a[1])); break;
      case 'quadraticCurveTo': d.push('Q' + P(a[0], a[1]) + ' ' + P(a[2], a[3])); break;
      case 'bezierCurveTo': d.push('C' + P(a[0], a[1]) + ' ' + P(a[2], a[3]) + ' ' + P(a[4], a[5])); break;
      case 'closePath': d.push('Z'); break;
    }
  }
  return d.join(' ');
}
/* the layer's letters as editable subpaths in layer space (centered on the box), before any warp */
function textOutlineSubs(L, lay, F) {
  const parts = [];
  const skew = F.synthItalic ? FAKE_ITALIC : 0;
  const place = (g, ox, oy, rot = 0) => {
    const c = Math.cos(rot), s = Math.sin(rot);
    parts.push(glyphD(g.glyph, (x, y) => {
      const lx = g.x + (x + y * skew) * g.k, ly = g.y - y * g.k;
      return [ox + lx * c - ly * s, oy + lx * s + ly * c];
    }));
  };
  if (lay.glyphs) {
    // curved or path text: each letter sits centered on its spot, turned to follow the line
    for (const G of lay.glyphs) {
      const r = outlineRun(F, G.ch, L.size, 0);
      for (const g of r.glyphs) place({ ...g, x: g.x - r.width / 2 }, G.x, G.y, G.rot);
    }
  } else {
    const track = trackingPx(L);
    const left = -L.w / 2;
    for (const ln of lay.lines) {
      const y0 = lineBaseline(L, lay, ln);
      for (const seg of ln.segs || []) {
        if (!seg.t) continue;
        const r = outlineRun(F, seg.t, L.size, track);
        for (const g of r.glyphs) place(g, left + seg.x, y0);
      }
      const m = ln.marker;
      if (m && m.kind === 'text') { const r = outlineRun(F, m.text, L.size, 0); for (const g of r.glyphs) place(g, left + m.x, y0); }
      else if (m) parts.push(bulletPathD(m.shape, left + m.x, y0, L.size));
      for (const [x, y, w, h] of textDecorations(L, lay, ln)) parts.push(`M${fmt(x)} ${fmt(y)}H${fmt(x + w)}V${fmt(y + h)}H${fmt(x)}Z`);
    }
  }
  return parsePathD(parts.join(' '));
}

/* ============ warps (Effect › Shape), modeled on Illustrator's Warp styles ============ */
const WARPS = [
  ['arc', 'Arc'], ['arcLower', 'Arc Lower'], ['arcUpper', 'Arc Upper'], ['arch', 'Arch'], ['bulge', 'Bulge'],
  ['shellLower', 'Shell Lower'], ['shellUpper', 'Shell Upper'], ['flag', 'Flag'], ['wave', 'Wave'], ['fish', 'Fish'],
  ['rise', 'Rise'], ['fisheye', 'Fisheye'], ['inflate', 'Inflate'], ['squeeze', 'Squeeze'], ['twist', 'Twist'],
];
const WARP_DEFAULTS = { type: 'none', bend: 50, h: 0, v: 0 };
function warpFn(w, W, H) {
  const b = clamp((w.bend ?? 50) / 100, -1, 1), hd = clamp((w.h || 0) / 100, -1, 1), vd = clamp((w.v || 0) / 100, -1, 1);
  W = Math.max(W, 1e-3); H = Math.max(H, 1e-3);
  const sq = (t) => t * t;
  const style = {
    arc: (X, Y) => {
      const A = b * Math.PI * 0.9;
      if (Math.abs(A) < 1e-4) return [X, Y];
      const R0 = (2 * W) / A, th = X / R0, r = R0 - Y;
      return [r * Math.sin(th), R0 - r * Math.cos(th)];
    },
    arcLower: (X, Y, u, v) => [X, Y + b * H * (1 - u * u) * (v + 1) / 2],
    arcUpper: (X, Y, u, v) => [X, Y - b * H * (1 - u * u) * (1 - v) / 2],
    arch: (X, Y, u) => [X, Y - b * H * (1 - u * u)],
    bulge: (X, Y, u, v) => [X, Y + b * H * (1 - u * u) * v],
    shellLower: (X, Y, u, v) => { const t = sq((v + 1) / 2); return [X * (1 + 0.3 * b * t), Y + b * H * 1.2 * (1 - u * u) * t]; },
    shellUpper: (X, Y, u, v) => { const t = sq((1 - v) / 2); return [X * (1 + 0.3 * b * t), Y - b * H * 1.2 * (1 - u * u) * t]; },
    flag: (X, Y, u) => [X, Y + b * H * 1.0 * Math.sin(Math.PI * u)],
    wave: (X, Y, u, v) => [X, Y + b * H * 0.9 * Math.sin(Math.PI * u) * (1 - 0.6 * v)],
    fish: (X, Y, u) => { const t = (u + 1) / 2; return [X, Y * (1 + b * (0.75 * Math.sin(Math.PI * t) - 0.35 * t * t * t))]; },
    rise: (X, Y, u) => [X, Y - b * H * 1.2 * Math.sin((Math.PI * u) / 2)],
    fisheye: (X, Y, u) => [W * (u + b * 0.22 * Math.sin(Math.PI * u)), Y * (1 + b * 0.65 * (1 - u * u))],
    inflate: (X, Y, u, v) => [X * (1 + b * 0.25 * (1 - v * v)) + W * b * 0.12 * Math.sin(Math.PI * u), Y * (1 + b * 0.45 * (1 - u * u))],
    squeeze: (X, Y, u, v) => [X * (1 + b * 0.2 * (1 - v * v)), Y * (1 - b * 0.5 * (1 - u * u))],
    twist: (X, Y, u, v) => {
      const r = Math.min(1, Math.hypot(u, v) / Math.SQRT2), a = b * 1.2 * (1 - r);
      const c = Math.cos(a), s = Math.sin(a);
      return [(u * c - v * s) * W, (u * s + v * c) * H];
    },
  }[w.type];
  return (x, y) => {
    // distortion first (a gentle perspective), then the style
    let X = x, Y = y;
    if (hd) Y *= 1 + hd * (x / W) * 0.6;
    if (vd) X *= 1 + vd * (y / H) * 0.6;
    return style ? style(X, Y, X / W, Y / H) : [X, Y];
  };
}
/* cut every segment into short cubic pieces so straight edges can bend smoothly (the shape itself doesn't change) */
function subdivideSubs(subs, step) {
  const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  for (const s of subs) {
    const n = s.nodes;
    if (n.length < 2) continue;
    const out = [{ ...n[0] }];
    const segs = n.length - 1 + (s.closed ? 1 : 0);
    for (let i = 0; i < segs; i++) {
      const A = n[i], B = n[(i + 1) % n.length];
      const p0 = [A.x, A.y], p3 = [B.x, B.y];
      let p1 = [A.ox, A.oy], p2 = [B.ix, B.iy];
      if (isLine(A, B)) { p1 = lerp2(p0, p3, 1 / 3); p2 = lerp2(p0, p3, 2 / 3); }
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) + Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) + Math.hypot(p3[0] - p2[0], p3[1] - p2[1]);
      const k = Math.max(1, Math.min(24, Math.ceil(len / step)));
      let q0 = p0, q1 = p1, q2 = p2;
      for (let j = k; j >= 1; j--) {
        // split off the first 1/j of what's left (de Casteljau)
        const t = 1 / j;
        const a1 = lerp2(q0, q1, t), b1 = lerp2(q1, q2, t), c1 = lerp2(q2, p3, t);
        const a2 = lerp2(a1, b1, t), b2 = lerp2(b1, c1, t), m = lerp2(a2, b2, t);
        const last = out[out.length - 1];
        last.ox = a1[0]; last.oy = a1[1];
        if (j === 1) {
          if (s.closed && i === segs - 1) { out[0].ix = q2[0]; out[0].iy = q2[1]; }
          else out.push({ x: p3[0], y: p3[1], ix: q2[0], iy: q2[1], ox: p3[0], oy: p3[1] });
        } else {
          out.push({ x: m[0], y: m[1], ix: a2[0], iy: a2[1], ox: m[0], oy: m[1] });
          q0 = m; q1 = b2; q2 = c1;
        }
      }
    }
    if (!s.closed) { const e = out[out.length - 1]; e.ox = e.x; e.oy = e.y; }
    s.nodes = out;
  }
  return subs;
}
function warpSubs(subs, warp, W, H, size) {
  subdivideSubs(subs, Math.max(2, Math.min(size * 0.14, (W + H) / 24)));
  const f = warpFn(warp, W, H);
  mapNodes(subs, (x, y) => f(x, y));
  return subs;
}

/* ============ text on a path ============ */
const PATH_SHAPES = [['circle', 'Circle'], ['circleBottom', 'Circle, bottom'], ['wave', 'Wave'], ['arcUp', 'Rainbow'], ['custom', 'My path']];
const PATH_DEFAULTS = { shape: 'none', size: 60, offset: 0, flip: false, pts: null, closed: false };
/* points along the path, in path space; the text runs left to right along them */
function pathPolyline(P, T, size) {
  const pts = [];
  const k = clamp((P.size ?? 60) / 100, 0.05, 1);
  if (P.shape === 'circle' || P.shape === 'circleBottom') {
    const R = Math.max(size * 0.8, T / (2 * Math.PI * k));
    const N = 240, bottom = P.shape === 'circleBottom';
    const span = T / R, off = ((P.offset || 0) * 1.8 * Math.PI) / 180;
    // clockwise from the top, or counter-clockwise along the bottom so the letters read left to right
    const a0 = bottom ? Math.PI / 2 + span / 2 + off : -Math.PI / 2 - span / 2 + off;
    for (let i = 0; i <= N; i++) { const a = a0 + (bottom ? -1 : 1) * (i / N) * Math.PI * 2; pts.push([Math.cos(a) * R, Math.sin(a) * R]); }
    return { pts, closed: true, start: 0 };
  }
  if (P.shape === 'wave') {
    const A = T * 0.12 * k, lam = T / 1.25, x0 = -T * 0.6, x1 = T * 0.6, N = 160;
    const ph = ((P.offset || 0) * 1.8 * Math.PI) / 180;
    for (let i = 0; i <= N; i++) { const x = x0 + (x1 - x0) * (i / N); pts.push([x, -A * Math.sin((2 * Math.PI * x) / lam + ph)]); }
    return { pts, closed: false, start: 'center' };
  }
  if (P.shape === 'arcUp') {
    // a half-circle rainbow; size sets how much of it the words fill
    const R = Math.max(size, T / (Math.PI * (0.25 + 0.75 * k))), N = 160;
    for (let i = 0; i <= N; i++) { const a = Math.PI + (i / N) * Math.PI; pts.push([Math.cos(a) * R, Math.sin(a) * R]); }
    return { pts, closed: false, start: 'pos' };
  }
  if (P.shape === 'custom' && Array.isArray(P.pts) && P.pts.length > 1) return { pts: P.pts, closed: !!P.closed, start: 'pos' };
  return null;
}
/* place each letter (its baseline center) along the path */
function pathTextPlace(L, chars, advs) {
  const P = L.pathText;
  const T = Math.max(1, advs.reduce((a, b) => a + b, 0));
  const poly = pathPolyline(P, T, L.size);
  if (!poly) return null;
  // Flip runs the letters the other way round, on the other side of the path
  const pts = P.flip ? poly.pts.slice().reverse() : poly.pts;
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = cum[cum.length - 1] || 1;
  let s0 = 0;
  if (poly.start === 'center') s0 = (len - T) / 2;
  else if (poly.start === 'pos') s0 = ((clamp(P.offset || 0, -100, 100) + 100) / 200) * (len - T);
  if (P.flip) s0 = len - s0 - T;
  const at = (s) => {
    if (poly.closed) s = ((s % len) + len) % len;
    if (s <= 0) { const [a, b] = [pts[0], pts[1]]; const t = Math.atan2(b[1] - a[1], b[0] - a[0]); return [a[0] + Math.cos(t) * s, a[1] + Math.sin(t) * s, t]; }
    if (s >= len) { const [a, b] = [pts[pts.length - 2], pts[pts.length - 1]]; const t = Math.atan2(b[1] - a[1], b[0] - a[0]); return [b[0] + Math.cos(t) * (s - len), b[1] + Math.sin(t) * (s - len), t]; }
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const a = pts[lo], b = pts[hi], f = (s - cum[lo]) / ((cum[hi] - cum[lo]) || 1);
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, Math.atan2(b[1] - a[1], b[0] - a[0])];
  };
  let s = s0;
  const glyphs = chars.map((ch, i) => {
    const [x, y, rot] = at(s + advs[i] / 2);
    s += advs[i];
    return { ch, x, y, rot, adv: advs[i] };
  });
  return { glyphs, guide: pts, closed: poly.closed };
}

/* ============ hook from measureTextLayer: warp the letters once their outlines are loaded ============ */
function textShapeLayout(L, lay) {
  lay.warped = null;
  if (!textNeedsOutlines(L)) return;
  const F = TextOutlines.get(L);
  if (!F) return;
  let subs;
  try { subs = textOutlineSubs(L, lay, F); } catch (err) { console.warn(err); return; }
  if (!subs.length) return;
  const W = L.w / 2, H = L.h / 2;
  warpSubs(subs, L.warp, W, H, L.size);
  const b = subBounds(subs);
  const mx = b.x + b.w / 2, my = b.y + b.h / 2;
  shiftNodes(subs, -mx, -my);
  if (lay.guide) { lay.guide = lay.guide.map(([x, y]) => [x - mx, y - my]); lay.pathShift = [(lay.pathShift?.[0] || 0) + mx, (lay.pathShift?.[1] || 0) + my]; }
  lay.warped = { subs, path: new Path2D(subToD(subs)) };
  L.w = Math.max(8, b.w); L.h = Math.max(8, b.h);
}

/* ============ Create outlines ============ */
async function createTextOutlines(L) {
  const F = await TextOutlines.ready(L);
  if (!F) return null;
  const lay = textLayout(L);
  let subs;
  if (lay.warped) subs = JSON.parse(JSON.stringify(lay.warped.subs));
  else subs = textOutlineSubs(L, lay, F);
  if (!subs.length) return null;
  // fewer points where the shape allows it (well under a pixel of difference), the corners untouched
  tidySubs(subs, Math.max(0.03, L.size * 0.0006));
  const e = L.effect || { type: 'none' }, k = L.size / 100;
  const solid = (c) => ({ type: 'solid', color: c, color2: c, angle: 90 });
  const paths = [];
  if (e.type === 'outline') paths.push(makePath(JSON.parse(JSON.stringify(subs)), { fill: null, stroke: e.color, strokeWidth: e.thickness * k * 2, join: 'round', name: 'Outline' }));
  if (e.type === 'hollow') paths.push(makePath(subs, { fill: null, stroke: L.color, strokeWidth: Math.max(0.5, e.thickness * k), join: 'round' }));
  else paths.push(makePath(subs, { fill: solid(L.color), join: 'round' }));
  // vector space = layer space shifted to the top-left of the box
  for (const p of paths) shiftNodes(p.sub, L.w / 2, L.h / 2);
  const V = makeVectorLayer({ paths, vw: L.w, vh: L.h, w: L.w, h: L.h, cx: L.cx, cy: L.cy, name: L.name });
  Object.assign(V, { rot: L.rot, flipX: L.flipX, flipY: L.flipY, opacity: L.opacity, blend: L.blend, visible: L.visible, ab: L.ab, group: L.group, id: L.id });
  normalizeVector(V);
  App.layers[layerIndex(L.id)] = V;
  return V;
}
