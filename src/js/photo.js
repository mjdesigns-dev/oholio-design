/* Oholio Design — photo panel: Design · Adjust · Effect tabs */
'use strict';

UI.photoTab = store.get('photoTab', 'design');
const PHOTO_TABS = [['design', 'Design', 'design'], ['adjust', 'Adjust', 'adjust'], ['effect', 'Effect', 'fx']];

function buildImageProps(box, L) {
  if (L.placeholder) {
    box.append(section('Frame', el('div', { class: 'frame-empty', html: `${icon('frame', 26)}<span>This frame is empty. Drag a photo onto it, or choose one.</span>` }),
      textButton('Choose a photo…', () => Actions.replacePhoto(L), 'btn-primary btn-block', 'image')));
    buildFrameSection(box, L);
    return;
  }
  const tabs = el('div', { class: 'ptabs', role: 'tablist', 'aria-label': 'Photo settings' });
  for (const [id, label, ic] of PHOTO_TABS) {
    tabs.append(el('button', { class: 'ptab' + (UI.photoTab === id ? ' on' : ''), role: 'tab', 'aria-selected': String(UI.photoTab === id), onclick: () => { UI.photoTab = id; store.set('photoTab', id); UI.refreshProps(true); $('#props').scrollTop = 0; }, html: icon(ic, 16) + `<span>${label}</span>` }));
  }
  box.append(el('div', { class: 'ptabs-wrap' }, tabs));
  if (UI.photoTab === 'adjust') buildPhotoAdjust(box, L);
  else if (UI.photoTab === 'effect') buildPhotoEffect(box, L);
  else buildPhotoDesign(box, L);
}

