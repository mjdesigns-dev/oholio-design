/* Oholio Design — the Elements panel: categories you open one at a time (like Photos), with shapes, lines and arrows,
   graphics, faith symbols, frames, icons (free icon sets, searched online), gradients and fades. */
'use strict';

/* ============ building blocks ============ */
const EL_INK = '#14173a';
const polyD = (pts) => 'M' + pts.map(([x, y]) => `${fmt(x)} ${fmt(y)}`).join(' L') + ' Z';
const starPts = (n, inner, r = 50, rot = -Math.PI / 2) => Array.from({ length: n * 2 }, (_, i) => { const a = rot + (i * Math.PI) / n, k = i % 2 ? inner : 1; return [50 + Math.cos(a) * r * k, 50 + Math.sin(a) * r * k]; });
const ngonPts = (n, r = 50, rot = -Math.PI / 2) => Array.from({ length: n }, (_, i) => { const a = rot + (i * 2 * Math.PI) / n; return [50 + Math.cos(a) * r, 50 + Math.sin(a) * r]; });
const rec = (fn) => recordPath(fn);

/* a vector element: path data (or a canvas-style builder) plus how it's painted */
function elV(id, label, d, o = {}) { return { kind: 'vector', id, label, d, ...o }; }
function elS(id, label, shape, props = {}) { return { kind: 'shape', id, label, shape, props }; }

