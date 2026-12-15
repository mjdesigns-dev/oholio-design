/* Oholio Design — opening InDesign files.

   IDML (InDesign Markup, File › Save As › InDesign Markup in InDesign) is InDesign's open format: a zip of XML
   files that holds the whole document. It opens as a design you can edit, the way Affinity opens it:
     · every page → an artboard the same size (1 point = 1 pixel, marked 72 ppi so it prints the same size)
     · text frames → text you can retype, with each paragraph's font, size, weight, color, leading, tracking,
       alignment and spacing; text flows through columns and threaded frames just as it's laid out in InDesign
     · rectangles, ellipses, polygons and lines → shapes and vector paths with their fill, gradient and stroke
     · pictures (photos, PDFs, Illustrator files, PSDs, TIFFs, SVGs) → photos cropped by their frames. Pictures
       saved inside the file come with it; linked pictures are found next to the file, in its Links folder, or
       where the link points
     · master pages (headers, footers, page numbers), groups, hidden layers, opacity, blend modes, drop shadows
   InDesign's own .indd format is closed (only InDesign reads it), so an .indd opens the page previews InDesign
   saves inside it, as pictures, with a note on how to get the editable version. If an .idml with the same name
   is next to it, that opens instead. */
'use strict';

const IDML = { maxPages: 200 };

/* ---------- reading a zip ---------- */
async function idmlInflate(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer());
}
async function idmlReadAll(src, a, b) {
  // the desktop app reads up to 256 MB at a time
  const step = 64 * 1024 * 1024;
  if (b - a <= step) return src.read(a, b);
  const out = new Uint8Array(b - a);
  for (let p = a; p < b; p += step) out.set(await src.read(p, Math.min(b, p + step)), p - a);
  return out;
}
async function idmlZip(src) {
  const size = src.size;
  const tailLen = Math.min(size, 65557);
  const tail = await src.read(size - tailLen, size);
  const dv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  let eo = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (dv.getUint32(i, true) === 0x06054b50) { eo = i; break; }
  if (eo < 0) throw new Error('This isn’t an InDesign Markup (IDML) file.');
  let count = dv.getUint16(eo + 10, true), cdSize = dv.getUint32(eo + 12, true), cdOff = dv.getUint32(eo + 16, true);
  if ((cdOff === 0xffffffff || count === 0xffff) && eo >= 20 && dv.getUint32(eo - 20, true) === 0x07064b50) {
    const z = Number(dv.getBigUint64(eo - 12, true));
    const h = await src.read(z, z + 56), d6 = new DataView(h.buffer, h.byteOffset, h.byteLength);
    count = Number(d6.getBigUint64(32, true)); cdSize = Number(d6.getBigUint64(40, true)); cdOff = Number(d6.getBigUint64(48, true));
  }
  const cd = await idmlReadAll(src, cdOff, cdOff + cdSize);
  const cv = new DataView(cd.buffer, cd.byteOffset, cd.byteLength), td = new TextDecoder();
  const entries = new Map();
  for (let i = 0, p = 0; i < count && p + 46 <= cd.length; i++) {
    if (cv.getUint32(p, true) !== 0x02014b50) break;
    const method = cv.getUint16(p + 10, true);
    let csize = cv.getUint32(p + 20, true), usize = cv.getUint32(p + 24, true), off = cv.getUint32(p + 42, true);
    const nl = cv.getUint16(p + 28, true), xl = cv.getUint16(p + 30, true), cl = cv.getUint16(p + 32, true);
    const name = td.decode(cd.subarray(p + 46, p + 46 + nl));
    for (let x = p + 46 + nl, xe = x + xl; x + 4 <= xe;) {
      const id = cv.getUint16(x, true), sz = cv.getUint16(x + 2, true);
      if (id === 1) {
        let q = x + 4;
        if (usize === 0xffffffff) { usize = Number(cv.getBigUint64(q, true)); q += 8; }
        if (csize === 0xffffffff) { csize = Number(cv.getBigUint64(q, true)); q += 8; }
        if (off === 0xffffffff) off = Number(cv.getBigUint64(q, true));
      }
      x += 4 + sz;
    }
    entries.set(name, { method, csize, usize, off });
    p += 46 + nl + xl + cl;
  }
  const bytes = async (name) => {
    const e = entries.get(name);
    if (!e) return null;
    const lh = await src.read(e.off, e.off + 30), lv = new DataView(lh.buffer, lh.byteOffset, lh.byteLength);
    const start = e.off + 30 + lv.getUint16(26, true) + lv.getUint16(28, true);
    const data = await idmlReadAll(src, start, start + e.csize);
    if (e.method === 0) return data;
    if (e.method === 8) return idmlInflate(data);
    throw new Error('A part of the file is packed in a way Oholio Design can’t read.');
  };
  return { entries, bytes, text: async (n) => { const b = await bytes(n); return b ? new TextDecoder().decode(b) : null; } };
}
const idmlXml = (s) => new DOMParser().parseFromString(s, 'application/xml');

/* ---------- small helpers ---------- */
const idmlNums = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).map(Number);
const idmlMatrix = (el) => { const n = idmlNums(el?.getAttribute?.('ItemTransform')); return n.length === 6 && n.every(Number.isFinite) ? n : [1, 0, 0, 1, 0, 0]; };
const idmlKids = (el, tag) => [...(el?.children || [])].filter((k) => !tag || k.tagName === tag);
const idmlKid = (el, tag) => idmlKids(el, tag)[0] || null;
/* an attribute, or the same setting written as a child of <Properties> */
function idmlGet(el, name) {
  if (!el) return null;
  const a = el.getAttribute?.(name);
  if (a != null) return a;
  const props = idmlKid(el, 'Properties');
  const p = props && idmlKid(props, name);
  if (!p) return null;
  // a list, or a setting held in attributes (like a bullet character): the element itself
  if (p.children.length || (!p.textContent.trim() && [...p.attributes].some((a) => a.name !== 'type'))) return p;
  return p.textContent;
}
const idmlNum = (v, d = 0) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
const idmlBool = (v) => v === true || v === 'true';

/* CMYK → RGB the way PDF viewers show it on screen (pdf.js's approximation of a standard press profile) */
function idmlCmyk(c, m, y, k) {
  const r = 255 + c * (-4.387332384609988 * c + 54.48615194189176 * m + 18.82290502165302 * y + 212.25662451639585 * k - 285.2331026137004) + m * (1.7149763477362134 * m - 5.6096736904047315 * y - 17.873870861415444 * k - 5.497006427196366) + y * (-2.5217340131683033 * y - 21.248923337353073 * k + 17.5119270841813) + k * (-21.86122147463605 * k - 189.48180835922747);
  const g = 255 + c * (8.841041422036149 * c + 60.118027045597366 * m + 6.871425592049007 * y + 31.159100130055922 * k - 79.2970844816548) + m * (-15.310361306967817 * m + 17.575251261109482 * y + 131.35250912493976 * k - 190.9453302588951) + y * (4.444339102852739 * y + 9.8632861493405 * k - 24.86741582555878) + k * (-20.737325471181034 * k - 187.80453709719578);
  const b = 255 + c * (0.8842522430003296 * c + 8.078677503112928 * m + 30.89978309703729 * y - 0.23883238689178934 * k - 14.183576799673286) + m * (10.49593273432072 * m + 63.02378494754052 * y + 50.606957656360734 * k - 112.23884253719248) + y * (0.03296041114873217 * y + 115.60384449646641 * k - 193.58209356861505) + k * (-22.33816807309886 * k - 180.12613974708367);
  return rgbToHex(clamp(r, 0, 255), clamp(g, 0, 255), clamp(b, 0, 255));
}
/* Lab (D50, as InDesign keeps it) → sRGB */
function idmlLab(L, a, b) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const f = (t) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  let X = 0.9642 * f(fx), Y = f(fy), Z = 0.8249 * f(fz);
  // D50 → D65 (Bradford), then XYZ → linear sRGB
  [X, Y, Z] = [0.9555766 * X - 0.0230393 * Y + 0.0631636 * Z, -0.0282895 * X + 1.0099416 * Y + 0.0210077 * Z, 0.0122982 * X - 0.020483 * Y + 1.3299098 * Z];
  const lin = [3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z, -0.969266 * X + 1.8760108 * Y + 0.041556 * Z, 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z];
  const g = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  return rgbToHex(...lin.map((v) => clamp(g(v), 0, 255)));
}

/* ---------- swatches and styles ---------- */
function idmlSwatches(gdoc) {
  const colors = new Map(), tints = new Map(), grads = new Map();
  for (const c of gdoc?.getElementsByTagName('Color') || []) {
    const self = c.getAttribute('Self'), v = idmlNums(c.getAttribute('ColorValue')), sp = c.getAttribute('Space'), model = c.getAttribute('Model');
    let hex = '#000000';
    if (model === 'Registration') hex = '#000000';
    else if (sp === 'RGB' && v.length >= 3) hex = rgbToHex(v[0], v[1], v[2]);
    else if (sp === 'CMYK' && v.length >= 4) hex = idmlCmyk(v[0] / 100, v[1] / 100, v[2] / 100, v[3] / 100);
    else if (sp === 'LAB' && v.length >= 3) hex = idmlLab(v[0], v[1], v[2]);
    if (self === 'Color/Paper') hex = '#ffffff';
    colors.set(self, hex);
  }
  for (const t of gdoc?.getElementsByTagName('Tint') || []) tints.set(t.getAttribute('Self'), { base: t.getAttribute('BaseColor'), tint: idmlNum(t.getAttribute('TintValue'), 100) });
  for (const g of gdoc?.getElementsByTagName('Gradient') || []) {
    grads.set(g.getAttribute('Self'), { type: g.getAttribute('Type') === 'Radial' ? 'radial' : 'linear', stops: [...g.getElementsByTagName('GradientStop')].map((s) => ({ ref: s.getAttribute('StopColor'), at: idmlNum(s.getAttribute('Location')) / 100 })) });
  }
  return { colors, tints, grads };
}
/* a swatch reference → a color (null for None); tint in percent, -1 meaning none */
function idmlColor(ref, tint, ctx, depth = 0) {
  if (!ref || ref === 'Swatch/None' || ref === 'n' || depth > 6) return null;
  const sw = ctx.sw;
  let hex = sw.colors.get(ref);
  if (!hex && sw.tints.has(ref)) { const t = sw.tints.get(ref); hex = idmlColor(t.base, t.tint, ctx, depth + 1); }
  if (!hex && sw.grads.has(ref)) { const g = sw.grads.get(ref); hex = idmlColor(g.stops[0]?.ref, -1, ctx, depth + 1); }
  if (!hex) {
    if (/Black$/.test(ref)) hex = idmlCmyk(0, 0, 0, 1);
    else if (/Paper$/.test(ref)) hex = '#ffffff';
    else return null;
  }
  const t = idmlNum(tint, -1);
  return t >= 0 && t < 100 ? mixHex('#ffffff', hex, t / 100) : hex;
}
/* style lookups: a setting from the element, else its style, else the style it's based on */
function idmlStyleGet(map, ref, name, depth = 0) {
  if (!ref || depth > 12) return null;
  // Based On can name a style without its kind ("$ID/[No paragraph style]")
  const el = map.get(ref) || map.get((map.prefix || '') + ref);
  if (!el) return null;
  const v = idmlGet(el, name);
  if (v != null) return v;
  const base = idmlGet(el, 'BasedOn');
  return base && typeof base === 'string' && base !== ref ? idmlStyleGet(map, base, name, depth + 1) : null;
}
function idmlStyleMaps(sdoc) {
  const maps = { p: Object.assign(new Map(), { prefix: 'ParagraphStyle/' }), c: Object.assign(new Map(), { prefix: 'CharacterStyle/' }), o: Object.assign(new Map(), { prefix: 'ObjectStyle/' }) };
  for (const [tag, m] of [['ParagraphStyle', maps.p], ['CharacterStyle', maps.c], ['ObjectStyle', maps.o]]) {
    for (const s of sdoc?.getElementsByTagName(tag) || []) m.set(s.getAttribute('Self'), s);
  }
  return maps;
}

