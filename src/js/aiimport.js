/* Oholio Design — open Illustrator (.ai) and PDF files as editable designs.
   Illustrator saves a full PDF copy of the artwork inside every .ai file (unless "Create PDF Compatible File" was
   turned off), so both open the same way. pdf.js (Mozilla, Apache 2.0) reads the file; this walks its list of
   drawing instructions for each page and rebuilds them as Oholio layers:
     · each page → an artboard the same size (1 pt = 1 px)
     · paths → vector layers (one per object or group), with their fills, strokes and gradients
     · pictures → photo layers, placed and turned like the original; clipping masks → trimmed photos with cutouts
       (never frames)
     · text → editable text layers, joined into lines and paragraphs, in the closest font this computer has
     · the PDF's layers (Illustrator layers) → named groups
   What has no Oholio equivalent comes in as close as possible: gradients with many colors and pattern fills
   become pictures inside their shape, opacity masks are left out, mesh gradients take their average color. */
'use strict';

const PDFI = { mod: null, maxPages: 40 };
async function loadPdfJs() {
  if (PDFI.mod) return PDFI.mod;
  const base = document.baseURI;
  const m = await import(new URL('vendor/pdfjs/pdf.min.mjs', base).href);
  m.GlobalWorkerOptions.workerSrc = new URL('vendor/pdfjs/pdf.worker.min.mjs', base).href;
  PDFI.mod = m;
  return m;
}
/* Where the file's bytes come from. Big files are never read whole: pdf.js asks for the parts it needs (the page
   list, then each page's drawing and pictures), straight from the file on disk. */
function pdfSourceFromBytes(bytes) { return { size: bytes.length, bytes, read: async (b, e) => bytes.subarray(b, e) }; }
function pdfSourceFromBlob(blob) { return { size: blob.size, read: async (b, e) => new Uint8Array(await blob.slice(b, e).arrayBuffer()) }; }
function pdfSourceFromPath(path, size) { return { size, path, read: async (b, e) => new Uint8Array(await window.oholiNative.readFileRange({ path, start: b, end: e })) }; }
const pdfSource = (x) => (x instanceof Uint8Array ? pdfSourceFromBytes(x) : x instanceof Blob ? pdfSourceFromBlob(x) : x);

/* 2D affine matrices [a b c d e f]; pm(m, n) applies n first, then m */
const pm = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const pap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
function pinv(m) {
  const d = m[0] * m[3] - m[1] * m[2];
  if (!d) return null;
  return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d];
}
const pscale = (m) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;

/* ---------- pieces ---------- */
/* pdf.js path data (moveTo 0, lineTo 1, curveTo 2, quadraticCurveTo 3, closePath 4) → Oholio subpaths in design space */
function pdfPathSubs(data, M, close = false) {
  const subs = [];
  let cur = null, sx = 0, sy = 0, px = 0, py = 0;
  const N = (x, y) => { const [X, Y] = pap(M, x, y); return { x: X, y: Y, ix: X, iy: Y, ox: X, oy: Y }; };
  const begin = (x, y) => { cur = { closed: false, nodes: [N(x, y)] }; subs.push(cur); sx = x; sy = y; };
  const ensure = () => { if (!cur || cur.closed) begin(px, py); };
  const shut = (s) => {
    s.closed = true;
    const n = s.nodes;
    if (n.length > 1) { const a = n[0], b = n[n.length - 1]; if (Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6) { a.ix = b.ix; a.iy = b.iy; n.pop(); } }
  };
  const d = data || [];
  for (let i = 0; i < d.length;) {
    switch (d[i++]) {
      case 0: { const x = d[i++], y = d[i++]; begin(x, y); px = x; py = y; break; }
      case 1: { const x = d[i++], y = d[i++]; ensure(); cur.nodes.push(N(x, y)); px = x; py = y; break; }
      case 2: {
        const x1 = d[i++], y1 = d[i++], x2 = d[i++], y2 = d[i++], x = d[i++], y = d[i++];
        ensure();
        const last = cur.nodes[cur.nodes.length - 1];
        [last.ox, last.oy] = pap(M, x1, y1);
        const n = N(x, y); [n.ix, n.iy] = pap(M, x2, y2);
        cur.nodes.push(n); px = x; py = y; break;
      }
      case 3: {
        const qx = d[i++], qy = d[i++], x = d[i++], y = d[i++];
        ensure();
        const last = cur.nodes[cur.nodes.length - 1];
        [last.ox, last.oy] = pap(M, px + (qx - px) * 2 / 3, py + (qy - py) * 2 / 3);
        const n = N(x, y); [n.ix, n.iy] = pap(M, x + (qx - x) * 2 / 3, y + (qy - y) * 2 / 3);
        cur.nodes.push(n); px = x; py = y; break;
      }
      case 4: if (cur && !cur.closed) shut(cur); px = sx; py = sy; break;
      default: i = d.length;
    }
  }
  if (close && cur && !cur.closed) shut(cur);
  return subs.filter((s) => s.nodes.length > 1);
}
function pdfBounds(subs) {
  if (!subs.length) return null;
  const b = subBounds(subs);
  return Number.isFinite(b.x) ? b : null;
}
const pdfRectSub = (x, y, w, h) => [{ closed: true, nodes: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([X, Y]) => ({ x: X, y: Y, ix: X, iy: Y, ox: X, oy: Y })) }];
/* an axis-aligned rectangle? (its bounds then say everything about it) */
/* A photo cut by a clipping path (`subs` in design units): trimmed to the part the clip shows — kept to whole pixels
   of a copy of just that part, with a fractional crop so the edges land exactly — and, when the clip isn't a plain
   rectangle in the photo's own frame, given the clip as its cutout. False when the clip shows none of it. */
function pdfClipPhoto(L, subs, rule) {
  const src = L.src, sw = src.width, sh = src.height;
  const px = JSON.parse(JSON.stringify(subs));
  mapNodes(px, (x, y) => { const p = docToLocal(L, x, y); return [(p.x / L.w + 0.5) * sw, (p.y / L.h + 0.5) * sh]; });
  const B = pdfBounds(px);
  if (!B) return true;
  const fx0 = Math.max(0, B.x), fy0 = Math.max(0, B.y), fx1 = Math.min(sw, B.x + B.w), fy1 = Math.min(sh, B.y + B.h);
  if (fx1 - fx0 < 0.5 || fy1 - fy0 < 0.5) return false;
  const ix0 = Math.floor(fx0), iy0 = Math.floor(fy0), ix1 = Math.ceil(fx1), iy1 = Math.ceil(fy1);
  let canvas = src, ox = 0, oy = 0;
  if ((ix1 - ix0) * (iy1 - iy0) < sw * sh * 0.98) {
    canvas = newCanvas(ix1 - ix0, iy1 - iy0);
    canvas.getContext('2d').drawImage(src, ix0, iy0, ix1 - ix0, iy1 - iy0, 0, 0, ix1 - ix0, iy1 - iy0);
    canvas.__hasAlpha = src.__hasAlpha;
    ox = ix0; oy = iy0;
  }
  // the layer moves to the part that shows (in its own turned frame)
  const lx0 = (fx0 / sw - 0.5) * L.w, lx1 = (fx1 / sw - 0.5) * L.w, ly0 = (fy0 / sh - 0.5) * L.h, ly1 = (fy1 / sh - 0.5) * L.h;
  const c = localToDoc(L, (lx0 + lx1) / 2, (ly0 + ly1) / 2);
  L.w = lx1 - lx0; L.h = ly1 - ly0; L.cx = c.x; L.cy = c.y;
  L.src = canvas;
  const cw = canvas.width, ch = canvas.height;
  const crop = { x: fx0 - ox, y: fy0 - oy, w: fx1 - fx0, h: fy1 - fy0 };
  L.crop = Math.abs(crop.x) < 0.01 && Math.abs(crop.y) < 0.01 && Math.abs(crop.w - cw) < 0.01 && Math.abs(crop.h - ch) < 0.01 ? null : crop;
  if (!pdfIsRect(px)) {
    const m = newCanvas(cw, ch), mx = m.getContext('2d');
    mx.translate(-ox, -oy);
    mx.fillStyle = '#000';
    mx.fill(new Path2D(subToD(px)), rule === 'evenodd' ? 'evenodd' : 'nonzero');
    L.mask = m;
    canvas.__hasAlpha = true;
  }
  return true;
}
function pdfIsRect(subs) {
  if (subs.length !== 1) return false;
  const n = subs[0].nodes;
  if (n.length !== 4) return false;
  const straight = n.every((p) => p.ix === p.x && p.iy === p.y && p.ox === p.x && p.oy === p.y);
  if (!straight) return false;
  const e = 0.01;
  for (let i = 0; i < 4; i++) { const a = n[i], b = n[(i + 1) % 4]; if (Math.abs(a.x - b.x) > e && Math.abs(a.y - b.y) > e) return false; }
  return true;
}

/* A path that is really a rectangle, rounded rectangle or ellipse (turned or not): { kind, cx, cy, w, h, rot, radius }
   in the path's own units, so it can come in as an Oholio shape instead of a drawn path. */
