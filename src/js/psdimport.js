/* Oholio Design — opening Photoshop (PSD) files.
   A PSD opens as a new design, or comes in as a group when it's dropped onto a design that's open. Wherever
   Oholio Design has the same thing, it comes in as the real, editable thing:
     · type layers → text (font, size, weight, italic, color, letter spacing, line spacing, alignment, all caps,
       underline, strikethrough); text that mixes styles on a line comes in piece by piece, in the same spots
     · shape layers (color or gradient fill, stroke) → vector shapes
     · pixel layers and smart objects → pictures, with their layer masks and clipping masks applied
     · folders → groups, Photoshop artboards → artboards, hidden layers stay hidden, opacity and blend modes
     · drop shadows, outer glows and strokes → shadows, glows and outlines; a color overlay recolors text and shapes
   What has no match is listed in a note when the file opens: adjustment layers (Levels, Curves…) are left out,
   other layer styles (bevels, inner shadows, gradient overlays…) aren't drawn, and warped, vertical or
   on-a-path text comes in as a picture so it still looks the same.
   Files are read by ag-psd (src/vendor/ag-psd.js, MIT), the same library that writes PSD exports. */
'use strict';

const PSD_BLEND_IN = {
  normal: 'source-over', 'pass through': 'source-over', multiply: 'multiply', screen: 'screen', overlay: 'overlay', darken: 'darken',
  lighten: 'lighten', 'color dodge': 'color-dodge', 'color burn': 'color-burn', 'hard light': 'hard-light', 'soft light': 'soft-light',
  difference: 'difference', exclusion: 'exclusion', hue: 'hue', saturation: 'saturation', color: 'color', luminosity: 'luminosity',
};
/* Photoshop modes there's no exact match for: the closest one */
const PSD_BLEND_NEAR = {
  'linear dodge': 'screen', 'lighter color': 'lighten', 'linear burn': 'multiply', 'darker color': 'darken', 'vivid light': 'hard-light',
  'linear light': 'hard-light', 'pin light': 'hard-light', 'hard mix': 'hard-light', subtract: 'difference', divide: 'color-dodge', dissolve: 'source-over',
};

/* ---------- small helpers ---------- */
function psdHex(c, fallback = '#000000') {
  if (!c || typeof c !== 'object') return fallback;
  if ('r' in c) return rgbToHex(c.r, c.g, c.b);
  if ('c' in c && 'k' in c) { const k = 1 - c.k / 255; return rgbToHex(255 * (1 - c.c / 255) * k, 255 * (1 - c.m / 255) * k, 255 * (1 - c.y / 255) * k); }
  if ('h' in c && 'b' in c) {
    // hue 0–360, saturation and brightness 0–1
    const h = ((c.h % 360) + 360) % 360 / 60, s = clamp(c.s, 0, 1), v = clamp(c.b, 0, 1) * 255;
    const f = h - Math.floor(h), p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
    const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][Math.floor(h) % 6];
    return rgbToHex(r, g, b);
  }
  if ('k' in c) { const g = 255 - c.k; return rgbToHex(g, g, g); }
  return fallback;
}
/* a Photoshop length → pixels (points count at the file's resolution) */
const psdLen = (v, res = 72) => (v == null ? 0 : typeof v === 'number' ? v : v.units === 'Points' ? (v.value || 0) * res / 72 : v.value || 0);
const psdOn = (e) => !!e && e.enabled !== false;
const psdFirst = (e) => (Array.isArray(e) ? e.find(psdOn) || null : psdOn(e) ? e : null);
function psdBlend(mode, notes) {
  if (!mode) return 'source-over';
  if (PSD_BLEND_IN[mode]) return PSD_BLEND_IN[mode];
  if (PSD_BLEND_NEAR[mode]) { if (mode !== 'dissolve') notes.add('a few blend modes matched to the closest one'); return PSD_BLEND_NEAR[mode]; }
  return 'source-over';
}
function psdResolution(psd) {
  const r = psd.imageResources?.resolutionInfo;
  if (!r || !r.horizontalResolution) return 72;
  return r.horizontalResolutionUnit === 'PPCM' ? r.horizontalResolution * 2.54 : r.horizontalResolution;
}
function psdPixelsOf(cv) {
  try { return cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, cv.width, cv.height); } catch (_) { return null; }
}

/* ---------- reading the file ---------- */
async function psdBytes(blob) {
  if (blob instanceof Blob) return new Uint8Array(await blob.arrayBuffer());
  if (blob?.path && blob.size) {
    // a big file from the desktop app: brought over in parts
    const out = new Uint8Array(blob.size);
    const step = 64 * 1024 * 1024;
    for (let at = 0; at < blob.size; at += step) out.set(await window.oholiNative.readFileRange({ path: blob.path, start: at, end: Math.min(blob.size, at + step) }), at);
    return out;
  }
  throw new Error('The file couldn’t be read.');
}
function psdReadError(name, err) {
  const m = String(err?.message || err || '');
  if (/signature/i.test(m)) return `“${name}” isn’t a Photoshop file Oholio Design can read.`;
  if (/color mode|bits|bitmap|indexed|multichannel|duotone|lab/i.test(m)) return `“${name}” uses a color mode Oholio Design can’t read yet. In Photoshop, choose Image › Mode › RGB Color and Image › Mode › 8 Bits/Channel, save, and open it again.`;
  if (/memory|allocation|array buffer|invalid array length/i.test(m)) return `“${name}” is too big to open here. In Photoshop, save a copy with fewer layers or a smaller size and open that.`;
  return `Couldn’t open “${name}”: ${m}`;
}

