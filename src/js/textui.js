/* Oholio Design — text: the Text panel on the left (presets, font combinations, text on a path) and the text inspector
   on the right, in two tabs: Design (font, size, color, spacing, Create outlines) and Effects (style, shape, path). */
'use strict';

UI.textTab = store.get('textTab', 'design');
const TEXT_TABS = [['design', 'Design', 'type'], ['effects', 'Effects', 'fx']];

function buildTextProps(box, L) {
  const tabs = el('div', { class: 'ptabs', role: 'tablist', 'aria-label': 'Text settings' });
  for (const [id, label, ic] of TEXT_TABS) {
    tabs.append(el('button', { class: 'ptab' + (UI.textTab === id ? ' on' : ''), role: 'tab', 'aria-selected': String(UI.textTab === id), onclick: () => { UI.textTab = id; store.set('textTab', id); UI.refreshProps(true); $('#props').scrollTop = 0; }, html: icon(ic, 16) + `<span>${label}</span>` }));
  }
  box.append(el('div', { class: 'ptabs-wrap' }, tabs));
  // while typing, the panel's buttons work on the text without ending the typing (like Canva's toolbar)
  box.addEventListener('mousedown', (e) => { if (App.editingTextId === L.id && e.target.closest('button')) e.preventDefault(); });
  if (UI.textTab === 'effects') buildTextEffects(box, L);
  else buildTextDesign(box, L);
}