function pdfShapeOf(subs) {
  if (subs.length !== 1) return null;
  let n = subs[0].nodes.map((q) => ({ ...q }));
  if (n.length > 2) { const a = n[0], z = n[n.length - 1]; if (Math.hypot(a.x - z.x, a.y - z.y) < 0.01) { a.ix = z.ix; a.iy = z.iy; n = n.slice(0, -1); } }
  const k = n.length;
  if (k < 4) return null;
  const line = (a, b) => Math.hypot(a.ox - a.x, a.oy - a.y) < 0.01 && Math.hypot(b.ix - b.x, b.iy - b.y) < 0.01;
  const segs = n.map((a, i) => ({ a, b: n[(i + 1) % k], line: line(a, n[(i + 1) % k]) }));
  const span = Math.max(...n.map((q) => Math.abs(q.x - n[0].x)), ...n.map((q) => Math.abs(q.y - n[0].y))) || 1;
  const tol = Math.max(0.02, span * 0.002);
  const turn = (rot) => { // the turn closest to upright, with the box's width and height swapped to match
    let r = ((rot / DEG) % 360 + 360) % 360, swap = false;
    while (r > 45) { r -= 90; swap = !swap; }
    return { rot: Math.abs(r) < 0.01 ? 0 : Math.round(r * 1e4) / 1e4, swap };
  };
  const finish = (kind, cx, cy, w, h, rot, radius = 0) => {
    const t = turn(rot);
    return { kind, cx, cy, w: t.swap ? h : w, h: t.swap ? w : h, rot: t.rot, radius };
  };
  if (k === 4 && segs.every((q) => q.line)) {
    const e = segs.map((q) => [q.b.x - q.a.x, q.b.y - q.a.y]);
    const w = Math.hypot(...e[0]), h = Math.hypot(...e[1]);
    if (w < tol || h < tol) return null;
    if (Math.abs(e[0][0] * e[1][0] + e[0][1] * e[1][1]) > tol * Math.max(w, h)) return null;
    if (Math.hypot(e[0][0] + e[2][0], e[0][1] + e[2][1]) > tol || Math.hypot(e[1][0] + e[3][0], e[1][1] + e[3][1]) > tol) return null;
    const cx = n.reduce((t, q) => t + q.x, 0) / 4, cy = n.reduce((t, q) => t + q.y, 0) / 4;
    return finish('rect', cx, cy, w, h, Math.atan2(e[0][1], e[0][0]));
  }
  const KAPPA = 0.5523;
  if (k === 4 && segs.every((q) => !q.line)) {
    const cx = n.reduce((t, q) => t + q.x, 0) / 4, cy = n.reduce((t, q) => t + q.y, 0) / 4;
    if (Math.hypot((n[0].x + n[2].x) / 2 - cx, (n[0].y + n[2].y) / 2 - cy) > tol || Math.hypot((n[1].x + n[3].x) / 2 - cx, (n[1].y + n[3].y) / 2 - cy) > tol) return null;
    const A = [n[0].x - cx, n[0].y - cy], B = [n[1].x - cx, n[1].y - cy];
    const a = Math.hypot(...A), b = Math.hypot(...B);
    if (a < tol || b < tol || Math.abs(A[0] * B[0] + A[1] * B[1]) > tol * Math.max(a, b)) return null;
    // each handle runs along the next axis, about 0.55 of its length (how ellipses are drawn with curves)
    for (let i = 0; i < 4; i++) {
      const p = n[i], q = n[(i + 1) % 4], rp = i % 2 ? b : a, rq = i % 2 ? a : b;
      const ho = Math.hypot(p.ox - p.x, p.oy - p.y) / rq, hi = Math.hypot(q.ix - q.x, q.iy - q.y) / rp;
      if (Math.abs(ho - KAPPA) > 0.03 || Math.abs(hi - KAPPA) > 0.03) return null;
    }
    return finish('ellipse', cx, cy, 2 * a, 2 * b, Math.atan2(A[1], A[0]));
  }
  if (k === 8) {
    // four straight sides joined by four matching rounded corners
    const st = segs.map((q) => q.line);
    const off = st[0] ? 0 : 1;
    for (let i = 0; i < 8; i++) if (st[(i + off) % 8] !== (i % 2 === 0)) return null;
    const side = (i) => segs[(off + 2 * i) % 8];
    const d0 = [side(0).b.x - side(0).a.x, side(0).b.y - side(0).a.y], L0 = Math.hypot(...d0);
    if (L0 < tol) return null;
    const rot = Math.atan2(d0[1], d0[0]), c = Math.cos(-rot), sn = Math.sin(-rot);
    const loc = n.map((q) => [q.x * c - q.y * sn, q.x * sn + q.y * c]);
    const xs = loc.map((q) => q[0]), ys = loc.map((q) => q[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const w = x1 - x0, h = y1 - y0;
    const lens = [0, 1, 2, 3].map((i) => Math.hypot(side(i).b.x - side(i).a.x, side(i).b.y - side(i).a.y));
    const r1 = (w - lens[0]) / 2, r2 = (h - lens[1]) / 2;
    if (!(r1 > tol) || Math.abs(r1 - r2) > tol * 4 || Math.abs(lens[0] - lens[2]) > tol * 2 || Math.abs(lens[1] - lens[3]) > tol * 2) return null;
    // every point sits on the box's edge
    for (const [X, Y] of loc) if (Math.min(Math.abs(X - x0), Math.abs(X - x1), Math.abs(Y - y0), Math.abs(Y - y1)) > tol * 2) return null;
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, ci = Math.cos(rot), si = Math.sin(rot);
    return finish('rect', mx * ci - my * si, mx * si + my * ci, w, h, rot, (r1 + r2) / 2);
  }
  return null;
}

/* pictures */
/* A picture as a canvas, no bigger than `maxSide` pixels across (big print files hold photos far larger than the
   design shows them; keeping every one at full size is what runs a window out of memory). */
function pdfImageCanvas(img, maxSide = Infinity) {
  if (!img || !img.width || !img.height) return null;
  const k = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k));
  if (img.bitmap) {
    const c = newCanvas(w, h), x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(img.bitmap, 0, 0, w, h);
    pdfFlush(x);
    try { img.bitmap.close(); } catch (_) { /* already freed */ }
    return c;
  }
  const full = pdfImageCanvasRaw(img);
  if (!full || k >= 1) return full;
  const c = newCanvas(w, h), x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(full, 0, 0, w, h);
  pdfFlush(x);
  full.width = full.height = 1;
  return c;
}
/* Canvas drawing is recorded and done later, and the recording keeps the full-size original alive. Reading one
   pixel back makes it draw now, so the original can be freed (with big print files, that's gigabytes). */
function pdfFlush(x) { try { x.getImageData(0, 0, 1, 1); } catch (_) { /* nothing to flush */ } }
function pdfImageCanvasRaw(img) {
  const c = newCanvas(img.width, img.height), x = c.getContext('2d');
  if (!img.data) return null;
  const id = x.createImageData(img.width, img.height), d = id.data, s = img.data, n = img.width * img.height;
  if (img.kind === 3) d.set(s.subarray(0, n * 4));
  else if (img.kind === 2) for (let i = 0, j = 0; i < n; i++, j += 3) { d[i * 4] = s[j]; d[i * 4 + 1] = s[j + 1]; d[i * 4 + 2] = s[j + 2]; d[i * 4 + 3] = 255; }
  else {
    const rb = (img.width + 7) >> 3;
    for (let y = 0; y < img.height; y++) for (let X = 0; X < img.width; X++) {
      const v = (s[y * rb + (X >> 3)] >> (7 - (X & 7))) & 1 ? 255 : 0, k = (y * img.width + X) * 4;
      d[k] = d[k + 1] = d[k + 2] = v; d[k + 3] = 255;
    }
  }
  x.putImageData(id, 0, 0);
  return c;
}
/* a stencil mask (a one-color picture): painted where the mask is 0, in the current fill color */
function pdfMaskCanvas(img, color, maxSide = Infinity) {
  if (!img || !img.width || !img.height) return null;
  const k = Math.min(1, maxSide / Math.max(img.width, img.height));
  if (img.bitmap && k < 1) {
    const c = newCanvas(Math.max(1, Math.round(img.width * k)), Math.max(1, Math.round(img.height * k))), x = c.getContext('2d');
    x.drawImage(img.bitmap, 0, 0, c.width, c.height);
    x.globalCompositeOperation = 'source-in'; x.fillStyle = color || '#000000'; x.fillRect(0, 0, c.width, c.height);
    pdfFlush(x);
    return c;
  }
  const c = newCanvas(img.width, img.height), x = c.getContext('2d');
  if (img.bitmap) x.drawImage(img.bitmap, 0, 0);
  else if (img.data) {
    const id = x.createImageData(img.width, img.height), d = id.data, s = img.data, rb = (img.width + 7) >> 3;
    for (let y = 0; y < img.height; y++) for (let X = 0; X < img.width; X++) d[(y * img.width + X) * 4 + 3] = (s[y * rb + (X >> 3)] >> (7 - (X & 7))) & 1 ? 0 : 255;
    x.putImageData(id, 0, 0);
  } else return null;
  x.globalCompositeOperation = 'source-in'; x.fillStyle = color || '#000000'; x.fillRect(0, 0, c.width, c.height);
  return c;
}

