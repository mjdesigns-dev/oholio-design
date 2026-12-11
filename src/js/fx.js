/* Oholio Design — image FX (Effect tab › Add effect). Non-destructive, stackable, cached per layer.
   Sizes are relative to the image, so an effect looks the same at any zoom or export size.
   Effects run on a capped working copy (smaller while dragging a slider, full size on export). */
'use strict';

const FX_CAP = { stage: 2048, draft: 720, export: 4096 };
const fxCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const fx2d = (c) => c.getContext('2d', { willReadFrequently: true });
const lum = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
const P = (key, label, min, max, def, suffix = '') => ({ key, label, min, max, def, suffix, kind: 'range' });
const PC = (key, label, def) => ({ key, label, def, kind: 'color' });
const PB = (key, label, def) => ({ key, label, def, kind: 'bool' });
const PS = (key, label, options, def) => ({ key, label, options, def, kind: 'select' });

/* ---------- shared helpers ---------- */
function copyCanvas(c) { const o = fxCanvas(c.width, c.height); o.getContext('2d').drawImage(c, 0, 0); return o; }
/* pad with stretched edge pixels so blurs don't fade at the borders */
function edgePadded(c, pad) {
  const w = c.width, h = c.height;
  const o = fxCanvas(w + pad * 2, h + pad * 2);
  const x = o.getContext('2d');
  x.imageSmoothingEnabled = false;
  x.drawImage(c, pad, pad);
  if (pad > 0) {
    x.drawImage(c, 0, 0, 1, h, 0, pad, pad, h); x.drawImage(c, w - 1, 0, 1, h, w + pad, pad, pad, h);
    x.drawImage(c, 0, 0, w, 1, pad, 0, w, pad); x.drawImage(c, 0, h - 1, w, 1, pad, h + pad, w, pad);
    x.drawImage(c, 0, 0, 1, 1, 0, 0, pad, pad); x.drawImage(c, w - 1, 0, 1, 1, w + pad, 0, pad, pad);
    x.drawImage(c, 0, h - 1, 1, 1, 0, h + pad, pad, pad); x.drawImage(c, w - 1, h - 1, 1, 1, w + pad, h + pad, pad, pad);
  }
  return o;
}
function blurCanvas(c, r, extra = '') {
  r = Math.max(0, r);
  if (r < 0.3 && !extra) return copyCanvas(c);
  const pad = Math.ceil(r * 2.5) + 2;
  const src = edgePadded(c, pad);
  const o = fxCanvas(c.width, c.height);
  const x = o.getContext('2d');
  if (SUPPORTS_CANVAS_FILTER) {
    x.filter = `${extra} blur(${r.toFixed(2)}px)`.trim();
    x.drawImage(src, -pad, -pad);
    x.filter = 'none';
  } else {
    const f = Math.max(1, r / 2);
    const t = fxCanvas(src.width / f, src.height / f);
    t.getContext('2d').drawImage(src, 0, 0, t.width, t.height);
    x.drawImage(t, -pad, -pad, src.width, src.height);
  }
  // keep the original transparency where the source had it
  return o;
}
function keepAlpha(out, src) {
  const x = out.getContext('2d');
  x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.filter = 'none'; x.globalCompositeOperation = 'destination-in'; x.drawImage(src, 0, 0, out.width, out.height); x.restore();
  return out;
}
function hasAlphaPixels(c) {
  const t = fxCanvas(Math.min(64, c.width), Math.min(64, c.height));
  const x = fx2d(t); x.drawImage(c, 0, 0, t.width, t.height);
  const d = x.getImageData(0, 0, t.width, t.height).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}
/* averaged color samples on a coarse grid (one per `cell` px) */
function sampleGrid(c, cell) {
  const gw = Math.max(1, Math.ceil(c.width / cell)), gh = Math.max(1, Math.ceil(c.height / cell));
  const t = fxCanvas(gw, gh);
  const x = fx2d(t);
  x.imageSmoothingQuality = 'high';
  x.drawImage(c, 0, 0, gw, gh);
  return { gw, gh, d: x.getImageData(0, 0, gw, gh).data };
}
function sampleAt(S, c, px, py) {
  const gx = clamp(Math.floor(px / c.width * S.gw), 0, S.gw - 1), gy = clamp(Math.floor(py / c.height * S.gh), 0, S.gh - 1);
  const i = (gy * S.gw + gx) * 4;
  return [S.d[i], S.d[i + 1], S.d[i + 2], S.d[i + 3]];
}
const relPx = (c, v, lo, hi) => Math.max(c.width, c.height) * (lo + (v / 100) * (hi - lo));

