/* Oholio Design — document model: artboards, layers, groups, selection, geometry, history */
'use strict';

const BLEND_MODES = [
  ['source-over', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'],
  ['darken', 'Darken'], ['lighten', 'Lighten'], ['color-dodge', 'Color Dodge'], ['color-burn', 'Color Burn'],
  ['hard-light', 'Hard Light'], ['soft-light', 'Soft Light'], ['difference', 'Difference'], ['exclusion', 'Exclusion'],
  ['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Color'], ['luminosity', 'Luminosity'],
];

const EFFECTS = {
  none: { label: 'None' },
  shadow: { label: 'Shadow', color: '#000000', opacity: 50, blur: 14, distance: 10, angle: 45 },
  lift: { label: 'Lift', intensity: 50 },
  outline: { label: 'Outline', color: '#14120f', thickness: 8 },
  hollow: { label: 'Hollow', thickness: 4 },
  splice: { label: 'Splice', color: '#42fa7f', thickness: 4, distance: 10, angle: 45 },
  echo: { label: 'Echo', color: '', distance: 14, angle: 45 },
  glitch: { label: 'Glitch', offset: 5, color1: '#00e1ff', color2: '#ff2bd1' },
  neon: { label: 'Neon', intensity: 60 },
  background: { label: 'Background', color: '#0b8433', roundness: 45, spread: 30, opacity: 100 },
};
function effectDefaults(type) {
  const { label, ...rest } = EFFECTS[type] || EFFECTS.none;
  return { type, ...JSON.parse(JSON.stringify(rest)) };
}
const ADJ_DEFAULTS = { brightness: 100, contrast: 100, saturate: 100, hue: 0, temperature: 0, blur: 0, grayscale: 0, sepia: 0, invert: 0, vignette: 0 };
const LOOKS = [
  { id: 'none', label: 'Original', adj: {} },
  { id: 'vivid', label: 'Vivid', adj: { saturate: 145, contrast: 110 } },
  { id: 'bright', label: 'Bright', adj: { brightness: 115, contrast: 104, saturate: 108 } },
  { id: 'warm', label: 'Warm', adj: { temperature: 35, saturate: 112, brightness: 103 } },
  { id: 'cool', label: 'Cool', adj: { temperature: -35, saturate: 105, contrast: 104 } },
  { id: 'vintage', label: 'Vintage', adj: { sepia: 48, contrast: 88, saturate: 82, brightness: 106, vignette: 30 } },
  { id: 'fade', label: 'Fade', adj: { contrast: 78, brightness: 112, saturate: 78 } },
  { id: 'dramatic', label: 'Dramatic', adj: { contrast: 135, saturate: 118, brightness: 92, vignette: 45 } },
  { id: 'mono', label: 'Mono', adj: { grayscale: 100, contrast: 110 } },
  { id: 'noir', label: 'Noir', adj: { grayscale: 100, contrast: 150, brightness: 88, vignette: 50 } },
  { id: 'dusk', label: 'Dusk', adj: { temperature: -20, hue: -12, saturate: 120, brightness: 96 } },
  { id: 'glow', label: 'Glow', adj: { brightness: 110, contrast: 92, saturate: 115, temperature: 18 } },
];
const FADES = [['none', 'None'], ['bottom', 'Bottom'], ['top', 'Top'], ['left', 'Left'], ['right', 'Right'], ['radial', 'Edges']];

const App = {
  doc: null,              // { name, artboards: [{ id, name, x, y, w, h, background }], active }
  layers: [],             // bottom → top, world coordinates; each layer belongs to one artboard (L.ab)
  groups: {},             // { gid: { name, collapsed } }
  sel: [],                // selected layer ids
  tool: 'move',
  view: { zoom: 1, panX: 0, panY: 0 },
  editingTextId: null,
  crop: null,             // { id, before } while cropping
  pen: null,              // in-progress pen / pencil path
  curve: null,            // in-progress Curvature tool path
  direct: { id: null, nodes: [] },
  marquee: null,
  guides: [],
  hoverId: null,
  artboardSelected: false,
  opts: {
    brush: { type: 'round', size: 24, hardness: 85, opacity: 100, flow: 100, smoothing: 35, pressure: true, color: '#0b8433' },
    eraser: { type: 'round', size: 48, hardness: 70, opacity: 100, flow: 100, smoothing: 20, pressure: true },
    restore: { type: 'round', size: 48, hardness: 70, opacity: 100, flow: 100, smoothing: 20, pressure: true },
    wand: { tolerance: 36, contiguous: true, mode: 'erase' },
    shape: { kind: 'rect' },
    pen: { stroke: '#14173a', strokeWidth: 4, fill: null },
    pencil: { stroke: '#0b8433', strokeWidth: 6, smoothing: 60 },
    snap: true,
    trimView: false,   // View: off shows everything, even what's outside the artboards; on trims to them
  },
  dirty: false,
  filePath: null,
  libId: null,            // id of this design in Your designs (library)
  libFolder: null,
  uploads: [],
};
/* View aids (remembered across sessions) */
const ViewAids = { rulers: false, grid: false, guides: true, snapGrid: true, lockGuides: false, ...store.get('viewAids', {}) };
Object.defineProperty(App, 'selectedId', {
  get() { return this.sel.length === 1 ? this.sel[0] : null; },
  set(v) { this.sel = v ? [v] : []; },
});

/* ---------- artboards ---------- */
function makeArtboard({ name = 'Artboard', x = 0, y = 0, w = 1080, h = 1080, background = '#ffffff', dpi = 0, unit = null, guides = [] } = {}) {
  const a = { id: uid('ab'), name, x, y, w: Math.round(w), h: Math.round(h), background, guides };
  if (dpi) a.dpi = dpi;
  if (unit === 'px' || unit === 'in' || unit === 'ft') a.unit = unit;
  return a;
}
/* print resolution: screen designs count as 96 pixels per inch */
const abDPI = (a) => a?.dpi || 96;
/* The unit an artboard's size is shown and typed in: the one it was set up in (px, in or ft). One with a print
   size and no unit saved (made before units were kept) shows feet for banners (4 ft and up), inches otherwise. */
function abUnit(a) {
  if (a?.unit === 'px' || a?.unit === 'in' || a?.unit === 'ft') return a.unit;
  if (!a?.dpi) return 'px';
  return Math.max(a.w, a.h) / a.dpi >= 48 ? 'ft' : 'in';
}
const ABUNIT_INCHES = { in: 1, ft: 12 };
/* pixels in one of the artboard's units (1 for pixels) */
const abUnitPx = (a, u = abUnit(a)) => (u === 'px' ? 1 : abDPI(a) * ABUNIT_INCHES[u]);
const abNum = (v) => String(Math.round(v * 100) / 100);
/* "24 × 36 in", "2 × 6 ft" or "1080 × 1080 px" (for a size other than the artboard's own, pass w and h) */
function abSizeLabel(a, w = a.w, h = a.h) {
  const u = abUnit(a);
  if (u === 'px') return `${Math.round(w)} × ${Math.round(h)} px`;
  const k = abUnitPx(a, u);
  return `${abNum(w / k)} × ${abNum(h / k)} ${u}`;
}
function AB() { if (!App.doc) return null; return App.doc.artboards.find((a) => a.id === App.doc.active) || App.doc.artboards[0]; }
function getAB(id) { return App.doc?.artboards.find((a) => a.id === id) || null; }
function abOf(L) { return getAB(L.ab) || AB(); }
function abAt(x, y) {
  const list = App.doc?.artboards || [];
  for (let i = list.length - 1; i >= 0; i--) { const a = list[i]; if (x >= a.x && x <= a.x + a.w && y >= a.y && y <= a.y + a.h) return a; }
  return null;
}
function setActiveAB(id) {
  if (!App.doc || App.doc.active === id) return;
  App.doc.active = id;
  if (typeof UI !== 'undefined') { UI.refreshLayers?.(); UI.refreshProps?.(true); UI.refreshDocInfo?.(); }
}
function nextArtboardSpot(w, h) {
  const list = App.doc.artboards;
  if (!list.length) return { x: 0, y: 0 };
  const right = list.reduce((m, a) => (a.x + a.w > m.x + m.w ? a : m), list[0]);
  return { x: right.x + right.w + Math.max(80, Math.round(Math.min(w, h) * 0.12)), y: right.y };
}
/* a spot for a new w×h artboard beside artboard a (side: top, right, bottom or left), the usual gap away; if another
   artboard is in the way, it goes past that one, further the same way */
function artboardSpotBeside(a, side, w = a.w, h = a.h) {
  const gap = Math.max(80, Math.round(Math.min(w, h) * 0.12)), m = gap / 2 - 1;
  const r = { x: a.x, y: a.y, w, h };
  if (side === 'right') r.x = a.x + a.w + gap;
  else if (side === 'left') r.x = a.x - gap - w;
  else if (side === 'bottom') r.y = a.y + a.h + gap;
  else r.y = a.y - gap - h;
  const near = (b) => r.x < b.x + b.w + m && b.x < r.x + r.w + m && r.y < b.y + b.h + m && b.y < r.y + r.h + m;
  for (let i = 0; i < 500; i++) {
    const b = App.doc.artboards.find(near);
    if (!b) break;
    if (side === 'right') r.x = b.x + b.w + gap;
    else if (side === 'left') r.x = b.x - gap - w;
    else if (side === 'bottom') r.y = b.y + b.h + gap;
    else r.y = b.y - gap - h;
  }
  return { x: Math.round(r.x), y: Math.round(r.y) };
}
const abCenter = (a = AB()) => ({ x: a.x + a.w / 2, y: a.y + a.h / 2 });
const abMin = (a = AB()) => Math.min(a.w, a.h);
function layersOf(abId) { return App.layers.filter((l) => l.ab === abId); }

/* ---------- layer factories ---------- */
function baseLayer(type, name) {
  const a = AB();
  const c = a ? abCenter(a) : { x: 0, y: 0 };
  return { id: uid(), type, name, visible: true, locked: false, opacity: 1, blend: 'source-over', cx: c.x, cy: c.y, w: 100, h: 100, rot: 0, flipX: false, flipY: false, ab: a?.id || null, group: null };
}
function makeImageLayer(canvas, name = 'Photo', fit = true) {
  const L = baseLayer('image', name);
  Object.assign(L, { src: canvas, mask: null, adj: { ...ADJ_DEFAULTS }, look: 'none', crop: null, frame: null, frameBorder: { width: 0, color: '#ffffff' }, fade: { type: 'none', amount: 45 }, placeholder: false, fx: [], shadow: null });
  let w = canvas.width, h = canvas.height;
  const a = AB();
  if (fit && a) { const s = Math.min(1, (a.w * 0.9) / w, (a.h * 0.9) / h); w *= s; h *= s; }
  L.w = w; L.h = h;
  return L;
}
function makeDrawingLayer() {
  const a = AB();
  const L = makeImageLayer(newCanvas(a.w, a.h), 'Drawing', false);
  L.drawing = true;
  L.src.__hasAlpha = true;
  return L;
}
const TEXT_DEFAULTS = { text: 'Your text', font: 'Montserrat', size: 72, weight: 700, italic: false, upper: false, color: '#ffffff', align: 'center', tracking: 0, lineHeight: 1.15, curve: 0, warp: null, pathText: null };
const textOnPath = (L) => !!(L.pathText && L.pathText.shape && L.pathText.shape !== 'none' && (L.pathText.shape !== 'custom' || (Array.isArray(L.pathText.pts) && L.pathText.pts.length > 1)));
function makeTextLayer(props = {}) {
  const L = baseLayer('text', 'Text');
  Object.assign(L, JSON.parse(JSON.stringify(TEXT_DEFAULTS)), { effect: effectDefaults('none') }, JSON.parse(JSON.stringify(props)));
  if (!L.effect || !L.effect.type) L.effect = effectDefaults('none');
  measureTextLayer(L);
  L.name = textLayerName(L);
  ensureFontLoaded(L.font, L.weight, L.italic);
  return L;
}
function textLayerName(L) { const t = stripListCodes(L.text).replace(/\s+/g, ' ').trim(); return t ? (t.length > 24 ? t.slice(0, 24) + '…' : t) : 'Text'; }
const SHAPE_KINDS = [['rect', 'Rectangle'], ['ellipse', 'Ellipse'], ['triangle', 'Triangle'], ['star', 'Star'], ['polygon', 'Polygon'], ['arrow', 'Arrow'], ['line', 'Line']];
function makeShapeLayer(kind = 'rect', props = {}) {
  const L = baseLayer('shape', (SHAPE_KINDS.find((k) => k[0] === kind) || ['', 'Shape'])[1]);
  Object.assign(L, {
    shape: kind,
    fill: { type: 'solid', color: '#19b34d', color2: '#0b8433', angle: 90 },
    stroke: '#14173a', strokeWidth: 0, radius: 0, points: 5, sides: 6,
    w: 320, h: kind === 'line' ? 12 : 320,
  });
  Object.assign(L, JSON.parse(JSON.stringify(props)));
  return L;
}
function makeVectorLayer({ paths, vw, vh, cx, cy, w, h, name = 'Vector', ...rest }) {
  const L = baseLayer('vector', name);
  Object.assign(L, { paths, vw: Math.max(0.01, vw), vh: Math.max(0.01, vh), w: w ?? vw, h: h ?? vh }, rest);
  if (cx != null) L.cx = cx;
  if (cy != null) L.cy = cy;
  return L;
}
const FRAME_KINDS = [['rect', 'Square'], ['rounded', 'Rounded'], ['circle', 'Circle'], ['arch', 'Arch'], ['pill', 'Pill'], ['heart', 'Heart'], ['star', 'Star'], ['hexagon', 'Hexagon'], ['diamond', 'Diamond'], ['blob', 'Blob']];
function framePlaceholderCanvas() {
  const c = newCanvas(800, 800);
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 800, 800);
  g.addColorStop(0, '#eafdf0'); g.addColorStop(1, '#d0f8dc');
  x.fillStyle = g; x.fillRect(0, 0, 800, 800);
  x.strokeStyle = '#42fa7f'; x.lineWidth = 10; x.lineJoin = 'round'; x.lineCap = 'round';
  x.strokeRect(300, 320, 200, 150);
  x.beginPath(); x.moveTo(305, 450); x.lineTo(370, 390); x.lineTo(420, 435); x.lineTo(450, 408); x.lineTo(495, 450); x.stroke();
  x.beginPath(); x.arc(450, 365, 15, 0, Math.PI * 2); x.stroke();
  x.fillStyle = '#19b34d'; x.font = '600 34px Satoshi, "Plus Jakarta Sans", system-ui, sans-serif'; x.textAlign = 'center';
  x.fillText('Drop a photo here', 400, 540);
  return c;
}
function makeFrameLayer(kind = 'circle') {
  const a = AB();
  const L = makeImageLayer(framePlaceholderCanvas(), 'Frame', false);
  const s = Math.round(abMin(a) * 0.5);
  L.w = kind === 'pill' ? s * 0.62 : s; L.h = kind === 'arch' || kind === 'pill' ? s * 1.25 : s;
  L.frame = kind; L.placeholder = true;
  coverCrop(L);
  return L;
}