/* ---------- Design ---------- */
function buildTextDesign(box, L) {
  const ta = el('textarea', { class: 'text-content', rows: 2, spellcheck: 'true', 'aria-label': 'Text' });
  bind(() => { if (document.activeElement !== ta) ta.value = L.text; });
  ta.addEventListener('input', () => { L.text = ta.value; remeasureText(L); L.name = textLayerName(L); requestRender(); });
  ta.addEventListener('change', () => { if (!L.text.trim()) { L.text = 'Text'; remeasureText(L); } commit('Edit text'); UI.refreshLayers(); });
  const weights = () => fontInfo(L.font).weights;
  const weightSel = weights().length > 1 ? selectField({ label: 'Weight', options: weights().map((w) => [w, WEIGHT_NAMES[w] || String(w)]), get: () => L.weight, set: (v) => { L.weight = +v; remeasureText(L); ensureFontLoaded(L.font, +v, L.italic); }, commitLabel: 'Weight' }) : null;
  const font = fontPicker({ get: () => L.font, set: (v) => {
    L.font = v;
    const ws = weights();
    if (!ws.includes(L.weight)) L.weight = ws.reduce((a, b) => (Math.abs(b - L.weight) < Math.abs(a - L.weight) ? b : a));
    remeasureText(L); ensureFontLoaded(L.font, L.weight, L.italic); commit('Font'); UI.refreshProps(true); requestRender();
  } });
  const style = el('div', { class: 'btn-row text-style-row' });
  const tog = (label, key, txt, cls, run) => {
    const b = el('button', { class: 'seg-btn ' + cls, title: label, 'aria-label': label, onclick: () => (run ? run() : setTextStyle(L, key, !L[key], label)) }, txt);
    bind(() => b.classList.toggle('on', key === 'weight' ? L.weight >= 600 : !!L[key]));
    return b;
  };
  style.append(tog(`Bold (${MOD}B)`, 'weight', 'B', 'bd', () => toggleTextBold(L)), tog(`Italic (${MOD}I)`, 'italic', 'I', 'it'), tog(`Underline (${MOD}U)`, 'underline', 'U', 'ul'), tog(`Strikethrough (⇧${MOD}X)`, 'strike', 'S', 'st'), tog('Uppercase', 'upper', 'AA', 'up'));
  const alignSeg = segmented({ options: [['left', 'Align left', 'tAlignL'], ['center', 'Center', 'tAlignC'], ['right', 'Align right', 'tAlignR'], ['justify', 'Justify (both edges straight; set a box width with the side bars)', 'tAlignJ']], get: () => L.align, set: (v) => { L.align = v; remeasureText(L); }, iconOnly: true, commitLabel: 'Alignment' });
  box.append(section('Text', ta, font, weightSel,
    slider({ label: 'Size', min: 6, max: 400, hardMax: 3000, get: () => Math.round(L.size * 10) / 10, set: (v) => { L.size = v; remeasureText(L); }, suffix: 'px' }),
    style, alignSeg,
    colorField({ label: 'Color', get: () => L.color, set: (v) => { L.color = v; }, commitLabel: 'Text color', onNone: () => { L.effect = effectDefaults('hollow'); L.effect.thickness = 3; commit('No fill'); UI.refreshProps(true); requestRender(); toast('Transparent fill: only the outline shows. Adjust it under Effects › Hollow.'); }, noneLabel: 'Transparent fill (outline only)' })));
  buildTextLists(box, L);
  // the text box: as wide as the text, or a width you set with the side bars
  const straight = textBoxResizable(L);
  if (straight) {
    const wnum = el('input', { type: 'number', class: 'num box-w-num', min: 10, max: 20000, step: 1, 'aria-label': 'Box width' });
    bind(() => { if (document.activeElement !== wnum) wnum.value = String(Math.round(L.boxW || L.w)); });
    wnum.addEventListener('change', () => { const v = Math.max(L.size * 0.8, +wnum.value || L.w); setBoxWidth(L, v); });
    const fit = textButton('Fit to text', () => setBoxWidth(L, 0), 'btn-small', 'fitWidth');
    bind(() => { fit.hidden = !L.boxW; });
    box.append(section('Text box',
      el('div', { class: 'row box-w-row' }, el('span', { class: 'ctl-top' }, 'Width'), wnum, el('span', { class: 'soft box-w-mode' }), fit),
      el('p', { class: 'help' }, 'Drag the round corners to make the letters bigger or smaller with the box. Drag the bars on the sides to make the box wider or narrower; the text keeps its size and wraps to fit.')));
    bind(() => { const m = box.querySelector('.box-w-mode'); if (m) m.textContent = L.boxW ? 'Fixed' : 'Fits the text'; });
  }
  box.append(section('Spacing',
    slider({ label: 'Letter spacing', min: -100, max: 3000, hardMin: -500, hardMax: 3000, get: () => L.tracking, set: (v) => { L.tracking = v; remeasureText(L); } }),
    slider({ label: 'Line height', min: 0.6, max: 2.5, step: 0.05, get: () => L.lineHeight, set: (v) => { L.lineHeight = v; remeasureText(L); } })));
  box.append(section('Outlines',
    textButton('Create outlines', () => createOutlinesFor([L]), 'btn-block create-outlines', 'outline'),
    el('p', { class: 'help' }, 'Turns the letters into vector shapes with the font’s own points, so they look exactly the same. Edit the points with Direct Selection (A). The words can’t be retyped afterward.')));
}
/* Lists: bullets, numbers, roman numerals and letters, with levels (Tab / Shift+Tab while typing) */
function buildTextLists(box, L) {
  if (!textBoxResizable(L)) return;
  const quick = segmented({ options: [['none', 'No list', 'tAlignL'], ['bullets', `Bullets (⇧${MOD}8)`, 'listBullet'], ['numbers', `Numbers (⇧${MOD}7)`, 'listNum']], get: () => listStateOf(L), set: (v) => applyListStyle(L, v === 'bullets' ? 'disc' : v === 'numbers' ? 'decimal' : 'none'), iconOnly: true, commitLabel: null, cls: 'list-quick' });
  const cur = () => { const ps = listTargetParas(L).paras; const st = ps.map((p) => paraListStyle(p) || (L.list && L.list !== 'none' ? L.list : 'none')).find((x) => x !== 'none'); return st || 'none'; };
  const styleSel = selectField({ label: 'Style', options: LIST_STYLES, get: cur, set: (v) => applyListStyle(L, v), commitLabel: null });
  const lvl = el('div', { class: 'btn-row list-levels' },
    el('button', { class: 'seg-btn', title: 'Move out a level (Shift+Tab while typing)', 'aria-label': 'Decrease indent', html: icon('indentLess', 17), onclick: () => indentAll(L, -1) }),
    el('button', { class: 'seg-btn', title: 'Move in a level (Tab while typing)', 'aria-label': 'Increase indent', html: icon('indentMore', 17), onclick: () => indentAll(L, 1) }));
  const kids = [el('div', { class: 'list-row' }, quick, lvl), styleSel];
  const numbered = L.text.split('\n').some((p) => { const st = paraListStyle(p) || (L.list !== 'none' && L.list); return st && !BULLET_LISTS.has(st); });
  if (numbered) kids.push(slider({ label: 'Start at', min: 1, max: 50, hardMax: 3999, get: () => listStartOf(L), set: (v) => setListStart(L, Math.max(1, Math.round(v))), commitLabel: 'List start' }));
  kids.push(el('p', { class: 'help' }, 'While typing, start a line with - or * and a space for bullets, or 1. a. i. and a space for numbers, letters or roman numerals. Enter starts the next item; Enter on an empty item ends the list. Tab and Shift+Tab move an item in and out a level.'));
  const sec = section('Lists', ...kids);
  sec.classList.add('keeps-typing');
  box.append(sec);
}
/* indent from the panel: the line with the cursor while typing, otherwise every line */
function indentAll(L, dir) {
  if (App.editingTextId === L.id && TextEd.canvas) { indentParagraphs(L, dir); $('#textEditor').focus(); commit(dir > 0 ? 'Indent' : 'Outdent'); return; }
  const next = L.text.split('\n').map((p) => (dir > 0 ? ((p.match(/^\t*/) || [''])[0].length < 6 ? '\t' + p : p) : p.replace(/^\t/, ''))).join('\n');
  if (next === L.text) return;
  L.text = next; remeasureText(L); commit(dir > 0 ? 'Indent' : 'Outdent'); UI.syncProps(); requestRender();
}
function setBoxWidth(L, w) {
  const left = L.align === 'left' || L.align === 'justify', right = L.align === 'right';
  const oldW = L.w, oldH = L.h;
  L.boxW = w > 0 ? w : 0;
  measureTextLayer(L);
  // keep the aligned edge (and the top) where it was
  const dx = left ? (L.w - oldW) / 2 : right ? -(L.w - oldW) / 2 : 0, dy = (L.h - oldH) / 2;
  const c = Math.cos(L.rot * DEG), s = Math.sin(L.rot * DEG);
  L.cx += dx * c - dy * s; L.cy += dx * s + dy * c;
  commit(w > 0 ? 'Box width' : 'Fit box to text'); UI.syncProps(); requestRender();
}
async function createOutlinesFor(Ls) {
  Ls = Ls.filter((l) => l.type === 'text' && !l.locked);
  if (!Ls.length) return;
  if (App.editingTextId) commitTextEdit();
  busy(true, 'Creating outlines…'); await nextFrame();
  let traced = 0;
  try {
    for (const L of Ls) { const V = await createTextOutlines(L).catch((err) => { console.warn(err); return null; }); if (!V) { await convertTextToVector(L); traced++; } }
    commit('Create outlines');
    UI.selectionChanged();
    toast(traced ? 'Outlines created. This font’s files aren’t readable, so the letters were traced instead.' : 'Outlines created. Use Direct Selection (A) to edit the points.', traced ? 'info' : 'ok', 4500);
  } finally { busy(false); }
}