/* ---------- fonts ---------- */
const idmlNorm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function idmlFont(family, style, ctx) {
  const key = family + '|' + style;
  if (ctx.fonts.has(key)) return ctx.fonts.get(key);
  const st = style || 'Regular';
  // some families carry their weight in the name ("Sharp Grotesk Medium 23" with style Regular)
  const named = /^(regular|roman|normal|book|plain)$/i.test(st.trim()) && /\b(thin|hairline|extra ?light|ultra ?light|light|medium|semi ?bold|demi ?bold|bold|extra ?bold|ultra ?bold|heavy|black)\b/i.exec(family || '');
  const weight = named ? styleToWeight(named[1].replace(/\s+/g, '')) : styleToWeight(st), italic = /italic|oblique|\bit\b/i.test(st);
  let font = null;
  const have = (f) => Fonts.local.has(f) || BUNDLED_FONTS.some((b) => b.name === f) || Fonts.extra.some((b) => b.name === f);
  if (family && have(family)) font = family;
  if (!font && family) {
    const n = idmlNorm(family);
    font = [...Fonts.local.keys(), ...BUNDLED_FONTS.map((b) => b.name), ...Fonts.extra.map((b) => b.name)].find((f) => idmlNorm(f) === n) || null;
  }
  let r;
  if (font) r = { font, weight, italic, exact: true, from: family };
  else {
    const pick = pdfFontChoice({ name: String(family || 'Minion Pro').replace(/\s+/g, '') + '-' + st.replace(/\s+/g, '') });
    r = { font: pick.font, weight, italic, exact: false, from: family || pick.from };
  }
  ctx.fonts.set(key, r);
  return r;
}

/* ---------- text ---------- */
/* every setting that shapes how text looks, for one stretch of a story */
function idmlCharAttrs(pr, cr, ctx) {
  const S = ctx.styles;
  const pref = pr?.getAttribute('AppliedParagraphStyle'), cref = cr?.getAttribute('AppliedCharacterStyle');
  const get = (name) => {
    let v = idmlGet(cr, name);
    if (v == null) v = idmlStyleGet(S.c, cref, name);
    if (v == null) v = idmlGet(pr, name);
    if (v == null) v = idmlStyleGet(S.p, pref, name);
    if (v == null && ctx.textDefaults) v = idmlGet(ctx.textDefaults, name);
    return v;
  };
  const font = get('AppliedFont');
  const lead = get('Leading');
  return {
    family: typeof font === 'string' ? font : 'Minion Pro', style: get('FontStyle') || 'Regular', size: idmlNum(get('PointSize'), 12),
    leading: lead == null || lead === 'Auto' || typeof lead !== 'string' ? null : idmlNum(lead, null), autoLeading: idmlNum(get('AutoLeading'), 120),
    fill: get('FillColor') ?? 'Color/Black', fillTint: get('FillTint'), stroke: get('StrokeColor'), strokeWeight: idmlNum(get('StrokeWeight'), 0),
    tracking: idmlNum(get('Tracking'), 0), caps: get('Capitalization') || 'Normal', underline: idmlBool(get('Underline')), strike: idmlBool(get('StrikeThru')),
  };
}
function idmlParaAttrs(pr, ctx) {
  const S = ctx.styles, pref = pr?.getAttribute('AppliedParagraphStyle');
  const get = (name) => { let v = idmlGet(pr, name); if (v == null) v = idmlStyleGet(S.p, pref, name); if (v == null && ctx.textDefaults) v = idmlGet(ctx.textDefaults, name); return v; };
  const bullet = get('BulletChar');
  return {
    just: get('Justification') || 'LeftAlign', before: idmlNum(get('SpaceBefore')), after: idmlNum(get('SpaceAfter')),
    left: idmlNum(get('LeftIndent')), right: idmlNum(get('RightIndent')), first: idmlNum(get('FirstLineIndent')),
    list: get('BulletsAndNumberingListType') || 'NoList',
    bullet: bullet && typeof bullet !== 'string' ? String.fromCodePoint(idmlNum(bullet.getAttribute?.('BulletCharacterValue'), 8226) || 8226) : '•',
    dropCap: idmlNum(get('DropCapCharacters')),
  };
}
/* a story → paragraphs, each a list of styled runs */
function idmlStoryParas(storyEl, ctx) {
  const paras = [];
  let cur = null;
  const start = (pr) => { cur = { pr, p: idmlParaAttrs(pr, ctx), runs: [] }; paras.push(cur); };
  const add = (text, pr, cr) => {
    if (!text) return;
    if (!cur) start(pr);
    // paragraph settings change only at a paragraph break: a paragraph that hasn't started yet takes the new ones
    else if (cur.pr !== pr && !cur.runs.length) { cur.pr = pr; cur.p = idmlParaAttrs(pr, ctx); }
    const last = cur.runs[cur.runs.length - 1];
    if (last && last.cr === cr) last.text += text; else cur.runs.push({ text, cr, pr });
  };
  const walk = (node, pr, cr) => {
    for (const n of node.childNodes) {
      if (n.nodeType !== 1) continue;
      const t = n.tagName;
      if (t === 'ParagraphStyleRange') walk(n, n, cr);
      else if (t === 'CharacterStyleRange') walk(n, pr, n);
      else if (t === 'Content') {
        let s = '';
        for (const c of n.childNodes) {
          if (c.nodeType === 3 || c.nodeType === 4) s += c.nodeValue;
          else if (c.nodeType === 7 && c.target === 'ACE') {
            const code = parseInt(c.data, 10);
            if (code === 18 || code === 19) s += '\uE018';       // the page number (filled in per page)
            else if (code === 8) s += '\u2003';
          }
        }
        add(s.replace(/[\uFEFF\u200B]/g, '').replace(/\u2028/g, '\n').replace(/\t/g, '\u2003'), pr, cr);
      } else if (t === 'Br') {
        if (!cur) start(pr);
        start(pr);
      } else if (t === 'Table') {
        ctx.notes.add('tables (their text comes in line by line)');
        for (const cell of n.getElementsByTagName('Cell')) { walk(cell, pr, cr); start(pr); }
      } else if (/^(Rectangle|Oval|Polygon|GraphicLine|Group|TextFrame|Image|PDF|EPS|SVG)$/.test(t)) {
        ctx.notes.add('pictures and shapes placed inside text');
      } else if (!/^(Properties|Footnote|Note|HiddenText|Change|StoryPreference|InCopyExportOption)$/.test(t)) walk(n, pr, cr);
    }
  };
  walk(storyEl, null, null);
  // a Br at the very end leaves an empty paragraph InDesign doesn't show
  while (paras.length && !paras[paras.length - 1].runs.length) paras.pop();
  return paras;
}
/* Oholio text settings for a run's attributes, at the frame's scale */
function idmlTextProps(a, ctx, s = 1) {
  const f = idmlFont(a.family, a.style, ctx);
  const lead = a.leading != null ? a.leading : a.size * a.autoLeading / 100;
  let color = idmlColor(a.fill, a.fillTint, ctx);
  if (!color) color = idmlColor(a.stroke, -1, ctx) || '#000000';
  return {
    font: f.font, weight: f.weight, italic: f.italic, size: Math.max(0.5, Math.round(a.size * s * 100) / 100), color,
    tracking: Math.round(a.tracking), lineHeight: Math.round(clamp(lead / Math.max(a.size, 0.1), 0.3, 6) * 1000) / 1000,
    upper: a.caps === 'AllCaps', underline: a.underline, strike: a.strike, _lead: lead * s, _exact: f.exact, _from: f.from,
  };
}
const idmlPropsKey = (p) => [p.font, p.weight, p.italic, p.size, p.color, p.tracking, p.upper, p.underline, p.strike].join('|');
const idmlAlign = (j) => (/^Center/.test(j) && !/Justified/.test(j) ? 'center' : /^Right/.test(j) && !/Justified/.test(j) ? 'right' : /Justified/.test(j) ? 'justify' : 'left');

/* text frame settings: columns, insets, first baseline, vertical alignment */
function idmlFramePrefs(el, ctx) {
  const os = el.getAttribute('AppliedObjectStyle');
  const own = idmlKid(el, 'TextFramePreference');
  const styleEl = os && ctx.styles.o.get(os);
  const fromStyle = (name) => { let e = styleEl, d = 0; while (e && d++ < 10) { const t = idmlKid(e, 'TextFramePreference'); const v = t && idmlGet(t, name); if (v != null) return v; const b = idmlGet(e, 'BasedOn'); e = typeof b === 'string' ? ctx.styles.o.get(b) : null; } return null; };
  const get = (name) => { const v = own && idmlGet(own, name); return v != null ? v : fromStyle(name); };
  let inset = get('InsetSpacing');
  let ins = [0, 0, 0, 0];
  if (inset && typeof inset !== 'string') ins = [...inset.children].map((c) => idmlNum(c.textContent));
  else if (typeof inset === 'string') { const n = idmlNums(inset); ins = n.length === 4 ? n : n.length === 1 ? [n[0], n[0], n[0], n[0]] : ins; }
  return {
    cols: Math.max(1, Math.round(idmlNum(get('TextColumnCount'), 1))), gutter: idmlNum(get('TextColumnGutter'), 12), ins,
    vj: get('VerticalJustification') || 'TopAlign', ignoreWrap: idmlBool(get('IgnoreWrap')), fbo: get('FirstBaselineOffset') || 'AscentOffset', minFbo: idmlNum(get('MinimumFirstBaselineOffset')),
  };
}