/* Crop helpers (crop rect is in source pixels; null = whole image) */
function imgCrop(L) { return L.crop || { x: 0, y: 0, w: L.src.width, h: L.src.height }; }
function coverCrop(L) {
  const sw = L.src.width, sh = L.src.height, ar = L.w / L.h;
  let w = sw, h = sw / ar;
  if (h > sh) { h = sh; w = sh * ar; }
  L.crop = { x: (sw - w) / 2, y: (sh - h) / 2, w, h };
}
function fillFrameWith(L, canvas, name) {
  L.src = canvas; L.mask = null; L.placeholder = false; L._cache = null;
  if (name) L.name = name;
  coverCrop(L);
}
/* A photo inside a frame: zoom 1 fills the frame edge to edge (cover). Lower zooms show more of the photo,
   down to all of it (fit); the crop box may then reach past the photo and the frame shows the gap. */
const FRAME_ZOOM_MAX = 6;
function frameCoverW(L) { return Math.min(L.src.width, L.src.height * (L.w / L.h)); }
function frameFitZoom(L) { const ar = L.w / L.h; return Math.min(L.src.width, L.src.height * ar) / Math.max(L.src.width, L.src.height * ar); }
function frameZoom(L) { return frameCoverW(L) / imgCrop(L).w; }
function clampFrameCrop(L) {
  const c = L.crop, sw = L.src.width, sh = L.src.height;
  c.x = clamp(c.x, Math.min(0, sw - c.w), Math.max(0, sw - c.w));
  c.y = clamp(c.y, Math.min(0, sh - c.h), Math.max(0, sh - c.h));
}
function setFrameZoom(L, z, center) {
  const ar = L.w / L.h;
  z = clamp(z, frameFitZoom(L), FRAME_ZOOM_MAX);
  const c = imgCrop(L);
  const cx = center ? center.x : c.x + c.w / 2, cy = center ? center.y : c.y + c.h / 2;
  const w = frameCoverW(L) / z, h = w / ar;
  L.crop = { x: cx - w / 2, y: cy - h / 2, w, h };
  clampFrameCrop(L);
}
function fitFrame(L) { setFrameZoom(L, 0, { x: L.src.width / 2, y: L.src.height / 2 }); }
/* after a frame changes size: keep the photo at the same scale and spot, and keep it filling if it did */
function refitFrame(L, c0, w0, h0) {
  if (!c0 || !w0 || !h0) { coverCrop(L); return; }
  const z0 = Math.min(L.src.width, L.src.height * w0 / h0) / c0.w;
  let z = frameCoverW(L) / (L.w * (c0.w / w0));
  if (z0 >= 0.999) z = Math.max(z, 1);
  setFrameZoom(L, z, { x: c0.x + c0.w / 2, y: c0.y + c0.h / 2 });
}