/* ---------- Effects ---------- */
function buildTextEffects(box, L) {
  // style: shadow, outline, neon…
  const grid = el('div', { class: 'fx-grid' });
  for (const type of Object.keys(EFFECTS)) {
    const b = el('button', { class: 'fx-card', title: EFFECTS[type].label, onclick: () => { L.effect = effectDefaults(type); if (type === 'splice' || type === 'background') L.effect.color = brandKit().colors[0] || L.effect.color; commit('Effect'); UI.refreshProps(true); requestRender(); } }, fxPreview(type, L), el('span', {}, EFFECTS[type].label));
    bind(() => b.classList.toggle('on', L.effect?.type === type));
    grid.append(b);
  }
  const e = L.effect;
  const params = [];
  const P = (o) => params.push(slider({ commitLabel: 'Effect', ...o }));
  const C = (label, key) => params.push(colorField({ label, get: () => e[key] || L.color, set: (v) => { e[key] = v; }, commitLabel: 'Effect' }));
  switch (e.type) {
    case 'shadow': P({ label: 'Offset', min: 0, max: 100, get: () => e.distance, set: (v) => { e.distance = v; } }); P({ label: 'Direction', min: -180, max: 180, get: () => e.angle, set: (v) => { e.angle = v; }, suffix: '°' }); P({ label: 'Blur', min: 0, max: 100, get: () => e.blur, set: (v) => { e.blur = v; } }); P({ label: 'Transparency', min: 0, max: 100, get: () => 100 - e.opacity, set: (v) => { e.opacity = 100 - v; } }); C('Shadow color', 'color'); break;
    case 'lift': P({ label: 'Intensity', min: 0, max: 100, get: () => e.intensity, set: (v) => { e.intensity = v; } }); break;
    case 'outline': P({ label: 'Thickness', min: 1, max: 40, get: () => e.thickness, set: (v) => { e.thickness = v; } }); C('Outline color', 'color'); break;
    case 'hollow': P({ label: 'Thickness', min: 1, max: 30, get: () => e.thickness, set: (v) => { e.thickness = v; } }); break;
    case 'splice': P({ label: 'Thickness', min: 1, max: 30, get: () => e.thickness, set: (v) => { e.thickness = v; } }); P({ label: 'Offset', min: 0, max: 60, get: () => e.distance, set: (v) => { e.distance = v; } }); P({ label: 'Direction', min: -180, max: 180, get: () => e.angle, set: (v) => { e.angle = v; }, suffix: '°' }); C('Fill color', 'color'); break;
    case 'echo': P({ label: 'Offset', min: 0, max: 60, get: () => e.distance, set: (v) => { e.distance = v; } }); P({ label: 'Direction', min: -180, max: 180, get: () => e.angle, set: (v) => { e.angle = v; }, suffix: '°' }); C('Echo color', 'color'); break;
    case 'glitch': P({ label: 'Offset', min: 0, max: 30, get: () => e.offset, set: (v) => { e.offset = v; } }); C('Left color', 'color1'); C('Right color', 'color2'); break;
    case 'neon': P({ label: 'Glow', min: 0, max: 100, get: () => e.intensity, set: (v) => { e.intensity = v; } }); break;
    case 'background': P({ label: 'Roundness', min: 0, max: 100, get: () => e.roundness, set: (v) => { e.roundness = v; } }); P({ label: 'Spread', min: 0, max: 100, get: () => e.spread, set: (v) => { e.spread = v; } }); P({ label: 'Opacity', min: 0, max: 100, get: () => e.opacity, set: (v) => { e.opacity = v; } }); C('Background color', 'color'); break;
  }
  box.append(section('Style', grid, ...params));
  buildTextShape(box, L);
  buildTextPath(box, L);
}

