/* Oholio Design — Illustrator's own data inside an .ai file (desktop side).
   An .ai file is a PDF with Illustrator's native document tucked inside it (AIPrivateData streams, compressed with
   Zstandard or zlib). The PDF part shows how everything looks; the native part says what things are: a rectangle,
   a photo with a drop shadow, a shape with Grain. This reads just enough of the native part to bring Illustrator's
   live effects into Oholio Design as editable effects:
     · the art styles (each effect and its settings, the fill and stroke an appearance paints with)
     · each object drawn with one of those styles: what it was made from (its "source", e.g. a rectangle path or a
       photo) and the pictures Illustrator drew for it (its "expanded" art, which is what the PDF part shows)
     · where pictures and paths sit, so the native coordinates can be lined up with each PDF page
   Pictures inside the native data are skipped over, never decoded, so files of a gigabyte or two stream through. */
'use strict';
const fs = require('fs/promises');
const zlib = require('zlib');

/* ---------- just enough PDF to find the native data ---------- */
async function readAt(fh, pos, len) {
  const b = Buffer.alloc(len);
  const { bytesRead } = await fh.read(b, 0, len, pos);
  return b.subarray(0, bytesRead);
}
const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([40, 41, 60, 62, 91, 93, 123, 125, 47, 37]);
/* one PDF value from `s` (a latin1 string) at `i`: [value, next index]. Dictionaries are plain objects, arrays are
   arrays, names are { name }, references are { ref, gen }. */
function pdfValue(s, i) {
  const skip = () => {
    for (;;) {
      while (i < s.length && WS.has(s.charCodeAt(i))) i++;
      if (s[i] === '%') { while (i < s.length && s[i] !== '\n' && s[i] !== '\r') i++; continue; }
      return;
    }
  };
  skip();
  const c = s[i];
  if (c === '<' && s[i + 1] === '<') {
    i += 2; const d = {};
    for (;;) {
      skip();
      if (s[i] === '>' && s[i + 1] === '>') { i += 2; return [d, i]; }
      if (i >= s.length) return [d, i];
      const [k, j] = pdfValue(s, i); i = j;
      const [v, j2] = pdfValue(s, i); i = j2;
      if (k && k.name) d[k.name] = v;
    }
  }
  if (c === '[') {
    i++; const a = [];
    for (;;) {
      skip();
      if (s[i] === ']') return [a, i + 1];
      if (i >= s.length) return [a, i];
      const [v, j] = pdfValue(s, i); i = j; a.push(v);
    }
  }
  if (c === '/') {
    let j = i + 1;
    while (j < s.length && !WS.has(s.charCodeAt(j)) && !DELIM.has(s.charCodeAt(j))) j++;
    return [{ name: s.slice(i + 1, j) }, j];
  }
  if (c === '(') {
    let depth = 1, j = i + 1, out = '';
    while (j < s.length && depth) {
      const ch = s[j];
      if (ch === '\\') { out += s[j + 1] || ''; j += 2; continue; }
      if (ch === '(') depth++;
      else if (ch === ')') { depth--; if (!depth) break; }
      out += ch; j++;
    }
    return [out, j + 1];
  }
  if (c === '<') { const j = s.indexOf('>', i); return [s.slice(i + 1, j), j + 1]; }
  // a number, maybe the start of "n g R"
  const m = /^[+-]?(\d+\.?\d*|\.\d+)/.exec(s.slice(i, i + 32));
  if (m) {
    const n = parseFloat(m[0]); let j = i + m[0].length;
    const r = /^\s+(\d+)\s+R(?![A-Za-z])/.exec(s.slice(j, j + 24));
    if (r && Number.isInteger(n)) return [{ ref: n, gen: +r[1] }, j + r[0].length];
    return [n, j];
  }
  let j = i;
  while (j < s.length && !WS.has(s.charCodeAt(j)) && !DELIM.has(s.charCodeAt(j))) j++;
  const word = s.slice(i, Math.max(j, i + 1));
  return [word === 'true' ? true : word === 'false' ? false : word === 'null' ? null : word, Math.max(j, i + 1)];
}

