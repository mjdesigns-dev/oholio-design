/* Oholio Design — PDF export. One page per artboard at the artboard's print size.
   Print quality: 300 ppi, lossless (Flate). Standard: 150 ppi, JPEG. No external libraries. */
'use strict';

const PDF_QUALITY = {
  print: { ppi: 300, lossless: true, label: 'Print (300 ppi)' },
  standard: { ppi: 150, lossless: false, jpeg: 0.9, label: 'Standard (150 ppi)' },
};
const PDF_MAX_SIDE = 9000;      // keep each page raster within a safe canvas size

/* page size in points (1/72 in) from the artboard's pixels and resolution */
function pdfPageSize(ab) { const k = 72 / abDPI(ab); return { w: ab.w * k, h: ab.h * k }; }
function pdfRasterScale(ab, quality) {
  const q = PDF_QUALITY[quality] || PDF_QUALITY.print;
  let s = q.ppi / abDPI(ab);
  s = Math.min(s, PDF_MAX_SIDE / Math.max(ab.w, ab.h));
  return Math.max(0.05, s);
}
function inchesLabel(ab) {
  const d = abDPI(ab);
  const f = (v) => (Math.round(v * 100) / 100).toString();
  const wi = ab.w / d, hi = ab.h / d;
  // banners and signs read better in feet
  if (Math.max(wi, hi) >= 48) return `${f(wi / 12)} × ${f(hi / 12)} ft`;
  return `${f(wi)} × ${f(hi)} in`;
}

async function deflateBytes(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  const cs = new CompressionStream('deflate');
  const out = new Blob([bytes]).stream().pipeThrough(cs);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

async function buildPDF(artboards, { quality = 'print', title = 'Oholio Design design' } = {}) {
  const q = PDF_QUALITY[quality] || PDF_QUALITY.print;
  const enc = new TextEncoder();
  const parts = [];
  let length = 0;
  const offsets = [];
  const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); length += b.length; };
  const startObj = (n) => { offsets[n] = length; push(`${n} 0 obj\n`); };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  const pageIds = [];
  let next = 3;   // 1 catalog, 2 pages tree
  const pageObjs = [];
  RENDER_EXPORT.on = true;
  try {
    for (const ab of artboards) {
      const s = pdfRasterScale(ab, quality);
      const raster = renderToCanvas(s, { abId: ab.id, transparent: false });
      // flatten on white: paper has no transparency
      const flat = newCanvas(raster.width, raster.height);
      const fx = flat.getContext('2d', { willReadFrequently: true });
      fx.fillStyle = '#ffffff'; fx.fillRect(0, 0, flat.width, flat.height);
      fx.drawImage(raster, 0, 0);
      let img, filter;
      if (q.lossless) {
        const d = fx.getImageData(0, 0, flat.width, flat.height).data;
        const rgb = new Uint8Array(flat.width * flat.height * 3);
        for (let i = 0, j = 0; i < d.length; i += 4, j += 3) { rgb[j] = d[i]; rgb[j + 1] = d[i + 1]; rgb[j + 2] = d[i + 2]; }
        img = await deflateBytes(rgb);
        filter = '/FlateDecode';
      }
      if (!img) {
        img = new Uint8Array(await (await canvasToBlob(flat, 'image/jpeg', q.jpeg || 0.95)).arrayBuffer());
        filter = '/DCTDecode';
      }
      const size = pdfPageSize(ab);
      const ids = { page: next++, content: next++, image: next++ };
      pageIds.push(ids.page);
      pageObjs.push({ ids, img, filter, pw: flat.width, ph: flat.height, size });
      await nextFrame();
    }
  } finally { RENDER_EXPORT.on = false; }

  startObj(1); push('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  startObj(2); push(`<< /Type /Pages /Kids [${pageIds.map((i) => i + ' 0 R').join(' ')}] /Count ${pageIds.length} >>\nendobj\n`);
  const num = (v) => (Math.round(v * 1000) / 1000).toString();
  for (const P of pageObjs) {
    const { ids, size } = P;
    startObj(ids.page);
    push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(size.w)} ${num(size.h)}] /Resources << /XObject << /Im${ids.image} ${ids.image} 0 R >> /ProcSet [/PDF /ImageC] >> /Contents ${ids.content} 0 R >>\nendobj\n`);
    const stream = `q\n${num(size.w)} 0 0 ${num(size.h)} 0 0 cm\n/Im${ids.image} Do\nQ\n`;
    startObj(ids.content);
    push(`<< /Length ${enc.encode(stream).length} >>\nstream\n${stream}endstream\nendobj\n`);
    startObj(ids.image);
    push(`<< /Type /XObject /Subtype /Image /Width ${P.pw} /Height ${P.ph} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter ${P.filter} /Length ${P.img.length} >>\nstream\n`);
    push(P.img);
    push('\nendstream\nendobj\n');
  }
  const infoId = next++;
  const pdfStr = (t) => '(' + String(t).replace(/[\\()]/g, (m) => '\\' + m).replace(/[^\x20-\x7e]/g, '') + ')';
  const d = new Date();
  const stamp = `D:${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
  startObj(infoId); push(`<< /Title ${pdfStr(title)} /Producer (Oholio Design) /Creator (Oholio Design) /CreationDate (${stamp}) >>\nendobj\n`);
  const xref = length;
  let table = `xref\n0 ${next}\n0000000000 65535 f \n`;
  for (let i = 1; i < next; i++) table += String(offsets[i] || 0).padStart(10, '0') + ' 00000 n \n';
  push(table);
  push(`trailer\n<< /Size ${next} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