/* the Shape section: Curve, plus warps like Illustrator's (Arc, Bulge, Flag, Fisheye…) */
function textShapeKind(L) { return textOnPath(L) ? 'path' : L.warp?.type && L.warp.type !== 'none' ? L.warp.type : Math.abs(L.curve) >= 1 ? 'curve' : 'none'; }
function setTextShape(L, kind) {
  if (kind === 'curve') { L.warp = null; L.pathText = null; if (Math.abs(L.curve) < 1) L.curve = 40; }
  else if (kind === 'none') { L.warp = null; L.pathText = null; L.curve = 0; }
  else { L.curve = 0; L.pathText = null; L.warp = { ...WARP_DEFAULTS, ...(L.warp || {}), type: kind }; }
  remeasureText(L); commit('Text shape'); UI.refreshProps(true); requestRender();
}
function warpPreview(type, size = 46) {
  const c = document.createElement('canvas');
  const dpr = 2; c.width = c.height = size * dpr;
  c.style.width = c.style.height = size + 'px';
  const x = c.getContext('2d');
  const W = 18, H = 8;
  const f = type === 'none' ? (a, b) => [a, b] : type === 'curve' ? warpFn({ type: 'arc', bend: 55 }, W, H) : warpFn({ type, bend: 60 }, W, H);
  const lines = [];
  for (const v of [-1, -1 / 3, 1 / 3, 1]) { const pts = []; for (let i = 0; i <= 24; i++) pts.push(f((i / 12 - 1) * W, v * H)); lines.push(pts); }
  for (const u of [-1, -0.5, 0, 0.5, 1]) { const pts = []; for (let i = 0; i <= 12; i++) pts.push(f(u * W, (i / 6 - 1) * H)); lines.push(pts); }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const l of lines) for (const [a, b] of l) { x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); }
  const k = (size - 10) / Math.max(x1 - x0, y1 - y0);
  x.setTransform(dpr * k, 0, 0, dpr * k, dpr * (size / 2 - ((x0 + x1) / 2) * k), dpr * (size / 2 - ((y0 + y1) / 2) * k));
  x.lineWidth = 1.3 / k; x.lineJoin = 'round'; x.strokeStyle = cssVar('--fg') || '#333';
  // the outer edge darker, the inner lines lighter
  lines.forEach((l, i) => {
    x.globalAlpha = i === 0 || i === 3 || i === 4 || i === 8 ? 1 : 0.4;
    x.beginPath(); l.forEach(([a, b], j) => (j ? x.lineTo(a, b) : x.moveTo(a, b))); x.stroke();
  });
  return c;
}
function buildTextShape(box, L) {
  const kind = textShapeKind(L);
  const grid = el('div', { class: 'warp-grid' });
  for (const [id, label] of [['none', 'None'], ['curve', 'Curve'], ...WARPS]) {
    grid.append(el('button', { class: 'warp-card' + (kind === id ? ' on' : ''), title: label, onclick: () => setTextShape(L, id) }, warpPreview(id, 38), el('span', {}, label)));
  }
  const kids = [grid];
  if (kind === 'curve') {
    kids.push(slider({ label: 'Curve', min: -100, max: 100, get: () => L.curve, set: (v) => { L.curve = Math.abs(v) < 2 ? 2 * Math.sign(v || 1) : v; remeasureText(L); }, commitLabel: 'Curve' }),
      el('p', { class: 'help' }, 'Curved text runs on one line. Drag left to curve it downward.'));
  } else if (L.warp && L.warp.type !== 'none') {
    const w = L.warp;
    const S = (label, key, min, max) => slider({ label, min, max, get: () => w[key] ?? 0, set: (v) => { w[key] = v; remeasureText(L); }, suffix: '%', commitLabel: 'Warp' });
    kids.push(S('Bend', 'bend', -100, 100), S('Horizontal distortion', 'h', -100, 100), S('Vertical distortion', 'v', -100, 100));
    const st = TextOutlines.cache.get(TextOutlines.key(L.font, L.weight, L.italic));
    if (st?.state === 'none') kids.push(el('p', { class: 'help warn' }, 'This font’s letter shapes can’t be read, so the warp can’t show. Pick another font, like one of Oholio Design’s.'));
    else if (!st || st.state === 'loading') { TextOutlines.get(L); kids.push(el('p', { class: 'help' }, 'Loading the letter shapes…')); }
    else kids.push(el('p', { class: 'help' }, 'The text stays editable. Create outlines (in Design) keeps the warped shape as vector points.'));
  }
  box.append(section('Shape', ...kids));
}

