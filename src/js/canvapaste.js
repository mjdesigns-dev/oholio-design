/* Oholio Design — paste from Canva.
   When you copy in Canva, it puts a full description of what you copied on the clipboard, tucked inside the
   web-page version of the copy (a data-canva-clipboard attribute holding the design's own data), plus the text
   with its styling as ordinary HTML. Oholio Design reads both and rebuilds each item where it was on the page:
   - text stays editable: its words, font, size, weight, italic, color, letter spacing, line spacing, capitals,
     alignment and box width. A box that mixes styles ("Sunday **Service**") comes in as matching pieces, grouped;
   - shapes come in as vector shapes with Canva's exact outlines and colors; lines as lines;
   - groups stay grouped; rotation and transparency carry over;
   - photos and graphics: Canva puts only which picture it was on the clipboard, never the picture itself, so
     each comes in as a photo placeholder of the same size and place to drop your own picture into.
   Sizes match when the artboard is the same shape as the Canva page; otherwise items keep their printed size
   (Canva measures in pixels at 96 per inch). Canva names fonts by its own codes: Oholio Design knows some, and
   asks about the others once, then remembers. */
'use strict';

const CanvaPaste = (() => {
  // Canva's codes for some fonts (found by copying text set in them)
  const KNOWN_FONTS = { YACgEbc43jc: 'Kollektif', YACgEZ1cb1Q: 'Arimo' };
  const fontMap = () => ({ ...KNOWN_FONTS, ...(store.get('canvaFonts', {}) || {}) });

  const is = (html) => typeof html === 'string' && html.includes('data-canva-clipboard="');

  /* the design data: base64 of UTF-16 text (UTF-8 also accepted) */
  function decode(html) {
    const m = /data-canva-clipboard="([^"]+)"/.exec(html || '');
    if (!m) return null;
    try {
      const bin = atob(m[1].replace(/&amp;/g, '&').replace(/\s+/g, ''));
      const u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      let txt = new TextDecoder('utf-16le').decode(u);
      if (!/^\s*\{/.test(txt)) txt = new TextDecoder().decode(u);
      const data = JSON.parse(txt);
      return data && Array.isArray(data.A) ? data : null;
    } catch (_) { return null; }
  }

  /* ---- the HTML part: each text box's paragraphs and styled runs ---- */
  const styleMap = (n) => {
    const o = {};
    for (const part of String(n?.getAttribute?.('style') || '').split(';')) {
      const i = part.indexOf(':');
      if (i > 0) o[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim();
    }
    return o;
  };
  const px = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
  const norm = (s) => String(s || '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
  function textBlocks(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const out = [];
    for (const d of doc.querySelectorAll('div[style]')) {
      const css = styleMap(d);
      if (!css['font-size']) continue;
      const paras = [];
      for (const p of d.querySelectorAll('p, li')) {
        if (p.querySelector('p, li')) continue;
        const spans = [...p.querySelectorAll('span')].filter((s) => !s.querySelector('span'));
        const runs = spans.length ? spans.map((s) => ({ text: s.textContent.replace(/ /g, ' '), css: { ...styleMap(p), ...styleMap(s) } })) : [{ text: p.textContent.replace(/ /g, ' '), css: styleMap(p) }];
        paras.push(runs);
      }
      if (!paras.length) paras.push([{ text: d.textContent, css: {} }]);
      out.push({ css, paras, text: norm(paras.map((r) => r.map((x) => x.text).join('')).join(' ')), used: false });
    }
    return out;
  }

  /* ---- placing: Canva measures from the page's top left, each item as an unrotated box (A top, B left,
     D width, C height) turned E degrees about its center; a group's items are measured from the group ---- */
  const PAGE = { map: (x, y) => [x, y], rot: 0, op: 1 };
  function frameOf(el, parent) {
    const gx = el.B || 0, gy = el.A || 0, gw = el.D || 0, gh = el.C || 0, r = ((el.E || 0) * Math.PI) / 180;
    const c = Math.cos(r), s = Math.sin(r);
    return {
      map: (x, y) => { const dx = x - gw / 2, dy = y - gh / 2; return parent.map(gx + gw / 2 + dx * c - dy * s, gy + gh / 2 + dx * s + dy * c); },
      rot: parent.rot + (el.E || 0),
      op: parent.op * (el.F ?? 1),
    };
  }
  const boxOf = (el, frame) => {
    const w = el.D || 0, h = el.C || 0;
    const [cx, cy] = frame.map((el.B || 0) + w / 2, (el.A || 0) + h / 2);
    return { cx, cy, w, h, rot: frame.rot + (el.E || 0), op: frame.op * (el.F ?? 1) };
  };

  /* ---- text ---- */
  const textOf = (rich) => (Array.isArray(rich?.A) ? rich.A.join('') : '').replace(/\n$/, '');
  function fontIdOf(rich) {
    for (const st of rich?.C || []) if (st && typeof st.C === 'string') return st.C.split(',')[0];
    return null;
  }
  const weightOf = (v) => { if (!v) return 400; if (v === 'bold') return 700; if (v === 'normal') return 400; const n = parseInt(v, 10); return Number.isFinite(n) ? n : 400; };
  const alignOf = (v) => (['left', 'center', 'right', 'justify'].includes(v) ? v : v === 'start' ? 'left' : v === 'end' ? 'right' : 'left');
  /* the text box's own style, from its HTML (or Canva's data when there's no HTML for it) */
  function baseStyle(block, rich) {
    const css = block?.css || {};
    const st0 = (rich?.C || []).find((s) => s && (s.G || s.M)) || {};
    const size = px(css['font-size']) || px(st0.G) || 24;
    const lsEm = css['letter-spacing'] && /em$/.test(css['letter-spacing']) ? parseFloat(css['letter-spacing']) : css['letter-spacing'] && /px$/.test(css['letter-spacing']) ? parseFloat(css['letter-spacing']) / size : 0;
    const lh = css['line-height'] && !/px$/.test(css['line-height']) ? parseFloat(css['line-height']) : css['line-height'] ? parseFloat(css['line-height']) / size : 1.4;
    return { size, tracking: Math.round((lsEm || 0) * 1000), lineHeight: Number.isFinite(lh) && lh > 0 ? lh : 1.4, upper: css['text-transform'] === 'uppercase', align: alignOf(css['text-align'] || st0.c) };
  }
  const runStyle = (r, base, st0) => ({
    size: px(r.css['font-size']) || base.size,
    weight: weightOf(r.css['font-weight'] || st0.I),
    italic: (r.css['font-style'] || st0.K) === 'italic',
    color: r.css.color || st0.M || '#000000',
    underline: /underline/.test(r.css['text-decoration'] || ''),
  });
  const sameStyle = (a, b) => a.size === b.size && a.weight === b.weight && a.italic === b.italic && String(a.color).toLowerCase() === String(b.color).toLowerCase();

  /* one Canva text box → one text layer, or several (grouped) when its styles are mixed */
  function textLayers(rich, box, k, ctx) {
    const text = textOf(rich);
    if (!text.trim()) return [];
    const block = ctx.takeBlock(text);
    const base = baseStyle(block, rich);
    const st0 = (rich?.C || []).find((s) => s && (s.G || s.M || s.I)) || {};
    const fid = fontIdOf(rich);
    const font = ctx.fontFor(fid);
    // paragraphs of styled runs (from the HTML; the plain text in one style when there's none)
    const paras = block ? block.paras.map((runs) => runs.map((r) => ({ text: r.text, ...runStyle(r, base, st0) })).filter((r) => r.text.length || runs.length === 1))
      : text.split('\n').map((t) => [{ text: t, size: base.size, weight: weightOf(st0.I), italic: st0.K === 'italic', color: st0.M || '#000000' }]);
    const mk = (t, st, extra = {}) => {
      const L = makeTextLayer({ text: t, font, size: Math.max(1, st.size * k), weight: st.weight, italic: st.italic, color: st.color, align: base.align, tracking: base.tracking, lineHeight: base.lineHeight, upper: base.upper, ...extra });
      L.canvaFont = fid || null;
      L.opacity = box.op;
      ensureFontLoaded(L.font, L.weight, L.italic);
      return L;
    };
    const all = paras.flat();
    const W = box.w * k, cx = box.cx, cy = box.cy;
    const r0 = (box.rot * Math.PI) / 180, c0 = Math.cos(r0), s0 = Math.sin(r0);
    // Did Canva wrap the lines? Its box is about 1.18 × the size tall for one line, plus a line height for
    // each line after. Text that didn't wrap stays on its lines here (a stand-in font may be a little wider),
    // held at the edge it's aligned to; text that wrapped wraps at the same width.
    const lines = Math.max(1, Math.round((box.h / Math.max(1, base.size) - 1.18) / base.lineHeight) + 1);
    const wraps = lines > paras.length;
    const boxed = wraps ? { boxW: W + 0.5 } : {};
    const shift = (w) => (wraps || base.align === 'center' || base.align === 'justify' ? 0 : base.align === 'right' ? (W - w) / 2 : -(W - w) / 2);
    const uniform = all.every((r) => sameStyle(r, all[0]));
    if (uniform) {
      const L = mk(paras.map((runs) => runs.map((r) => r.text).join('')).join('\n'), all[0], boxed);
      measureTextLayer(L);
      const dx = shift(L.w);
      Object.assign(L, { cx: cx + dx * c0, cy: cy + dx * s0, rot: box.rot });
      return [L];
    }
    // mixed styles: paragraphs stacked top to bottom; a paragraph that mixes styles on one line is laid out
    // piece by piece; one that would wrap takes its main style
    const pieces = [];
    let y = 0;
    const lead = (runs) => runs.slice().sort((a, b) => b.text.length - a.text.length)[0];
    for (let i = 0; i < paras.length;) {
      const runs = paras[i];
      const one = runs.every((r) => sameStyle(r, runs[0]));
      if (one) {
        // consecutive paragraphs in one style become one layer
        let j = i + 1;
        while (j < paras.length && paras[j].every((r) => sameStyle(r, runs[0]))) j++;
        const L = mk(paras.slice(i, j).map((rs) => rs.map((r) => r.text).join('')).join('\n'), runs[0], boxed);
        measureTextLayer(L);
        pieces.push({ list: [{ L, x: shift(L.w) }], h: L.h, top: y });
        y += L.h; i = j; continue;
      }
      const parts = runs.filter((r) => r.text.length).map((r) => { const L = mk(r.text, r); measureTextLayer(L); return L; });
      const total = parts.reduce((s, L) => s + L.w, 0);
      if (!wraps || total <= W * 1.02) {
        const h = Math.max(...parts.map((L) => L.h));
        let x = base.align === 'center' ? (W - total) / 2 : base.align === 'right' ? W - total : 0;
        const list = parts.map((L) => { const o = { L, x: x + L.w / 2 - W / 2 }; x += L.w; return o; });
        pieces.push({ list, h, top: y, inline: true });
        y += h;
      } else {
        const L = mk(runs.map((r) => r.text).join(''), lead(runs), boxed);
        measureTextLayer(L);
        pieces.push({ list: [{ L, x: shift(L.w) }], h: L.h, top: y });
        y += L.h;
      }
      i++;
    }
    // stack them in the box, centered on it like Canva's, all turned with it
    const c = c0, s = s0;
    const out = [];
    for (const p of pieces) for (const { L, x } of p.list) {
      const dy = p.top + p.h / 2 - y / 2;
      L.cx = cx + x * c - dy * s; L.cy = cy + x * s + dy * c; L.rot = box.rot;
      out.push(L);
    }
    return out;
  }

  /* ---- shapes, lines, pictures ---- */
  const esc = (s) => String(s).replace(/[&"<>]/g, (ch) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' }[ch]));
  const colorOf = (v) => (typeof v === 'string' && /^#|^rgb/i.test(v) ? v : null);
  function shapeLayer(el, box, k) {
    const vw = el.a?.D || el.c?.A?.D || 100, vh = el.a?.C || el.c?.A?.C || 100;
    const body = (el.b || []).map((p) => {
      const fill = colorOf(p?.B?.C) || colorOf(p?.B) || (p?.B ? '#8a8f98' : 'none');
      const stroke = colorOf(p?.C?.C) || colorOf(p?.C);
      return p && typeof p.A === 'string' ? `<path d="${esc(p.A)}" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="${+(p.C?.B || p.C?.A || 1) || 1}"` : ''}/>` : '';
    }).join('');
    const paths = body ? svgToVectorPaths(body, vw, vh, '#000000') : [];
    if (!paths.length) return null;
    const L = makeVectorLayer({ paths, vw, vh, w: Math.max(1, box.w * k), h: Math.max(1, box.h * k), cx: box.cx, cy: box.cy, name: 'Shape' });
    L.rot = box.rot; L.opacity = box.op;
    return L;
  }
  function lineLayer(el, frame, k, toAb) {
    const a = el.b?.C, b = el.c?.C;
    if (!a || !b) return null;
    const [x1, y1] = toAb(...frame.map(a.B || 0, a.A || 0)), [x2, y2] = toAb(...frame.map(b.B || 0, b.A || 0));
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 0.5) return null;
    const color = colorOf(el.d) || '#000000';
    const L = makeShapeLayer('rect', { w: len, h: Math.max(0.5, (el.a || 1) * k), fill: { type: 'solid', color, color2: color, angle: 90 }, strokeWidth: 0 });
    L.name = 'Line';
    L.cx = (x1 + x2) / 2; L.cy = (y1 + y2) / 2;
    L.rot = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
    L.opacity = frame.op * (el.F ?? 1);
    return L;
  }
  function pictureLayer(box, k) {
    const L = makeFrameLayer('rect');
    L.w = Math.max(4, box.w * k); L.h = Math.max(4, box.h * k);
    L.cx = box.cx; L.cy = box.cy; L.rot = box.rot; L.opacity = box.op;
    L.name = 'Photo from Canva';
    coverCrop(L);
    return L;
  }

  /* ---- the whole paste ---- */
  async function paste(html) {
    const data = decode(html);
    if (!data) return false;
    const ab = AB();
    if (!ab) return false;
    // the scale: the same spot and size on an artboard the same shape as the Canva page; otherwise the same
    // printed size (Canva's pixels are 96 to the inch)
    const pw = data.B, ph = data.C;
    const sameShape = pw > 0 && ph > 0 && Math.abs(pw / ph - ab.w / ab.h) < 0.01;
    const k = sameShape ? ab.w / pw : abDPI(ab) / 96;
    const toAb = (x, y) => [ab.x + x * k, ab.y + y * k];
    const blocks = textBlocks(html);
    const unknown = new Map();   // Canva font code → an example of the text set in it
    const map = fontMap();
    const ctx = {
      takeBlock(text) {
        const t = norm(text);
        let b = blocks.find((x) => !x.used && x.text === t) || blocks.find((x) => !x.used && (x.text.startsWith(t.slice(0, 20)) || t.startsWith(x.text.slice(0, 20))));
        if (b) b.used = true;
        return b || null;
      },
      fontFor(id) {
        const name = id ? map[id] : null;
        if (name && (BUNDLED_FONTS.some((f) => f.name === name) || fontIsAvailable(name))) return name;
        if (id && !unknown.has(id)) unknown.set(id, { name: name || null });
        return name || 'Inter';
      },
    };
    const made = [];        // [layer, groupKey]
    let pictures = 0, skipped = 0;
    const walk = (els, frame, groupKey) => {
      for (const el of els || []) {
        if (!el || typeof el !== 'object') continue;
        const kind = el['A?'];
        if (kind === 'H' && Array.isArray(el.c)) { walk(el.c, frameOf(el, frame), uid('cg')); continue; }
        const box0 = boxOf(el, frame);
        const [cx, cy] = toAb(box0.cx, box0.cy);
        const box = { ...box0, cx, cy };
        const add = (L) => { if (L) { L.ab = ab.id; made.push([L, groupKey]); } };
        if (kind === 'K') {
          const Ls = textLayers(el.a?.C, box, k, ctx);
          const key = Ls.length > 1 && !groupKey ? uid('cg') : groupKey;
          for (const L of Ls) { L.ab = ab.id; made.push([L, key]); }
          if (!Ls.length) skipped++;
        } else if (kind === 'J') {
          const S = shapeLayer(el, box, k);
          if (S) add(S); else skipped++;
          // words typed inside the shape
          const inner = el.f?.[0]?.A?.C;
          if (inner && textOf(inner).trim()) {
            const Ls = textLayers(inner, { ...box, w: box.w * 0.9 }, k, ctx);
            for (const L of Ls) add(L);
          }
        } else if (kind === 'U') add(lineLayer(el, frame, k, toAb));
        else if (kind === 'I') { add(pictureLayer(box, k)); pictures++; }
        else skipped++;
      }
    };
    walk(data.A, PAGE, null);
    if (!made.length) { toast('Nothing in that Canva copy could be pasted here.', 'info'); return true; }
    // stacked as in Canva (its list runs bottom to top), above what's selected now
    const idx = App.sel.map(layerIndex).filter((n) => n >= 0);
    let at = idx.length ? Math.max(...idx) + 1 : App.layers.length;
    const groups = new Map();
    for (const [L, key] of made) {
      if (key) {
        if (!groups.has(key)) { const g = uid('g'); groups.set(key, g); App.groups[g] = { name: 'Group from Canva', collapsed: false }; }
        L.group = groups.get(key);
      }
      if (L.type === 'text') L.name = textLayerName(L);
      App.layers.splice(at++, 0, L);
    }
    cleanupGroups();
    setSelection(made.map(([L]) => L.id), { expand: false });
    commit('Paste from Canva');
    UI.selectionChanged();
    requestRender();
    const notes = [];
    if (pictures) notes.push(`Canva doesn’t share ${pictures === 1 ? 'the photo or graphic' : 'photos or graphics'} when you copy, so ${pictures === 1 ? 'it has' : 'they have'} a placeholder in the same spot: drop your picture onto it.`);
    if (skipped) notes.push(`${skipped} item${skipped === 1 ? '' : 's'} (like a chart or video) couldn’t come across.`);
    toast(`Pasted ${made.length} item${made.length === 1 ? '' : 's'} from Canva.` + (notes.length ? ' ' + notes.join(' ') : ''), 'ok', notes.length ? 8000 : 3600);
    if (unknown.size) setTimeout(() => matchFonts(unknown, made.map(([L]) => L)), 250);
    return true;
  }

  /* Canva fonts Oholio Design doesn't know (or that aren't on this Mac): pick one for each; it's remembered */
  function matchFonts(unknown, layers) {
    const rows = [];
    const picked = new Map();
    for (const [id, info] of unknown) {
      const sample = layers.find((L) => L.type === 'text' && L.canvaFont === id);
      const cur = sample?.font || 'Inter';
      picked.set(id, cur);
      const say = info.name ? `“${info.name}” isn’t on this Mac.` : 'A font Oholio Design doesn’t know yet.';
      rows.push(el('div', { class: 'cfm-row' },
        el('div', { class: 'cfm-what' }, el('b', {}, sample ? `“${textLayerName(sample)}”` : 'Text'), el('span', {}, say)),
        fontPicker({ label: 'Use', get: () => picked.get(id), set: (name) => picked.set(id, name) })));
    }
    openModal({
      title: 'Match Canva fonts',
      body: el('div', { class: 'cfm' }, el('p', { class: 'modal-text' }, 'Canva names its fonts by code, so pick the font each one is (or one you’d like instead). Oholio Design remembers your choice for next time.'), ...rows),
      actions: [{ label: 'Not now' }, { label: 'Use these fonts', primary: true, onClick: () => {
        const saved = { ...(store.get('canvaFonts', {}) || {}) };
        for (const [id, name] of picked) {
          saved[id] = name;
          for (const L of App.layers) if (L.type === 'text' && L.canvaFont === id && L.font !== name) { L.font = name; ensureFontLoaded(name, L.weight, L.italic); measureTextLayer(L); }
        }
        store.set('canvaFonts', saved);
        commit('Canva fonts');
        UI.refreshProps(true); requestRender();
      } }],
    });
  }

  return { is, decode, paste, textBlocks, KNOWN_FONTS };
})();