class PdfFile {
  constructor(fh, size) { this.fh = fh; this.size = size; this.offsets = new Map(); this.inStream = new Map(); this.trailer = null; this.stmCache = new Map(); }
  static async open(p) {
    const fh = await fs.open(p, 'r');
    const st = await fh.stat();
    const f = new PdfFile(fh, st.size);
    try { await f.readXref(); } catch (e) { await fh.close(); throw e; }
    return f;
  }
  async close() { try { await this.fh.close(); } catch (_) { /* closed */ } }
  async readXref() {
    const tail = (await readAt(this.fh, Math.max(0, this.size - 4096), Math.min(4096, this.size))).toString('latin1');
    const all = [...tail.matchAll(/startxref\s+(\d+)/g)];
    if (!all.length) throw new Error('This file has no PDF index.');
    let pos = +all[all.length - 1][1];
    const seen = new Set();
    while (pos != null && !seen.has(pos) && pos < this.size) {
      seen.add(pos);
      const head = (await readAt(this.fh, pos, 32)).toString('latin1');
      let tr;
      if (/^\s*xref/.test(head)) tr = await this.classicXref(pos);
      else tr = await this.streamXref(pos);
      if (!this.trailer) this.trailer = tr;
      pos = typeof tr.Prev === 'number' ? tr.Prev : null;
    }
    if (!this.trailer) throw new Error('This file has no PDF index.');
  }
  async classicXref(pos) {
    // read the table in pieces: 20 bytes an entry
    let buf = '', at = pos, i = 0;
    const more = async () => { const b = (await readAt(this.fh, at, 1 << 20)).toString('latin1'); at += b.length; buf += b; return b.length; };
    await more();
    i = buf.indexOf('xref') + 4;
    for (;;) {
      while (i < buf.length && /\s/.test(buf[i])) i++;
      if (buf.length - i < 64 && await more() === 0 && i >= buf.length) break;
      if (buf.startsWith('trailer', i)) {
        while (buf.indexOf('>>', i) < 0 || buf.length - i < 4096) { if (await more() === 0) break; }
        const [t] = pdfValue(buf, i + 7);
        return t;
      }
      const m = /^(\d+)\s+(\d+)/.exec(buf.slice(i, i + 40));
      if (!m) break;
      const start = +m[1], count = +m[2];
      i += m[0].length;
      while (i < buf.length && /[ \t]/.test(buf[i])) i++;
      while (i < buf.length && /[\r\n]/.test(buf[i])) i++;
      for (let k = 0; k < count; k++) {
        while (buf.length - i < 40) { if (await more() === 0) break; }
        const e = /^(\d{10}) (\d{5}) ([nf])/.exec(buf.slice(i, i + 20));
        if (!e) { const e2 = /^\s*(\d+)\s+(\d+)\s+([nf])/.exec(buf.slice(i, i + 40)); if (!e2) break; i += e2[0].length; if (e2[3] === 'n' && !this.offsets.has(start + k)) this.offsets.set(start + k, +e2[1]); while (/\s/.test(buf[i] || '')) i++; continue; }
        if (e[3] === 'n' && !this.offsets.has(start + k)) this.offsets.set(start + k, +e[1]);
        i += 20;
      }
      // keep the buffer from growing without end on huge tables
      if (i > (8 << 20)) { buf = buf.slice(i); i = 0; }
    }
    return {};
  }
  async streamXref(pos) {
    const o = await this.objectAt(pos);
    const d = o.dict || {};
    const data = zlib.inflateSync(await readAt(this.fh, o.streamStart, await this.num(d.Length)));
    const W = d.W || [1, 2, 1];
    const idx = d.Index || [0, d.Size || 0];
    const rd = (p, n) => { let v = 0; for (let k = 0; k < n; k++) v = v * 256 + data[p + k]; return v; };
    let p = 0;
    for (let s = 0; s < idx.length; s += 2) {
      for (let k = 0; k < idx[s + 1]; k++) {
        const t = W[0] ? rd(p, W[0]) : 1, f2 = rd(p + W[0], W[1]), f3 = rd(p + W[0] + W[1], W[2]);
        p += W[0] + W[1] + W[2];
        const num = idx[s] + k;
        if (t === 1 && !this.offsets.has(num)) this.offsets.set(num, f2);
        else if (t === 2 && !this.inStream.has(num)) this.inStream.set(num, { stm: f2, i: f3 });
      }
    }
    return d;
  }
  /* the object at a byte position: its value, and where its stream starts (when it has one) */
  async objectAt(pos) {
    let len = 65536, s;
    for (;;) {
      s = (await readAt(this.fh, pos, len)).toString('latin1');
      if (/endobj|stream\r?\n/.test(s) || len >= this.size || len >= (64 << 20)) break;
      len *= 4;
    }
    const h = /^\s*\d+\s+\d+\s+obj/.exec(s);
    const [v, j] = pdfValue(s, h ? h[0].length : 0);
    const sm = /^\s*stream(\r\n|\n|\r)/.exec(s.slice(j, j + 32));
    return { value: v, dict: v && typeof v === 'object' && !Array.isArray(v) ? v : null, streamStart: sm ? pos + j + sm[0].length : null };
  }
  async obj(num) {
    if (this.offsets.has(num)) return this.objectAt(this.offsets.get(num));
    const ins = this.inStream.get(num);
    if (!ins) return { value: null, dict: null, streamStart: null };
    // an object inside an object stream
    let stm = this.stmCache.get(ins.stm);
    if (!stm) {
      const o = await this.obj(ins.stm);
      const raw = await readAt(this.fh, o.streamStart, await this.num(o.dict.Length));
      const text = zlib.inflateSync(raw).toString('latin1');
      const nums = text.slice(0, o.dict.First).trim().split(/\s+/).map(Number);
      stm = { text, first: o.dict.First, nums };
      this.stmCache.set(ins.stm, stm);
    }
    const off = stm.nums[ins.i * 2 + 1];
    const [v] = pdfValue(stm.text, stm.first + off);
    return { value: v, dict: v && typeof v === 'object' && !Array.isArray(v) ? v : null, streamStart: null };
  }
  async get(v) { return v && typeof v === 'object' && 'ref' in v ? (await this.obj(v.ref)).value : v; }
  async num(v) { const r = await this.get(v); return typeof r === 'number' ? r : 0; }
}