/* the Text on a path section */
function setPathShape(L, shape) {
  if (shape === 'none') L.pathText = null;
  else if (shape === 'custom' && !(L.pathText?.pts?.length > 1)) {
    toast(`Draw a line with the Pen or Pencil, select it and this text together (Shift-click), then choose Put text on path.`, 'info', 6000);
    return;
  } else L.pathText = { ...PATH_DEFAULTS, ...(L.pathText || {}), shape };
  if (shape !== 'none') { L.curve = 0; L.warp = null; L.rot = 0; }
  remeasureText(L); commit('Text on a path'); UI.refreshProps(true); requestRender();
}
function pathShapePreview(shape, size = 38) {
  const c = document.createElement('canvas');
  const dpr = 2; c.width = c.height = size * dpr;
  c.style.width = c.style.height = size + 'px';
  const x = c.getContext('2d');
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  x.strokeStyle = cssVar('--fg') || '#333'; x.lineWidth = 1.6; x.lineCap = 'round';
  const m = size / 2;
  x.beginPath();
  if (shape === 'none') { x.moveTo(6, m); x.lineTo(size - 6, m); }
  else if (shape === 'circle' || shape === 'circleBottom') x.arc(m, m, m - 6, 0, Math.PI * 2);
  else if (shape === 'wave') { for (let i = 0; i <= 30; i++) { const t = i / 30; const px = 4 + t * (size - 8), py = m - Math.sin(t * Math.PI * 2.4) * (size * 0.2); i ? x.lineTo(px, py) : x.moveTo(px, py); } }
  else if (shape === 'arcUp') x.arc(m, m + 6, m - 6, Math.PI, 0);
  else { x.moveTo(5, size - 9); x.bezierCurveTo(size * 0.3, 4, size * 0.6, size, size - 5, 9); }
  x.stroke();
  // little letters riding the path
  x.fillStyle = BRAND.colors.primary;
  const dots = shape === 'circle' ? [[m, 6], [m - 9, 8.5], [m + 9, 8.5]] : shape === 'circleBottom' ? [[m, size - 6], [m - 9, size - 8.5], [m + 9, size - 8.5]] : shape === 'arcUp' ? [[m, 12], [m - 9, 14.5], [m + 9, 14.5]] : shape === 'none' ? [[m - 8, m], [m, m], [m + 8, m]] : [];
  for (const [a, b] of dots) { x.beginPath(); x.arc(a, b, 2.4, 0, Math.PI * 2); x.fill(); }
  return c;
}
function buildTextPath(box, L) {
  const P = L.pathText || {};
  const cur = textOnPath(L) ? P.shape : 'none';
  const grid = el('div', { class: 'warp-grid path-grid' });
  for (const [id, label] of [['none', 'Off'], ...PATH_SHAPES]) {
    grid.append(el('button', { class: 'warp-card' + (cur === id ? ' on' : ''), title: label, onclick: () => setPathShape(L, id) }, pathShapePreview(id), el('span', {}, label)));
  }
  const kids = [grid];
  if (cur !== 'none') {
    const S = (label, key, min, max, suffix = '') => slider({ label, min, max, get: () => L.pathText[key] ?? 0, set: (v) => { L.pathText[key] = v; remeasureText(L); }, suffix, commitLabel: 'Text on a path' });
    if (cur !== 'custom') kids.push(S(cur === 'wave' ? 'Wave height' : 'Size', 'size', 5, 100, '%'));
    kids.push(S(cur === 'circle' || cur === 'circleBottom' ? 'Turn' : 'Position', 'offset', -100, 100));
    const flip = el('input', { type: 'checkbox', checked: !!L.pathText.flip });
    flip.addEventListener('change', () => { L.pathText.flip = flip.checked; remeasureText(L); commit('Flip text on path'); requestRender(); });
    kids.push(el('label', { class: 'opt-check' }, flip, el('span', {}, 'Flip to the other side')),
      el('p', { class: 'help' }, cur === 'custom' ? 'The text follows the line you drew. The dashed line shows the path while the text is selected.' : 'Tip: for a round badge, use Circle for the top words and Circle, bottom for the words underneath.'));
  } else {
    kids.push(el('p', { class: 'help' }, 'Run the words around a circle or along a wave. To use your own line, draw it with the Pen or Pencil, select it with this text, and choose Put text on path.'));
  }
  box.append(section('Text on a path', ...kids));
}

