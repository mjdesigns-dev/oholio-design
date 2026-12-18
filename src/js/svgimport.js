/* Oholio Design — SVG files come in as vectors you can edit, not as a picture.
   Every shape keeps its fill and outline, so their colors can be changed (Colors in the panel); gradients stay
   gradients; text becomes real text; pictures inside it become picture layers. What has no editable form here
   (blurs and shadows from filters, masks, patterns, clipping that cuts something) comes in as a picture, in place.
   The file is made safe first: nothing in it can run, and nothing is fetched from outside. It's then laid out by
   the browser in a hidden, sealed-off spot, so its styles, classes and units resolve exactly as any browser shows
   them, and read from there. */
'use strict';

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
const SVG_UNIT_PX = { '': 1, px: 1, pt: 96 / 72, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6, em: 16, ex: 8 };
const SVG_SKIP = new Set(['defs', 'clipPath', 'mask', 'linearGradient', 'radialGradient', 'pattern', 'filter', 'symbol', 'marker', 'style', 'title', 'desc', 'metadata', 'font', 'font-face', 'glyph', 'missing-glyph', 'cursor', 'view', 'script']);
const SVG_SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);

function looksLikeSVG(name, blob) {
  return /\.svg$/i.test(name || '') || blob?.type === 'image/svg+xml';
}
/* pasted text that is an SVG drawing (Figma's and Illustrator's "Copy as SVG") */
function looksLikeSVGText(t) {
  return typeof t === 'string' && t.length < 64 * 1024 * 1024 && /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(t) && /<\/svg>\s*$/i.test(t);
}
function svgLen(v) {
  const m = String(v ?? '').trim().match(/^([+-]?[\d.]+(?:e[+-]?\d+)?)\s*([a-z]*)$/i);
  if (!m) return null;
  const n = parseFloat(m[1]), k = SVG_UNIT_PX[m[2].toLowerCase()];
  return n > 0 && k ? n * k : null;
}