/* the AIPrivateData streams, in order: [{ start, length }] */
async function privateStreams(pdf) {
  const root = await pdf.get(pdf.trailer.Root);
  let node = await pdf.get(root?.Pages);
  for (let k = 0; node && node.Kids && k < 32; k++) node = await pdf.get(node.Kids[0]);
  const pieceInfo = (await pdf.get(node?.PieceInfo)) || (await pdf.get(root?.PieceInfo));
  const ill = await pdf.get(pieceInfo?.Illustrator);
  const priv = await pdf.get(ill?.Private);
  if (!priv) return null;
  const n = Object.keys(priv).filter((k) => /^AIPrivateData\d+$/.test(k)).length;
  const out = [];
  for (let i = 1; i <= n; i++) {
    const ref = priv['AIPrivateData' + i];
    if (!ref) break;
    const o = ref.ref != null ? await pdf.obj(ref.ref) : null;
    if (!o?.streamStart) break;
    out.push({ start: o.streamStart, length: await pdf.num(o.dict.Length) });
  }
  return out;
}

/* ---------- the native document, a line at a time ---------- */
const PATH_OPS = new Set(['m', 'l', 'L', 'c', 'C', 'v', 'V', 'y', 'Y']);
const PAINT_OPS = new Set(['N', 'n', 'F', 'f', 'S', 's', 'B', 'b', 'H', 'h']);
const FILLS = new Set(['F', 'f', 'B', 'b']);
const STROKES = new Set(['S', 's', 'B', 'b']);
const MAX_STARTS = 4000;