/* text + a drawn line (vector or shape) → the text runs along the line; the line becomes the text's path */
function flattenSub(sub, per = 14) {
  const n = sub.nodes, pts = [[n[0].x, n[0].y]];
  const segs = n.length - 1 + (sub.closed ? 1 : 0);
  for (let i = 0; i < segs; i++) {
    const a = n[i], b = n[(i + 1) % n.length];
    if (isLine(a, b)) { pts.push([b.x, b.y]); continue; }
    for (let k = 1; k <= per; k++) { const p = cubicAt(a, b, k / per); pts.push([p.x, p.y]); }
  }
  return pts;
}
function putTextOnPath(T, P) {
  if (!T || !P) return false;
  const subs = layerDocSubs(P).filter((s) => s.nodes.length > 1);
  if (!subs.length) { toast('That shape has no line to follow.'); return false; }
  const sub = subs.map((s) => ({ s, b: subBounds([s]) })).sort((a, b) => (b.b.w + b.b.h) - (a.b.w + a.b.h))[0].s;
  let pts = flattenSub(sub);
  if (sub.closed) pts.push(pts[0]);
  const b = subBounds([sub]);
  const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  pts = pts.map(([x, y]) => [x - c.x, y - c.y]);
  T.pathText = { ...PATH_DEFAULTS, shape: 'custom', pts, closed: !!sub.closed };
  T.curve = 0; T.warp = null; T.rot = 0; T.flipX = T.flipY = false;
  measureTextLayer(T);
  const sh = T._layout.pathShift || [0, 0];
  T.cx = c.x + sh[0]; T.cy = c.y + sh[1];
  T.ab = P.ab;
  removeLayer(P.id);
  setSelection([T.id], { expand: false });
  commit('Put text on path');
  UI.textTab = 'effects'; store.set('textTab', 'effects');
  UI.selectionChanged(); requestRender();
  toast('The text now follows your line. Move it along with Position under Effects › Text on a path.', 'ok', 5000);
  return true;
}
Actions.textOnPath = function () {
  const Ls = selectedLayers();
  const T = Ls.find((l) => l.type === 'text'), P = Ls.find((l) => l.type === 'vector' || l.type === 'shape');
  if (P && !T) { const N = Actions.addText({ text: 'Your words follow this line', color: undefined }, 0.05); if (N) return putTextOnPath(N, P); return; }
  if (!T || !P) { toast('Select some text and a line you drew (Shift-click both), then try again.', 'info', 5000); return; }
  putTextOnPath(T, P);
};

