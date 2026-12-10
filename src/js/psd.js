/* Oholio Design — Photoshop (PSD) export.
   Each artboard becomes one PSD the same size, with one Photoshop layer per Oholio layer (groups become folders).
   Wherever Photoshop has the same thing, it's written as the real, tweakable thing:
     · shapes and vector shapes → shape layers (path, fill, stroke; solid, linear and radial gradient fills)
     · text → type layers (font, size, color, letter spacing, line height, alignment, lists, all caps)
     · drop shadows, glows, outlines, hollow and splice text, echo and glitch, frame borders → layer styles
     · opacity, blend modes, hidden layers, the artboard color → the same in Photoshop
   Everything else (photo filters and adjustments, fades, erased areas, crops, Points gradients, curved or warped
   text) is drawn into the layer's pixels, so it looks the same but is edited as pixels.
   The file is written by ag-psd (src/vendor/ag-psd.js, MIT), loaded the first time someone exports a PSD. */
'use strict';

const PSD_BLEND = {
  'source-over': 'normal', multiply: 'multiply', screen: 'screen', overlay: 'overlay', darken: 'darken', lighten: 'lighten',
  'color-dodge': 'color dodge', 'color-burn': 'color burn', 'hard-light': 'hard light', 'soft-light': 'soft light',
  difference: 'difference', exclusion: 'exclusion', hue: 'hue', saturation: 'saturation', color: 'color', luminosity: 'luminosity',
};
const PSD_WEIGHTS = { 100: 'Thin', 200: 'ExtraLight', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black' };
/* fonts whose Photoshop (PostScript) names don't follow the usual Family-Style pattern */
const PSD_SYSTEM_FONTS = {
  Arial: (w, i) => (w >= 700 ? (i ? 'Arial-BoldItalicMT' : 'Arial-BoldMT') : i ? 'Arial-ItalicMT' : 'ArialMT'),
  'Times New Roman': (w, i) => (w >= 700 ? (i ? 'TimesNewRomanPS-BoldItalicMT' : 'TimesNewRomanPS-BoldMT') : i ? 'TimesNewRomanPS-ItalicMT' : 'TimesNewRomanPSMT'),
  'Courier New': (w, i) => (w >= 700 ? (i ? 'CourierNewPS-BoldItalicMT' : 'CourierNewPS-BoldMT') : i ? 'CourierNewPS-ItalicMT' : 'CourierNewPSMT'),
  Helvetica: (w, i) => (w >= 700 ? (i ? 'Helvetica-BoldOblique' : 'Helvetica-Bold') : i ? 'Helvetica-Oblique' : 'Helvetica'),
  Georgia: (w, i) => (w >= 700 ? (i ? 'Georgia-BoldItalic' : 'Georgia-Bold') : i ? 'Georgia-Italic' : 'Georgia'),
  Verdana: (w, i) => (w >= 700 ? (i ? 'Verdana-BoldItalic' : 'Verdana-Bold') : i ? 'Verdana-Italic' : 'Verdana'),
  Impact: () => 'Impact',
};
const PSD_BULLETS = { disc: '•', circle: '◦', square: '▪', dash: '–', check: '✓', arrow: '→' };

let _agPsdLoad = null;
function loadAgPsd() {
  if (window.agPsd) return Promise.resolve(window.agPsd);
  if (!_agPsdLoad) {
    _agPsdLoad = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/ag-psd.js';
      s.onload = () => (window.agPsd ? resolve(window.agPsd) : reject(new Error('The Photoshop exporter didn’t start.')));
      s.onerror = () => { _agPsdLoad = null; reject(new Error('The Photoshop exporter couldn’t be loaded.')); };
      document.head.append(s);
    });
  }
  return _agPsdLoad;
}