/* ---------- masks and clipping ---------- */
/* a layer mask: the layer's pixels fade wherever the mask is dark */
function psdApplyMask(cv, left, top, m) {
  const mw = Math.max(0, (m.right || 0) - (m.left || 0)), mh = Math.max(0, (m.bottom || 0) - (m.top || 0));
  const def = m.defaultColor ?? 0;
  const src = m.canvas ? psdPixelsOf(m.canvas) : m.imageData || null;
  if ((!src || !mw || !mh) && def >= 255) return cv;
  const out = newCanvas(cv.width, cv.height), x = out.getContext('2d', { willReadFrequently: true });
  x.drawImage(cv, 0, 0);
  const img = x.getImageData(0, 0, cv.width, cv.height), d = img.data;
  const md = src?.data;
  const ml = m.positionRelativeToLayer ? left + (m.left || 0) : m.left || 0, mt = m.positionRelativeToLayer ? top + (m.top || 0) : m.top || 0;
  const ox = left - ml, oy = top - mt;
  for (let y = 0; y < cv.height; y++) {
    const my = y + oy, inRow = md && my >= 0 && my < mh;
    let i = y * cv.width * 4;
    for (let xx = 0; xx < cv.width; xx++, i += 4) {
      const mx = xx + ox;
      const v = inRow && mx >= 0 && mx < mw ? md[(my * mw + mx) * 4] : def;
      if (v < 255) d[i + 3] = (d[i + 3] * v / 255) | 0;
    }
  }
  x.putImageData(img, 0, 0);
  return out;
}
/* a clipped layer shows only where the layer it's clipped to has pixels */
function psdClip(cv, left, top, base) {
  const out = newCanvas(cv.width, cv.height), x = out.getContext('2d');
  x.drawImage(cv, 0, 0);
  x.globalCompositeOperation = 'destination-in';
  if (base?.canvas) x.drawImage(base.canvas, base.left - left, base.top - top);
  else x.clearRect(0, 0, cv.width, cv.height);
  return out;
}
/* a layer's own pixels, masks applied (null when it has none) */
function psdLayerPixels(c) {
  let cv = c.canvas;
  if (!cv || !cv.width || !cv.height) return null;
  const left = c.left || 0, top = c.top || 0;
  let hide = false;
  for (const m of [c.mask, c.realMask]) {
    if (!m || m.disabled) continue;
    if (m.fromVectorData && c.vectorFill) continue;           // a shape layer's pixels are already its shape
    const empty = !(m.canvas || m.imageData) || m.right - m.left <= 0 || m.bottom - m.top <= 0;
    if (empty && (m.defaultColor ?? 0) < 255) { hide = true; continue; }   // a "hide all" mask
    cv = psdApplyMask(cv, left, top, m);
  }
  return { canvas: cv, left, top, hide };
}
/* one color all over (Photoshop's Background layer is often just white): that color, else null */
function psdFlatColor(cv) {
  const d = psdPixelsOf(cv)?.data;
  if (!d || !d.length) return null;
  const n = d.length / 4, step = Math.max(1, Math.floor(n / 5000));
  const r = d[0], g = d[1], b = d[2];
  for (let i = 0; i < n; i += step) { const k = i * 4; if (d[k + 3] < 255 || Math.abs(d[k] - r) > 1 || Math.abs(d[k + 1] - g) > 1 || Math.abs(d[k + 2] - b) > 1) return null; }
  const k = (n - 1) * 4;
  if (d[k + 3] < 255 || Math.abs(d[k] - r) > 1 || Math.abs(d[k + 1] - g) > 1 || Math.abs(d[k + 2] - b) > 1) return null;
  return rgbToHex(r, g, b);
}

/* ---------- layer styles ---------- */
/* the layer styles Oholio Design can show: shadow, glow, stroke, color overlay (fill) and gradient overlay (grad);
   `other` says there are more (bevels, inner shadows, satin, patterns), which can't be */