/* ============ the Text panel (left) ============ */
/* a preview card on light grey with dark ink, so every style reads clearly */
const CARD_INK = '#1d2033';
function comboColors(props, ink, accent) {
  const p = JSON.parse(JSON.stringify(props));
  if (!p.color || p.color === 'ink') p.color = ink; else if (p.color === 'accent') p.color = accent;
  if (p.effect?.color === 'accent') p.effect.color = accent;
  if (p.effect?.color === 'ink') p.effect.color = ink;
  return p;
}
/* lay a combination out (sizes from k × unit, stacked with its gaps), centered on (0, 0) */
function comboLayers(combo, unit, ink, accent) {
  const Ls = combo.layers.map((p) => makeTextLayer({ ...comboColors(p.props, ink, accent), size: Math.max(6, Math.round(unit * p.k * 10) / 10) }));
  const total = Ls.reduce((s, L, i) => s + L.h + (i ? (combo.layers[i].gap ?? 0.02) * unit : 0), 0);
  let y = -total / 2;
  Ls.forEach((L, i) => { if (i) y += (combo.layers[i].gap ?? 0.02) * unit; L.cx = 0; L.cy = y + L.h / 2; y += L.h; });
  return Ls;
}
function presetCanvas(combo, w = 236, h = 104) {
  const save = App.doc;
  if (!App.doc) App.doc = { artboards: [makeArtboard({ w: 1000, h: 1000 })], active: null };
  const Ls = comboLayers(combo, 1000, CARD_INK, BRAND.colors.primary);
  App.doc = save;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const L of Ls) { const pad = L.effect?.type === 'splice' ? L.size * 0.1 : 0; x0 = Math.min(x0, -L.w / 2 - pad); x1 = Math.max(x1, L.w / 2 + pad); y0 = Math.min(y0, L.cy - L.h / 2 - pad); y1 = Math.max(y1, L.cy + L.h / 2 + pad); }
  const s = Math.min(1.2, (w - 30) / (x1 - x0), (h - 22) / (y1 - y0));
  const c = document.createElement('canvas');
  const dpr = 2; c.width = w * dpr; c.height = h * dpr;
  c.className = 'preset-canvas';
  const x = c.getContext('2d');
  x.setTransform(dpr * s, 0, 0, dpr * s, dpr * (w / 2 - ((x0 + x1) / 2) * s), dpr * (h / 2 - ((y0 + y1) / 2) * s));
  for (const L of Ls) { x.save(); x.translate(L.cx, L.cy); drawText(x, L); x.restore(); }
  return c;
}
/* add a preset: one text layer, or several stacked and grouped (a font combination) */
async function addTextCombo(combo) {
  if (!App.doc) return;
  const a = AB();
  const darkInk = !(a.background && luminance(a.background) < 0.45);
  const ink = darkInk ? '#14173a' : '#ffffff', accent = darkInk ? BRAND.colors.primary : BRAND.colors.light;
  // warped presets wait a moment for their letter shapes, so they land at their real size
  await Promise.all(combo.layers.filter((p) => p.props.warp).map((p) => TextOutlines.ready({ font: p.props.font, weight: p.props.weight, italic: !!p.props.italic }).catch(() => null)));
  const made = comboLayers(combo, abMin(a), ink, accent);
  const c = abCenter(a);
  for (const L of made) { L.cx += c.x; L.cy += c.y; L.ab = a.id; addLayer(L, { index: App.layers.length }); }
  setSelection(made.map((l) => l.id), { expand: false });
  if (made.length > 1) groupSelection();
  commit('Add ' + combo.label.toLowerCase());
  UI.selectionChanged(); setTool('move');
}
function drawerText(body) {
  const kit = brandKit();
  for (const p of TEXT_PRESETS) {
    const font = p.role === 'body' ? kit.body : kit.heading;
    const ws = fontInfo(font).weights;
    const w = ws.reduce((a, b) => (Math.abs(b - p.props.weight) < Math.abs(a - p.props.weight) ? b : a));
    body.append(el('button', { class: 'text-preset text-preset-' + p.role, onclick: () => Actions.addText({ ...p.props, font, weight: w }, p.k) },
      el('span', { style: { fontFamily: `"${font}", ${fontFallback(font)}`, fontWeight: w, fontSize: p.px + 'px', letterSpacing: (p.props.tracking || 0) / 1000 + 'em' } }, p.label)));
  }
  // text on a path
  body.append(sub('Text on a path'));
  const pg = el('div', { class: 'path-row' });
  const addOnPath = (shape, text) => {
    const L = Actions.addText({ text, font: kit.heading, weight: Math.max(...fontInfo(kit.heading).weights.filter((x) => x <= 800), fontInfo(kit.heading).weights[0]), upper: true, tracking: 120 }, 0.05);
    if (!L) return;
    L.pathText = { ...PATH_DEFAULTS, shape, size: shape === 'circle' ? 70 : 60 };
    remeasureText(L); commit('Text on a path'); UI.textTab = 'effects'; store.set('textTab', 'effects'); UI.refreshProps(true); requestRender();
  };
  pg.append(
    el('button', { class: 'path-btn', title: 'Text around a circle', onclick: () => addOnPath('circle', 'All are welcome · All are welcome · ') }, pathShapePreview('circle', 34), el('span', {}, 'Circle')),
    el('button', { class: 'path-btn', title: 'Text along a wave', onclick: () => addOnPath('wave', 'Make some waves') }, pathShapePreview('wave', 34), el('span', {}, 'Wave')),
    el('button', { class: 'path-btn', title: 'Text over a rainbow arc', onclick: () => addOnPath('arcUp', 'Summer camp') }, pathShapePreview('arcUp', 34), el('span', {}, 'Rainbow')),
    el('button', { class: 'path-btn', title: 'Put text on a line you drew', onclick: () => Actions.textOnPath() }, pathShapePreview('custom', 34), el('span', {}, 'My path')));
  body.append(pg, note('My path: draw a line with the Pen or Pencil, keep it selected (with some text, if you like), then click My path.'));
  // font combinations
  body.append(sub('Font combinations'));
  const grid = el('div', { class: 'combo-grid' });
  for (const cmb of TEXT_COMBOS) {
    grid.append(el('button', { class: 'combo-card', title: `Add ${cmb.label}`, onclick: () => addTextCombo(cmb) },
      presetCanvas(cmb), el('span', {}, cmb.label)));
  }
  body.append(grid);
  body.append(sub('Shaped and styled'));
  const g2 = el('div', { class: 'combo-grid' });
  for (const cmb of TEXT_LOOKS) g2.append(el('button', { class: 'combo-card', title: `Add ${cmb.label}`, onclick: () => addTextCombo(cmb) }, presetCanvas(cmb), el('span', {}, cmb.label)));
  body.append(g2);
}