const psdRGB = (hex) => { const c = hexToRgb(hex && hex !== 'transparent' ? hex : '#000000'); return { r: c.r, g: c.g, b: c.b }; };
const psdPx = (v) => ({ units: 'Pixels', value: Math.round(v * 100) / 100 });
function psdFontName(L) {
  // the face the canvas actually shows for this weight
  const want = clamp(Math.round((L.weight || 400) / 100) * 100, 100, 900), it = !!L.italic;
  const bundled = typeof BUNDLED_FONTS !== 'undefined' ? BUNDLED_FONTS.find((f) => f.name === L.font) : null;
  const w = bundled ? cssWeightPick(bundled.weights, want) : want;
  const sys = PSD_SYSTEM_FONTS[L.font];
  if (sys) return sys(w, it);
  const wn = PSD_WEIGHTS[w] || 'Regular';
  return String(L.font || 'Arial').replace(/[^A-Za-z0-9]/g, '') + '-' + (it ? (wn === 'Regular' ? 'Italic' : wn + 'Italic') : wn);
}
/* a direction in the layer's own space (it turns and flips with the layer) → the page */
function psdDocVec(L, vx, vy) {
  const x = vx * (L.flipX ? -1 : 1), y = vy * (L.flipY ? -1 : 1);
  const a = (L.rot || 0) * DEG;
  return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) };
}
/* Photoshop's shadow angle is where the light comes from: the shadow falls the opposite way */
function psdShadowAngle(L, vx, vy) {
  const v = psdDocVec(L, vx, vy), d = Math.hypot(v.x, v.y);
  return { angle: d ? Math.round(Math.atan2(v.y, -v.x) / DEG) : 90, distance: d };
}

/* ---------- layer styles ---------- */
function psdShadow(L, s, { color, opacity, blur, vx = 0, vy = 0, conceal = true }) {
  const g = psdShadowAngle(L, vx, vy);
  return {
    present: true, showInDialog: true, enabled: true, blendMode: 'normal', color: psdRGB(color), opacity: clamp(opacity, 0, 1),
    angle: g.angle, distance: psdPx(g.distance * s), size: psdPx(Math.max(0, blur) * s), choke: psdPx(0),
    useGlobalLight: false, antialiased: false, layerConceals: conceal,
  };
}
function psdGlow(s, { color, opacity, size }) {
  return {
    present: true, showInDialog: true, enabled: true, blendMode: 'normal', color: psdRGB(color), opacity: clamp(opacity, 0, 1),
    size: psdPx(Math.max(0, size) * s), choke: psdPx(0), technique: 'softer', source: 'edge', range: 0.5, noise: 0, jitter: 0, antialiased: false,
  };
}
function psdStroke(size, position, color, opacity = 1) {
  return { present: true, showInDialog: true, enabled: true, overprint: false, size: psdPx(Math.max(0.5, size)), position, fillType: 'color', blendMode: 'normal', opacity, color: psdRGB(color) };
}
function psdEffects(fx) {
  const out = {};
  for (const k of ['dropShadow', 'outerGlow', 'stroke']) if (fx[k] && (!Array.isArray(fx[k]) || fx[k].length)) out[k] = fx[k];
  return Object.keys(out).length ? out : null;
}

/* ---------- pixels for a layer ---------- */
/* Draws one layer (with `tweak` applied, e.g. its shadow taken off because Photoshop draws it) into a canvas that
   covers just the layer, at the export size. Returns the canvas and where it sits in the PSD. */
function psdRaster(L, P, tweak = {}, pad = 0) {
  const R = Object.assign({}, L, tweak);
  const { ab, s } = P;
  const bb = layerAABB(R), e = pad + 2;
  const M = Math.max(ab.w, ab.h) * s;
  let x0 = Math.floor((bb.x - ab.x - e) * s), y0 = Math.floor((bb.y - ab.y - e) * s);
  let x1 = Math.ceil((bb.x + bb.w - ab.x + e) * s), y1 = Math.ceil((bb.y + bb.h - ab.y + e) * s);
  // layers can hang off the page in Photoshop too, within reason
  x0 = Math.max(x0, -M); y0 = Math.max(y0, -M); x1 = Math.min(x1, ab.w * s + M); y1 = Math.min(y1, ab.h * s + M);
  const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
  const c = newCanvas(w, h), x = c.getContext('2d');
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
  x.setTransform(s, 0, 0, s, -x0 - ab.x * s, -y0 - ab.y * s);
  x.save();
  try { paintLayer(x, R, {}); } catch (err) { console.warn('PSD layer', L.name, err); }
  x.restore();
  return { canvas: c, left: x0, top: y0, right: x0 + w, bottom: y0 + h };
}
const psdBox = (r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, canvas: r.canvas });