/* ---------- 1. made safe ---------- */
function svgSanitize(text) {
  let doc = new DOMParser().parseFromString(String(text || ''), 'image/svg+xml');
  let root = doc.documentElement;
  if (!root || root.localName !== 'svg' || doc.getElementsByTagName('parsererror').length) return null;
  // written by hand without its xmlns="…": read as the SVG it plainly is
  if (root.namespaceURI !== SVG_NS) {
    doc = new DOMParser().parseFromString(String(text).replace(/<svg(?=[\s>])/, `<svg xmlns="${SVG_NS}"`), 'image/svg+xml');
    root = doc.documentElement;
    if (!root || root.namespaceURI !== SVG_NS || doc.getElementsByTagName('parsererror').length) return null;
  }
  const banned = new Set(['script', 'foreignObject', 'iframe', 'embed', 'object', 'audio', 'video', 'canvas', 'animate', 'animateTransform', 'animateMotion', 'animateColor', 'set', 'discard', 'handler', 'listener', 'a']);
  const outside = /url\(\s*['"]?\s*(?!#|data:image\/)[^)]*\)/gi;
  for (const n of [root, ...root.getElementsByTagName('*')]) {
    if (n !== root && banned.has(n.localName)) {
      // a link keeps what it shows; everything else on the list goes
      if (n.localName === 'a') { const g = doc.createElementNS(SVG_NS, 'g'); for (const a of [...n.attributes]) if (!/href$/i.test(a.name)) g.setAttribute(a.name, a.value); while (n.firstChild) g.append(n.firstChild); n.replaceWith(g); }
      else n.remove();
      continue;
    }
    for (const a of [...n.attributes]) {
      const k = a.name.toLowerCase(), v = a.value.trim();
      if (k.startsWith('on')) n.removeAttribute(a.name);
      else if (a.localName === 'href' && !(v.startsWith('#') || /^data:image\/(png|jpe?g|gif|webp|avif|bmp)[;,]/i.test(v))) n.removeAttribute(a.name);
      else if (/url\(/i.test(v)) n.setAttribute(a.name, v.replace(outside, 'none'));
    }
    if (n.localName === 'style') n.textContent = n.textContent.replace(/@import[^;]*;?/gi, '').replace(/@font-face\s*{[^}]*}/gi, '').replace(outside, 'none');
  }
  return root;
}

/* ---------- 2. <use> → copies of what it points to ---------- */
function svgExpandUses(root) {
  const doc = root.ownerDocument;
  for (let pass = 0; pass < 6; pass++) {
    const uses = [...root.getElementsByTagName('use')];
    // a drawing that copies copies of copies stops growing at some point (it could otherwise never end)
    if (!uses.length || root.getElementsByTagName('*').length > 60000) break;
    const ids = new Map();
    for (const e of root.getElementsByTagName('*')) { const i = e.getAttribute('id'); if (i && !ids.has(i)) ids.set(i, e); }
    const byId = (id) => ids.get(id) || null;
    for (const u of uses) {
      if (!u.isConnected && !root.contains(u)) continue;
      const ref = (u.getAttribute('href') || u.getAttributeNS(XLINK_NS, 'href') || '').trim();
      const target = ref.startsWith('#') ? byId(ref.slice(1)) : null;
      const g = doc.createElementNS(SVG_NS, 'g');
      for (const a of [...u.attributes]) if (!['href', 'xlink:href', 'x', 'y', 'width', 'height', 'transform', 'id'].includes(a.name)) g.setAttribute(a.name, a.value);
      const x = parseFloat(u.getAttribute('x')) || 0, y = parseFloat(u.getAttribute('y')) || 0;
      let tr = `${u.getAttribute('transform') || ''} translate(${x} ${y})`;
      if (target && !target.contains(u)) {
        let copy;
        if (target.localName === 'symbol' || target.localName === 'svg') {
          copy = doc.createElementNS(SVG_NS, 'g');
          for (const a of [...target.attributes]) if (!['id', 'viewBox', 'width', 'height', 'x', 'y', 'preserveAspectRatio'].includes(a.name)) copy.setAttribute(a.name, a.value);
          for (const c of target.childNodes) copy.append(c.cloneNode(true));
          const vb = (target.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
          const w = parseFloat(u.getAttribute('width')), h = parseFloat(u.getAttribute('height'));
          if (vb.length === 4 && vb[2] > 0 && vb[3] > 0 && w > 0 && h > 0) {
            const s = Math.min(w / vb[2], h / vb[3]);
            tr += ` translate(${(w - vb[2] * s) / 2} ${(h - vb[3] * s) / 2}) scale(${s}) translate(${-vb[0]} ${-vb[1]})`;
          }
        } else { copy = target.cloneNode(true); copy.removeAttribute('id'); }
        g.append(copy);
      }
      // inside a clip, only shapes count (a group there would clip everything away): the shape itself, moved
      const inClip = !!u.closest?.('clipPath');
      const only = g.firstChild;
      if (inClip && only && only.nodeType === 1 && g.childNodes.length === 1 && SVG_SHAPES.has(only.localName) || inClip && only?.localName === 'text') {
        for (const a of [...g.attributes]) if (!only.hasAttribute(a.name)) only.setAttribute(a.name, a.value);
        only.setAttribute('transform', `${tr} ${only.getAttribute('transform') || ''}`.trim());
        u.replaceWith(only);
        continue;
      }
      g.setAttribute('transform', tr.trim());
      u.replaceWith(g);
    }
  }
}

/* ---------- 3. laid out, sealed off ---------- */
function svgMount(root) {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  // all:initial — the drawing inherits nothing from the app (its text color, fonts), just as when it's opened anywhere
  host.style.cssText = 'all:initial;display:block;position:fixed;left:0;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;z-index:-1;contain:strict;';
  const shadow = host.attachShadow({ mode: 'closed' });
  const svg = document.importNode(root, true);
  shadow.append(svg);
  document.body.append(host);
  return { host, shadow, svg, done: () => host.remove() };
}
/* the drawing's own size, in CSS pixels, and its viewBox */
function svgSize(svg) {
  const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  const hasVB = vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0;
  let w = svgLen(svg.getAttribute('width')), h = svgLen(svg.getAttribute('height'));
  if (hasVB) {
    if (!w && !h) { w = vb[2]; h = vb[3]; }
    else if (!w) w = h * vb[2] / vb[3];
    else if (!h) h = w * vb[3] / vb[2];
  }
  return { w: w || 300, h: h || 150, vb: hasVB ? vb : null };
}

/* ---------- small helpers ---------- */
const svgMul = (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3], A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];
const svgApply = (M, x, y) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]];
const svgDet = (M) => Math.sqrt(Math.abs(M[0] * M[3] - M[1] * M[2])) || 0;
function svgParseColor(v) {
  const s = String(v || '').trim();
  if (!s || s === 'none' || s === 'transparent') return null;
  const m = s.match(/rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+%?))?\s*\)/i);
  if (m) { let a = m[4] == null ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]); return { hex: rgbToHex(Math.round(+m[1]), Math.round(+m[2]), Math.round(+m[3])), a: clamp(a, 0, 1) }; }
  if (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(s)) return { hex: cssColorToHex(s), a: 1 };
  // any other CSS color (named, hsl, oklch, color(display-p3 …)): drawn once and read back
  if (!(window.CSS && CSS.supports('color', s))) return null;
  const x = svgParseColor.ctx || (svgParseColor.ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true }));
  x.clearRect(0, 0, 1, 1); x.fillStyle = s; x.fillRect(0, 0, 1, 1);
  const d = x.getImageData(0, 0, 1, 1).data;
  return d[3] ? { hex: rgbToHex(d[0], d[1], d[2]), a: d[3] / 255 } : null;
}
const svgUrlId = (v) => { const m = String(v || '').match(/url\(\s*["']?[^#)"']*#([^)"']+)["']?\s*\)/); return m ? decodeURIComponent(m[1]) : null; };
function svgFind(shadow, id) { try { return shadow.getElementById(id); } catch (_) { return null; } }

/* the element's geometry as path data, in its own space */
function svgShapeD(e) {
  const A = (k) => {
    try { const v = e[k]?.baseVal?.value; if (Number.isFinite(v)) return v; } catch (_) { /* not one of its lengths */ }
    return parseFloat(e.getAttribute(k)) || 0;
  };
  switch (e.localName) {
    case 'path': {
      const d = e.getAttribute('d');
      if (d) return d;
      const cd = getComputedStyle(e).d;   // a path drawn by CSS
      const m = cd && cd.match(/path\(\s*["'](.*)["']\s*\)/);
      return m ? m[1] : null;
    }
    case 'rect': {
      const w = A('width'), h = A('height');
      if (!(w > 0 && h > 0)) return null;
      let rx = e.hasAttribute('rx') ? A('rx') : A('ry'), ry = e.hasAttribute('ry') ? A('ry') : rx;
      rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
      const x = A('x'), y = A('y');
      if (!rx && !ry) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
      return `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`;
    }
    case 'circle': { const r = A('r'); if (!(r > 0)) return null; const cx = A('cx'), cy = A('cy'); return `M${cx - r} ${cy}A${r} ${r} 0 1 0 ${cx + r} ${cy}A${r} ${r} 0 1 0 ${cx - r} ${cy}Z`; }
    case 'ellipse': { const rx = A('rx'), ry = A('ry'); if (!(rx > 0 && ry > 0)) return null; const cx = A('cx'), cy = A('cy'); return `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`; }
    case 'line': return `M${A('x1')} ${A('y1')}L${A('x2')} ${A('y2')}`;
    case 'polyline': case 'polygon': {
      const n = (e.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);
      if (n.length < 4) return null;
      let d = `M${n[0]} ${n[1]}`;
      for (let i = 2; i + 1 < n.length; i += 2) d += `L${n[i]} ${n[i + 1]}`;
      return e.localName === 'polygon' ? d + 'Z' : d;
    }
  }
  return null;
}

/* ---------- gradients ---------- */
function svgGradAttr(shadow, g, name) {
  for (let i = 0, e = g; e && i < 10; i++) {
    if (e.hasAttribute(name)) return e.getAttribute(name);
    const ref = e.getAttribute('href') || e.getAttributeNS(XLINK_NS, 'href');
    e = ref && ref.startsWith('#') ? svgFind(shadow, ref.slice(1)) : null;
  }
  return null;
}
function svgGradStops(shadow, g, alphaK = 1) {
  let e = g;
  for (let i = 0; e && i < 10; i++) {
    const stops = [...e.children].filter((s) => s.localName === 'stop');
    if (stops.length) {
      let last = 0;
      const out = stops.map((s) => {
        const cs = getComputedStyle(s);
        const o = String(s.getAttribute('offset') || '0').trim();
        let at = o.endsWith('%') ? parseFloat(o) / 100 : parseFloat(o);
        at = clamp(Number.isFinite(at) ? at : 0, 0, 1);
        if (at < last) at = last;
        last = at;
        const col = svgParseColor(cs.stopColor) || { hex: '#000000', a: 1 };
        const op = parseFloat(cs.stopOpacity);
        return { at, color: col.hex, alpha: clamp(col.a * (Number.isFinite(op) ? op : 1) * alphaK, 0, 1) };
      });
      return out.length === 1 ? [out[0], { ...out[0], at: 1 }] : out;
    }
    const ref = e.getAttribute('href') || e.getAttributeNS(XLINK_NS, 'href');
    e = ref && ref.startsWith('#') ? svgFind(shadow, ref.slice(1)) : null;
  }
  return null;
}
/* a gradient, worked out in the drawing's own space (the vector layer's box isn't known until its paths are) */
function svgGradient(ctx, g, M, ownBox, alphaK) {
  const { shadow, vw, vh } = ctx;
  const stops = svgGradStops(shadow, g, alphaK);
  if (!stops) return null;
  const bbox = (svgGradAttr(shadow, g, 'gradientUnits') || 'objectBoundingBox') === 'objectBoundingBox';
  if (bbox && !(ownBox.w > 0 && ownBox.h > 0)) return null;
  const num = (name, def, size) => {
    const v = svgGradAttr(shadow, g, name);
    if (v == null) return def;
    const s = String(v).trim();
    if (s.endsWith('%')) return (parseFloat(s) / 100) * (bbox ? 1 : size);
    const n = svgLen(s) ?? parseFloat(s);
    return Number.isFinite(n) ? n : def;
  };
  const gt = parseTransformAttr(svgGradAttr(shadow, g, 'gradientTransform'));
  const spread = String(svgGradAttr(shadow, g, 'spreadMethod') || 'pad').trim();
  const B = bbox ? [ownBox.w, 0, 0, ownBox.h, ownBox.x, ownBox.y] : [1, 0, 0, 1, 0, 0];
  const T = svgMul(svgMul(M, B), gt);
  if (g.localName === 'linearGradient') {
    const P1 = [num('x1', 0, vw), num('y1', 0, vh)], P2 = [num('x2', bbox ? 1 : vw, vw), num('y2', 0, vh)];
    // the gradient's lines of equal color stay parallel under T, but not square to its vector when T stretches
    // unevenly (a gradient across a wide box): its direction is the one square to those lines
    const Dx = P2[0] - P1[0], Dy = P2[1] - P1[1], D2 = Dx * Dx + Dy * Dy;
    const det = T[0] * T[3] - T[1] * T[2];
    const p1 = svgApply(T, P1[0], P1[1]);
    if (!(D2 > 1e-12) || Math.abs(det) < 1e-12) return { kind: 'linear', p1, p2: p1, stops, spread };
    const gx = (T[3] * Dx - T[1] * Dy) / det / D2, gy = (-T[2] * Dx + T[0] * Dy) / det / D2;
    const g2 = gx * gx + gy * gy;
    return { kind: 'linear', p1, p2: [p1[0] + gx / g2, p1[1] + gy / g2], stops, spread };
  }
  const cx = num('cx', bbox ? 0.5 : vw / 2, vw), cy = num('cy', bbox ? 0.5 : vh / 2, vh), r = num('r', bbox ? 0.5 : Math.hypot(vw, vh) / Math.SQRT2 / 2, Math.hypot(vw, vh) / Math.SQRT2);
  // stretched unevenly it's an oval (a soft shadow, a glow): A and r0 let it be drawn as one (see svgOvalLayer)
  const sA = Math.hypot(T[0], T[1]), sB = Math.hypot(T[2], T[3]), skew = Math.abs(T[0] * T[2] + T[1] * T[3]) / Math.max(1e-9, sA * sB);
  return { kind: 'radial', c: svgApply(T, cx, cy), r: r * svgDet(T), oval: Math.abs(sA - sB) > 0.08 * Math.max(sA, sB) || skew > 0.08, A: [T[0], T[1], T[2], T[3]], r0: r, stops, spread };
}
/* that gradient as a fill of a vector layer whose box is box (gradients there span the whole layer) */
/* the gradient's color at t (0 at its start, 1 at its end), past the ends as its spreadMethod says */
function svgGradAt(G, t) {
  if (G.spread === 'reflect') { t = Math.abs(t) % 2; if (t > 1) t = 2 - t; }
  else if (G.spread === 'repeat') t -= Math.floor(t);
  const s = G.stops;
  if (t <= s[0].at) return { color: s[0].color, alpha: s[0].alpha };
  for (let i = 1; i < s.length; i++) if (t <= s[i].at) { const k = (t - s[i - 1].at) / Math.max(1e-9, s[i].at - s[i - 1].at); return { color: mixHex(s[i - 1].color, s[i].color, k), alpha: s[i - 1].alpha + (s[i].alpha - s[i - 1].alpha) * k }; }
  const l = s[s.length - 1];
  return { color: l.color, alpha: l.alpha };
}
/* stops across a layer's gradient (u from 0 to 1) that is the SVG's from t = a to t = a + b; a gradient that
   repeats or mirrors past its ends gets every turn written out (canvas gradients only stretch their end colors) */
function svgStopsFor(G, a, b) {
  const us = [0, 1];
  const add = (u) => { if (u > 0 && u < 1) us.push(u); };
  if (G.spread === 'reflect' || G.spread === 'repeat') {
    const t0 = Math.min(a, a + b), t1 = Math.max(a, a + b);
    const n0 = Math.floor(t0), n1 = Math.ceil(t1);
    if (n1 - n0 > 24) for (let i = 1; i < 96; i++) us.push(i / 96);
    else for (let n = n0; n <= n1; n++) {
      for (const st of G.stops) add(((G.spread === 'reflect' && Math.abs(n % 2) === 1 ? n + 1 - st.at : n + st.at) - a) / b);
      // a repeat jumps from its last color back to its first
      if (G.spread === 'repeat') { add((n - a) / b - 1e-5); add((n - a) / b + 1e-5); }
    }
  } else for (const st of G.stops) add((st.at - a) / b);
  const r = (n) => Math.round(n * 1e5) / 1e5;
  return [...new Set(us.map(r))].sort((x, y) => x - y).map((u) => { const c = svgGradAt(G, a + b * u); return { at: u, color: c.color, alpha: r(c.alpha) }; });
}
/* that gradient as a fill of a vector layer whose box is box (gradients there span the whole layer) */
function svgGradFill(G, box) {
  if (G.kind === 'radial') {
    const c = [(G.c[0] - box.x) / (box.w || 1), (G.c[1] - box.y) / (box.h || 1)];
    let R = G.r, stops = G.stops.map((st) => ({ ...st }));
    if (G.spread === 'reflect' || G.spread === 'repeat') {
      // the rings carry on to the far corner
      const far = Math.max(...[[box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]].map(([x, y]) => Math.hypot(x - G.c[0], y - G.c[1])));
      if (far > R && R > 0) { stops = svgStopsFor(G, 0, far / R); R = far; }
    }
    return { type: 'radial', angle: 90, color: stops[0].color, color2: stops[stops.length - 1].color, center: c, radius: R / (Math.max(box.w, box.h) / 2 || 1), stops };
  }
  const [x1, y1] = G.p1, [x2, y2] = G.p2;
  const Dx = x2 - x1, Dy = y2 - y1, D2 = Dx * Dx + Dy * Dy;
  if (!(D2 > 1e-12)) return { type: 'solid', color: G.stops[G.stops.length - 1].color, color2: G.stops[G.stops.length - 1].color, angle: 90 };
  const Dl = Math.sqrt(D2), vx = Dx / Dl, vy = Dy / Dl;
  const angle = ((Math.atan2(vx, -vy) / DEG) % 360 + 360) % 360;
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  const len = Math.abs((box.w / 2) * vx) + Math.abs((box.h / 2) * vy) || 1;
  // t (along the SVG's gradient) at u (along the layer's): t = a + b·u
  const a = ((cx - vx * len - x1) * Dx + (cy - vy * len - y1) * Dy) / D2, b = (2 * len) / Dl;
  const stops = svgStopsFor(G, a, b);
  return { type: 'linear', angle: Math.round(angle * 10) / 10, color: stops[0].color, color2: stops[stops.length - 1].color, stops: stops.map((st) => ({ at: Math.round(st.at * 1e4) / 1e4, color: st.color, alpha: st.alpha })) };
}

/* ---------- 4. read the drawing ---------- */
async function svgRead(text, { name = 'SVG' } = {}) {
  const src = svgSanitize(text);
  if (!src) return null;
  svgExpandUses(src);
  // each element gets a number, so a piece that has to be drawn as a picture can be found in a fresh copy
  let n = 0;
  for (const e of src.getElementsByTagName('*')) e.setAttribute('data-oi', String(++n));
  const size = svgSize(src);
  src.setAttribute('width', String(size.w)); src.setAttribute('height', String(size.h));
  src.style?.removeProperty?.('width'); src.style?.removeProperty?.('height');
  const mount = svgMount(src);
  const notes = new Set();
  const items = [];
  try {
    const { svg, shadow } = mount;
    const r0 = svg.getBoundingClientRect();
    // element space → the drawing's own pixels
    const toPx = (e) => { const m = e.getScreenCTM(); return m ? [m.a, m.b, m.c, m.d, m.e - r0.left, m.f - r0.top] : null; };
    const ctx = { shadow, vw: size.vb ? size.vb[2] : size.w, vh: size.vb ? size.vb[3] : size.h };
    const opacityOf = (e) => { let a = 1; for (let p = e; p && p !== svg.parentNode; p = p.parentElement) a *= parseFloat(getComputedStyle(p).opacity) || 0; return a; };
    const blendOf = (e) => { for (let p = e; p && p !== svg.parentNode; p = p.parentElement) { const b = getComputedStyle(p).mixBlendMode; if (b && b !== 'normal') return BLEND_MODES.some(([v]) => v === b) ? b : 'source-over'; } return 'source-over'; };
    // a clip that cuts nothing away (the "whole artboard" clip Figma and Illustrator add) can be left off
    const harmlessClip = (e, cs) => {
      const id = svgUrlId(cs.clipPath);
      const cp = id && svgFind(shadow, id);
      if (!cp) return true;
      if ((cp.getAttribute('clipPathUnits') || 'userSpaceOnUse') !== 'userSpaceOnUse') return false;
      const parts = [...cp.children].filter((c) => SVG_SHAPES.has(c.localName));
      if (parts.length !== 1 || cp.children.length !== 1) return false;
      const q = parts[0];
      const d = svgShapeD(q);
      if (!d) return false;
      const M = svgMul(svgMul(toPx(e) || [1, 0, 0, 1, 0, 0], parseTransformAttr(cp.getAttribute('transform'))), parseTransformAttr(q.getAttribute('transform')));
      const sub = parsePathD(d);
      if (sub.length !== 1) return false;
      mapNodes(sub, (x, y) => svgApply(M, x, y));
      // only a plain rectangle, square to the page (two different x's and two different y's)
      const nodes = sub[0].nodes;
      const xs = new Set(nodes.map((p) => Math.round(p.x * 100))), ys = new Set(nodes.map((p) => Math.round(p.y * 100)));
      if (xs.size > 2 || ys.size > 2) return false;
      const cb = subBounds(sub);
      // the whole drawing (Figma's frame clip): its edge cuts the same anyway
      if (cb.x <= 1 && cb.y <= 1 && cb.x + cb.w >= size.w - 1 && cb.y + cb.h >= size.h - 1) return true;
      const eb = e.getBoundingClientRect();
      const box = { x: eb.left - r0.left, y: eb.top - r0.top, w: eb.width, h: eb.height };
      return box.x >= cb.x - 1 && box.y >= cb.y - 1 && box.x + box.w <= cb.x + cb.w + 1 && box.y + box.h <= cb.y + cb.h + 1;
    };
    const walk = (node) => {
      for (const e of node.children) {
        const tag = e.localName;
        // editors' own notes (Inkscape's, Illustrator's, file details) aren't drawing
        if (SVG_SKIP.has(tag) || !(e instanceof SVGElement)) continue;
        const cs = getComputedStyle(e);
        if (cs.display === 'none') continue;
        const fx = (cs.filter && cs.filter !== 'none') || (cs.mask && cs.mask !== 'none') || (cs.clipPath && cs.clipPath !== 'none' && !harmlessClip(e, cs));
        const markers = SVG_SHAPES.has(tag) && [cs.markerStart, cs.markerMid, cs.markerEnd].some((m) => m && m !== 'none');
        if (fx || markers) {
          if (cs.filter && cs.filter !== 'none') notes.add('pic:shadows and blurs');
          else if (cs.mask && cs.mask !== 'none') notes.add('pic:masked parts');
          else if (markers) notes.add('pic:arrowheads');
          else notes.add('pic:clipped parts');
          items.push({ kind: 'picture', e });
          continue;
        }
        if (tag === 'g' || tag === 'svg') { walk(e); continue; }
        if (tag === 'switch') { const first = [...e.children].find((c) => !SVG_SKIP.has(c.localName)); if (first) walk({ children: [first] }); continue; }
        if (cs.visibility === 'hidden' || cs.visibility === 'collapse') continue;
        const M = toPx(e);
        if (!M) continue;
        if (SVG_SHAPES.has(tag)) {
          const d = svgShapeD(e);
          if (!d) continue;
          const own = parsePathD(d);
          if (!own.length) continue;
          const ownBox = subBounds(own);
          const sub = own.map((s) => ({ closed: s.closed, nodes: s.nodes.map((p) => ({ ...p })) }));
          mapNodes(sub, (x, y) => svgApply(M, x, y));
          const op = opacityOf(e);
          const paint = (v, k) => {
            const id = svgUrlId(v);
            if (id) {
              const ref = svgFind(shadow, id);
              if (ref && (ref.localName === 'linearGradient' || ref.localName === 'radialGradient')) { const G = svgGradient(ctx, ref, M, ownBox, k); if (G) return { grad: G }; }
              if (ref && ref.localName === 'pattern') return { pattern: true };
              const fb = String(v).replace(/url\([^)]*\)/, '').trim();   // the fallback color after the url, if any
              const c = svgParseColor(fb);
              return c ? { hex: c.hex, a: c.a * k } : null;
            }
            const c = svgParseColor(v);
            return c ? { hex: c.hex, a: c.a * k } : null;
          };
          const fillK = clamp(parseFloat(cs.fillOpacity), 0, 1), strokeK = clamp(parseFloat(cs.strokeOpacity), 0, 1);
          const F = paint(cs.fill, Number.isFinite(fillK) ? fillK : 1), S = paint(cs.stroke, Number.isFinite(strokeK) ? strokeK : 1);
          if (F?.pattern || S?.pattern) { notes.add('pic:pattern fills'); items.push({ kind: 'picture', e }); continue; }
          const sw = parseFloat(cs.strokeWidth) || 0;
          const scale = cs.vectorEffect === 'non-scaling-stroke' ? 1 : svgDet(M);
          const fill = F ? (F.grad ? { grad: F.grad } : { type: 'solid', color: F.hex, color2: F.hex, angle: 90 }) : null;
          let stroke = null, gradOutline = false;
          if (S && sw > 0) {
            // a gradient outline has no editable form here: its fill comes in as a shape, the outline as a picture over it
            if (S.grad) gradOutline = true;
            else stroke = S.hex;
          }
          if (!fill && !stroke) { if (gradOutline) { notes.add('pic:gradient outlines'); items.push({ kind: 'picture', e, strokeOnly: true }); } continue; }
          const dashes = String(cs.strokeDasharray || 'none') === 'none' ? [] : cs.strokeDasharray.split(/[\s,]+/).map(parseFloat).filter((v) => v > 0);
          const fa = F && !F.grad ? F.a : 1, sa = S && !S.grad ? S.a : 1;
          items.push({
            // how see-through it is goes on its layer (the fill's amount, or the outline's when it has no fill)
            kind: 'path', alpha: op * (fill ? fa : sa), blend: blendOf(e), sub,
            style: {
              fill, stroke, strokeWidth: stroke ? sw * scale : 0,
              cap: cs.strokeLinecap || 'butt', join: cs.strokeLinejoin === 'arcs' || cs.strokeLinejoin === 'miter-clip' ? 'miter' : (cs.strokeLinejoin || 'miter'),
              rule: cs.fillRule === 'evenodd' ? 'evenodd' : 'nonzero',
              dash: dashes.length && sw > 0 ? (dashes[0] <= sw * 0.3 ? 0.01 : Math.max(0.5, dashes[0] / sw)) : 0,
            },
          });
          if (gradOutline) { notes.add('pic:gradient outlines'); items.push({ kind: 'picture', e, strokeOnly: true }); }
          continue;
        }
        if (tag === 'text') { items.push({ kind: 'text', e, M }); continue; }
        if (tag === 'image') { items.push({ kind: 'image', e, M }); continue; }
      }
    };
    walk(svg);

    // ---- items → layers, in the order they're drawn
    const layers = [];
    let run = null;
    const flush = () => {
      if (!run || !run.paths.length) { run = null; return; }
      const b0 = subBounds(run.paths.flatMap((p) => p.sub));
      const b = { x: b0.x, y: b0.y, w: Math.max(b0.w, 0.01), h: Math.max(b0.h, 0.01) };
      for (const p of run.paths) {
        mapNodes(p.sub, (x, y) => [x - b.x, y - b.y]);
        if (p.fill?.grad) {
          const G = p.fill.grad;
          const shift = G.kind === 'radial' ? { ...G, c: [G.c[0] - b.x, G.c[1] - b.y] } : { ...G, p1: [G.p1[0] - b.x, G.p1[1] - b.y], p2: [G.p2[0] - b.x, G.p2[1] - b.y] };
          p.fill = svgGradFill(shift, { x: 0, y: 0, w: b.w, h: b.h });
          if (G.oval) notes.add('chg:oval gradients with outlines are round');
        }
      }
      const L = makeVectorLayer({ paths: run.paths, vw: b.w, vh: b.h, w: b.w, h: b.h, cx: b.x + b.w / 2, cy: b.y + b.h / 2, name: run.paths.length > 1 ? 'Shapes' : 'Shape' });
      L.opacity = run.alpha; L.blend = run.blend;
      layers.push(L);
      run = null;
    };
    for (const it of items) {
      if (it.kind === 'path') {
        const alpha = Math.round(clamp(it.alpha, 0, 1) * 100) / 100;
        if (alpha <= 0) continue;
        // an oval gradient (no outline): a layer of its own, drawn squashed so the gradient is an oval too
        const OG = it.style.fill?.grad;
        if (OG && OG.kind === 'radial' && OG.oval && !it.style.stroke) {
          const L = svgOvalLayer(it, OG);
          if (L) { flush(); L.opacity = alpha; L.blend = it.blend; layers.push(L); continue; }
        }
        if (!run || run.alpha !== alpha || run.blend !== it.blend) { flush(); run = { alpha, blend: it.blend, paths: [] }; }
        run.paths.push(makePath(it.sub, it.style));
        continue;
      }
      flush();
      try {
        if (it.kind === 'text') {
          const T = svgTextLayers(it.e, it.M, r0, notes, (v) => {
            const ref = svgFind(mount.shadow, svgUrlId(v));
            const st = ref && svgGradStops(mount.shadow, ref);
            return st ? { hex: st[Math.floor(st.length / 2)].color, a: 1 } : null;
          });
          const op = opacityOf(it.e);
          for (const L of T) L.opacity = clamp(L.opacity * op, 0, 1);
          if (T.length) layers.push(...T);
          else { const P = await svgPictureLayer(src, it.e, r0, size, mount, opacityOf(it.e.parentElement || it.e)); if (P) layers.push(P); }
        }
        else if (it.kind === 'image') { const L = await svgImageLayer(it.e, it.M, opacityOf(it.e), notes); if (L) layers.push(L); }
        else if (it.kind === 'picture') { const L = await svgPictureLayer(src, it.e, r0, size, mount, opacityOf(it.e.parentElement || it.e), it); if (L) layers.push(L); }
      } catch (err) { console.warn('SVG part skipped:', err); }
    }
    flush();
    return { w: size.w, h: size.h, layers, notes };
  } finally { mount.done(); }
}
/* a shape filled with an oval gradient (a soft shadow or glow), as a layer of its own: its points are turned to
   the oval's axes and stretched so the oval is round, and the layer squashes it back. The gradient, drawn in the
   layer's own space, comes out as the same oval. */
function svgOvalLayer(it, G) {
  const m00 = G.A[0], m10 = G.A[1], m01 = G.A[2], m11 = G.A[3];
  const E = (m00 + m11) / 2, F = (m00 - m11) / 2, Gq = (m10 + m01) / 2, H = (m10 - m01) / 2;
  const Q = Math.hypot(E, H), R = Math.hypot(F, Gq);
  const sx = Q + R, sy = Math.abs(Q - R);
  if (!(sx > 1e-9 && sy > 1e-9)) return null;
  const phi = (Math.atan2(H, E) + Math.atan2(Gq, F)) / 2;
  const rx = G.r0 * sx, ry = G.r0 * sy, f = rx / ry;
  const co = Math.cos(phi), si = Math.sin(phi);
  const toAxes = (x, y) => [x * co + y * si, -x * si + y * co];
  const sub = it.sub.map((s) => ({ closed: s.closed, nodes: s.nodes.map((n) => ({ ...n })) }));
  mapNodes(sub, toAxes);
  const b = subBounds(sub);
  if (!(b.w > 0 && b.h > 0)) return null;
  mapNodes(sub, (x, y) => [x - b.x, (y - b.y) * f]);
  const vw = b.w, vh = b.h * f;
  const gc = toAxes(G.c[0], G.c[1]);
  const cx = gc[0] - b.x, cy = (gc[1] - b.y) * f;
  let rad = rx, stops = G.stops.map((st) => ({ ...st }));
  if (G.spread === 'reflect' || G.spread === 'repeat') {
    const far = Math.max(Math.hypot(cx, cy), Math.hypot(vw - cx, cy), Math.hypot(cx, vh - cy), Math.hypot(vw - cx, vh - cy));
    if (far > rad) { stops = svgStopsFor(G, 0, far / rad); rad = far; }
  }
  const fill = { type: 'radial', angle: 90, color: stops[0].color, color2: stops[stops.length - 1].color, center: [cx / vw, cy / vh], radius: rad / (Math.max(vw, vh) / 2), stops };
  const p = makePath(sub, { ...it.style, fill, stroke: null, strokeWidth: 0 });
  const qx = b.x + b.w / 2, qy = b.y + b.h / 2;
  const L = makeVectorLayer({ paths: [p], vw, vh, w: b.w, h: b.h, cx: qx * co - qy * si, cy: qx * si + qy * co, name: 'Shape' });
  L.rot = Math.round(((((phi / DEG) % 360) + 540) % 360 - 180) * 1e4) / 1e4;
  return L;
}

/* <text> → text layers, where they were, in the closest font this computer has. Text all in one style is one
   layer (its lines kept); words in another color, weight or size (a <tspan>) become layers of their own, side by
   side where the browser put them, so every color can still be changed. */
function svgTextLayers(e, M, r0, notes, gradColor = () => null) {
  // its pieces of text, each with the element whose style it has, and its line
  const chunks = [];
  let line = 0, lineHas = false, lastY = e.getAttribute('y');
  const visit = (n) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) { if (c.nodeValue) { chunks.push({ node: c, line, el: n }); if (/\S/.test(c.nodeValue)) lineHas = true; } continue; }
      if (c.nodeType !== 1 || c.localName === 'title' || c.localName === 'desc') continue;
      // a <tspan> on a line of its own: a y of its own, or sent back to the left edge and down
      const y = c.getAttribute('y'), dy = parseFloat(c.getAttribute('dy'));
      const down = (y != null && lastY != null && String(y) !== String(lastY)) || (c.hasAttribute('x') && Number.isFinite(dy) && dy !== 0);
      if (c.localName === 'tspan' && down && lineHas) { line++; lineHas = false; }
      if (y != null) lastY = y;
      visit(c);
    }
  };
  visit(e);
  if (!chunks.some((c) => /\S/.test(c.node.nodeValue))) return [];
  const styleOf = (el) => { const cs = getComputedStyle(el); return { cs, key: [cs.fill, cs.fontFamily, cs.fontWeight, cs.fontSize, cs.fontStyle, cs.letterSpacing, cs.textTransform].join('|') }; };
  for (const c of chunks) Object.assign(c, styleOf(c.el));
  const k = svgDet(M);
  const rot = Math.round((Math.atan2(M[1], M[0]) / DEG) * 100) / 100;
  const tidy = (t) => t.replace(/\s+/g, ' ').trim();
  const layerFor = (text, cs, align) => {
    // gradient text: in its middle color
    const col = svgParseColor(cs.fill) || (svgUrlId(cs.fill) ? gradColor(cs.fill) || { hex: '#000000', a: 1 } : null);
    if (!col) return null;
    const fam = String(cs.fontFamily || 'Inter').split(',')[0].replace(/["']/g, '').trim();
    const wt = parseInt(cs.fontWeight, 10) || 400;
    const italic = /italic|oblique/.test(cs.fontStyle);
    const pick = pdfFontChoice({ name: fam, bold: wt >= 600, black: wt >= 850, italic });
    if (!pick.exact) notes.add(`chg:${pick.from} text is in ${pick.font} (${pick.from} isn’t on this computer)`);
    const weight = cssWeightPick(fontInfo(pick.font).weights || [400, 700], wt) ?? pick.weight;
    const L = makeTextLayer({ text, font: pick.font, size: Math.max(1, parseFloat(cs.fontSize) * k), weight, italic, color: col.hex, align, lineHeight: 1.2 });
    const ls = parseFloat(cs.letterSpacing);
    if (ls > 0 && parseFloat(cs.fontSize) > 0) L.tracking = Math.round((ls / parseFloat(cs.fontSize)) * 1000);
    if (/uppercase/.test(cs.textTransform)) L.upper = true;
    measureTextLayer(L);
    L.opacity = col.a;
    L.rot = rot;
    L.name = text.split('\n')[0].slice(0, 40);
    return L;
  };
  // one style (or turned, where pieces can't be lined up): one layer
  if (chunks.every((c) => c.key === chunks[0].key) || Math.abs(rot) > 0.5) {
    const lines = [];
    for (const c of chunks) lines[c.line] = (lines[c.line] || '') + c.node.nodeValue;
    const text = lines.map((l) => tidy(l || '')).filter(Boolean).join('\n');
    const first = chunks.find((c) => /\S/.test(c.node.nodeValue)) || chunks[0];
    const anchor = getComputedStyle(e).textAnchor;
    const L = layerFor(text, first.cs, anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left');
    if (!L) return [];
    if (Math.abs(rot) > 0.5) {
      // turned: the center of its own box, carried by the same turn
      const b = e.getBBox(), c = svgApply(M, b.x + b.width / 2, b.y + b.height / 2);
      L.cx = c[0]; L.cy = c[1];
    } else {
      const bb = e.getBoundingClientRect();
      L.cx = bb.left - r0.left + bb.width / 2; L.cy = bb.top - r0.top + bb.height / 2;
    }
    return [L];
  }
  // pieces in different styles: one layer each, its left edge where the browser drew it
  const runs = [];
  for (const c of chunks) {
    const last = runs[runs.length - 1];
    if (last && last.line === c.line && last.key === c.key) last.nodes.push(c.node);
    else runs.push({ line: c.line, key: c.key, cs: c.cs, nodes: [c.node] });
  }
  const out = [];
  for (const r of runs) {
    const text = tidy(r.nodes.map((n) => n.nodeValue).join(''));
    if (!text) continue;
    const b = svgRangeBox(r.nodes);
    if (!b) continue;
    const L = layerFor(text, r.cs, 'left');
    if (!L) continue;
    L.cx = b.left - r0.left + L.w / 2; L.cy = b.top - r0.top + b.height / 2;
    out.push(L);
  }
  return out;
}
/* where the browser drew some text (its first letter to its last, spaces around it left out) */
function svgRangeBox(nodes) {
  let s = null, so = 0, t = null, to = 0;
  for (const n of nodes) { const i = n.nodeValue.search(/\S/); if (i >= 0) { s = n; so = i; break; } }
  for (let j = nodes.length - 1; j >= 0; j--) { const m = nodes[j].nodeValue.match(/\S\s*$/); if (m) { t = nodes[j]; to = m.index + 1; break; } }
  if (!s || !t) return null;
  try {
    const r = document.createRange(); r.setStart(s, so); r.setEnd(t, to);
    const b = r.getBoundingClientRect();
    if (b.width || b.height) return b;
  } catch (_) { /* fall back to its element */ }
  const b = s.parentElement?.getBoundingClientRect?.();
  return b && (b.width || b.height) ? b : null;
}

/* <image> with the picture inside the file → a picture layer */
async function svgImageLayer(e, M, opacity, notes) {
  const href = e.getAttribute('href') || e.getAttributeNS(XLINK_NS, 'href') || '';
  if (!/^data:image\//i.test(href)) { notes.add('chg:pictures linked from outside the file are left out'); return null; }
  const c = await blobToCanvas(dataURLToBlob(href));
  if (!c.width || !c.height) return null;
  c.__hasAlpha = hasTransparency(c);
  const A = (k) => parseFloat(e.getAttribute(k)) || 0;
  let x = A('x'), y = A('y'), w = A('width') || c.width, h = A('height') || c.height;
  // fitted inside its box, centered, unless told to stretch
  const par = String(e.getAttribute('preserveAspectRatio') || 'xMidYMid meet');
  if (!/^none/.test(par)) {
    const s = /slice/.test(par) ? Math.max(w / c.width, h / c.height) : Math.min(w / c.width, h / c.height);
    const nw = c.width * s, nh = c.height * s;
    x += (w - nw) / 2; y += (h - nh) / 2; w = nw; h = nh;
  }
  const L = makeImageLayer(c, 'Picture', false);
  const p = svgApply(M, x + w / 2, y + h / 2);
  const sx = Math.hypot(M[0], M[1]), sy = Math.hypot(M[2], M[3]);
  L.w = w * sx; L.h = h * sy; L.cx = p[0]; L.cy = p[1];
  L.rot = Math.round((Math.atan2(M[1], M[0]) / DEG) * 100) / 100;
  if (M[0] * M[3] - M[1] * M[2] < 0) L.flipY = true;
  L.opacity = clamp(opacity, 0, 1);
  return L;
}

/* a piece with no editable form → drawn by the browser as a picture, exactly where it was */
async function svgPictureLayer(src, e, r0, size, mount, opacityAbove, { strokeOnly = false } = {}) {
  const eb = e.getBoundingClientRect();
  const cs = getComputedStyle(e);
  // room for what spills past it: blurs and shadows, thick outlines
  const pad = (cs.filter && cs.filter !== 'none' ? 0.35 * Math.max(eb.width, eb.height) + 24 : 0) + (parseFloat(cs.strokeWidth) || 0) * 2 + 4;
  let x0 = Math.max(0, eb.left - r0.left - pad), y0 = Math.max(0, eb.top - r0.top - pad);
  let x1 = Math.min(size.w, eb.right - r0.left + pad), y1 = Math.min(size.h, eb.bottom - r0.top + pad);
  if (!(x1 - x0 > 0.5 && y1 - y0 > 0.5)) return null;
  // a copy of the whole drawing where only this piece shows (its styles and settings still apply), cropped to it
  const copy = src.cloneNode(true);
  const id = e.getAttribute('data-oi');
  const target = [...copy.getElementsByTagName('*')].find((n) => n.getAttribute('data-oi') === id);
  if (!target) return null;
  const keep = new Set();
  for (let p = target; p; p = p.parentElement) keep.add(p);
  const hideAround = (n) => {
    for (const c of [...n.children]) {
      if (SVG_SKIP.has(c.localName)) continue;
      if (c === target) continue;
      if (keep.has(c)) { hideAround(c); continue; }
      c.setAttribute('display', 'none');
      c.style?.setProperty?.('display', 'none', 'important');
    }
  };
  hideAround(copy);
  // just its outline (its fill is a shape of its own)
  if (strokeOnly) { target.setAttribute('fill', 'none'); target.style?.setProperty?.('fill', 'none', 'important'); }
  // the outer groups' see-through amount is on the layer, not in the picture
  for (const p of keep) if (p !== target) { p.setAttribute('opacity', '1'); p.style?.setProperty?.('opacity', '1', 'important'); }
  // crop: from the drawing's pixels to its own (viewBox) units
  const rootM = mount.svg.getScreenCTM();
  const inv = rootM ? rootM.inverse() : null;
  const toUser = (x, y) => { if (!inv) return [x, y]; const pt = new DOMPoint(x + r0.left, y + r0.top).matrixTransform(inv); return [pt.x, pt.y]; };
  const [ux0, uy0] = toUser(x0, y0), [ux1, uy1] = toUser(x1, y1);
  const W = x1 - x0, H = y1 - y0;
  // sharp even when a small drawing (a 24 px icon) is made big: as if the whole drawing were 3000 px across
  const k = Math.min(clamp(3000 / Math.max(size.w, size.h), 1, 64), 4096 / Math.max(W, H));
  copy.setAttribute('viewBox', `${Math.min(ux0, ux1)} ${Math.min(uy0, uy1)} ${Math.abs(ux1 - ux0)} ${Math.abs(uy1 - uy0)}`);
  copy.setAttribute('width', String(Math.max(1, Math.round(W * k))));
  copy.setAttribute('height', String(Math.max(1, Math.round(H * k))));
  copy.setAttribute('preserveAspectRatio', 'none');
  copy.setAttribute('overflow', 'hidden');
  const xml = new XMLSerializer().serializeToString(copy);
  const full = await blobToCanvas(new Blob([xml], { type: 'image/svg+xml' }));
  if (!full.width || !full.height) return null;
  // trimmed to what it draws (the room left for shadows is mostly empty)
  const t = svgTrim(full);
  if (!t) return null;
  const c = t.c;
  c.__hasAlpha = hasTransparency(c);
  const sx = W / full.width, sy = H / full.height;
  const L = makeImageLayer(c, cs.filter && cs.filter !== 'none' ? 'Shadow and blur' : 'Picture', false);
  L.w = c.width * sx; L.h = c.height * sy;
  L.cx = x0 + (t.x + c.width / 2) * sx; L.cy = y0 + (t.y + c.height / 2) * sy;
  L.opacity = clamp(opacityAbove, 0, 1);
  return L;
}

/* the drawing as a picture, big enough to look sharp (for Uploads, and for filling a frame). An SVG's own size
   is often tiny (a 24 × 24 icon), so it's drawn with its long side at least minSide. */
async function svgRaster(text, minSide = 1600) {
  const root = svgSanitize(text);
  if (!root) throw new Error('Not an SVG');
  const size = svgSize(root);
  const k = clamp(minSide / Math.max(size.w, size.h), 1, 8192 / Math.max(size.w, size.h));
  if (!size.vb) root.setAttribute('viewBox', `0 0 ${size.w} ${size.h}`);
  root.setAttribute('width', String(Math.max(1, Math.round(size.w * k))));
  root.setAttribute('height', String(Math.max(1, Math.round(size.h * k))));
  const c = await blobToCanvas(new Blob([new XMLSerializer().serializeToString(root)], { type: 'image/svg+xml' }));
  c.__svg = String(text);
  c.__hasAlpha = true;
  return c;
}

/* a canvas cut down to the part that isn't see-through; null when nothing shows */
function svgTrim(c) {
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;
  const W = c.width, H = c.height;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) {
    const row = y * W * 4;
    for (let x = 0; x < W; x++) if (d[row + x * 4 + 3] > 2) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
  }
  if (x1 < 0) return null;
  x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(W - 1, x1 + 1); y1 = Math.min(H - 1, y1 + 1);
  if (x0 === 0 && y0 === 0 && x1 === W - 1 && y1 === H - 1) return { c, x: 0, y: 0 };
  const o = newCanvas(x1 - x0 + 1, y1 - y0 + 1);
  o.getContext('2d').drawImage(c, -x0, -y0);
  return { c: o, x: x0, y: y0 };
}

/* ---------- 5. into the design ---------- */
/* the drawing's layers, scaled by k and moved so its top-left corner is at (x, y) */
function svgPlaceLayers(layers, k, x, y, ab) {
  for (const L of layers) {
    L.ab = ab.id;
    const cx = x + L.cx * k, cy = y + L.cy * k;
    if (L.type === 'text') { L.size *= k; measureTextLayer(L); } else { L.w *= k; L.h *= k; }
    L.cx = cx; L.cy = cy;
  }
}
function svgNoteToast(name, notes) {
  if (!notes.size) return;
  const pic = [...notes].filter((n) => n.startsWith('pic:')).map((n) => n.slice(4));
  const chg = [...notes].filter((n) => n.startsWith('chg:')).map((n) => n.slice(4));
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  toast(`“${name.replace(/\.svg$/i, '')}” is in as vectors you can recolor.` + (pic.length ? ` Kept as pictures: ${pic.join(', ')}.` : '') + (chg.length ? ' ' + chg.map(cap).join('. ') + '.' : ''), 'info', 8000);
}
/* read it; null when it isn't an SVG that can be read (it then comes in as a picture, as before) */
async function svgParse(blobOrText, name) {
  try {
    const text = typeof blobOrText === 'string' ? blobOrText : await blobOrText.text();
    const r = await svgRead(text, { name: (name || 'SVG').replace(/\.svgz?$/i, '') });
    return r && r.layers.length ? r : null;
  } catch (err) { console.warn('SVG read failed:', err); return null; }
}
/* opened (no design open, or from Finder): a design the drawing's size */
async function openSVGDesign(r, name, path = null) {
  if ((await Library.flush({ leaving: true })) === false) return false;
  const base = (name || 'SVG').replace(/\.svgz?$/i, '');
  // a small icon becomes a design big enough to work on (it's vectors, so nothing is lost)
  const k = Math.max(r.w, r.h) < 500 ? 1000 / Math.max(r.w, r.h) : 1;
  const W = Math.max(1, Math.round(r.w * k)), H = Math.max(1, Math.round(r.h * k));
  newDocument({ width: W, height: H, background: null, name: base, placeHint: typeof path === 'string' ? path : null });
  const ab = AB();
  svgPlaceLayers(r.layers, k, ab.x, ab.y, ab);
  if (r.layers.length === 1) r.layers[0].name = base;
  App.layers.push(...r.layers);
  setSelection(r.layers.length === 1 ? [r.layers[0].id] : [], { expand: false });
  resetHistory('Open SVG');
  UI.hideHome(); UI.refreshAll(); fitView();
  Library.changed();
  svgNoteToast(name, r.notes);
  return true;
}
/* placed in the open design: fitted onto the artboard (a small icon is made a useful size), centered where dropped */
function placeSVGLayers(r, name, at = null) {
  const target = (at && abAt(at.x, at.y)) || AB();
  const base = (name || 'SVG').replace(/\.svgz?$/i, '');
  let k = Math.min(1, (target.w * 0.9) / r.w, (target.h * 0.9) / r.h);
  const small = Math.max(r.w, r.h) * k < abMin(target) * 0.25;
  if (small) k = (abMin(target) * 0.4) / Math.max(r.w, r.h);
  const c = at || abCenter(target);
  svgPlaceLayers(r.layers, k, c.x - (r.w * k) / 2, c.y - (r.h * k) / 2, target);
  const gid = r.layers.length > 1 ? uid('g') : null;
  if (gid) { App.groups[gid] = { name: base, collapsed: true }; for (const L of r.layers) L.group = gid; }
  else r.layers[0].name = base;
  App.layers.splice(App.layers.length, 0, ...r.layers);
  setSelection(r.layers.map((l) => l.id), { expand: false });
  commit('Place SVG');
  UI.selectionChanged(); UI.refreshLayers?.(); setTool('move'); requestRender();
  svgNoteToast(name, r.notes);
  return true;
}