const EL_SHAPES = [
  elS('rect', 'Square', 'rect'), elS('rounded', 'Rounded', 'rect', { round: 0.16 }), elS('circle', 'Circle', 'ellipse'), elS('triangle', 'Triangle', 'triangle'),
  elS('star', 'Star', 'star', { points: 5 }), elS('hexagon', 'Hexagon', 'polygon', { sides: 6 }), elS('pentagon', 'Pentagon', 'polygon', { sides: 5 }), elS('octagon', 'Octagon', 'polygon', { sides: 8 }),
  elS('arrow', 'Arrow', 'arrow'),
  elV('diamond', 'Diamond', 'M50 0 L100 50 L50 100 L0 50 Z'),
  elV('half', 'Half circle', rec((r) => { r.moveTo(0, 50); r.arc(50, 50, 50, Math.PI, 0); r.closePath(); })),
  elV('quarter', 'Quarter', rec((r) => { r.moveTo(0, 100); r.lineTo(0, 0); r.arc(0, 100, 100, -Math.PI / 2, 0); r.closePath(); })),
  elV('ring', 'Ring', rec((r) => { r.arc(50, 50, 50, 0, Math.PI * 2); r.closePath(); r.moveTo(82, 50); r.arc(50, 50, 32, 0, Math.PI * 2); r.closePath(); }), { rule: 'evenodd' }),
  elV('plus', 'Plus', 'M36 0H64V36H100V64H64V100H36V64H0V36H36Z'),
  elV('chevron', 'Chevron', 'M0 0H58L100 50L58 100H0L42 50Z'),
  elV('parallelogram', 'Slant', 'M28 0H100L72 62H0Z'),
  elV('trapezoid', 'Trapezoid', 'M22 0H78L100 72H0Z'),
  elV('rightTri', 'Right triangle', 'M0 0L100 100H0Z'),
  elV('heart', 'Heart', null, { build: (r) => framePath(r, 'heart', 100, 90) }),
  elV('cloud', 'Cloud', 'M26 82C8 82 0 66 10 54C4 36 24 24 40 32C48 12 80 12 84 38C100 40 104 68 88 80C86 81 84 82 80 82Z'),
  elV('moon', 'Moon', 'M64 2C32 6 8 28 8 54C8 82 32 100 62 98C42 88 30 72 30 52C30 32 42 14 64 2Z'),
  elV('shield', 'Shield', 'M50 0L94 14V44C94 72 74 90 50 100C26 90 6 72 6 44V14Z'),
  elV('tag', 'Tag', 'M0 20C0 9 9 0 20 0H70L100 50L70 100H20C9 100 0 91 0 80Z'),
  elV('burst', 'Burst', polyD(starPts(12, 0.78))),
  elV('star4', '4-point star', polyD(starPts(4, 0.36))),
  elV('star8', '8-point star', polyD(starPts(8, 0.6))),
  elV('blob1', 'Blob', null, { build: (r) => framePath(r, 'blob', 100, 88) }),
  elV('pill', 'Pill', rec((r) => r.roundRect(0, 0, 100, 44, 22))),
];
const EL_LINES = [
  elS('line', 'Line', 'line'),
  elV('lineThin', 'Thin line', 'M0 0H100', { stroke: 3 }),
  elV('dashed', 'Dashed', 'M0 0H100', { stroke: 4, dash: 2.5, cap: 'butt' }),
  elV('arrowLine', 'Arrow line', 'M0 20H92 M78 6L94 20L78 34', { stroke: 5 }),
  elV('doubleArrow', 'Two-way', 'M8 20H92 M20 6L4 20L20 34 M80 6L96 20L80 34', { stroke: 5 }),
  elV('curvedArrow', 'Curved arrow', 'M6 64C20 20 64 8 88 30 M70 30H90V10', { stroke: 5 }),
  elV('loopArrow', 'Loop arrow', 'M4 70C30 74 46 60 44 44C42 28 22 30 26 46C30 62 64 70 92 40 M76 40H94V58', { stroke: 4.5 }),
  elV('squiggle', 'Squiggle', 'M2 30C14 6 24 6 32 30C40 54 50 54 58 30C66 6 76 6 84 30C90 46 96 50 100 44', { stroke: 5 }),
  elV('zigzag', 'Zigzag', 'M0 30L12 10L24 30L36 10L48 30L60 10L72 30L84 10L96 30', { stroke: 4.5 }),
  elV('underline', 'Swoosh', 'M2 24C30 14 66 10 98 16C70 16 40 20 14 30C10 31 4 29 2 24Z', { fill: true }),
  elV('circleScribble', 'Circle mark', 'M60 12C30 6 4 22 6 46C8 70 40 82 70 74C96 66 104 36 84 20C70 8 42 8 28 16', { stroke: 4 }),
  elV('divider', 'Divider', 'M0 20H38 M62 20H100 M50 10L60 20L50 30L40 20Z', { stroke: 3, fillShape: true }),
  elV('brackets', 'Corners', 'M0 22V0H22 M78 0H100V22 M100 78V100H78 M22 100H0V78', { stroke: 5, cap: 'square' }),
  elV('quotes', 'Quote marks', 'M8 52C8 30 18 16 36 10L40 18C30 22 24 30 24 38H38V62H8Z M54 52C54 30 64 16 82 10L86 18C76 22 70 30 70 38H84V62H54Z', { fill: true }),
];
const EL_GRAPHICS = [
  ...VECTOR_ELEMENTS.map((E) => ({ kind: 'legacy', id: 'v-' + E.id, label: E.label, eid: E.id })),
  elV('sunburst', 'Sun rays', rec((r) => { for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, b = a + Math.PI / 32; r.moveTo(50, 50); r.lineTo(50 + Math.cos(a - Math.PI / 32) * 50, 50 + Math.sin(a - Math.PI / 32) * 50); r.lineTo(50 + Math.cos(b) * 50, 50 + Math.sin(b) * 50); r.closePath(); } }), { grad: true }),
  elV('bolt', 'Lightning', 'M58 0L14 58H46L36 100L86 38H54Z', { grad: true }),
  elV('drop', 'Drop', 'M50 0C50 0 14 44 14 66C14 86 30 100 50 100C70 100 86 86 86 66C86 44 50 0 50 0Z', { grad: true }),
  elV('leaf', 'Leaf', 'M8 92C4 50 30 10 92 6C96 60 62 94 8 92Z M8 92C30 64 52 44 76 26', { grad: true, strokeToo: 3 }),
  elV('flower', 'Flower', rec((r) => { for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; r.moveTo(50 + Math.cos(a) * 46, 50 + Math.sin(a) * 46); r.arc(50 + Math.cos(a) * 26, 50 + Math.sin(a) * 26, 20, 0, Math.PI * 2); r.closePath(); } r.moveTo(64, 50); r.arc(50, 50, 14, 0, Math.PI * 2); r.closePath(); }), { grad: true }),
  elV('brush', 'Brush stroke', 'M4 30C20 14 60 8 96 12C98 16 96 20 92 22C70 22 60 30 40 36C26 40 12 42 4 38C2 36 2 33 4 30Z', { grad: true }),
  elV('thought', 'Thought', 'M30 60C10 60 4 42 16 34C14 16 38 8 50 18C60 4 88 10 86 30C100 36 96 60 76 60Z M22 74A6 6 0 1 0 22 86A6 6 0 1 0 22 74Z M10 90A4 4 0 1 0 10 98A4 4 0 1 0 10 90Z', { grad: true }),
  elV('tape', 'Tape', 'M4 10L96 4L92 16L98 26L6 34L10 22Z', { grad: true }),
  elV('sticker', 'Sticker', rec((r) => { r.arc(50, 50, 50, 0, Math.PI * 2); r.closePath(); }), { grad: true }),
  elV('spark3', 'Sparkles', 'M38 8C40 30 46 36 68 38C46 40 40 46 38 68C36 46 30 40 8 38C30 36 36 30 38 8Z M78 54C79 66 82 69 94 70C82 71 79 74 78 86C77 74 74 71 62 70C74 69 77 66 78 54Z', { grad: true }),
  elV('arrowBig', 'Big arrow', 'M0 34H58V12L100 50L58 88V66H0Z', { grad: true }),
];
const EL_FAITH = [
  elV('cross', 'Cross', 'M42 0H58V28H84V44H58V100H42V44H16V28H42Z'),
  elV('crossOutline', 'Cross outline', 'M42 0H58V28H84V44H58V100H42V44H16V28H42Z', { stroke: 4, noFill: true }),
  elV('crossRound', 'Soft cross', rec((r) => { r.roundRect(42, 0, 16, 100, 8); r.roundRect(14, 26, 72, 16, 8); }), { unite: true }),
  elV('crown', 'Crown', 'M6 80L0 22L28 46L50 10L72 46L100 22L94 80Z M6 88H94V98H6Z'),
  elV('dove', 'Dove', 'M4 52C18 40 34 38 46 44C50 26 64 12 86 8C78 18 74 28 74 36C82 34 92 36 98 42C86 44 78 50 72 58C64 74 44 84 22 80C30 74 34 68 34 62C24 62 12 60 4 52Z'),
  elV('flame', 'Flame', 'M50 0C56 22 80 34 80 62C80 84 66 100 50 100C34 100 20 86 20 66C20 52 28 42 34 36C34 46 38 54 46 56C40 38 44 16 50 0Z'),
  elV('fish', 'Fish', 'M2 50C24 22 62 18 88 46 M2 50C24 78 62 82 88 54 M88 46L100 34 M88 54L100 66', { stroke: 5 }),
  elV('church', 'Church', 'M46 0H54V8H62V14H54V22L74 40V100H58V76C58 70 54 66 50 66C46 66 42 70 42 76V100H26V40L46 22V14H38V8H46Z'),
  elV('bible', 'Open book', 'M50 16C38 8 20 6 2 8V88C20 86 38 88 50 96C62 88 80 86 98 88V8C80 6 62 8 50 16Z M50 16V96', { stroke: 4, fillToo: true }),
  elV('candle', 'Candle', 'M50 0C54 8 60 14 60 22C60 28 56 32 50 32C44 32 40 28 40 22C40 14 46 8 50 0Z M36 40H64V100H36Z'),
  elV('bethlehem', 'Bethlehem star', 'M50 0L56 40L76 26L62 46L100 50L62 54L76 74L56 60L50 100L44 60L24 74L38 54L0 50L38 46L24 26L44 40Z'),
  elV('heartHand', 'Heart', null, { build: (r) => framePath(r, 'heart', 100, 90) }),
  elV('rays', 'Glory rays', rec((r) => { for (let i = 0; i < 24; i++) { const a = -Math.PI + (i / 23) * Math.PI; const w = 0.035; r.moveTo(50, 100); r.lineTo(50 + Math.cos(a - w) * 50, 100 + Math.sin(a - w) * 50); r.lineTo(50 + Math.cos(a + w) * 50, 100 + Math.sin(a + w) * 50); r.closePath(); } })),
];
const EL_GRADIENTS = [['#08875a', '#5fe0a8', 135], ['#12b47a', '#bdf5da', 180], ['#14173a', '#08875a', 160], ['#ff8f6b', '#ffd27a', 90], ['#00c2a8', '#08875a', 135], ['#ff5a8a', '#12b47a', 135], ['#0f2027', '#2c5364', 135], ['#f6d365', '#fda085', 120], ['#a18cd1', '#fbc2eb', 120]];
const EL_FADES = [['Fade up', 'transparent', '#14173a', 180, 45], ['Fade down', '#14173a', 'transparent', 180, 55], ['Brand glow', 'transparent', '#08875a', 180, 40], ['Side fade', '#0c0d0b', 'transparent', 90, 50], ['Soft light', 'transparent', '#ffffff', 180, 50], ['Corner', '#08875a', 'transparent', 135, 50]];