/* a color op line → '#rrggbb' (RGB when the file gives it, CMYK converted the plain way otherwise) */
const hex2 = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');
const rgbHex = (r, g, b) => '#' + hex2(r) + hex2(g) + hex2(b);
const cmykHex = (c, m, y, k) => rgbHex((1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k));
function colorOf(op, nums) {
  switch (op) {
    case 'g': case 'G': return rgbHex(nums[0], nums[0], nums[0]);
    case 'k': case 'K': return cmykHex(...nums.slice(0, 4));
    case 'x': case 'X': { const t = nums[4] ?? 0; const [c, m, y, k] = nums.slice(0, 4).map((v) => v * (1 - t)); return cmykHex(c, m, y, k); }
    case 'Xa': case 'XA': return nums.length >= 7 ? rgbHex(nums[4], nums[5], nums[6]) : nums.length >= 3 ? rgbHex(nums[nums.length - 3], nums[nums.length - 2], nums[nums.length - 1]) : null;
    case 'Xk': case 'XK': case 'Xx': case 'XX': {
      // c m y k r g b (name) tint type — or c m y k (name) tint type
      const t = nums.length >= 9 ? nums[7] : nums[5] ?? 0;
      if (nums.length >= 9) { const [r, g, b] = [nums[4], nums[5], nums[6]].map((v) => v * (1 - t) + t); return rgbHex(r, g, b); }
      const [c, m, y, k] = nums.slice(0, 4).map((v) => v * (1 - t)); return cmykHex(c, m, y, k);
    }
    default: return null;
  }
}
const FILL_COLOR = new Set(['g', 'k', 'x', 'Xa', 'Xk', 'Xx']);
const STROKE_COLOR = new Set(['G', 'K', 'X', 'XA', 'XK', 'XX']);
/* the numbers on a line (strings like color names are dropped) */
function lineNums(s) {
  const out = [];
  const re = /\([^)]*\)|\[[^\]]*\]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
  let m;
  while ((m = re.exec(s))) if (m[0][0] !== '(' && m[0][0] !== '[') out.push(parseFloat(m[0]));
  return out;
}

class Builder {
  /* objects as they're drawn, in one stream of art (the visible art, or the source art written as comments) */
  constructor() { this.stack = [{ kids: [] }]; this.path = null; this.compound = null; this.fill = null; this.stroke = null; this.lw = 1; this.grad = null; this.raster = null; this.text = 0; }
  top() { return this.stack[this.stack.length - 1]; }
  add(o) { (this.compound || this.top()).kids.push(o); this.last = o; }
  op(op, s) {
    if (PATH_OPS.has(op)) {
      const v = lineNums(s);
      if (!this.path) this.path = [];
      if (op === 'm') { this.path.push({ nodes: [], closed: false }); this.cur = [v[0], v[1]]; this.pushNode(v[0], v[1]); return; }
      if (!this.path.length) this.path.push({ nodes: [], closed: false });
      const sub = this.path[this.path.length - 1], prev = sub.nodes[sub.nodes.length - 1] || { x: this.cur?.[0] ?? 0, y: this.cur?.[1] ?? 0 };
      if (op === 'l' || op === 'L') this.pushNode(v[0], v[1]);
      else if (op === 'c' || op === 'C') { prev.ox = v[0]; prev.oy = v[1]; this.pushNode(v[4], v[5], v[2], v[3]); }
      else if (op === 'v' || op === 'V') { prev.ox = prev.x; prev.oy = prev.y; this.pushNode(v[2], v[3], v[0], v[1]); }
      else if (op === 'y' || op === 'Y') { prev.ox = v[0]; prev.oy = v[1]; this.pushNode(v[2], v[3], v[2], v[3]); }
      return;
    }
    if (PAINT_OPS.has(op)) {
      const subs = this.path || [];
      this.path = null;
      if (!subs.length) return;
      if ('nfsbh'.includes(op)) subs[subs.length - 1].closed = true;
      const o = { kind: 'path', subs, fill: FILLS.has(op) ? (this.grad ? { grad: this.grad } : this.fill) : null, stroke: STROKES.has(op) ? this.stroke : null, lw: this.lw };
      if (this.compound) { this.compound.subs.push(...subs); if (o.fill) this.compound.fill = o.fill; if (o.stroke) { this.compound.stroke = o.stroke; this.compound.lw = o.lw; } }
      else this.add(o);
      return;
    }
    switch (op) {
      case 'u': case 'q': { const g = { kind: 'group', clip: op === 'q', kids: [] }; this.add(g); this.stack.push(g); return; }
      case 'U': case 'Q': if (this.stack.length > 1) { this.stack.pop(); this.last = this.top().kids[this.top().kids.length - 1]; } return;
      case '*u': this.compound = { kind: 'path', subs: [], fill: null, stroke: null, lw: this.lw, compound: true }; return;
      case '*U': if (this.compound) { const c = this.compound; this.compound = null; this.add(c); } return;
      case 'w': this.lw = lineNums(s)[0] ?? 1; return;
      case 'Bb': this.gradOn = true; return;
      case 'Bg': { const m = /\(([^)]*)\)/.exec(s); this.grad = m ? m[1] : null; return; }
      case 'BB': return;
      case 'Xh': {
        // the picture's placement: [a b c d tx ty] width height
        const m = /\[\s*([^\]]+)\]\s+(\d+)\s+(\d+)/.exec(s);
        if (m && !this.raster) this.raster = { kind: 'raster', m: m[1].trim().split(/\s+/).map(Number), w: +m[2], h: +m[3] };
        return;
      }
      default:
        if (FILL_COLOR.has(op)) { this.fill = colorOf(op, lineNums(s)); this.grad = null; }
        else if (STROKE_COLOR.has(op)) this.stroke = colorOf(op, lineNums(s));
    }
  }
  pushNode(x, y, ix = x, iy = y) {
    const sub = this.path[this.path.length - 1];
    sub.nodes.push({ x, y, ix, iy, ox: x, oy: y });
    this.cur = [x, y];
  }
  marker(m) {
    if (m.startsWith('%AI5_BeginRaster')) this.raster = null;
    else if (m.startsWith('%AI5_EndRaster')) { if (this.raster) this.add(this.raster); this.raster = null; }
    else if (m.startsWith('%AI5_BeginPlace')) this.placing = (this.placing || 0) + 1;
    else if (m.startsWith('%AI5_EndPlace')) { this.placing = Math.max(0, (this.placing || 1) - 1); if (!this.placing) this.add({ kind: 'placed' }); }
  }
  textBegin() { this.add({ kind: 'text' }); }
}

