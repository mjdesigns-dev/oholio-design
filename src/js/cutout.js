/* Oholio Design — cutout tools: AI Cutout, Color Cutout, Wand eraser */
'use strict';

function layerPixels(L) {
  const c = document.createElement('canvas');
  c.width = L.src.width; c.height = L.src.height;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(L.src, 0, 0);
  if (L.mask) { x.globalCompositeOperation = 'destination-in'; x.drawImage(L.mask, 0, 0); }
  return x.getImageData(0, 0, c.width, c.height);
}

/* Breadth-first flood over pixels that satisfy `match(i)` (i = byte index). */
function floodRegion(w, h, seeds, match) {
  const region = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let qh = 0, qt = 0;
  for (const s of seeds) {
    if (s < 0 || s >= w * h || region[s] || !match(s * 4)) continue;
    region[s] = 1; queue[qt++] = s;
  }
  while (qh < qt) {
    const p = queue[qh++];
    const x = p % w, y = (p - x) / w;
    if (x > 0) { const n = p - 1; if (!region[n] && match(n * 4)) { region[n] = 1; queue[qt++] = n; } }
    if (x < w - 1) { const n = p + 1; if (!region[n] && match(n * 4)) { region[n] = 1; queue[qt++] = n; } }
    if (y > 0) { const n = p - w; if (!region[n] && match(n * 4)) { region[n] = 1; queue[qt++] = n; } }
    if (y < h - 1) { const n = p + w; if (!region[n] && match(n * 4)) { region[n] = 1; queue[qt++] = n; } }
  }
  return { region, count: qt };
}
function regionCanvas(region, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  const id = x.createImageData(w, h);
  for (let i = 0; i < region.length; i++) if (region[i]) id.data[i * 4 + 3] = 255;
  x.putImageData(id, 0, 0);
  return c;
}
function eraseRegionFromMask(L, rc, feather = 0.8) {
  if (L.mask) L.mask = cloneCanvas(L.mask);
  else { L.mask = newCanvas(L.src.width, L.src.height); const m = L.mask.getContext('2d'); m.fillStyle = '#000'; m.fillRect(0, 0, L.mask.width, L.mask.height); }
  const mx = L.mask.getContext('2d');
  mx.save();
  mx.globalCompositeOperation = 'destination-out';
  if (feather && SUPPORTS_CANVAS_FILTER) mx.filter = `blur(${feather}px)`;
  mx.drawImage(rc, 0, 0);
  mx.restore();
  touch(L.mask);
}

function restoreRegionToMask(L, rc, feather = 0.8) {
  L.mask = cloneCanvas(L.mask);
  const mx = L.mask.getContext('2d');
  mx.save();
  mx.globalCompositeOperation = 'source-over';
  if (feather && SUPPORTS_CANVAS_FILTER) mx.filter = `blur(${feather}px)`;
  mx.drawImage(rc, 0, 0);
  mx.restore();
  touch(L.mask);
}

/* ---------- Wand: click a color to erase it, or (Restore) click an erased section to bring it back ---------- */
function wandAt(d, invert = false) {
  let L = selectedLayer();
  if (!L || L.type !== 'image' || !hitLayer(L, d.x, d.y)) {
    const hit = pickLayer(d, (l) => l.type === 'image' && !l.placeholder);
    if (!hit) { toast('Click on a photo or drawing to erase a color area.'); return; }
    L = hit; setSelection([L.id], { expand: false }); UI.selectionChanged();
  }
  if (L.locked) { toast('This layer is locked.'); return; }
  const restore = (App.opts.wand.mode === 'restore') !== !!invert;
  if (restore) return wandRestoreAt(L, d);
  const p = docToSrc(L, d.x, d.y);
  const sx = Math.floor(p.x), sy = Math.floor(p.y);
  const w = L.src.width, h = L.src.height;
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return;
  const data = layerPixels(L).data;
  const i0 = (sy * w + sx) * 4;
  if (data[i0 + 3] < 8) { toast('That spot is already transparent.'); return; }
  const r0 = data[i0], g0 = data[i0 + 1], b0 = data[i0 + 2];
  const t = App.opts.wand.tolerance * 2.2;
  const match = (i) => data[i + 3] > 8 && Math.abs(data[i] - r0) <= t && Math.abs(data[i + 1] - g0) <= t && Math.abs(data[i + 2] - b0) <= t;
  let region, count = 0;
  if (App.opts.wand.contiguous) ({ region, count } = floodRegion(w, h, [sy * w + sx], match));
  else {
    region = new Uint8Array(w * h);
    for (let i = 0; i < region.length; i++) if (match(i * 4)) { region[i] = 1; count++; }
  }
  if (!count) return;
  eraseRegionFromMask(L, regionCanvas(region, w, h));
  commit('Wand eraser');
  requestRender();
  UI.refreshProps?.(true);
}
function wandRestoreAt(L, d) {
  if (!L.mask) { toast('Nothing has been erased from this photo yet.'); return; }
  const p = docToSrc(L, d.x, d.y);
  const sx = Math.floor(p.x), sy = Math.floor(p.y);
  const w = L.src.width, h = L.src.height;
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return;
  // match against the original photo, ignoring what was erased
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(L.src, 0, 0);
  const data = x.getImageData(0, 0, w, h).data;
  const mk = document.createElement('canvas'); mk.width = w; mk.height = h;
  const mkx = mk.getContext('2d', { willReadFrequently: true });
  mkx.drawImage(L.mask, 0, 0);
  const md = mkx.getImageData(0, 0, w, h).data;
  const i0 = (sy * w + sx) * 4;
  const r0 = data[i0], g0 = data[i0 + 1], b0 = data[i0 + 2];
  const t = App.opts.wand.tolerance * 2.2;
  const match = (i) => data[i + 3] > 8 && Math.abs(data[i] - r0) <= t && Math.abs(data[i + 1] - g0) <= t && Math.abs(data[i + 2] - b0) <= t;
  let region, count = 0;
  if (App.opts.wand.contiguous) ({ region, count } = floodRegion(w, h, [sy * w + sx], match));
  else { region = new Uint8Array(w * h); for (let i = 0; i < region.length; i++) if (match(i * 4)) { region[i] = 1; count++; } }
  let hidden = 0;
  for (let i = 0; i < region.length; i++) if (region[i] && md[i * 4 + 3] < 250) hidden++;
  if (!count || !hidden) { toast('That area isn’t erased. Click a faint (erased) area to bring it back.'); return; }
  restoreRegionToMask(L, regionCanvas(region, w, h));
  commit('Wand restore');
  requestRender();
  toast(`Restored ${hidden > 999 ? Math.round(hidden / 1000) + 'k' : hidden} pixels.`);
}