const EL_CATS = [
  { id: 'shapes', label: 'Shapes', items: () => EL_SHAPES },
  { id: 'lines', label: 'Lines & arrows', items: () => EL_LINES },
  { id: 'graphics', label: 'Graphics', items: () => EL_GRAPHICS },
  { id: 'faith', label: 'Faith', items: () => EL_FAITH },
  { id: 'icons', label: 'Icons', items: null },
  { id: 'frames', label: 'Photo frames', items: () => FRAME_KINDS.map(([k, label]) => ({ kind: 'frame', id: 'f-' + k, label, frame: k })) },
  { id: 'gradients', label: 'Gradients', items: () => EL_GRADIENTS.map(([a, b, ang], i) => ({ kind: 'grad', id: 'g' + i, label: 'Gradient', fill: { type: 'linear', color: a, color2: b, angle: ang } })) },
  { id: 'fades', label: 'Fade overlays', items: () => EL_FADES.map(([label, a, b, ang, mid]) => ({ kind: 'fade', id: 'fd-' + label, label, fill: { type: 'linear', color: a, color2: b, angle: ang, mid }, ang, a })) },
];

/* ============ vector elements: parse, preview, add ============ */
const _elCache = new Map();
function elementGeometry(E) {
  let g = _elCache.get(E.id);
  if (g) return g;
  const d = E.d || recordPath((r) => E.build(r));
  const sub = parsePathD(d);
  const b = subBounds(sub);
  const pad = E.stroke ? E.stroke / 2 : 0;
  shiftNodes(sub, -b.x + pad, -b.y + pad);
  g = { sub, w: Math.max(b.w + pad * 2, 1), h: Math.max(b.h + pad * 2, 1) };
  _elCache.set(E.id, g);
  return g;
}
function elementPaths(E, color, grad) {
  const { sub } = elementGeometry(E);
  const fill = grad ? { type: 'linear', color: BRAND.colors.secondary, color2: BRAND.colors.primary, angle: 135 } : { type: 'solid', color, color2: color, angle: 90 };
  const sub2 = JSON.parse(JSON.stringify(sub));
  if (E.stroke && !E.fill && !E.fillToo && !E.fillShape) return [makePath(sub2, { stroke: color, strokeWidth: E.stroke, cap: E.cap || 'round', join: 'round', dash: E.dash || 0 })];
  if (E.stroke && (E.fillToo || E.fillShape)) {
    // outline drawn on top of a filled shape (book pages) or closed bits filled (divider diamond)
    const closed = sub2.filter((s) => s.closed), open = sub2.filter((s) => !s.closed);
    const out = [];
    if (E.fillToo) out.push(makePath(JSON.parse(JSON.stringify(closed.length ? closed : sub2)), { fill: { type: 'solid', color: mixHex(color, '#ffffff', 0.85), color2: color, angle: 90 } }));
    if (E.fillShape && closed.length) out.push(makePath(closed, { fill }));
    out.push(makePath(E.fillShape ? open : sub2, { stroke: color, strokeWidth: E.stroke, cap: E.cap || 'round', join: 'round' }));
    return out;
  }
  if (E.noFill) return [makePath(sub2, { stroke: color, strokeWidth: E.stroke || 4, join: 'round' })];
  const out = [makePath(sub2, { fill, rule: E.rule || 'nonzero', join: 'round' })];
  if (E.strokeToo) out.push(makePath(JSON.parse(JSON.stringify(sub2.filter((s) => !s.closed))), { stroke: mixHex(BRAND.colors.primary, '#000000', 0.25), strokeWidth: E.strokeToo }));
  return out;
}
function addElementVector(E, at = null) {
  if (!App.doc) return;
  const a = AB();
  const g = elementGeometry(E);
  const isLineish = EL_LINES.includes(E);
  const target = abMin(a) * (isLineish ? 0.46 : 0.34);
  const k = target / Math.max(g.w, g.h);
  const color = isLineish ? EL_INK : BRAND.colors.primary;
  const paths = elementPaths(E, color, !!E.grad);
  for (const p of paths) { mapNodes(p.sub, (x, y) => [x * k, y * k]); p.strokeWidth *= k; }
  const c = at || abCenter(a);
  const L = makeVectorLayer({ paths, vw: g.w * k, vh: g.h * k, w: g.w * k, h: g.h * k, cx: c.x, cy: c.y, name: E.label });
  if (at) { const ab = abAt(at.x, at.y); if (ab) L.ab = ab.id; }
  addLayer(L, { index: App.layers.length });
  commit('Add ' + E.label.toLowerCase());
  UI.selectionChanged(); setTool('move');
}
function elementPreview2(E, size = 44) {
  const c = elementPreviewRaw(E, size);
  c.style.width = c.style.height = size + 'px';
  return c;
}
function elementPreviewRaw(E, size) {
  if (E.kind === 'legacy') return elementPreview(E.eid, size);
  if (E.kind === 'shape') {
    const c = document.createElement('canvas');
    const dpr = 2; c.width = c.height = size * dpr;
    c.style.width = c.style.height = size + 'px';
    const x = c.getContext('2d');
    x.setTransform(dpr, 0, 0, dpr, size * dpr / 2, size * dpr / 2);
    const s = size * 0.8;
    const L = { shape: E.shape, w: E.shape === 'line' ? size * 0.86 : s, h: E.shape === 'line' ? Math.max(2, size * 0.06) : E.shape === 'arrow' ? s * 0.6 : s, radius: E.props.round ? s * E.props.round : 0, points: E.props.points || 5, sides: E.props.sides || 6, fill: { type: 'solid', color: cssVar('--fg') || '#ddd' }, strokeWidth: 0 };
    drawShape(x, L);
    return c;
  }
  const g = elementGeometry(E);
  const fg = cssVar('--fg') || '#333';
  const paths = elementPaths(E, fg, !!E.grad);
  const pad = Math.max(g.w, g.h) * 0.06;
  return vectorPreviewCanvas(paths.map((p) => { const q = JSON.parse(JSON.stringify(p)); shiftNodes(q.sub, pad, pad); return q; }), g.w + pad * 2, g.h + pad * 2, size, size);
}
function addElementItem(E, at = null) {
  if (!App.doc) return;
  switch (E.kind) {
    case 'shape': {
      const s = Math.round(abMin() * 0.32);
      const props = { ...E.props };
      if (props.round) { props.radius = Math.round(s * props.round); delete props.round; }
      Actions.addShape(E.shape, { ...props, name: E.label });
      if (at) { const L = selectedLayer(); if (L) { L.cx = at.x; L.cy = at.y; commit('Move'); } }
      return;
    }
    case 'legacy': return addVectorElement(E.eid);
    case 'vector': return addElementVector(E, at);
    case 'frame': return Actions.addFrame(E.frame);
    case 'grad': return Actions.addShape('rect', { fill: E.fill, radius: Math.round(abMin() * 0.03), name: 'Gradient' });
    case 'fade': { const A = AB(); return Actions.addShape('rect', { fill: E.fill, w: A.w, h: Math.round(A.h * 0.6), cx: A.x + A.w / 2, cy: A.y + A.h * (E.ang === 180 && E.a === 'transparent' ? 0.7 : 0.3), name: E.label }); }
  }
}
function elementTile(E) {
  let thumb;
  if (E.kind === 'frame') thumb = framePreview(E.frame, 44);
  else if (E.kind === 'grad') thumb = shapePreview('rect', 44, { ...E.fill, round: true });
  else if (E.kind === 'fade') thumb = shapePreview('rect', 44, E.fill);
  else thumb = elementPreview2(E, 44);
  const b = el('button', { class: 'shape-card' + (E.kind === 'fade' ? ' shape-card-check' : ''), title: `Add ${E.label.toLowerCase()}`, draggable: E.kind === 'vector' || E.kind === 'shape' ? 'true' : null, onclick: () => addElementItem(E) }, thumb, el('span', {}, E.label));
  if (E.kind === 'vector' || E.kind === 'shape') b.addEventListener('dragstart', (e) => { ElementDrag.item = E; e.dataTransfer.setData('text/x-oholi-element', E.id); e.dataTransfer.effectAllowed = 'copy'; });
  return b;
}
const ElementDrag = { item: null };