function psdEffectsOf(c) {
  const e = c.effects;
  if (!e || e.disabled) return {};
  const out = { shadow: psdFirst(e.dropShadow), glow: psdFirst(e.outerGlow), stroke: psdFirst(e.stroke), fill: psdFirst(e.solidFill), grad: psdFirst(e.gradientOverlay) };
  out.other = ['innerShadow', 'innerGlow', 'bevel', 'satin', 'patternOverlay'].some((k) => psdFirst(e[k]));
  if (out.grad && !psdGradUsable(out.grad)) { out.other = true; out.grad = null; }
  return out;
}
const psdGradUsable = (g) => !!g && g.gradient?.type === 'solid' && g.gradient.colorStops?.length && ['linear', 'radial', 'reflected'].includes(g.type || 'linear');
/* a Photoshop gradient's stops: [{ at, color, alpha }] from 0 to 1, reversed if it's set to reverse */
function psdStops(gr, reverse) {
  const alphaAt = (at) => {
    const os = (gr.opacityStops || []).slice().sort((a, b) => a.location - b.location);
    if (!os.length) return 1;
    if (at <= os[0].location) return os[0].opacity;
    for (let i = 1; i < os.length; i++) if (at <= os[i].location) { const a = os[i - 1], b = os[i]; const k = (at - a.location) / Math.max(1e-6, b.location - a.location); return a.opacity + (b.opacity - a.opacity) * k; }
    return os[os.length - 1].opacity;
  };
  let stops = gr.colorStops.map((q) => ({ at: clamp(q.location, 0, 1), color: psdHex(q.color), alpha: Math.round(clamp(alphaAt(q.location), 0, 1) * 1000) / 1000 }));
  if (reverse) stops = stops.map((q) => ({ ...q, at: 1 - q.at }));
  return stops.sort((a, b) => a.at - b.at);
}
/* the color of a gradient at a spot (for stops cut off at the ends) */
function psdStopAt(stops, at) {
  if (at <= stops[0].at) return { ...stops[0], at };
  for (let i = 1; i < stops.length; i++) if (at <= stops[i].at) {
    const a = stops[i - 1], b = stops[i], k = (at - a.at) / Math.max(1e-6, b.at - a.at);
    return { at, color: mixHex(a.color, b.color, k), alpha: Math.round((a.alpha + (b.alpha - a.alpha) * k) * 1000) / 1000 };
  }
  return { ...stops[stops.length - 1], at };
}
/* a linear gradient's scale: stretched (or squeezed) about its middle, and cut to the shape's edges */
function psdScaleStops(stops, k) {
  if (!k || Math.abs(k - 1) < 0.005) return stops;
  const moved = stops.map((q) => ({ ...q, at: 0.5 + (q.at - 0.5) * k }));
  const out = moved.filter((q) => q.at > 0 && q.at < 1);
  out.unshift(psdStopAt(moved, 0)); out.push(psdStopAt(moved, 1));
  return out.map((q) => ({ ...q, at: Math.round(clamp(q.at, 0, 1) * 1e4) / 1e4 }));
}
/* Color and gradient overlays painted onto a picture layer's pixels (inside its own shape) */
function psdBakeOverlays(cv, fx) {
  if (!fx.grad && !fx.fill) return cv;
  const w = cv.width, h = cv.height;
  const o = newCanvas(w, h), x = o.getContext('2d');
  x.drawImage(cv, 0, 0);
  const paint = (style, e) => {
    const mode = PSD_BLEND_IN[e.blendMode] || PSD_BLEND_NEAR[e.blendMode] || 'source-over';
    x.save();
    x.globalAlpha = clamp(e.opacity ?? 1, 0, 1);
    x.globalCompositeOperation = mode === 'source-over' ? 'source-atop' : mode;
    x.fillStyle = style; x.fillRect(0, 0, w, h);
    if (mode !== 'source-over') { x.globalAlpha = 1; x.globalCompositeOperation = 'destination-in'; x.drawImage(cv, 0, 0); }
    x.restore();
  };
  if (fx.grad) {
    const g = fx.grad, st = psdStops(g.gradient, g.reverse), k = g.scale || 1;
    const a = (g.angle ?? 90) * DEG, dx = Math.cos(a), dy = -Math.sin(a);
    const cx = w / 2, cy = h / 2;
    let grad;
    if (g.type === 'radial') grad = x.createRadialGradient(cx, cy, 0, cx, cy, psdRadialReach(w, h, g.angle, k));
    else {
      const len = (Math.abs(w * dx) + Math.abs(h * dy)) * k / 2;
      grad = g.type === 'reflected' ? x.createLinearGradient(cx, cy, cx + dx * len, cy + dy * len) : x.createLinearGradient(cx - dx * len, cy - dy * len, cx + dx * len, cy + dy * len);
    }
    for (const q of st) grad.addColorStop(clamp(q.at, 0, 1), rgba(q.color, q.alpha));
    paint(grad, g);
  }
  if (fx.fill) paint(psdHex(fx.fill.color), fx.fill);
  return o;
}
/* where a shadow falls: Photoshop gives where the light comes from */
function psdShadowDir(e, ctx) {
  const A = (e.useGlobalLight ? ctx.globalAngle : e.angle ?? 120);
  return 180 - A;
}
function psdPhotoFx(L, fx, ctx) {
  if (fx.shadow) {
    const e = fx.shadow;
    L.shadow = { on: true, color: psdHex(e.color), opacity: Math.round(clamp(e.opacity ?? 0.75, 0, 1) * 100), blur: Math.round(psdLen(e.size, ctx.res) * 10) / 10, distance: Math.round(psdLen(e.distance, ctx.res) * 10) / 10, angle: Math.round(psdShadowDir(e, ctx) - (L.rot || 0)) };
  }
  if (fx.glow) {
    const e = fx.glow;
    L.glow = { on: true, color: psdHex(e.color, '#ffff00'), opacity: Math.round(clamp(e.opacity ?? 0.75, 0, 1) * 100), size: Math.round(psdLen(e.size, ctx.res)) };
  }
}

/* ---------- fonts ---------- */
/* Photoshop names fonts by their PostScript name ("Montserrat-SemiBold"): the installed face with that name, or
   the closest family Oholio Design has */
function psdFontFor(name, ctx) {
  const key = String(name || '').trim();
  if (ctx.fonts.has(key)) return ctx.fonts.get(key);
  const hit = Fonts.ps?.get(key) || Fonts.ps?.get(key.toLowerCase());
  const pick = pdfFontChoice({ name: key || 'ArialMT' });
  const r = hit ? { ...pick, font: hit.family, exact: true, from: hit.family } : { ...pick };
  // the weight and slant: from the name's style part ("-ExtraBold", "-BoldIt"), which Photoshop always writes out
  // (an installed variable font can report one style for all its faces, and the font menu's weights are rounded)
  const cut = key.indexOf('-');
  const style = cut > 0 ? key.slice(cut + 1) : '';
  if (style) { r.weight = styleToWeight(style); r.italic = /italic|oblique|It$/i.test(style); }
  else if (hit) { r.weight = styleToWeight(hit.style); r.italic = /italic|oblique/i.test(hit.style); }
  ctx.fonts.set(key, r);
  return r;
}