/* ---------- text measurement ---------- */
const _mc = document.createElement('canvas').getContext('2d');
function fontCss(L, size) {
  return `${L.italic ? 'italic ' : ''}${L.weight} ${size}px "${L.font}", ${fontFallback(L.font)}`;
}
function textString(L) { return L.upper ? (L.text || '').toUpperCase() : (L.text || ''); }
function trackingPx(L) { return (L.tracking / 1000) * L.size; }
function measureTextLayer(L) {
  const ctx = _mc;
  ctx.font = fontCss(L, L.size);
  const ls = trackingPx(L);
  ctx.letterSpacing = '0px';
  const m = ctx.measureText('Mgjy');
  const asc = m.fontBoundingBoxAscent ?? L.size * 0.8;
  const desc = m.fontBoundingBoxDescent ?? L.size * 0.25;
  const lh = L.size * L.lineHeight;
  const lay = { asc, desc, lh, lines: [], glyphs: null };
  const str = textString(L);
  const measure = (s) => {
    if (!s) return 0;
    ctx.letterSpacing = ls + 'px';
    const w = ctx.measureText(s).width;
    ctx.letterSpacing = '0px';
    return Math.max(0, w - ls);
  };
  const onPath = textOnPath(L) && typeof pathTextPlace === 'function';
  if (onPath || Math.abs(L.curve) >= 1) {
    const chars = Array.from(stripListCodes(str).replace(/\t/g, '').replace(/\n+/g, ' '));
    const advs = chars.map((ch, i) => ctx.measureText(ch).width + (i < chars.length - 1 ? ls : 0));
    const T = Math.max(1, advs.reduce((a, b) => a + b, 0));
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    let glyphs = [];
    const placed = onPath ? pathTextPlace(L, chars, advs) : null;
    if (placed) { glyphs = placed.glyphs; lay.guide = placed.guide; lay.guideClosed = placed.closed; }
    else {
      const c = clamp(L.curve, -100, 100) / 100;
      const A = Math.abs(c) * 1.94 * Math.PI;
      const R = T / A;
      const up = c > 0;
      let s = 0;
      chars.forEach((ch, i) => {
        const th = -A / 2 + (s + advs[i] / 2) / R;
        s += advs[i];
        glyphs.push({ ch, x: R * Math.sin(th), y: up ? -R * Math.cos(th) : R * Math.cos(th), rot: up ? th : -th, adv: advs[i] });
      });
    }
    glyphs.forEach(({ x, y, rot }, i) => {
      const hw = advs[i] / 2;
      for (const [gx, gy] of [[-hw, -asc], [hw, -asc], [-hw, desc], [hw, desc]]) {
        const px = x + gx * Math.cos(rot) - gy * Math.sin(rot);
        const py = y + gx * Math.sin(rot) + gy * Math.cos(rot);
        minX = Math.min(minX, px); maxX = Math.max(maxX, px); minY = Math.min(minY, py); maxY = Math.max(maxY, py);
      }
    });
    if (!glyphs.length) { minX = maxX = minY = maxY = 0; }
    const mx = (minX + maxX) / 2, my = (minY + maxY) / 2;
    glyphs.forEach((g) => { g.x -= mx; g.y -= my; });
    if (lay.guide) { lay.guide = lay.guide.map(([x, y]) => [x - mx, y - my]); lay.pathShift = [mx, my]; }
    lay.glyphs = glyphs;
    L.w = Math.max(8, maxX - minX); L.h = Math.max(8, maxY - minY);
  } else layoutTextLines(L, lay, ctx, str, measure, ls);
  if (typeof textShapeLayout === 'function') textShapeLayout(L, lay);
  L._layout = lay;
  L._layoutKey = layoutKey(L);
  return lay;
}
/* ---------- text boxes: wrapping, lists, alignment ----------
   A text box is either as wide as its longest line (boxW empty) or a fixed width you set with its side
   handles (boxW), where lines wrap at word breaks. Each line of the text is a paragraph; tabs at its start
   indent it one level each. Lists put a bullet, number, roman numeral or letter before each paragraph,
   counting each level separately. Every line knows which part of the text it shows (start/end), so the
   on-canvas editor can put the cursor in exactly the right place. */