/* ---------- effects ---------- */
const FX_TYPES = [
  // Blur
  { id: 'gblur', cat: 'Blur', label: 'Gaussian blur', params: [P('radius', 'Radius', 0, 100, 20)],
    run: (c, p) => keepAlphaIfAny(blurCanvas(c, relPx(c, p.radius, 0, 0.05)), c) },
  { id: 'motion', cat: 'Blur', label: 'Motion blur', params: [P('distance', 'Distance', 0, 100, 30), P('angle', 'Angle', -180, 180, 0, '°')],
    run: (c, p) => {
      const dist = relPx(c, p.distance, 0, 0.08);
      if (dist < 1) return c;
      const pad = Math.ceil(dist) + 2;
      const src = edgePadded(c, pad);
      const o = fxCanvas(c.width, c.height);
      const x = o.getContext('2d');
      const n = clamp(Math.ceil(dist / 1.5), 6, 60);
      const ax = Math.cos(p.angle * DEG), ay = Math.sin(p.angle * DEG);
      for (let i = 0; i < n; i++) {
        const t = (i / (n - 1) - 0.5) * dist;
        x.globalAlpha = 1 / (i + 1);
        x.drawImage(src, -pad + ax * t, -pad + ay * t);
      }
      return keepAlphaIfAny(o, c);
    } },
  { id: 'zoom', cat: 'Blur', label: 'Zoom blur', params: [P('amount', 'Amount', 0, 100, 35), P('cx', 'Center X', 0, 100, 50, '%'), P('cy', 'Center Y', 0, 100, 50, '%')],
    run: (c, p) => {
      const o = fxCanvas(c.width, c.height);
      const x = o.getContext('2d');
      const n = 28, maxS = 1 + (p.amount / 100) * 0.4;
      const px = c.width * p.cx / 100, py = c.height * p.cy / 100;
      for (let i = 0; i < n; i++) {
        const s = 1 + (maxS - 1) * (i / (n - 1));
        x.globalAlpha = 1 / (i + 1);
        x.setTransform(s, 0, 0, s, px - px * s, py - py * s);
        x.drawImage(c, 0, 0);
      }
      return o;
    } },
  { id: 'tilt', cat: 'Blur', label: 'Tilt-shift', params: [P('pos', 'Focus line', 0, 100, 55, '%'), P('size', 'Focus size', 0, 100, 25, '%'), P('radius', 'Blur', 0, 100, 45)],
    run: (c, p) => {
      const b = blurCanvas(c, relPx(c, p.radius, 0, 0.025), 'saturate(1.12)');
      const sharp = copyCanvas(c);
      const sx = sharp.getContext('2d');
      const h = c.height, y = h * p.pos / 100, half = h * p.size / 200, feather = h * 0.18;
      const g = sx.createLinearGradient(0, 0, 0, h);
      const st = (v) => clamp(v / h, 0, 1);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(st(y - half - feather), 'rgba(0,0,0,0)');
      g.addColorStop(st(y - half), 'rgba(0,0,0,1)');
      g.addColorStop(st(y + half), 'rgba(0,0,0,1)');
      g.addColorStop(st(y + half + feather), 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      sx.globalCompositeOperation = 'destination-in'; sx.fillStyle = g; sx.fillRect(0, 0, c.width, h);
      b.getContext('2d').drawImage(sharp, 0, 0);
      return keepAlphaIfAny(b, c);
    } },
  // Texture
  { id: 'grain', cat: 'Texture', label: 'Film grain', params: [P('amount', 'Amount', 0, 100, 40), P('size', 'Grain size', 1, 100, 25), PB('color', 'Color grain', false)],
    run: (c, p, ctx) => {
      const cell = 1 + (p.size / 100) * Math.max(c.width, c.height) / 500;
      const nw = Math.ceil(c.width / cell), nh = Math.ceil(c.height / cell);
      const n = fxCanvas(nw, nh);
      const nx = n.getContext('2d');
      const id = nx.createImageData(nw, nh);
      const R = rng(ctx.seed);
      for (let i = 0; i < id.data.length; i += 4) {
        const v = 128 + (R() - 0.5) * 255;
        id.data[i] = p.color ? 128 + (R() - 0.5) * 255 : v; id.data[i + 1] = p.color ? 128 + (R() - 0.5) * 255 : v; id.data[i + 2] = v; id.data[i + 3] = 255;
      }
      nx.putImageData(id, 0, 0);
      const o = copyCanvas(c);
      const x = o.getContext('2d');
      x.globalCompositeOperation = 'overlay'; x.globalAlpha = clamp(p.amount / 100, 0, 1) * 0.85;
      x.imageSmoothingEnabled = cell > 1.6;
      x.drawImage(n, 0, 0, c.width, c.height);
      return keepAlpha(o, c);
    } },
  { id: 'halftone', cat: 'Texture', label: 'Halftone', params: [P('size', 'Dot size', 1, 100, 30), P('angle', 'Angle', -90, 90, 45, '°'), PS('shape', 'Pattern', [['dots', 'Dots'], ['lines', 'Lines'], ['squares', 'Squares']], 'dots'), PC('ink', 'Ink', '#14173a'), PC('paper', 'Paper', '#ffffff'), PB('paperOn', 'Paper behind', true)],
    run: (c, p) => halftone(c, p) },
  { id: 'chalftone', cat: 'Texture', label: 'Color halftone', params: [P('size', 'Dot size', 1, 100, 22)],
    run: (c, p) => colorHalftone(c, p) },
  { id: 'mosaic', cat: 'Texture', label: 'Mosaic', params: [P('size', 'Tile size', 1, 100, 25), PB('grout', 'Grout lines', false)],
    run: (c, p) => {
      const cell = Math.max(2, relPx(c, p.size, 0.003, 0.06));
      const S = fxCanvas(c.width / cell, c.height / cell);
      const sx = S.getContext('2d'); sx.imageSmoothingQuality = 'high'; sx.drawImage(c, 0, 0, S.width, S.height);
      const o = fxCanvas(c.width, c.height);
      const x = o.getContext('2d'); x.imageSmoothingEnabled = false;
      x.drawImage(S, 0, 0, S.width * (c.width / S.width), S.height * (c.height / S.height));
      if (p.grout && cell >= 5) {
        x.strokeStyle = 'rgba(20,23,58,0.55)'; x.lineWidth = Math.max(1, cell * 0.08);
        const cw = c.width / S.width, ch = c.height / S.height;
        x.beginPath();
        for (let i = 1; i < S.width; i++) { x.moveTo(i * cw, 0); x.lineTo(i * cw, c.height); }
        for (let j = 1; j < S.height; j++) { x.moveTo(0, j * ch); x.lineTo(c.width, j * ch); }
        x.stroke();
      }
      return keepAlpha(o, c);
    } },
  { id: 'pointillize', cat: 'Texture', label: 'Pointillize', params: [P('size', 'Dot size', 1, 100, 30), PC('paper', 'Paper', '#ffffff')],
    run: (c, p, ctx) => {
      const cell = Math.max(3, relPx(c, p.size, 0.004, 0.05));
      const S = sampleGrid(c, cell / 3);
      const o = fxCanvas(c.width, c.height);
      const x = o.getContext('2d');
      x.fillStyle = p.paper; x.fillRect(0, 0, c.width, c.height);
      const R = rng(ctx.seed);
      const pts = [];
      for (let y = 0; y < c.height + cell; y += cell * 0.78) for (let xx = 0; xx < c.width + cell; xx += cell * 0.78) pts.push([xx + (R() - 0.5) * cell, y + (R() - 0.5) * cell, R()]);
      pts.sort((a, b) => a[2] - b[2]);
      for (const [px, py] of pts) {
        const [r, g, b, a] = sampleAt(S, c, px, py);
        if (a < 20) continue;
        x.fillStyle = `rgb(${r},${g},${b})`;
        x.beginPath(); x.arc(px, py, cell * (0.52 + R() * 0.22), 0, Math.PI * 2); x.fill();
      }
      return keepAlpha(o, c);
    } },
  { id: 'crystallize', cat: 'Texture', label: 'Crystallize', params: [P('size', 'Cell size', 1, 100, 30)],
    run: (c, p, ctx) => {
      const g = Math.max(3, relPx(c, p.size, 0.005, 0.07));
      const w = c.width, h = c.height;
      const gw = Math.ceil(w / g) + 1, gh = Math.ceil(h / g) + 1;
      const R = rng(ctx.seed);
      const sx = new Float32Array(gw * gh), sy = new Float32Array(gw * gh);
      for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { sx[j * gw + i] = (i + 0.15 + R() * 0.7) * g; sy[j * gw + i] = (j + 0.15 + R() * 0.7) * g; }
      const src = fx2d(c).getImageData(0, 0, w, h).data;
      const col = new Uint8ClampedArray(gw * gh * 4);
      for (let k = 0; k < gw * gh; k++) { const px = clamp(Math.round(sx[k]), 0, w - 1), py = clamp(Math.round(sy[k]), 0, h - 1); const q = (py * w + px) * 4; col[k * 4] = src[q]; col[k * 4 + 1] = src[q + 1]; col[k * 4 + 2] = src[q + 2]; }
      const o = fxCanvas(w, h); const ox = fx2d(o);
      const out = ox.createImageData(w, h); const d = out.data;
      for (let y = 0; y < h; y++) {
        const cj = Math.floor(y / g);
        for (let x = 0; x < w; x++) {
          const ci = Math.floor(x / g);
          let best = 1e18, bk = 0;
          for (let j = Math.max(0, cj - 1); j <= Math.min(gh - 1, cj + 1); j++) for (let i = Math.max(0, ci - 1); i <= Math.min(gw - 1, ci + 1); i++) {
            const k = j * gw + i, dx = sx[k] - x, dy = sy[k] - y, dd = dx * dx + dy * dy;
            if (dd < best) { best = dd; bk = k; }
          }
          const q = (y * w + x) * 4;
          d[q] = col[bk * 4]; d[q + 1] = col[bk * 4 + 1]; d[q + 2] = col[bk * 4 + 2]; d[q + 3] = src[q + 3];
        }
      }
      ox.putImageData(out, 0, 0);
      return o;
    } },
  // Artistic
  { id: 'oil', cat: 'Artistic', label: 'Oil paint', params: [P('radius', 'Brush size', 1, 100, 30)],
    run: (c, p) => kuwahara(c, Math.max(1, Math.round(relPx(c, p.radius, 0.002, 0.02)))) },
  { id: 'cutout', cat: 'Artistic', label: 'Cutout', params: [P('levels', 'Colors', 2, 12, 5), P('smooth', 'Edge simplicity', 0, 100, 45)],
    run: (c, p) => paletteMap(kuwahara(c, Math.max(1, Math.round(relPx(c, p.smooth, 0.001, 0.012)))), p.levels) },
  { id: 'sketch', cat: 'Artistic', label: 'Pencil sketch', params: [P('detail', 'Detail', 1, 100, 45), P('darkness', 'Darkness', 0, 100, 45), PB('color', 'Keep color', false)],
    run: (c, p) => {
      const o = fxCanvas(c.width, c.height);
      const x = o.getContext('2d');
      x.fillStyle = '#ffffff'; x.fillRect(0, 0, o.width, o.height);
      x.filter = 'grayscale(1)'; x.drawImage(c, 0, 0); x.filter = 'none';
      const inv = blurCanvas(c, relPx(c, 100 - p.detail, 0.0008, 0.012), 'grayscale(1) invert(1)');
      x.globalCompositeOperation = 'color-dodge'; x.drawImage(inv, 0, 0);
      x.globalCompositeOperation = 'multiply';
      const passes = p.darkness / 100 * 3.6;
      for (let i = 0; i < Math.floor(passes); i++) { x.globalAlpha = 1; x.drawImage(o, 0, 0); }
      x.globalAlpha = passes % 1; if (x.globalAlpha > 0.02) x.drawImage(o, 0, 0);
      x.globalAlpha = 1;
      if (p.color) { x.globalCompositeOperation = 'color'; x.globalAlpha = 0.85; x.drawImage(c, 0, 0); }
      return keepAlpha(o, c);
    } },
  { id: 'duotone', cat: 'Artistic', label: 'Duotone', params: [PC('dark', 'Shadows', '#14173a'), PC('light', 'Highlights', '#42fa7f'), P('mix', 'Intensity', 0, 100, 100, '%')],
    run: (c, p) => {
      const o = copyCanvas(c); const x = fx2d(o);
      const id = x.getImageData(0, 0, o.width, o.height); const d = id.data;
      const A = hexToRgb(p.dark), B = hexToRgb(p.light), m = p.mix / 100;
      for (let i = 0; i < d.length; i += 4) {
        let t = lum(d[i], d[i + 1], d[i + 2]) / 255;
        t = t * t * (3 - 2 * t);
        d[i] = lerp(d[i], A.r + (B.r - A.r) * t, m); d[i + 1] = lerp(d[i + 1], A.g + (B.g - A.g) * t, m); d[i + 2] = lerp(d[i + 2], A.b + (B.b - A.b) * t, m);
      }
      x.putImageData(id, 0, 0);
      return o;
    } },
  { id: 'posterize', cat: 'Artistic', label: 'Posterize', params: [P('levels', 'Levels', 2, 16, 5)],
    run: (c, p) => posterize(c, p.levels) },
  { id: 'stamp', cat: 'Artistic', label: 'Stamp', params: [P('threshold', 'Threshold', 0, 100, 50), P('smooth', 'Smoothness', 0, 100, 25), PC('ink', 'Ink', '#14173a'), PC('paper', 'Paper', '#ffffff'), PB('paperOn', 'Paper behind', true)],
    run: (c, p) => {
      const b = blurCanvas(c, relPx(c, p.smooth, 0, 0.006));
      const x = fx2d(b); const id = x.getImageData(0, 0, b.width, b.height); const d = id.data;
      const src = fx2d(c).getImageData(0, 0, c.width, c.height).data;
      const ink = hexToRgb(p.ink), pap = hexToRgb(p.paper), t = p.threshold * 2.55;
      for (let i = 0; i < d.length; i += 4) {
        const v = lum(d[i], d[i + 1], d[i + 2]);
        const k = clamp((t - v) / 10 + 0.5, 0, 1);
        if (p.paperOn) { d[i] = lerp(pap.r, ink.r, k); d[i + 1] = lerp(pap.g, ink.g, k); d[i + 2] = lerp(pap.b, ink.b, k); d[i + 3] = src[i + 3]; }
        else { d[i] = ink.r; d[i + 1] = ink.g; d[i + 2] = ink.b; d[i + 3] = src[i + 3] * k; }
      }
      x.putImageData(id, 0, 0);
      return b;
    } },
  // Stylize
  { id: 'glitch', cat: 'Stylize', label: 'Glitch', params: [P('amount', 'Color split', 0, 100, 30), P('slices', 'Slices', 0, 100, 35)],
    run: (c, p, ctx) => {
      const w = c.width, h = c.height;
      const s1 = fxCanvas(w, h); const x1 = s1.getContext('2d');
      x1.drawImage(c, 0, 0);
      const R = rng(ctx.seed);
      const n = Math.round(p.slices / 100 * 22);
      for (let i = 0; i < n; i++) {
        const y = R() * h, hh = Math.max(1, R() * h * 0.06), off = (R() - 0.5) * w * 0.12 * (p.slices / 100);
        x1.clearRect(0, y, w, hh);
        x1.drawImage(c, 0, y, w, hh, off, y, w, hh);
        if (off > 0) x1.drawImage(c, 0, y, 1, hh, 0, y, off, hh); else x1.drawImage(c, w - 1, y, 1, hh, w + off, y, -off, hh);
      }
      const shift = Math.round(relPx(c, p.amount, 0, 0.025));
      if (!shift) return s1;
      const d0 = fx2d(s1).getImageData(0, 0, w, h); const sd = d0.data;
      const o = fxCanvas(w, h); const ox = fx2d(o); const out = ox.createImageData(w, h); const d = out.data;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const q = (y * w + x) * 4;
        const qr = (y * w + clamp(x + shift, 0, w - 1)) * 4, qb = (y * w + clamp(x - shift, 0, w - 1)) * 4;
        d[q] = sd[qr]; d[q + 1] = sd[q + 1]; d[q + 2] = sd[qb + 2]; d[q + 3] = Math.max(sd[q + 3], sd[qr + 3], sd[qb + 3]);
      }
      ox.putImageData(out, 0, 0);
      return o;
    } },
  { id: 'bloom', cat: 'Stylize', label: 'Glow', params: [P('amount', 'Intensity', 0, 100, 50), P('radius', 'Spread', 1, 100, 35), P('threshold', 'Highlights', 0, 100, 55)],
    run: (c, p) => {
      const hi = copyCanvas(c); const hx = fx2d(hi);
      const id = hx.getImageData(0, 0, hi.width, hi.height); const d = id.data; const t = p.threshold * 2.55;
      for (let i = 0; i < d.length; i += 4) { const v = lum(d[i], d[i + 1], d[i + 2]); const k = clamp((v - t) / 40, 0, 1); d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; }
      hx.putImageData(id, 0, 0);
      const b = blurCanvas(hi, relPx(c, p.radius, 0.003, 0.04));
      const o = copyCanvas(c); const x = o.getContext('2d');
      x.globalCompositeOperation = 'screen';
      const a = p.amount / 100 * 1.6;
      x.globalAlpha = Math.min(1, a); x.drawImage(b, 0, 0);
      if (a > 1) { x.globalAlpha = a - 1; x.drawImage(b, 0, 0); }
      return keepAlpha(o, c);
    } },
  { id: 'emboss', cat: 'Stylize', label: 'Emboss', params: [P('amount', 'Height', 1, 100, 50), P('angle', 'Light angle', -180, 180, 135, '°'), PB('color', 'Keep color', false)],
    run: (c, p) => {
      const w = c.width, h = c.height;
      const src = fx2d(c).getImageData(0, 0, w, h).data;
      const L = new Float32Array(w * h);
      for (let i = 0, j = 0; i < src.length; i += 4, j++) L[j] = lum(src[i], src[i + 1], src[i + 2]);
      const dist = Math.max(1, Math.round(Math.max(w, h) / 900));
      const dx = Math.round(Math.cos(p.angle * DEG) * dist), dy = Math.round(Math.sin(p.angle * DEG) * dist);
      const k = (p.amount / 100) * 4;
      const o = fxCanvas(w, h); const ox = fx2d(o); const out = ox.createImageData(w, h); const d = out.data;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const a = L[clamp(y - dy, 0, h - 1) * w + clamp(x - dx, 0, w - 1)], b = L[clamp(y + dy, 0, h - 1) * w + clamp(x + dx, 0, w - 1)];
        const v = clamp(128 + (a - b) * k, 0, 255), q = (y * w + x) * 4;
        d[q] = d[q + 1] = d[q + 2] = v; d[q + 3] = src[q + 3];
      }
      ox.putImageData(out, 0, 0);
      if (!p.color) return o;
      const m = copyCanvas(c); const mx = m.getContext('2d');
      mx.globalCompositeOperation = 'overlay'; mx.drawImage(o, 0, 0);
      return keepAlpha(m, c);
    } },
  { id: 'sharpen', cat: 'Stylize', label: 'Sharpen', params: [P('amount', 'Amount', 0, 100, 50), P('radius', 'Radius', 1, 100, 15)],
    run: (c, p) => {
      const b = blurCanvas(c, relPx(c, p.radius, 0.0004, 0.006));
      const w = c.width, h = c.height;
      const s = fx2d(c).getImageData(0, 0, w, h); const bd = fx2d(b).getImageData(0, 0, w, h).data; const d = s.data;
      const k = p.amount / 100 * 2.2;
      for (let i = 0; i < d.length; i += 4) for (let ch = 0; ch < 3; ch++) d[i + ch] = d[i + ch] + (d[i + ch] - bd[i + ch]) * k;
      const o = fxCanvas(w, h); fx2d(o).putImageData(s, 0, 0);
      return o;
    } },
  { id: 'vhs', cat: 'Stylize', label: 'Retro VHS', params: [P('lines', 'Scanlines', 0, 100, 45), P('shift', 'Color bleed', 0, 100, 35), P('noise', 'Noise', 0, 100, 25)],
    run: (c, p, ctx) => {
      let o = FX_BY_ID.glitch.run(c, { amount: p.shift * 0.6, slices: p.noise * 0.4 }, ctx);
      o = FX_BY_ID.motion.run(o, { distance: 4 + p.shift * 0.08, angle: 0 }, ctx);
      const x = o.getContext('2d');
      const gap = Math.max(2, Math.round(Math.max(c.width, c.height) / 300));
      x.fillStyle = `rgba(10,12,30,${(p.lines / 100) * 0.45})`;
      for (let y = 0; y < c.height; y += gap * 2) x.fillRect(0, y, c.width, gap);
      if (p.noise) o = FX_BY_ID.grain.run(o, { amount: p.noise, size: 30, color: true }, ctx);
      return keepAlpha(o, c);
    } },
];
const FX_BY_ID = Object.fromEntries(FX_TYPES.map((f) => [f.id, f]));
const FX_CATS = ['Blur', 'Texture', 'Artistic', 'Stylize'];
function fxDef(type) { return FX_BY_ID[type] || null; }
function makeFX(type, over = {}) {
  const D = fxDef(type);
  const o = { id: uid('fx'), type, on: true, seed: Math.floor(Math.random() * 1e6) + 1 };
  for (const p of D.params) o[p.key] = p.def;
  return Object.assign(o, over);
}
/* Empty template frames keep their effects for later: they switch on when a photo is dropped in. */
function activeFX(L) { return Array.isArray(L.fx) && !L.placeholder ? L.fx.filter((f) => f && f.on !== false && fxDef(f.type)) : []; }
function fxCap(L) { return RENDER_EXPORT.on ? (RENDER_EXPORT.fxCap || FX_CAP.export) : L._fxDraft ? FX_CAP.draft : FX_CAP.stage; }
function keepAlphaIfAny(out, src) { return src.__alphaChecked ?? (src.__alphaChecked = hasAlphaPixels(src)) ? keepAlpha(out, src) : out; }
/* Blurs on a shape soften its outline too (on a photo they stay inside its edges). */
const SOFT_EDGE_FX = new Set(['gblur', 'motion', 'tilt']);
function runFXChain(c, list, opts = {}) {
  let cur = c;
  for (const f of list) {
    try { cur.__alphaChecked = opts.soft && SOFT_EDGE_FX.has(f.type) ? false : undefined; cur = fxDef(f.type).run(cur, f, { seed: f.seed || 7 }) || cur; }
    catch (err) { console.error('FX failed', f.type, err); }
  }
  return cur;
}

