/* Oholio Design — export resolution (ppi).
   Every artboard has a printed size: one set up in inches or feet keeps the ppi it was made at; one set up in
   pixels counts as 96 ppi, like a screen. Exporting at a ppi makes (printed size × ppi) pixels, and PNG, JPG,
   Photoshop and PDF files say that ppi, so printing apps know their real size.
   Very large PNGs and PDF pages are drawn a band of rows at a time and packed as they go, so they never have to
   fit in one picture in memory. */
'use strict';

const EXPORT_PPI = [150, 300, 600];
/* Best (the usual choice): 300 ppi, print quality, or the design's own ppi when that's higher. A design made in
   pixels (96 ppi) comes out a little over 3× its size; one opened from Illustrator, InDesign or a PDF (72 ppi),
   about 4×. Original is the design's own size. */
const BEST_PPI = 300;
const PPI_MIN = 30, PPI_MAX = 2400;
/* the most each kind of file can hold. JPG, WebP and Photoshop are made from one picture in memory, which has a
   ceiling (WebP's own limit is 16,383 px a side); PNG and PDF are drawn in bands, so they can go much bigger. */
const EXPORT_MAX = {
  png: { side: 50000, area: 400e6, label: 'PNG' },
  jpg: { side: 16384, area: 120e6, label: 'JPG' },
  webp: { side: 16383, area: 120e6, label: 'WebP' },
  psd: { side: 30000, area: 80e6, label: 'Photoshop' },
  pdf: { side: 40000, area: 400e6, label: 'PDF' },
};
const BAND_ABOVE = { side: 12000, area: 60e6 };   // a PNG bigger than this is drawn in bands

/* the scale an export draws at, its size in pixels, and the ppi it really is (less than asked when the file
   would be bigger than its kind can hold) */
function exportSize(w, h, dpi, ppi, format = 'png') {
  const want = ppi === 'best' ? Math.max(dpi, BEST_PPI) : ppi === 'orig' || !(+ppi > 0) ? dpi : clamp(+ppi, PPI_MIN, PPI_MAX);
  const M = EXPORT_MAX[format] || EXPORT_MAX.png;
  let s = want / dpi;
  s = Math.max(0.01, Math.min(s, M.side / Math.max(1, w, h), Math.sqrt(M.area / Math.max(1, w * h))));
  const W = Math.max(1, Math.round(w * s)), H = Math.max(1, Math.round(h * s));
  return { s, W, H, ppi: s * dpi, want, dpi, capped: s * dpi < want - 0.5, max: M };
}
const exportSizeAB = (ab, ppi, format) => exportSize(ab.w, ab.h, abDPI(ab), ppi, format);
const needsBands = (W, H) => Math.max(W, H) > BAND_ABOVE.side || W * H > BAND_ABOVE.area;

/* effects (grain, blurs…) are drawn at the size they'll come out, within reason */
async function withExportDetail(longSide, fn) {
  const was = RENDER_EXPORT.fxCap;
  RENDER_EXPORT.fxCap = clamp(Math.round(longSide || 0), FX_CAP.export, 8192);
  try { return await fn(); } finally { RENDER_EXPORT.fxCap = was; }
}

/* ---- telling the file its ppi ---- */
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function pngCrc(bytes, c = 0xffffffff) { for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8); return c >>> 0; }
/* a PNG chunk as [length + type, data, crc] (the data isn't copied) */
function pngChunkParts(type, data) {
  const head = new Uint8Array(8);
  new DataView(head.buffer).setUint32(0, data.length);
  for (let i = 0; i < 4; i++) head[4 + i] = type.charCodeAt(i);
  const crc = new Uint8Array(4);
  new DataView(crc.buffer).setUint32(0, (pngCrc(data, pngCrc(head.subarray(4))) ^ 0xffffffff) >>> 0);
  return [head, data, crc];
}
function pngPhysData(ppi) {
  const ppm = Math.max(1, Math.round(ppi / 0.0254));
  const d = new Uint8Array(9), v = new DataView(d.buffer);
  v.setUint32(0, ppm); v.setUint32(4, ppm); d[8] = 1;   // pixels per metre
  return d;
}
/* The colors are sRGB (what the app draws in): saying so lets Photoshop, print shops' software and every viewer
   show them the same. sRGB, plus the gamma and primaries older readers use instead. */