class NativeParser {
  constructor() {
    this.carry = null; this.skip = 0;
    this.section = 'head';          // head → styles → (setup) → art
    this.styleLines = []; this.gradLines = null; this.gradients = {};
    this.vis = new Builder(); this.src = new Builder();
    this.dict = 0; this.version = []; this.inText = false;
    this.lastXWObj = null; this.sourceStart = 0;
    this.styled = []; this.rasters = []; this.pathStarts = [];
    this.creator = null; this.lines = 0;
  }
  push(buf) {
    if (this.carry) { buf = Buffer.concat([this.carry, buf]); this.carry = null; }
    let i = 0;
    const n = buf.length;
    while (i < n) {
      if (this.skip > 0) { const k = Math.min(this.skip, n - i); i += k; this.skip -= k; continue; }
      let a = buf.indexOf(13, i), b = buf.indexOf(10, i);
      let j = a < 0 ? b : b < 0 ? a : Math.min(a, b);
      if (j < 0) {
        // no line end yet: keep the rest for the next piece (a very long line of picture data is dropped)
        if (n - i < (4 << 20)) this.carry = buf.subarray(i); else this.carry = null;
        return;
      }
      const line = buf.toString('latin1', i, Math.min(j, i + 4096));
      i = j + 1;
      if (buf[j] === 13 && buf[i] === 10) i++;
      this.line(line);
    }
  }
  line(l) {
    this.lines++;
    // a picture's bytes follow this line: skip them
    const bd = /^(?:%_)?%%BeginData:\s*(\d+)/.exec(l);
    if (bd) { this.skip = +bd[1]; return; }
    if (this.section === 'head') {
      if (!this.creator) { const m = /^%%AI8_CreatorVersion:\s*([\d.]+)/.exec(l); if (m) this.creator = m[1]; }
      if (l.startsWith('%AI5_BeginGradient')) { this.gradLines = [l]; return; }
      if (this.gradLines) { this.gradLines.push(l); if (l.startsWith('%AI5_EndGradient')) { this.gradient(this.gradLines); this.gradLines = null; } return; }
      if (l.startsWith('%AI9_BeginArtStyles')) { this.section = 'styles'; return; }
      if (l.startsWith('%AI5_BeginLayer')) { this.section = 'art'; return; }
      return;
    }
    if (this.section === 'styles') {
      if (l.startsWith('%AI9_EndArtStyles')) { this.section = 'setup'; return; }
      this.styleLines.push(l);
      return;
    }
    if (this.section === 'setup') { if (l.startsWith('%AI5_BeginLayer')) this.section = 'art'; return; }
    this.art(l);
  }
  /* ---- the artwork ---- */
  art(l) {
    const comment = l.startsWith('%_');
    const s = comment ? l.slice(2) : l;
    // versioned content: keep the newer branch, skip the alternate
    if (s.startsWith('%AI17_Begin_Content_if_version_gt')) { this.version.push(true); return; }
    if (s.startsWith('%AI17_Alternate_Content')) { if (this.version.length) this.version[this.version.length - 1] = false; return; }
    if (s.startsWith('%AI17_End_Versioned_Content')) { this.version.pop(); return; }
    if (this.version.length && !this.version[this.version.length - 1]) return;
    // art dictionaries (always written as comments) and opacity masks inside them: skipped
    if (comment && (this.dict > 0 || /^\/ArtDictionary :/.test(s))) {
      const opens = (s.match(/(^|\s)\/\w+ :(\s|$)/g) || []).length, closes = (s.match(/(^|\s);(\s|$)/g) || []).length;
      this.dict = Math.max(0, this.dict + opens - closes);
      return;
    }
    if (!comment && this.dict > 0) this.dict = 0;
    const B = comment ? this.src : this.vis;
    if (s.startsWith('%')) { B.marker(s); if (!comment && s.startsWith('%AI5_EndRaster') && B.last?.kind === 'raster') this.rasters.push(B.last); return; }
    // text objects: a small dictionary of their own
    if (this.inText) { if (/^;\s*$/.test(s)) this.inText = false; return; }
    if (s.startsWith('/AI11Text')) { this.inText = true; B.textBegin(); return; }
    const t = s.trimEnd();
    const sp = t.lastIndexOf(' ');
    const op = sp < 0 ? t : t.slice(sp + 1);
    if (op === 'XW') { if (!comment) this.xw(t); return; }
    if (op === 'm' && !comment && this.pathStarts.length < MAX_STARTS) { const v = lineNums(t); this.pathStarts.push([v[0], v[1]]); }
    B.op(op, t);
  }
  /* "n (style) XW": an object's appearance. Visible art drawn just before (the expanded art) and the source art
     written as comments in between belong to it. */
  xw(t) {
    const m = /^(\d+)\s+\((.*)\)\s+XW$/.exec(t);
    const style = m ? m[2] : '';
    if (!style) {
      this.lastXWObj = this.vis.last || null;
      this.src = new Builder();
      return;
    }
    const source = this.src.stack[0].kids;
    if (source.length && this.lastXWObj) this.styled.push({ style, expanded: this.lastXWObj, source });
    this.src = new Builder();
    this.lastXWObj = null;
  }
  gradient(lines) {
    const m = /^\(([^)]*)\)\s+(\d)\s+(\d+)\s+Bd/.exec(lines.find((x) => / Bd\s*$/.test(x)) || '');
    if (!m) return;
    const stops = [];
    for (const l of lines) {
      if (!/ %_BS\s*$/.test(l) && !/ Bs\s*$/.test(l)) continue;
      if (l.startsWith('%_')) continue;
      const v = lineNums(l);
      // color values …, then: colorStyle? 1 1 6 midpoint location — keep the last two (midpoint, location in %)
      const loc = v[v.length - 1], mid = v[v.length - 2];
      let color;
      const n = v.length - 5;
      if (n >= 7) color = rgbHex(v[4], v[5], v[6]);
      else if (n === 4) color = cmykHex(v[0], v[1], v[2], v[3]);
      else if (n === 1) color = rgbHex(v[0], v[0], v[0]);
      else color = '#808080';
      const alpha = v[v.length - 4];
      stops.push({ at: loc / 100, mid: mid / 100, color, alpha: Number.isFinite(alpha) ? Math.min(1, Math.max(0, alpha)) : 1 });
    }
    this.gradients[m[1]] = { type: +m[2] === 1 ? 'radial' : 'linear', stops: stops.sort((a, b) => a.at - b.at) };
  }
  result() {
    return { creator: this.creator, styles: parseStyles(this.styleLines.join('\n')), gradients: this.gradients, styled: this.styled.map(trimStyled), rasters: this.rasters.map((r) => ({ w: r.w, h: r.h, m: r.m })), pathStarts: this.pathStarts };
  }
}
/* keep just what lining up and rebuilding need */
function trimObj(o, depth = 0) {
  if (!o) return null;
  if (o.kind === 'group') return { kind: 'group', clip: o.clip, kids: depth > 6 ? [] : o.kids.slice(0, 64).map((k) => trimObj(k, depth + 1)) };
  if (o.kind === 'path') return { kind: 'path', subs: o.subs.slice(0, 64), fill: o.fill, stroke: o.stroke, lw: o.lw, compound: !!o.compound };
  if (o.kind === 'raster') return { kind: 'raster', w: o.w, h: o.h, m: o.m };
  return { kind: o.kind };
}
const trimStyled = (s) => ({ style: s.style, expanded: trimObj(s.expanded), source: s.source.slice(0, 16).map((o) => trimObj(o)) });

