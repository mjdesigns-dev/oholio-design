/* Oholio Design — size presets, templates, text styles, procedural backgrounds */
'use strict';

const PRESETS = [
  { id: 'sermon', label: 'Sermon slide', short: 'Sermon slide', w: 1920, h: 1080, icon: 'slides', cat: 'sermon' },
  { id: 'quote', label: 'Quote post', short: 'Quote post', w: 1200, h: 1200, icon: 'quote', cat: 'quote' },
  { id: 'thumbnail', label: 'Thumbnail', short: 'Thumbnail', w: 1920, h: 1080, icon: 'play', cat: 'thumb' },
  { id: 'story', label: 'Story / Reel', short: 'Story', w: 1080, h: 1920, icon: 'phone', cat: 'story' },
  { id: 'ig-post', label: 'Instagram post', short: 'Instagram', w: 1080, h: 1080, icon: 'square' },
  { id: 'ig-portrait', label: 'Instagram portrait', short: 'Portrait post', w: 1080, h: 1350, icon: 'portrait' },
  { id: 'fb-post', label: 'Facebook post', short: 'Facebook post', w: 1200, h: 630, icon: 'card' },
  { id: 'fb-cover', label: 'Facebook cover', short: 'Cover', w: 1640, h: 624, icon: 'cover' },
  { id: 'half-letter', label: 'Bulletin · half-letter', short: 'Bulletin', w: 1650, h: 2550, dpi: 300, icon: 'bulletin', note: '5.5 × 8.5 in · 300 dpi' },
  { id: 'flyer', label: 'Flyer · letter', short: 'Flyer', w: 2550, h: 3300, dpi: 300, icon: 'flyer', note: '8.5 × 11 in · 300 dpi' },
  { id: 'poster', label: 'Poster · 18 × 24', short: 'Poster', w: 3600, h: 4800, dpi: 200, icon: 'poster', note: '18 × 24 in · 200 dpi' },
];

const T = (props) => makeTextLayer(props);
const S = (kind, props) => makeShapeLayer(kind, props);
const fx = (type, over = {}) => ({ ...effectDefaults(type), ...over });
const solid = (c) => ({ type: 'solid', color: c, color2: c, angle: 90 });

/* Built-in templates were retired in v0.11. These stay empty so older saved catalogs still load. */
const TEMPLATE_CATS = [];
const TEMPLATES = [];

/* ---------- text presets ----------
   Built on a few typographic habits: big display type sits tight (line height ~1.0, slightly negative tracking);
   small all-caps labels are spaced wide (+200 to +350); each combination pairs contrasting voices (serif with sans,
   script with caps, one family at two weights) and keeps a clear size step (roughly 3–6×) between levels.
   k = size as a share of the artboard's short side; gap = space above a line, same units. */
