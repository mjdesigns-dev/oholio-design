/* Oholio Design — stage, view, artboards and layer rendering, overlays */
'use strict';

const Stage = { canvas: null, ctx: null, comp: null, compCtx: null, dpr: 1, w: 0, h: 0, needs: false, pointer: null };
const RENDER_EXPORT = { on: false };   // true while rendering files: effects run at full resolution
const DOCK_SPACE = 24;   // a little room above the zoom controls

const SUPPORTS_CANVAS_FILTER = (() => {
  try {
    const c = document.createElement('canvas'); c.width = c.height = 2;
    const x = c.getContext('2d');
    x.filter = 'invert(1)';
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, 2, 2);
    return x.getImageData(0, 0, 1, 1).data[0] < 10;
  } catch (_) { return false; }
})();

function initStage() {
  Stage.canvas = $('#stage');
  Stage.ctx = Stage.canvas.getContext('2d');
  Stage.comp = document.createElement('canvas');
  Stage.compCtx = Stage.comp.getContext('2d');
  new ResizeObserver(() => resizeStage()).observe($('#stageWrap'));
  resizeStage();
}
function resizeStage() {
  const wrap = $('#stageWrap');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(10, wrap.clientWidth), h = Math.max(10, wrap.clientHeight);
  const first = !Stage.w;
  if (!first && App.doc) { App.view.panX += (w - Stage.w) / 2; App.view.panY += (h - Stage.h) / 2; }
  Stage.dpr = dpr; Stage.w = w; Stage.h = h;
  for (const c of [Stage.canvas, Stage.comp]) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  Stage.canvas.style.width = w + 'px'; Stage.canvas.style.height = h + 'px';
  if (first && App.doc) fitView();
  positionTextEditor?.();
  requestRender();
}
function requestRender() {
  if (Stage.needs || !Stage.ctx) return;
  Stage.needs = true;
  requestAnimationFrame(() => { Stage.needs = false; drawStage(); });
}

/* ---------- view ---------- */
function fitView(which = 'active', pad = 48) {
  if (!App.doc || !Stage.w) return;
  const b = which && typeof which === 'object' ? which : which === 'all' ? unionBounds(App.doc.artboards) : AB();
  const r = typeof ViewAids !== 'undefined' && ViewAids.rulers ? RULER : 0;
  const availH = Stage.h - DOCK_SPACE - r, availW = Stage.w - r;
  const z = Math.min((availW - pad * 2) / b.w, (availH - pad * 1.5) / b.h);
  App.view.zoom = clamp(z, 0.02, 8);
  App.view.panX = r + (availW - b.w * App.view.zoom) / 2 - b.x * App.view.zoom;
  App.view.panY = r + (availH - b.h * App.view.zoom) / 2 + 6 - b.y * App.view.zoom;
  UI.refreshZoom?.();
  positionTextEditor?.();
  requestRender();
}
function zoomAt(z, sx = Stage.w / 2, sy = (Stage.h - DOCK_SPACE) / 2) {
  const v = App.view;
  z = clamp(z, 0.02, 32);
  const dx = (sx - v.panX) / v.zoom, dy = (sy - v.panY) / v.zoom;
  v.zoom = z; v.panX = sx - dx * z; v.panY = sy - dy * z;
  UI.refreshZoom?.();
  positionTextEditor?.();
  requestRender();
}
function zoomStep(dir) {
  const steps = [0.05, 0.1, 0.15, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32];
  const z = App.view.zoom;
  const next = dir > 0 ? steps.find((s) => s > z + 0.001) : [...steps].reverse().find((s) => s < z - 0.001);
  zoomAt(next ?? z);
}
const screenToDoc = (sx, sy) => ({ x: (sx - App.view.panX) / App.view.zoom, y: (sy - App.view.panY) / App.view.zoom });
const docToScreen = (x, y) => ({ x: x * App.view.zoom + App.view.panX, y: y * App.view.zoom + App.view.panY });

/* ---------- checkerboard ---------- */
let _checker = null, _checkerKey = '';
function checkerPattern(ctx) {
  const key = String(Stage.dpr);
  if (_checker && _checkerKey === key) return _checker;
  const s = Math.round(8 * Stage.dpr);
  const c = document.createElement('canvas'); c.width = c.height = s * 2;
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, s * 2, s * 2);
  x.fillStyle = '#e6e9f5'; x.fillRect(0, 0, s, s); x.fillRect(s, s, s, s);
  _checker = ctx.createPattern(c, 'repeat'); _checkerKey = key;
  return _checker;
}

/* ---------- main draw ---------- */
function drawStage() {
  const { ctx, comp, compCtx, dpr } = Stage;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, Stage.canvas.width, Stage.canvas.height);
  if (!App.doc) return;
  const { zoom: z, panX, panY } = App.view;
  const dark = document.documentElement.dataset.resolvedTheme === 'dark';
  // artboard paper + shadow
  for (const ab of App.doc.artboards) {
    const sx = (ab.x * z + panX) * dpr, sy = (ab.y * z + panY) * dpr, sw = ab.w * z * dpr, sh = ab.h * z * dpr;
    ctx.save();
    ctx.shadowColor = dark ? 'rgba(0,0,0,0.5)' : 'rgba(6,80,31,0.16)';
    ctx.shadowBlur = 30 * dpr; ctx.shadowOffsetY = 10 * dpr;
    ctx.fillStyle = '#ffffff'; ctx.fillRect(sx, sy, sw, sh);
    ctx.restore();
    if (!ab.background) { ctx.fillStyle = checkerPattern(ctx); ctx.fillRect(sx, sy, sw, sh); }
  }
  compCtx.setTransform(1, 0, 0, 1, 0, 0);
  compCtx.clearRect(0, 0, comp.width, comp.height);
  compCtx.setTransform(z * dpr, 0, 0, z * dpr, panX * dpr, panY * dpr);
  // text edited on the canvas stays drawn (the cursor goes over it); text in the floating box is hidden underneath
  const skip = App.editingTextId && !(typeof TextEd !== 'undefined' && TextEd.canvas) ? App.editingTextId : null;
  if (App.opts.trimView) for (const ab of App.doc.artboards) renderArtboard(compCtx, ab, { skipId: skip, stage: true });
  else {
    // everything shows, even what's past an artboard's edges: all the artboards' paper first, then what's on them
    for (const ab of App.doc.artboards) if (ab.background) { compCtx.fillStyle = ab.background; compCtx.fillRect(ab.x, ab.y, ab.w, ab.h); }
    for (const ab of App.doc.artboards) renderArtboard(compCtx, ab, { skipId: skip, stage: true, noClip: true, noBg: true });
  }
  ctx.drawImage(comp, 0, 0);
  // with everything showing, a thin line keeps each artboard's edge in sight
  if (!App.opts.trimView) {
    ctx.save();
    ctx.strokeStyle = dark ? 'rgba(255,255,255,0.38)' : 'rgba(20,23,58,0.32)';
    ctx.lineWidth = 1;
    for (const ab of App.doc.artboards) {
      const sx = Math.round((ab.x * z + panX) * dpr) + 0.5, sy = Math.round((ab.y * z + panY) * dpr) + 0.5;
      ctx.strokeRect(sx, sy, Math.round(ab.w * z * dpr), Math.round(ab.h * z * dpr));
    }
    ctx.restore();
  }
  drawOverlays(ctx);
}

/* an artboard and what's on it, trimmed to its edges (noClip: on the canvas with View off, nothing is trimmed) */
function renderArtboard(ctx, ab, opts = {}) {
  ctx.save();
  if (!opts.noClip) { ctx.beginPath(); ctx.rect(ab.x, ab.y, ab.w, ab.h); ctx.clip(); }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (ab.background && !opts.transparent && !opts.noBg) { ctx.fillStyle = ab.background; ctx.fillRect(ab.x, ab.y, ab.w, ab.h); }
  for (const L of App.layers) {
    if (L.ab !== ab.id || !L.visible || L.id === opts.skipId) continue;
    // a photo being dragged into a frame fades back so the frame's preview reads
    drawLayer(ctx, L, opts.stage && App.dropFrame?.dragId === L.id ? { ...opts, ghost: 0.3 } : opts);
  }
  ctx.restore();
}