/* gradients: pdf.js gives sampled color stops ([t, '#rrggbb' | 'transparent']) and the shading's geometry */
function pdfRGBA(s) {
  if (!s || s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  const c = hexToRgb(s); return { r: c.r, g: c.g, b: c.b, a: 1 };
}
function pdfStopAt(stops, t) {
  if (!stops?.length) return { r: 0, g: 0, b: 0, a: 1 };
  if (t <= stops[0][0]) return pdfRGBA(stops[0][1]);
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [t0, c0] = stops[i - 1], [t1, c1] = stops[i];
      const u = t1 > t0 ? (t - t0) / (t1 - t0) : 1, A = pdfRGBA(c0), B = pdfRGBA(c1);
      // a see-through stop takes its neighbor's color, so fading to clear doesn't pass through black
      const ca = A.a ? A : B, cb = B.a ? B : A;
      return { r: ca.r + (cb.r - ca.r) * u, g: ca.g + (cb.g - ca.g) * u, b: ca.b + (cb.b - ca.b) * u, a: A.a + (B.a - A.a) * u };
    }
  }
  return pdfRGBA(stops[stops.length - 1][1]);
}
/* where on the gradient (0–1) a point in the shading's own space falls */
function pdfShadeT(ir, x, y) {
  const [x0, y0] = ir[4], [x1, y1] = ir[5];
  if (ir[1] === 'axial') {
    const dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy || 1;
    return clamp(((x - x0) * dx + (y - y0) * dy) / L2, 0, 1);
  }
  const r0 = ir[6] || 0, r1 = ir[7] || 0;
  const cdx = x1 - x0, cdy = y1 - y0, dr = r1 - r0, pdx = x - x0, pdy = y - y0;
  const a = cdx * cdx + cdy * cdy - dr * dr, b = pdx * cdx + pdy * cdy + r0 * dr, c = pdx * pdx + pdy * pdy - r0 * r0;
  let t;
  if (Math.abs(a) < 1e-9) t = b ? c / (2 * b) : 0;
  else {
    const disc = b * b - a * c;
    if (disc < 0) return 1;
    const s = Math.sqrt(disc), t1 = (b + s) / a, t2 = (b - s) / a;
    t = r0 + Math.max(t1, t2) * dr >= 0 ? Math.max(t1, t2) : Math.min(t1, t2);
  }
  return clamp(t, 0, 1);
}
/* the color at a design point, with an optional soft mask (a gray gradient with the same shape) for alpha */
function pdfGradColor(G, x, y) {
  const [px, py] = pap(G.inv, x, y);
  const t = pdfShadeT(G.ir, px, py), c = pdfStopAt(G.ir[3], t);
  if (G.mask) { const m = pdfStopAt(G.mask[3], t); c.a *= m.r / 255; }
  return c;
}
const pdfHex = (c) => (c.a < 0.02 ? 'transparent' : rgbToHex(Math.round(c.r), Math.round(c.g), Math.round(c.b)));
function pdfGradAverage(G, box) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) { const c = pdfGradColor(G, box.x + box.w * i / 4, box.y + box.h * j / 4); if (c.a > 0.02) { r += c.r; g += c.g; b += c.b; n++; } }
  return n ? rgbToHex(Math.round(r / n), Math.round(g / n), Math.round(b / n)) : '#888888';
}
/* the average color of a picture's visible pixels */
function pdfCanvasAverage(c) {
  try {
    const k = Math.max(1, Math.round(Math.max(c.width, c.height) / 64)), w = Math.max(1, Math.round(c.width / k)), h = Math.max(1, Math.round(c.height / k));
    const t = newCanvas(w, h), x = t.getContext('2d', { willReadFrequently: true });
    x.drawImage(c, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data;
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
    return n ? rgbToHex(Math.round(r / n), Math.round(g / n), Math.round(b / n)) : '#888888';
  } catch (_) { return '#888888'; }
}
/* An Oholio gradient that looks the same over `box`: the colors along it, sampled and kept to the fewest stops that
   stay within a shade of the original (so Illustrator's stops, meeting points and see-through stops all carry over).
   Linear gradients run at the original's angle; radial ones keep their center and size. */
function pdfFitGradient(G, box) {
  const c = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
  let fill, sample;
  if (G.ir[1] === 'axial') {
    // the direction colors change in, on the page
    const [p0x, p0y] = G.ir[4], [p1x, p1y] = G.ir[5];
    // gradient of t in design space (isolines are perpendicular to it even when the shading is stretched)
    const L2 = (p1x - p0x) ** 2 + (p1y - p0y) ** 2 || 1, iv = G.inv;
    const gx = ((p1x - p0x) * iv[0] + (p1y - p0y) * iv[1]) / L2, gy = ((p1x - p0x) * iv[2] + (p1y - p0y) * iv[3]) / L2;
    const gl = Math.hypot(gx, gy);
    if (!gl || !Number.isFinite(gl)) return null;
    const vx = gx / gl, vy = gy / gl;
    const angle = Math.atan2(vx, -vy) / DEG;
    const len = Math.abs((box.w / 2) * vx) + Math.abs((box.h / 2) * vy) || 1;
    sample = (u) => pdfGradColor(G, c.x + vx * len * (2 * u - 1), c.y + vy * len * (2 * u - 1));
    fill = { type: 'linear', angle: Math.round(((angle % 360) + 360) % 360 * 10) / 10 };
  } else {
    // radial: from the center of the outer circle out to its edge
    const [x1, y1] = pap(G.M, G.ir[5][0], G.ir[5][1]);
    const r0 = G.ir[6] || 0, r1 = G.ir[7] || 0;
    const sx = Math.hypot(G.M[0], G.M[1]), sy = Math.hypot(G.M[2], G.M[3]);
    const R = r1 * Math.sqrt(sx * sy);
    if (!(R > 0) || !(box.w > 0) || !(box.h > 0)) return null;
    fill = { type: 'radial', angle: 90, center: [Math.round((x1 - box.x) / box.w * 1e4) / 1e4, Math.round((y1 - box.y) / box.h * 1e4) / 1e4], radius: Math.round(R / (Math.max(box.w, box.h) / 2) * 1e4) / 1e4 };
    if (Math.abs(sx - sy) / Math.max(sx, sy) > 0.08) fill._oval = true;
    sample = (u) => {
      const t = clamp((u * r1 - r0) / ((r1 - r0) || 1), 0, 1), k = pdfStopAt(G.ir[3], t);
      if (G.mask) k.a *= pdfStopAt(G.mask[3], t).r / 255;
      return k;
    };
  }
  const N = 256;
  const pts = Array.from({ length: N + 1 }, (_, i) => { const k = sample(i / N); return { u: i / N, r: k.r, g: k.g, b: k.b, a: clamp(k.a, 0, 1) * 255 }; });
  const off = (p, A, B) => {
    const t = (p.u - A.u) / ((B.u - A.u) || 1), w = Math.max(p.a, 1) / 255;
    const d = (k) => Math.abs(A[k] + (B[k] - A[k]) * t - p[k]);
    return Math.max(d('r') * w, d('g') * w, d('b') * w, d('a'));
  };
  const simplify = (tol) => {
    const keep = new Set([0, N]);
    const rdp = (i, j) => {
      let worst = -1, at = -1;
      for (let k = i + 1; k < j; k++) { const e = off(pts[k], pts[i], pts[j]); if (e > worst) { worst = e; at = k; } }
      if (worst > tol) { keep.add(at); rdp(i, at); rdp(at, j); }
    };
    rdp(0, N);
    return [...keep].sort((x, y) => x - y);
  };
  let idx = simplify(2.5);
  if (idx.length > 10) idx = simplify(4.5);
  const stops = idx.map((i) => { const p = pts[i]; return { at: Math.round(p.u * 1e4) / 1e4, color: rgbToHex(Math.round(p.r), Math.round(p.g), Math.round(p.b)), alpha: Math.round(p.a / 255 * 1000) / 1000 }; });
  const ends = (q) => (q.alpha < 0.02 ? 'transparent' : q.color);
  fill.color = ends(stops[0]); fill.color2 = ends(stops[stops.length - 1]);
  // two solid colors, end to end: a plain Oholio gradient
  if (!(stops.length === 2 && stops.every((q) => q.alpha >= 0.999))) fill.stops = stops;
  return fill;
}
/* the gradient drawn into a picture covering `box` (design units) */
function pdfGradCanvas(G, box, k) {
  const w = Math.max(1, Math.round(box.w * k)), h = Math.max(1, Math.round(box.h * k));
  const c = newCanvas(w, h), x = c.getContext('2d');
  x.setTransform(k, 0, 0, k, -box.x * k, -box.y * k);
  x.transform(...G.M);
  const ir = G.ir;
  const g = ir[1] === 'axial' ? x.createLinearGradient(ir[4][0], ir[4][1], ir[5][0], ir[5][1]) : x.createRadialGradient(ir[4][0], ir[4][1], ir[6] || 0, ir[5][0], ir[5][1], ir[7] || 0);
  const ts = new Set(ir[3].map((s) => s[0]));
  if (G.mask) G.mask[3].forEach((s) => ts.add(s[0]));
  for (const t of [...ts].sort((a, b) => a - b)) {
    const col = pdfStopAt(ir[3], t);
    if (G.mask) col.a *= pdfStopAt(G.mask[3], t).r / 255;
    g.addColorStop(clamp(t, 0, 1), `rgba(${Math.round(col.r)},${Math.round(col.g)},${Math.round(col.b)},${col.a})`);
  }
  x.fillStyle = g;
  const inv = pinv(pm([k, 0, 0, k, -box.x * k, -box.y * k], G.M));
  if (inv) {
    // fill exactly the picture's area, in the shading's own space
    const pts = [[0, 0], [w, 0], [w, h], [0, h]].map(([X, Y]) => pap(inv, X, Y));
    x.beginPath(); pts.forEach(([X, Y], i) => (i ? x.lineTo(X, Y) : x.moveTo(X, Y))); x.closePath(); x.fill();
  }
  return c;
}

/* ---------- fonts: the PDF's font → the closest one this computer has ---------- */
const PDF_FONT_ALIASES = {
  arial: ['Arial', 'Helvetica', 'Inter'], helvetica: ['Helvetica', 'Arial', 'Inter'], helveticaneue: ['Helvetica Neue', 'Helvetica', 'Arial', 'Inter'],
  timesnewroman: ['Times New Roman', 'Times', 'Lora'], times: ['Times', 'Times New Roman', 'Lora'], timesroman: ['Times', 'Times New Roman', 'Lora'],
  myriad: ['Myriad Pro', 'Inter'], myriadpro: ['Myriad Pro', 'Inter'], minion: ['Minion Pro', 'Lora'], minionpro: ['Minion Pro', 'Lora'],
  courier: ['Courier', 'Courier New', 'Space Mono'], couriernew: ['Courier New', 'Courier', 'Space Mono'], georgia: ['Georgia', 'Lora'],
  verdana: ['Verdana', 'Inter'], tahoma: ['Tahoma', 'Inter'], futura: ['Futura', 'Montserrat'], gillsans: ['Gill Sans', 'Lato'],
  calibri: ['Calibri', 'Lato'], cambria: ['Cambria', 'Merriweather'], garamond: ['Garamond', 'EB Garamond', 'Lora'], impact: ['Impact', 'Anton'],
  symbol: ['Symbol', 'Inter'], zapfdingbats: ['Zapf Dingbats', 'Inter'],
};
function pdfFontChoice(f) {
  const raw = String(f?.name || '').replace(/^[A-Z]{6}\+/, '').trim();
  const cut = raw.search(/[-,]/);
  let fam = cut > 0 ? raw.slice(0, cut) : raw, style = cut > 0 ? raw.slice(cut + 1) : '';
  // style words glued to the family (ArialBold, Arial-BoldMT, TimesNewRomanPSMT)
  const glued = fam.match(/^(.*?)(Thin|ExtraLight|UltraLight|Light|Regular|Book|Roman|Medium|SemiBold|DemiBold|ExtraBold|UltraBold|Bold|Heavy|Black|Italic|Oblique)+$/);
  if (glued && glued[1].length > 2) { style = fam.slice(glued[1].length) + style; fam = glued[1]; }
  fam = fam.replace(/(PSMT|PS|MT|Std|LT|OT)$/, '');
  const words = fam.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/_/g, ' ').trim() || 'Inter';
  let weight = styleToWeight(style);
  if (!style || weight === 400) { if (f?.black) weight = 900; else if (f?.bold) weight = Math.max(weight, 700); }
  const italic = /italic|oblique/i.test(style) || !!f?.italic;
  const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
  const pool = [...BUNDLED_FONTS.map((b) => b.name), ...Fonts.extra.map((e) => e.name), ...Fonts.local.keys()];
  const has = (n) => pool.find((p) => norm(p) === norm(n));
  let font = has(words) || has(fam) || (has(words.replace(/ Pro$| Std$| Display$| Text$/, '')));
  let exact = !!font;
  if (!font) for (const n of PDF_FONT_ALIASES[norm(words)] || PDF_FONT_ALIASES[norm(fam)] || []) { const m = has(n); if (m) { font = m; break; } }
  if (!font) font = f?.isMonospace ? 'Space Mono' : f?.isSerifFont ? 'Lora' : 'Inter';
  const w = cssWeightPick(fontInfo(font).weights || [400, 700], weight);
  return { font, weight: w ?? 400, italic, exact, from: words };
}