const TEXT_PRESETS = [
  { label: 'Add a heading', k: 0.1, props: { text: 'Add a heading', weight: 800, tracking: -15, lineHeight: 1.05 }, px: 24, role: 'heading' },
  { label: 'Add a subheading', k: 0.055, props: { text: 'Add a subheading', weight: 600, tracking: -5, lineHeight: 1.15 }, px: 17, role: 'heading' },
  { label: 'Add a little body text', k: 0.03, props: { text: 'Add a little bit of body text', weight: 400, lineHeight: 1.45 }, px: 13.5, role: 'body' },
  { label: 'ADD A LABEL', k: 0.022, props: { text: 'Add a label', weight: 700, upper: true, tracking: 260 }, px: 11, role: 'body' },
];
const tx = (font, weight, k, text, more = {}) => ({ k, gap: more.gap, props: { font, weight, text, ...more, gap: undefined } });
const TEXT_COMBOS = [
  { label: 'Sermon series', layers: [
    tx('Montserrat', 700, 0.026, 'Sermon series', { upper: true, tracking: 340 }),
    tx('Playfair Display', 900, 0.2, 'Rooted', { tracking: -20, lineHeight: 1, gap: 0.012 }),
    tx('Playfair Display', 400, 0.042, 'Growing deep in grace', { italic: true, gap: 0.014 })] },
  { label: 'Editorial', layers: [
    tx('Instrument Serif', 400, 0.13, 'Grace upon grace', { tracking: -10, lineHeight: 1 }),
    tx('Inter', 600, 0.024, 'John 1:16', { upper: true, tracking: 280, gap: 0.03 })] },
  { label: 'Big & bold', layers: [
    tx('Anton', 400, 0.2, 'Big news', { upper: true, tracking: 6, lineHeight: 0.95 }),
    tx('Inter', 600, 0.038, 'This Sunday · 10 AM', { gap: 0.012 })] },
  { label: 'Script & caps', layers: [
    tx('Great Vibes', 400, 0.16, 'Christmas'),
    tx('Montserrat', 900, 0.046, 'Eve service', { upper: true, tracking: 420, gap: -0.01 })] },
  { label: 'Modern minimal', layers: [
    tx('Space Grotesk', 700, 0.14, 'Youth Night', { tracking: -35, lineHeight: 1 }),
    tx('Space Mono', 400, 0.024, 'Fridays · 7 PM · The Loft', { upper: true, tracking: 120, gap: 0.026 })] },
  { label: 'Poster', layers: [
    tx('Big Shoulders Display', 900, 0.19, 'Summer camp', { upper: true, tracking: 10, lineHeight: 0.92 }),
    tx('Plus Jakarta Sans', 600, 0.036, 'July 14–18 · Ages 11–18', { gap: 0.014, color: 'accent' })] },
  { label: 'Classic', layers: [
    tx('Cinzel', 700, 0.085, 'Easter Sunday', { upper: true, tracking: 140 }),
    tx('Lora', 400, 0.055, 'He is risen', { italic: true, gap: 0.01 })] },
  { label: 'Scripture', layers: [
    tx('Playfair Display', 400, 0.068, '“Be still, and know\nthat I am God.”', { italic: true, lineHeight: 1.2 }),
    tx('Montserrat', 700, 0.024, '— Psalm 46:10', { upper: true, tracking: 280, gap: 0.03 })] },
  { label: 'Friendly', layers: [
    tx('Poppins', 800, 0.11, 'Welcome home', { tracking: -25, lineHeight: 1.05 }),
    tx('Poppins', 400, 0.04, 'We’re so glad you’re here.', { gap: 0.012 })] },
  { label: 'Worship night', layers: [
    tx('Pacifico', 400, 0.13, 'Worship Night'),
    tx('Josefin Sans', 700, 0.024, 'Live · Acoustic · Together', { upper: true, tracking: 320, gap: 0.02 })] },
  { label: 'Elegant', layers: [
    tx('Bodoni Moda', 400, 0.17, 'Gather', { italic: true, tracking: -10, lineHeight: 1 }),
    tx('Lato', 700, 0.023, 'A night of worship & prayer', { upper: true, tracking: 320, gap: 0.022 })] },
  { label: 'Announcement', layers: [
    tx('DM Serif Display', 400, 0.1, 'Announcements', { tracking: -10, lineHeight: 1.05 }),
    tx('Lato', 400, 0.032, 'Small groups start this week.\nSign up in the lobby or online.', { lineHeight: 1.45, gap: 0.02 })] },
];
const TEXT_LOOKS = [
  { label: 'Arched title', layers: [tx('Bebas Neue', 400, 0.15, 'Good times', { upper: true, tracking: 40, color: 'accent', warp: { type: 'arc', bend: 32, h: 0, v: 0 } })] },
  { label: 'Circle badge', layers: [tx('Montserrat', 700, 0.04, 'All are welcome • all are welcome • ', { upper: true, tracking: 200, pathText: { shape: 'circle', size: 100, offset: 0, flip: false } })] },
  { label: 'Flag', layers: [tx('Righteous', 400, 0.13, 'Celebrate', { warp: { type: 'flag', bend: 38, h: 0, v: 0 } })] },
  { label: 'Bulge', layers: [tx('Archivo Black', 400, 0.14, 'Boom', { upper: true, warp: { type: 'bulge', bend: 45, h: 0, v: 0 } })] },
  { label: 'Rise', layers: [tx('Unbounded', 700, 0.1, 'Level up', { upper: true, tracking: -10, warp: { type: 'rise', bend: 42, h: 0, v: 0 } })] },
  { label: 'Fisheye', layers: [tx('Syne', 800, 0.12, 'Focus', { upper: true, warp: { type: 'fisheye', bend: 55, h: 0, v: 0 } })] },
  { label: 'Outlined', layers: [tx('Archivo Black', 400, 0.14, 'Hollow', { upper: true, effect: { ...effectDefaults('hollow'), thickness: 3 } })] },
  { label: 'Offset', layers: [tx('Rubik', 900, 0.13, 'Offset', { upper: true, color: 'ink', effect: { ...effectDefaults('splice'), color: 'accent', distance: 8 } })] },
];