const _isoPool = new Map();
function isoCanvas(w, h) {
  const k = w + 'x' + h;
  let c = _isoPool.get(k);
  if (!c) { if (_isoPool.size > 4) _isoPool.clear(); c = document.createElement('canvas'); c.width = w; c.height = h; _isoPool.set(k, c); }
  return c;
}
function drawLayer(ctx, L, opts = {}) {
  const needsIso = L.type !== 'image' && (L.opacity < 1 || L.blend !== 'source-over');
  if (needsIso) {
    const iso = isoCanvas(ctx.canvas.width, ctx.canvas.height);
    const ic = iso.getContext('2d');
    ic.setTransform(1, 0, 0, 1, 0, 0);
    ic.clearRect(0, 0, iso.width, iso.height);
    ic.setTransform(ctx.getTransform());
    ic.imageSmoothingQuality = 'high';
    ic.save(); paintLayer(ic, L, opts); ic.restore();
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = L.opacity * (opts.ghost ?? 1); ctx.globalCompositeOperation = L.blend;
    ctx.drawImage(iso, 0, 0);
    ctx.restore();
  } else {
    ctx.save();
    ctx.globalAlpha = L.opacity * (opts.ghost ?? 1); ctx.globalCompositeOperation = L.blend;
    paintLayer(ctx, L, opts);
    ctx.restore();
  }
}
function paintLayer(ctx, L, opts = {}) {
  ctx.translate(L.cx, L.cy);
  if (L.rot) ctx.rotate(L.rot * DEG);
  if (L.flipX || L.flipY) ctx.scale(L.flipX ? -1 : 1, L.flipY ? -1 : 1);
  if (L.type === 'image') paintImage(ctx, L, opts);
  else if (L.type === 'shape') drawShape(ctx, L, opts);
  else if (L.type === 'text') drawText(ctx, L);
  else if (L.type === 'vector') drawVector(ctx, L);
}
function paintImage(ctx, L, opts = {}) {
  const img = imageRender(L);
  if (typeof paintImageEffects === 'function') paintImageEffects(ctx, L, img);
  // while restoring erased areas, show what was removed as a faint ghost
  if (opts.stage && L.mask && isSelected(L.id) && (App.tool === 'restore' || (App.tool === 'wand' && App.opts.wand.mode === 'restore'))) {
    const c = imgCrop(L);
    ctx.save(); ctx.globalAlpha *= 0.28;
    if (L.frame) { ctx.clip(framePath(ctx, L.frame, L.w, L.h, L) || 'nonzero'); }
    ctx.drawImage(L.src, c.x, c.y, c.w, c.h, -L.w / 2, -L.h / 2, L.w, L.h);
    ctx.restore();
  }
  if (L.frame) {
    ctx.save();
    const rule = framePath(ctx, L.frame, L.w, L.h, L);
    ctx.clip(rule || 'nonzero');
    ctx.drawImage(img, -L.w / 2, -L.h / 2, L.w, L.h);
    ctx.restore();
    const b = L.frameBorder;
    if (b && b.width > 0) {
      const r2 = framePath(ctx, L.frame, L.w, L.h, L);
      ctx.save(); ctx.clip(r2 || 'nonzero');
      ctx.lineWidth = b.width * 2; ctx.strokeStyle = b.color; ctx.lineJoin = 'round'; ctx.stroke();
      ctx.restore();
    }
  } else ctx.drawImage(img, -L.w / 2, -L.h / 2, L.w, L.h);
}