/* ---------- one page: walk the drawing instructions ---------- */
async function pdfPageItems(pdfjs, page, oc, notes, shared = new Map()) {
  const OPS = pdfjs.OPS;
  const vp = page.getViewport({ scale: 1 });
  const D = vp.transform;                       // PDF space → the page as the design sees it (y down, origin top-left)
  const ol = await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE });
  const fn = ol.fnArray, args = ol.argsArray;
  // everything the page draws with (pictures, gradients, fonts) has to arrive from the reader first
  const objs = new Map();
  const want = new Set();
  for (let i = 0; i < fn.length; i++) {
    const a = args[i];
    if (fn[i] === OPS.dependency || fn[i] === OPS.setFont || fn[i] === OPS.paintImageXObject || fn[i] === OPS.shadingFill || fn[i] === OPS.paintImageXObjectRepeat) { if (typeof a?.[0] === 'string') want.add(a[0]); }
    else if ((fn[i] === OPS.setFillColorN || fn[i] === OPS.setStrokeColorN) && a?.[0] !== 'TilingPattern' && typeof a?.[1] === 'string') want.add(a[1]);
    else if (fn[i] === OPS.paintImageMaskXObject && typeof a?.[0]?.data === 'string') want.add(a[0].data);
    else if (fn[i] === OPS.setGState) for (const [k, v] of a?.[0] || []) if (k === 'Font' && typeof v?.[0] === 'string') want.add(v[0]);
  }
  const fetchObj = (id) => new Promise((res) => {
    const store = id.startsWith('g_') ? page.commonObjs : page.objs;
    let done = false;
    const end = (v) => { if (!done) { done = true; clearTimeout(t); res(v); } };
    const t = setTimeout(() => end(null), 10000);
    try { store.get(id, (d) => end(d), () => end(null)); } catch (_) { end(null); }
  });
  await Promise.all([...want].map(async (id) => objs.set(id, await fetchObj(id))));

  const items = [];
  const page0 = { x: 0, y: 0, w: vp.width, h: vp.height };
  let st = {
    ctm: D, base: D, fill: '#000000', fillPat: null, stroke: '#000000', strokePat: null, lw: 1, cap: 0, join: 0, dash: null,
    fa: 1, sa: 1, bm: 'source-over', clips: [], smask: null, group: 0, gAlpha: 1, gBlend: null,
    font: null, size: 0, cs: 0, ws: 0, hs: 1, lead: 0, rise: 0, tr: 0, tm: [1, 0, 0, 1, 0, 0], x: 0, y: 0, lineX: 0, lineY: 0, pendingClip: null,
  };
  const stack = [];
  let depth = 0, blockSeq = 0, groupSeq = 0;
  const blocks = [0];
  const mc = [], groups = [];
  let mask = null, pendingMask = null;
  const visible = () => mc.every((m) => m.visible !== false);
  const ocName = () => { for (let i = mc.length - 1; i >= 0; i--) if (mc[i].oc) return mc[i].oc; return null; };
  const save = () => { stack.push(st); st = { ...st }; depth++; blocks[depth] = ++blockSeq; };
  const restore = () => { if (stack.length) st = stack.pop(); depth = Math.max(0, depth - 1); };
  const emit = (it) => {
    if (mask) { mask.items.push(it); return; }
    if (!visible()) return;
    it.oc = ocName(); it.key = blocks.slice(1, depth + 1); it.clips = st.clips; it.group = st.group;
    it.alpha = clamp((it.alpha ?? 1) * st.gAlpha, 0, 1); it.blend = st.bm !== 'source-over' ? st.bm : st.gBlend || 'source-over';
    it.smask = st.smask; it.z = items.length;
    items.push(it);
  };
  const patOf = (a) => {
    if (a[0] === 'TilingPattern') { notes.add('pattern fills (as a flat color)'); return { tiling: true, color: typeof a[1] === 'string' ? a[1] : null }; }
    const ir = objs.get(a[1]);
    if (!ir) return null;
    return { ir, M: a[2] ? pm(st.base, a[2]) : st.base };
  };
  const fillSpec = () => {
    if (st.fillPat) {
      const p = st.fillPat;
      if (p.tiling) return { kind: 'solid', color: p.color || '#888888' };
      if (p.ir?.[0] === 'RadialAxial') return { kind: 'grad', ir: p.ir, M: p.M };
      if (p.ir?.[0] === 'Mesh') { notes.add('mesh gradients (as their average color)'); return { kind: 'solid', color: pdfMeshAverage(p.ir) }; }
      return { kind: 'solid', color: '#888888' };
    }
    return st.fill === 'transparent' ? null : { kind: 'solid', color: st.fill };
  };
  const strokeColor = () => {
    if (st.strokePat) { const p = st.strokePat; if (p.ir?.[0] === 'RadialAxial') { const s = p.ir[3]; return s.length ? s[Math.floor(s.length / 2)][1] : '#000000'; } return p.color || '#888888'; }
    return st.stroke === 'transparent' ? null : st.stroke;
  };
  const FILL_RULE = { [OPS.fill]: 'nonzero', [OPS.eoFill]: 'evenodd', [OPS.fillStroke]: 'nonzero', [OPS.eoFillStroke]: 'evenodd', [OPS.closeFillStroke]: 'nonzero', [OPS.closeEOFillStroke]: 'evenodd', [OPS.rawFillPath]: 'nonzero' };
  const STROKES = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const CLOSES = new Set([OPS.closeStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const pushClip = (subs, rule) => { if (subs.length) st.clips = st.clips.concat([{ subs, rule }]); };
  const emitImage = (canvas, alpha) => { if (canvas) emit({ kind: 'image', canvas, M: st.ctm, alpha }); };
  // a picture needs about 4 pixels per point of the size it's shown at (sharp in print at 3–4×), up to 8,192
  const needSide = () => clamp(Math.ceil(4 * Math.max(Math.hypot(st.ctm[0], st.ctm[1]), Math.hypot(st.ctm[2], st.ctm[3]))), 1536, 8192);
  const imgCache = new Map();
  const imageFor = (id) => {
    if (imgCache.has(id)) return imgCache.get(id);
    const img = objs.get(id);
    // the same picture on several pages (the file says which object it is) is kept once
    const key = img?.ref ? 'ref:' + img.ref : null;
    let c = key ? shared.get(key) : null;
    if (c) { try { img.bitmap?.close(); } catch (_) { /* freed */ } }
    else { c = pdfImageCanvas(img, needSide()); if (key && c) shared.set(key, c); }
    imgCache.set(id, c);
    objs.delete(id);
    return c;
  };
  const moveText = (x, y) => { st.x = st.lineX += x; st.y = st.lineY += y; };
  const showText = (glyphs) => {
    const f = st.font;
    if (!f || !st.size || !Array.isArray(glyphs)) return;
    const fm0 = (f.fontMatrix || [0.001])[0], was = st.size * fm0, hs = st.hs;
    const pieces = [];
    let x = 0, cur = null;
    for (const g of glyphs) {
      if (typeof g === 'number') {
        const dx = -g * st.size / 1000;
        if (cur && dx > st.size * 2.5) { pieces.push(cur); cur = null; }
        else if (cur && dx > st.size * 0.18 && !cur.str.endsWith(' ')) cur.str += ' ';
        x += dx;
        continue;
      }
      if (!g) continue;
      const w = (g.width || 0) * was + (g.isSpace ? st.ws : 0) + st.cs;
      const u = g.unicode || '';
      if (!cur && !u.trim()) { x += w; continue; }
      if (!cur) cur = { str: '', x0: x };
      cur.str += u;
      x += w;
      if (u.trim()) cur.x1 = x - st.cs;
    }
    if (cur && cur.str.trim()) pieces.push(cur);
    const mode = st.tr & 3;
    if (mode !== 3) {
      const T = pm(st.ctm, st.tm);
      const size = st.size * Math.hypot(T[2], T[3]);
      const F = fillSpec(), color = F?.kind === 'grad' ? pdfStopAt(F.ir[3], 0.5) : null;
      for (const p of pieces) {
        const s = p.str.replace(/\s+$/, '');
        const [ax, ay] = pap(T, st.x + p.x0 * hs, st.y + st.rise), [bx, by] = pap(T, st.x + (p.x1 ?? p.x0) * hs, st.y + st.rise);
        emit({
          kind: 'text', str: s, x: ax, y: ay, x1: bx, y1: by, size, angle: Math.atan2(T[1], T[0]), mirror: (T[0] * T[3] - T[1] * T[2]) > 0,
          font: f, color: mode === 1 ? strokeColor() : (color ? pdfHex(color) : F?.color || '#000000'), outline: mode === 2 ? strokeColor() : null, hollow: mode === 1,
          lw: st.lw * pscale(st.ctm) / (mode === 2 ? 2 : 1), track: st.size ? st.cs / st.size * 1000 : 0, alpha: mode === 1 ? st.sa : st.fa,
        });
      }
    }
    st.x += x * hs;
  };

  for (let i = 0; i < fn.length; i++) {
    const a = args[i] || [];
    try {
      switch (fn[i]) {
        case OPS.save: save(); break;
        case OPS.restore: restore(); break;
        case OPS.transform: st.ctm = pm(st.ctm, a); break;
        case OPS.setLineWidth: st.lw = a[0]; break;
        case OPS.setLineCap: st.cap = a[0]; break;
        case OPS.setLineJoin: st.join = a[0]; break;
        case OPS.setDash: st.dash = a[0]?.length ? a[0] : null; break;
        case OPS.setGState:
          for (const [k, v] of a[0] || []) {
            if (k === 'LW') st.lw = v; else if (k === 'LC') st.cap = v; else if (k === 'LJ') st.join = v;
            else if (k === 'D') st.dash = v?.[0]?.length ? v[0] : null;
            else if (k === 'CA') st.sa = v; else if (k === 'ca') st.fa = v;
            else if (k === 'BM') st.bm = v || 'source-over';
            else if (k === 'SMask') { st.smask = v ? pendingMask : null; pendingMask = null; }
            else if (k === 'Font') { st.font = objs.get(v[0]) || null; st.size = Math.abs(v[1]); }
          }
          break;
        case OPS.setFillRGBColor: st.fill = a[0]; st.fillPat = null; break;
        case OPS.setFillTransparent: st.fill = 'transparent'; st.fillPat = null; break;
        case OPS.setStrokeRGBColor: st.stroke = a[0]; st.strokePat = null; break;
        case OPS.setStrokeTransparent: st.stroke = 'transparent'; st.strokePat = null; break;
        case OPS.setFillColorN: st.fillPat = patOf(a); break;
        case OPS.setStrokeColorN: st.strokePat = patOf(a); break;
        case OPS.clip: st.pendingClip = 'nonzero'; break;
        case OPS.eoClip: st.pendingClip = 'evenodd'; break;
        case OPS.constructPath: {
          const op = a[0], subs = pdfPathSubs(a[1]?.[0], st.ctm, CLOSES.has(op));
          const rule = FILL_RULE[op], doStroke = STROKES.has(op);
          if ((rule || doStroke) && subs.length) {
            const F = rule ? fillSpec() : null, S = doStroke ? strokeColor() : null;
            if (F || S) emit({
              kind: 'path', subs, rule: rule || 'nonzero', fill: F, stroke: S, lw: st.lw * pscale(st.ctm) || 1,
              cap: ['butt', 'round', 'square'][st.cap] || 'butt', join: ['miter', 'round', 'bevel'][st.join] || 'miter', dash: st.dash && st.lw ? Math.max(0.5, st.dash[0] / st.lw) : 0,
              alpha: F ? st.fa : st.sa,
            });
          }
          if (st.pendingClip) { pushClip(subs, st.pendingClip); st.pendingClip = null; }
          break;
        }
        case OPS.shadingFill: {
          const ir = objs.get(a[0]);
          if (!ir) break;
          const last = st.clips[st.clips.length - 1];
          const subs = last ? last.subs : pdfRectSub(0, 0, page0.w, page0.h), clips = last ? st.clips.slice(0, -1) : st.clips;
          const F = ir[0] === 'RadialAxial' ? { kind: 'grad', ir, M: st.ctm } : { kind: 'solid', color: pdfMeshAverage(ir) };
          if (ir[0] === 'Mesh') notes.add('mesh gradients (as their average color)');
          const keep = st.clips; st.clips = clips;
          emit({ kind: 'path', subs, rule: last ? last.rule : 'nonzero', fill: F, stroke: null, lw: 0, alpha: st.fa, shading: true });
          st.clips = keep;
          break;
        }
        case OPS.beginText: st.tm = [1, 0, 0, 1, 0, 0]; st.x = st.y = st.lineX = st.lineY = 0; break;
        case OPS.setCharSpacing: st.cs = a[0]; break;
        case OPS.setWordSpacing: st.ws = a[0]; break;
        case OPS.setHScale: st.hs = a[0] / 100; break;
        case OPS.setLeading: st.lead = -a[0]; break;
        case OPS.setFont: st.font = objs.get(a[0]) || null; st.size = Math.abs(a[1]); break;
        case OPS.setTextRenderingMode: st.tr = a[0]; break;
        case OPS.setTextRise: st.rise = a[0]; break;
        case OPS.moveText: moveText(a[0], a[1]); break;
        case OPS.setLeadingMoveText: st.lead = a[1]; moveText(a[0], a[1]); break;
        case OPS.setTextMatrix: st.tm = a[0]?.length === 6 ? Array.from(a[0]) : Array.from(a); st.x = st.y = st.lineX = st.lineY = 0; break;
        case OPS.nextLine: moveText(0, st.lead); break;
        case OPS.showText: showText(a[0]); break;
        case OPS.paintFormXObjectBegin:
          save();
          if (a[0]) st.ctm = pm(st.ctm, a[0]);
          st.base = st.ctm;
          if (a[1]) { const [x0, y0, x1, y1] = a[1]; pushClip(pdfPathSubs([0, x0, y0, 1, x1, y0, 1, x1, y1, 1, x0, y1, 4], st.ctm), 'nonzero'); }
          break;
        case OPS.paintFormXObjectEnd: restore(); break;
        case OPS.beginGroup: {
          const g = a[0] || {};
          save();
          groups.push(!!g.smask);
          if (g.smask) mask = { items: [], parent: mask };
          else { st.group = ++groupSeq; st.gAlpha *= st.fa; if (st.bm !== 'source-over') st.gBlend = st.bm; st.fa = 1; st.sa = 1; st.bm = 'source-over'; }
          break;
        }
        case OPS.endGroup: {
          const wasMask = groups.pop();
          if (wasMask && mask) { pendingMask = mask.items; mask = mask.parent; }
          restore();
          break;
        }
        case OPS.beginMarkedContent: mc.push({}); break;
        case OPS.beginMarkedContentProps:
          if (a[0] === 'OC' && a[1]) {
            let name = null, vis = true;
            try { vis = oc ? oc.isVisible(a[1]) : true; } catch (_) { /* visible */ }
            try { if (a[1].type === 'OCG' && oc) name = String(oc.getGroup(a[1].id)?.name || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 80) || null; } catch (_) { /* unnamed */ }
            mc.push({ visible: vis, oc: name });
          } else mc.push({});
          break;
        case OPS.endMarkedContent: mc.pop(); break;
        case OPS.paintImageXObject: emitImage(imageFor(a[0]), st.fa); break;
        case OPS.paintInlineImageXObject: emitImage(pdfImageCanvas(a[0], needSide()), st.fa); break;
        case OPS.paintImageXObjectRepeat: {
          const img = imageFor(a[0]);
          const pos = a[3] || [];
          for (let k = 0; k + 1 < pos.length; k += 2) { save(); st.ctm = pm(st.ctm, [a[1], 0, 0, a[2], pos[k], pos[k + 1]]); emitImage(img, st.fa); restore(); }
          break;
        }
        case OPS.paintImageMaskXObject: {
          const m = a[0] && typeof a[0].data === 'string' ? objs.get(a[0].data) : a[0];
          const F = fillSpec();
          emitImage(pdfMaskCanvas(m, F?.kind === 'grad' ? pdfHex(pdfStopAt(F.ir[3], 0.5)) : F?.color, needSide()), st.fa);
          break;
        }
        case OPS.paintImageMaskXObjectGroup:
          for (const m of a[0] || []) { save(); if (m.transform) st.ctm = pm(st.ctm, m.transform); const F = fillSpec(); emitImage(pdfMaskCanvas(m, F?.color), st.fa); restore(); }
          break;
        case OPS.paintSolidColorImageMask: { const F = fillSpec(); if (F) emit({ kind: 'path', subs: pdfPathSubs([0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 4], st.ctm), rule: 'nonzero', fill: F, stroke: null, lw: 0, alpha: st.fa }); break; }
        default: break;
      }
    } catch (err) { console.warn('PDF instruction skipped', fn[i], err); }
  }
  return { items, w: vp.width, h: vp.height, D };
}
function pdfMeshAverage(ir) {
  const cols = ir?.[3];
  if (!cols || !cols.length) return '#888888';
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i + 2 < cols.length; i += 3) { r += cols[i]; g += cols[i + 1]; b += cols[i + 2]; n++; }
  return n ? rgbToHex(Math.round(r / n), Math.round(g / n), Math.round(b / n)) : '#888888';
}