const LIST_STYLES = [
  ['none', 'None'], ['disc', '•  Bullets'], ['circle', '◦  Hollow bullets'], ['square', '▪  Square bullets'], ['dash', '–  Dashes'], ['check', '✓  Checkmarks'], ['arrow', '➤  Arrows'],
  ['decimal', '1.  Numbers'], ['decimal-paren', '1)  Numbers'], ['upper-roman', 'I.  Roman numerals'], ['lower-roman', 'i.  Small roman numerals'], ['upper-alpha', 'A.  Letters'], ['lower-alpha', 'a.  Small letters'],
];
const BULLET_LISTS = new Set(['disc', 'circle', 'square', 'dash', 'check', 'arrow']);
/* Each list item carries an invisible code right after its tabs: one of the variation selectors U+FE00–FE0B,
   which draw nothing anywhere. So the list type travels with the text (undo, copy and paste, Enter all keep it).
   A numbered item that starts a list from another number ("3. ") has that number after its code, written in
   base 4 with U+FE0C–FE0F, which are just as invisible. */
const LIST_CODES = ['disc', 'circle', 'square', 'dash', 'check', 'arrow', 'decimal', 'decimal-paren', 'upper-roman', 'lower-roman', 'upper-alpha', 'lower-alpha'];
const listCode = (style) => (LIST_CODES.includes(style) ? String.fromCharCode(0xfe00 + LIST_CODES.indexOf(style)) : '');
function listCodeStyle(ch) { const n = ch ? ch.charCodeAt(0) - 0xfe00 : -1; return n >= 0 && n < LIST_CODES.length ? LIST_CODES[n] : null; }
const LIST_CODE_RE = /[\uFE00-\uFE0F]/;
const isStartDigit = (c) => c >= 0xfe0c && c <= 0xfe0f;
function listStartCode(n) { n = Math.min(3999, Math.round(+n || 0)); if (n <= 1) return ''; let s = ''; while (n > 0) { s = String.fromCharCode(0xfe0c + (n % 4)) + s; n = Math.floor(n / 4); } return s; }
/* the parts of a paragraph's hidden start: tabs (its level), then the list code, then the start number */
function paraParts(p) {
  let tabs = 0; while (tabs < 6 && p[tabs] === '\t') tabs++;
  const style = listCodeStyle(p[tabs]);
  let end = tabs + (style ? 1 : 0), start = 0;
  if (style) while (end < p.length && isStartDigit(p.charCodeAt(end))) { start = start * 4 + p.charCodeAt(end) - 0xfe0c; end++; }
  return { tabs, style, start, prefix: end };
}
function paraPrefix(p) { return paraParts(p).prefix; }
function paraListStyle(p) { return paraParts(p).style; }
/* give a paragraph a list style (or none), keeping its level, and its start number if it stays numbered */
function setParaList(p, style) {
  const q = paraParts(p);
  const keep = style && !BULLET_LISTS.has(style) && q.start > 1 ? listStartCode(q.start) : '';
  return p.slice(0, q.tabs) + listCode(style) + (listCode(style) ? keep : '') + p.slice(q.prefix);
}
/* the number a numbered item restarts from (0 when it just carries on) */
function setParaStart(p, n) { const q = paraParts(p); if (!q.style) return p; return p.slice(0, q.tabs + 1) + listStartCode(n) + p.slice(q.prefix); }
const stripListCodes = (t) => String(t || '').replace(/[\uFE00-\uFE0F]/g, '');
const listOn = (L) => !!L.list && L.list !== 'none';
/* nested levels change the marker, like a word processor: • ◦ ▪ for bullets, 1. a. i. for numbers */
function listStyleAt(base, level) {
  if (!base || base === 'none' || !level) return base || 'none';
  if (BULLET_LISTS.has(base)) { const cyc = ['disc', 'circle', 'square']; const i = cyc.indexOf(base); return i < 0 ? base : cyc[(i + level) % 3]; }
  const cyc = ['decimal', 'lower-alpha', 'lower-roman'];
  const norm = base === 'decimal-paren' ? 'decimal' : base.replace('upper-', 'lower-');
  return cyc[(Math.max(0, cyc.indexOf(norm)) + level) % 3];
}
function toRoman(n) {
  const t = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let s = ''; n = Math.max(1, Math.min(3999, Math.floor(n)));
  for (const [v, r] of t) while (n >= v) { s += r; n -= v; }
  return s;
}
function toAlpha(n) { let s = ''; n = Math.max(1, Math.floor(n)); while (n > 0) { n--; s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26); } return s; }
function listMarkerText(style, n) {
  switch (style) {
    case 'decimal': return n + '.';
    case 'decimal-paren': return n + ')';
    case 'upper-roman': return toRoman(n) + '.';
    case 'lower-roman': return toRoman(n).toLowerCase() + '.';
    case 'upper-alpha': return toAlpha(n) + '.';
    case 'lower-alpha': return toAlpha(n).toLowerCase() + '.';
    default: return '';
  }
}
/* bullet shapes as path data, so the screen, exports and Create outlines all draw the same thing.
   (x, y) is the left end of the bullet on the baseline; s is the font size. */