/* ---------- shape layers ---------- */
function psdKnots(sub, P) {
  const T = (x, y) => [(x - P.ab.x) * P.s, (y - P.ab.y) * P.s];
  const paths = [];
  for (const sp of sub) {
    if (!sp.nodes?.length) continue;
    paths.push({
      open: !sp.closed,
      knots: sp.nodes.map((n) => {
        const smooth = Math.abs((n.x - n.ix) * (n.oy - n.y) - (n.y - n.iy) * (n.ox - n.x)) < 1e-3 && (n.ix !== n.x || n.iy !== n.y) && (n.ox !== n.x || n.oy !== n.y);
        return { linked: smooth, points: [...T(n.ix, n.iy), ...T(n.x, n.y), ...T(n.ox, n.oy)] };
      }),
    });
  }
  return paths;
}
/* a fill in Photoshop terms; null when Photoshop can't do it as a shape fill (Points gradients) */
function psdFillContent(f, L) {
  if (!f || f.type === 'none') return { type: 'color', color: { r: 0, g: 0, b: 0 } };
  if (f.type === 'solid') return { type: 'color', color: psdRGB(f.color === 'transparent' ? '#ffffff' : f.color) };
  if (f.type !== 'linear' && f.type !== 'radial') return null;
  const st = gradientStopColors(f);
  const t1 = f.color === 'transparent', t2 = f.color2 === 'transparent';
  const c1 = t1 ? (t2 ? '#000000' : f.color2) : f.color, c2 = t2 ? c1 : f.color2;
  const out = {
    type: 'solid', name: 'Custom', smoothness: 1, style: f.type, scale: 1, align: true, dither: false, reverse: false,
    colorStops: [{ color: psdRGB(c1), location: 0, midpoint: st.mid }, { color: psdRGB(c2), location: 1, midpoint: 0.5 }],
    opacityStops: [{ opacity: t1 ? 0 : 1, location: 0, midpoint: st.mid }, { opacity: t2 ? 0 : 1, location: 1, midpoint: 0.5 }],
  };
  if (f.type === 'linear') {
    // our angle: 90 runs left to right, 0 bottom to top (turning with the layer); Photoshop's counts counterclockwise from →
    const a = (f.angle ?? 90) * DEG;
    const v = psdDocVec(L, Math.sin(a), -Math.cos(a));
    out.angle = Math.round(Math.atan2(-v.y, v.x) / DEG);
  } else out.angle = 90;
  return out;
}
function psdShapeData(sub, P, { fill, stroke, strokeWidth, cap = 'round', join = 'round', dash = 0, rule = 'nonzero' }, L) {
  const content = psdFillContent(fill, L);
  if (!content) return null;
  const paths = psdKnots(sub, P);
  if (!paths.length) return null;
  paths.forEach((p, i) => { p.fillRule = rule === 'evenodd' ? 'even-odd' : 'non-zero'; if (i === 0) p.operation = 'combine'; });
  const hasFill = !!fill && fill.type !== 'none', hasStroke = !!stroke && strokeWidth > 0;
  return {
    vectorMask: { paths },
    vectorFill: content,
    vectorStroke: {
      strokeEnabled: hasStroke, fillEnabled: hasFill, lineWidth: psdPx((strokeWidth || 0) * P.s), lineDashOffset: psdPx(0), miterLimit: 100,
      lineCapType: cap === 'square' ? 'square' : cap === 'butt' ? 'butt' : 'round', lineJoinType: join === 'miter' ? 'miter' : join === 'bevel' ? 'bevel' : 'round',
      lineAlignment: 'center', scaleLock: false, strokeAdjust: false,
      lineDashSet: dash ? [{ units: 'None', value: dash }, { units: 'None', value: dash * 0.8 }] : [],
      blendMode: 'normal', opacity: 1, content: { type: 'color', color: psdRGB(hasStroke ? stroke : '#000000') }, resolution: 72,
    },
  };
}
/* shadow and glow from a photo's or shape's Effects tab */
function psdPhotoEffects(L, P) {
  const fx = {};
  if (L.shadow?.on) {
    const a = L.shadow.angle * DEG;
    fx.dropShadow = [psdShadow(L, P.s, { color: L.shadow.color, opacity: L.shadow.opacity / 100, blur: L.shadow.blur, vx: Math.cos(a) * L.shadow.distance, vy: Math.sin(a) * L.shadow.distance })];
  }
  if (L.glow?.on) fx.outerGlow = psdGlow(P.s, { color: L.glow.color, opacity: Math.min(1, L.glow.opacity / 100 * (L.glow.opacity > 60 ? 1.25 : 1)), size: L.glow.size });
  return fx;
}