/* ---------- text ---------- */
function psdTextOK(t) {
  if (!t || typeof t.text !== 'string') return false;
  if (t.warp && t.warp.style && t.warp.style !== 'none') return false;
  if (t.orientation === 'vertical') return false;
  if (t.textPath?.data?.type === 2) return false;              // text on a path
  const M = t.transform || [1, 0, 0, 1, 0, 0];
  const sx = Math.hypot(M[0], M[1]), sy = Math.hypot(M[2], M[3]);
  if (!sx || !sy || M[0] * M[3] - M[1] * M[2] <= 0) return false;  // flipped
  if (Math.abs(sx - sy) / Math.max(sx, sy) > 0.03) return false;   // stretched
  if (Math.abs(M[0] * M[2] + M[1] * M[3]) / (sx * sy) > 0.03) return false;  // slanted
  return true;
}
/* the text and its styled runs, each with Photoshop's style for that stretch */
function psdTextRuns(t) {
  const text = String(t.text || '').replace(/[\r\u0003]/g, '\n');
  const base = t.style || {};
  const runs = [];
  let at = 0;
  for (const r of t.styleRuns?.length ? t.styleRuns : [{ length: text.length, style: {} }]) {
    const end = Math.min(text.length, at + (r.length || 0));
    if (end > at) runs.push({ start: at, end, st: { ...base, ...(r.style || {}) } });
    at += r.length || 0;
  }
  if (at < text.length) runs.push({ start: at, end: text.length, st: { ...base } });
  return { text, runs };
}
/* the runs that show something (not just spaces and line breaks) */
function psdShownRuns(t) { const { text, runs } = psdTextRuns(t); return runs.filter((r) => text.slice(r.start, r.end).trim()); }
function psdParaAlign(t, pi) {
  const runs = t.paragraphStyleRuns;
  let j = t.paragraphStyle?.justification;
  if (runs?.length) {
    // paragraph styles run by character count, one paragraph each (in practice)
    const r = runs[Math.min(pi, runs.length - 1)];
    j = r?.style?.justification || j;
  }
  return j || 'left';
}
const psdAlignOf = (j, box) => (/^justify/.test(j) ? (box ? 'justify' : j === 'justify-center' ? 'center' : j === 'justify-right' ? 'right' : 'left') : j === 'center' || j === 'right' ? j : 'left');
/* Oholio text properties for one Photoshop style, at the text's scale */
function psdTextProps(st, t, s, ctx) {
  const f = psdFontFor(st.font?.name, ctx);
  const fs = st.fontSize || 12;
  const auto = st.autoLeading !== false;
  const lead = auto ? (t.paragraphStyle?.autoLeading || 1.2) : (st.leading || fs * 1.2) / fs;
  return {
    font: f.font, weight: st.fauxBold ? Math.max(f.weight, 700) : f.weight, italic: f.italic || !!st.fauxItalic,
    size: Math.max(1, Math.round(fs * s * 100) / 100), color: psdHex(st.fillColor),
    tracking: Math.round(st.tracking || 0), lineHeight: Math.round(clamp(lead, 0.3, 5) * 1000) / 1000, upper: st.fontCaps === 2,
    underline: !!st.underline, strike: !!st.strikethrough,
  };
}
const psdPropsKey = (p) => [p.font, p.weight, p.italic, p.size, p.color, p.tracking, p.upper, p.underline, p.strike].join('|');
/* the text effect a type layer's styles add up to (Oholio text has one) */
function psdTextEffect(fx, c, L, ctx) {
  const k = L.size / 100;
  const picks = [];
  if (fx.stroke) {
    const sz = psdLen(fx.stroke.size, ctx.res), col = psdHex(fx.stroke.color);
    if ((c.fillOpacity ?? 1) < 0.05) picks.push({ type: 'hollow', thickness: Math.round(sz / k * 10) / 10 });
    else picks.push({ type: 'outline', color: col, thickness: Math.round(sz / k * 10) / 10 });
  }
  if (fx.shadow) {
    const e = fx.shadow;
    picks.push({ type: 'shadow', color: psdHex(e.color), opacity: Math.round(clamp(e.opacity ?? 0.75, 0, 1) * 100), blur: Math.round(psdLen(e.size, ctx.res) / k * 10) / 10, distance: Math.round(psdLen(e.distance, ctx.res) / k * 10) / 10, angle: Math.round(psdShadowDir(e, ctx) - (L.rot || 0)) });
  }
  if (fx.glow) {
    const e = fx.glow;
    picks.push({ type: 'shadow', color: psdHex(e.color, '#ffff00'), opacity: Math.round(clamp(e.opacity ?? 0.75, 0, 1) * 100), blur: Math.round(psdLen(e.size, ctx.res) / k * 10) / 10, distance: 0, angle: 45 });
  }
  if (!picks.length) return null;
  if (picks.length > 1) ctx.notes.add('text with more than one layer style (it keeps one)');
  return { ...effectDefaults(picks[0].type), ...picks[0] };
}
/* a type layer → one text layer, or several when it mixes styles; null to bring it in as a picture */
function psdInText(c, ctx) {
  const t = c.text;
  if (!psdTextOK(t)) return null;
  const M = t.transform || [1, 0, 0, 1, 0, 0];
  const s = Math.sqrt(M[0] * M[3] - M[1] * M[2]);
  const rot = Math.atan2(M[1], M[0]) / DEG;
  const cs = Math.cos(rot * DEG), sn = Math.sin(rot * DEG);
  // a spot in the text's own space (pixels, the first baseline at 0 for point text) → the page
  const pt = (u, v) => ({ x: M[4] + u * cs - v * sn, y: M[5] + u * sn + v * cs });
  const { text, runs } = psdTextRuns(t);
  if (!text.trim()) return [];
  const box = t.shapeType === 'box' && Array.isArray(t.boxBounds);
  const fx = psdEffectsOf(c);
  if (fx.grad) ctx.notes.add('gradient overlays on text');
  const recolor = fx.fill && (fx.fill.opacity ?? 1) > 0.5 ? psdHex(fx.fill.color) : null;
  const real = runs.filter((r) => text.slice(r.start, r.end).trim());
  const props = (r) => { const p = psdTextProps(r.st, t, s, ctx); if (recolor) p.color = recolor; return p; };
  const keys = new Set(real.map((r) => psdPropsKey(props(r))));
  const paras = text.split('\n');
  const aligns = paras.map((_, i) => psdParaAlign(t, i));
  const finish = (L) => {
    L.rot = Math.round(rot * 100) / 100;
    // a font this computer doesn't have: noted, with the one used instead
    for (const f of ctx.fonts.values()) if (!f.exact && f.font === L.font) { ctx.notes.swaps ||= new Map(); ctx.notes.swaps.set(f.from, f.font); }
    const e = psdTextEffect(fx, c, L, ctx);
    if (e) L.effect = e;
    return L;
  };
  // one style (or a text box, which wraps as a whole): one layer
  if ((keys.size <= 1 && new Set(aligns).size <= 1) || box) {
    if (box && keys.size > 1) ctx.notes.add('text boxes that mix styles (they use their main style)');
    const main = real.slice().sort((a, b) => (b.end - b.start) - (a.end - a.start))[0] || runs[0];
    const p = props(main);
    const align = psdAlignOf(aligns[0], box);
    const body = text.replace(/\n+$/, '');
    const extra = {};
    if (box) extra.boxW = Math.max(1, (t.boxBounds[2] - t.boxBounds[0]) * s);
    const L = makeTextLayer({ ...p, text: body, align, ...extra });
    measureTextLayer(L);
    const lay = L._layout, fb = lineBaseline(L, lay, lay.lines[0]);
    let u, v;
    if (box) { u = t.boxBounds[0] * s + L.w / 2; v = t.boxBounds[1] * s + lay.asc - fb; }
    else { u = align === 'right' ? -L.w / 2 : align === 'center' ? 0 : L.w / 2; v = -fb; }
    const q = pt(u, v);
    L.cx = q.x; L.cy = q.y;
    L.name = c.name || L.name;
    return [finish(L)];
  }
  // mixed styles: line by line, each stretch of one style its own text layer, side by side
  const out = [];
  let lineStart = 0, v = 0;
  paras.forEach((line, li) => {
    const from = lineStart, to = lineStart + line.length;
    lineStart = to + 1;
    const segs = [];
    for (const r of runs) {
      const a = Math.max(r.start, from), b = Math.min(r.end, to);
      if (b <= a) continue;
      const p = props(r), key = psdPropsKey(p), str = text.slice(a, b);
      const last = segs[segs.length - 1];
      if (last && last.key === key) last.str += str; else segs.push({ p, key, str });
    }
    const lead = Math.max(...(segs.length ? segs : [{ p: props(runs[0]) }]).map((g) => g.p.size * g.p.lineHeight));
    if (li > 0) v += lead;
    if (!line.trim()) return;
    const pieces = [];
    let W = 0;
    for (const g of segs) {
      if (!g.str.trim()) {
        // spaces between styled stretches: just the room they take
        _mc.font = fontCss(g.p, g.p.size); W += _mc.measureText(g.str).width;
        pieces.push({ gap: _mc.measureText(g.str).width });
        continue;
      }
      const L = makeTextLayer({ ...g.p, text: g.str.replace(/\s+$/, ''), align: 'left', lineHeight: 1.2 });
      measureTextLayer(L);
      // the trailing space Oholio's layout leaves off still takes room before the next piece
      const tail = g.str.length - g.str.replace(/\s+$/, '').length;
      _mc.font = fontCss(L, L.size);
      const adv = L.w + (tail ? _mc.measureText(' '.repeat(tail)).width + trackingPx(L) * tail : 0);
      pieces.push({ L, adv });
      W += adv;
    }
    const align = psdAlignOf(aligns[li], false);
    let x = align === 'center' ? -W / 2 : align === 'right' ? -W : 0;
    for (const pc of pieces) {
      if (pc.gap != null) { x += pc.gap; continue; }
      const L = pc.L, lay = L._layout, fb = lineBaseline(L, lay, lay.lines[0]);
      const q = pt(x + L.w / 2, v - fb);
      L.cx = q.x; L.cy = q.y;
      out.push(finish(L));
      x += pc.adv;
    }
  });
  return out;
}