function bulletPathD(kind, x, y, s) {
  const f = (n) => Math.round(n * 1000) / 1000;
  const circ = (cx, cy, r, ccw) => {
    const k = 0.5523 * r;
    return ccw
      ? `M${f(cx + r)} ${f(cy)}C${f(cx + r)} ${f(cy - k)} ${f(cx + k)} ${f(cy - r)} ${f(cx)} ${f(cy - r)}C${f(cx - k)} ${f(cy - r)} ${f(cx - r)} ${f(cy - k)} ${f(cx - r)} ${f(cy)}C${f(cx - r)} ${f(cy + k)} ${f(cx - k)} ${f(cy + r)} ${f(cx)} ${f(cy + r)}C${f(cx + k)} ${f(cy + r)} ${f(cx + r)} ${f(cy + k)} ${f(cx + r)} ${f(cy)}Z`
      : `M${f(cx + r)} ${f(cy)}C${f(cx + r)} ${f(cy + k)} ${f(cx + k)} ${f(cy + r)} ${f(cx)} ${f(cy + r)}C${f(cx - k)} ${f(cy + r)} ${f(cx - r)} ${f(cy + k)} ${f(cx - r)} ${f(cy)}C${f(cx - r)} ${f(cy - k)} ${f(cx - k)} ${f(cy - r)} ${f(cx)} ${f(cy - r)}C${f(cx + k)} ${f(cy - r)} ${f(cx + r)} ${f(cy - k)} ${f(cx + r)} ${f(cy)}Z`;
  };
  const rect = (x0, y0, w, h) => `M${f(x0)} ${f(y0)}H${f(x0 + w)}V${f(y0 + h)}H${f(x0)}Z`;
  const mid = y - s * 0.3;           // about halfway up a lowercase letter
  switch (kind) {
    case 'disc': return circ(x + s * 0.16, mid, s * 0.16);
    case 'circle': return circ(x + s * 0.16, mid, s * 0.16) + circ(x + s * 0.16, mid, s * 0.1, true);
    case 'square': return rect(x + s * 0.02, mid - s * 0.14, s * 0.28, s * 0.28);
    case 'dash': return rect(x, mid - s * 0.04, s * 0.42, s * 0.08);
    case 'check': return `M${f(x)} ${f(mid)}L${f(x + s * 0.09)} ${f(mid - s * 0.09)}L${f(x + s * 0.17)} ${f(mid - s * 0.01)}L${f(x + s * 0.4)} ${f(mid - s * 0.24)}L${f(x + s * 0.49)} ${f(mid - s * 0.15)}L${f(x + s * 0.17)} ${f(mid + s * 0.17)}Z`;
    case 'arrow': return `M${f(x)} ${f(mid - s * 0.19)}L${f(x + s * 0.42)} ${f(mid)}L${f(x)} ${f(mid + s * 0.19)}L${f(x + s * 0.1)} ${f(mid)}Z`;
    default: return '';
  }
}
const BULLET_W = { disc: 0.32, circle: 0.32, square: 0.32, dash: 0.42, check: 0.49, arrow: 0.42 };
const _bulletPaths = new Map();
function bulletPath2D(kind, s) {
  const k = kind + '|' + s;
  let p = _bulletPaths.get(k);
  if (!p) { p = new Path2D(bulletPathD(kind, 0, 0, s)); if (_bulletPaths.size > 200) _bulletPaths.clear(); _bulletPaths.set(k, p); }
  return p;
}
function layoutTextLines(L, lay, ctx, str, measure, ls) {
  const raw = L.text || '';
  const s = L.size, lh = lay.lh;
  const fixed = L.boxW > 0 ? Math.max(s * 0.6, L.boxW) : 0;
  const align = L.align || 'center';
  const inline = align === 'center' || align === 'right';
  const boxList = listOn(L) ? L.list : null;       // older designs: one list style for the whole box
  const step = s * 1.5, gap = s * 0.42;
  const adv = (t) => { ctx.letterSpacing = ls + 'px'; const w = ctx.measureText(t).width; ctx.letterSpacing = '0px'; return w; };
  const markerW = (m) => (m.kind === 'shape' ? s * (BULLET_W[m.shape] || 0.32) : (ctx.letterSpacing = '0px', ctx.measureText(m.text).width));
  // paragraphs, their levels and markers
  const paras = [];
  let at = 0;
  const counters = [], counted = [];
  str.split('\n').forEach((p, pi) => {
    // tabs, then a hidden code that makes this paragraph a list item (see paraParts)
    const { tabs: level, style: code, start: startAt, prefix } = paraParts(p);
    const start = at + prefix, body = p.slice(prefix);
    const editing = L._editPara === pi;
    const base = code || (boxList && (body.trim() || editing) ? boxList : null);
    let marker = null;
    if (base) {
      const style = listStyleAt(base, level);
      const numbered = !BULLET_LISTS.has(style);
      counters.length = level + 1; counted.length = level + 1;
      if (counted[level] !== style) counters[level] = 0;     // a different kind of list starts its own count
      counted[level] = style;
      if (numbered) counters[level] = startAt > 1 ? startAt : (counters[level] || (level === 0 ? Math.max(1, +L.listStart || 1) : 1) - 1) + 1;
      else counters[level] = 0;
      marker = !numbered ? { kind: 'shape', shape: style } : { kind: 'text', text: listMarkerText(style, counters[level]) };
      if (marker.kind === 'text' && L.upper) marker.text = marker.text.toUpperCase();
      marker.w = markerW(marker);
    } else { counters.length = level; counted.length = level; }   // a plain paragraph ends the numbering at its level
    paras.push({ i: pi, level, start, prefix, body, marker, list: !!base });
    at += p.length + 1;
  });
  // the gutter that holds the markers, wide enough for the widest one at each level; plain paragraphs aren't indented
  const gutter = [];
  if (!inline) for (const p of paras) if (p.list) { const w = p.marker ? p.marker.w + gap : s * 0.8 + gap; gutter[p.level] = Math.max(gutter[p.level] || 0, w); }
  const indentOf = (p) => p.level * step + (p.list && !inline ? (gutter[p.level] || s * 0.8 + gap) : 0);
  // break each paragraph into lines
  const lines = [];
  for (const p of paras) {
    const left = indentOf(p);
    const first0 = p.marker && inline ? p.marker.w + gap : 0;
    const avail = (first) => (fixed ? Math.max(s * 0.5, fixed - left - (first ? first0 : 0)) : Infinity);
    const text = p.body;
    const push = (a, b, first, last) => {
      const t = text.slice(a, b).replace(/\s+$/, '');
      lines.push({ text: t, start: p.start + a, end: p.start + a + t.length, para: p.i, level: p.level, prefix: p.prefix, first, last, left, marker: first ? p.marker : null, width: measure(t) });
    };
    if (!fixed || !text) { push(0, text.length, true, true); continue; }
    // greedy word wrap; a word wider than the box breaks between letters
    let a = 0, first = true;
    const re = /\s*\S+\s*|\s+$/y;
    while (a < text.length) {
      const room = avail(first);
      let fit = a, m;
      re.lastIndex = a;
      while (fit < text.length && (m = re.exec(text))) {
        const end = re.lastIndex, inkEnd = end - (m[0].length - m[0].trimEnd().length);
        if (measure(text.slice(a, inkEnd)) <= room || !text.slice(a, inkEnd).trim()) fit = end; else break;
      }
      if (fit === a) {
        let e = a + 1;
        while (e < text.length && !/\s/.test(text[e]) && measure(text.slice(a, e + 1)) <= room) e++;
        fit = e;
      }
      push(a, fit, first, fit >= text.length);
      a = fit; first = false;
    }
  }
  // the box width
  let W = fixed;
  if (!W) {
    W = 8;
    for (const ln of lines) W = Math.max(W, ln.left + (ln.marker && inline ? ln.marker.w + gap : 0) + ln.width);
  }
  // place each line and its pieces
  const spaceW = Math.max(0.5, adv(' '));
  lines.forEach((ln, i) => {
    ln.top = i * lh;
    const pre = ln.marker && inline ? ln.marker.w + gap : 0;
    const room = W - ln.left;
    let x0 = ln.left;
    if (align === 'center') x0 = ln.left + (room - pre - ln.width) / 2;
    else if (align === 'right') x0 = W - ln.width - pre;
    x0 += pre;
    ln.x = x0;
    ln.segs = [{ t: ln.text, x: x0, s: ln.start }];
    if (align === 'justify' && fixed && !ln.last && /\s/.test(ln.text)) {
      // stretch the spaces so the line reaches both edges
      const words = []; const re = /\S+/g; let m;
      while ((m = re.exec(ln.text))) words.push({ t: m[0], i: m.index });
      if (words.length > 1) {
        const ink = words.reduce((sum, w) => sum + measure(w.t), 0);
        const extra = (room - ink) / (words.length - 1);
        if (extra > 0 && extra < s * 4) {
          let x = ln.left;
          ln.segs = words.map((w) => { const g = { t: w.t, x, s: ln.start + w.i }; x += measure(w.t) + extra; return g; });
          ln.width = room;
        }
      }
    }
    if (ln.marker) ln.marker.x = inline ? x0 - pre : ln.left - gap - ln.marker.w;
  });
  lay.lines = lines;
  lay.spaceW = spaceW;
  L.w = Math.max(8, W);
  L.h = Math.max(lh, lines.length * lh);
}
/* the baseline of a line, in the layer's own coordinates */
function lineBaseline(L, lay, ln) { return -L.h / 2 + ln.top + (lay.lh - (lay.asc + lay.desc)) / 2 + lay.asc; }
/* underline and strikethrough bars for a line: [x, y, w, h] in layer coordinates */
function textDecorations(L, lay, ln) {
  const out = [];
  if (!(L.underline || L.strike) || !ln.text) return out;
  const x0 = -L.w / 2 + ln.segs[0].x;
  const last = ln.segs[ln.segs.length - 1];
  _mc.font = fontCss(L, L.size);
  _mc.letterSpacing = trackingPx(L) + 'px';
  const lastW = _mc.measureText(last.t).width - trackingPx(L);
  _mc.letterSpacing = '0px';
  const x1 = -L.w / 2 + last.x + lastW;
  const base = lineBaseline(L, lay, ln);
  const th = Math.max(0.6, L.size * 0.06);
  if (L.underline) out.push([x0, base + L.size * 0.1, x1 - x0, th]);
  if (L.strike) out.push([x0, base - L.size * 0.3 - th / 2, x1 - x0, th]);
  return out;
}
function layoutKey(L) {
  const w = L.warp && L.warp.type && L.warp.type !== 'none' ? `${L.warp.type},${L.warp.bend},${L.warp.h},${L.warp.v},${typeof TextOutlines !== 'undefined' ? TextOutlines.epoch : 0}` : '';
  const p = textOnPath(L) ? JSON.stringify(L.pathText) : '';
  return [L.text, L.font, L.size, L.weight, L.italic, L.upper, L.tracking, L.lineHeight, L.curve, L.align, w, p, _fontEpoch, L.boxW || 0, L.list || '', L.listStart || 1, L._editPara ?? -1].join('|');
}
function textLayout(L) { if (!L._layout || L._layoutKey !== layoutKey(L)) measureTextLayer(L); return L._layout; }
function remeasureText(L) {
  const oldW = L.w, oldH = L.h;
  measureTextLayer(L);
  const dw = L.w - oldW;
  let shift = 0;
  if (Math.abs(L.curve) < 1 && !textOnPath(L) && !L._layout?.warped) { if (L.align === 'left' || L.align === 'justify') shift = dw / 2; else if (L.align === 'right') shift = -dw / 2; }
  const dh = textOnPath(L) || L._layout?.warped ? 0 : (L.h - oldH) / 2;
  const cos = Math.cos(L.rot * DEG), sin = Math.sin(L.rot * DEG);
  const sx = L.flipX ? -1 : 1;
  L.cx += shift * sx * cos - dh * sin;
  L.cy += shift * sx * sin + dh * cos;
}