/* ---------- one Oholio layer → Photoshop layers ---------- */
function psdImageLayer(L, P, base) {
  const fx = psdPhotoEffects(L, P);
  const tweak = { shadow: null, glow: null };
  if (L.frame && L.frameBorder?.width > 0) { fx.stroke = [psdStroke(L.frameBorder.width * P.s, 'inside', L.frameBorder.color)]; tweak.frameBorder = null; }
  if ((typeof activeFX === 'function' && activeFX(L).length) || (L.adj && !adjIsDefault({ ...ADJ_DEFAULTS, ...L.adj }))) P.baked.add('photo filters and adjustments');
  const r = psdRaster(L, P, tweak);
  const out = { ...base, ...psdBox(r) };
  const e = psdEffects(fx); if (e) out.effects = e;
  return out;
}
function psdShapeLayer(L, P, base) {
  const fx = psdPhotoEffects(L, P);
  const r = psdRaster(L, P, { shadow: null, glow: null }, (L.strokeWidth || 0) / 2);
  const out = { ...base, ...psdBox(r) };
  const e = psdEffects(fx); if (e) out.effects = e;
  const plain = !(typeof activeFX === 'function' && activeFX(L).length) && !(L.fade && L.fade.type !== 'none');
  if (!plain) P.baked.add('shape filters and fades');
  if (L.fill?.type === 'points') P.baked.add('Points gradients');
  if (plain) {
    const data = psdShapeData(layerDocSubs(L), P, { fill: L.fill, stroke: L.stroke, strokeWidth: L.strokeWidth, join: 'round', cap: L.shape === 'line' ? 'round' : 'round' }, L);
    if (data) Object.assign(out, data);
  }
  return out;
}
function psdVectorLayers(L, P, base) {
  const sx = Math.sqrt((L.w / L.vw) * (L.h / L.vh));
  const visible = L.paths.filter((p) => !p.hidden);
  const one = (p, b) => {
    const sub = JSON.parse(JSON.stringify(p.sub));
    mapNodes(sub, (x, y) => { const q = vecToDoc(L, x, y); return [q.x, q.y]; });
    const sw = p.stroke && p.strokeWidth > 0 ? p.strokeWidth * sx : 0;
    const r = psdRaster(L, P, { paths: [p], opacity: 1 }, sw / 2);
    const out = { ...b, ...psdBox(r) };
    const fill = p.fill && !p.noFill ? p.fill : null;
    if (fill?.type === 'points') P.baked.add('Points gradients');
    const data = psdShapeData(sub, P, { fill, stroke: p.stroke, strokeWidth: sw, cap: p.cap, join: p.join, dash: p.dash, rule: p.rule }, L);
    if (data) Object.assign(out, data);
    return out;
  };
  if (visible.length <= 1) return visible.length ? [one(visible[0], base)] : [];
  // several paths: one shape layer each, in a folder that carries the layer's opacity and blend mode
  return [{
    name: base.name, hidden: base.hidden, opacity: base.opacity, blendMode: base.blendMode === 'normal' ? 'pass through' : base.blendMode, opened: false,
    children: visible.map((p, i) => one(p, { name: `${base.name} ${i + 1}`, hidden: false, opacity: 1, blendMode: 'normal' })),
  }];
}