/* ---------- heavier building blocks ---------- */
function posterize(c, levels) {
  const o = copyCanvas(c); const x = fx2d(o);
  const id = x.getImageData(0, 0, o.width, o.height); const d = id.data;
  const n = Math.max(2, Math.round(levels)) - 1;
  for (let i = 0; i < d.length; i += 4) { d[i] = Math.round(d[i] / 255 * n) / n * 255; d[i + 1] = Math.round(d[i + 1] / 255 * n) / n * 255; d[i + 2] = Math.round(d[i + 2] / 255 * n) / n * 255; }
  x.putImageData(id, 0, 0);
  return o;
}
/* Map every pixel to a small palette picked from the image (flat, poster-like color) */
function paletteMap(c, k) {
  const o = copyCanvas(c); const x = fx2d(o);
  const id = x.getImageData(0, 0, o.width, o.height); const d = id.data;
  const pal = (typeof kmeansPalette === 'function' ? kmeansPalette(id, Math.max(2, Math.round(k))) : null)?.filter((q) => q.a > 0);
  if (!pal || !pal.length) return posterize(c, k);
  for (let i = 0; i < d.length; i += 4) {
    let best = 1e9, b = pal[0];
    for (const q of pal) { const dd = (d[i] - q.r) ** 2 + (d[i + 1] - q.g) ** 2 + (d[i + 2] - q.b) ** 2; if (dd < best) { best = dd; b = q; } }
    d[i] = b.r; d[i + 1] = b.g; d[i + 2] = b.b;
  }
  x.putImageData(id, 0, 0);
  return o;
}
/* Kuwahara filter with summed-area tables: flat painterly regions with crisp edges */
function kuwahara(c, r) {
  const w = c.width, h = c.height, W = w + 1;
  const src = fx2d(c).getImageData(0, 0, w, h).data;
  const SR = new Float64Array(W * (h + 1)), SG = new Float64Array(W * (h + 1)), SB = new Float64Array(W * (h + 1)), SQ = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let ar = 0, ag = 0, ab = 0, aq = 0;
    for (let x = 0; x < w; x++) {
      const q = (y * w + x) * 4, l = lum(src[q], src[q + 1], src[q + 2]);
      ar += src[q]; ag += src[q + 1]; ab += src[q + 2]; aq += l * l;
      const k = (y + 1) * W + x + 1, u = y * W + x + 1;
      SR[k] = SR[u] + ar; SG[k] = SG[u] + ag; SB[k] = SB[u] + ab; SQ[k] = SQ[u] + aq;
    }
  }
  const box = (S, x0, y0, x1, y1) => S[(y1 + 1) * W + x1 + 1] - S[y0 * W + x1 + 1] - S[(y1 + 1) * W + x0] + S[y0 * W + x0];
  const o = fxCanvas(w, h); const ox = fx2d(o); const out = ox.createImageData(w, h); const d = out.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let best = Infinity, br = 0, bg = 0, bb = 0;
    for (let qd = 0; qd < 4; qd++) {
      const x0 = qd & 1 ? x : Math.max(0, x - r), x1 = qd & 1 ? Math.min(w - 1, x + r) : x;
      const y0 = qd & 2 ? y : Math.max(0, y - r), y1 = qd & 2 ? Math.min(h - 1, y + r) : y;
      const n = (x1 - x0 + 1) * (y1 - y0 + 1);
      const mr = box(SR, x0, y0, x1, y1) / n, mg = box(SG, x0, y0, x1, y1) / n, mb = box(SB, x0, y0, x1, y1) / n;
      const ml = lum(mr, mg, mb);
      const v = box(SQ, x0, y0, x1, y1) / n - ml * ml;
      if (v < best) { best = v; br = mr; bg = mg; bb = mb; }
    }
    const q = (y * w + x) * 4;
    d[q] = br; d[q + 1] = bg; d[q + 2] = bb; d[q + 3] = src[q + 3];
  }
  ox.putImageData(out, 0, 0);
  return o;
}
function halftoneDots(x, c, S, cell, angle, valueOf, drawDot) {
  const w = c.width, h = c.height;
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const R = Math.hypot(w, h) / 2 + cell;
  const cx = w / 2, cy = h / 2;
  for (let v = -R; v <= R; v += cell) for (let u = -R; u <= R; u += cell) {
    const px = cx + u * ca - v * sa, py = cy + u * sa + v * ca;
    if (px < -cell || py < -cell || px > w + cell || py > h + cell) continue;
    const s = sampleAt(S, c, clamp(px, 0, w - 1), clamp(py, 0, h - 1));
    if (s[3] < 40) continue;
    const k = valueOf(s);
    if (k > 0.01) drawDot(px, py, k, ca, sa);
  }
}
function halftone(c, p) {
  const cell = Math.max(3, relPx(c, p.size, 0.003, 0.035));
  const S = sampleGrid(c, cell / 2);
  const o = fxCanvas(c.width, c.height);
  const x = o.getContext('2d');
  if (p.paperOn) { x.fillStyle = p.paper; x.fillRect(0, 0, o.width, o.height); }
  x.fillStyle = p.ink;
  const shape = p.shape || 'dots';
  halftoneDots(x, c, S, cell, p.angle * DEG, (s) => 1 - lum(s[0], s[1], s[2]) / 255, (px, py, k, ca, sa) => {
    if (shape === 'lines') {
      const t = cell * k;
      x.save(); x.translate(px, py); x.rotate(Math.atan2(sa, ca)); x.fillRect(-cell / 2 - 0.5, -t / 2, cell + 1, t); x.restore();
    } else if (shape === 'squares') {
      const s2 = cell * Math.sqrt(k);
      x.save(); x.translate(px, py); x.rotate(Math.atan2(sa, ca)); x.fillRect(-s2 / 2, -s2 / 2, s2, s2); x.restore();
    } else { x.beginPath(); x.arc(px, py, cell * 0.5 * Math.sqrt(k) * 1.41, 0, Math.PI * 2); x.fill(); }
  });
  return keepAlpha(o, c);
}
function colorHalftone(c, p) {
  const cell = Math.max(3, relPx(c, p.size, 0.003, 0.03));
  const S = sampleGrid(c, cell / 2);
  const o = fxCanvas(c.width, c.height);
  const x = o.getContext('2d');
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, o.width, o.height);
  x.globalCompositeOperation = 'multiply';
  const inks = [[15, '#00aeef', 0], [75, '#ec008c', 1], [0, '#fff200', 2], [45, '#231f20', 3]];
  for (const [ang, col, ch] of inks) {
    x.fillStyle = col;
    halftoneDots(x, c, S, cell, ang * DEG, (s) => {
      const r = s[0] / 255, g = s[1] / 255, b = s[2] / 255;
      const k = 1 - Math.max(r, g, b);
      if (ch === 3) return k;
      const den = 1 - k || 1;
      return [(1 - r - k) / den, (1 - g - k) / den, (1 - b - k) / den][ch];
    }, (px, py, k) => { x.beginPath(); x.arc(px, py, cell * 0.5 * Math.sqrt(k) * 1.35, 0, Math.PI * 2); x.fill(); });
  }
  return keepAlpha(o, c);
}