/* ---------- Design ---------- */
function buildPhotoDesign(box, L) {
  box.append(section('Photo', el('div', { class: 'cut-grid' },
    !L.drawing ? textButton('Crop', () => startCrop(L), '', 'crop') : null,
    textButton('Replace', () => Actions.replacePhoto(L), '', 'image'),
    textButton('Rotate 90°', () => Actions.rotate90(), '', 'rotate90'),
    textButton('Flip', () => Actions.flip('x'), '', 'flipH'))));
  if (!L.drawing) buildFrameSection(box, L);
  buildBackgroundRemover(box, L);
  buildPhotoBrush(box, L);
  if (!L.drawing) box.append(section('Vectorize', textButton('Image Trace…', () => openImageTrace(L), 'btn-block', 'trace'), el('p', { class: 'help' }, 'Turn this image into editable vector shapes.')));
  buildArrangeProps(box, [L]);
}
function miniRange(label, min, max, get, set, suffix = '') {
  const r = el('input', { type: 'range', class: 'range', min, max, value: get(), 'aria-label': label });
  const v = el('span', { class: 'opt-val' }, get() + suffix);
  setRangeFill(r);
  r.addEventListener('input', () => { set(+r.value); v.textContent = r.value + suffix; setRangeFill(r); UI.refreshOptions(); requestRender(); });
  return el('div', { class: 'ctl' }, el('div', { class: 'ctl-top' }, el('label', {}, label), v), r);
}
function buildBackgroundRemover(box, L) {
  const hasNative = isNative() && window.oholiNative.removeBackground;
  const wandMode = segmented({ options: [['erase', 'Erase', 'eraser'], ['restore', 'Restore', 'restore']], get: () => App.opts.wand.mode, set: (v) => { App.opts.wand.mode = v; setTool('wand'); UI.refreshOptions(); requestRender(); }, commitLabel: null, cls: 'seg-full' });
  const wandOn = App.tool === 'wand';
  const brushOn = App.tool === 'eraser' || App.tool === 'restore';
  box.append(section('Remove background',
    el('div', { class: 'cut-grid' },
      el('button', { class: 'btn btn-ai', onclick: () => aiCutout(L), html: icon('sparkle', 16) + '<span>AI Cutout</span>' }),
      textButton('Color Cutout', () => colorCutout(L), '', 'scissors'),
      L.mask ? textButton('Reset cutout', () => resetMask(L), '', 'undo') : textButton('Wand', () => setTool('wand'), wandOn ? 'on' : '', 'wand')),
    el('div', { class: 'subsec' + (wandOn ? ' active' : '') },
      el('div', { class: 'subsec-head' }, el('span', { html: icon('wand', 15) + '<b>Wand</b>' }), el('span', { class: 'help' }, App.opts.wand.mode === 'restore' ? 'Click an erased area to bring it back' : 'Click a color to erase it')),
      wandMode,
      miniRange('Tolerance', 1, 100, () => App.opts.wand.tolerance, (v) => { App.opts.wand.tolerance = v; })),
    el('div', { class: 'subsec' + (brushOn ? ' active' : '') },
      el('div', { class: 'subsec-head' }, el('span', { html: icon('brush', 15) + '<b>Brush</b>' }), el('span', { class: 'help' }, 'Paint to erase or bring back details')),
      el('div', { class: 'seg seg-full' },
        el('button', { class: 'seg-btn' + (App.tool === 'eraser' ? ' on' : ''), onclick: () => { setTool('eraser'); UI.refreshProps(true); }, html: icon('eraser', 15) + '<span>Erase</span>' }),
        el('button', { class: 'seg-btn' + (App.tool === 'restore' ? ' on' : ''), onclick: () => { if (!L.mask) { toast('Nothing has been erased yet. Restore paints back erased areas.'); return; } setTool('restore'); UI.refreshProps(true); }, html: icon('restore', 15) + '<span>Restore</span>' })),
      miniRange('Brush size', 1, 400, () => App.opts[App.tool === 'restore' ? 'restore' : 'eraser'].size, (v) => { App.opts.eraser.size = v; App.opts.restore.size = v; }, 'px'),
      miniRange('Softness', 0, 100, () => 100 - App.opts[App.tool === 'restore' ? 'restore' : 'eraser'].hardness, (v) => { App.opts.eraser.hardness = 100 - v; App.opts.restore.hardness = 100 - v; }, '%')),
    el('p', { class: 'help' }, (hasNative ? 'AI Cutout finds the subject on your computer; nothing is uploaded. ' : 'AI Cutout runs in the desktop app; Color Cutout works anywhere for plain backgrounds. ') + 'While restoring, erased areas show faintly so you can see what to bring back.')));
}
function buildPhotoBrush(box, L) {
  const o = App.opts.brush;
  const B = brushType(o.type);
  const pick = el('button', { class: 'brush-pick brush-pick-wide', 'aria-haspopup': 'true', title: 'Choose a brush' }, brushPreview(o.type, o.color, 90, 24), el('span', {}, B.label), el('span', { class: 'chev', html: icon('chevDown', 13) }));
  pick.addEventListener('click', () => openBrushMenu(pick, 'brush'));
  const painting = App.tool === 'brush';
  box.append(section('Brush',
    el('p', { class: 'help' }, L.drawing ? 'Paint on this drawing layer.' : 'Paint right on this photo, or on a new layer above it.'),
    pick,
    colorField({ label: 'Color', get: () => o.color, set: (v) => { o.color = v; UI.refreshOptions(); }, commitLabel: null }),
    miniRange('Size', 1, 400, () => o.size, (v) => { o.size = v; }, 'px'),
    miniRange('Opacity', 1, 100, () => o.opacity, (v) => { o.opacity = v; }, '%'),
    el('div', { class: 'cut-grid' },
      textButton(painting ? 'Painting…' : 'Paint on photo', () => { setSelection([L.id], { expand: false }); setTool('brush'); UI.refreshProps(true); }, painting ? 'btn-primary' : '', 'paint'),
      textButton('New paint layer', () => Actions.newDrawingLayer(), '', 'plus'))));
}
function buildFrameSection(box, L) {
  const grid = el('div', { class: 'frame-grid' });
  const opts = [['none', 'None'], ...FRAME_KINDS];
  for (const [k, label] of opts) {
    const b = el('button', { class: 'frame-chip' + ((L.frame || 'none') === k ? ' on' : ''), title: label, onclick: () => Actions.addFrame(k) }, k === 'none' ? el('span', { class: 'frame-none', html: icon('close', 16) }) : framePreview(k, 30));
    grid.append(b);
  }
  if (L.frame === 'path') grid.append(el('button', { class: 'frame-chip on', title: 'Custom shape' }, framePreview('path', 30, L)));
  const kids = [grid];
  if (L.frame) {
    if (!L.placeholder) kids.push(...framePhotoControls(L));
    kids.push(slider({ label: 'Border', min: 0, max: 60, get: () => L.frameBorder?.width || 0, set: (v) => { L.frameBorder = { ...(L.frameBorder || { color: '#ffffff' }), width: v }; }, suffix: 'px', commitLabel: 'Frame border' }));
    if (L.frameBorder?.width) kids.push(colorField({ label: 'Border color', get: () => L.frameBorder.color, set: (v) => { L.frameBorder.color = v; }, commitLabel: 'Frame border' }));
    if (L.frame === 'path') kids.push(textButton('Release clipping shape', () => Actions.releaseClip(), 'btn-small btn-block', 'clip'));
  }
  kids.push(el('p', { class: 'help' }, `To use your own shape, select this photo and a shape, vector or text, then choose Clip (${MOD}7).`));
  box.append(section('Frame', ...kids));
}