/* ---------- art styles: effects and their settings ---------- */
function a85(txt) {
  const out = [];
  let tup = [], i = 0;
  const s = txt.replace(/\s+/g, '');
  for (; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (s[i] === '~') break;
    if (s[i] === 'z' && !tup.length) { out.push(0, 0, 0, 0); continue; }
    if (c < 33 || c > 117) continue;
    tup.push(c - 33);
    if (tup.length === 5) { let v = 0; for (const d of tup) v = v * 85 + d; out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); tup = []; }
  }
  if (tup.length) { const n = tup.length; while (tup.length < 5) tup.push(84); let v = 0; for (const d of tup) v = v * 85 + d; const b = [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]; out.push(...b.slice(0, n - 1)); }
  return Buffer.from(out);
}
/* the paint in a FillStyle / StrokeStyle block → { color } | { grad } | null */
function paintOf(block, stroke) {
  const lines = block.split('\n');
  const vis = lines.map((l) => /(\d)\s+(\d)\s+Xd\s*$/.exec(l)).find(Boolean);
  if (vis && +(stroke ? vis[1] : vis[2]) === 0) return null;
  const g = /\(([^)]*)\)\s+([-\d.\s]+)Bg/.exec(block);
  if (g && !stroke) { const v = g[2].trim().split(/\s+/).map(Number); return { grad: g[1], angle: v[2] || 0 }; }
  const ops = stroke ? STROKE_COLOR : FILL_COLOR;
  for (const l of lines) {
    const t = l.trim(), sp = t.lastIndexOf(' '), op = t.slice(sp + 1);
    if (ops.has(op)) { const c = colorOf(op, lineNums(t)); if (c) return { color: c, width: stroke ? lineNums(block.match(/([-\d.]+)\s+w\b/)?.[0] || '1 w')[0] : undefined }; }
  }
  if (/\]\s+p\s*$/m.test(block)) return { pattern: true };
  return null;
}
/* a Photoshop filter's settings (a small descriptor): 4-letter keys with whole-number or enum values */
function psSettings(buf) {
  const s = buf.toString('latin1'), out = {};
  for (const m of s.matchAll(/([A-Za-z ]{4})\x00\x00\x00\x00long([\s\S]{4})/g)) out[m[1].trim()] = m[2].charCodeAt(0) << 24 | m[2].charCodeAt(1) << 16 | m[2].charCodeAt(2) << 8 | m[2].charCodeAt(3);
  for (const m of s.matchAll(/([A-Za-z ]{4})\x00\x00\x00\x00doub([\s\S]{8})/g)) out[m[1].trim()] = Buffer.from(m[2], 'latin1').readDoubleBE(0);
  for (const m of s.matchAll(/([A-Za-z ]{4})\x00\x00\x00\x00UntF[\s\S]{4}([\s\S]{8})/g)) out[m[1].trim()] = Buffer.from(m[2], 'latin1').readDoubleBE(0);
  const gt = /Grnt[\s\S]{4}Grnt([A-Za-z]{4})/.exec(s);
  if (gt) out.Grnt = gt[1];
  return out;
}
const BLEND_NAMES = ['source-over', 'multiply', 'screen', 'overlay', 'soft-light', 'hard-light', 'color-dodge', 'color-burn', 'darken', 'lighten', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];
function parseStyles(text) {
  const styles = {};
  const heads = [...text.matchAll(/\/KnownStyle :\s*\((.*?)\) \/Name ,/g)];
  heads.forEach((h, k) => {
    const body = text.slice(h.index + h[0].length, k + 1 < heads.length ? heads[k + 1].index : text.length);
    const st = { effects: [], fills: [], strokes: [], opacity: 1, blend: 'source-over', simple: /^\s*\/SimpleStyle/.test(body) };
    const parts = body.split('/BasicFilter :').slice(1);
    for (const part of parts) {
      const fm = /^\s*\((.*?)\)\s+(\d)\s+\d\s+\/Filter ,\s*(\d) \/Visible ,/.exec(part);
      if (!fm) continue;
      const name = fm[1].trim(), visible = fm[3] === '1';
      if (!visible) continue;
      if (name === 'Fill Style Filter') { const f = /\/FillStyle :([\s\S]*?)\/Def ;/.exec(part); const p = f && paintOf(f[1], false); if (p) st.fills.push(p); continue; }
      if (name === 'Stroke Style Filter') { const f = /\/StrokeStyle :([\s\S]*?)\/Def ;/.exec(part); const p = f && paintOf(f[1], true); if (p) st.strokes.push(p); continue; }
      if (name === 'Blend Style Filter') {
        const b = /\/BlendStyle :\s*(\d+)\s+([\d.]+)/.exec(part);
        // the last one (the whole object's) wins
        if (b) { st.blend = BLEND_NAMES[+b[1]] || 'source-over'; st.opacity = Math.min(1, Math.max(0, +b[2])); }
        continue;
      }
      if (name === 'Conduit Filter' || name === 'Chain Style Filter' || name === 'Stack Style Filter') continue;
      const params = {};
      for (const m of part.matchAll(/([-\d.]+) \/(Real|Int|Bool) \(([^)]*)\) ,/g)) params[m[3]] = +m[1];
      for (const m of part.matchAll(/\(([^()]*)\) \/(String|UnicodeString) \(([^)]*)\) ,/g)) params[m[3]] = m[1];
      for (const m of part.matchAll(/\/FillStyle :([\s\S]*?)\/Def ;\s*\((\w+)\) ,/g)) { const p = paintOf(m[1], false); if (p?.color) params[m[2]] = p.color; }
      const bin = /\/Binary : \/ASCII85Decode ,\s*([\s\S]*?~>)/.exec(part);
      if (bin) {
        const raw = bin[1].split('\n').map((l) => l.replace(/^%/, '')).join('');
        try { Object.assign(params, psSettings(a85(raw))); } catch (_) { /* unreadable */ }
      }
      st.effects.push({ name, params });
    }
    styles[h[1]] = st;
  });
  return styles;
}