/* ---------- shape layers ---------- */
/* a Photoshop fill → an Oholio fill (w and h: the shape's size, for a radial gradient's reach) */
function psdFillIn(f, w = 1, h = 1) {
  if (!f) return { type: 'solid', color: '#000000', color2: '#000000', angle: 90 };
  if (f.type === 'color') { const hx = psdHex(f.color); return { type: 'solid', color: hx, color2: hx, angle: 90 }; }
  if (f.type === 'solid' && (f.style === 'linear' || f.style === 'radial') && f.colorStops?.length) {
    let stops = psdStops(f, f.reverse);
    if (f.style === 'linear') stops = psdScaleStops(stops, f.scale);
    const fill = { type: f.style, color: stops[0].color, color2: stops[stops.length - 1].color, angle: f.style === 'linear' ? Math.round(90 - (f.angle ?? 90)) : 90 };
    // Photoshop's radial gradient reaches as far as its angle's line runs inside the box (times its scale);
    // Oholio's reaches half the longer side times `radius`
    if (f.style === 'radial') fill.radius = Math.round(psdRadialReach(w, h, f.angle, f.scale) / (Math.max(w, h, 1e-6) / 2) * 1000) / 1000;
    if (!(stops.length === 2 && stops[0].at === 0 && stops[1].at === 1 && stops.every((q) => q.alpha >= 0.999))) fill.stops = stops;
    return fill;
  }
  return undefined;   // patterns, noise, angle, reflected and diamond gradients: as pixels
}
/* how far Photoshop's radial gradient reaches in a w × h box: from the middle, along its angle, to the box's edge */
function psdRadialReach(w, h, angle = 90, scale = 1) {
  const a = (angle ?? 90) * DEG, c = Math.abs(Math.cos(a)), sn = Math.abs(Math.sin(a));
  const r = Math.min(c > 1e-6 ? w / 2 / c : Infinity, sn > 1e-6 ? h / 2 / sn : Infinity);
  return Math.max(0.5, (Number.isFinite(r) ? r : Math.max(w, h) / 2) * (scale || 1));
}
/* a gradient overlay as a fill (when it simply covers the shape) */
function psdOverlayFill(g, w, h) {
  return psdFillIn({ ...g.gradient, type: 'solid', style: g.type === 'radial' ? 'radial' : 'linear', angle: g.angle, reverse: g.reverse, scale: g.scale }, w, h);
}
/* a shape layer → a vector layer (null to bring it in as pixels) */
function psdInShape(c, ctx, fx) {
  const vm = c.vectorMask;
  if (!vm || vm.invert || vm.disable || vm.fillStartsWithAllPixels || !vm.paths?.length) return null;
  // overlays that simply cover the shape become its fill; any other kind is painted onto its pixels instead
  const plainOver = (e) => !e || ((e.blendMode || 'normal') === 'normal' && (e.opacity ?? 1) >= 0.99);
  if (!plainOver(fx.fill) || (fx.grad && (!plainOver(fx.grad) || fx.grad.type === 'reflected'))) return null;
  const bw = Math.max(1, (c.right || 0) - (c.left || 0)), bh = Math.max(1, (c.bottom || 0) - (c.top || 0));
  let fill = psdFillIn(c.vectorFill, bw, bh);
  if (fill === undefined) return null;
  if (fx.grad) fill = psdOverlayFill(fx.grad, bw, bh);
  if (fx.fill) { const hx = psdHex(fx.fill.color); fill = { type: 'solid', color: hx, color2: hx, angle: 90 }; }
  if (!fill) return null;
  const vs = c.vectorStroke || {};
  let stroke = null, strokeWidth = 0;
  if (vs.strokeEnabled) {
    const cs = vs.content?.colorStops;
    stroke = vs.content?.type === 'color' ? psdHex(vs.content.color) : cs?.length ? mixHex(psdHex(cs[0].color), psdHex(cs[cs.length - 1].color), 0.5) : '#000000';
    strokeWidth = psdLen(vs.lineWidth, ctx.res);
  } else if (fx.stroke) { stroke = psdHex(fx.stroke.color); strokeWidth = psdLen(fx.stroke.size, ctx.res) * 2; }
  if (vs.strokeEnabled === true && vs.fillEnabled === false) fill = null;
  // each "combine" path is its own filled path (so overlaps don't cancel out); subtracted and excluded paths cut holes
  const groups = [];
  for (const p of vm.paths) {
    if (!p.knots?.length) continue;
    const sub = { closed: !p.open, nodes: p.knots.map((k) => { const q = k.points; return { ix: q[0], iy: q[1], x: q[2], y: q[3], ox: q[4], oy: q[5] }; }) };
    const op = p.operation || 'combine';
    if (op === 'intersect') return null;
    if (op === 'subtract' || op === 'exclude' || op === 'xor') { if (!groups.length) return null; groups[groups.length - 1].subs.push(sub); groups[groups.length - 1].rule = 'evenodd'; }
    else groups.push({ subs: [sub], rule: p.fillRule === 'even-odd' ? 'evenodd' : 'nonzero' });
  }
  if (!groups.length) return null;
  // Photoshop's live rectangles, rounded rectangles and ellipses → the same shapes here (they take shadows too)
  const kd = c.vectorOrigination?.keyDescriptorList;
  if (kd?.length === 1 && groups.length === 1 && groups[0].subs.length === 1 && [1, 2, 5].includes(kd[0].keyOriginType) && kd[0].keyOriginShapeBoundingBox && (!fill || fill.type === 'solid' || fill.type === 'linear' || fill.type === 'radial')) {
    const bb = kd[0].keyOriginShapeBoundingBox, k = kd[0];
    const x0 = psdLen(bb.left, ctx.res), y0 = psdLen(bb.top, ctx.res), x1 = psdLen(bb.right, ctx.res), y1 = psdLen(bb.bottom, ctx.res);
    const pb = subBounds(groups[0].subs);
    const square = !k.keyOriginBoxCorners || (Math.abs(k.keyOriginBoxCorners[0].y - k.keyOriginBoxCorners[1].y) < 0.5 && Math.abs(k.keyOriginBoxCorners[0].x - k.keyOriginBoxCorners[3].x) < 0.5);
    if (square && x1 > x0 && y1 > y0 && Math.abs(pb.x - x0) < 1.5 && Math.abs(pb.y - y0) < 1.5 && Math.abs(pb.x + pb.w - x1) < 1.5 && Math.abs(pb.y + pb.h - y1) < 1.5) {
      const rr = k.keyOriginRRectRadii;
      const radius = k.keyOriginType === 2 && rr ? Math.max(0, Math.min(psdLen(rr.topLeft, ctx.res), (x1 - x0) / 2, (y1 - y0) / 2)) : 0;
      const L = makeShapeLayer(k.keyOriginType === 5 ? 'ellipse' : 'rect', {
        fill: fill || { type: 'none', color: '#000000', color2: '#000000', angle: 90 }, stroke: stroke || '#000000', strokeWidth: stroke ? strokeWidth : 0, radius,
        w: x1 - x0, h: y1 - y0,
      });
      L.cx = (x0 + x1) / 2; L.cy = (y0 + y1) / 2;
      L.name = c.name || L.name;
      psdPhotoFx(L, fx, ctx);
      return L;
    }
  }
  const cap = vs.lineCapType === 'square' ? 'square' : vs.lineCapType === 'butt' ? 'butt' : 'round';
  const join = vs.lineJoinType === 'miter' ? 'miter' : vs.lineJoinType === 'bevel' ? 'bevel' : 'round';
  const dash = vs.lineDashSet?.length ? Math.max(0, vs.lineDashSet[0].value || 0) : 0;
  const paths = groups.map((g) => makePath(g.subs, { fill: fill ? JSON.parse(JSON.stringify(fill)) : null, stroke, strokeWidth, cap, join, dash, rule: g.rule }));
  const b = subBounds(paths.flatMap((p) => p.sub));
  const w = Math.max(b.w, 1), h = Math.max(b.h, 1);
  for (const p of paths) mapNodes(p.sub, (x, y) => [x - b.x + (w - b.w) / 2, y - b.y + (h - b.h) / 2]);
  return makeVectorLayer({ paths, vw: w, vh: h, w, h, cx: b.x + b.w / 2, cy: b.y + b.h / 2, name: c.name || 'Shape' });
}