/* ---------- clipping ---------- */
const _pdfHit = (() => { let c = null; return () => (c ||= newCanvas(4, 4).getContext('2d')); })();
/* does this clip leave `box` (design units) untouched? */
function pdfClipKeeps(clip, box, page) {
  const cb = pdfBounds(clip.subs);
  if (!cb) return false;
  if (pdfIsRect(clip.subs)) {
    if (cb.x <= page.x + 1 && cb.y <= page.y + 1 && cb.x + cb.w >= page.x + page.w - 1 && cb.y + cb.h >= page.y + page.h - 1) return true;   // the artboard does this already
    return box.x >= cb.x - 0.5 && box.y >= cb.y - 0.5 && box.x + box.w <= cb.x + cb.w + 0.5 && box.y + box.h <= cb.y + cb.h + 0.5;
  }
  if (!(box.x >= cb.x - 0.5 && box.y >= cb.y - 0.5 && box.x + box.w <= cb.x + cb.w + 0.5 && box.y + box.h <= cb.y + cb.h + 0.5)) return false;
  const x = _pdfHit(), P = new Path2D(subToD(clip.subs));
  const pts = [];
  for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) if (i === 0 || j === 0 || i === 4 || j === 4) pts.push([box.x + box.w * i / 4, box.y + box.h * j / 4]);
  return pts.every(([X, Y]) => x.isPointInPath(P, X, Y, clip.rule === 'evenodd' ? 'evenodd' : 'nonzero'));
}
/* subpaths cut down to what the clips let through (paper.js), or null if that can't be worked out */
function pdfIntersect(subs, rule, clips) {
  if (!clips.length) return { subs, rule };
  if (!paperReady()) return null;
  try {
    let A = paper.PathItem.create(subToD(subs)); A.fillRule = rule; A = A.unite(new paper.Path());
    for (const c of clips) { let B = paper.PathItem.create(subToD(c.subs)); B.fillRule = c.rule; B = B.unite(new paper.Path()); A = A.intersect(B); }
    const d = A.pathData;
    paper.project.clear();
    return { subs: d && d.trim() ? parsePathD(d) : [], rule: 'evenodd' };
  } catch (err) { console.warn(err); paper.project?.clear(); return null; }
}

/* ---------- Illustrator's own data: live effects on the real object ----------
   ainative.js (desktop side) reads the native document inside an .ai file: each object drawn with an appearance
   that has live effects, what it was made from (its source: a rectangle, a photo…) and the pictures Illustrator
   drew for it (its expanded art, which is what the PDF part of the file shows). Here those pictures are found among
   the page's drawing, and either the real object takes their place with Oholio effects (Grain, a shadow, a glow,
   soft edges), or the effect's own pictures go and the object keeps the effect as an Oholio effect. */
const NAT_IGNORE = new Set(['Adobe Stroke Offset', 'Adobe Calligraphic Brush Tool', 'Adobe Art Brush Tool', 'Adobe Scatter Brush Tool', 'Adobe Pattern Brush Tool', 'Adobe Transform', 'Adobe Diffusion Coloring Style']);
const natEffects = (st) => (st?.effects || []).filter((e) => !NAT_IGNORE.has(e.name));
/* a native picture: its center (native coordinates, y up) and size in points */
function natRasterGeom(r) {
  const [a, b, c, d, tx, ty] = r.m;
  return { cx: tx + a * r.w / 2 - c * r.h / 2, cy: ty + b * r.w / 2 - d * r.h / 2, w: r.w * Math.hypot(a, b), h: r.h * Math.hypot(c, d) };
}
/* a PDF picture on the page: center and size (design units) */
function pdfImageGeom(M) {
  const TL = pap(M, 0, 1), TR = pap(M, 1, 1), BL = pap(M, 0, 0);
  const X = [TR[0] - TL[0], TR[1] - TL[1]], Y = [BL[0] - TL[0], BL[1] - TL[1]];
  return { cx: TL[0] + (X[0] + Y[0]) / 2, cy: TL[1] + (X[1] + Y[1]) / 2, w: Math.hypot(...X), h: Math.hypot(...Y) };
}
const natWalk = (o, kind, out = []) => { if (!o) return out; if (o.kind === kind) out.push(o); if (o.kind === 'group') for (const k of o.kids) natWalk(k, kind, out); return out; };
/* the shift taking native coordinates to this page's PDF coordinates: pictures of the same size vote, and so do the
   first points of paths */
function natPageShift(nat, res) {
  const inv = pinv(res.D);
  if (!inv) return null;
  const votes = new Map();
  const vote = (dx, dy, w) => { const k = `${Math.round(dx * 2) / 2},${Math.round(dy * 2) / 2}`; votes.set(k, (votes.get(k) || 0) + w); };
  const imgs = res.items.filter((it) => it.kind === 'image').map((it) => pdfImageGeom(it.M));
  const rasters = [...(nat.rasters || []), ...nat.styled.flatMap((s) => natWalk(s.expanded, 'raster'))];
  for (const r of rasters) {
    const g = natRasterGeom(r);
    for (const G of imgs) {
      if (Math.abs(G.w - g.w) > 1.5 || Math.abs(G.h - g.h) > 1.5) continue;
      const [ux, uy] = pap(inv, G.cx, G.cy);
      vote(ux - g.cx, uy - g.cy, 4);
    }
  }
  const starts = res.items.filter((it) => it.kind === 'path' && it.subs[0]?.nodes.length).slice(0, 250).map((it) => pap(inv, it.subs[0].nodes[0].x, it.subs[0].nodes[0].y));
  for (const [nx, ny] of (nat.pathStarts || []).slice(0, 300)) for (const [ux, uy] of starts) vote(ux - nx, uy - ny, 1);
  let best = null, n = 0;
  for (const [k, v] of votes) if (v > n) { n = v; best = k; }
  if (!best || n < 3) return null;
  const [dx, dy] = best.split(',').map(Number);
  return { dx, dy, toPage: (x, y) => pap(res.D, x + dx, y + dy) };
}
/* mark the page's drawing: pictures to drop, pictures the real object replaces, objects that get effects */
function pdfApplyNative(nat, res, notes) {
  if (!nat?.styled?.length) return;
  const sh = natPageShift(nat, res);
  if (!sh) return;
  const imgs = res.items.filter((it) => it.kind === 'image').map((it) => ({ it, g: pdfImageGeom(it.M) }));
  const used = new Set();
  const findImg = (r) => {
    const g = natRasterGeom(r), [x, y] = sh.toPage(g.cx, g.cy);
    let best = null, bd = 2;
    for (const q of imgs) {
      if (used.has(q.it) || Math.abs(q.g.w - g.w) > 1.5 || Math.abs(q.g.h - g.h) > 1.5) continue;
      const dd = Math.hypot(q.g.cx - x, q.g.cy - y);
      if (dd < bd) { bd = dd; best = q.it; }
    }
    return best;
  };
  const toDesign = (subs) => { const c = JSON.parse(JSON.stringify(subs)); mapNodes(c, (x, y) => sh.toPage(x, y)); return c; };
  const pathItems = res.items.filter((it) => it.kind === 'path' && it.subs[0]?.nodes.length);
  const findPath = (o) => {
    const n0 = o.subs[0]?.nodes[0];
    if (!n0) return null;
    const [x, y] = sh.toPage(n0.x, n0.y);
    return pathItems.find((it) => !used.has(it) && it.subs.length === o.subs.length && Math.hypot(it.subs[0].nodes[0].x - x, it.subs[0].nodes[0].y - y) < 0.6) || null;
  };
  for (const S of nat.styled) {
    const st = nat.styles[S.style], fx = natEffects(st);
    if (!fx.length) continue;
    const src = S.source.find((o) => o.kind !== 'group') || S.source[0];
    if (!src) continue;
    const exp = natWalk(S.expanded, 'raster').map((r) => ({ r, it: findImg(r) })).filter((q) => q.it);
    const info = { effects: fx, style: st, gradients: nat.gradients };
    if (src.kind === 'raster') {
      // a photo with an effect: the photo stays, the effect's pictures go
      const g0 = natRasterGeom(src);
      const self = exp.find((q) => { const g = natRasterGeom(q.r); return Math.abs(g.cx - g0.cx) < 0.5 && Math.abs(g.cy - g0.cy) < 0.5 && Math.abs(g.w - g0.w) < 0.5; });
      if (!self) continue;
      const rest = exp.filter((q) => q !== self);
      const bakes = fx.some((e) => !/Drop Shadow|Outer Glow/.test(e.name));
      if (bakes) { notes.add('effects on photos other than shadows and glows (kept in the photo)'); continue; }
      used.add(self.it); self.it.nat = { ...info, kind: 'photo' };
      for (const q of rest) { used.add(q.it); q.it.nat = { drop: true }; }
      continue;
    }
    if (src.kind === 'path') {
      const subs = toDesign(src.subs);
      const paint = { fill: st.fills[0] || (src.fill ? (typeof src.fill === 'string' ? { color: src.fill } : src.fill) : null), stroke: st.strokes[0] || (src.stroke ? { color: src.stroke, width: src.lw } : null) };
      if (exp.length) {
        // the object with its effect drawn into a picture: the real shape takes the picture's place
        const order = exp.sort((a, b) => a.it.z - b.it.z);
        used.add(order[0].it); order[0].it.nat = { ...info, kind: 'replace', subs, paint, rule: src.compound ? 'evenodd' : 'nonzero' };
        for (const q of order.slice(1)) { used.add(q.it); q.it.nat = { drop: true }; }
        continue;
      }
      // drawn as a path in the PDF (soft edges are a mask there): the effect goes on that path
      const own = natWalk(S.expanded, 'path')[0];
      const it = own && findPath(own);
      if (it) { used.add(it); it.nat = { ...info, kind: 'path', paint }; }
      continue;
    }
    if (src.kind === 'text') {
      // live text with a drop shadow: the PDF has the shadow as a picture and the text as text after it
      const ds = fx.find((e) => /Drop Shadow/.test(e.name));
      if (ds && fx.length === 1 && exp.length === 1) {
        const R = exp[0].it, G = pdfImageGeom(R.M), p = ds.params || {};
        const params = { color: p.sclr || '#000000', opacity: Math.round(clamp(p.opac ?? 0.75, 0, 1) * 100), blur: p.blur ?? 5, dx: p.horz ?? 7, dy: p.vert ?? 7 };
        const x0 = G.cx - G.w / 2 - 4, x1 = G.cx + G.w / 2 + 4, y0 = G.cy - G.h / 2 - 4, y1 = G.cy + G.h / 2 + 4;
        let got = 0;
        for (let i = res.items.indexOf(R) + 1; i < res.items.length; i++) {
          const t = res.items[i];
          if (t.kind !== 'text') { if (t.kind === 'image') break; continue; }
          if (!t.str || t.natShadow) continue;
          if (t.x < x0 || t.x > x1 || t.y < y0 || t.y > y1) { if (got) break; continue; }
          t.natShadow = params; got++;
        }
        if (got) { used.add(R); R.nat = { drop: true }; }
      } else if (exp.length) notes.add('effects on text (kept as pictures)');
      continue;
    }
    if (src.kind === 'placed') {
      if (fx.some((e) => /Grn|Grain/.test(e.name))) notes.add('Grain on placed photos (kept in the photo)');
    }
  }
}
/* Illustrator effect settings → Oholio effects on a shape or photo layer */
function natApplyEffects(L, info) {
  const maxSide = Math.max(L.w, L.h) || 1;
  for (const e of info.effects) {
    const p = e.params || {};
    if (/Grn/.test(e.name)) {
      // Grain: Illustrator's intensity and contrast → amount; its grain size follows the file's raster resolution
      const amount = clamp(Math.round((p.Intn ?? 30) * 1.8 + (p.Cntr ?? 50) * 0.35), 4, 100);
      const res = p.PrevDres || 72;
      const size = clamp(Math.round(25000 / maxSide * (72 / res) * (/GrnE|GrnC/.test(p.Grnt || '') ? 3 : 1)), 1, 100);
      L.fx = (L.fx || []).concat([makeFX('grain', { amount, size, color: !/GrnP|GrnH|GrnV/.test(p.Grnt || '') })]);
    } else if (/Drop Shadow/.test(e.name)) {
      const dx = p.horz ?? 7, dy = p.vert ?? 7;
      L.shadow = { on: true, color: p.sclr || '#000000', opacity: Math.round(clamp(p.opac ?? 0.75, 0, 1) * 100), blur: Math.round((p.blur ?? 5) * 10) / 10, distance: Math.round(Math.hypot(dx, dy) * 10) / 10, angle: Math.round(Math.atan2(dy, dx) / DEG - (L.rot || 0)) };
    } else if (/Outer Glow/.test(e.name)) {
      L.glow = { on: true, color: p.sclr || '#ffff00', opacity: Math.round(clamp(p.opac ?? 0.75, 0, 1) * 100), size: Math.round(p.blur ?? 7) };
    } else if (/Fuzzy Mask/.test(e.name)) {
      // Feather: soft edges
      const r = p.Radius ?? 5;
      if (L.type === 'shape' && L.shape === 'ellipse') L.fade = { type: 'radial', amount: clamp(Math.round(r / (Math.min(L.w, L.h) / 2) * 120), 2, 100) };
      else L.fx = (L.fx || []).concat([makeFX('gblur', { radius: clamp(Math.round(r / (maxSide * 0.05) * 50), 1, 100) })]);
    } else if (/Gaussian|GsnB|GblR/i.test(e.name)) {
      const r = p.Rds ?? p.radius ?? p.Radius ?? 4;
      L.fx = (L.fx || []).concat([makeFX('gblur', { radius: clamp(Math.round(r / (maxSide * 0.05) * 50), 1, 100) })]);
    } else if (/Round Corners/.test(e.name) && L.type === 'shape' && L.shape === 'rect') {
      L.radius = Math.max(L.radius || 0, p.radius || 0);
    }
  }
}
/* an Illustrator gradient by name, as an Oholio fill over a w × h box (its angle from the object's own settings) */
function natGradientFill(name, gradients, angle = 0) {
  const g = gradients?.[name];
  if (!g?.stops?.length) return null;
  const stops = [];
  g.stops.forEach((q, i) => {
    stops.push({ at: q.at, color: q.color, alpha: q.alpha ?? 1 });
    // Illustrator's midpoint between two colors: where they're half and half
    const n = g.stops[i + 1];
    if (n && q.mid != null && Math.abs(q.mid - 0.5) > 0.01) stops.push({ at: q.at + (n.at - q.at) * q.mid, color: mixHex(q.color, n.color, 0.5), alpha: ((q.alpha ?? 1) + (n.alpha ?? 1)) / 2 });
  });
  const f = { type: g.type, color: stops[0].color, color2: stops[stops.length - 1].color, angle: Math.round((90 - angle + 360) % 360), stops };
  return f;
}