/* ---------- frames ---------- */
/* Custom frames come from a vector shape (Clip image with shape): subpaths stored in 0..1 box units. */
const _framePathCache = new Map();
function framePathSubs(fp) {
  let e = _framePathCache.get(fp.d);
  if (!e) { e = parsePathD(fp.d); if (_framePathCache.size > 60) _framePathCache.clear(); _framePathCache.set(fp.d, e); }
  return e;
}
function framePath(ctx, kind, w, h, L) {
  const x = -w / 2, y = -h / 2, m = Math.min(w, h);
  ctx.beginPath();
  if (kind === 'path') {
    const fp = L?.framePath;
    if (!fp || !fp.d) { ctx.rect(x, y, w, h); return 'nonzero'; }
    for (const s of framePathSubs(fp)) {
      const n = s.nodes;
      if (!n.length) continue;
      const X = (v) => x + v * w, Y = (v) => y + v * h;
      ctx.moveTo(X(n[0].x), Y(n[0].y));
      const seg = (a, b) => ctx.bezierCurveTo(X(a.ox), Y(a.oy), X(b.ix), Y(b.iy), X(b.x), Y(b.y));
      for (let i = 1; i < n.length; i++) seg(n[i - 1], n[i]);
      if (s.closed && n.length > 1) seg(n[n.length - 1], n[0]);
      ctx.closePath();
    }
    return fp.rule || 'nonzero';
  }
  switch (kind) {
    case 'circle': ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2); break;
    case 'rounded': ctx.roundRect(x, y, w, h, m * 0.12); break;
    case 'pill': ctx.roundRect(x, y, w, h, m / 2); break;
    case 'arch': { const r = w / 2; ctx.moveTo(x, y + h); ctx.lineTo(x, y + r); ctx.arc(0, y + r, r, Math.PI, 0); ctx.lineTo(x + w, y + h); ctx.closePath(); break; }
    case 'heart': {
      const sx = w / 2, sy = h / 2;
      ctx.moveTo(0, sy * 0.95);
      ctx.bezierCurveTo(-sx * 1.05, sy * 0.15, -sx * 1.05, -sy * 0.95, -sx * 0.5, -sy * 0.95);
      ctx.bezierCurveTo(-sx * 0.15, -sy * 0.95, 0, -sy * 0.7, 0, -sy * 0.5);
      ctx.bezierCurveTo(0, -sy * 0.7, sx * 0.15, -sy * 0.95, sx * 0.5, -sy * 0.95);
      ctx.bezierCurveTo(sx * 1.05, -sy * 0.95, sx * 1.05, sy * 0.15, 0, sy * 0.95);
      ctx.closePath(); break;
    }
    case 'star': polygonPath(ctx, w, h, 5, 0.5); break;
    case 'hexagon': polygonPath(ctx, w, h, 6, 1); break;
    case 'diamond': ctx.moveTo(0, y); ctx.lineTo(x + w, 0); ctx.lineTo(0, y + h); ctx.lineTo(x, 0); ctx.closePath(); break;
    case 'blob': {
      const pts = [[0.02, -0.98], [0.74, -0.72], [0.98, 0.06], [0.62, 0.8], [-0.12, 0.98], [-0.86, 0.62], [-0.96, -0.2], [-0.56, -0.86]];
      const P = pts.map(([px, py]) => [px * w / 2, py * h / 2]);
      const n = P.length;
      for (let i = 0; i < n; i++) {
        const p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
        if (i === 0) ctx.moveTo(p1[0], p1[1]);
        ctx.bezierCurveTo(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]);
      }
      ctx.closePath(); break;
    }
    default: ctx.rect(x, y, w, h);
  }
}
function polygonPath(ctx, w, h, n, inner) {
  const star = inner < 1;
  const count = star ? n * 2 : n;
  for (let i = 0; i < count; i++) {
    const t = -Math.PI / 2 + (i * Math.PI * 2) / count;
    const r = star && i % 2 ? inner : 1;
    const px = Math.cos(t) * (w / 2) * r, py = Math.sin(t) * (h / 2) * r + (star ? h * 0.04 : 0);
    i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  ctx.closePath();
}

/* ---------- image layers: crop + adjustments + mask + fade + live strokes, cached ---------- */
function adjIsDefault(a) { for (const k in ADJ_DEFAULTS) if ((a?.[k] ?? ADJ_DEFAULTS[k]) !== ADJ_DEFAULTS[k]) return false; return true; }
function adjFilterString(a, srcW) {
  const p = [];
  if (a.brightness !== 100) p.push(`brightness(${a.brightness}%)`);
  if (a.contrast !== 100) p.push(`contrast(${a.contrast}%)`);
  if (a.saturate !== 100) p.push(`saturate(${a.saturate}%)`);
  if (a.hue) p.push(`hue-rotate(${a.hue}deg)`);
  if (a.grayscale) p.push(`grayscale(${a.grayscale}%)`);
  if (a.sepia) p.push(`sepia(${a.sepia}%)`);
  if (a.invert) p.push(`invert(${a.invert}%)`);
  if (a.blur) p.push(`blur(${(a.blur * srcW / 1000).toFixed(2)}px)`);
  return p.join(' ') || 'none';
}
function scratch(L, key, w, h) {
  let c = L[key];
  if (!c || c.width !== w || c.height !== h) { c = document.createElement('canvas'); c.width = w; c.height = h; L[key] = c; }
  const x = c.getContext('2d');
  x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.filter = 'none';
  x.clearRect(0, 0, c.width, c.height);
  return [c, x];
}
function imageRender(L) {
  const live = L._live;
  const a = { ...ADJ_DEFAULTS, ...(L.adj || {}) };
  const c = imgCrop(L);
  const full = !L.crop || (c.x === 0 && c.y === 0 && c.w === L.src.width && c.h === L.src.height);
  const fade = L.fade && L.fade.type !== 'none' ? L.fade : null;
  const fxs = typeof activeFX === 'function' ? activeFX(L) : [];
  if (!L.mask && !live && adjIsDefault(a) && !fade && full && !fxs.length) return L.src;
  const cropKey = `${c.x.toFixed(1)},${c.y.toFixed(1)},${c.w.toFixed(1)},${c.h.toFixed(1)}`;
  let pw = Math.max(1, Math.round(c.w)), ph = Math.max(1, Math.round(c.h));
  const big = Math.max(L.src.width, L.src.height);
  if (Math.max(pw, ph) > big) { const k = big / Math.max(pw, ph); pw = Math.max(1, Math.round(pw * k)); ph = Math.max(1, Math.round(ph * k)); }
  let fxKey = '';
  if (fxs.length) {
    const k = Math.min(1, fxCap(L) / Math.max(pw, ph));
    pw = Math.max(1, Math.round(pw * k)); ph = Math.max(1, Math.round(ph * k));
    fxKey = JSON.stringify(fxs);
  }
  const adjKey = JSON.stringify(a);
  const brushVer = live && live.kind === 'brush' ? live.ver : 0;
  const key = `${L.src.__v}|${L.mask?.__v || 0}|${adjKey}|${cropKey}|${fade ? fade.type + fade.amount : ''}|${live ? live.kind + live.ver : 0}|${fxKey}|${pw}x${ph}`;
  if (L._cache && L._cacheKey === key) return L._cache;
  // 1–2. crop (+ live brush), adjustments and effects: cached apart from the mask so erasing stays fast
  const baseKey = `${L.src.__v}|${adjKey}|${cropKey}|${brushVer}|${fxKey}|${pw}x${ph}`;
  if (!(L._base && L._baseKey === baseKey)) {
    const [A, ax] = scratch(L, '_scrA', pw, ph);
    ax.drawImage(L.src, c.x, c.y, c.w, c.h, 0, 0, pw, ph);
    if (live && live.kind === 'brush') { ax.globalAlpha = live.alpha; ax.globalCompositeOperation = live.blend || 'source-over'; ax.drawImage(live.buf, c.x, c.y, c.w, c.h, 0, 0, pw, ph); ax.globalAlpha = 1; ax.globalCompositeOperation = 'source-over'; }
    const [B, bx] = scratch(L, '_base', pw, ph);
    if (adjIsDefault(a)) bx.drawImage(A, 0, 0); else applyAdjustments(bx, A, a);
    if (fxs.length) {
      const out = runFXChain(B, fxs);
      if (out !== B) { bx.setTransform(1, 0, 0, 1, 0, 0); bx.globalAlpha = 1; bx.globalCompositeOperation = 'copy'; bx.drawImage(out, 0, 0, pw, ph); bx.globalCompositeOperation = 'source-over'; }
    }
    L._baseKey = baseKey;
  }
  const [out, ox] = scratch(L, '_cache', pw, ph);
  ox.drawImage(L._base, 0, 0);
  // 3. mask (+ live erase / restore)
  let mask = L.mask;
  if (live && (live.kind === 'erase' || live.kind === 'restore')) {
    const [m, mx] = scratch(L, '_scrB', L.src.width, L.src.height);
    if (L.mask) mx.drawImage(L.mask, 0, 0); else { mx.fillStyle = '#000'; mx.fillRect(0, 0, m.width, m.height); }
    mx.globalAlpha = live.alpha;
    mx.globalCompositeOperation = live.kind === 'erase' ? 'destination-out' : 'source-over';
    mx.drawImage(live.buf, 0, 0);
    mask = m;
  }
  if (mask) { ox.globalCompositeOperation = 'destination-in'; ox.drawImage(mask, c.x, c.y, c.w, c.h, 0, 0, pw, ph); ox.globalCompositeOperation = 'source-over'; }
  // 4. fade
  if (fade) applyFade(ox, pw, ph, fade);
  L._cacheKey = key;
  return out;
}
/* `box` is the part of the canvas the fade runs across (a shape inside its padded canvas); default: all of it */
function applyFade(ox, w, h, fade, box = null) {
  const k = clamp(fade.amount / 100, 0.02, 1);
  const b = box || { x: 0, y: 0, w, h };
  ox.save();
  ox.globalCompositeOperation = 'destination-in';
  let g;
  if (fade.type === 'radial') {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2, sx = Math.max(1e-3, b.w / 2), sy = Math.max(1e-3, b.h / 2);
    ox.translate(cx, cy); ox.scale(sx, sy);
    g = ox.createRadialGradient(0, 0, Math.max(0, 1 - k * 1.1), 0, 0, 1.02);
    g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    const u0 = -cx / sx - 0.5, v0 = -cy / sy - 0.5, u1 = (w - cx) / sx + 0.5, v1 = (h - cy) / sy + 0.5;
    ox.fillStyle = g; ox.fillRect(Math.min(-1.5, u0), Math.min(-1.5, v0), Math.max(3, u1 - Math.min(-1.5, u0)), Math.max(3, v1 - Math.min(-1.5, v0)));
  } else {
    const x0 = b.x, y0 = b.y, x1 = b.x + b.w, y1 = b.y + b.h;
    const dir = { bottom: [0, y0, 0, y1], top: [0, y1, 0, y0], left: [x1, 0, x0, 0], right: [x0, 0, x1, 0] }[fade.type];
    g = ox.createLinearGradient(...dir);
    g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(clamp(1 - k, 0, 0.98), 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ox.fillStyle = g; ox.fillRect(0, 0, w, h);
  }
  ox.restore();
}
function applyAdjustments(ox, base, a) {
  const w = ox.canvas.width, h = ox.canvas.height;
  if (SUPPORTS_CANVAS_FILTER) {
    ox.filter = adjFilterString(a, base.width);
    ox.drawImage(base, 0, 0);
    ox.filter = 'none';
  } else {
    let src = base;
    if (a.blur) {
      const f = 1 + a.blur / 3;
      src = document.createElement('canvas');
      src.width = Math.max(1, Math.round(base.width / f)); src.height = Math.max(1, Math.round(base.height / f));
      src.getContext('2d').drawImage(base, 0, 0, src.width, src.height);
    }
    ox.drawImage(src, 0, 0, w, h);
    const M = colorMatrix(a);
    const id = ox.getImageData(0, 0, w, h);
    const d = id.data;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      d[i] = M[0] * r + M[1] * g + M[2] * b + M[3];
      d[i + 1] = M[4] * r + M[5] * g + M[6] * b + M[7];
      d[i + 2] = M[8] * r + M[9] * g + M[10] * b + M[11];
    }
    ox.putImageData(id, 0, 0);
  }
  if (a.temperature && SUPPORTS_CANVAS_FILTER) {
    const t = a.temperature / 100;
    ox.save();
    ox.globalCompositeOperation = 'soft-light';
    ox.globalAlpha = Math.abs(t) * 0.75;
    ox.fillStyle = t > 0 ? '#ff8a2a' : '#2a7dff';
    ox.fillRect(0, 0, w, h);
    ox.globalAlpha = 1;
    ox.globalCompositeOperation = 'destination-in';
    ox.drawImage(base, 0, 0);
    ox.restore();
  }
  if (a.vignette) {
    ox.save();
    ox.globalCompositeOperation = 'source-atop';
    ox.translate(w / 2, h / 2); ox.scale(w / 2, h / 2);
    const g = ox.createRadialGradient(0, 0, 0.45, 0, 0, 1.42);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${(a.vignette / 100) * 0.85})`);
    ox.fillStyle = g; ox.fillRect(-1.5, -1.5, 3, 3);
    ox.restore();
  }
}
function colorMatrix(a) {
  let M = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  const mul = (B) => {
    const R = new Array(12);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) R[r * 4 + c] = B[r * 4] * M[c] + B[r * 4 + 1] * M[4 + c] + B[r * 4 + 2] * M[8 + c];
      R[r * 4 + 3] = B[r * 4] * M[3] + B[r * 4 + 1] * M[7] + B[r * 4 + 2] * M[11] + B[r * 4 + 3];
    }
    M = R;
  };
  const lin = (m) => [m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0];
  const b = a.brightness / 100; mul([b, 0, 0, 0, 0, b, 0, 0, 0, 0, b, 0]);
  const c = a.contrast / 100, o = 127.5 * (1 - c); mul([c, 0, 0, o, 0, c, 0, o, 0, 0, c, o]);
  const s = a.saturate / 100;
  mul(lin([0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s, 0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s, 0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s]));
  if (a.hue) {
    const cs = Math.cos(a.hue * DEG), sn = Math.sin(a.hue * DEG);
    mul(lin([0.213 + cs * 0.787 - sn * 0.213, 0.715 - cs * 0.715 - sn * 0.715, 0.072 - cs * 0.072 + sn * 0.928,
      0.213 - cs * 0.213 + sn * 0.143, 0.715 + cs * 0.285 + sn * 0.140, 0.072 - cs * 0.072 - sn * 0.283,
      0.213 - cs * 0.213 - sn * 0.787, 0.715 - cs * 0.715 + sn * 0.715, 0.072 + cs * 0.928 + sn * 0.072]));
  }
  if (a.temperature) { const t = a.temperature / 100; mul([1 + 0.18 * t, 0, 0, 0, 0, 1 + 0.03 * t, 0, 0, 0, 0, 1 - 0.18 * t, 0]); }
  if (a.grayscale) {
    const g = 1 - a.grayscale / 100;
    mul(lin([0.2126 + 0.7874 * g, 0.7152 - 0.7152 * g, 0.0722 - 0.0722 * g, 0.2126 - 0.2126 * g, 0.7152 + 0.2848 * g, 0.0722 - 0.0722 * g, 0.2126 - 0.2126 * g, 0.7152 - 0.7152 * g, 0.0722 + 0.9278 * g]));
  }
  if (a.sepia) {
    const g = 1 - a.sepia / 100;
    mul(lin([0.393 + 0.607 * g, 0.769 - 0.769 * g, 0.189 - 0.189 * g, 0.349 - 0.349 * g, 0.686 + 0.314 * g, 0.168 - 0.168 * g, 0.272 - 0.272 * g, 0.534 - 0.534 * g, 0.131 + 0.869 * g]));
  }
  if (a.invert) { const v = a.invert / 100, k = 1 - 2 * v; mul([k, 0, 0, 255 * v, 0, k, 0, 255 * v, 0, 0, k, 255 * v]); }
  return M;
}

/* ---------- shapes ---------- */
function shapePath(ctx, L) {
  const w = L.w, h = L.h, x = -w / 2, y = -h / 2;
  ctx.beginPath();
  switch (L.shape) {
    case 'ellipse': ctx.ellipse(0, 0, Math.max(0.1, w / 2), Math.max(0.1, h / 2), 0, 0, Math.PI * 2); break;
    case 'triangle': ctx.moveTo(0, y); ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h); ctx.closePath(); break;
    case 'star': polygonPath(ctx, w, h, clamp(L.points || 5, 3, 24), 0.45); break;
    case 'polygon': polygonPath(ctx, w, h, clamp(L.sides || 6, 3, 24), 1); break;
    case 'arrow': {
      const sh = h * 0.38, hl = Math.min(w * 0.45, h * 0.95);
      ctx.moveTo(x, -sh / 2); ctx.lineTo(x + w - hl, -sh / 2); ctx.lineTo(x + w - hl, y); ctx.lineTo(x + w, 0);
      ctx.lineTo(x + w - hl, y + h); ctx.lineTo(x + w - hl, sh / 2); ctx.lineTo(x, sh / 2); ctx.closePath(); break;
    }
    case 'line': ctx.roundRect(x, y, w, h, h / 2); break;
    default: {
      const r = Math.max(0, Math.min(L.radius || 0, w / 2, h / 2));
      if (r > 0) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
    }
  }
}
/* Gradient colors may be 'transparent'; `mid` (0–100) moves where the two colors meet. */
function gradientStopColors(f) {
  const t1 = f.color === 'transparent', t2 = f.color2 === 'transparent';
  const c1 = t1 ? (t2 ? '#000000' : f.color2) : f.color, c2 = t2 ? c1 : f.color2;
  const a1 = t1 ? 0 : 1, a2 = t2 ? 0 : 1;
  const m = mixHex(c1, c2, 0.5);
  const mc = t1 && !t2 ? c2 : t2 && !t1 ? c1 : m;
  return { A: rgba(c1, a1), B: rgba(c2, a2), M: rgba(mc, (a1 + a2) / 2), mid: clamp((f.mid ?? 50) / 100, 0.02, 0.98) };
}
/* A gradient's colors in order, as { at (0–1), hex, alpha (0–1), css }. Gradients made in Oholio Design have two
   colors and the point where they meet; ones with `stops` (from Illustrator files, or with colors added in the
   gradient bar) have any number of colors, each with its own location and see-through amount. */
function gradientStops(f) {
  if (Array.isArray(f?.stops) && f.stops.length >= 2) {
    const s = f.stops.map((p) => ({ at: clamp(+p.at || 0, 0, 1), hex: p.color, alpha: p.color === 'transparent' ? 0 : clamp(p.alpha ?? 1, 0, 1) })).sort((a, b) => a.at - b.at);
    // a see-through stop takes a neighbor's color, so a fade doesn't pass through black
    for (let i = 0; i < s.length; i++) {
      if (s[i].hex !== 'transparent' && /^#[0-9a-f]{6}$/i.test(s[i].hex || '')) continue;
      const n = [...s.slice(0, i)].reverse().concat(s.slice(i + 1)).find((q) => q.hex !== 'transparent' && /^#[0-9a-f]{6}$/i.test(q.hex || ''));
      s[i].hex = n ? n.hex : '#000000';
    }
    return s.map((p) => ({ ...p, css: rgba(p.hex, p.alpha) }));
  }
  const t1 = f.color === 'transparent', t2 = f.color2 === 'transparent';
  const c1 = t1 ? (t2 ? '#000000' : f.color2) : f.color, c2 = t2 ? c1 : f.color2;
  const a1 = t1 ? 0 : 1, a2 = t2 ? 0 : 1;
  const mc = t1 && !t2 ? c2 : t2 && !t1 ? c1 : mixHex(c1, c2, 0.5);
  const mid = clamp((f.mid ?? 50) / 100, 0.02, 0.98);
  return [{ at: 0, hex: c1, alpha: a1 }, { at: mid, hex: mc, alpha: (a1 + a2) / 2 }, { at: 1, hex: c2, alpha: a2 }].map((p) => ({ ...p, css: rgba(p.hex, p.alpha) }));
}
/* the color a gradient has at `u` (0–1) */
function gradientColorAt(f, u) {
  const s = gradientStops(f);
  if (u <= s[0].at) return { hex: s[0].hex, alpha: s[0].alpha };
  for (let i = 1; i < s.length; i++) {
    if (u <= s[i].at) {
      const k = (u - s[i - 1].at) / Math.max(1e-9, s[i].at - s[i - 1].at);
      return { hex: mixHex(s[i - 1].hex, s[i].hex, k), alpha: s[i - 1].alpha + (s[i].alpha - s[i - 1].alpha) * k };
    }
  }
  const l = s[s.length - 1];
  return { hex: l.hex, alpha: l.alpha };
}
function addGradientStops(g, f) {
  for (const s of gradientStops(f)) g.addColorStop(s.at, s.css);
  return g;
}
/* where a radial gradient sits in a w × h box centered on (cx, cy): its center and outer radius */
function radialGeom(f, w, h, cx = 0, cy = 0) {
  const c = Array.isArray(f.center) ? f.center : [0.5, 0.5];
  return { x: cx - w / 2 + c[0] * w, y: cy - h / 2 + c[1] * h, r: Math.max(w, h) / 2 * (f.radius > 0 ? f.radius : 1) };
}
/* "Points" gradients: colors pinned to spots on the shape ({x, y} from 0 to 1 across its box), blended smoothly
   between them like a freeform gradient. Each spot keeps its own color exactly; Smoothness sets how far colors
   spread into each other. The blend is worked out on a small grid and drawn scaled up, which stays smooth. */
const POINTS_CACHE = new Map();
function pointsPower(f) { return 0.55 + (1 - clamp(f.smooth ?? 50, 0, 100) / 100) * 1.9; }
function pointsList(f) {
  return (f.points || []).filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.color).map((p) => {
    const clear = p.color === 'transparent';
    const { r, g, b } = hexToRgb(clear ? '#000000' : p.color);
    return { x: p.x, y: p.y, r, g, b, a: clear ? 0 : 1 };
  });
}
/* the blended color at one spot (u, v from 0 to 1), for a box that is `aspect` times wider than tall */
function pointsColorAt(f, u, v, aspect = 1) {
  const P = pointsList(f);
  if (!P.length) return f.color || '#000000';
  const sx = Math.max(1, aspect), sy = Math.max(1, 1 / aspect), pw = pointsPower(f);
  let W = 0, R = 0, G = 0, B = 0, A = 0;
  for (const p of P) {
    const dx = (u - p.x) * sx, dy = (v - p.y) * sy;
    const w = Math.pow(dx * dx + dy * dy + 1e-5, -pw);
    W += w; R += w * p.r * p.a; G += w * p.g * p.a; B += w * p.b * p.a; A += w * p.a;
  }
  return A > 0 ? rgbToHex(Math.round(R / A), Math.round(G / A), Math.round(B / A)) : '#000000';
}
/* the blend as a canvas; `pad` extra cells on each side keep the edges solid when it's drawn scaled up */
function pointsGradientCanvas(f, w, h, res = (typeof RENDER_EXPORT !== 'undefined' && RENDER_EXPORT.on) ? 520 : 240, pad = 2) {
  const P = pointsList(f);
  const k = Math.max(w, h) || 1;
  const cw = Math.max(2, Math.round(res * w / k)), ch = Math.max(2, Math.round(res * h / k));
  const key = `${cw}x${ch}p${pad}s${f.smooth ?? 50}|` + P.map((p) => `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.r},${p.g},${p.b},${p.a}`).join(';');
  const hit = POINTS_CACHE.get(key);
  if (hit) { POINTS_CACHE.delete(key); POINTS_CACHE.set(key, hit); return hit; }
  const W = cw + pad * 2, H = ch + pad * 2;
  const c = newCanvas(W, H), x = c.getContext('2d');
  if (!P.length) { x.fillStyle = f.color || '#000'; x.fillRect(0, 0, W, H); }
  else {
    const img = x.createImageData(W, H), d = img.data, pw = pointsPower(f);
    const n = P.length, px = new Float64Array(n), py = new Float64Array(n);
    for (let i = 0; i < n; i++) { px[i] = P[i].x * (cw - 1) + pad; py[i] = P[i].y * (ch - 1) + pad; }
    const eps = Math.pow(Math.max(cw, ch) * 0.003, 2) + 1e-6;
    let o = 0;
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++, o += 4) {
        let Ws = 0, R = 0, G = 0, B = 0, A = 0;
        for (let q = 0; q < n; q++) {
          const dx = i - px[q], dy = j - py[q];
          const wq = Math.pow(dx * dx + dy * dy + eps, -pw), p = P[q], wa = wq * p.a;
          Ws += wq; R += wa * p.r; G += wa * p.g; B += wa * p.b; A += wa;
        }
        if (A > 0) { d[o] = R / A; d[o + 1] = G / A; d[o + 2] = B / A; }
        d[o + 3] = Math.round((A / Ws) * 255);
      }
    }
    x.putImageData(img, 0, 0);
  }
  c.__pad = pad; c.__cw = cw; c.__ch = ch;
  POINTS_CACHE.set(key, c);
  if (POINTS_CACHE.size > 48) POINTS_CACHE.delete(POINTS_CACHE.keys().next().value);
  return c;
}
function fillStyleFor(ctx, f, w, h, cx = 0, cy = 0) {
  if (!f || f.type === 'solid') return !f ? '#000' : f.color === 'transparent' ? 'rgba(0,0,0,0)' : f.color || '#000';
  if (f.type === 'points') {
    const c = pointsGradientCanvas(f, w, h), pad = c.__pad;
    const pat = ctx.createPattern(c, 'no-repeat');
    const sx = w / (c.__cw - 1), sy = h / (c.__ch - 1);
    pat.setTransform(new DOMMatrix([sx, 0, 0, sy, cx - w / 2 - pad * sx - sx / 2, cy - h / 2 - pad * sy - sy / 2]));
    return pat;
  }
  if (f.type === 'radial') { const R = radialGeom(f, w, h, cx, cy); return addGradientStops(ctx.createRadialGradient(R.x, R.y, 0, R.x, R.y, Math.max(0.01, R.r)), f); }
  const a = (f.angle ?? 90) * DEG;
  const vx = Math.sin(a), vy = -Math.cos(a);
  const len = Math.abs((w / 2) * vx) + Math.abs((h / 2) * vy);
  return addGradientStops(ctx.createLinearGradient(cx - vx * len, cy - vy * len, cx + vx * len, cy + vy * len), f);
}
function drawShape(ctx, L, opts = {}) {
  if (shapeHasEffects(L)) { drawShapeWithEffects(ctx, L, opts); return; }
  drawShapePlain(ctx, L);
}
function drawShapePlain(ctx, L) {
  shapePath(ctx, L);
  if (L.fill && L.fill.type !== 'none') { ctx.fillStyle = fillStyleFor(ctx, L.fill, L.w, L.h); ctx.fill(); }
  if (L.strokeWidth > 0) { ctx.lineWidth = L.strokeWidth; ctx.lineJoin = 'round'; ctx.strokeStyle = L.stroke; ctx.stroke(); }
}
/* Shape effects (the shape's Effects tab): the same effects, shadow, glow and fade a photo has. The shape is
   drawn into its own padded canvas at about the resolution it's shown at, run through the photo effect chain,
   faded, and cached until the shape or its effects change. Plain shapes still draw straight onto the page. */
function shapeHasEffects(L) {
  return (typeof activeFX === 'function' && activeFX(L).length > 0) || !!L.shadow?.on || !!L.glow?.on || !!(L.fade && L.fade.type !== 'none');
}
function shapeEffectCanvas(L, ctx, opts = {}) {
  const fxs = activeFX(L);
  const fade = L.fade && L.fade.type !== 'none' ? L.fade : null;
  const soft = fxs.some((f) => SOFT_EDGE_FX.has(f.type));
  const pad = (L.strokeWidth > 0 ? L.strokeWidth / 2 : 0) + 2 + (soft ? Math.max(L.w, L.h) * 0.15 : 0);
  const W = L.w + pad * 2, H = L.h + pad * 2;
  const content = JSON.stringify([L.shape, L.w, L.h, L.radius, L.points, L.sides, L.fill, L.stroke, L.strokeWidth, fxs, fade]);
  const cap = fxCap(L) / Math.max(W, H);
  let k;
  if (opts.stage || RENDER_EXPORT.on || !L._shpK) {
    // about the size it's shown at, in steps of 2 so zooming doesn't redraw it every frame
    const m = ctx.getTransform();
    const sc = Math.hypot(m.a, m.b) || 1;
    k = Math.pow(2, Math.ceil(Math.log2(Math.max(sc, 1 / 64))));
  } else k = L._shpK;   // thumbnails reuse the copy the page shows
  k = Math.min(k, cap);
  if (L._shp && L._shpContent === content && Math.abs(L._shpK - k) < 1e-9) return L._shp;
  const cw = Math.max(1, Math.round(W * k)), ch = Math.max(1, Math.round(H * k));
  const c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const x = c.getContext('2d');
  x.setTransform(cw / W, 0, 0, ch / H, cw / 2, ch / 2);
  drawShapePlain(x, L);
  let out = c;
  if (fxs.length) out = runFXChain(c, fxs, { soft: true });
  if (fade) {
    const ox = out.getContext('2d');
    ox.setTransform(1, 0, 0, 1, 0, 0);
    applyFade(ox, out.width, out.height, fade, { x: pad * out.width / W, y: pad * out.height / H, w: L.w * out.width / W, h: L.h * out.height / H });
  }
  L._shp = out; L._shpContent = content; L._shpK = k; L._shpW = W; L._shpH = H;
  return out;
}
function drawShapeWithEffects(ctx, L, opts = {}) {
  const img = shapeEffectCanvas(L, ctx, opts);
  const W = L._shpW, H = L._shpH;
  paintImageEffects(ctx, { shadow: L.shadow, glow: L.glow, frame: null, w: W, h: H }, img);
  ctx.drawImage(img, -W / 2, -H / 2, W, H);
}

/* ---------- vectors ---------- */
const _p2d = new WeakMap();
function vectorPath2D(p) {
  const d = pathD(p);
  let e = _p2d.get(p);
  if (!e || e.d !== d) { e = { d, p: new Path2D(d) }; _p2d.set(p, e); }
  return e.p;
}
function drawVector(ctx, L) {
  ctx.scale(L.w / L.vw, L.h / L.vh);
  ctx.translate(-L.vw / 2, -L.vh / 2);
  for (const p of L.paths) {
    if (p.hidden) continue;
    const P = vectorPath2D(p);
    if (p.fill && p.fill.type !== 'none' && !p.noFill) { ctx.fillStyle = fillStyleFor(ctx, p.fill, L.vw, L.vh, L.vw / 2, L.vh / 2); ctx.fill(P, p.rule || 'nonzero'); }
    if (p.stroke && p.strokeWidth > 0) {
      ctx.lineWidth = p.strokeWidth; ctx.lineCap = p.cap || 'round'; ctx.lineJoin = p.join || 'round';
      ctx.setLineDash(p.dash ? [p.dash * p.strokeWidth, p.dash * p.strokeWidth * 0.8] : []);
      ctx.strokeStyle = p.stroke; ctx.stroke(P);
      ctx.setLineDash([]);
    }
  }
}

/* ---------- text ---------- */
function ctxScale(ctx) { const m = ctx.getTransform(); return Math.hypot(m.a, m.b) || 1; }
function paintTextRuns(ctx, L, lay, mode, dx = 0, dy = 0) {
  const draw = mode === 'stroke' ? (t, x, y) => ctx.strokeText(t, x, y) : (t, x, y) => ctx.fillText(t, x, y);
  if (lay.warped) {
    // warped letters are real outlines (see textshape.js)
    ctx.save(); ctx.translate(dx, dy);
    if (mode === 'stroke') ctx.stroke(lay.warped.path); else ctx.fill(lay.warped.path);
    ctx.restore();
    return;
  }
  if (lay.glyphs) {
    ctx.letterSpacing = '0px';
    ctx.textAlign = 'center';
    for (const g of lay.glyphs) { ctx.save(); ctx.translate(g.x + dx, g.y + dy); ctx.rotate(g.rot); draw(g.ch, 0, 0); ctx.restore(); }
    return;
  }
  ctx.textAlign = 'left';
  const left = -L.w / 2;
  for (const ln of lay.lines) {
    const y = lineBaseline(L, lay, ln) + dy;
    ctx.letterSpacing = trackingPx(L) + 'px';
    for (const g of ln.segs) if (g.t) draw(g.t, left + g.x + dx, y);
    const m = ln.marker;
    if (m) {
      // the list marker: a number or letter in the same font, or a drawn bullet
      if (m.kind === 'text') { ctx.letterSpacing = '0px'; draw(m.text, left + m.x + dx, y); }
      else {
        ctx.save(); ctx.translate(left + m.x + dx, y);
        const path = bulletPath2D(m.shape, L.size);
        if (mode === 'stroke') ctx.stroke(path); else ctx.fill(path);
        ctx.restore();
      }
    }
    for (const [x, yy, w, h] of textDecorations(L, lay, ln)) {
      if (mode === 'stroke') ctx.strokeRect(x + dx, yy + dy, w, h); else ctx.fillRect(x + dx, yy + dy, w, h);
    }
  }
  ctx.letterSpacing = '0px';
}
function drawText(ctx, L) {
  const lay = textLayout(L);
  const e = L.effect || { type: 'none' };
  const k = L.size / 100;
  const sc = ctxScale(ctx);
  ctx.font = fontCss(L, L.size);
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round'; ctx.miterLimit = 2;
  const fill = (color, dx = 0, dy = 0) => { ctx.fillStyle = color; paintTextRuns(ctx, L, lay, 'fill', dx, dy); };
  const stroke = (color, lw, dx = 0, dy = 0) => { ctx.strokeStyle = color; ctx.lineWidth = Math.max(0.5, lw); paintTextRuns(ctx, L, lay, 'stroke', dx, dy); };
  const vec = (dist, ang) => [Math.cos(ang * DEG) * dist * k, Math.sin(ang * DEG) * dist * k];
  switch (e.type) {
    case 'shadow': {
      const [ox, oy] = vec(e.distance, e.angle);
      ctx.save(); ctx.shadowColor = rgba(e.color, e.opacity / 100);
      ctx.shadowBlur = e.blur * k * sc; ctx.shadowOffsetX = ox * sc; ctx.shadowOffsetY = oy * sc;
      fill(L.color); ctx.restore(); break;
    }
    case 'lift': {
      const i = e.intensity / 100;
      ctx.save(); ctx.shadowColor = `rgba(0,0,0,${0.18 + i * 0.5})`;
      ctx.shadowBlur = L.size * (0.06 + i * 0.3) * sc; ctx.shadowOffsetY = L.size * (0.02 + i * 0.05) * sc;
      fill(L.color); ctx.restore(); break;
    }
    case 'outline': stroke(e.color, e.thickness * k * 2); fill(L.color); break;
    case 'hollow': stroke(L.color, e.thickness * k); break;
    case 'splice': { const [ox, oy] = vec(e.distance, e.angle); fill(e.color, ox, oy); stroke(L.color, e.thickness * k); break; }
    case 'echo': {
      const [ox, oy] = vec(e.distance, e.angle); const c = e.color || L.color;
      ctx.save(); ctx.globalAlpha *= 0.28; fill(c, ox * 2, oy * 2); ctx.restore();
      ctx.save(); ctx.globalAlpha *= 0.55; fill(c, ox, oy); ctx.restore();
      fill(L.color); break;
    }
    case 'glitch': { const o = e.offset * k; fill(e.color1, -o, -o * 0.25); fill(e.color2, o, o * 0.25); fill(L.color); break; }
    case 'neon': {
      const i = e.intensity / 100;
      ctx.save(); ctx.shadowColor = L.color;
      for (const b of [0.55, 0.3, 0.12]) { ctx.shadowBlur = L.size * b * i * sc; fill(L.color); }
      ctx.restore();
      fill(mixHex(L.color, '#ffffff', 0.65)); break;
    }
    case 'background': {
      const pad = (e.spread / 100) * L.size * 0.7;
      const bw = L.w + pad * 2, bh = L.h + pad * 1.2;
      const r = (e.roundness / 100) * Math.min(bw, bh) / 2;
      ctx.save(); ctx.globalAlpha *= e.opacity / 100; ctx.fillStyle = e.color;
      ctx.beginPath(); ctx.roundRect(-bw / 2, -bh / 2, bw, bh, r); ctx.fill(); ctx.restore();
      fill(L.color); break;
    }
    default: fill(L.color);
  }
}

/* ---------- overlays (screen space) ---------- */
const HMAP = { nw: [-1, -1], n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0] };
const textBoxResizable = (L) => Math.abs(L.curve || 0) < 1 && !textOnPath(L) && !(L.warp && L.warp.type && L.warp.type !== 'none');
function handlesFor(L) {
  const z = App.view.zoom;
  const sw = L.w * z, sh = L.h * z;
  // text: the corners scale the letters with the box; the side bars (straight text) change the width and the lines rewrap
  const pts = L.type === 'text' ? (textBoxResizable(L) && sh >= 14 ? ['nw', 'ne', 'se', 'sw', 'e', 'w'] : ['nw', 'ne', 'se', 'sw'])
    : (L.type === 'shape' && L.shape === 'line') ? ['w', 'e']
    : (sw < 36 || sh < 36) ? ['nw', 'ne', 'se', 'sw'] : ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
  const out = [];
  for (const id of pts) {
    const [ux, uy] = HMAP[id];
    const d = localToDoc(L, ux * L.w / 2 * (L.flipX ? -1 : 1), uy * L.h / 2 * (L.flipY ? -1 : 1));
    const s = docToScreen(d.x, d.y);
    out.push({ id, x: s.x, y: s.y, ux, uy });
  }
  const r = localToDoc(L, 0, (L.h / 2 + 30 / z) * (L.flipY ? -1 : 1));
  const rs = docToScreen(r.x, r.y);
  out.push({ id: 'rot', x: rs.x, y: rs.y });
  return out;
}
/* the four + buttons around an artboard (screen points), just outside the middle of each side */
const AB_ADD_R = 12, AB_ADD_OFF = 25, AB_ADD_TOP = 28;   // the top one sits a little higher, above the artboard's name
function abAddButtons(ab) {
  const p0 = docToScreen(ab.x, ab.y), p1 = docToScreen(ab.x + ab.w, ab.y + ab.h);
  const cx = (p0.x + p1.x) / 2, cy = (p0.y + p1.y) / 2;
  return [
    { side: 'top', x: cx, y: p0.y - AB_ADD_TOP },
    { side: 'right', x: p1.x + AB_ADD_OFF, y: cy },
    { side: 'bottom', x: cx, y: p1.y + AB_ADD_OFF },
    { side: 'left', x: p0.x - AB_ADD_OFF, y: cy },
  ];
}
function abAddButtonAt(p) {
  if (App.tool !== 'artboard' || !App.artboardSelected || !App.doc) return null;
  const ab = AB();
  return ab ? abAddButtons(ab).find((b) => Math.hypot(p.x - b.x, p.y - b.y) <= AB_ADD_R + 3)?.side || null : null;
}
function handlesForBox(bb, { rotate = true, sides = false } = {}) {
  const ids = sides ? ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] : ['nw', 'ne', 'se', 'sw'];
  const out = ids.map((id) => {
    const [ux, uy] = HMAP[id];
    const s = docToScreen(bb.x + bb.w / 2 + ux * bb.w / 2, bb.y + bb.h / 2 + uy * bb.h / 2);
    return { id, x: s.x, y: s.y, ux, uy };
  });
  if (rotate) { const s = docToScreen(bb.x + bb.w / 2, bb.y + bb.h); out.push({ id: 'rot', x: s.x, y: s.y + 30 }); }
  return out;
}
function drawHandle(ctx, h, rotDeg, accent) {
  ctx.beginPath();
  if (h.id === 'rot') {
    ctx.arc(h.x, h.y, 9, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = accent; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.beginPath(); ctx.arc(h.x, h.y, 4.2, -Math.PI * 0.15, Math.PI * 1.35); ctx.strokeStyle = '#2a2f55'; ctx.lineWidth = 1.4; ctx.stroke();
  } else if (h.id.length === 1) {
    const horiz = h.id === 'n' || h.id === 's';
    ctx.save(); ctx.translate(h.x, h.y); ctx.rotate(rotDeg * DEG);
    ctx.beginPath(); ctx.roundRect(horiz ? -9 : -3.5, horiz ? -3.5 : -9, horiz ? 18 : 7, horiz ? 7 : 18, 3.5);
    ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = accent; ctx.lineWidth = 1.5; ctx.stroke(); ctx.restore();
  } else {
    ctx.arc(h.x, h.y, 5.5, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = accent; ctx.lineWidth = 1.5; ctx.stroke();
  }
}
function polyScreen(ctx, L) {
  const pts = layerCorners(L).map((p) => docToScreen(p.x, p.y));
  ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath();
}
function drawOverlays(ctx) {
  const dpr = Stage.dpr;
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const accent = cssVar('--primary') || '#0b8433';
  const dark = document.documentElement.dataset.resolvedTheme === 'dark';
  drawGrid(ctx);

  // artboard names (click a name to select the artboard)
  ctx.font = '600 11.5px Satoshi, "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textBaseline = 'bottom';
  for (const ab of App.doc.artboards) {
    const p = docToScreen(ab.x, ab.y);
    const active = ab.id === App.doc.active;
    ctx.fillStyle = active ? accent : (dark ? '#a3a6b4' : '#646776');
    if (App.doc.artboards.length > 1 || App.tool === 'artboard') ctx.fillText(ab.name, p.x, p.y - 6);
    // with the Artboard tool, each one's size beside its name, in its units
    if (App.tool === 'artboard') {
      const nw = ctx.measureText(ab.name).width;
      ctx.fillStyle = dark ? '#7f8294' : '#8a8d9a';
      ctx.fillText(abSizeLabel(ab), p.x + nw + 8, p.y - 6);
    }
  }
  const selAB = App.artboardSelected ? AB() : null;
  if (selAB) {
    const p0 = docToScreen(selAB.x, selAB.y), p1 = docToScreen(selAB.x + selAB.w, selAB.y + selAB.h);
    ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.strokeRect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
    if (App.tool === 'artboard') for (const h of handlesForBox(selAB, { rotate: false, sides: true })) drawHandle(ctx, h, 0, accent);
  }
  // with the Artboard tool: a + on each side adds an artboard there (pointed at, it shows where the new one goes)
  if (selAB && App.tool === 'artboard' && !(typeof Drag !== 'undefined' && Drag.mode)) {
    const over = Stage.abAdd || null;
    if (over) {
      const s = artboardSpotBeside(selAB, over);
      const a = docToScreen(s.x, s.y), b = docToScreen(s.x + selAB.w, s.y + selAB.h);
      ctx.fillStyle = rgba(accent, 0.06); ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.setLineDash([6, 5]); ctx.strokeStyle = rgba(accent, 0.75); ctx.lineWidth = 1.5;
      ctx.strokeRect(a.x + 0.5, a.y + 0.5, b.x - a.x, b.y - a.y); ctx.setLineDash([]);
    }
    for (const btn of abAddButtons(selAB)) {
      const on = btn.side === over;
      ctx.beginPath(); ctx.arc(btn.x, btn.y, AB_ADD_R, 0, Math.PI * 2);
      ctx.fillStyle = on ? accent : dark ? '#24262f' : '#ffffff';
      ctx.shadowColor = 'rgba(16, 18, 32, 0.18)'; ctx.shadowBlur = on ? 10 : 6; ctx.shadowOffsetY = 1;
      ctx.fill();
      ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      ctx.strokeStyle = on ? accent : rgba(accent, 0.55); ctx.lineWidth = 1.5; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(btn.x - 5.5, btn.y); ctx.lineTo(btn.x + 5.5, btn.y); ctx.moveTo(btn.x, btn.y - 5.5); ctx.lineTo(btn.x, btn.y + 5.5);
      ctx.strokeStyle = on ? '#ffffff' : accent; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.stroke(); ctx.lineCap = 'butt';
    }
  }

  // hover
  const hov = getLayer(App.hoverId);
  if (hov && !isSelected(hov.id) && hov.visible && (App.tool === 'move' || App.tool === 'direct')) {
    polyScreen(ctx, hov); ctx.strokeStyle = accent; ctx.lineWidth = 1.5; ctx.stroke();
  }

  // selection
  const Ls = selectedLayers().filter((l) => l.visible);
  const showHandles = App.tool === 'move' && !App.crop && !(typeof gpEditing === 'function' && gpEditing());
  if (Ls.length === 1 && App.editingTextId !== Ls[0].id && !App.crop) {
    const L = Ls[0];
    if (!((App.tool === 'direct' || App.tool === 'curve') && L.type === 'vector')) {
      polyScreen(ctx, L); ctx.lineWidth = 1.5; ctx.strokeStyle = accent;
      if (L.locked) ctx.setLineDash([5, 4]);
      ctx.stroke(); ctx.setLineDash([]);
      if (!L.locked && showHandles) {
        const hs = handlesFor(L);
        const rot = hs.find((h) => h.id === 'rot');
        const an = localToDoc(L, 0, (L.h / 2) * (L.flipY ? -1 : 1)); const anchor = docToScreen(an.x, an.y);
        ctx.beginPath(); ctx.moveTo(anchor.x, anchor.y); ctx.lineTo(rot.x, rot.y); ctx.strokeStyle = accent; ctx.lineWidth = 1; ctx.stroke();
        for (const h of hs) drawHandle(ctx, h, L.rot, accent);
      }
    }
  } else if (Ls.length > 1) {
    for (const L of Ls) { polyScreen(ctx, L); ctx.strokeStyle = rgba(accent, 0.55); ctx.lineWidth = 1; ctx.stroke(); }
    const bb = selectionBounds(Ls);
    const p0 = docToScreen(bb.x, bb.y), p1 = docToScreen(bb.x + bb.w, bb.y + bb.h);
    const grouped = !!selectionGroup();
    ctx.setLineDash(grouped ? [] : [6, 4]);
    ctx.strokeStyle = accent; ctx.lineWidth = 1.5; ctx.strokeRect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
    ctx.setLineDash([]);
    if (showHandles && !Ls.some((l) => l.locked)) {
      const hs = handlesForBox(bb);
      const rot = hs.find((h) => h.id === 'rot');
      ctx.beginPath(); ctx.moveTo((p0.x + p1.x) / 2, p1.y); ctx.lineTo(rot.x, rot.y); ctx.strokeStyle = accent; ctx.lineWidth = 1; ctx.stroke();
      for (const h of hs) drawHandle(ctx, h, 0, accent);
    }
  }

  // text on a path: show the path it follows
  if (Ls.length === 1 && Ls[0].type === 'text' && App.editingTextId !== Ls[0].id) {
    const T = Ls[0], lay = T._layout;
    if (lay?.guide?.length > 1) {
      ctx.save();
      const s = docToScreen(T.cx, T.cy), z = App.view.zoom;
      ctx.translate(s.x, s.y); ctx.rotate(T.rot * DEG); ctx.scale(z * (T.flipX ? -1 : 1), z * (T.flipY ? -1 : 1));
      ctx.beginPath(); lay.guide.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.setLineDash([6 / z, 5 / z]); ctx.lineWidth = 1.5 / z; ctx.strokeStyle = rgba(accent, 0.75); ctx.stroke();
      ctx.restore();
    }
  }
  // the text being typed: its cursor, selection and box
  if (App.editingTextId && typeof drawTextEditOverlay === 'function') drawTextEditOverlay(ctx, accent);
  // a picture being dragged over a frame: preview it inside
  if (App.dropFrame) drawDropFrame(ctx, accent);
  // crop
  if (App.crop) drawCropOverlay(ctx, accent);
  // vector editing
  if (typeof drawVectorOverlays === 'function') drawVectorOverlays(ctx, accent);
  // a Points gradient being edited on the shape
  if (typeof drawGradientPointsOverlay === 'function') drawGradientPointsOverlay(ctx, accent);

  // smart guides
  if (App.guides.length) {
    ctx.strokeStyle = cssVar('--guide') || '#ff3d9a'; ctx.lineWidth = 1;
    for (const g of App.guides) {
      ctx.beginPath();
      if (g.axis === 'x') { const s = docToScreen(g.v, 0).x; ctx.moveTo(s + 0.5, 0); ctx.lineTo(s + 0.5, Stage.h); }
      else { const s = docToScreen(0, g.v).y; ctx.moveTo(0, s + 0.5); ctx.lineTo(Stage.w, s + 0.5); }
      ctx.stroke();
    }
  }
  drawGuides(ctx);
  // marquee
  const m = App.marquee;
  if (m) {
    const a = docToScreen(Math.min(m.x0, m.x1), Math.min(m.y0, m.y1)), b = docToScreen(Math.max(m.x0, m.x1), Math.max(m.y0, m.y1));
    ctx.fillStyle = rgba(accent, 0.08); ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
    ctx.strokeStyle = accent; ctx.lineWidth = 1; ctx.strokeRect(a.x + 0.5, a.y + 0.5, b.x - a.x, b.y - a.y);
  }
  // the size of an artboard as you draw or resize it, in its units
  if (App.tool === 'artboard' && typeof Drag !== 'undefined' && (Drag.mode === 'abResize' || (Drag.mode === 'abCreate' && m))) {
    const ab = AB();
    const box = Drag.mode === 'abCreate' ? { x: Math.min(m.x0, m.x1), y: Math.min(m.y0, m.y1), w: Math.abs(m.x1 - m.x0), h: Math.abs(m.y1 - m.y0) } : ab;
    const p = docToScreen(box.x + box.w / 2, box.y + box.h);
    sizeTag(ctx, abSizeLabel(ab, box.w, box.h), p.x, Math.min(p.y + 12, Stage.h - 30), accent);
  }
  // brush cursor
  const P = Stage.pointer;
  if (P && P.inside && ['brush', 'eraser', 'restore'].includes(App.tool)) {
    const r = Math.max(1, (App.opts[App.tool].size / 2) * App.view.zoom);
    ctx.beginPath(); ctx.arc(P.x, P.y, r, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 1; ctx.stroke();
  }
  drawRulers(ctx);
  ctx.restore();
}

/* a small rounded tag with a size in it, centered at x, top at y */
function sizeTag(ctx, text, x, y, color) {
  ctx.save();
  ctx.font = '600 12px Satoshi, "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  const w = ctx.measureText(text).width + 16, h = 22;
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.roundRect(x - w / 2, y, w, h, 6); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, x, y + h / 2 + 0.5);
  ctx.restore();
}
/* the frame a dragged picture would fill, with the picture previewed in it */
function drawDropFrame(ctx, accent) {
  const L = getLayer(App.dropFrame.id);
  if (!L) return;
  const z = App.view.zoom, s = docToScreen(L.cx, L.cy);
  ctx.save();
  ctx.translate(s.x, s.y); ctx.rotate(L.rot * DEG); ctx.scale(z * (L.flipX ? -1 : 1), z * (L.flipY ? -1 : 1));
  const shape = new Path2D(); shape.beginPath = () => {};
  const rule = framePath(shape, L.frame, L.w, L.h, L) || 'nonzero';
  const img = App.dropFrame.preview;
  const iw = img?.naturalWidth || img?.width || 0, ih = img?.naturalHeight || img?.height || 0;
  if (iw && ih) {
    ctx.save(); ctx.clip(shape, rule);
    const k = Math.max(L.w / iw, L.h / ih);
    try { ctx.drawImage(img, -iw * k / 2, -ih * k / 2, iw * k, ih * k); } catch (_) { /* not loaded yet */ }
    ctx.restore();
  } else { ctx.fillStyle = rgba(accent, 0.2); ctx.fill(shape, rule); }
  ctx.lineWidth = 3 / z; ctx.strokeStyle = accent; ctx.stroke(shape);
  ctx.restore();
  // a small label in the middle
  const label = 'Drop to fill frame';
  ctx.save();
  ctx.font = '700 12px Satoshi, "Plus Jakarta Sans", system-ui, sans-serif';
  const tw = ctx.measureText(label).width, ph = 26, pw = tw + 24;
  ctx.fillStyle = accent; ctx.beginPath(); ctx.roundRect(s.x - pw / 2, s.y - ph / 2, pw, ph, ph / 2); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, s.x, s.y + 0.5);
  ctx.restore();
}

/* crop overlay: the whole photo ghosted, the kept area bright, with handles */
function cropGeometry(L) {
  const c = imgCrop(L);
  const sx = L.w / c.w, sy = L.h / c.h;
  return { sx, sy, left: -L.w / 2 - c.x * sx, top: -L.h / 2 - c.y * sy, iw: L.src.width * sx, ih: L.src.height * sy };
}
function drawCropOverlay(ctx, accent) {
  const L = getLayer(App.crop.id);
  if (!L) return;
  const g = cropGeometry(L);
  const z = App.view.zoom;
  ctx.save();
  const s = docToScreen(L.cx, L.cy);
  ctx.translate(s.x, s.y); ctx.rotate(L.rot * DEG); ctx.scale(z * (L.flipX ? -1 : 1), z * (L.flipY ? -1 : 1));
  ctx.save();
  if (L.frame) {
    // the photo ghosted around the frame's own shape, outlined, with round handles on its corners that zoom it
    const shape = new Path2D(); shape.beginPath = () => {};
    framePath(shape, L.frame, L.w, L.h, L);
    const hole = new Path2D(); hole.rect(g.left, g.top, g.iw, g.ih); hole.addPath(shape);
    ctx.clip(hole, 'evenodd');
    ctx.globalAlpha = 0.42; ctx.drawImage(L.src, g.left, g.top, g.iw, g.ih);
    ctx.globalAlpha = 1; ctx.fillStyle = 'rgba(20,24,60,0.35)'; ctx.fillRect(g.left, g.top, g.iw, g.ih);
    ctx.restore();
    ctx.lineWidth = 1 / z; ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.setLineDash([5 / z, 4 / z]);
    ctx.strokeRect(g.left, g.top, g.iw, g.ih); ctx.setLineDash([]);
    ctx.lineWidth = 2 / z; ctx.strokeStyle = accent; ctx.stroke(shape);
    for (const k of frameImageCorners(L)) {
      ctx.beginPath(); ctx.arc(k.x, k.y, 6 / z, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.lineWidth = 2 / z; ctx.strokeStyle = accent; ctx.stroke();
    }
    ctx.restore();
    return;
  }
  ctx.beginPath(); ctx.rect(g.left, g.top, g.iw, g.ih); ctx.rect(-L.w / 2, -L.h / 2, L.w, L.h); ctx.clip('evenodd');
  ctx.globalAlpha = 0.42; ctx.drawImage(L.src, g.left, g.top, g.iw, g.ih);
  ctx.globalAlpha = 1; ctx.fillStyle = 'rgba(20,24,60,0.35)'; ctx.fillRect(g.left, g.top, g.iw, g.ih);
  ctx.restore();
  ctx.lineWidth = 1 / z; ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  for (const t of [1 / 3, 2 / 3]) {
    ctx.beginPath(); ctx.moveTo(-L.w / 2 + L.w * t, -L.h / 2); ctx.lineTo(-L.w / 2 + L.w * t, L.h / 2);
    ctx.moveTo(-L.w / 2, -L.h / 2 + L.h * t); ctx.lineTo(L.w / 2, -L.h / 2 + L.h * t); ctx.stroke();
  }
  ctx.lineWidth = 2 / z; ctx.strokeStyle = accent; ctx.strokeRect(-L.w / 2, -L.h / 2, L.w, L.h);
  // corner brackets
  ctx.lineWidth = 5 / z; ctx.strokeStyle = '#ffffff'; ctx.lineCap = 'round';
  const bl = Math.min(22 / z, L.w / 4, L.h / 4);
  for (const [ux, uy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const x = ux * L.w / 2, y = uy * L.h / 2;
    ctx.beginPath(); ctx.moveTo(x - ux * bl, y); ctx.lineTo(x, y); ctx.lineTo(x, y - uy * bl); ctx.stroke();
  }
  for (const [ux, uy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
    const x = ux * L.w / 2, y = uy * L.h / 2;
    ctx.beginPath();
    if (ux) { ctx.moveTo(x, y - bl / 2); ctx.lineTo(x, y + bl / 2); } else { ctx.moveTo(x - bl / 2, y); ctx.lineTo(x + bl / 2, y); }
    ctx.stroke();
  }
  ctx.restore();
}

/* ---------- export / thumbnails ---------- */
function renderToCanvas(scale = 1, { abId = null, transparent = false, layerId = null, maxSide = 0 } = {}) {
  if (layerId) {
    const L = getLayer(layerId);
    const bb = layerAABB(L);
    let s = scale;
    if (maxSide) s = Math.min(s, maxSide / Math.max(bb.w, bb.h));
    const c = newCanvas(Math.ceil(bb.w * s), Math.ceil(bb.h * s));
    const x = c.getContext('2d');
    x.setTransform(s, 0, 0, s, -bb.x * s, -bb.y * s);
    x.imageSmoothingQuality = 'high';
    drawLayer(x, L, {});
    return c;
  }
  const ab = getAB(abId) || AB();
  let s = scale;
  if (maxSide) s = Math.min(s, maxSide / Math.max(ab.w, ab.h));
  const c = newCanvas(Math.round(ab.w * s), Math.round(ab.h * s));
  const x = c.getContext('2d');
  x.setTransform(s, 0, 0, s, -ab.x * s, -ab.y * s);
  renderArtboard(x, ab, { transparent });
  return c;
}