/* ---------- procedural backgrounds ---------- */
function valueNoise(w, h, cell, seed) {
  const R = rng(seed);
  const gw = Math.ceil(w / cell) + 2, gh = Math.ceil(h / cell) + 2;
  const g = new Float32Array(gw * gh).map(() => R());
  const sm = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    const gx = x / cell, gy = y / cell, x0 = Math.floor(gx), y0 = Math.floor(gy);
    const tx = sm(gx - x0), ty = sm(gy - y0);
    const a = g[y0 * gw + x0], b = g[y0 * gw + x0 + 1], c = g[(y0 + 1) * gw + x0], d = g[(y0 + 1) * gw + x0 + 1];
    return lerp(lerp(a, b, tx), lerp(c, d, tx), ty);
  };
}
function meshBackground(w, h, base, blobs, seed) {
  const c = newCanvas(w, h);
  const x = c.getContext('2d');
  x.fillStyle = base; x.fillRect(0, 0, w, h);
  const R = rng(seed);
  for (const [col, size, alpha] of blobs) {
    const cx = R() * w, cy = R() * h, r = Math.max(w, h) * size;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, rgba(col, alpha)); g.addColorStop(1, rgba(col, 0));
    x.fillStyle = g; x.fillRect(0, 0, w, h);
  }
  return c;
}
function grain(c, amount, seed) {
  const x = c.getContext('2d');
  const id = x.getImageData(0, 0, c.width, c.height);
  const d = id.data; const R = rng(seed);
  for (let i = 0; i < d.length; i += 4) { const n = (R() - 0.5) * amount; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  x.putImageData(id, 0, 0);
  return c;
}
function noiseCanvas(w, h, scale, octaves, seed, colorFn) {
  const sw = Math.max(2, Math.round(w / scale)), sh = Math.max(2, Math.round(h / scale));
  const small = newCanvas(sw, sh);
  const x = small.getContext('2d');
  const id = x.createImageData(sw, sh);
  const layers = Array.from({ length: octaves }, (_, o) => valueNoise(sw, sh, Math.max(2, sw / (3 * 2 ** o)), seed + o * 17));
  for (let y = 0; y < sh; y++) for (let i = 0; i < sw; i++) {
    let v = 0, amp = 0.55, tot = 0;
    for (const L of layers) { v += L(i, y) * amp; tot += amp; amp *= 0.5; }
    const [r, g, b, a] = colorFn(v / tot, i / sw, y / sh);
    const k = (y * sw + i) * 4; id.data[k] = r; id.data[k + 1] = g; id.data[k + 2] = b; id.data[k + 3] = a;
  }
  x.putImageData(id, 0, 0);
  const out = newCanvas(w, h);
  const ox = out.getContext('2d');
  ox.imageSmoothingQuality = 'high';
  ox.drawImage(small, 0, 0, w, h);
  return out;
}
const BACKGROUNDS = [
  { id: 'brand', label: 'Oholio green', make: (w, h) => grain(meshBackground(w, h, '#e6fcec', [['#0b8433', 0.6, 0.85], ['#19b34d', 0.55, 0.7], ['#c8fbd8', 0.6, 0.9], ['#42fa7f', 0.5, 0.8], ['#ffffff', 0.35, 0.7]], 4), 6, 1) },
  { id: 'deep', label: 'Deep blue', make: (w, h) => grain(meshBackground(w, h, '#0f1240', [['#5465ff', 0.6, 0.65], ['#2a2f8f', 0.5, 0.8], ['#788bff', 0.35, 0.4], ['#070a26', 0.5, 0.8]], 9), 8, 2) },
  { id: 'sunrise', label: 'Sunrise', make: (w, h) => { const c = meshBackground(w, h, '#f6c58e', [['#ff8f6b', 0.6, 0.7], ['#ffe2a8', 0.5, 0.9], ['#a98cf0', 0.55, 0.55], ['#fff4dd', 0.3, 0.8]], 21); return grain(c, 5, 3); } },
  { id: 'lavender', label: 'Lavender haze', make: (w, h) => grain(meshBackground(w, h, '#f1ecff', [['#c9b8ff', 0.6, 0.8], ['#bfd7ff', 0.55, 0.85], ['#ffd6ec', 0.45, 0.6], ['#ffffff', 0.4, 0.8]], 33), 5, 4) },
  { id: 'ocean', label: 'Ocean', make: (w, h) => grain(meshBackground(w, h, '#0c4a6e', [['#22d3ee', 0.55, 0.55], ['#1e40af', 0.6, 0.8], ['#5eead4', 0.35, 0.45], ['#082f49', 0.5, 0.8]], 45), 7, 5) },
  { id: 'clouds', label: 'Clouds', make: (w, h) => noiseCanvas(w, h, 6, 5, 77, (v, x, y) => {
    const sky = [lerp(176, 236, y), lerp(196, 240, y), lerp(232, 250, y)];
    const t = clamp((v - 0.42) * 2.6, 0, 1);
    return [lerp(sky[0], 252, t), lerp(sky[1], 252, t), lerp(sky[2], 255, t), 255];
  }) },
  { id: 'night', label: 'Starry night', make: (w, h) => {
    const c = meshBackground(w, h, '#070a1f', [['#2a2f8f', 0.6, 0.6], ['#5465ff', 0.35, 0.25], ['#0b0f33', 0.5, 0.9]], 58);
    const x = c.getContext('2d'); const R = rng(91);
    for (let i = 0; i < (w * h) / 2600; i++) { const r = R() < 0.92 ? R() * 1.2 + 0.3 : R() * 2.4 + 1; x.fillStyle = `rgba(255,255,255,${0.35 + R() * 0.65})`; x.beginPath(); x.arc(R() * w, R() * h, r, 0, Math.PI * 2); x.fill(); }
    return c;
  } },
  { id: 'bokeh', label: 'Bokeh lights', make: (w, h) => {
    const c = meshBackground(w, h, '#14112b', [['#5465ff', 0.5, 0.5], ['#ff8f6b', 0.4, 0.35]], 63);
    const x = c.getContext('2d'); const R = rng(66);
    x.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 46; i++) {
      const r = Math.max(w, h) * (0.02 + R() * 0.06), cx = R() * w, cy = R() * h;
      const col = ['#ffd27a', '#9bb1ff', '#ff9ec7', '#ffffff'][Math.floor(R() * 4)];
      const g = x.createRadialGradient(cx, cy, r * 0.6, cx, cy, r);
      g.addColorStop(0, rgba(col, 0.22)); g.addColorStop(0.9, rgba(col, 0.28)); g.addColorStop(1, rgba(col, 0));
      x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill();
    }
    return c;
  } },
  { id: 'paper', label: 'Paper', make: (w, h) => grain(noiseCanvas(w, h, 3, 3, 12, (v) => { const k = 238 + v * 14; return [k, k - 3, k - 10, 255]; }), 14, 6) },
  { id: 'charcoal', label: 'Charcoal grain', make: (w, h) => grain(meshBackground(w, h, '#1d1f29', [['#3a3e52', 0.6, 0.7], ['#0d0e14', 0.5, 0.8]], 71), 22, 7) },
];
function makeBackgroundLayer(id) {
  const B = BACKGROUNDS.find((b) => b.id === id);
  const a = AB();
  const s = Math.min(1, 2400 / Math.max(a.w, a.h));
  const L = makeImageLayer(B.make(Math.round(a.w * s), Math.round(a.h * s)), B.label, false);
  L.w = a.w; L.h = a.h;
  return L;
}