/* ---------- items → Oholio layers ---------- */
async function pdfBuildLayers(res, ab, notes, { own = false } = {}) {
  const page = { x: 0, y: 0, w: res.w, h: res.h };
  let items = res.items;
  const out = [];
  const T = (x, y) => [ab.x + x, ab.y + y];
  // a filled rectangle covering the whole page first thing is the page color, not a layer
  let background = null;
  const first = items.find((it) => it.kind !== 'text' || it.str);
  if (first && first.kind === 'path' && first.fill?.kind === 'solid' && !first.stroke && first.alpha >= 0.999 && !first.smask && pdfIsRect(first.subs)) {
    const b = pdfBounds(first.subs);
    if (b && b.x <= 1 && b.y <= 1 && b.x + b.w >= page.w - 1 && b.y + b.h >= page.h - 1) { background = first.fill.color; items = items.filter((it) => it !== first); }
  }
  // which drawing blocks are objects: the first level where the page splits into more than one
  let level = 1;
  for (; level < 8; level++) {
    const ids = new Set(items.map((it) => it.key[level - 1]));
    if (ids.size > 1 || ids.has(undefined)) break;
  }
  let run = 0, lastHad = true;
  for (const it of items) {
    const id = it.key[level - 1];
    if (id === undefined) { if (lastHad) run++; lastHad = false; it.obj = `${it.oc || ''}|r${run}`; }
    else { lastHad = true; it.obj = `${it.oc || ''}|b${id}`; }
  }
  // many objects: one layer per PDF layer instead, so the design stays workable
  if (new Set(items.map((it) => it.obj)).size > 400) for (const it of items) it.obj = `${it.oc || ''}|all`;

  let acc = null;     // the vector layer being filled
  const flush = () => {
    if (!acc || !acc.paths.length) { acc = null; return; }
    const all = acc.paths.flatMap((p) => p.sub);
    let b = pdfBounds(all);
    if (!b) { acc = null; return; }
    if (b.w < 0.01) b = { ...b, x: b.x - 0.5, w: 1 };
    if (b.h < 0.01) b = { ...b, y: b.y - 0.5, h: 1 };
    for (const p of acc.paths) mapNodes(p.sub, (x, y) => [x - b.x, y - b.y]);
    const [cx, cy] = T(b.x + b.w / 2, b.y + b.h / 2);
    const L = makeVectorLayer({ paths: acc.paths, vw: b.w, vh: b.h, cx, cy, name: acc.name || (acc.paths.length > 1 ? 'Shapes' : 'Shape') });
    L.ab = ab.id; L.opacity = acc.alpha; L.blend = acc.blend || 'source-over'; L._oc = acc.oc;
    out.push(L);
    acc = null;
  };
  const solid = (c) => ({ type: 'solid', color: c, color2: c, angle: 90 });
  const smaskGrad = (it) => {
    // a soft mask that is just a gray version of the same gradient (how see-through gradients are saved) → alpha
    const m = it.smask;
    if (!m || m.length !== 1 || m[0].kind !== 'path' || m[0].fill?.kind !== 'grad') return null;
    const a = m[0].fill.ir, b = it.fill?.ir;
    if (!b || a[1] !== b[1] || JSON.stringify(a[4]) !== JSON.stringify(b[4]) || JSON.stringify(a[5]) !== JSON.stringify(b[5])) return null;
    return a;
  };
  const imageLayer = (canvas, M, name, alpha, blend, clips, oc) => {
    canvas.__hasAlpha = hasTransparency(canvas);
    const TL = pap(M, 0, 1), TR = pap(M, 1, 1), BL = pap(M, 0, 0);
    const X = [TR[0] - TL[0], TR[1] - TL[1]], Y = [BL[0] - TL[0], BL[1] - TL[1]];
    const w = Math.hypot(...X), h = Math.hypot(...Y);
    if (w < 0.05 || h < 0.05) return null;
    const L = makeImageLayer(canvas, name, false);
    L.ab = ab.id; L.w = w; L.h = h;
    L.rot = Math.atan2(X[1], X[0]) / DEG;
    if (Math.abs(L.rot) < 0.01) L.rot = 0;
    if (X[0] * Y[1] - X[1] * Y[0] < 0) L.flipY = true;
    const [cx, cy] = T(TL[0] + (X[0] + Y[0]) / 2, TL[1] + (X[1] + Y[1]) / 2);
    L.cx = cx; L.cy = cy;
    L.opacity = alpha; L.blend = blend || 'source-over'; L._oc = oc;
    const box = layerAABB({ ...L, cx: L.cx - ab.x, cy: L.cy - ab.y });
    const cut = clips.filter((c) => !pdfClipKeeps(c, box, page));
    if (cut.length) {
      // a clipping mask: the photo comes in as a plain photo (never a frame), trimmed to the clip's box, and a clip
      // that isn't a plain rectangle becomes the photo's cutout (Photo › Reset cutout shows all of it again)
      const shape = cut.length === 1 ? { subs: cut[0].subs, rule: cut[0].rule } : pdfIntersect(cut[0].subs, cut[0].rule, cut.slice(1));
      if (shape && shape.subs.length) {
        const subs = JSON.parse(JSON.stringify(shape.subs));
        mapNodes(subs, (x, y) => T(x, y));
        if (!pdfClipPhoto(L, subs, shape.rule || 'nonzero')) return null;
      }
    }
    return L;
  };

  // text: runs → lines → paragraphs
  const textRuns = [];
  const flushText = async () => {
    if (!textRuns.length) return;
    const runs = textRuns.splice(0);
    for (const L of await pdfTextLayers(runs, ab, page, notes)) out.push(L);
  };

  // a path that is a whole object by itself, and is a rectangle or ellipse, comes in as an Oholio shape
  // (alone: not drawn as one with the paths next to it, which share its object, opacity and blending)
  const alone = new Set();
  const joins = (a, b) => a && b && a.kind === 'path' && b.kind === 'path' && a.obj === b.obj && Math.abs(a.alpha - b.alpha) < 0.001 && a.blend === b.blend && a.fill?.kind !== 'grad' && b.fill?.kind !== 'grad';
  items.forEach((it, i) => { if (it.kind === 'path' && !joins(items[i - 1], it) && !joins(it, items[i + 1])) alone.add(it); });
  const shapeLayer = (shp, it) => {
    const L = makeShapeLayer(shp.kind, {});
    const [cx, cy] = T(shp.cx, shp.cy);
    Object.assign(L, { ab: ab.id, cx, cy, w: shp.w, h: shp.h, rot: shp.rot, radius: Math.round(shp.radius * 100) / 100, name: shp.kind === 'ellipse' ? 'Ellipse' : 'Rectangle' });
    L.opacity = it.alpha; L.blend = it.blend || 'source-over'; L._oc = it.oc;
    if (it.fill?.kind === 'solid') L.fill = solid(it.fill.color);
    else if (it.fill?.kind === 'grad') {
      // the gradient as the shape sees it: in its own turned box
      const th = shp.rot * DEG, c = Math.cos(th), sn = Math.sin(th);
      const R = [c, -sn, sn, c, -(c * shp.cx + sn * shp.cy), -(-sn * shp.cx + c * shp.cy)];
      const M = pm(R, it.fill.M), inv = pinv(M);
      const fit = inv && pdfFitGradient({ ir: it.fill.ir, M, inv, mask: smaskGrad(it) }, { x: -shp.w / 2, y: -shp.h / 2, w: shp.w, h: shp.h });
      if (!fit) return null;
      if (fit._oval) { notes.add('oval radial gradients (as round ones)'); delete fit._oval; }
      L.fill = fit;
    } else L.fill = { type: 'none', color: '#000000', color2: '#000000', angle: 90 };
    L.stroke = it.stroke || '#000000'; L.strokeWidth = it.stroke ? it.lw : 0;
    return L;
  };
  // the real object in place of the picture Illustrator drew for it (with its effect), when it's a rectangle or
  // ellipse: an Oholio shape with the same paint and the effect as an Oholio effect
  const natReplaceLayer = (it) => {
    const N = it.nat, shp = pdfShapeOf(N.subs);
    if (!shp) { notes.add('effects on drawn paths (kept as pictures)'); return null; }
    let fill = null;
    const f = N.paint.fill;
    if (f?.color) fill = solid(f.color);
    else if (f?.grad) fill = natGradientFill(f.grad, N.gradients, (f.angle || 0) + shp.rot);
    if (!fill) fill = solid(pdfCanvasAverage(it.canvas));
    const L = makeShapeLayer(shp.kind, {});
    const [cx, cy] = T(shp.cx, shp.cy);
    Object.assign(L, { ab: ab.id, cx, cy, w: shp.w, h: shp.h, rot: shp.rot, radius: Math.round(shp.radius * 100) / 100, name: shp.kind === 'ellipse' ? 'Ellipse' : 'Rectangle', fill });
    const sk = N.paint.stroke;
    L.stroke = sk?.color || '#000000'; L.strokeWidth = sk?.color ? (sk.width || 1) : 0;
    L.opacity = it.alpha < 0.999 ? it.alpha : (N.style?.opacity ?? 1);
    L.blend = it.blend !== 'source-over' ? it.blend : (N.style?.blend || 'source-over');
    L._oc = it.oc;
    natApplyEffects(L, N);
    return L;
  };
  for (const it of items) {
    if (it.kind === 'text') { flush(); if (it.str) textRuns.push(it); continue; }
    await flushText();
    if (it.kind === 'image') {
      if (it.nat?.drop) continue;   // a picture Illustrator drew for an effect that comes in as an Oholio effect
      flush();
      if (it.nat?.kind === 'replace') { const R = natReplaceLayer(it); if (R) { out.push(R); continue; } }
      const L = imageLayer(it.canvas, it.M, 'Image', it.alpha, it.blend, it.clips, it.oc);
      if (L && it.nat?.kind === 'photo') natApplyEffects(L, it.nat);
      if (L) out.push(L);
      continue;
    }
    if (it.smask && !smaskGrad(it) && !it.nat) notes.add('opacity masks');
    // a path: cut by its clipping masks where they matter
    const box = pdfBounds(it.subs);
    if (!box) continue;
    let subs = it.subs, rule = it.rule;
    const cut = it.clips.filter((c) => !pdfClipKeeps(c, box, page));
    if (cut.length && it.fill) {
      const r = pdfIntersect(subs, rule, cut);
      if (r) { subs = r.subs; rule = r.rule; } else notes.add('some clipping masks');
      if (!subs.length) continue;
    } else if (cut.length) {
      // an outline cut by its own shape is the inside half of it (how inside borders are saved): a shape with a
      // border half as wide, drawn half a border in
      const same = (a, b) => a.length === b.length && a.every((q, i) => q.nodes.length === b[i].nodes.length && q.nodes.every((n, k) => Math.abs(n.x - b[i].nodes[k].x) < 0.01 && Math.abs(n.y - b[i].nodes[k].y) < 0.01));
      const inner = !it.fill && it.stroke && cut.length === 1 && same(it.subs, cut[0].subs) ? pdfShapeOf(it.subs) : null;
      if (inner && inner.w > it.lw && inner.h > it.lw) {
        flush();
        const k = it.lw / 2;
        const L = shapeLayer({ ...inner, w: inner.w - k, h: inner.h - k, radius: Math.max(0, inner.radius - k / 2) }, { ...it, lw: k });
        if (L) { out.push(L); continue; }
      }
      notes.add('clipping on outlines');
    }
    const fb = pdfBounds(subs) || box;
    const shp = (alone.has(it) || it.nat) && !it.dash && (it.fill || it.stroke) ? pdfShapeOf(subs) : null;
    if (shp) {
      flush();
      const L = shapeLayer(shp, it);
      if (L) {
        if (it.nat?.kind === 'path') { if (it.nat.style?.opacity < 1 && it.alpha >= 0.999) L.opacity = it.nat.style.opacity; natApplyEffects(L, it.nat); }
        out.push(L); continue;
      }
    }
    let fill = null;
    if (it.fill?.kind === 'solid') fill = solid(it.fill.color);
    else if (it.fill?.kind === 'grad') {
      const inv = pinv(it.fill.M);
      const G = { ir: it.fill.ir, M: it.fill.M, inv, mask: smaskGrad(it) };
      const fit = inv && pdfFitGradient(G, fb);
      if (fit) { if (fit._oval) { notes.add('oval radial gradients (as round ones)'); delete fit._oval; } fill = fit; }
      else if (inv) {
        // a gradient that can't be read: as a picture inside the shape
        flush();
        const k = clamp(1200 / Math.max(fb.w, fb.h, 1), 1, 4);
        const c = pdfGradCanvas(G, fb, k);
        const M = [fb.w, 0, 0, -fb.h, fb.x, fb.y + fb.h];
        // cut to the shape's outline (a plain picture, not a frame)
        const local = JSON.parse(JSON.stringify(subs));
        mapNodes(local, (x, y) => [(x - fb.x) / fb.w * c.width, (y - fb.y) / fb.h * c.height]);
        const cx2 = c.getContext('2d');
        cx2.globalCompositeOperation = 'destination-in';
        cx2.fill(new Path2D(subToD(local)), rule === 'evenodd' ? 'evenodd' : 'nonzero');
        cx2.globalCompositeOperation = 'source-over';
        const L = imageLayer(c, M, 'Gradient', it.alpha, it.blend, [], it.oc);
        if (L) { out.push(L); notes.add('some gradients (as pictures)'); }
        if (it.stroke) { acc = { obj: it.obj + '|s', alpha: it.alpha, blend: it.blend, oc: it.oc, paths: [] }; acc.paths.push(makePath(JSON.parse(JSON.stringify(subs)), { stroke: it.stroke, strokeWidth: it.lw, cap: it.cap, join: it.join, dash: it.dash, rule })); flush(); }
        continue;
      } else fill = solid(pdfGradAverage(G, fb));
    }
    const p = makePath(subs, { fill, stroke: it.stroke || null, strokeWidth: it.stroke ? it.lw : 0, cap: it.cap || 'butt', join: it.join || 'miter', dash: it.dash || 0, rule, noFill: !fill });
    if (!fill) p.fill = solid(it.stroke || '#000000');
    // a gradient fills the layer's box, so a gradient path gets a layer of its own
    const own = fill && fill.type !== 'solid';
    if (own || !acc || acc.obj !== it.obj || Math.abs(acc.alpha - it.alpha) > 0.001 || acc.blend !== it.blend) flush();
    if (!acc) acc = { obj: it.obj, alpha: it.alpha, blend: it.blend, oc: it.oc, paths: [] };
    acc.paths.push(p);
    if (own) flush();
  }
  flush();
  await flushText();

  // the PDF's layers (Illustrator layers): a name for a lone layer, a group for several
  const groups = {};
  for (let i = 0; i < out.length;) {
    const oc = out[i]._oc;
    let j = i; while (j < out.length && out[j]._oc === oc) j++;
    if (oc) {
      if (j - i === 1) out[i].name = oc;
      else { const gid = uid('g'); groups[gid] = { name: oc, collapsed: true }; for (let k = i; k < j; k++) out[k].group = gid; }
    }
    i = j;
  }
  for (const L of out) delete L._oc;
  void own;
  return { layers: out, groups, background };
}