/* ---------- pixel layers ---------- */
function psdInImage(cv, left, top, name) {
  const L = makeImageLayer(cv, name || 'Layer', false);
  L.w = cv.width; L.h = cv.height;
  L.cx = left + cv.width / 2; L.cy = top + cv.height / 2;
  cv.__hasAlpha = hasTransparency(cv);
  return L;
}

/* ---------- the layer tree ---------- */
/* Oholio's groups are one level deep. A folder that holds layers of its own becomes a group with everything inside
   it; a folder that only holds other folders passes its folders through, so each can be its own group. */
function psdWalk(list, ab, ctx, inh) {
  let base = null;                   // the layer the next clipped layers are clipped to
  for (const c of list || []) {
    const hidden = inh.hidden || !!c.hidden;
    const opacity = inh.opacity * (c.opacity ?? 1);
    if (Array.isArray(c.children)) {
      if (c.blendMode && c.blendMode !== 'pass through' && c.blendMode !== 'normal') ctx.notes.add('folder blend modes');
      if (c.mask && !c.mask.disabled && (c.mask.canvas || c.mask.imageData)) ctx.notes.add('folder masks');
      let group = inh.group;
      if (!group && c.children.some((k) => !Array.isArray(k.children))) {
        group = uid('g');
        ctx.groups[group] = { name: c.name || 'Group', collapsed: !c.opened };
      }
      psdWalk(c.children, ab, ctx, { hidden, opacity, group });
      base = null;
      continue;
    }
    if (c.adjustment) { ctx.notes.add('adjustment layers (like Levels or Curves), which are left out'); continue; }
    const clipped = !!c.clipping && !!base;
    const made = psdLeaf(c, ab, ctx, { hidden: hidden || (clipped && base.hidden), opacity, group: inh.group }, clipped ? base : null);
    if (!c.clipping) base = made.pixels ? { ...made.pixels, hidden } : { canvas: null, left: 0, top: 0, hidden };
  }
}
function psdLeaf(c, ab, ctx, inh, clipBase) {
  const fx = psdEffectsOf(c);
  if (fx.other) ctx.notes.add('some layer styles (like bevels, inner shadows or satin)');
  const pixels = psdLayerPixels(c);
  let made = null;
  if (!clipBase) {
    if (c.text) {
      made = psdInText(c, ctx);
      if (!made) ctx.notes.add('warped, vertical or on-a-path text (it came in as a picture)');
      else if (made.length > 1 && !inh.group) {
        // a type layer that came in as pieces stays together
        const gid = uid('g');
        ctx.groups[gid] = { name: c.name || 'Text', collapsed: true };
        inh = { ...inh, group: gid };
      }
    } else if (c.vectorFill && c.vectorMask) {
      const L = psdInShape(c, ctx, fx);
      // vector paths don't take shadows or glows, so a shape that has one comes in as a picture with it
      if (L && !(L.type === 'vector' && (fx.shadow || fx.glow))) made = [L];
    }
  } else if (c.text) ctx.notes.add('text inside clipping masks (it came in as a picture)');
  if (!made) {
    if (!pixels) return { pixels: null };
    let cv = psdBakeOverlays(pixels.canvas, fx);
    if (clipBase) cv = psdClip(cv, pixels.left, pixels.top, clipBase);
    const L = psdInImage(cv, pixels.left, pixels.top, c.name);
    psdPhotoFx(L, fx, ctx);
    if (fx.stroke) ctx.notes.add('strokes on pictures');
    if (pixels.hide) L.visible = false;
    made = [L];
  }
  const fill = c.fillOpacity ?? 1;
  for (const L of made) {
    if (L.visible !== false) L.visible = !inh.hidden;
    const hollow = L.type === 'text' && L.effect?.type === 'hollow';
    L.opacity = Math.round(clamp(inh.opacity * (hollow ? 1 : fill), 0, 1) * 1000) / 1000;
    L.blend = psdBlend(c.blendMode, ctx.notes);
    L.ab = ab.id;
    L.group = inh.group || null;
    L.locked = false;
    ctx.layers.push(L);
  }
  return { pixels };
}