function pngColorChunks() {
  const g = new Uint8Array(4); new DataView(g.buffer).setUint32(0, 45455);
  const c = new Uint8Array(32), v = new DataView(c.buffer);
  [31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000].forEach((n, i) => v.setUint32(i * 4, n));
  return [...pngChunkParts('sRGB', new Uint8Array([0])), ...pngChunkParts('gAMA', g), ...pngChunkParts('cHRM', c)];
}
/* a PNG marked with its ppi (a pHYs chunk after the header, or the one it has, changed) and as sRGB */
async function pngWithPPI(blob, ppi) {
  if (!blob) return blob;
  const head0 = new Uint8Array(await blob.slice(0, Math.min(blob.size, 65536)).arrayBuffer());
  if (head0.length >= 33 && !/sRGB|iCCP/.test(String.fromCharCode(...head0.subarray(0, Math.min(head0.length, 4096))))) {
    blob = new Blob([blob.slice(0, 33), ...pngColorChunks(), blob.slice(33)], { type: 'image/png' });
  }
  if (!(ppi > 0)) return blob;
  const head = new Uint8Array(await blob.slice(0, Math.min(blob.size, 65536)).arrayBuffer());
  if (head.length < 33 || head[12] !== 0x49 || head[13] !== 0x48 || head[14] !== 0x44 || head[15] !== 0x52) return blob;
  const dv = new DataView(head.buffer);
  for (let o = 8; o + 12 <= head.length;) {
    const len = dv.getUint32(o), type = String.fromCharCode(head[o + 4], head[o + 5], head[o + 6], head[o + 7]);
    if (type === 'IDAT' || type === 'IEND') break;
    if (type === 'pHYs') return new Blob([blob.slice(0, o), ...pngChunkParts('pHYs', pngPhysData(ppi)), blob.slice(o + 12 + len)], { type: 'image/png' });
    o += 12 + len;
  }
  return new Blob([blob.slice(0, 33), ...pngChunkParts('pHYs', pngPhysData(ppi)), blob.slice(33)], { type: 'image/png' });
}
/* a JPG marked with its ppi (the density in its JFIF header) */
async function jpegWithPPI(blob, ppi) {
  if (!blob || !(ppi > 0)) return blob;
  const v = clamp(Math.round(ppi), 1, 65535);
  const head = new Uint8Array(await blob.slice(0, 20).arrayBuffer());
  if (head[0] !== 0xff || head[1] !== 0xd8) return blob;
  if (head[2] === 0xff && head[3] === 0xe0 && head[6] === 0x4a && head[7] === 0x46 && head[8] === 0x49 && head[9] === 0x46 && head[10] === 0) {
    const fix = head.slice(0, 18);
    fix[13] = 1; fix[14] = v >> 8; fix[15] = v & 255; fix[16] = v >> 8; fix[17] = v & 255;
    return new Blob([fix, blob.slice(18)], { type: 'image/jpeg' });
  }
  const app0 = new Uint8Array([0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, v >> 8, v & 255, v >> 8, v & 255, 0, 0]);
  return new Blob([blob.slice(0, 2), app0, blob.slice(2)], { type: 'image/jpeg' });
}

/* ---- very large pictures, a band at a time ---- */
const yieldNow = () => new Promise((r) => setTimeout(r, 0));
/* the artboard at scale `s`, drawn a band of rows at a time; `each(ctx, y, rows, W, H)` takes each band */
async function renderBands(ab, s, { transparent = false, white = false, progress } = {}, each) {
  const W = Math.max(1, Math.round(ab.w * s)), H = Math.max(1, Math.round(ab.h * s));
  const per = Math.max(8, Math.min(H, Math.floor(12e6 / W)));
  const c = newCanvas(W, per);
  const x = c.getContext('2d', { willReadFrequently: true });
  for (let y = 0; y < H; y += per) {
    const rows = Math.min(per, H - y);
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, W, per);
    if (white) { x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, per); }
    x.setTransform(s, 0, 0, s, -ab.x * s, -ab.y * s - y);
    renderArtboard(x, ab, { transparent });
    await each(x, y, rows, W, H);
    progress?.((y + rows) / H);
    await yieldNow();
  }
  c.width = c.height = 1;
  return { W, H };
}
/* The artboard's pixels, row by row with PNG's Paeth filter in front of each row, packed with deflate (the
   form PNG pictures and PDF images both use). Returns the packed pieces and the size. */
async function packedRows(ab, s, { alpha = false, transparent = alpha, white = false, progress } = {}) {
  const bpp = alpha ? 4 : 3;
  const cs = new CompressionStream('deflate');
  const w = cs.writable.getWriter();
  const parts = [];
  let total = 0;
  const pump = (async () => { const r = cs.readable.getReader(); for (;;) { const { done, value } = await r.read(); if (done) break; parts.push(value); total += value.length; } })();
  let prev = null, cur = null;
  const { W, H } = await renderBands(ab, s, { transparent, white, progress }, async (x, y, rows, W) => {
    const d = x.getImageData(0, 0, W, rows).data;
    const stride = W * bpp;
    if (!prev) { prev = new Uint8Array(stride); cur = new Uint8Array(stride); }
    const out = new Uint8Array(rows * (stride + 1));
    for (let r = 0; r < rows; r++) {
      const src = r * W * 4;
      if (alpha) cur.set(d.subarray(src, src + stride));
      else for (let i = 0, j = src; i < stride; i += 3, j += 4) { cur[i] = d[j]; cur[i + 1] = d[j + 1]; cur[i + 2] = d[j + 2]; }
      const o = r * (stride + 1);
      out[o] = 4;
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
        const p = a + b - c, pa = p > a ? p - a : a - p, pb = p > b ? p - b : b - p, pc = p > c ? p - c : c - p;
        out[o + 1 + i] = (cur[i] - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
      const t = prev; prev = cur; cur = t;
    }
    await w.write(out);
  });
  await w.close();
  await pump;
  return { parts, total, W, H };
}
/* A PNG of any size, drawn in bands: lossless, full color, marked sRGB and with its ppi. alpha: keep a
   see-through channel (a transparent background, or an artboard with no background color); otherwise the
   picture is solid, so it's plain RGB, smaller, and print shops don't see transparency in it. */
async function pngFromBands(ab, s, { transparent = false, alpha = transparent, ppi = 0, progress } = {}) {
  const { parts, W, H } = await packedRows(ab, s, { alpha, transparent, progress });
  const ihdr = new Uint8Array(13), v = new DataView(ihdr.buffer);
  v.setUint32(0, W); v.setUint32(4, H); ihdr[8] = 8; ihdr[9] = alpha ? 6 : 2;
  const out = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), ...pngChunkParts('IHDR', ihdr), ...pngColorChunks()];
  if (ppi > 0) out.push(...pngChunkParts('pHYs', pngPhysData(ppi)));
  for (const p of parts) out.push(...pngChunkParts('IDAT', p));
  out.push(...pngChunkParts('IEND', new Uint8Array(0)));
  return new Blob(out, { type: 'image/png' });
}
