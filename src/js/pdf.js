/* Oholio Design — PDF export. One page per artboard at the artboard's printed size, its picture at the ppi you
   pick (see exportres.js). Best quality is lossless (Flate, with PNG's row filter so it packs small), drawn in
   bands so big prints keep their full ppi; Smaller file is JPEG. No external libraries. */
'use strict';

const PDF_QUALITY = {   // the two older choices, as ppi and packing
  print: { ppi: 300, lossless: true },
  standard: { ppi: 150, lossless: false },
};

/* page size in points (1/72 in) from the artboard's pixels and resolution */
function pdfPageSize(ab) { const k = 72 / abDPI(ab); return { w: ab.w * k, h: ab.h * k }; }
function inchesLabel(ab) {
  const d = abDPI(ab);
  const f = (v) => (Math.round(v * 100) / 100).toString();
  const wi = ab.w / d, hi = ab.h / d;
  // in the artboard's own unit; otherwise banners and signs read better in feet
  if (ab.unit === 'ft' || (ab.unit !== 'in' && Math.max(wi, hi) >= 48)) return `${f(wi / 12)} × ${f(hi / 12)} ft`;
  return `${f(wi)} × ${f(hi)} in`;
}

async function deflateBytes(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  const cs = new CompressionStream('deflate');
  const out = new Blob([bytes]).stream().pipeThrough(cs);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/* A PDF that stays sharp at any zoom and prints crisp: text, shapes and paths go in as vectors (the letters used
   are embedded, so it shows right without the fonts), photos at their own resolution up to the ppi picked, and only
   what has no vector form (shadows, glows, photo filters, fades) as pictures at that ppi. Built with the same
   parts as the Illustrator export (aiexport.js). One page per artboard at its printed size. */
async function buildVectorPDF(artboards, { ppi = 300, small = false, title = 'Oholio Design design', progress } = {}) {
  const W = new AIWriter();
  const catalog = W.reserve(), pages = W.reserve();
  const kids = [];
  const was = { ...AI_PICTURES };
  RENDER_EXPORT.on = true;
  try {
    for (let n = 0; n < artboards.length; n++) {
      const ab = artboards[n];
      const dpi = abDPI(ab);
      const k = 72 / dpi;                                            // design pixels → points
      const want = ppi === 'best' ? Math.max(dpi, BEST_PPI) : clamp(+ppi || BEST_PPI, PPI_MIN, PPI_MAX);
      const s = want / dpi;                                          // picture pixels per design pixel
      Object.assign(AI_PICTURES, { base: s, cap: 12000, most: Math.max(6, s) });
      const P = new AIPage(W, ab);
      P.textMode = 'editable';
      P.pdf = { photoScale: s, small };
      const FX = new AIFonts(P);
      const flip = `1 0 0 -1 0 ${aiN(ab.h)} cm`;
      const blocks = [];
      if (ab.background) blocks.push(`q ${flip} ${aiRGB(ab.background)} rg 0 0 ${aiN(ab.w)} ${aiN(ab.h)} re f Q`);
      await withExportDetail(Math.max(ab.w, ab.h) * s, async () => {
        for (const L of App.layers) {
          if (L.ab !== ab.id || !L.visible) continue;
          // parked beside the page (a reference, say): nothing of it would show, so it isn't packed in
          const bb = layerAABB(L), m = aiFxPad(L) + 2;
          if (bb.x - m > ab.x + ab.w || bb.x + bb.w + m < ab.x || bb.y - m > ab.y + ab.h || bb.y + bb.h + m < ab.y) continue;
          let ops;
          try { ops = await aiLayerOps(P, FX, L); }
          catch (err) { console.warn('PDF export drew a layer as a picture:', L.name, err); ops = await aiRasterLayer(P, L, {}, Math.max(L.w, L.h) * 0.2); }
          if (!ops) continue;
          const alpha = clamp(L.opacity ?? 1, 0, 1), bm = AI_BLEND[L.blend];
          if (alpha < 0.999 || bm) {
            // see-through or blended: the layer as one group, so its parts don't show through each other
            const form = await W.stream(`/Type /XObject /Subtype /Form /BBox [0 0 ${aiN(ab.w)} ${aiN(ab.h)}] /Group << /S /Transparency /CS /DeviceRGB >> /Resources RES`, `${flip}\n${ops}`);
            P.forms.push(form);
            blocks.push(`q /${P.gs({ ca: alpha, bm })} gs /${P.name('XObject', 'Fm', form)} Do Q`);
          } else blocks.push(`q ${flip}\n${ops}\nQ`);
        }
        await FX.finish();
      });
      const res = W.add(P.resDict());
      for (const f of P.forms) W.objs[f].dict = W.objs[f].dict.replace('/Resources RES', `/Resources ${res} 0 R`);
      // the design (in its own pixels) goes on the page as one form scaled to the printed size: gradients are laid
      // out in the space of the form they're in, so they land exactly where they do in the design
      const art = await W.stream(`/Type /XObject /Subtype /Form /BBox [0 0 ${aiN(ab.w)} ${aiN(ab.h)}] /Matrix [${aiN(k)} 0 0 ${aiN(k)} 0 0] /Resources ${res} 0 R`, blocks.join('\n'));
      const content = await W.stream('', '/Art Do');
      const pw = aiN(ab.w * k), ph = aiN(ab.h * k);
      kids.push(W.add(`<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 ${pw} ${ph}] /TrimBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Art ${art} 0 R >> >> /Contents ${content} 0 R >>`));
      progress?.((n + 1) / artboards.length);
      await nextFrame();
    }
  } finally { RENDER_EXPORT.on = false; Object.assign(AI_PICTURES, was); }
  W.set(pages, `<< /Type /Pages /Kids [${kids.map((r) => `${r} 0 R`).join(' ')}] /Count ${kids.length} >>`);
  W.set(catalog, `<< /Type /Catalog /Pages ${pages} 0 R >>`);
  const d = new Date(), pad = (v) => String(v).padStart(2, '0');
  const info = W.add(`<< /Title ${aiText(title)} /Creator (Oholio Design) /Producer (Oholio Design) /CreationDate (D:${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}) >>`);
  return new Blob([W.bytes(catalog, info)], { type: 'application/pdf' });
}
/* the PDF: sharp vectors (above); if that ever can't be made, each page as one picture (below) */
async function makePDF(artboards, opts = {}) {
  try { return await buildVectorPDF(artboards, opts); }
  catch (err) { console.error('Vector PDF failed; making it from pictures instead:', err); return buildPDF(artboards, opts); }
}

/* each page as one picture */
async function buildPDF(artboards, { quality, ppi, small, title = 'Oholio Design design', progress } = {}) {
  const old = quality ? PDF_QUALITY[quality] || PDF_QUALITY.print : null;
  if (ppi == null) ppi = old ? old.ppi : 300;
  if (small == null) small = old ? !old.lossless : false;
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
    for (let n = 0; n < artboards.length; n++) {
      const ab = artboards[n];
      const z = exportSizeAB(ab, ppi, 'pdf');
      const tell = (f) => progress?.((n + f) / artboards.length);
      let img, filter, parms = '';
      await withExportDetail(Math.max(z.W, z.H), async () => {
        // Smaller file: JPEG of the whole page (when it fits in one picture; a bigger page is packed losslessly)
        if (small && !needsBands(z.W, z.H)) {
          const raster = renderToCanvas(z.s, { abId: ab.id, transparent: false });
          const flat = newCanvas(raster.width, raster.height);
          const fx = flat.getContext('2d');
          fx.fillStyle = '#ffffff'; fx.fillRect(0, 0, flat.width, flat.height);   // paper has no transparency
          fx.drawImage(raster, 0, 0);
          raster.width = raster.height = 1;
          const b = await canvasToBlob(flat, 'image/jpeg', 0.9);
          flat.width = flat.height = 1;
          if (b) { img = [new Uint8Array(await b.arrayBuffer())]; img.total = img[0].length; filter = '/DCTDecode'; }
          tell(1);
        }
        if (!img) {
          const r = await packedRows(ab, z.s, { alpha: false, white: true, progress: tell });
          img = r.parts; img.total = r.total; filter = '/FlateDecode';
          parms = ` /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns ${z.W} >>`;
        }
      });
      const size = pdfPageSize(ab);
      const ids = { page: next++, content: next++, image: next++ };
      pageIds.push(ids.page);
      pageObjs.push({ ids, img, filter, parms, pw: z.W, ph: z.H, size });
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
    push(`<< /Type /XObject /Subtype /Image /Width ${P.pw} /Height ${P.ph} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Interpolate true /Filter ${P.filter}${P.parms} /Length ${P.img.total} >>\nstream\n`);
    for (const piece of P.img) push(piece);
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