/* ---------- the whole file ---------- */
function psdBoardColor(a) {
  if (!a) return '#ffffff';
  if (a.backgroundType === 2) return '#000000';
  if (a.backgroundType === 3) return null;
  if (a.backgroundType === 4) return psdHex(a.color, '#ffffff');
  return '#ffffff';
}
async function psdToDesign(psd, notes) {
  const res = psdResolution(psd);
  const ctx = { notes, res, globalAngle: psd.imageResources?.globalAngle ?? 120, groups: {}, layers: [], fonts: new Map() };
  // print files (300 ppi and such) keep their resolution, and show their size in inches
  const dpi = Math.abs(res - 72) > 1 && Math.abs(res - 96) > 1 && res >= 30 ? Math.round(res) : 0;
  const unit = dpi >= 150 ? 'in' : null;
  // fonts first, so the text is measured in the fonts it shows in
  const faces = new Map();
  const scan = (list) => { for (const c of list || []) { if (c.children) scan(c.children); else if (c.text && psdTextOK(c.text)) for (const r of psdShownRuns(c.text)) { const f = psdFontFor(r.st.font?.name, ctx); const w = r.st.fauxBold ? Math.max(f.weight, 700) : f.weight; faces.set(`${f.font}|${w}|${f.italic || !!r.st.fauxItalic}`, [f.font, w, f.italic || !!r.st.fauxItalic]); } } };
  scan(psd.children);
  await Promise.race([Promise.all([...faces.values()].map(([f, w, i]) => Promise.resolve(ensureFontLoaded(f, w, i)).catch(() => null))), new Promise((r) => setTimeout(r, 5000))]);
  if (typeof _fontEpoch !== 'undefined') _fontEpoch++;

  const kids = psd.children || [];
  const boards = kids.filter((c) => c.artboard?.rect);
  const artboards = [];
  if (boards.length) {
    // Photoshop artboards → artboards, in the same spots
    for (const g of boards) {
      const r = g.artboard.rect;
      artboards.push(makeArtboard({ name: g.name || 'Artboard', x: r.left, y: r.top, w: Math.max(1, r.right - r.left), h: Math.max(1, r.bottom - r.top), background: psdBoardColor(g.artboard), dpi, unit }));
    }
    const near = (c) => {
      // a layer outside the artboards goes with the one it overlaps most (or the first)
      let best = artboards[0], most = -1;
      for (const a of artboards) {
        const ov = Math.max(0, Math.min(c.right || 0, a.x + a.w) - Math.max(c.left || 0, a.x)) * Math.max(0, Math.min(c.bottom || 0, a.y + a.h) - Math.max(c.top || 0, a.y));
        if (ov > most) { most = ov; best = a; }
      }
      return best;
    };
    for (const c of kids) {
      if (c.artboard?.rect) psdWalk(c.children, artboards[boards.indexOf(c)], ctx, { hidden: !!c.hidden, opacity: c.opacity ?? 1, group: null });
      else psdWalk([c], near(c), ctx, { hidden: false, opacity: 1, group: null });
    }
  } else {
    let background = null;
    let list = kids;
    // Photoshop's Background layer: a plain color becomes the artboard's color; otherwise the page is see-through
    // (like Photoshop's checkerboard) and the Background layer stays a layer
    const b0 = kids[0];
    const isBg = b0 && !b0.children && (b0.nameSource === 'bgnd' || (b0.name === 'Background' && b0.transparencyProtected)) && b0.canvas && (b0.left || 0) <= 0 && (b0.top || 0) <= 0 && (b0.right || 0) >= psd.width && (b0.bottom || 0) >= psd.height;
    if (isBg) {
      const flat = !b0.hidden && !b0.mask && !b0.effects && (b0.opacity ?? 1) === 1 ? psdFlatColor(b0.canvas) : null;
      if (flat) { background = flat; list = kids.slice(1); }
      else background = '#ffffff';
    }
    const ab = makeArtboard({ name: 'Artboard 1', w: psd.width, h: psd.height, background, dpi, unit });
    artboards.push(ab);
    psdWalk(list, ab, ctx, { hidden: false, opacity: 1, group: null });
    if (!kids.length && psd.canvas) {
      // a flattened file (no layers): the picture itself
      const L = psdInImage(psd.canvas, 0, 0, 'Background');
      L.ab = ab.id;
      ab.background = '#ffffff';
      ctx.layers.push(L);
    }
  }
  // groups that ended up empty (a folder of adjustment layers, say) aren't kept
  const used = new Set(ctx.layers.map((L) => L.group).filter(Boolean));
  for (const g of Object.keys(ctx.groups)) if (!used.has(g)) delete ctx.groups[g];
  return { artboards, layers: ctx.layers, groups: ctx.groups };
}