/* text runs → Oholio text layers (lines joined, lines stacked into paragraphs) */
async function pdfTextLayers(runs, ab, page, notes) {
  // the same family, weight and style counts as one font (fonts are often split into several files in a PDF)
  const picks = new Map();
  const pickOf = (f) => { if (!picks.has(f)) picks.set(f, pdfFontChoice(f)); return picks.get(f); };
  const fkey = (f) => { const p = pickOf(f); return `${p.font}|${p.weight}|${p.italic}|${p.from}`; };
  for (const r of runs) r.fk = fkey(r.font);
  const same = (a, b) => a.fk === b.fk && Math.abs(a.size - b.size) <= Math.max(a.size, b.size) * 0.02 && a.color === b.color && a.outline === b.outline && a.hollow === b.hollow && Math.abs(a.alpha - b.alpha) < 0.01 && a.oc === b.oc && Math.abs(a.track - b.track) < 1 && Math.abs(a.angle - b.angle) < 0.01 && a.blend === b.blend && (a.natShadow || null) === (b.natShadow || null);
  const lines = [];
  for (const r of runs) {
    const L = lines[lines.length - 1];
    if (L && same(L, r)) {
      const ux = Math.cos(L.angle), uy = Math.sin(L.angle), dx = r.x - L.x1, dy = r.y - L.y1;
      const along = dx * ux + dy * uy, across = -dx * uy + dy * ux;
      if (Math.abs(across) < L.size * 0.12 && along > -L.size * 0.35 && along < L.size * 1.6) {
        if (along > L.size * 0.15 && !L.str.endsWith(' ') && !r.str.startsWith(' ')) L.str += ' ';
        L.str += r.str; L.x1 = r.x1; L.y1 = r.y1;
        continue;
      }
    }
    lines.push({ ...r });
  }
  const blocks = [];
  for (const l of lines) {
    const B = blocks[blocks.length - 1];
    if (B && same(B.lines[0], l)) {
      const prev = B.lines[B.lines.length - 1], ux = Math.cos(l.angle), uy = Math.sin(l.angle);
      const dx = l.x - prev.x, dy = l.y - prev.y, step = -dx * uy + dy * ux;
      const sAlong = dx * ux + dy * uy, eAlong = (l.x1 - prev.x1) * ux + (l.y1 - prev.y1) * uy;
      const tol = l.size * 0.35;
      const align = Math.abs(sAlong) < tol ? 'left' : Math.abs((sAlong + eAlong) / 2) < tol ? 'center' : Math.abs(eAlong) < tol ? 'right' : null;
      const fits = step > l.size * 0.85 && step < l.size * 2.6 && (B.step == null || Math.abs(step - B.step) < l.size * 0.08) && align && (!B.align || B.align === align || (B.align === 'left' && align === 'left'));
      if (fits) { B.lines.push(l); B.step ??= step; B.align ??= align; continue; }
    }
    blocks.push({ lines: [l], step: null, align: null });
  }
  // outlined text is saved as an outline pass then a fill pass on the same spot: one layer with an outline again
  for (let i = 0; i + 1 < blocks.length; i++) {
    const A = blocks[i], B = blocks[i + 1], a = A.lines[0], b = B.lines[0];
    if (a.hollow && !b.hollow && !b.outline && A.lines.length === B.lines.length && a.fk === b.fk && Math.abs(a.size - b.size) < 0.01 && A.lines.every((l, k) => l.str === B.lines[k].str && Math.hypot(l.x - B.lines[k].x, l.y - B.lines[k].y) < 0.5)) {
      for (const l of B.lines) { l.outline = a.color; l.lw = a.lw / 2; }
      blocks.splice(i, 1);
    }
  }
  // fonts first, so the measured layout matches what's shown
  for (const B of blocks) pickOf(B.lines[0].font);
  await Promise.all([...picks.values()].map((p) => Promise.race([ensureFontLoaded(p.font, p.weight, p.italic), new Promise((r) => setTimeout(r, 4000))]).catch(() => null)));
  notes.swaps ||= new Map();
  for (const p of picks.values()) if (!p.exact) notes.swaps.set(p.from, p.font);
  const out = [];
  const lineLen = (l) => Math.hypot(l.x1 - l.x, l.y1 - l.y);
  for (const B of blocks) {
    const n = B.lines.length, l0 = B.lines[0];
    if (n >= 3 && (B.align || 'left') === 'left') {
      const w0 = lineLen(l0), tol = l0.size * 0.25;
      if (B.lines.slice(0, -1).every((l) => Math.abs(lineLen(l) - w0) < tol && /\S\s+\S/.test(l.str)) && lineLen(B.lines[n - 1]) < w0 + tol) { B.align = 'justify'; B.boxW = w0; }
    }
  }
  for (const B of blocks) {
    const l0 = B.lines[0], pick = picks.get(l0.font);
    const align = B.align || 'left';
    const props = {
      text: B.lines.map((l) => l.str).join(align === 'justify' ? ' ' : '\n'), font: pick.font, weight: pick.weight, italic: pick.italic, size: Math.max(1, Math.round(l0.size * 100) / 100),
      ...(B.boxW ? { boxW: Math.ceil(B.boxW + 1) } : {}),
      color: l0.color || '#000000', align, lineHeight: B.step ? Math.round(B.step / l0.size * 1000) / 1000 : 1.2, tracking: Math.round(l0.track),
    };
    if (l0.hollow) props.effect = { ...effectDefaults('hollow'), thickness: Math.max(1, Math.round(l0.lw / l0.size * 100 * 10) / 10) };
    else if (l0.outline) props.effect = { ...effectDefaults('outline'), color: l0.outline, thickness: Math.max(0.5, Math.round(l0.lw / l0.size * 100 * 10) / 10) };
    else if (l0.natShadow) {
      // an Illustrator drop shadow (points) → Oholio's text shadow (in hundredths of the text size)
      const sh = l0.natShadow, k = Math.max(0.01, props.size / 100);
      props.effect = { ...effectDefaults('shadow'), color: sh.color, opacity: sh.opacity, blur: Math.round(sh.blur / k * 10) / 10, distance: Math.round(Math.hypot(sh.dx, sh.dy) / k * 10) / 10, angle: Math.round(Math.atan2(sh.dy, sh.dx) / DEG) };
    }
    const L = makeTextLayer(props);
    L.ab = ab.id; L.opacity = l0.alpha; L.blend = l0.blend || 'source-over'; L._oc = l0.oc;
    L.rot = Math.abs(l0.angle) < 1e-4 ? 0 : l0.angle / DEG;
    if (l0.mirror) L.flipY = true;
    // put the first line's baseline where the original's was
    const lay = textLayout(L), ln = lay.lines[0];
    const by = lineBaseline(L, lay, ln);
    let bx, tx, ty;
    if (align === 'center') { bx = 0; tx = (l0.x + l0.x1) / 2; ty = (l0.y + l0.y1) / 2; }
    else if (align === 'right') { bx = L.w / 2; tx = l0.x1; ty = l0.y1; }
    else { bx = -L.w / 2 + (align === 'justify' ? 0 : (ln?.segs?.[0]?.x || 0)); tx = l0.x; ty = l0.y; }
    const c = Math.cos(L.rot * DEG), s = Math.sin(L.rot * DEG), fy = L.flipY ? -1 : 1;
    const ox = bx * c - by * fy * s, oy = bx * s + by * fy * c;
    L.cx = ab.x + tx - ox; L.cy = ab.y + ty - oy;
    out.push(L);
  }
  void page;
  return out;
}