/* zoom, fit / fill and move for the photo inside a frame */
function framePhotoControls(L) {
  const minZ = Math.max(1, Math.floor(frameFitZoom(L) * 100));
  const z = slider({ label: 'Photo zoom', min: minZ, max: FRAME_ZOOM_MAX * 100, get: () => Math.round(frameZoom(L) * 100), set: (v) => { setFrameZoom(L, v / 100); }, suffix: '%', commitLabel: 'Zoom photo in frame', hardMin: minZ, hardMax: FRAME_ZOOM_MAX * 100 });
  const pos = App.crop?.id === L.id;
  return [z,
    el('div', { class: 'cut-grid frame-fit' },
      textButton('Fill', () => { coverCrop(L); commit('Fill frame'); UI.syncProps(); UI.refreshOptions(); requestRender(); }, '', 'fit'),
      textButton('Fit', () => { fitFrame(L); commit('Fit photo in frame'); UI.syncProps(); UI.refreshOptions(); requestRender(); }, '', 'image'),
      textButton(pos ? 'Done' : 'Move', () => { if (pos) { applyCrop(); setTool('move'); } else startCrop(L); UI.refreshProps(true); }, pos ? 'btn-primary' : '', pos ? 'check' : 'hand')),
    el('p', { class: 'help' }, pos ? 'Drag the photo to move it. Drag a round corner handle to make it bigger or smaller.' : 'Fill covers the frame; Fit shows the whole photo. Double-click the frame to drag the photo around inside it.')];
}

/* ---------- Adjust ---------- */
function buildPhotoAdjust(box, L) {
  const looks = el('div', { class: 'looks' });
  for (const lk of LOOKS) {
    const b = el('button', { class: 'look', title: lk.label, onclick: () => { L.adj = { ...ADJ_DEFAULTS, ...lk.adj }; L.look = lk.id; commit('Look: ' + lk.label); UI.syncProps(); requestRender(); } }, lookThumb(L, lk), el('span', {}, lk.label));
    bind(() => b.classList.toggle('on', L.look === lk.id));
    looks.append(b);
  }
  box.append(section('Looks', looks));
  const adj = (label, key, min, max, suffix = '') => slider({ label, min, max, get: () => L.adj[key] ?? ADJ_DEFAULTS[key], set: (v) => { L.adj[key] = v; L.look = 'custom'; }, suffix, commitLabel: label });
  box.append(section('Light',
    adj('Brightness', 'brightness', 0, 200, '%'), adj('Contrast', 'contrast', 0, 200, '%'), adj('Vignette', 'vignette', 0, 100, '%')));
  box.append(section('Color',
    adj('Saturation', 'saturate', 0, 200, '%'), adj('Temperature', 'temperature', -100, 100), adj('Hue', 'hue', -180, 180, '°'),
    adj('Grayscale', 'grayscale', 0, 100, '%'), adj('Sepia', 'sepia', 0, 100, '%'), adj('Invert', 'invert', 0, 100, '%'),
    textButton('Reset adjustments', () => { L.adj = { ...ADJ_DEFAULTS }; L.look = 'none'; commit('Reset adjustments'); UI.syncProps(); requestRender(); }, 'btn-small')));
  box.append(section(null, el('p', { class: 'help' }, 'Blur, grain, halftone and other effects are in the Effect tab.')));
}