/* ---------- the whole thing ---------- */
async function readAiNative(p, onProgress) {
  const pdf = await PdfFile.open(p);
  try {
    const streams = await privateStreams(pdf);
    if (!streams || !streams.length) return null;
    const head = (await readAt(pdf.fh, streams[0].start, 24)).toString('latin1');
    let dec, skipHead = 0;
    if (head.startsWith('%AI24_ZStandard_Data')) {
      if (typeof zlib.createZstdDecompress !== 'function') throw new Error('Zstandard is not available');
      dec = zlib.createZstdDecompress(); skipHead = 20;
    } else if (head.startsWith('%AI12_CompressedData')) {
      // zlib, or bare deflate in some versions
      dec = head.charCodeAt(20) === 0x78 ? zlib.createInflate() : zlib.createInflateRaw(); skipHead = 20;
    }
    else dec = null;
    const parser = new NativeParser();
    const total = streams.reduce((t, s) => t + s.length, 0);
    let done = 0;
    const finished = dec ? new Promise((res, rej) => { dec.on('data', (c) => parser.push(c)); dec.on('end', res); dec.on('error', rej); }) : null;
    let first = true;
    for (const s of streams) {
      for (let off = 0; off < s.length; off += 4 << 20) {
        let chunk = await readAt(pdf.fh, s.start + off, Math.min(4 << 20, s.length - off));
        if (first) { chunk = chunk.subarray(skipHead); first = false; }
        if (dec) { if (!dec.write(chunk)) await new Promise((r) => dec.once('drain', r)); }
        else parser.push(chunk);
        done += chunk.length;
        onProgress?.(done / total);
      }
    }
    if (dec) { dec.end(); await finished; }
    return parser.result();
  } finally { await pdf.close(); }
}

module.exports = { readAiNative, parseStyles, NativeParser, PdfFile, privateStreams };