/* ---------- geometry ---------- */
function idmlInnerSubs(el) {
  const subs = [];
  // only this item's own outline (Properties › PathGeometry), not the clipping path of a picture inside it
  const geo = idmlKid(idmlKid(el, 'Properties'), 'PathGeometry');
  for (const g of idmlKids(geo, 'GeometryPathType')) {
    const nodes = [...g.getElementsByTagName('PathPointType')].map((p) => {
      const [x, y] = idmlNums(p.getAttribute('Anchor')), [ix, iy] = idmlNums(p.getAttribute('LeftDirection')), [ox, oy] = idmlNums(p.getAttribute('RightDirection'));
      return { x, y, ix: ix ?? x, iy: iy ?? y, ox: ox ?? x, oy: oy ?? y };
    });
    if (nodes.length) subs.push({ closed: g.getAttribute('PathOpen') !== 'true', nodes });
  }
  return subs;
}
function idmlMapSubs(subs, M) {
  return subs.map((s) => ({ closed: s.closed, nodes: s.nodes.map((n) => { const [x, y] = pap(M, n.x, n.y), [ix, iy] = pap(M, n.ix, n.iy), [ox, oy] = pap(M, n.ox, n.oy); return { x, y, ix, iy, ox, oy }; }) }));
}
function idmlBox(subs) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of subs) for (const n of s.nodes) for (const [x, y] of [[n.x, n.y], [n.ix, n.iy], [n.ox, n.oy]]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}
function idmlPath2D(subs) {
  const p = new Path2D();
  for (const s of subs) {
    const ns = s.nodes;
    if (!ns.length) continue;
    p.moveTo(ns[0].x, ns[0].y);
    for (let i = 1; i < ns.length; i++) p.bezierCurveTo(ns[i - 1].ox, ns[i - 1].oy, ns[i].ix, ns[i].iy, ns[i].x, ns[i].y);
    if (s.closed) { const a = ns[ns.length - 1], b = ns[0]; p.bezierCurveTo(a.ox, a.oy, b.ix, b.iy, b.x, b.y); p.closePath(); }
  }
  return p;
}
/* a plain turn (no stretch, slant or flip): { scale, rot } */
function idmlPlain(M) {
  const sx = Math.hypot(M[0], M[1]), sy = Math.hypot(M[2], M[3]);
  if (!sx || !sy || M[0] * M[3] - M[1] * M[2] <= 0) return null;
  if (Math.abs(M[0] * M[2] + M[1] * M[3]) / (sx * sy) > 0.01) return null;
  return { sx, sy, rot: Math.atan2(M[1], M[0]) / DEG };
}

/* ---------- item settings ---------- */
function idmlItemGet(el, name, ctx) {
  const v = el.getAttribute(name);
  if (v != null) return v;
  const os = el.getAttribute('AppliedObjectStyle');
  return os ? idmlStyleGet(ctx.styles.o, os, name) : null;
}
function idmlFill(el, ctx, box) {
  const ref = idmlItemGet(el, 'FillColor', ctx);
  if (!ref || ref === 'Swatch/None') return null;
  const g = ctx.sw.grads.get(ref);
  if (g) {
    const stops = g.stops.map((s) => ({ at: clamp(s.at, 0, 1), color: idmlColor(s.ref, -1, ctx) || '#ffffff', alpha: 1 })).sort((a, b) => a.at - b.at);
    if (!stops.length) return null;
    const A = idmlNum(el.getAttribute('GradientFillAngle'));
    const fill = { type: g.type, color: stops[0].color, color2: stops[stops.length - 1].color, angle: Math.round(90 + A) };
    if (stops.length > 2 || stops[0].at > 0 || stops[stops.length - 1].at < 1) fill.stops = stops;
    void box;
    return fill;
  }
  const hex = idmlColor(ref, idmlItemGet(el, 'FillTint', ctx), ctx);
  return hex ? { type: 'solid', color: hex, color2: hex, angle: 90 } : null;
}
function idmlStroke(el, ctx) {
  const ref = idmlItemGet(el, 'StrokeColor', ctx);
  const w = idmlNum(idmlItemGet(el, 'StrokeWeight', ctx), 0);
  if (!ref || ref === 'Swatch/None' || w <= 0) return null;
  const color = idmlColor(ref, idmlItemGet(el, 'StrokeTint', ctx), ctx);
  if (!color) return null;
  const type = idmlItemGet(el, 'StrokeType', ctx) || '';
  return { color, w, align: idmlItemGet(el, 'StrokeAlignment', ctx) || 'CenterAlignment', dash: /Dash/i.test(type) ? 3 : /Dot/i.test(type) ? 1 : 0, cap: /Round/.test(idmlItemGet(el, 'EndCap', ctx) || '') ? 'round' : /Projecting/.test(idmlItemGet(el, 'EndCap', ctx) || '') ? 'square' : 'butt', join: /Round/.test(idmlItemGet(el, 'EndJoin', ctx) || '') ? 'round' : /Bevel/.test(idmlItemGet(el, 'EndJoin', ctx) || '') ? 'bevel' : 'miter' };
}
const IDML_BLEND = { Normal: 'source-over', Multiply: 'multiply', Screen: 'screen', Overlay: 'overlay', SoftLight: 'soft-light', HardLight: 'hard-light', ColorDodge: 'color-dodge', ColorBurn: 'color-burn', Darken: 'darken', Lighten: 'lighten', Difference: 'difference', Exclusion: 'exclusion', Hue: 'hue', Saturation: 'saturation', Color: 'color', Luminosity: 'luminosity' };
/* opacity, blend mode and drop shadow (Effects in InDesign) */
function idmlLook(el, ctx) {
  const t = idmlKid(el, 'TransparencySetting');
  const b = t && idmlKid(t, 'BlendingSetting');
  const d = t && idmlKid(t, 'DropShadowSetting');
  const out = { opacity: b ? idmlNum(b.getAttribute('Opacity'), 100) / 100 : 1, blend: IDML_BLEND[b?.getAttribute('BlendMode')] || 'source-over', shadow: null };
  if (d && d.getAttribute('Mode') === 'Drop') {
    const x = idmlNum(d.getAttribute('XOffset'), 7), y = idmlNum(d.getAttribute('YOffset'), 7);
    out.shadow = { color: idmlColor(d.getAttribute('EffectColor') || 'Color/Black', -1, ctx) || '#000000', opacity: Math.round(idmlNum(d.getAttribute('Opacity'), 75)), blur: idmlNum(d.getAttribute('Size'), 5), distance: Math.hypot(x, y), angle: Math.atan2(y, x) / DEG };
  }
  if (t && [...t.children].some((k) => /Setting$/.test(k.tagName) && !/^(BlendingSetting|DropShadowSetting)$/.test(k.tagName) && (k.getAttribute('Applied') === 'true' || (k.getAttribute('Mode') && k.getAttribute('Mode') !== 'None')))) ctx.notes.add('some InDesign effects (glows, feathers, bevels)');
  return out;
}