/* ---------- Effect ---------- */
/* a small copy of a shape for the effect menu's previews */
function shapeLookSource(L) {
  const key = JSON.stringify([L.shape, L.w, L.h, L.radius, L.points, L.sides, L.fill, L.stroke, L.strokeWidth]);
  if (L._lookSrc && L._lookSrcKey === key) return L._lookSrc;
  const pad = (L.strokeWidth > 0 ? L.strokeWidth / 2 : 0) + Math.max(L.w, L.h) * 0.08;
  const W = L.w + pad * 2, H = L.h + pad * 2, s = 72 / Math.max(W, H);
  const c = newCanvas(Math.max(1, Math.round(W * s)), Math.max(1, Math.round(H * s)));
  const x = c.getContext('2d');
  x.setTransform(s, 0, 0, s, c.width / 2, c.height / 2);
  drawShapePlain(x, L);
  L._lookSrc = c; L._lookSrcKey = key;
  return c;
}
function fxThumb(L, type) {
  const isShape = L.type === 'shape';
  const small = isShape ? shapeLookSource(L) : lookSource(L);
  const c = document.createElement('canvas'); c.width = small.width; c.height = small.height;
  try {
    const fake = makeFX(type);
    const src = copyCanvas(small);
    if (isShape && SOFT_EDGE_FX.has(type)) src.__alphaChecked = false;
    const out = fxDef(type).run(src, fake, { seed: 11 });
    c.getContext('2d').drawImage(out, 0, 0, c.width, c.height);
  } catch (_) { c.getContext('2d').drawImage(small, 0, 0); }
  return c;
}
function openFXMenu(anchor, L) {
  const wrap = el('div', { class: 'fx-menu' });
  for (const cat of FX_CATS) {
    wrap.append(el('div', { class: 'pop-title' }, cat));
    const g = el('div', { class: 'fx-menu-grid' });
    for (const D of FX_TYPES.filter((f) => f.cat === cat)) {
      g.append(el('button', { class: 'fx-pick', title: 'Add ' + D.label, onclick: () => {
        closePopover();
        L.fx = Array.isArray(L.fx) ? L.fx : [];
        const f = makeFX(D.id);
        if (D.params.some((p) => p.key === 'ink')) f.ink = brandKit().colors.find((c) => luminance(c) < 0.3) || f.ink;
        L.fx.push(f);
        UI.openFX = f.id;
        commit('Effect: ' + D.label);
        UI.refreshProps(true); requestRender();
      } }, fxThumb(L, D.id), el('span', {}, D.label)));
    }
    wrap.append(g);
  }
  openPopover(anchor, wrap, { width: 300, cls: 'pop-fx' });
}
function fxParamControl(L, f, p) {
  const label = p.label;
  if (p.kind === 'color') return colorField({ label, get: () => f[p.key], set: (v) => { f[p.key] = v; }, commitLabel: 'Effect' });
  if (p.kind === 'bool') {
    const cb = el('input', { type: 'checkbox', checked: !!f[p.key] });
    cb.addEventListener('change', () => { f[p.key] = cb.checked; commit('Effect'); requestRender(); UI.refreshProps(true); });
    return el('label', { class: 'opt-check' }, cb, el('span', {}, label));
  }
  if (p.kind === 'select') return segmented({ label, options: p.options, get: () => f[p.key], set: (v) => { f[p.key] = v; }, commitLabel: 'Effect' });
  const ctl = slider({ label, min: p.min, max: p.max, get: () => f[p.key], set: (v) => { f[p.key] = v; }, suffix: p.suffix, commitLabel: 'Effect' });
  const r = ctl.querySelector('input[type=range]');
  // a quick, smaller preview while dragging; full quality when you let go
  r.addEventListener('input', () => { L._fxDraft = true; });
  r.addEventListener('change', () => { L._fxDraft = false; requestRender(); });
  return ctl;
}
function buildPhotoEffect(box, L) {
  L.fx = Array.isArray(L.fx) ? L.fx : [];
  const add = el('button', { class: 'fx-add', 'aria-haspopup': 'true', html: icon('plus', 16) + '<span>Add an effect</span>' + icon('chevDown', 14) });
  add.addEventListener('click', () => openFXMenu(add, L));
  const stack = el('div', { class: 'fx-stack' });
  L.fx.forEach((f, i) => {
    const D = fxDef(f.type);
    if (!D) return;
    const open = UI.openFX === f.id;
    const head = el('div', { class: 'fx-head' },
      el('button', { class: 'fx-name', 'aria-expanded': String(open), onclick: () => { UI.openFX = open ? null : f.id; UI.refreshProps(true); }, html: icon(open ? 'chevDown' : 'chevRight', 14) + `<span>${D.label}</span>` }),
      iconButton(f.on === false ? 'eyeOff' : 'eye', f.on === false ? 'Show effect' : 'Hide effect', () => { f.on = f.on === false; commit('Effect'); UI.refreshProps(true); requestRender(); }, 'fx-ib'),
      i > 0 ? iconButton('up', 'Move up', () => { L.fx.splice(i - 1, 0, L.fx.splice(i, 1)[0]); commit('Reorder effects'); UI.refreshProps(true); requestRender(); }, 'fx-ib') : null,
      iconButton('trash', 'Remove effect', () => { L.fx.splice(i, 1); commit('Remove effect'); UI.refreshProps(true); requestRender(); }, 'fx-ib danger'));
    const card = el('div', { class: 'fx-item' + (f.on === false ? ' off' : '') }, head);
    if (open) card.append(el('div', { class: 'fx-params' }, ...D.params.map((p) => fxParamControl(L, f, p))));
    stack.append(card);
  });
  const isShape = L.type === 'shape';
  box.append(section('Effects', add,
    L.fx.length ? stack : el('p', { class: 'help' }, isShape ? 'Blur, film grain, halftone, glitch and more. Effects stack in order, and the shape stays editable in the Design tab.' : 'Blur, film grain, halftone, oil paint, glitch and more. Effects stack in order and never change the original photo.'),
    L.fx.length > 1 ? el('p', { class: 'help' }, 'Effects apply top to bottom.') : null));
  // shadow + glow
  const toggleSec = (title, key, defaults, build) => {
    const on = !!L[key]?.on;
    const sw = el('input', { type: 'checkbox', class: 'switch', checked: on, 'aria-label': title });
    sw.addEventListener('change', () => { L[key] = { ...defaults, ...(L[key] || {}), on: sw.checked }; commit(title); UI.refreshProps(true); requestRender(); });
    const s = section(null, el('div', { class: 'sec-toggle' }, el('h3', { class: 'sec-head' }, title), sw), ...(on ? build(L[key]) : []));
    box.append(s);
  };
  toggleSec('Shadow', 'shadow', SHADOW_DEFAULTS, (e) => [
    slider({ label: 'Blur', min: 0, max: 120, get: () => e.blur, set: (v) => { e.blur = v; }, commitLabel: 'Shadow' }),
    slider({ label: 'Distance', min: 0, max: 120, get: () => e.distance, set: (v) => { e.distance = v; }, commitLabel: 'Shadow' }),
    slider({ label: 'Direction', min: -180, max: 180, get: () => e.angle, set: (v) => { e.angle = v; }, suffix: '°', commitLabel: 'Shadow' }),
    slider({ label: 'Opacity', min: 0, max: 100, get: () => e.opacity, set: (v) => { e.opacity = v; }, suffix: '%', commitLabel: 'Shadow' }),
    colorField({ label: 'Color', get: () => e.color, set: (v) => { e.color = v; }, commitLabel: 'Shadow' })]);
  toggleSec('Outer glow', 'glow', GLOW_DEFAULTS, (e) => [
    slider({ label: 'Size', min: 1, max: 160, get: () => e.size, set: (v) => { e.size = v; }, commitLabel: 'Glow' }),
    slider({ label: 'Opacity', min: 0, max: 100, get: () => e.opacity, set: (v) => { e.opacity = v; }, suffix: '%', commitLabel: 'Glow' }),
    colorField({ label: 'Color', get: () => e.color, set: (v) => { e.color = v; }, commitLabel: 'Glow' })]);
  // blend
  const fadeSeg = segmented({ label: 'Fade edges', options: FADES, get: () => L.fade?.type || 'none', set: (v) => { L.fade = { ...(L.fade || { amount: 45 }), type: v }; UI.refreshProps(true); }, commitLabel: 'Fade', cls: 'seg-wrap' });
  box.append(section('Blend',
    selectField({ label: 'Blend mode', options: BLEND_MODES, get: () => L.blend, set: (v) => { L.blend = v; }, commitLabel: 'Blend mode' }),
    slider({ label: 'Opacity', min: 0, max: 100, get: () => Math.round(L.opacity * 100), set: (v) => { L.opacity = v / 100; }, suffix: '%', commitLabel: 'Opacity' }),
    fadeSeg,
    L.fade && L.fade.type !== 'none' ? slider({ label: 'Fade amount', min: 2, max: 100, get: () => L.fade.amount, set: (v) => { L.fade.amount = v; }, suffix: '%', commitLabel: 'Fade' }) : null,
    el('p', { class: 'help' }, `Multiply, Screen and Overlay blend ${isShape ? 'the shape' : 'a photo'} into what’s underneath. Fade softens its edges into the background.`)));
}