/* ---------- text ---------- */
function psdTextString(L, lay) {
  // paragraphs as Photoshop sees them: list markers typed in, levels as indents
  const raw = L.text || '';
  const paras = raw.split('\n');
  const starts = []; let at = 0;
  for (const p of paras) { starts.push(at); at += p.length + 1; }
  const markers = new Map();
  for (const ln of lay.lines) {
    if (!ln.marker) continue;
    let pi = 0; while (pi + 1 < starts.length && starts[pi + 1] <= ln.start) pi++;
    if (!markers.has(pi)) markers.set(pi, ln.marker);
  }
  const step = L.size * 1.5;
  const runs = [];
  const text = paras.map((p, i) => {
    const q = paraParts(p);
    const body = p.slice(q.prefix).replace(/\t/g, ' ');
    const m = markers.get(i);
    const mk = m ? (m.kind === 'text' ? m.text : PSD_BULLETS[m.shape] || '•') + ' ' : '';
    const line = mk + body;
    runs.push({ length: line.length + 1, indent: q.tabs * step });
    return line;
  }).join('\n');
  return { text, runs };
}
function psdTextData(L, P, color) {
  const lay = textLayout(L), s = P.s;
  const { text, runs } = psdTextString(L, lay);
  const just = { left: 'left', center: 'center', right: 'right', justify: 'justify-left' }[L.align || 'center'] || 'center';
  const first = lay.lines[0];
  const baseY = first ? lineBaseline(L, lay, first) : -L.h / 2 + lay.asc;
  const box = L.boxW > 0;
  // where the text starts: the top-left of the box for wrapping text, otherwise the first line's baseline
  const ox = box ? -L.w / 2 : just === 'left' || just === 'justify-left' ? -L.w / 2 : just === 'right' ? L.w / 2 : 0;
  const oy = box ? baseY - lay.asc : baseY;
  const o = localToDoc(L, ox, oy);
  const ux = psdDocVec(L, 1, 0), uy = psdDocVec(L, 0, 1);
  const data = {
    text,
    transform: [ux.x, ux.y, uy.x, uy.y, (o.x - P.ab.x) * s, (o.y - P.ab.y) * s],
    antiAlias: 'smooth',
    orientation: 'horizontal',
    style: {
      font: { name: psdFontName(L) }, fontSize: L.size * s, fillColor: psdRGB(color), tracking: Math.round(L.tracking || 0),
      autoLeading: false, leading: lay.lh * s, autoKerning: true, kerning: 0,
      underline: !!L.underline, strikethrough: !!L.strike, fontCaps: L.upper ? 2 : 0, fauxBold: false, fauxItalic: false,
    },
    paragraphStyle: { justification: just },
  };
  if (runs.some((r) => r.indent)) data.paragraphStyleRuns = runs.map((r) => ({ length: r.length, style: { justification: just, startIndent: r.indent * s } }));
  if (box) { data.shapeType = 'box'; data.boxBounds = [0, 0, L.w * 1.02 * s, (L.h + L.size * 0.5) * s]; }
  else data.shapeType = 'point';
  return data;
}
function psdTextLayers(L, P, base) {
  const out = [];
  const e = L.effect || { type: 'none' };
  const k = L.size / 100, s = P.s;
  const none = { type: 'none' };
  const fx = {};
  let tweak = { effect: none }, color = L.color, fillOpacity = null;
  const vec = (d, ang) => [Math.cos(ang * DEG) * d * k, Math.sin(ang * DEG) * d * k];
  const sh = (o) => psdShadow(L, s, o);
  switch (e.type) {
    case 'shadow': { const [vx, vy] = vec(e.distance, e.angle); fx.dropShadow = [sh({ color: e.color, opacity: e.opacity / 100, blur: e.blur * k, vx, vy })]; break; }
    case 'lift': { const i = e.intensity / 100; fx.dropShadow = [sh({ color: '#000000', opacity: 0.18 + i * 0.5, blur: L.size * (0.06 + i * 0.3), vx: 0, vy: L.size * (0.02 + i * 0.05) })]; break; }
    case 'outline': fx.stroke = [psdStroke(e.thickness * k * s, 'outside', e.color)]; break;
    case 'hollow': fillOpacity = 0; fx.stroke = [psdStroke(e.thickness * k * s, 'center', L.color)]; break;
    case 'splice': { const [vx, vy] = vec(e.distance, e.angle); fillOpacity = 0; fx.stroke = [psdStroke(e.thickness * k * s, 'center', L.color)]; fx.dropShadow = [sh({ color: e.color, opacity: 1, blur: 0, vx, vy, conceal: false })]; break; }
    case 'echo': { const [vx, vy] = vec(e.distance, e.angle); const c = e.color || L.color; fx.dropShadow = [sh({ color: c, opacity: 0.55, blur: 0, vx, vy }), sh({ color: c, opacity: 0.28, blur: 0, vx: vx * 2, vy: vy * 2 })]; break; }
    case 'glitch': { const o = e.offset * k; fx.dropShadow = [sh({ color: e.color1, opacity: 1, blur: 0, vx: -o, vy: -o * 0.25 }), sh({ color: e.color2, opacity: 1, blur: 0, vx: o, vy: o * 0.25 })]; break; }
    case 'neon': { const i = e.intensity / 100; color = mixHex(L.color, '#ffffff', 0.65); tweak = { effect: none, color }; fx.outerGlow = psdGlow(s, { color: L.color, opacity: 0.95, size: L.size * 0.55 * Math.max(0.15, i) }); break; }
    case 'background': {
      // the box behind the text: its own rounded-rectangle shape layer underneath
      const pad = (e.spread / 100) * L.size * 0.7;
      const bw = L.w + pad * 2, bh = L.h + pad * 1.2;
      const B = makeShapeLayer('rect', { w: bw, h: bh, radius: (e.roundness / 100) * Math.min(bw, bh) / 2, fill: { type: 'solid', color: e.color, color2: e.color, angle: 90 } });
      Object.assign(B, { cx: L.cx, cy: L.cy, rot: L.rot, flipX: L.flipX, flipY: L.flipY, ab: L.ab, opacity: 1, blend: 'source-over' });
      out.push(psdShapeLayer(B, P, { name: `${base.name} background`, hidden: base.hidden, opacity: base.opacity * (e.opacity / 100), blendMode: base.blendMode }));
      break;
    }
    default: break;
  }
  const shaped = textOnPath(L) || Math.abs(L.curve || 0) >= 1 || (L.warp && L.warp.type && L.warp.type !== 'none');
  const r = psdRaster(L, P, tweak, L.size * 0.6);
  const layer = { ...base, ...psdBox(r) };
  const ef = psdEffects(fx); if (ef) layer.effects = ef;
  if (fillOpacity != null) layer.fillOpacity = fillOpacity;
  if (P.textMode === 'editable' && !shaped) layer.text = psdTextData(L, P, color);
  else if (shaped) P.baked.add('curved or warped text');
  out.push(layer);
  return out;
}