/* read a PSD; layers first, and the flattened picture only for a file that has no layers */
async function psdRead(blob, name) {
  const bytes = await psdBytes(blob);
  const ag = await loadAgPsd();
  const opts = { skipThumbnail: true, skipLinkedFilesData: true };
  let psd = ag.readPsd(bytes, { ...opts, skipCompositeImageData: true });
  if (!psd.children?.length) psd = ag.readPsd(bytes, { ...opts, skipLayerImageData: true });
  void name;
  return psd;
}

/* a PSD → a new design */
async function openPSDFile(blob, name, path = null) {
  const base = (name || 'Design').replace(/\.[a-z0-9]+$/i, '');
  const size = blob?.size || 0;
  busy(true, 'Opening ' + (name || 'Photoshop file') + (size > 256 * 1024 * 1024 ? ` (${(size / 1073741824).toFixed(1)} GB, this can take a minute)` : '') + '…'); await nextFrame();
  const notes = new Set();
  let r;
  try {
    const psd = await psdRead(blob, name);
    if (isNative()) await loadLocalFonts();
    r = await psdToDesign(psd, notes);
  } catch (err) {
    console.error(err);
    busy(false);
    toast(psdReadError(name, err), 'error', 11000);
    return false;
  }
  busy(false);
  if (!r.layers.length && !r.artboards.length) { toast(`“${name}” has nothing to open.`, 'error'); return false; }
  if ((await Library.flush({ leaving: true })) === false) return false;
  newDocument({ name: base, artboards: r.artboards, layers: r.layers, groups: r.groups, active: r.artboards[0].id, placeHint: path || blob?.path || null });
  setSelection([], { expand: false });
  resetHistory('Open Photoshop file');
  UI.hideHome(); UI.refreshAll(); fitView(r.artboards.length > 1 ? 'all' : 'active');
  Library.changed();
  pdfNoteToast(name, notes);
  return true;
}
/* dropped onto an open design: its first artboard's layers come in as a group on the current artboard */
async function placePSDFile(blob, name, at = null) {
  busy(true, 'Placing ' + (name || 'Photoshop file') + '…'); await nextFrame();
  const notes = new Set();
  let r;
  try {
    const psd = await psdRead(blob, name);
    if (isNative()) await loadLocalFonts();
    r = await psdToDesign(psd, notes);
  } catch (err) { console.error(err); busy(false); toast(psdReadError(name, err), 'error', 11000); return false; }
  busy(false);
  const src = r.artboards[0], target = AB();
  if (!src || !target) return false;
  const layers = r.layers.filter((L) => L.ab === src.id);
  if (src.background) {
    // keep the page color as a rectangle behind everything
    const sub = [{ closed: true, nodes: [[0, 0], [src.w, 0], [src.w, src.h], [0, src.h]].map(([x, y]) => ({ x, y, ix: x, iy: y, ox: x, oy: y })) }];
    layers.unshift(makeVectorLayer({ paths: [makePath(sub, { fill: { type: 'solid', color: src.background, color2: src.background, angle: 90 } })], vw: src.w, vh: src.h, cx: src.x + src.w / 2, cy: src.y + src.h / 2, name: 'Background' }));
  }
  if (!layers.length) { toast(`“${name}” has nothing to place.`); return false; }
  // fit inside the artboard and center it where it was dropped
  const s = Math.min(1, (target.w * 0.9) / src.w, (target.h * 0.9) / src.h);
  const c = at || abCenter(target), pc = { x: src.x + src.w / 2, y: src.y + src.h / 2 };
  for (const L of layers) {
    L.ab = target.id;
    L.cx = c.x + (L.cx - pc.x) * s; L.cy = c.y + (L.cy - pc.y) * s;
    if (L.type === 'text') { L.size *= s; if (L.boxW) L.boxW *= s; remeasureText(L); } else { L.w *= s; L.h *= s; }
  }
  const base = (name || 'Photoshop file').replace(/\.[a-z0-9]+$/i, '');
  const gid = layers.length > 1 ? uid('g') : null;
  if (gid) { App.groups[gid] = { name: base, collapsed: true }; for (const L of layers) L.group = gid; }
  else { layers[0].name = base; layers[0].group = null; }
  App.layers.splice(App.layers.length, 0, ...layers);
  setSelection(layers.map((l) => l.id), { expand: false });
  commit('Place Photoshop file');
  UI.selectionChanged(); UI.refreshLayers?.(); requestRender();
  if (r.artboards.length > 1) notes.add(`artboard 1 of ${r.artboards.length} (open the file to get every artboard)`);
  pdfNoteToast(name, notes);
  return true;
}