let _fontEpoch = 0;
const _fontLoads = new Map();
function ensureFontLoaded(font, weight = 400, italic = false) {
  if (!document.fonts || !document.fonts.load) return Promise.resolve();
  const key = `${font}|${weight}|${italic}`;
  if (_fontLoads.has(key)) return _fontLoads.get(key);
  const p = document.fonts.load(`${italic ? 'italic ' : ''}${weight} 40px "${font}"`).then((faces) => {
    if (faces && faces.length) {
      _fontEpoch++;
      for (const L of App.layers) if (L.type === 'text' && L.font === font) remeasureText(L);
      if (typeof requestRender === 'function') requestRender();
      if (typeof UI !== 'undefined') UI.syncProps?.();
    } else _fontLoads.delete(key);
  }).catch(() => { _fontLoads.delete(key); });
  _fontLoads.set(key, p);
  return p;
}

/* ---------- geometry ---------- */
function layerCorners(L) {
  const c = Math.cos(L.rot * DEG), s = Math.sin(L.rot * DEG);
  const hw = L.w / 2, hh = L.h / 2;
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => ({ x: L.cx + x * c - y * s, y: L.cy + x * s + y * c }));
}
function layerAABB(L) {
  const pts = layerCorners(L);
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
function unionBounds(list) {
  if (!list.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of list) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
function selectionBounds(layers = selectedLayers()) { return unionBounds(layers.map(layerAABB)); }
function docToLocal(L, px, py) {
  const dx = px - L.cx, dy = py - L.cy;
  const c = Math.cos(-L.rot * DEG), s = Math.sin(-L.rot * DEG);
  let x = dx * c - dy * s, y = dx * s + dy * c;
  if (L.flipX) x = -x;
  if (L.flipY) y = -y;
  return { x, y };
}
function localToDoc(L, x, y) {
  if (L.flipX) x = -x;
  if (L.flipY) y = -y;
  const c = Math.cos(L.rot * DEG), s = Math.sin(L.rot * DEG);
  return { x: L.cx + x * c - y * s, y: L.cy + x * s + y * c };
}
function docToSrc(L, px, py) {
  const p = docToLocal(L, px, py);
  const c = imgCrop(L);
  return { x: c.x + (p.x + L.w / 2) * (c.w / L.w), y: c.y + (p.y + L.h / 2) * (c.h / L.h), scale: c.w / L.w };
}
function hitLayer(L, px, py, pad = 0) {
  const p = docToLocal(L, px, py);
  const extra = L.type === 'shape' && L.shape === 'line' ? Math.max(pad, 8) : pad;
  return Math.abs(p.x) <= L.w / 2 + extra && Math.abs(p.y) <= L.h / 2 + extra;
}
const rectsIntersect = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/* ---------- layer & selection access ---------- */
const getLayer = (id) => App.layers.find((l) => l.id === id) || null;
const layerIndex = (id) => App.layers.findIndex((l) => l.id === id);
function selectedLayers() { return App.sel.map(getLayer).filter(Boolean); }
function selectedLayer() { return App.sel.length === 1 ? getLayer(App.sel[0]) : null; }
const isSelected = (id) => App.sel.includes(id);
function groupMembers(gid) { return gid ? App.layers.filter((l) => l.group === gid) : []; }
function expandGroups(ids) {
  const out = [];
  for (const id of ids) {
    const L = getLayer(id);
    if (!L) continue;
    if (L.group && App.groups[L.group]) { for (const m of groupMembers(L.group)) if (!out.includes(m.id)) out.push(m.id); }
    else if (!out.includes(id)) out.push(id);
  }
  return out;
}
function setSelection(ids, { expand = true } = {}) {
  App.sel = expand ? expandGroups(ids) : ids.filter((id) => getLayer(id));
  const first = getLayer(App.sel[0]);
  if (first && first.ab && App.doc.active !== first.ab) setActiveAB(first.ab);
  App.artboardSelected = false;
}
/* The group the selection exactly matches, if any */
function selectionGroup() {
  const Ls = selectedLayers();
  if (Ls.length < 2) return null;
  const g = Ls[0].group;
  if (!g || !Ls.every((l) => l.group === g)) return null;
  return groupMembers(g).length === Ls.length ? g : null;
}

function addLayer(L, { select = true, index } = {}) {
  if (!L.ab && AB()) L.ab = AB().id;
  let i = index;
  if (i == null) {
    const idx = App.sel.map(layerIndex).filter((n) => n >= 0);
    i = idx.length ? Math.max(...idx) + 1 : App.layers.length;
  }
  App.layers.splice(i, 0, L);
  if (select) setSelection([L.id], { expand: false });
  return L;
}
function removeLayer(id) {
  const i = layerIndex(id);
  if (i < 0) return;
  App.layers.splice(i, 1);
  App.sel = App.sel.filter((s) => s !== id);
  cleanupGroups();
}
function cleanupGroups() {
  for (const gid of Object.keys(App.groups)) {
    const m = groupMembers(gid);
    if (m.length < 2) { for (const l of m) l.group = null; delete App.groups[gid]; }
  }
}
function duplicateLayers(ids, offset = 24) {
  const Ls = ids.map(getLayer).filter(Boolean).sort((a, b) => layerIndex(a.id) - layerIndex(b.id));
  const gmap = {};
  const out = [];
  let insertAt = Math.max(...Ls.map((l) => layerIndex(l.id))) + 1;
  for (const L of Ls) {
    const D = cloneLayerState(L);
    D.id = uid();
    D.name = L.name.endsWith(' copy') ? L.name : L.name + ' copy';
    D.cx += offset; D.cy += offset;
    if (L.group) {
      if (!gmap[L.group]) { gmap[L.group] = uid('g'); App.groups[gmap[L.group]] = { name: (App.groups[L.group]?.name || 'Group') + ' copy', collapsed: false }; }
      D.group = gmap[L.group];
    }
    App.layers.splice(insertAt++, 0, D);
    out.push(D.id);
  }
  cleanupGroups();
  setSelection(out, { expand: false });
  return out;
}
function moveLayerTo(id, j) {
  const i = layerIndex(id);
  if (i < 0) return;
  const [L] = App.layers.splice(i, 1);
  App.layers.splice(clamp(j, 0, App.layers.length), 0, L);
}
/* Move a set of layers (keeping their order) so they sit together at index j */
function moveBlockTo(ids, j) {
  const Ls = App.layers.filter((l) => ids.includes(l.id));
  const before = App.layers.slice(0, j).filter((l) => ids.includes(l.id)).length;
  App.layers = App.layers.filter((l) => !ids.includes(l.id));
  App.layers.splice(clamp(j - before, 0, App.layers.length), 0, ...Ls);
}
function arrangeSelection(where) {
  const ids = App.sel.slice();
  if (!ids.length) return;
  const idx = ids.map(layerIndex).sort((a, b) => a - b);
  if (where === 'front') moveBlockTo(ids, App.layers.length);
  else if (where === 'back') moveBlockTo(ids, 0);
  else if (where === 'forward') {
    // jump above the next non-selected layer (or whole group) above
    let k = idx[idx.length - 1] + 1;
    if (k >= App.layers.length) return;
    const above = App.layers[k];
    const span = above.group && !ids.includes(above.id) ? groupMembers(above.group).map((l) => layerIndex(l.id)) : [k];
    moveBlockTo(ids, Math.max(...span) + 1);
  } else {
    let k = idx[0] - 1;
    if (k < 0) return;
    const below = App.layers[k];
    const span = below.group && !ids.includes(below.id) ? groupMembers(below.group).map((l) => layerIndex(l.id)) : [k];
    moveBlockTo(ids, Math.min(...span));
  }
}

/* ---------- groups ---------- */
function groupSelection() {
  const Ls = selectedLayers().sort((a, b) => layerIndex(a.id) - layerIndex(b.id));
  if (Ls.length < 2) { toast('Select two or more layers to group them.'); return false; }
  const gid = uid('g');
  const n = Object.keys(App.groups).length + 1;
  App.groups[gid] = { name: 'Group ' + n, collapsed: false };
  const top = layerIndex(Ls[Ls.length - 1].id);
  const ab = Ls[Ls.length - 1].ab;
  for (const L of Ls) { L.group = gid; L.ab = ab; }
  moveBlockTo(Ls.map((l) => l.id), top + 1);
  cleanupGroups();
  setSelection(Ls.map((l) => l.id));
  return true;
}
function ungroupSelection() {
  const gids = new Set(selectedLayers().map((l) => l.group).filter(Boolean));
  if (!gids.size) return false;
  for (const g of gids) { for (const l of groupMembers(g)) l.group = null; delete App.groups[g]; }
  return true;
}

/* ---------- history ---------- */
function cloneLayerState(L) {
  const o = {};
  for (const k of Object.keys(L)) {
    if (k.startsWith('_')) continue;
    const v = L[k];
    if (v instanceof HTMLCanvasElement) o[k] = v;
    else if (v && typeof v === 'object') o[k] = JSON.parse(JSON.stringify(v));
    else o[k] = v;
  }
  return o;
}
const History = { stack: [], index: -1, limit: 50 };
function snapshot() {
  return { doc: JSON.parse(JSON.stringify(App.doc)), layers: App.layers.map(cloneLayerState), groups: JSON.parse(JSON.stringify(App.groups)), sel: App.sel.slice() };
}
function resetHistory(label = 'Open') {
  History.stack = [{ label, s: snapshot() }];
  History.index = 0;
  App.dirty = false;
  if (isNative()) window.oholiNative.setDirty?.(false);
  UI.refreshHistory?.();
}
function commit(label = 'Edit') {
  History.stack.length = History.index + 1;
  History.stack.push({ label, s: snapshot() });
  while (History.stack.length > History.limit) History.stack.shift();
  History.index = History.stack.length - 1;
  App.dirty = true;
  UI.afterCommit?.();
  if (typeof Library !== 'undefined') Library.changed();
}
function restoreSnapshot(s) {
  App.doc = JSON.parse(JSON.stringify(s.doc));
  App.layers = s.layers.map(cloneLayerState);
  App.groups = JSON.parse(JSON.stringify(s.groups || {}));
  App.sel = (s.sel || []).filter((id) => getLayer(id));
  App.crop = null; App.pen = null; App.curve = null; App.direct = { id: null, nodes: [] };
  for (const L of App.layers) if (L.type === 'text') measureTextLayer(L);
  UI.refreshAll?.();
  requestRender();
}
function undo() {
  if (App.crop) { cancelCrop(); return; }
  if (History.index <= 0) { toast('Nothing to undo'); return; }
  History.index--;
  restoreSnapshot(History.stack[History.index].s);
  App.dirty = true;
  Library.changed();
}
function redo() {
  if (History.index >= History.stack.length - 1) { toast('Nothing to redo'); return; }
  History.index++;
  restoreSnapshot(History.stack[History.index].s);
  App.dirty = true;
  Library.changed();
}

/* ---------- new document ---------- */
/* a design started under a name you typed: its artboard takes that name too (several get numbered) */
function nameArtboards(abs, name) {
  if (!name || !abs) return;
  abs.forEach((a, i) => { a.name = abs.length > 1 ? `${name} ${i + 1}` : name; });
}
/* place: a brand-new design asks where to save it (placeHint: a folder or file to start the save box at);
   docUid: the design's own id, kept in its file (so Your designs can follow it when it's moved in Finder) */
function newDocument({ name = 'Untitled design', width, height, background = '#ffffff', artboards, layers = [], groups = {}, active, dpi, unit, abName, place = true, placeHint = null, docUid = null, tab = 'new' }) {
  // the design open now stays open in its tab; this one gets a tab of its own (tab: 'replace' takes its place instead)
  if (typeof Tabs !== 'undefined') Tabs.willOpen({ replace: tab === 'replace' });
  const abs = artboards || [makeArtboard({ name: abName || 'Artboard 1', w: width, h: height, background, dpi, unit: dpi ? unit : null })];
  for (const a of abs) if (!Array.isArray(a.guides)) a.guides = [];
  App.doc = { name, artboards: abs, active: active || abs[0].id, uid: docUid || uid('doc') };
  App.layers = layers;
  for (const L of App.layers) if (!L.ab || !getAB(L.ab)) L.ab = abs[0].id;
  App.groups = groups;
  App.sel = [];
  App.editingTextId = null; App.crop = null; App.pen = null; App.direct = { id: null, nodes: [] };
  App.filePath = null;
  App.libName = null;
  App.libId = null; App.libFolder = null; App.savePath = null;
  App.placeAsk = !!place; App.placeHint = place ? placeHint : null;
  App.tplEdit = null; App.curve = null;
  if (typeof Library !== 'undefined') { clearTimeout(Library.timer); Library.seq = Library.savedSeq = 0; }
  App.artboardSelected = false;
  for (const L of App.layers) if (L.type === 'text') { measureTextLayer(L); ensureFontLoaded(L.font, L.weight, L.italic); }
  resetHistory('New design');
  UI.refreshTemplateMode?.();
  UI.refreshAll?.();
  fitView();
  if (place && typeof Library !== 'undefined') setTimeout(() => Library.askPlace(), 120);
}