/* ---------- pictures ---------- */
/* a minimal TIFF reader (no compression, LZW, PackBits or Deflate; 8 or 16 bits; gray, RGB or CMYK) → ImageData */
async function idmlTiff(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const le = u8[0] === 0x49;
  const U16 = (o) => dv.getUint16(o, le), U32 = (o) => dv.getUint32(o, le);
  const ifd = U32(4), n = U16(ifd), tags = {};
  for (let i = 0; i < n; i++) {
    const o = ifd + 2 + i * 12, tag = U16(o), type = U16(o + 2), count = U32(o + 4);
    const sz = { 1: 1, 3: 2, 4: 4, 16: 8 }[type] || 1;
    const at = count * sz > 4 ? U32(o + 8) : o + 8;
    const vals = [];
    for (let k = 0; k < Math.min(count, 1 << 16); k++) vals.push(type === 3 ? U16(at + k * 2) : type === 4 ? U32(at + k * 4) : type === 16 ? Number(dv.getBigUint64(at + k * 8, le)) : u8[at + k]);
    tags[tag] = vals;
  }
  const W = tags[256]?.[0], H = tags[257]?.[0], bps = tags[258]?.[0] || 1, comp = tags[259]?.[0] || 1, photo = tags[262]?.[0] ?? 2;
  const spp = tags[277]?.[0] || 1, pred = tags[317]?.[0] || 1, planar = tags[284]?.[0] || 1, extra = tags[338]?.[0];
  if (!W || !H || (bps !== 8 && bps !== 16) || planar !== 1 || ![1, 5, 8, 32946, 32773].includes(comp)) throw new Error('unsupported TIFF');
  const tiled = !!tags[322];
  const tw = tiled ? tags[322][0] : W, th = tiled ? tags[323][0] : (tags[278]?.[0] || H);
  const offs = tiled ? tags[324] : tags[273], cnts = tiled ? tags[325] : tags[279];
  const bpp = spp * (bps / 8);
  const lzw = (src, outLen) => {
    const out = new Uint8Array(outLen); let op = 0;
    let dict = [], bits = 9, buf = 0, bl = 0, prev = null, p = 0;
    const reset = () => { dict = []; for (let i = 0; i < 256; i++) dict[i] = [i]; dict[256] = null; dict[257] = null; bits = 9; };
    reset();
    while (p < src.length || bl >= bits) {
      while (bl < bits && p < src.length) { buf = (buf << 8) | src[p++]; bl += 8; }
      if (bl < bits) break;
      const code = (buf >>> (bl - bits)) & ((1 << bits) - 1); bl -= bits;
      if (code === 256) { reset(); prev = null; continue; }
      if (code === 257) break;
      let entry = dict[code];
      if (!entry) entry = prev ? prev.concat(prev[0]) : [];
      for (const b of entry) { if (op < outLen) out[op++] = b; }
      if (prev) dict.push(prev.concat(entry[0]));
      prev = entry;
      if (dict.length + 1 >= (1 << bits) && bits < 12) bits++;
    }
    return out;
  };
  const packbits = (src, outLen) => { const out = new Uint8Array(outLen); let i = 0, o = 0; while (i < src.length && o < outLen) { const c = (src[i++] << 24) >> 24; if (c >= 0) { for (let k = 0; k <= c; k++) out[o++] = src[i++]; } else if (c !== -128) { const v = src[i++]; for (let k = 0; k < 1 - c; k++) out[o++] = v; } } return out; };
  const inflateZ = async (src) => new Uint8Array(await new Response(new Blob([src]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const img = new ImageData(W, H), d = img.data;
  const across = tiled ? Math.ceil(W / tw) : 1;
  for (let s = 0; s < offs.length; s++) {
    const raw = u8.subarray(offs[s], offs[s] + cnts[s]);
    const rows = Math.min(th, tiled ? th : H - s * th), len = tw * rows * bpp;
    let px = comp === 1 ? raw : comp === 5 ? lzw(raw, tw * th * bpp) : comp === 32773 ? packbits(raw, tw * th * bpp) : await inflateZ(raw);
    if (pred === 2 && bps === 8) { px = new Uint8Array(px); for (let r = 0; r < th; r++) for (let x = spp; x < tw * spp; x++) px[r * tw * spp + x] = (px[r * tw * spp + x] + px[r * tw * spp + x - spp]) & 255; }
    const ox = tiled ? (s % across) * tw : 0, oy = tiled ? Math.floor(s / across) * th : s * th;
    void len;
    for (let r = 0; r < th; r++) {
      const y = oy + r; if (y >= H) break;
      for (let x = 0; x < tw; x++) {
        const X = ox + x; if (X >= W) break;
        const i = (r * tw + x) * bpp, o = (y * W + X) * 4;
        const v = (k) => (bps === 16 ? px[i + k * 2 + (le ? 1 : 0)] : px[i + k]);
        if (photo === 5 && spp >= 4) { const hex = idmlCmyk(v(0) / 255, v(1) / 255, v(2) / 255, v(3) / 255); d[o] = parseInt(hex.slice(1, 3), 16); d[o + 1] = parseInt(hex.slice(3, 5), 16); d[o + 2] = parseInt(hex.slice(5, 7), 16); d[o + 3] = 255; }
        else if (spp >= 3) { d[o] = v(0); d[o + 1] = v(1); d[o + 2] = v(2); d[o + 3] = spp >= 4 && extra != null ? v(3) : 255; }
        else { const g = photo === 0 ? 255 - v(0) : v(0); d[o] = d[o + 1] = d[o + 2] = g; d[o + 3] = spp === 2 ? v(1) : 255; }
      }
    }
  }
  return img;
}
/* InDesign's own container for pictures pasted in: a 20-byte header, then raw pixels */
function idmlEpsImage(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const row = dv.getUint32(8, true), W = dv.getUint32(12, true), H = dv.getUint32(16, true), bits = dv.getUint32(20, true), ch = dv.getUint32(24, true);
  if (!W || !H || bits !== 8 || row < W * ch || 28 + row * H > u8.length) throw new Error('unsupported pasted picture');
  const img = new ImageData(W, H), d = img.data;
  for (let y = 0; y < H; y++) {
    const r = 28 + y * row;
    for (let x = 0; x < W; x++) {
      const i = r + x * ch, o = (y * W + x) * 4;
      if (ch >= 3) { d[o] = u8[i]; d[o + 1] = u8[i + 1]; d[o + 2] = u8[i + 2]; d[o + 3] = ch >= 4 ? u8[i + 3] : 255; }
      else { d[o] = d[o + 1] = d[o + 2] = u8[i]; d[o + 3] = 255; }
    }
  }
  return img;
}
function idmlB64(s) {
  const clean = String(s || '').replace(/[^A-Za-z0-9+/=]/g, '');
  if (Uint8Array.fromBase64) { try { return Uint8Array.fromBase64(clean); } catch (_) { /* below */ } }
  const bin = atob(clean), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}
const idmlSig = (u8, ...sig) => sig.every((b, i) => u8[i] === b);
/* a PDF or Illustrator file's page as a picture, at `k` pixels per point */
async function idmlPdfCanvas(u8, pageNo, k) {
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({ data: u8, isEvalSupported: false, verbosity: 0, useSystemFonts: true, stopAtErrors: false });
  const doc = await task.promise;
  try {
    const page = await doc.getPage(clamp(pageNo || 1, 1, doc.numPages));
    const vp1 = page.getViewport({ scale: 1 });
    const scale = Math.max(0.05, Math.min(k, 8192 / Math.max(vp1.width, vp1.height), Math.sqrt(36e6 / (vp1.width * vp1.height))));
    const vp = page.getViewport({ scale });
    const c = newCanvas(Math.max(1, Math.ceil(vp.width)), Math.max(1, Math.ceil(vp.height)));
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp, background: 'rgba(0,0,0,0)' }).promise;
    return { image: c, w: vp1.width, h: vp1.height };
  } finally { try { await task.destroy(); } catch (_) { /* closed */ } }
}
/* the picture inside a graphic element, as something drawable that covers its GraphicBounds */
async function idmlPicture(g, ctx, k) {
  const tag = g.tagName;
  const link = idmlKid(g, 'Link');
  const uri = link?.getAttribute('LinkResourceURI') || '';
  let nameOf = uri.split(/[\\/]/).pop() || tag;
  try { nameOf = decodeURIComponent(nameOf); } catch (_) { /* as written */ }
  const contents = idmlKid(idmlKid(g, 'Properties'), 'Contents');
  let bytes = null;
  if (contents && contents.textContent.length > 16) bytes = idmlB64(contents.textContent);
  if (!bytes && uri && ctx.links[uri]) {
    try { const f = ctx.links[uri]; bytes = await idmlReadAll(pdfSourceFromPath(f.path, f.size), 0, f.size); } catch (err) { console.warn('link', err); }
  }
  if (!bytes) { ctx.missing.add(nameOf); return null; }
  const pageNo = idmlNum(idmlKid(g, 'PDFAttribute')?.getAttribute('PageNumber'), 1);
  try {
    if (idmlSig(bytes, 0x45, 0x50, 0x53, 0x49, 0x6d, 0x61, 0x67, 0x65)) { const img = idmlEpsImage(bytes); const c = newCanvas(img.width, img.height); c.getContext('2d').putImageData(img, 0, 0); return { image: c }; }
    if (idmlSig(bytes, 0x25, 0x50, 0x44, 0x46) || /\.(pdf|ai)$/i.test(nameOf) && bytes.indexOf(0x25) < 1024) {
      const at = idmlFind(bytes, '%PDF');
      if (at >= 0) return await idmlPdfCanvas(at ? bytes.subarray(at) : bytes, pageNo, k);
    }
    if (idmlSig(bytes, 0x49, 0x49, 0x2a, 0) || idmlSig(bytes, 0x4d, 0x4d, 0, 0x2a)) { const img = await idmlTiff(bytes); const c = newCanvas(img.width, img.height); c.getContext('2d').putImageData(img, 0, 0); return { image: c }; }
    if (idmlSig(bytes, 0x38, 0x42, 0x50, 0x53)) {
      const ag = await loadAgPsd();
      const psd = ag.readPsd(bytes, { skipLayerImageData: true, skipThumbnail: true, skipLinkedFilesData: true });
      if (psd.canvas) return { image: psd.canvas };
    }
    if (idmlSig(bytes, 0xc5, 0xd0, 0xd3, 0xc6)) {
      // an EPS with a TIFF preview inside: the preview
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const to = dv.getUint32(20, true), tl = dv.getUint32(24, true);
      if (to && tl) { const img = await idmlTiff(bytes.subarray(to, to + tl)); const c = newCanvas(img.width, img.height); c.getContext('2d').putImageData(img, 0, 0); ctx.notes.add('EPS pictures (their preview is used)'); return { image: c }; }
      ctx.missing.add(nameOf + ' (EPS)'); return null;
    }
    const isSvg = tag === 'SVG' || /\.svg$/i.test(nameOf) || /^\s*<(\?xml|svg)/.test(new TextDecoder().decode(bytes.subarray(0, 200)));
    const blob = new Blob([bytes], { type: isSvg ? 'image/svg+xml' : '' });
    if (isSvg) {
      const url = URL.createObjectURL(blob);
      try { const im = new Image(); im.src = url; await im.decode(); return { image: im }; } finally { setTimeout(() => URL.revokeObjectURL(url), 30000); }
    }
    return { image: await createImageBitmap(blob) };
  } catch (err) {
    console.warn('picture', nameOf, err);
    ctx.missing.add(nameOf);
    return null;
  }
}
function idmlFind(u8, s) {
  const max = Math.min(u8.length - s.length, 4096);
  outer: for (let i = 0; i <= max; i++) { for (let j = 0; j < s.length; j++) if (u8[i + j] !== s.charCodeAt(j)) continue outer; return i; }
  return -1;
}

/* ---------- building layers ---------- */
function idmlShapeLayers(el, M, ctx, opt) {
  const inner = idmlInnerSubs(el);
  if (!inner.length) return [];
  const subs = idmlMapSubs(inner, M);
  const box = idmlBox(subs);
  if (!box) return [];
  const fill = idmlFill(el, ctx, box), st = idmlStroke(el, ctx);
  if (!fill && !st && !opt.always) return [];
  const tag = el.tagName, plain = idmlPlain(M), ib = idmlBox(inner);
  const n0 = inner[0].nodes;
  const straight = inner.length === 1 && n0.every((n) => n.ix === n.x && n.iy === n.y && n.ox === n.x && n.oy === n.y);
  const rectish = tag === 'Rectangle' && straight && n0.length === 4 && n0.every((n) => Math.abs(n.x - ib.x) < 0.01 || Math.abs(n.x - ib.x - ib.w) < 0.01) && n0.every((n) => Math.abs(n.y - ib.y) < 0.01 || Math.abs(n.y - ib.y - ib.h) < 0.01);
  const radius = /Rounded/.test(idmlItemGet(el, 'TopLeftCornerOption', ctx) || idmlItemGet(el, 'CornerOption', ctx) || '') ? idmlNum(idmlItemGet(el, 'TopLeftCornerRadius', ctx) ?? idmlItemGet(el, 'CornerRadius', ctx), 0) : 0;
  const out = [];
  const name = (el.getAttribute('Name') && el.getAttribute('Name') !== '$ID/' ? el.getAttribute('Name') : null);
  if ((rectish || tag === 'Oval') && plain && inner.length === 1) {
    // a rectangle or ellipse: a shape you can resize and round, turned like the original
    let w = ib.w * plain.sx, h = ib.h * plain.sy, sw = st ? st.w : 0;
    // InDesign strokes can sit inside or outside the edge; here a stroke is centered, so the shape moves in or out
    const grow = st ? (st.align === 'InsideAlignment' ? -sw : st.align === 'OutsideAlignment' ? sw : 0) : 0;
    const [cx, cy] = pap(M, ib.x + ib.w / 2, ib.y + ib.h / 2);
    if (st && grow && fill) {
      // the fill keeps the original edge; the stroke goes on its own shape
      const f = makeShapeLayer(tag === 'Oval' ? 'ellipse' : 'rect', { w, h, radius: radius * plain.sx, fill, stroke: '#000000', strokeWidth: 0 });
      Object.assign(f, { cx, cy, rot: Math.round(plain.rot * 100) / 100, name: name || f.name });
      out.push(f);
      const s = makeShapeLayer(tag === 'Oval' ? 'ellipse' : 'rect', { w: Math.max(0.5, w + grow), h: Math.max(0.5, h + grow), radius: Math.max(0, radius * plain.sx + grow / 2), fill: { type: 'none', color: '#000000', color2: '#000000', angle: 90 }, stroke: st.color, strokeWidth: sw });
      Object.assign(s, { cx, cy, rot: Math.round(plain.rot * 100) / 100, name: (name || s.name) + ' border' });
      out.push(s);
      return out;
    }
    w += grow; h += grow;
    const L = makeShapeLayer(tag === 'Oval' ? 'ellipse' : 'rect', { w: Math.max(0.5, w), h: Math.max(0.5, h), radius: Math.max(0, radius * plain.sx + grow / 2), fill: fill || { type: 'none', color: '#000000', color2: '#000000', angle: 90 }, stroke: st ? st.color : '#000000', strokeWidth: sw });
    Object.assign(L, { cx, cy, rot: Math.round(plain.rot * 100) / 100, name: name || L.name });
    out.push(L);
    return out;
  }
  // anything else: a vector path in the same spot
  const paths = [makePath(subs, { fill: fill ? JSON.parse(JSON.stringify(fill)) : null, stroke: st ? st.color : null, strokeWidth: st ? st.w : 0, cap: st?.cap || 'butt', join: st?.join || 'miter', dash: st?.dash || 0, rule: subs.length > 1 ? 'evenodd' : 'nonzero' })];
  const w = Math.max(box.w, 1), h = Math.max(box.h, 1);
  for (const p of paths) mapNodes(p.sub, (x, y) => [x - box.x + (w - box.w) / 2, y - box.y + (h - box.h) / 2]);
  out.push(makeVectorLayer({ paths, vw: w, vh: h, w, h, cx: box.x + box.w / 2, cy: box.y + box.h / 2, name: name || (tag === 'GraphicLine' ? 'Line' : 'Shape') }));
  return out;
}
/* a frame's picture → a photo layer: drawn into the frame (cropped by it), at the picture's own detail */
async function idmlPictureLayer(frame, g, M, ctx) {
  const Mg = pm(M, idmlMatrix(g));
  const gbEl = idmlKid(idmlKid(g, 'Properties'), 'GraphicBounds');
  const clipSubs = idmlMapSubs(idmlInnerSubs(frame), M);
  const fb = idmlBox(clipSubs);
  if (!fb || !gbEl) return null;
  const gb = { l: idmlNum(gbEl.getAttribute('Left')), t: idmlNum(gbEl.getAttribute('Top')), r: idmlNum(gbEl.getAttribute('Right')), b: idmlNum(gbEl.getAttribute('Bottom')) };
  const quad = [[gb.l, gb.t], [gb.r, gb.t], [gb.r, gb.b], [gb.l, gb.b]].map(([x, y]) => pap(Mg, x, y));
  const qx = quad.map((q) => q[0]), qy = quad.map((q) => q[1]);
  const x0 = Math.max(fb.x, Math.min(...qx)), y0 = Math.max(fb.y, Math.min(...qy)), x1 = Math.min(fb.x + fb.w, Math.max(...qx)), y1 = Math.min(fb.y + fb.h, Math.max(...qy));
  if (x1 - x0 < 0.25 || y1 - y0 < 0.25) return null;
  const gw = Math.max(1e-3, gb.r - gb.l), gh = Math.max(1e-3, gb.b - gb.t), gs = pscale(Mg);
  // detail: the picture's own pixels per point, up to 4 (like opening an Illustrator file), within 8,192 px
  const pic = await idmlPicture(g, ctx, 4 / Math.max(gs, 1e-3));
  if (!pic) return null;
  const natW = pic.image.width || pic.image.naturalWidth || 1, natH = pic.image.height || pic.image.naturalHeight || 1;
  // A photo covers its GraphicBounds. A PDF page covers its whole page: InDesign writes a placed PDF's crop
  // (GraphicBounds) in the PDF's own bottom-up coordinates, so the page sits Top + Bottom - height down
  const dst = pic.w ? { x: 0, y: gb.t + gb.b - pic.h, w: pic.w, h: pic.h } : { x: gb.l, y: gb.t, w: gw, h: gh };
  let k = Math.min(4, Math.max(0.25, natW / (dst.w * gs)));
  const bw = x1 - x0, bh = y1 - y0;
  k = Math.min(k, 8192 / Math.max(bw, bh), Math.sqrt(30e6 / (bw * bh)));
  const c = newCanvas(Math.max(1, Math.round(bw * k)), Math.max(1, Math.round(bh * k))), x = c.getContext('2d');
  x.scale(c.width / bw, c.height / bh); x.translate(-x0, -y0);
  x.clip(idmlPath2D(clipSubs));
  x.transform(...Mg);
  x.beginPath(); x.rect(gb.l, gb.t, gw, gh); x.clip();
  x.imageSmoothingQuality = 'high';
  x.drawImage(pic.image, 0, 0, natW, natH, dst.x, dst.y, dst.w, dst.h);
  if (pic.image.close) pic.image.close();
  const L = makeImageLayer(c, (frame.getAttribute('Name') && frame.getAttribute('Name') !== '$ID/' ? frame.getAttribute('Name') : null) || 'Photo', false);
  L.w = bw; L.h = bh; L.cx = x0 + bw / 2; L.cy = y0 + bh / 2;
  c.__hasAlpha = hasTransparency(c);
  return L;
}

/* ---------- laying out text ---------- */
/* the heights InDesign measures a frame's first line from: a "d" (Ascent), an "H" (Cap Height), an "x" (x Height),
   and how far a "p" hangs below the line */
function idmlMetrics(props) {
  _mc.font = fontCss(props, props.size);
  const m = (ch, k) => _mc.measureText(ch)[k] || 0;
  return { d: m('d', 'actualBoundingBoxAscent') || props.size * 0.72, H: m('H', 'actualBoundingBoxAscent') || props.size * 0.7, x: m('x', 'actualBoundingBoxAscent') || props.size * 0.48, p: m('p', 'actualBoundingBoxDescent') || props.size * 0.22 };
}
/* Flows a story through its frames: paragraph by paragraph, line by line, into each column of each frame, the
   way InDesign sets it: a column takes lines while their baselines are inside it, then the text moves on to the
   next column or threaded frame. Objects with text wrap push lines aside (they narrow), or past them when there's
   no room beside. Returns the text pieces for each frame. */
function idmlFlowStory(paras, frames, ctx, pageNo) {
  const out = frames.map(() => []);
  let fi = 0, col = 0, prevBase = null, prevAfter = 0, overset = false, column = [], num = 0;
  const colRect = () => {
    const f = frames[fi], p = f.prefs, s = f.s;
    const x0 = (f.ib.x + p.ins[1]) * s, x1 = (f.ib.x + f.ib.w - p.ins[3]) * s;
    const cw = (x1 - x0 - (p.cols - 1) * p.gutter * s) / p.cols;
    return { x: x0 + col * (cw + p.gutter * s), w: Math.max(1, cw), top: (f.ib.y + p.ins[0]) * s, bottom: (f.ib.y + f.ib.h - p.ins[2]) * s };
  };
  // the page's text-wrap objects, in this frame's own space
  const wrapsOf = (f) => {
    if (f._wraps) return f._wraps;
    const inv = pinv(f.M2);
    f._wraps = f.prefs.ignoreWrap || !inv ? [] : (f.page.wraps || []).filter((w) => w.el !== f.el && !f.el.contains(w.el) && !w.el.contains(f.el)).map((w) => {
      const pts = [[w.x0, w.y0], [w.x1, w.y0], [w.x1, w.y1], [w.x0, w.y1]].map(([x, y]) => pap(inv, x, y));
      return { mode: w.mode, x0: Math.min(...pts.map((q) => q[0])), x1: Math.max(...pts.map((q) => q[0])), y0: Math.min(...pts.map((q) => q[1])), y1: Math.max(...pts.map((q) => q[1])) };
    });
    return f._wraps;
  };
  // the stretch of the column a line can use: [x0, x1]; null when it's blocked; 'end' when the column stops here
  const freeAt = (r, top, bot, size) => {
    let segs = [[r.x, r.x + r.w]];
    for (const w of wrapsOf(frames[fi])) {
      if (w.y1 <= top || w.y0 >= bot || w.x1 <= r.x || w.x0 >= r.x + r.w) continue;
      if (w.mode === 'NextColumnTextWrap') return 'end';
      if (w.mode === 'JumpObjectTextWrap') return null;
      segs = segs.flatMap(([a, b]) => { const o = []; if (w.x0 > a) o.push([a, Math.min(b, w.x0)]); if (w.x1 < b) o.push([Math.max(a, w.x1), b]); return o; });
    }
    if (!segs.length) return null;
    const best = segs.reduce((m, q) => (q[1] - q[0] > m[1] - m[0] ? q : m));
    return best[1] - best[0] >= Math.min(r.w, size * 3) - 0.01 ? best : null;
  };
  // Align: Center / Bottom in a frame's Text Frame Options moves the column's text down
  const endColumn = () => {
    const f = frames[fi];
    if (f && column.length) {
      const r = colRect(), last = column[column.length - 1];
      const slack = r.bottom - (last.lastBase + last.desc);
      const shift = slack > 0 ? (f.prefs.vj === 'CenterAlign' ? slack / 2 : f.prefs.vj === 'BottomAlign' ? slack : 0) : 0;
      if (shift) for (const pc of column) { pc.base += shift; pc.lastBase += shift; }
    }
    column = [];
  };
  const next = () => {
    endColumn();
    if (col + 1 < frames[fi].prefs.cols) col++; else { fi++; col = 0; }
    prevBase = null;
    if (fi >= frames.length) overset = true;
  };
  // where a column's first baseline sits (Text Frame Options › Baseline Options › First Baseline Offset)
  const firstBase = (mt, lead, size, r) => {
    const f = frames[fi], p = f.prefs, s = f.s;
    let off = p.fbo === 'LeadingOffset' ? lead : p.fbo === 'CapHeight' ? mt.H : p.fbo === 'XHeight' ? mt.x : p.fbo === 'EmboxHeight' ? size * 0.88 : p.fbo === 'FixedHeight' ? p.minFbo * s : mt.d;
    if (p.minFbo && p.fbo !== 'FixedHeight') off = Math.max(off, p.minFbo * s);
    return r.top + off;
  };
  const clean = (pr) => { const q = { ...pr }; delete q._lead; delete q._exact; delete q._from; return q; };
  for (const para of paras) {
    if (overset) break;
    const s = frames[fi].s, p = para.p;
    // the paragraph's text and its main style (the one most of its letters use)
    const styled = para.runs.map((r) => ({ text: r.text.replace(//g, pageNo ?? '#'), props: idmlTextProps(idmlCharAttrs(r.pr, r.cr, ctx), ctx, s) }));
    let text = styled.map((r) => r.text).join('');
    const weightOf = new Map();
    for (const r of styled) { const k = idmlPropsKey(r.props); weightOf.set(k, (weightOf.get(k) || 0) + r.text.replace(/\s/g, '').length); }
    const top = styled.slice().sort((a, b) => (weightOf.get(idmlPropsKey(b.props)) || 0) - (weightOf.get(idmlPropsKey(a.props)) || 0))[0];
    const main = top ? top.props : idmlTextProps(idmlCharAttrs(para.pr, null, ctx), ctx, s);
    const mixed = [...weightOf.values()].filter((v) => v > 0).length > 1;
    if (p.list === 'BulletList') text = p.bullet + ' ' + text;
    else if (p.list === 'NumberedList') { num++; text = num + '. ' + text; } else num = 0;
    const align = idmlAlign(p.just), lead = Math.max(0.5, main._lead), mt = idmlMetrics(main);
    if (!text.trim()) {
      // an empty paragraph is a blank line
      const r = colRect();
      prevBase = prevBase == null ? firstBase(mt, lead, main.size, r) : prevBase + prevAfter + p.before * s + lead;
      if (prevBase > r.bottom + 0.5) next();
      prevAfter = p.after * s;
      continue;
    }
    const hang = p.first < 0 ? -p.first : 0;     // a hanging indent (bullets): the first line starts further left
    const make = (t, w) => { const L = makeTextLayer({ ...clean(main), text: t, align, boxW: w }); measureTextLayer(L); return L; };
    let rest = text, first = true, spaced = false;
    while (rest && !overset) {
      const r = colRect();
      const atTop = prevBase == null;
      const base = atTop ? firstBase(mt, lead, main.size, r) : prevBase + (spaced ? 0 : prevAfter + p.before * s) + lead;
      spaced = true;
      if (!atTop && base > r.bottom + 0.5) { next(); continue; }
      const iv = freeAt(r, base - lead + mt.p, base + mt.p, main.size);
      if (iv === 'end') { next(); continue; }
      if (iv === null) { prevBase = base; continue; }   // blocked by a wrap object: this line's space is skipped
      const ind = first ? p.left - hang : p.left;
      const x = iv[0] + ind * s, w = Math.max(1, iv[1] - iv[0] - (ind + p.right) * s);
      const L = make(rest, w), lines = L._layout.lines;
      let n = 0, why = 'done';
      while (n < lines.length) {
        const b = base + n * lead;
        if (n > 0 && b > r.bottom + 0.5) { why = 'bottom'; break; }
        if (n > 0) {
          const iv2 = freeAt(r, b - lead + mt.p, b + mt.p, main.size);
          if (iv2 === 'end') { why = 'bottom'; break; }
          if (!iv2 || Math.abs(iv2[0] - iv[0]) > 0.5 || Math.abs(iv2[1] - iv[1]) > 0.5) { why = 'wrap'; break; }
        }
        n++;
      }
      const all = n === lines.length;
      const full = Math.abs(iv[0] - r.x) < 0.5 && Math.abs(iv[1] - (r.x + r.w)) < 0.5;
      const piece = {
        L: all ? L : make(rest.slice(0, lines[n - 1].end).trim(), w),
        base, lastBase: base + (n - 1) * lead, desc: mt.p, x, w, align, col,
        mixed: mixed && first && all && lines.length === 1, styled,
        key: idmlPropsKey(main) + '|' + align + '|' + w.toFixed(2) + '|' + main.lineHeight, endsPara: all, after: p.after, full,
      };
      // the same style carried on with no space between: one text box, like typing several paragraphs
      const prev = out[fi][out[fi].length - 1];
      if (first && all && full && prev && prev.full && prev.endsPara && !piece.mixed && !prev.mixed && prev.key === piece.key && !prev.after && !p.before && prev.col === col && Math.abs(base - (prev.lastBase + lead)) < 0.01) {
        prev.L.text += '\n' + piece.L.text; measureTextLayer(prev.L);
        prev.lastBase = piece.lastBase;
      } else { out[fi].push(piece); column.push(piece); }
      prevBase = base + (n - 1) * lead;
      rest = all ? '' : rest.slice(lines[n - 1].end).replace(/^[\s ]+/, '');
      first = false;
      if (rest && why === 'bottom') next();
    }
    prevAfter = p.after * s;
  }
  if (fi < frames.length) endColumn();
  if (overset) ctx.notes.add('text that didn’t fit its frame in InDesign (it’s left out, as InDesign hides it)');
  return out;
}
/* placed text pieces → layers on the page: each piece's first line sits on its baseline */
function idmlPlaceText(pieces, frame, ctx) {
  const out = [];
  const { M2, rot } = frame;
  for (const pc of pieces) {
    const L = pc.L;
    const lay = L._layout || (measureTextLayer(L), L._layout);
    const fb = lineBaseline(L, lay, lay.lines[0]);
    if (pc.mixed && pc.align !== 'justify') {
      // one line mixing styles: each style its own piece, side by side
      const parts = [];
      let W = 0;
      for (const r of pc.styled) {
        const props = { ...r.props }; delete props._lead; delete props._exact; delete props._from;
        const t = r.text;
        if (!t) continue;
        if (!t.trim()) { _mc.font = fontCss(props, props.size); const g = _mc.measureText(t).width; parts.push({ gap: g }); W += g; continue; }
        const P = makeTextLayer({ ...props, text: t.trim(), align: 'left' });
        measureTextLayer(P);
        const lead = t.length - t.trimStart().length, tail = t.length - t.trimEnd().length;
        _mc.font = fontCss(P, P.size);
        const sp = _mc.measureText(' ').width;
        parts.push({ P, pre: lead * sp, adv: P.w + (lead + tail) * sp });
        W += P.w + (lead + tail) * sp;
      }
      if (W <= pc.w + 0.5) {
        let x = pc.x + (pc.align === 'center' ? (pc.w - W) / 2 : pc.align === 'right' ? pc.w - W : 0);
        for (const q of parts) {
          if (q.gap != null) { x += q.gap; continue; }
          const P = q.P, pl = P._layout, pfb = lineBaseline(P, pl, pl.lines[0]);
          const [cx, cy] = pap(M2, x + q.pre + P.w / 2, pc.base - pfb);
          Object.assign(P, { cx, cy, rot });
          out.push(P);
          x += q.adv;
        }
        continue;
      }
      ctx.notes.add('words styled differently inside a paragraph (they use the paragraph’s main style)');
    } else if (pc.mixed) ctx.notes.add('words styled differently inside a paragraph (they use the paragraph’s main style)');
    const [cx, cy] = pap(M2, pc.x + pc.w / 2, pc.base - fb);
    Object.assign(L, { cx, cy, rot });
    out.push(L);
  }
  return out;
}

/* ---------- the document ---------- */
async function idmlLoad(src, name, opts = {}) {
  const zip = await idmlZip(src);
  const dm = idmlXml(await zip.text('designmap.xml') || '');
  if (!dm.documentElement || dm.documentElement.tagName !== 'Document') throw new Error('This isn’t an InDesign Markup (IDML) file.');
  const res = async (tag, fallback) => {
    const ref = dm.getElementsByTagName(tag)[0]?.getAttribute('src') || fallback;
    const t = ref && await zip.text(ref);
    return t ? idmlXml(t) : null;
  };
  const graphic = await res('idPkg:Graphic', 'Resources/Graphic.xml');
  const styles = await res('idPkg:Styles', 'Resources/Styles.xml');
  const prefs = await res('idPkg:Preferences', 'Resources/Preferences.xml');
  const ctx = {
    zip, notes: opts.notes || new Set(), missing: new Set(), fonts: new Map(), links: {}, sw: idmlSwatches(graphic), styles: idmlStyleMaps(styles),
    textDefaults: prefs?.getElementsByTagName('TextDefault')[0] || null, layers: new Map(), stories: new Map(),
  };
  const layerEls = [...dm.getElementsByTagName('Layer')];
  layerEls.forEach((l, i) => ctx.layers.set(l.getAttribute('Self'), { rank: layerEls.length - 1 - i, visible: l.getAttribute('Visible') !== 'false', name: l.getAttribute('Name') }));
  const spreadRefs = [...dm.getElementsByTagName('idPkg:Spread')].map((e) => e.getAttribute('src'));
  const masterRefs = [...dm.getElementsByTagName('idPkg:MasterSpread')].map((e) => e.getAttribute('src'));
  const storyRefs = [...dm.getElementsByTagName('idPkg:Story')].map((e) => e.getAttribute('src'));
  return { zip, dm, ctx, spreadRefs, masterRefs, storyRefs, intent: prefs?.getElementsByTagName('DocumentPreference')[0]?.getAttribute('Intent') || 'PrintIntent' };
}
/* every link a document's pictures point to, so the desktop app can find the files */
async function idmlLinkURIs(zip, refs) {
  const uris = new Set();
  for (const r of refs) {
    const t = await zip.text(r);
    if (!t) continue;
    for (const m of t.matchAll(/LinkResourceURI="([^"]*)"/g)) {
      // pictures stored inside the file don't need finding
      uris.add(m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&apos;/g, "'"));
    }
  }
  return [...uris];
}
/* Walks a spread's items: each top-level item → { el, M (to the spread), layer rank, order } */
function idmlTopItems(spreadEl) {
  return idmlKids(spreadEl).filter((k) => /^(Rectangle|Oval|Polygon|GraphicLine|TextFrame|Group|Button|MultiStateObject|EPSText)$/.test(k.tagName));
}
const IDML_FRAME_TAGS = /^(Rectangle|Oval|Polygon|GraphicLine)$/;
/* builds one item (and what's inside it) into layer slots */
async function idmlBuildItem(el, M, ctx, page, slots, inh) {
  const tag = el.getAttribute ? el.tagName : '';
  if (el.getAttribute('Visible') === 'false') inh = { ...inh, hidden: true };
  const layer = ctx.layers.get(el.getAttribute('ItemLayer'));
  if (layer && !layer.visible) inh = { ...inh, hidden: true };
  const Mi = pm(M, idmlMatrix(el));
  const look = idmlLook(el, ctx);
  // text wrap: other text keeps clear of this item (plus its offsets)
  const twp = idmlKid(el, 'TextWrapPreference'), mode = twp?.getAttribute('TextWrapMode');
  if (mode && mode !== 'None' && !inh.hidden && twp.getAttribute('Inverse') !== 'true' && !(inh.master && twp.getAttribute('ApplyToMasterPageOnly') === 'true') && page.wraps) {
    const b = idmlItemBox(el, M);
    const o = idmlKid(idmlKid(twp, 'Properties'), 'TextWrapOffset');
    const off = (k) => idmlNum(o?.getAttribute(k));
    if (b) page.wraps.push({ el, mode, x0: b.x - off('Left'), y0: b.y - off('Top'), x1: b.x + b.w + off('Right'), y1: b.y + b.h + off('Bottom') });
  }
  const opacity = inh.opacity * look.opacity;
  const finish = (Ls) => {
    for (const L of Ls) {
      if (inh.hidden) L.visible = false;
      L.opacity = Math.round(clamp(opacity * (L.opacity ?? 1), 0, 1) * 1000) / 1000;
      if (look.blend !== 'source-over') L.blend = look.blend;
      L.ab = page.ab.id;
      L.group = inh.group || null;
      L.locked = false;
    }
    slots.push({ layers: Ls });
    return Ls;
  };
  if (tag === 'Group' || tag === 'Button' || tag === 'MultiStateObject') {
    let group = inh.group;
    if (!group) { group = uid('g'); ctx.groups[group] = { name: (el.getAttribute('Name') && el.getAttribute('Name') !== '$ID/' ? el.getAttribute('Name') : 'Group'), collapsed: true }; }
    const kids = tag === 'Group' ? idmlKids(el) : [...(idmlKid(el, 'State') ? [idmlKid(el, 'State')] : [el])].flatMap((s) => idmlKids(s));
    for (const k of kids) if (/^(Rectangle|Oval|Polygon|GraphicLine|TextFrame|Group|Button|MultiStateObject)$/.test(k.tagName)) await idmlBuildItem(k, Mi, ctx, page, slots, { ...inh, opacity, group });
    return;
  }
  if (tag === 'TextFrame') {
    // the frame's own fill and border go behind its text
    const bg = idmlShapeLayers(el, Mi, ctx, {});
    if (bg.length) finish(bg);
    const plain = idmlPlain(Mi) || { sx: pscale(Mi), sy: pscale(Mi), rot: Math.atan2(Mi[1], Mi[0]) / DEG };
    const s = Math.sqrt(plain.sx * plain.sy);
    const R = [Math.cos(plain.rot * DEG), Math.sin(plain.rot * DEG), -Math.sin(plain.rot * DEG), Math.cos(plain.rot * DEG), Mi[4], Mi[5]];
    const ib = idmlBox(idmlInnerSubs(el)) || { x: 0, y: 0, w: 1, h: 1 };
    const slot = { layers: [], text: true };
    slots.push(slot);
    const frame = { el, slot, s, M2: R, rot: Math.round(plain.rot * 100) / 100, ib, prefs: idmlFramePrefs(el, ctx), page, inh: { ...inh, opacity }, look, story: el.getAttribute('ParentStory'), prev: el.getAttribute('PreviousTextFrame'), next: el.getAttribute('NextTextFrame'), self: el.getAttribute('Self') };
    ctx.frames.push(frame);
    return;
  }
  if (IDML_FRAME_TAGS.test(tag)) {
    const g = idmlKids(el).find((k) => /^(Image|PDF|EPS|SVG|ImportedPage|WMF|PICT)$/.test(k.tagName));
    const Ls = [];
    const fill = idmlFill(el, ctx, null), st = idmlStroke(el, ctx);
    if (g) {
      if (fill) Ls.push(...idmlShapeLayers(el, Mi, ctx, {}).filter((L) => L.type !== 'shape' || L.fill?.type !== 'none'));
      const pic = await idmlPictureLayer(el, g, Mi, ctx);
      if (pic) {
        if (look.shadow) pic.shadow = { on: true, ...look.shadow, angle: Math.round(look.shadow.angle) };
        Ls.push(pic);
      } else {
        // a picture that couldn't be found: a thin outline with an X, like an empty frame in InDesign (an outline
        // can't hide anything, even when the missing picture was a see-through overlay)
        const subs = idmlMapSubs(idmlInnerSubs(el), Mi), b = idmlBox(subs);
        if (b && b.w > 1 && b.h > 1) {
          const N = (x, y) => ({ x, y, ix: x, iy: y, ox: x, oy: y });
          const all = [...subs.map((q) => ({ ...q, closed: true })), { closed: false, nodes: [N(b.x, b.y), N(b.x + b.w, b.y + b.h)] }, { closed: false, nodes: [N(b.x + b.w, b.y), N(b.x, b.y + b.h)] }];
          const paths = [makePath(all, { fill: null, stroke: '#a3a8b0', strokeWidth: Math.max(0.5, Math.min(b.w, b.h) / 300), cap: 'butt', join: 'miter', rule: 'nonzero' })];
          for (const q of paths) mapNodes(q.sub, (x, y) => [x - b.x, y - b.y]);
          const link = idmlKid(g, 'Link')?.getAttribute('LinkResourceURI') || '';
          let nm = link.split(/[\\/]/).pop() || 'picture';
          try { nm = decodeURIComponent(nm); } catch (_) { /* as written */ }
          Ls.push(makeVectorLayer({ paths, vw: b.w, vh: b.h, w: b.w, h: b.h, cx: b.x + b.w / 2, cy: b.y + b.h / 2, name: 'Missing picture: ' + nm }));
        }
      }
      if (st) {
        const border = idmlShapeLayers(el, Mi, { ...ctx, sw: ctx.sw }, {});
        for (const L of border) { if (L.type === 'shape') L.fill = { type: 'none', color: '#000000', color2: '#000000', angle: 90 }; else for (const p of L.paths || []) p.fill = null; }
        Ls.push(...border.filter((L) => (L.strokeWidth || 0) > 0 || L.paths?.some((p) => p.stroke)));
      }
    } else {
      Ls.push(...idmlShapeLayers(el, Mi, ctx, {}));
      if (look.shadow) for (const L of Ls) if (L.type === 'shape') L.shadow = { on: true, ...look.shadow, angle: Math.round(look.shadow.angle - (L.rot || 0)) };
    }
    if (Ls.length) finish(Ls);
  }
}
/* which page an item belongs on: the one it overlaps most */
function idmlItemBox(el, M) {
  const subs = idmlMapSubs(idmlInnerSubs(el), pm(M, idmlMatrix(el)));
  let b = idmlBox(subs);
  if (el.tagName === 'Group') {
    for (const k of idmlKids(el)) { const kb = /^(Rectangle|Oval|Polygon|GraphicLine|TextFrame|Group)$/.test(k.tagName) ? idmlItemBox(k, pm(M, idmlMatrix(el))) : null; if (kb) b = b ? { x: Math.min(b.x, kb.x), y: Math.min(b.y, kb.y), w: Math.max(b.x + b.w, kb.x + kb.w) - Math.min(b.x, kb.x), h: Math.max(b.y + b.h, kb.y + kb.h) - Math.min(b.y, kb.y) } : kb; }
  }
  return b;
}
function idmlPagesOf(box, pages) {
  if (!box) return pages.slice(0, 1);
  const ov = pages.map((p) => Math.max(0, Math.min(box.x + box.w, p.x + p.w) - Math.max(box.x, p.x)) * Math.max(0, Math.min(box.y + box.h, p.y + p.h) - Math.max(box.y, p.y)));
  const hit = pages.filter((_, i) => ov[i] > 0.5);
  if (hit.length) return hit;
  // off the pages (on the pasteboard): with the nearest page
  let best = pages[0], d = Infinity;
  for (const p of pages) { const dx = Math.max(p.x - (box.x + box.w), 0, box.x - (p.x + p.w)), dy = Math.max(p.y - (box.y + box.h), 0, box.y - (p.y + p.h)); if (dx + dy < d) { d = dx + dy; best = p; } }
  return [best];
}
function idmlBestPage(box, pages) {
  let best = pages[0], most = -1;
  for (const p of pages) { const o = Math.max(0, Math.min(box.x + box.w, p.x + p.w) - Math.max(box.x, p.x)) * Math.max(0, Math.min(box.y + box.h, p.y + p.h) - Math.max(box.y, p.y)); if (o > most) { most = o; best = p; } }
  return best;
}
/* pages of a spread, in spread space and on the canvas */
function idmlPages(spreadEl) {
  return idmlKids(spreadEl, 'Page').map((pg) => {
    const gb = idmlNums(pg.getAttribute('GeometricBounds'));
    const Mp = idmlMatrix(pg);
    const [ax, ay] = pap(Mp, gb[1], gb[0]), [bx, by] = pap(Mp, gb[3], gb[2]);
    const x = Math.min(ax, bx), y = Math.min(ay, by), w = Math.abs(bx - ax), h = Math.abs(by - ay);
    return { el: pg, wraps: [], x, y, w, h, Mp, name: pg.getAttribute('Name') || '', master: pg.getAttribute('AppliedMaster'), overrides: new Set(String(pg.getAttribute('OverrideList') || '').split(/\s+/).filter(Boolean)) };
  });
}

async function idmlToDesign(src, name, path, notes) {
  const doc = await idmlLoad(src, name, { notes });
  const { zip, ctx } = doc;
  ctx.groups = {};
  ctx.frames = [];
  if (isNative()) { try { await loadLocalFonts(); } catch (_) { /* bundled fonts only */ } }
  // linked pictures: looked for on this computer
  if (path && isNative() && window.oholiNative.findLinks) {
    try { ctx.links = await window.oholiNative.findLinks({ from: path, links: await idmlLinkURIs(zip, [...doc.spreadRefs, ...doc.masterRefs]) }) || {}; } catch (err) { console.warn('links', err); }
  }
  // masters, by id
  const masters = new Map();
  for (const r of doc.masterRefs) {
    const t = await zip.text(r);
    if (!t) continue;
    const ms = idmlXml(t).getElementsByTagName('MasterSpread')[0];
    if (ms) masters.set(ms.getAttribute('Self'), { el: ms, pages: idmlPages(ms) });
  }
  // stories, by id
  for (const r of doc.storyRefs) {
    const t = await zip.text(r);
    const st = t && idmlXml(t).getElementsByTagName('Story')[0];
    if (st) ctx.stories.set(st.getAttribute('Self'), st);
  }
  // fonts used: loaded first, so text is measured in the fonts it shows in
  const faces = new Map();
  for (const st of ctx.stories.values()) for (const para of idmlStoryParas(st, ctx)) for (const r of para.runs) { const a = idmlCharAttrs(r.pr, r.cr, ctx); const f = idmlFont(a.family, a.style, ctx); faces.set(`${f.font}|${f.weight}|${f.italic}`, f); }
  await Promise.race([Promise.all([...faces.values()].map((f) => Promise.resolve(ensureFontLoaded(f.font, f.weight, f.italic)).catch(() => null))), new Promise((r) => setTimeout(r, 6000))]);
  if (typeof _fontEpoch !== 'undefined') _fontEpoch++;
  const print = doc.intent === 'PrintIntent';
  const artboards = [], pagesOut = [];
  let yOff = 0, count = 0;
  const total = doc.spreadRefs.length;
  let si = 0;
  for (const r of doc.spreadRefs) {
    si++;
    if (count >= IDML.maxPages) { notes.add(`only the first ${IDML.maxPages} pages`); break; }
    busy(true, `Opening spread ${si} of ${total}…`); await nextFrame();
    const t = await zip.text(r);
    if (!t) continue;
    const spread = idmlXml(t).getElementsByTagName('Spread')[0];
    if (!spread) continue;
    const pages = idmlPages(spread);
    if (!pages.length) continue;
    // spreads one under another, spines lined up, like InDesign's pasteboard
    const minY = Math.min(...pages.map((p) => p.y)), maxY = Math.max(...pages.map((p) => p.y + p.h));
    const W = [1, 0, 0, 1, 0, yOff - minY];
    for (const p of pages) {
      const [x, y] = pap(W, p.x, p.y);
      p.ab = makeArtboard({ name: `Page ${p.name || artboards.length + 1}`, x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, w: Math.max(1, Math.round(p.w * 100) / 100), h: Math.max(1, Math.round(p.h * 100) / 100), background: '#ffffff' });
      p.ab.dpi = 72;
      if (print) p.ab.unit = 'in';
      p.slots = [];
      artboards.push(p.ab);
      pagesOut.push(p);
      count++;
    }
    yOff += maxY - minY + 72;
    const showMasters = spread.getAttribute('ShowMasterItems') !== 'false';
    // master items first (they're behind the page's own items), page by page
    for (const p of pages) {
      if (!showMasters || !p.master || p.master === 'n') continue;
      const chain = [];
      for (let m = masters.get(p.master), d = 0; m && d < 4; d++) { chain.unshift(m); const pm2 = m.pages[0]?.master; m = pm2 && pm2 !== 'n' ? masters.get(pm2) : null; }
      for (const m of chain) {
        const side = m.pages.length > 1 ? (p.x + p.w / 2 < 0 ? 0 : Math.min(1, m.pages.length - 1)) : 0;
        const mp = m.pages[side];
        if (!mp) continue;
        // master spread → this page: from the master page's spot to this page's spot
        const toPage = pm(W, pm(p.Mp, pinv(mp.Mp) || [1, 0, 0, 1, 0, 0]));
        for (const it of idmlTopItems(m.el)) {
          if (p.overrides.has(it.getAttribute('Self'))) continue;
          const b = idmlItemBox(it, [1, 0, 0, 1, 0, 0]);
          if (!b || !idmlPagesOf(b, m.pages).includes(mp)) continue;
          await idmlBuildItem(it, toPage, ctx, { ...p, master: true, pageNo: p.name }, p.slots, { hidden: false, opacity: 1, group: null, master: true });
        }
      }
    }
    // the spread's own items, in order (bottom to top), on each page they touch
    const items = idmlTopItems(spread).map((el, order) => ({ el, order, rank: ctx.layers.get(el.getAttribute('ItemLayer'))?.rank ?? 0 }));
    items.sort((a, b) => a.rank - b.rank || a.order - b.order);
    for (const it of items) {
      const b = idmlItemBox(it.el, [1, 0, 0, 1, 0, 0]);
      let on = idmlPagesOf(b, pages);
      if (on.length > 1 && !IDML_FRAME_TAGS.test(it.el.tagName)) on = [idmlBestPage(b, on)];
      for (const p of on) await idmlBuildItem(it.el, W, ctx, { ...p, pageNo: p.name }, p.slots, { hidden: false, opacity: 1, group: null });
    }
  }
  // text: each story flows through its frames (master frames flow per page, with that page's number)
  busy(true, 'Laying out text…'); await nextFrame();
  const chains = new Map();
  for (const f of ctx.frames) {
    const key = f.story + (f.page.master ? '@' + f.page.ab.id : '');
    if (!chains.has(key)) chains.set(key, []);
    chains.get(key).push(f);
  }
  for (const [key, fs] of chains) {
    const story = ctx.stories.get(fs[0].story);
    if (!story) continue;
    // threaded frames in reading order: from the one with no previous frame, along NextTextFrame
    const bySelf = new Map(fs.map((f) => [f.self, f]));
    const ordered = [];
    let f = fs.find((x) => !x.prev || x.prev === 'n' || !bySelf.has(x.prev)) || fs[0];
    const seen = new Set();
    while (f && !seen.has(f)) { ordered.push(f); seen.add(f); f = bySelf.get(f.next); }
    for (const x of fs) if (!seen.has(x)) ordered.push(x);
    const paras = idmlStoryParas(story, ctx);
    const pieces = idmlFlowStory(paras, ordered, ctx, fs[0].page.pageNo);
    ordered.forEach((fr, i) => {
      const Ls = idmlPlaceText(pieces[i], fr, ctx);
      const shadow = fr.look.shadow;
      for (const L of Ls) {
        if (fr.inh.hidden) L.visible = false;
        L.opacity = Math.round(clamp(fr.inh.opacity, 0, 1) * 1000) / 1000;
        if (fr.look.blend !== 'source-over') L.blend = fr.look.blend;
        if (shadow) { const k = L.size / 100; L.effect = { ...effectDefaults('shadow'), color: shadow.color, opacity: shadow.opacity, blur: Math.round(shadow.blur / k * 10) / 10, distance: Math.round(shadow.distance / k * 10) / 10, angle: Math.round(shadow.angle - (L.rot || 0)) }; }
        L.ab = fr.page.ab.id; L.group = fr.inh.group || null; L.locked = false;
        // fonts this computer doesn't have: noted, with the one used instead
        for (const fo of ctx.fonts.values()) if (!fo.exact && fo.font === L.font && fo.from) { notes.swaps ||= new Map(); notes.swaps.set(fo.from, fo.font); }
      }
      // a frame that came in as several text boxes stays together
      if (Ls.length > 1 && !fr.inh.group) {
        const gid = uid('g');
        ctx.groups[gid] = { name: Ls[0].text.slice(0, 24) || 'Text', collapsed: true };
        for (const L of Ls) L.group = gid;
      }
      fr.slot.layers = Ls;
    });
    void key;
  }
  const layers = [];
  for (const p of pagesOut) for (const s of p.slots) layers.push(...s.layers);
  if (ctx.missing.size) notes.add(`pictures that weren’t found (${[...ctx.missing].slice(0, 6).join(', ')}${ctx.missing.size > 6 ? '…' : ''}). Put the file next to its Links folder and open it again`);
  // groups that ended up empty aren't kept
  const used = new Set(layers.map((L) => L.group).filter(Boolean));
  for (const g of Object.keys(ctx.groups)) if (!used.has(g)) delete ctx.groups[g];
  return { artboards, layers, groups: ctx.groups };
}

/* an IDML file → a new design */
async function openIDMLFile(blob, name, path = null) {
  const base = (name || 'Design').replace(/\.[a-z0-9]+$/i, '');
  if (!path && blob instanceof Blob && window.oholiNative?.pathForFile) { try { path = window.oholiNative.pathForFile(blob) || null; } catch (_) { path = null; } }
  busy(true, 'Opening ' + (name || 'InDesign file') + '…'); await nextFrame();
  const notes = new Set();
  let r;
  try {
    const src = blob instanceof Blob ? pdfSourceFromBlob(blob) : pdfSourceFromPath(blob.path, blob.size);
    r = await idmlToDesign(src, name, path || blob?.path || null, notes);
  } catch (err) {
    console.error(err);
    busy(false);
    toast(/IDML|zip/i.test(err.message) ? `“${name}” isn’t an InDesign Markup file Oholio Design can read.` : `Couldn’t open “${name}”: ${err.message}`, 'error', 11000);
    return false;
  }
  busy(false);
  if (!r.artboards.length) { toast(`“${name}” has no pages to open.`, 'error'); return false; }
  if ((await Library.flush({ leaving: true })) === false) return false;
  newDocument({ name: base, artboards: r.artboards, layers: r.layers, groups: r.groups, active: r.artboards[0].id, placeHint: path || blob?.path || null });
  setSelection([], { expand: false });
  resetHistory('Open InDesign file');
  UI.hideHome(); UI.refreshAll(); fitView('active');
  Library.changed();
  pdfNoteToast(name, notes);
  return true;
}

/* ---------- .indd: InDesign's closed format ---------- */
/* InDesign keeps its metadata (with page previews) in a stream after its database pages; found the way ExifTool
   finds it, reading only a few small parts of the file */
async function inddPreviews(src) {
  const G = [0xde, 0x39, 0x39, 0x79, 0x51, 0x88, 0x4b, 0x6c, 0x8e, 0x63, 0xee, 0xf8, 0xae, 0xe0, 0xdd, 0x38];
  const head = await src.read(0, 8192);
  if (!idmlSig(head, 0x06, 0x06, 0xed, 0xf5, 0xd8, 0x1d, 0x46, 0xe5)) throw new Error('This isn’t an InDesign file.');
  const hv = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const seq1 = hv.getBigUint64(264, true), seq2 = hv.getBigUint64(4096 + 264, true);
  const cur = seq2 > seq1 ? 4096 : 0;
  let pos = hv.getUint32(cur + 280, true) * 4096;
  let xmp = null;
  for (let guard = 0; guard < 64 && pos + 32 <= src.size; guard++) {
    const h = await src.read(pos, pos + 32 + 60);
    if (!G.every((b, i) => h[i] === b)) break;
    const len = new DataView(h.buffer, h.byteOffset, h.byteLength).getUint32(24, true);
    const start = new TextDecoder('latin1').decode(h.subarray(32, 32 + 60));
    if (start.includes('<?xpacket begin')) { xmp = new TextDecoder().decode(await idmlReadAll(src, pos + 36, pos + 32 + len)); break; }
    pos += 32 + len + 32;
  }
  if (!xmp) return { pages: [], fonts: [] };
  const doc = idmlXml(xmp.replace(/^[^<]*/, '').replace(/<\?xpacket end[^>]*\?>[\s\S]*$/, ''));
  const pages = [];
  for (const li of doc.getElementsByTagName('rdf:li')) {
    const num = li.getElementsByTagName('xmpTPg:PageNumber')[0]?.textContent;
    const img = li.getElementsByTagName('xmpGImg:image')[0]?.textContent;
    if (!img) continue;
    try { pages.push({ num: num || String(pages.length + 1), image: await createImageBitmap(new Blob([idmlB64(img)], { type: 'image/jpeg' })) }); } catch (_) { /* a broken preview */ }
  }
  const fonts = [...doc.getElementsByTagName('stFnt:fontFamily')].map((f) => f.textContent).filter((f, i, a) => f && a.indexOf(f) === i);
  return { pages, fonts };
}
function inddExplain(name, n) {
  const body = el('div', { class: 'indd-help' },
    el('p', {}, `InDesign keeps .indd files closed to every other app, so Oholio Design opened the ${n === 1 ? 'page preview' : `${n} page previews`} InDesign saved inside “${name}”, as pictures. They’re small and can’t be edited.`),
    el('p', {}, el('strong', {}, 'To edit it here, get an IDML copy (it opens fully editable, like in Affinity):')),
    el('ul', {},
      el('li', {}, 'Ask whoever sent it to open it in InDesign and choose File › Save As…, then Format: InDesign Markup (IDML). Ask them to use File › Package… too, so the pictures come with it.'),
      el('li', {}, 'Or ask for a PDF: Oholio Design opens PDFs with editable text.'),
      el('li', {}, 'Or convert it yourself with IDMarkz by Markzware, a paid app that turns .indd files into IDML without InDesign.')),
    el('p', {}, 'Put the .idml next to the .indd (same name) and opening the .indd opens the IDML instead.'));
  openModal({ title: 'This is InDesign’s preview', body, actions: [{ label: 'Got it', primary: true }] });
}
async function openINDDFile(blob, name, path = null) {
  const base = (name || 'Design').replace(/\.[a-z0-9]+$/i, '');
  if (!path && blob instanceof Blob && window.oholiNative?.pathForFile) { try { path = window.oholiNative.pathForFile(blob) || null; } catch (_) { path = null; } }
  // an IDML copy saved next to it opens instead
  if ((path || blob?.path) && isNative() && window.oholiNative.findLinks) {
    try {
      const p = path || blob.path;
      const found = await window.oholiNative.findLinks({ from: p, links: [base + '.idml'] });
      const hit = found?.[base + '.idml'];
      if (hit) { toast(`Opened “${base}.idml”, the editable copy next to it.`); return openIDMLFile({ lazy: true, path: hit.path, size: hit.size }, base + '.idml', hit.path); }
    } catch (_) { /* opens the previews */ }
  }
  busy(true, 'Opening ' + (name || 'InDesign file') + '…'); await nextFrame();
  let res;
  try {
    const src = blob instanceof Blob ? pdfSourceFromBlob(blob) : pdfSourceFromPath(blob.path, blob.size);
    res = await inddPreviews(src);
  } catch (err) {
    console.error(err); busy(false);
    toast(`Couldn’t open “${name}”: ${err.message}`, 'error', 11000);
    return false;
  }
  busy(false);
  if (!res.pages.length) {
    openModal({ title: 'No preview to show', body: el('div', {}, el('p', {}, `“${name}” was saved without page previews, and InDesign keeps .indd files closed to every other app. Ask for an IDML copy (in InDesign: File › Save As…, Format: InDesign Markup) or a PDF, and open that.`)), actions: [{ label: 'OK', primary: true }] });
    return false;
  }
  const artboards = [], layers = [];
  let x = 0;
  for (const pg of res.pages) {
    const w = pg.image.width, h = pg.image.height;
    const ab = makeArtboard({ name: `Page ${pg.num} (preview)`, x, y: 0, w, h, background: '#ffffff' });
    const c = newCanvas(w, h); c.getContext('2d').drawImage(pg.image, 0, 0); pg.image.close?.();
    const L = makeImageLayer(c, `Page ${pg.num} preview`, false);
    Object.assign(L, { w, h, cx: x + w / 2, cy: h / 2, ab: ab.id });
    c.__hasAlpha = false;
    artboards.push(ab); layers.push(L);
    x += w + 60;
  }
  if ((await Library.flush({ leaving: true })) === false) return false;
  newDocument({ name: base, artboards, layers, groups: {}, active: artboards[0].id, placeHint: path || blob?.path || null });
  setSelection([], { expand: false });
  resetHistory('Open InDesign preview');
  UI.hideHome(); UI.refreshAll(); fitView(artboards.length > 1 ? 'all' : 'active');
  Library.changed();
  inddExplain(name, res.pages.length);
  return true;
}