function psdLayersFor(L, P) {
  const base = { name: L.name || (L.type === 'text' ? textLayerName(L) : 'Layer'), hidden: !L.visible, opacity: clamp(L.opacity ?? 1, 0, 1), blendMode: PSD_BLEND[L.blend] || 'normal' };
  try {
    if (L.type === 'image') return [psdImageLayer(L, P, base)];
    if (L.type === 'shape') return [psdShapeLayer(L, P, base)];
    if (L.type === 'vector') return psdVectorLayers(L, P, base);
    if (L.type === 'text') return psdTextLayers(L, P, base);
  } catch (err) {
    // anything unexpected still comes through, as plain pixels
    console.warn('PSD export fell back to pixels for', L.name, err);
    return [{ ...base, ...psdBox(psdRaster(L, P, {}, Math.max(L.w, L.h) * 0.2)) }];
  }
  return [];
}

/* the whole artboard → a PSD file (Blob); `notes` lists what had to go in as pixels */
async function buildPSD(ab, { scale = 1, textMode = 'editable' } = {}) {
  const ag = await loadAgPsd();
  RENDER_EXPORT.on = true;
  try {
    const s = scale;
    const composite = renderToCanvas(s, { abId: ab.id });
    const P = { ab, s, textMode, baked: new Set() };
    const top = [];
    if (ab.background) {
      // the artboard color: a shape layer covering the page, so its color can be changed
      const W = ab.w, H = ab.h;
      const bg = newCanvas(Math.round(W * s), Math.round(H * s)); const bx = bg.getContext('2d'); bx.fillStyle = ab.background; bx.fillRect(0, 0, bg.width, bg.height);
      const sub = [{ closed: true, nodes: [[ab.x, ab.y], [ab.x + W, ab.y], [ab.x + W, ab.y + H], [ab.x, ab.y + H]].map(([x, y]) => ({ x, y, ix: x, iy: y, ox: x, oy: y })) }];
      const data = psdShapeData(sub, P, { fill: { type: 'solid', color: ab.background }, stroke: null, strokeWidth: 0 }, { rot: 0 });
      top.push({ name: 'Background color', left: 0, top: 0, right: bg.width, bottom: bg.height, canvas: bg, opacity: 1, blendMode: 'normal', ...data });
    }
    let group = null;
    for (const L of App.layers) {
      if (L.ab !== ab.id) continue;
      const items = psdLayersFor(L, P);
      const g = L.group && App.groups?.[L.group];
      if (g) {
        if (!group || group.id !== L.group) {
          group = { id: L.group, node: { name: g.name || 'Group', opened: !g.collapsed, blendMode: 'pass through', opacity: 1, children: [] } };
          top.push(group.node);
        }
        group.node.children.push(...items);
      } else { group = null; top.push(...items); }
    }
    const psd = {
      width: composite.width, height: composite.height, children: top, canvas: composite,
      imageResources: { resolutionInfo: { horizontalResolution: 72, horizontalResolutionUnit: 'PPI', widthUnit: 'Inches', verticalResolution: 72, verticalResolutionUnit: 'PPI', heightUnit: 'Inches' } },
    };
    const bytes = ag.writePsdUint8Array(psd, { generateThumbnail: true, trimImageData: true, noBackground: true });
    return { blob: new Blob([bytes], { type: 'image/vnd.adobe.photoshop' }), notes: [...P.baked] };
  } finally { RENDER_EXPORT.on = false; }
}