/* ---------- Color Cutout: remove a plain background automatically ---------- */
function colorCutout(L, { quiet = false } = {}) {
  if (L.placeholder) { if (!quiet) toast('Drop a photo into this frame first.'); return false; }
  if (L.locked) { if (!quiet) toast('This layer is locked.'); return false; }
  const w = L.src.width, h = L.src.height;
  const data = layerPixels(L).data;
  // sample the border and find the dominant colour bucket
  const buckets = new Map();
  const seeds = [];
  const step = Math.max(1, Math.floor(Math.max(w, h) / 600));
  const sample = (x, y) => {
    const p = y * w + x, i = p * 4;
    if (data[i + 3] < 8) return;
    seeds.push(p);
    const key = (data[i] >> 4) << 8 | (data[i + 1] >> 4) << 4 | (data[i + 2] >> 4);
    const b = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
    b.n++; b.r += data[i]; b.g += data[i + 1]; b.b += data[i + 2];
    buckets.set(key, b);
  };
  for (let x = 0; x < w; x += step) { sample(x, 0); sample(x, h - 1); }
  for (let y = 0; y < h; y += step) { sample(0, y); sample(w - 1, y); }
  if (!seeds.length) { if (!quiet) toast('The edges are already transparent.'); return false; }
  let best = null, total = 0;
  for (const b of buckets.values()) { total += b.n; if (!best || b.n > best.n) best = b; }
  const bg = { r: best.r / best.n, g: best.g / best.n, b: best.b / best.n };
  const share = best.n / total;
  const t2 = 52 * 52;
  const match = (i) => {
    if (data[i + 3] < 8) return true;
    const dr = data[i] - bg.r, dg = data[i + 1] - bg.g, db = data[i + 2] - bg.b;
    return dr * dr + dg * dg + db * db <= t2;
  };
  const { region, count } = floodRegion(w, h, seeds, match);
  if (!count) { if (!quiet) toast('Couldn’t find a plain background to remove.'); return false; }
  eraseRegionFromMask(L, regionCanvas(region, w, h), 1.1);
  commit('Color Cutout');
  requestRender();
  if (!quiet) {
    if (share < 0.35) toast('Removed the most common edge color. Busy backgrounds come out cleaner with AI Cutout.', 'info', 5200);
    else toast('Background removed. Use the Restore brush (Y) to bring back any missed areas.', 'ok', 4600);
  }
  return true;
}

/* ---------- AI Cutout (on-device model in the desktop app) ---------- */
async function aiCutout(L) {
  if (!L || L.type !== 'image') return;
  if (L.locked) { toast('This layer is locked.'); return; }
  if (L.placeholder) { toast('Drop a photo into this frame first.'); return; }
  const native = isNative() && typeof window.oholiNative.removeBackground === 'function';
  if (!native) {
    const ok = colorCutout(L, { quiet: true });
    toast(ok ? 'AI Cutout runs in the Oholio Design desktop app, so this preview used Color Cutout instead.' : 'AI Cutout runs in the Oholio Design desktop app.', 'info', 5600);
    return;
  }
  busy(true, 'Finding the subject… the first run loads the AI model');
  try {
    const maxSide = 2400;
    let send = L.src;
    const s = Math.min(1, maxSide / Math.max(L.src.width, L.src.height));
    if (s < 1) {
      send = document.createElement('canvas');
      send.width = Math.round(L.src.width * s); send.height = Math.round(L.src.height * s);
      send.getContext('2d').drawImage(L.src, 0, 0, send.width, send.height);
    }
    const blob = await canvasToBlob(send, 'image/png');
    const out = await window.oholiNative.removeBackground(await blob.arrayBuffer());
    const cut = await blobToCanvas(new Blob([out], { type: 'image/png' }));
    const m = newCanvas(L.src.width, L.src.height);
    const mx = m.getContext('2d');
    mx.imageSmoothingQuality = 'high';
    mx.drawImage(cut, 0, 0, m.width, m.height);
    if (L.mask) { mx.globalCompositeOperation = 'destination-in'; mx.drawImage(L.mask, 0, 0); }
    L.mask = m;
    touch(m);
    commit('AI Cutout');
    requestRender();
    UI.refreshProps?.(true);
    toast('Background removed. Use the Restore brush (Y) to bring back any missed areas.', 'ok', 4600);
  } catch (err) {
    console.error(err);
    toast('AI Cutout couldn’t run: ' + (err?.message || err) + '. Try Color Cutout for plain backgrounds.', 'error', 7000);
  } finally {
    busy(false);
  }
}

function resetMask(L) {
  if (!L || !L.mask) return;
  L.mask = null;
  commit('Reset cutout');
  requestRender();
}