/* ---------- layer effects for photos: drop shadow and outer glow ---------- */
const SHADOW_DEFAULTS = { on: true, color: '#14173a', opacity: 45, blur: 30, distance: 18, angle: 60 };
const GLOW_DEFAULTS = { on: true, color: '#42fa7f', opacity: 80, size: 40 };
function framedImageCanvas(L, img) {
  if (!L.frame) return img;
  const key = (L._cacheKey || '') + '|' + L.frame + '|' + (L.framePath?.d || '') + '|' + img.width + 'x' + img.height + '|' + L.w.toFixed(1) + 'x' + L.h.toFixed(1);
  if (L._framed && L._framedKey === key) return L._framed;
  const c = L._framed && L._framed.width === img.width && L._framed.height === img.height ? L._framed : fxCanvas(img.width, img.height);
  const x = c.getContext('2d');
  x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, c.width, c.height);
  x.setTransform(img.width / L.w, 0, 0, img.height / L.h, img.width / 2, img.height / 2);
  const rule = framePath(x, L.frame, L.w, L.h, L);
  x.clip(rule || 'nonzero');
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.drawImage(img, 0, 0);
  L._framed = c; L._framedKey = key;
  return c;
}
/* Paint only the shadow of `img` (the image itself is drawn far outside the clip). */
function paintShadowOnly(ctx, img, L, { color, blur, ox = 0, oy = 0 }) {
  const m = ctx.getTransform();
  const sc = Math.hypot(m.a, m.b) || 1;
  const far = 40000 / sc;
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = blur * sc;
  ctx.shadowOffsetX = ox * sc + m.a * far;
  ctx.shadowOffsetY = oy * sc + m.b * far;
  ctx.drawImage(img, -L.w / 2 - far, -L.h / 2, L.w, L.h);
  ctx.restore();
}
function paintImageEffects(ctx, L, img) {
  const sh = L.shadow?.on ? L.shadow : null, gl = L.glow?.on ? L.glow : null;
  if (!sh && !gl) return;
  const shape = framedImageCanvas(L, img);
  if (gl) {
    const col = rgba(gl.color, clamp(gl.opacity / 100, 0, 1));
    paintShadowOnly(ctx, shape, L, { color: col, blur: gl.size });
    if (gl.opacity > 60) paintShadowOnly(ctx, shape, L, { color: col, blur: gl.size * 0.45 });
  }
  if (sh) {
    const a = sh.angle * DEG;
    paintShadowOnly(ctx, shape, L, { color: rgba(sh.color, clamp(sh.opacity / 100, 0, 1)), blur: sh.blur, ox: Math.cos(a) * sh.distance, oy: Math.sin(a) * sh.distance });
  }
}