/* ============ icons (Iconify's free sets, through the desktop app) ============ */
const ICON_SUGGEST = ['Church', 'Cross', 'Bible', 'Pray', 'Heart', 'Music', 'Calendar', 'Location', 'Phone', 'Email', 'Users', 'Star', 'Coffee', 'Gift', 'Camera', 'Arrow'];
const Icons = {
  q: 'church', items: [], data: new Map(), loading: false, error: null, start: 0, more: false, seq: 0, searched: false,
  available() { return (isNative() && typeof window.oholiNative.icons === 'function') || !isNative(); },
  async call(req) {
    if (isNative()) return window.oholiNative.icons(req);
    // the web preview asks Iconify directly
    try {
      if (req.op === 'search') {
        const r = await (await fetch(`https://api.iconify.design/search?query=${encodeURIComponent(req.q)}&limit=${req.limit || 96}&start=${req.start || 0}&prefixes=mdi,ph,tabler,lucide,la,icons8,fluent,material-symbols,mingcute,carbon,heroicons,ion,bi,iconoir,hugeicons`)).json();
        return { ok: true, icons: r.icons || [], more: (r.icons || []).length >= (req.limit || 96) };
      }
      const by = {};
      for (const id of req.ids) { const [p, n] = id.split(':'); (by[p] = by[p] || []).push(n); }
      const out = {};
      await Promise.all(Object.entries(by).map(async ([p, ns]) => {
        const d = await (await fetch(`https://api.iconify.design/${p}.json?icons=${ns.join(',')}`)).json();
        for (const n of ns) { const ic = d.icons?.[n] || d.icons?.[d.aliases?.[n]?.parent]; if (ic) out[`${p}:${n}`] = { body: ic.body, width: ic.width || d.width || 16, height: ic.height || d.height || 16 }; }
      }));
      return { ok: true, icons: out };
    } catch (_) { return { ok: false, error: 'Icons need the internet, and the web preview couldn’t reach the icon library. They work in the Mac app.' }; }
  },
  async search(reset = true) {
    const my = ++this.seq;
    if (reset) { this.items = []; this.start = 0; this.more = false; }
    this.loading = true; this.error = null; this.searched = true; this.refresh();
    const r = await this.call({ op: 'search', q: this.q, limit: 96, start: this.start });
    if (my !== this.seq) return;
    if (!r.ok) { this.loading = false; this.error = r.error; this.refresh(); return; }
    const need = r.icons.filter((id) => !this.data.has(id));
    if (need.length) {
      const g = await this.call({ op: 'get', ids: need });
      if (my !== this.seq) return;
      if (g.ok) for (const [id, v] of Object.entries(g.icons)) this.data.set(id, v);
    }
    this.items.push(...r.icons.filter((id) => this.data.has(id) && !this.items.includes(id)));
    this.start += 96; this.more = r.more;
    this.loading = false; this.refresh();
  },
  refresh() { if (UI.drawer === 'elements' && (UI.elCat === 'icons' || (!UI.elCat && !UI.elQuery))) UI.refreshDrawer(); },
};
/* the icon as an <img> (it never touches the page as markup) */
function iconImg(id, color) {
  const v = Icons.data.get(id);
  const body = v.body.replace(/currentColor/g, color);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${v.width} ${v.height}" width="48" height="48" color="${color}">${body}</svg>`;
  return el('img', { src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), alt: '', draggable: 'false', loading: 'lazy' });
}
/* ---------- SVG markup → editable vector paths ---------- */
function parseTransformAttr(t) {
  let M = [1, 0, 0, 1, 0, 0];
  const mul = (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3], A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];
  for (const m of String(t || '').matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g)) {
    const v = m[2].split(/[\s,]+/).filter(Boolean).map(Number);
    let T = [1, 0, 0, 1, 0, 0];
    if (m[1] === 'matrix' && v.length === 6) T = v;
    else if (m[1] === 'translate') T = [1, 0, 0, 1, v[0] || 0, v[1] || 0];
    else if (m[1] === 'scale') T = [v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0];
    else if (m[1] === 'rotate') {
      const a = ((v[0] || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), cx = v[1] || 0, cy = v[2] || 0;
      T = [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy];
    } else if (m[1] === 'skewX') T = [1, 0, Math.tan(((v[0] || 0) * Math.PI) / 180), 1, 0, 0];
    else if (m[1] === 'skewY') T = [1, Math.tan(((v[0] || 0) * Math.PI) / 180), 0, 1, 0, 0];
    M = mul(M, T);
  }
  return M;
}
function svgToVectorPaths(body, W, H, color) {
  const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">${body}</svg>`, 'image/svg+xml');
  if (doc.querySelector('parsererror')) return [];
  const out = [];
  const mul = (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3], A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];
  const styleOf = (n) => {
    const o = {};
    for (const k of ['fill', 'stroke', 'stroke-width', 'fill-rule', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'fill-opacity', 'stroke-opacity']) { const v = n.getAttribute(k); if (v != null) o[k] = v.trim(); }
    for (const part of String(n.getAttribute('style') || '').split(';')) { const [k, v] = part.split(':').map((x) => x && x.trim()); if (k && v) o[k] = v; }
    return o;
  };
  const paint = (v) => (!v || v === 'none' || v.startsWith('url(') ? null : v === 'currentColor' || /^(black|#000|#000000)$/i.test(v) ? color : v);
  const walk = (node, inh, M) => {
    for (const e of node.children) {
      const tag = e.localName;
      if (['defs', 'mask', 'clipPath', 'title', 'desc', 'style', 'linearGradient', 'radialGradient', 'symbol', 'pattern', 'filter', 'metadata'].includes(tag)) continue;
      const st = { ...inh, ...styleOf(e) };
      const m = mul(M, parseTransformAttr(e.getAttribute('transform')));
      if (tag === 'g' || tag === 'svg' || tag === 'a') { walk(e, st, m); continue; }
      const A = (k) => parseFloat(e.getAttribute(k)) || 0;
      let d = null;
      if (tag === 'path') d = e.getAttribute('d');
      else if (tag === 'circle') d = recordPath((r) => { r.arc(A('cx'), A('cy'), A('r'), 0, Math.PI * 2); r.closePath(); });
      else if (tag === 'ellipse') d = recordPath((r) => { r.ellipse(A('cx'), A('cy'), A('rx'), A('ry'), 0, 0, Math.PI * 2); r.closePath(); });
      else if (tag === 'rect') d = recordPath((r) => r.roundRect(A('x'), A('y'), A('width'), A('height'), A('rx') || A('ry')));
      else if (tag === 'line') d = `M${A('x1')} ${A('y1')} L${A('x2')} ${A('y2')}`;
      else if (tag === 'polyline' || tag === 'polygon') { const pts = (e.getAttribute('points') || '').trim(); if (pts) d = 'M' + pts + (tag === 'polygon' ? 'Z' : ''); }
      if (!d) continue;
      const op = parseFloat(st.opacity ?? 1) * 1;
      if (op < 0.45) continue;     // the faint second tone of two-tone icons
      const sub = parsePathD(d);
      if (!sub.length) continue;
      mapNodes(sub, (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
      const fill = paint(st.fill === undefined ? 'black' : st.fill), stroke = paint(st.stroke);
      const sw = (parseFloat(st['stroke-width']) || 1) * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
      if (!fill && !stroke) continue;
      out.push(makePath(sub, {
        fill: fill && parseFloat(st['fill-opacity'] ?? 1) >= 0.45 ? { type: 'solid', color: fill, color2: fill, angle: 90 } : null,
        stroke: stroke && parseFloat(st['stroke-opacity'] ?? 1) >= 0.45 ? stroke : null, strokeWidth: stroke ? sw : 0,
        cap: st['stroke-linecap'] || 'butt', join: st['stroke-linejoin'] || 'miter', rule: st['fill-rule'] === 'evenodd' ? 'evenodd' : 'nonzero',
      }));
    }
  };
  walk(doc.documentElement, {}, [1, 0, 0, 1, 0, 0]);
  return out;
}
function addIcon(id, at = null) {
  const v = Icons.data.get(id);
  if (!v || !App.doc) return;
  const a = AB();
  const dark = !(a.background && luminance(a.background) < 0.45);
  const color = dark ? EL_INK : '#ffffff';
  const paths = svgToVectorPaths(v.body, v.width, v.height, color);
  if (!paths.length) { toast('That icon couldn’t be read. Try another one.', 'error'); return; }
  const size = abMin(a) * 0.2, k = size / Math.max(v.width, v.height);
  const c = at || abCenter(a);
  const L = makeVectorLayer({ paths, vw: v.width, vh: v.height, w: v.width * k, h: v.height * k, cx: c.x, cy: c.y, name: id.split(':')[1].replace(/-/g, ' ') });
  L.icon = id;
  if (at) { const ab = abAt(at.x, at.y); if (ab) L.ab = ab.id; }
  addLayer(L, { index: App.layers.length });
  commit('Add icon'); UI.selectionChanged(); setTool('move');
}
function iconsView(body) {
  const input = el('input', { class: 'text-input stock-q', type: 'search', placeholder: 'Search 100,000+ free icons', value: Icons.q, 'aria-label': 'Search icons' });
  const go = () => { Icons.q = input.value.trim(); if (Icons.q) Icons.search(true); };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  body.append(el('div', { class: 'stock-search' }, el('span', { class: 'stock-search-ic', html: icon('search', 16) }), input));
  const sug = el('div', { class: 'tpl-chips tpl-chips-sm stock-suggest' });
  for (const w of ICON_SUGGEST) sug.append(el('button', { class: 'tpl-chip' + (Icons.q.toLowerCase() === w.toLowerCase() ? ' on' : ''), onclick: () => { Icons.q = w; Icons.search(true); } }, w));
  body.append(sug);
  if (!Icons.searched && !Icons.loading) setTimeout(() => Icons.search(true), 0);
  if (Icons.error) body.append(el('div', { class: 'ai-error stock-err', role: 'alert' }, Icons.error));
  const color = document.documentElement.dataset.resolvedTheme === 'dark' ? '#e9ebf5' : '#1d2033';
  if (Icons.items.length) {
    const g = el('div', { class: 'icon-grid' });
    for (const id of Icons.items) {
      const b = el('button', { class: 'icon-card', title: `${id.split(':')[1].replace(/-/g, ' ')} · click to add, or drag onto your design`, draggable: 'true', onclick: () => addIcon(id) }, iconImg(id, color));
      b.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-oholi-icon', id); e.dataTransfer.effectAllowed = 'copy'; });
      g.append(b);
    }
    body.append(g);
  } else if (!Icons.loading && Icons.searched && !Icons.error) body.append(el('div', { class: 'empty' }, el('span', {}, `No icons found for “${Icons.q}”. Try another word.`)));
  if (Icons.loading) body.append(el('div', { class: 'stock-loading' }, el('span', { class: 'spinner' }), el('span', {}, 'Finding icons…')));
  else if (Icons.more) body.append(textButton('Show more', () => Icons.search(false), 'btn-small btn-block'));
  body.append(el('p', { class: 'drawer-note icons-note' }, 'Free for any use, no credit needed: Material Design, Phosphor, Tabler, Lucide, Fluent, Icons8’s Line Awesome and more, via Iconify. Each icon comes in as an editable vector.'));
}

/* ============ the panel ============ */
UI.elCat = null;
UI.elQuery = '';
UI.elShown = {};
function drawerElements(body) {
  const cat = EL_CATS.find((c) => c.id === UI.elCat);
  if (cat) {
    body.append(el('div', { class: 'el-head' },
      el('button', { class: 'el-back', title: 'All elements', 'aria-label': 'Back to all elements', onclick: () => { UI.elCat = null; UI.refreshDrawer(); }, html: icon('back2', 18) }),
      el('h3', { class: 'el-title' }, cat.label)));
    if (cat.id === 'icons') { iconsView(body); return; }
    if (cat.id === 'frames') body.append(note('Frames hold a photo in a shape. Drop a photo onto one, or select a photo first to frame it.'));
    if (cat.id === 'fades') body.append(note('Gradients that fade to transparent. Lay one over a photo to make text easier to read.'));
    const g = el('div', { class: 'shape-grid' });
    for (const E of cat.items()) g.append(elementTile(E));
    body.append(g);
    return;
  }
  // search across every element (and icons online)
  const input = el('input', { class: 'text-input stock-q', type: 'search', placeholder: 'Search elements and icons', value: UI.elQuery, 'aria-label': 'Search elements' });
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    UI.elQuery = input.value.trim(); UI.refreshDrawer();
    setTimeout(() => { const i = $('#drawer .stock-q'); i?.focus(); i?.setSelectionRange(i.value.length, i.value.length); }, 0);
  });
  input.addEventListener('search', () => { if (!input.value && UI.elQuery) { UI.elQuery = ''; UI.refreshDrawer(); } });
  body.append(el('div', { class: 'stock-search' }, el('span', { class: 'stock-search-ic', html: icon('search', 16) }), input));
  const q = UI.elQuery.toLowerCase();
  if (q) {
    const hits = EL_CATS.filter((c) => c.items).flatMap((c) => c.items().filter((E) => (E.label + ' ' + c.label).toLowerCase().includes(q)));
    if (hits.length) { const g = el('div', { class: 'shape-grid' }); hits.slice(0, 36).forEach((E) => g.append(elementTile(E))); body.append(sub('Elements'), g); }
    body.append(textButton(`Search icons for “${UI.elQuery}”`, () => { Icons.q = UI.elQuery; UI.elCat = 'icons'; UI.refreshDrawer(); Icons.search(true); }, 'btn-small btn-block', 'search'));
    if (!hits.length) body.append(note('No shapes or graphics match. Icons have many more.'));
    return;
  }
  // every category: its title, the first few items, and Load more at the bottom to see more right here
  for (const c of EL_CATS) {
    const shown = UI.elShown[c.id] || 4;
    const head = el('div', { class: 'el-cat-head' }, el('span', {}, c.label));
    const sec = el('section', { class: 'el-cat' }, head);
    const more = (n) => { UI.elShown[c.id] = shown + n; UI.refreshDrawer(); };
    if (c.id === 'icons') {
      const color = document.documentElement.dataset.resolvedTheme === 'dark' ? '#e9ebf5' : '#1d2033';
      // real icons once the first search is in (it starts quietly when this panel opens)
      if (Icons.items.length) {
        const g = el('div', { class: 'icon-grid el-icon-grid' });
        for (const id of Icons.items.slice(0, Math.max(5, shown + 1))) {
          const b = el('button', { class: 'icon-card', title: `${id.split(':')[1].replace(/-/g, ' ')} · click to add, or drag onto your design`, draggable: 'true', onclick: () => addIcon(id) }, iconImg(id, color));
          b.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-oholi-icon', id); e.dataTransfer.effectAllowed = 'copy'; });
          g.append(b);
        }
        sec.append(g);
        const left = Icons.items.length > Math.max(5, shown + 1);
        if (left) sec.append(textButton('Load more', () => more(15), 'btn-small btn-block load-more'));
        else if (Icons.more) sec.append(textButton(Icons.loading ? 'Loading…' : 'Load more', () => { UI.elShown.icons = shown + 15; Icons.search(false); }, 'btn-small btn-block load-more'));
        sec.append(textButton('Search icons', () => { UI.elCat = 'icons'; UI.refreshDrawer(); $('#drawer')?.scrollTo?.(0, 0); }, 'btn-link el-search-icons', 'search'));
      } else {
        const peek = el('button', { class: 'el-peek el-peek-icons', onclick: () => { UI.elCat = 'icons'; UI.refreshDrawer(); }, title: 'Open icons' });
        for (const n of ['plus', 'home', 'star', 'sparkle', 'grid']) peek.append(el('span', { html: icon(n, 22) }));
        if (!Icons.searched && !Icons.loading && Icons.available()) setTimeout(() => Icons.search(true), 0);
        sec.append(peek);
      }
    } else {
      const all = c.items();
      const g = el('div', { class: shown > 4 ? 'shape-grid el-more-grid' : 'el-peek' });
      for (const E of all.slice(0, shown)) g.append(elementTile(E));
      sec.append(g);
      if (all.length > shown) sec.append(textButton(`Load more`, () => more(shown > 4 ? 12 : 8), 'btn-small btn-block load-more'));
    }
    body.append(sec);
  }
}
/* dragging an element or icon from the panel onto the design */
function initElementDrop() {
  const types = ['text/x-oholi-element', 'text/x-oholi-icon'];
  window.addEventListener('dragover', (e) => { if (types.some((t) => e.dataTransfer?.types?.includes(t))) { e.preventDefault(); e.dataTransfer.dropEffect = dragDocPoint(e) ? 'copy' : 'none'; } });
  window.addEventListener('drop', (e) => {
    const t = types.find((x) => e.dataTransfer?.types?.includes(x));
    if (!t) return;
    e.preventDefault();
    const at = dragDocPoint(e);
    if (!at) return;
    const id = e.dataTransfer.getData(t);
    if (t === 'text/x-oholi-icon') addIcon(id, at);
    else if (ElementDrag.item && ElementDrag.item.id === id) addElementItem(ElementDrag.item, at);
  });
}