/* ---------- open / place ---------- */
async function pdfHead(src) { return src.read(0, Math.min(src.size, 1 << 20)); }
function pdfLooksLikePDF(bytes) {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 1024)));
  return head.includes('%PDF-');
}
/* Reads every page into artboards and layers. Returns { pages: [{ w, h, layers, groups, background }], notes, own } */
async function pdfReadDesign(input, head = null, { native = null } = {}) {
  const pdfjs = await loadPdfJs();
  const notes = new Set();
  const src = pdfSource(input);
  const inMemory = !!(src.bytes && src.size <= 64 * 1024 * 1024);
  const first = inMemory ? null : (head || await src.read(0, Math.min(src.size, 1 << 20)));
  const open = () => {
    const opts = { fontExtraProperties: true, isEvalSupported: false, disableFontFace: true, enableXfa: false, verbosity: 0, useSystemFonts: false, stopAtErrors: false };
    if (inMemory) opts.data = src.bytes;
    else {
      // pdf.js asks for byte ranges as it needs them; only those are read from the file
      const range = new pdfjs.PDFDataRangeTransport(src.size, first);
      range.requestDataRange = (begin, end) => {
        src.read(begin, end).then((chunk) => range.onDataRange(begin, chunk)).catch((err) => { console.error('Couldn’t read part of the file', err); range.abort?.(); });
      };
      Object.assign(opts, { range, length: src.size, rangeChunkSize: 1 << 20, disableAutoFetch: true, disableStream: true });
    }
    task = pdfjs.getDocument(opts);
    return task.promise;
  };
  // closing the file: pdf.js closes it (and its worker, with everything it has read) through the loading task
  let task = null;
  const close = async () => { const t = task; task = null; try { await t?.destroy(); } catch (_) { /* closed */ } };
  // pdf.js keeps every part of the file it has read until the file is closed, so a big file is closed and opened
  // again for each page: only one page's photos are ever in memory
  const fresh = !inMemory && src.size > 192 * 1024 * 1024;
  let doc = await open();
  try {
    let own = false;
    try { const meta = await doc.getMetadata(); own = /Oholio Design/.test(meta?.info?.Producer || ''); } catch (_) { /* no metadata */ }
    let oc = null;
    try { oc = await doc.getOptionalContentConfig(); } catch (_) { oc = null; }
    try { await loadLocalFonts(); } catch (_) { /* bundled fonts only */ }
    const n = Math.min(doc.numPages, PDFI.maxPages);
    if (doc.numPages > n) notes.add(`only the first ${n} of ${doc.numPages} pages`);
    const pages = [], sharedImages = new Map();
    let x = 0;
    for (let i = 1; i <= n; i++) {
      if (n > 1) busy(true, `Opening page ${i} of ${n}…`);
      if (fresh && i > 1) { await close(); doc = await open(); }
      const page = await doc.getPage(i);
      const res = await pdfPageItems(pdfjs, page, oc, notes, sharedImages);
      if (native) { try { pdfApplyNative(await native, res, notes); } catch (err) { console.warn('Illustrator data', err); } }
      const w = Math.max(1, Math.round(res.w)), h = Math.max(1, Math.round(res.h));
      const ab = makeArtboard({ name: n > 1 ? `Page ${i}` : 'Artboard 1', x, y: 0, w, h, background: '#ffffff' });
      if (!own) ab.dpi = 72;                   // PDF sizes are in points: keep the printed size the same
      const built = await pdfBuildLayers(res, ab, notes, { own });
      if (built.background) ab.background = built.background;
      pages.push({ ab, ...built });
      x += w + Math.max(80, Math.round(Math.min(w, h) * 0.12));
      page.cleanup();
    }
    return { pages, notes, own };
  } finally { await close(); }
}
function pdfNoteToast(name, notes) {
  const list = [...notes];
  const sw = notes.swaps ? [...notes.swaps] : [];
  if (sw.length) list.push(`fonts this computer doesn’t have (${sw.slice(0, 4).map(([a, b]) => `${a} → ${b}`).join(', ')}${sw.length > 4 ? '…' : ''})`);
  if (!list.length) return;
  const say = list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1] : list[0];
  toast(`Opened “${name}”. Close, but not exact: ${say}.`, 'info', 9000);
}
/* Illustrator's own data, read on the desktop side while the pages are read here (an .ai file opened from disk) */
function natRead(src, name, path) {
  const p = src.path || path;
  if (!p || !/\.ai$/i.test(p) || !window.oholiNative?.aiNative) return null;
  return window.oholiNative.aiNative(p).catch((err) => { if (!/wasn’t opened/.test(err?.message || '')) console.warn('Couldn’t read Illustrator’s own data', err); return null; });
}
/* File › Open (or a file opened while nothing else is): a new design with an artboard per page */
async function openVectorFile(input, name, path = null) {
  const base = (name || 'Design').replace(/\.[a-z0-9]+$/i, '');
  const src = pdfSource(input);
  let head;
  try { head = await pdfHead(src); } catch (err) { toast(`Couldn’t read “${name}”: ${err?.message || err}`, 'error', 8000); return false; }
  if (!pdfLooksLikePDF(head)) {
    toast(/\.ai$/i.test(name) ? `“${name}” was saved without its PDF copy, so it can’t be read here. In Illustrator, choose File › Save As, pick Illustrator, and tick “Create PDF Compatible File”, then open it again.` : `“${name}” isn’t a PDF Oholio Design can read.`, 'error', 11000);
    return false;
  }
  busy(true, 'Opening ' + (name || 'file') + (src.size > 256 * 1024 * 1024 ? ` (${(src.size / 1073741824).toFixed(1)} GB, this can take a minute)` : '') + '…'); await nextFrame();
  let r;
  try { r = await pdfReadDesign(src, head, { native: natRead(src, name, path) }); }
  catch (err) {
    console.error(err);
    busy(false);
    const pw = err?.name === 'PasswordException';
    toast(pw ? `“${name}” is password-protected. Open it in the app that made it, remove the password, and try again.` : `Couldn’t open “${name}”: ${err?.message || err}`, 'error', 9000);
    return false;
  }
  busy(false);
  if (!r.pages.length) { toast(`“${name}” has no pages to open.`, 'error'); return false; }
  if ((await Library.flush({ leaving: true })) === false) return false;
  const layers = r.pages.flatMap((p) => p.layers), groups = Object.assign({}, ...r.pages.map((p) => p.groups));
  newDocument({ name: base, artboards: r.pages.map((p) => p.ab), layers, groups, active: r.pages[0].ab.id, placeHint: path || input?.path || null });
  setSelection([], { expand: false });
  resetHistory('Open ' + (/\.ai$/i.test(name) ? 'Illustrator file' : 'PDF'));
  UI.hideHome(); UI.refreshAll(); fitView(r.pages.length > 1 ? 'all' : 'active');
  Library.changed();
  void path;
  pdfNoteToast(name, r.notes);
  return true;
}
/* dropped or pasted into an open design: the first page's artwork goes onto the current artboard as a group */
async function placeVectorFile(input, name, at = null) {
  const src = pdfSource(input);
  let head;
  try { head = await pdfHead(src); } catch (err) { toast(`Couldn’t read “${name}”: ${err?.message || err}`, 'error', 8000); return false; }
  if (!pdfLooksLikePDF(head)) return openVectorFile(src, name);
  busy(true, 'Placing ' + (name || 'file') + '…'); await nextFrame();
  let r;
  try { r = await pdfReadDesign(src, head, { native: natRead(src, name, null) }); }
  catch (err) { console.error(err); busy(false); toast(`Couldn’t read “${name}”: ${err?.message || err}`, 'error', 9000); return false; }
  busy(false);
  const P = r.pages[0];
  if (!P) return false;
  const target = AB();
  const layers = P.layers;
  if (P.background && P.background !== '#ffffff') {
    // keep the page color as a rectangle behind the artwork
    const bg = makeVectorLayer({ paths: [makePath(pdfRectSub(0, 0, P.ab.w, P.ab.h), { fill: { type: 'solid', color: P.background, color2: P.background, angle: 90 } })], vw: P.ab.w, vh: P.ab.h, cx: P.ab.x + P.ab.w / 2, cy: P.ab.y + P.ab.h / 2, name: 'Background' });
    layers.unshift(bg);
  }
  if (!layers.length) { toast(`“${name}” has nothing to place.`); return false; }
  // fit inside the artboard and center it where it was dropped
  const s = Math.min(1, (target.w * 0.9) / P.ab.w, (target.h * 0.9) / P.ab.h);
  const c = at || abCenter(target), pc = { x: P.ab.x + P.ab.w / 2, y: P.ab.y + P.ab.h / 2 };
  for (const L of layers) {
    L.ab = target.id;
    L.cx = c.x + (L.cx - pc.x) * s; L.cy = c.y + (L.cy - pc.y) * s;
    if (L.type === 'text') { L.size *= s; remeasureText(L); } else { L.w *= s; L.h *= s; }
  }
  const gid = layers.length > 1 ? uid('g') : null;
  const base = (name || 'Artwork').replace(/\.[a-z0-9]+$/i, '');
  if (gid) { App.groups[gid] = { name: base, collapsed: true }; for (const L of layers) L.group = gid; }
  else layers[0].name = base;
  const at0 = App.layers.length;
  App.layers.splice(at0, 0, ...layers);
  setSelection(layers.map((l) => l.id), { expand: false });
  commit('Place ' + (/\.ai$/i.test(name) ? 'Illustrator file' : 'PDF'));
  UI.selectionChanged(); UI.refreshLayers?.(); requestRender();
  if (r.pages.length > 1) r.notes.add(`page 1 of ${r.pages.length} (open the file to get every page)`);
  pdfNoteToast(name, r.notes);
  return true;
}
