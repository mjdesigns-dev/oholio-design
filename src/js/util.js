/* Oholio Design — shared helpers, brand assets, icons, toasts, modals, popovers */
'use strict';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const DEG = Math.PI / 180;
let _uid = 1;
const uid = (p = 'l') => p + (_uid++).toString(36) + Math.random().toString(36).slice(2, 6);

const APP_NAME = 'Oholio Design';
const PROJECT_EXT = 'od';   // design files (earlier versions saved .oholi, and .ochre before that; both still open)
const isProjectName = (n) => /\.(od|oholi|ochre)$/i.test(String(n || ''));
const isNative = () => typeof window.oholiNative === 'object' && !!window.oholiNative;
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const MOD = isMac ? '⌘' : 'Ctrl+';

/* Brand assets. The web build inlines these files as data URIs. */
/* the green pen logo, and the greens taken from it */
const BRAND = {
  mark: 'brand/logo-mark-ui.png',
  icon: 'brand/app-icon-128.png',
  colors: { primary: '#0b8433', secondary: '#19b34d', accent: '#42fa7f', light: '#c8fbd8' },
};
const logoImg = (cls = 'logo-mark') => `<img class="${cls}" src="${BRAND.mark}" alt="" draggable="false">`;

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'style' && typeof v === 'object') {
      for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) n.style.setProperty(sk, sv); else n.style[sk] = sv; }
    } else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (k === 'html') n.innerHTML = v;
    else if (v === true) n.setAttribute(k, '');
    else n.setAttribute(k, v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    n.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return n;
}

/* ---------- canvases ---------- */
let _canvasVer = 1;
function newCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  c.__v = _canvasVer++;
  return c;
}
function cloneCanvas(src) {
  const c = newCanvas(src.width, src.height);
  c.getContext('2d').drawImage(src, 0, 0);
  c.__hasAlpha = src.__hasAlpha;
  return c;
}
function touch(c) { if (c) c.__v = _canvasVer++; return c; }

function loadImageFromURL(url) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('Could not read that image.'));
    img.src = url;
  });
}
async function blobToCanvas(blob) {
  let bmp;
  try { bmp = await createImageBitmap(blob); }
  catch (_) {
    const url = URL.createObjectURL(blob);
    try { bmp = await loadImageFromURL(url); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  const c = newCanvas(bmp.width || bmp.naturalWidth, bmp.height || bmp.naturalHeight);
  c.getContext('2d').drawImage(bmp, 0, 0);
  return c;
}
/* Big pictures in big designs: decode the text a few MB at a time into bytes, rather than handing
   one huge address to the image loader (which copies it several times over). */
function dataURLToBlob(u) {
  const comma = u.indexOf(','), head = u.slice(5, comma), type = head.split(';')[0] || 'application/octet-stream';
  if (!/;base64/i.test(head)) return new Blob([decodeURIComponent(u.slice(comma + 1))], { type });
  const parts = [], STEP = 4 * 1024 * 1024;
  for (let i = comma + 1; i < u.length; i += STEP) {
    const s = atob(u.slice(i, Math.min(u.length, i + STEP))), b = new Uint8Array(s.length);
    for (let j = 0; j < s.length; j++) b[j] = s.charCodeAt(j);
    parts.push(b);
  }
  return new Blob(parts, { type });
}
async function dataURLToCanvas(u) {
  if (typeof u === 'string' && u.length > 4 * 1024 * 1024 && u.startsWith('data:')) {
    try { const c = await blobToCanvas(dataURLToBlob(u)); if (c.width && c.height) return c; } catch (_) {}
  }
  const img = await loadImageFromURL(u);
  const c = newCanvas(img.naturalWidth, img.naturalHeight);
  c.getContext('2d').drawImage(img, 0, 0);
  return c;
}
function canvasToBlob(c, type = 'image/png', q) { return new Promise((res) => c.toBlob(res, type, q)); }

/* ---------- color ---------- */
function hexToRgb(hex) {
  let h = String(hex || '#000').replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((x) => x + x).join('');
  const n = parseInt(h.slice(0, 6), 16) || 0;
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
function rgbToHex(r, g, b) { return '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join(''); }
function rgba(hex, a = 1) { const { r, g, b } = hexToRgb(hex); return `rgba(${r},${g},${b},${a})`; }
function mixHex(a, b, t) { const A = hexToRgb(a), B = hexToRgb(b); return rgbToHex(lerp(A.r, B.r, t), lerp(A.g, B.g, t), lerp(A.b, B.b, t)); }
function luminance(hex) { const { r, g, b } = hexToRgb(hex); return (r * 0.299 + g * 0.587 + b * 0.114) / 255; }
function cssColorToHex(c) {
  const m = String(c).match(/rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/i);
  if (m) return rgbToHex(+m[1], +m[2], +m[3]);
  if (/^#[0-9a-f]{3,6}$/i.test(c)) { let h = c.slice(1); if (h.length === 3) h = [...h].map((x) => x + x).join(''); return '#' + h.toLowerCase(); }
  return '#000000';
}
function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

/* ---------- seeded random (procedural art) ---------- */
function rng(seed = 1) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; }; }

/* ---------- storage (always guarded) ---------- */
/* Settings that belong to a person (brand kit, theme, recent fonts…) are kept per profile. The first profile
   inherits the settings saved before profiles existed. */
const PROFILE_SCOPED = new Set(['brandkit', 'brushPresets', 'recentFonts', 'theme', 'export', 'photoTab', 'simplifyLast', 'traceLast', 'icloudAsked']);
const store = {
  profile: null, inherit: false,
  key(k) { return 'oholi:' + (this.profile && PROFILE_SCOPED.has(k) ? `p:${this.profile}:` : '') + k; },
  get(k, d) {
    try {
      let v = localStorage.getItem(this.key(k));
      if (v == null && this.profile && this.inherit && PROFILE_SCOPED.has(k)) v = localStorage.getItem('oholi:' + k);
      return v == null ? d : JSON.parse(v);
    } catch (_) { return d; }
  },
  set(k, v) { try { localStorage.setItem(this.key(k), JSON.stringify(v)); } catch (_) { /* storage unavailable */ } },
  /* raw, unscoped access (profile list in the web preview) */
  getRaw(k, d) { try { const v = localStorage.getItem('oholi:' + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
  setRaw(k, v) { try { localStorage.setItem('oholi:' + k, JSON.stringify(v)); return true; } catch (_) { return false; } },
};

/* ---------- icons: one 24px stroke set ---------- */
const ICONS = {
  move: 'M5 3l14 7.2-6.2 1.9L10 18.6z',
  direct: 'M5 3l14 7.2-6.2 1.9L10 18.6z M5 3l5 15.6',
  artboard: 'M7 3v18 M17 3v18 M3 7h18 M3 17h18',
  crop: 'M6 2.5V18h15.5 M2.5 6H18v15.5',
  trim: 'M7 2v3.5 M2 7h3.5 M17 2v3.5 M18.5 7H22 M7 22v-3.5 M2 17h3.5 M17 22v-3.5 M18.5 17H22 M9 9h6v6H9z',
  text: 'M5 7V4.5h14V7 M12 4.5v15 M9 19.5h6',
  shape: 'M3.5 10.5h8v8h-8z M21 8a4.5 4.5 0 1 1-9 0a4.5 4.5 0 1 1 9 0',
  pen: 'M12 19l7-7 2.5 2.5-7 7z M18 13l-1.5-7.5L3 2l3.5 13.5L14 17z M3 2l7.6 7.6 M13 11a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  pencil: 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z M14.5 5.5l3 3',
  brush: 'M18.4 3.6a2 2 0 0 1 2.9 2.9L12.5 15.3l-2.9-2.9z M8.3 13.6c-1.9 0-3.3 1.5-3.3 3.3 0 1.3-.8 2.2-2 2.6 2.7 1.3 6.6.5 7.8-2.4',
  eraser: 'M8 20h12 M4.9 14.1l7.6-7.6a2 2 0 0 1 2.8 0l3.2 3.2a2 2 0 0 1 0 2.8L11 20H7.4l-2.5-2.5a2.4 2.4 0 0 1 0-3.4z M8.6 10.4l5 5',
  restore: 'M3.5 12a8.5 8.5 0 1 0 2.6-6.1 M3 4.5v4.8h4.8 M12 8v4.3l2.8 1.8',
  wand: 'M15 3v2.2 M15 8.8V11 M10.9 7h2.2 M16.9 7h2.2 M3 21l11-11',
  dropper: 'M19.6 4.4a2.1 2.1 0 0 0-3 0L13.3 7.7l-1.1-1.1-1.9 1.9 1.1 1.1L4.6 16.4V19.4h3l6.8-6.8 1.1 1.1 1.9-1.9-1.1-1.1 3.3-3.3a2.1 2.1 0 0 0 0-3z',
  hand: 'M8 13V5.6a1.5 1.5 0 0 1 3 0V11 M11 11V4.4a1.5 1.5 0 0 1 3 0V11 M14 11V6a1.5 1.5 0 0 1 3 0v5.5 M17 9.5a1.5 1.5 0 0 1 3 0V14c0 4-2.5 7-6.5 7-2.4 0-4-1.1-5.3-2.8l-3.5-4.6a1.6 1.6 0 0 1 2.4-2.1L8 13',
  design: 'M3.5 3.5h7v7h-7z M13.5 3.5h7v7h-7z M3.5 13.5h7v7h-7z M13.5 13.5h7v7h-7z',
  elements: 'M7 3.5l4 7H3z M17.5 7a3.5 3.5 0 1 1-.01 0z M3.5 14.5h7v6h-7z M17.5 14l3.5 3.5-3.5 3.5-3.5-3.5z',
  type: 'M3 19L8 5l5 14 M5.1 14h5.8 M15 13.2a2.8 2.8 0 0 1 5.2 1.4V19 M20.2 16.4h-2.9a1.6 1.6 0 0 0 0 3.2c1.6 0 2.9-1.2 2.9-2.8',
  photos: 'M4 5h16v14H4z M4 16l4.5-4.5 4 4 3-3L20 17 M16 9.5a1.5 1.5 0 1 1-.01 0z',
  uploads: 'M7 18.5a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 8.6a4 4 0 0 1-.5 7.9 M12 12v8 M9 15l3-3 3 3',
  vector: 'M4 20c2-8 6-13 16-16 M4 20a1.6 1.6 0 1 0 0-.1 M20 4a1.6 1.6 0 1 0 0-.1 M12 9.5h4v4h-4z',
  brand: 'M12 3a9 9 0 1 0 0 18c1 0 1.6-.7 1.6-1.5 0-.4-.2-.8-.4-1.1-.3-.3-.4-.6-.4-1 0-.8.7-1.5 1.5-1.5H16a5 5 0 0 0 5-5c0-4.4-4-7.9-9-7.9z M7.5 11.5a1 1 0 1 1-.01 0z M10.5 7.5a1 1 0 1 1-.01 0z M15 7.5a1 1 0 1 1-.01 0z',
  projects: 'M3 6.5h6l2 2h10V19H3z',
  undo: 'M9 14L4 9l5-5 M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  redo: 'M15 14l5-5-5-5 M20 9H9.5a5.5 5.5 0 0 0 0 11H13',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z M15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0',
  eyeOff: 'M3 3l18 18 M10.6 5.1Q11.3 5 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1 M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6 M9.9 9.9a3 3 0 0 0 4.2 4.2',
  lock: 'M5 11h14v10H5z M8 11V7.5a4 4 0 0 1 8 0V11',
  unlock: 'M5 11h14v10H5z M8 11V7.5a4 4 0 0 1 7.6-1.8',
  plus: 'M12 5v14 M5 12h14',
  minus: 'M5 12h14',
  pencil: 'M4 20h4L18.6 9.4a2.1 2.1 0 0 0-3-3L5 17v3z M13.8 8.2l3 3',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4.5 20.5a7.5 7.5 0 0 1 15 0',
  duplicate: 'M8.5 8.5h11v11h-11z M15.5 8.5v-4h-11v11h4',
  trash: 'M4 7h16 M10 11v6 M14 11v6 M6 7l1 13h10l1-13 M9 7V4h6v3',
  up: 'M12 19V5 M6 11l6-6 6 6',
  down: 'M12 5v14 M18 13l-6 6-6-6',
  download: 'M12 3.5v11.5 M7 10l5 5 5-5 M5 20.5h14',
  arrowRight: 'M5 12h14 M13 6l6 6-6 6',
  sparkle: 'M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9z M18.5 14.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z',
  fit: 'M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5',
  alignL: 'M4 3v18 M8 6.5h12v4H8z M8 13.5h7v4H8z',
  tAlignL: 'M4 6h16 M4 10h10 M4 14h16 M4 18h10',
  tAlignC: 'M4 6h16 M7 10h10 M4 14h16 M7 18h10',
  tAlignR: 'M4 6h16 M10 10h10 M4 14h16 M10 18h10',
  tAlignJ: 'M4 6h16 M4 10h16 M4 14h16 M4 18h16',
  listBullet: 'M9.5 6h10.5 M9.5 12h10.5 M9.5 18h10.5 M4 6a1 1 0 1 0 2 0a1 1 0 1 0-2 0 M4 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0 M4 18a1 1 0 1 0 2 0a1 1 0 1 0-2 0',
  listNum: 'M10 6h10 M10 12h10 M10 18h10 M4 4.5l1.5-1v5 M3.8 13.4a1.4 1.4 0 0 1 2.8.1c0 1.2-2.8 2-2.8 3.5h2.9',
  indentMore: 'M4 5h16 M11 10h9 M11 14h9 M4 19h16 M4 9.5l3.2 2.5L4 14.5',
  indentLess: 'M4 5h16 M11 10h9 M11 14h9 M4 19h16 M7.2 9.5L4 12l3.2 2.5',
  fitWidth: 'M3 12h18 M6.5 8.5L3 12l3.5 3.5 M17.5 8.5L21 12l-3.5 3.5 M3 4v16 M21 4v16',
  alignCH: 'M12 3v18 M5 6.5h14v4H5z M8 13.5h8v4H8z',
  alignR: 'M20 3v18 M4 6.5h12v4H4z M9 13.5h7v4H9z',
  alignT: 'M3 4h18 M6.5 8h4v12h-4z M13.5 8h4v7h-4z',
  alignCV: 'M3 12h18 M6.5 5h4v14h-4z M13.5 8h4v8h-4z',
  alignB: 'M3 20h18 M6.5 4h4v12h-4z M13.5 9h4v7h-4z',
  distH: 'M4 3v18 M20 3v18 M9.5 7h5v10h-5z',
  distV: 'M3 4h18 M3 20h18 M7 9.5h10v5H7z',
  flipH: 'M12 3v18 M8.5 7L3.5 12l5 5z M15.5 7l5 5-5 5z',
  flipV: 'M3 12h18 M7 8.5l5-5 5 5z M7 15.5l5 5 5-5z',
  rotate90: 'M4 12a8 8 0 0 1 14-5.3 M18 2.5v4.5h-4.5 M7 13h10v8H7z',
  front: 'M9 9h11v11H9z M4 15V4h11',
  back: 'M4 4h11v11H4z M9 20h11V9',
  close: 'M6 6l12 12 M18 6L6 18',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  moon: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z',
  sun: 'M12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8z M12 2.5v2 M12 19.5v2 M2.5 12h2 M19.5 12h2 M5.3 5.3l1.4 1.4 M17.3 17.3l1.4 1.4 M5.3 18.7l1.4-1.4 M17.3 6.7l1.4-1.4',
  save: 'M5 3.5h11l3.5 3.5v13.5H5z M8 3.5v5h7v-5 M8 20.5v-6.5h8v6.5',
  folder: 'M3 6.5h6l2 2h10V19H3z',
  cloud: 'M7 18.5a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 8.6a4 4 0 0 1-.5 7.9z',
  refresh: 'M20 11a8 8 0 0 0-14.3-4.9 M4 4.5v4h4 M4 13a8 8 0 0 0 14.3 4.9 M20 19.5v-4h-4',
  layers: 'M12 3.5l9 5-9 5-9-5z M3 13l9 5 9-5',
  image: 'M4 5h16v14H4z M4 16l4.5-4.5 4 4 3-3L20 17 M16 9.5a1.5 1.5 0 1 1-.01 0z',
  resize: 'M4 9V4h5 M20 15v5h-5 M4 4l7 7 M20 20l-7-7',
  scissors: 'M6 9a3 3 0 1 1 0-6 3 3 0 0 1 0 6z M6 21a3 3 0 1 1 0-6 3 3 0 0 1 0 6z M8.1 7.9L20 20 M8.1 16.1L20 4',
  frame: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18z M8 15l2.5-2.5 2 2 1.5-1.5 2 2',
  group: 'M3 3h5 M3 3v5 M21 3h-5 M21 3v5 M3 21h5 M3 21v-5 M21 21h-5 M21 21v-5 M7 7h6v6H7z M11 11h6v6h-6z',
  ungroup: 'M4 4h7v7H4z M13 13h7v7h-7z',
  trace: 'M4 4h16v16H4z M7 15c2-6 4-7 5-4s3 2 5-4',
  unite: 'M4 4h10v6h6v10H10v-6H4z',
  minusFront: 'M4 4h10v6h-4v4H4z M10 10h10v10H10z',
  intersect: 'M4 4h10v10H4z M10 10h10v10H10z M10 10h4v4h-4z',
  exclude: 'M4 4h10v6h-4v4H4z M14 10h6v10H10v-6h4z',
  blend: 'M9 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12z M15 8a6 6 0 1 1 0 12 6 6 0 0 1 0-12z',
  fade: 'M4 4h16v16H4z M8 4v16 M12 4v16 M16 4v16',
  search: 'M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13z M15.2 15.2L20 20',
  chevDown: 'M6 9l6 6 6-6',
  chevRight: 'M9 6l6 6-6 6',
  chevLeft: 'M15 6l-6 6 6 6',
  more: 'M5 12h.01 M12 12h.01 M19 12h.01',
  home: 'M3.5 11L12 4l8.5 7 M6 9.5V20h12V9.5',
  svg: 'M4 4h16v16H4z M8 15c1-5 3-7 4-4s3 1 4-4',
  outline: 'M4 18L9.5 6 15 18 M6.3 13.5h6.4 M15 6h5v12h-5',
  palette: 'M12 3a9 9 0 1 0 0 18c1 0 1.6-.7 1.6-1.5 0-.4-.2-.8-.4-1.1-.3-.3-.4-.6-.4-1 0-.8.7-1.5 1.5-1.5H16a5 5 0 0 0 5-5c0-4.4-4-7.9-9-7.9z',
  split: 'M4 12h16 M12 4v16 M4 4h16v16H4z',
  node: 'M4 20L12 4l8 16 M10 2.5h4v4h-4z M2 18h4v4H2z M18 18h4v4h-4z',
  cloudOk: 'M7 18.5a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 8.6a4 4 0 0 1-.5 7.9z M9.2 13.4l2 2 3.8-3.9',
  cloudUp: 'M7 18.5a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 8.6a4 4 0 0 1-.5 7.9z M12 16v-5 M9.8 13l2.2-2.2 2.2 2.2',
  ruler: 'M3 8h18v8H3z M7 8v3 M11 8v4 M15 8v3 M19 8v4',
  grid: 'M4 4h16v16H4z M4 9.3h16 M4 14.7h16 M9.3 4v16 M14.7 4v16',
  pdf: 'M6 3h9l4 4v14H6z M15 3v4h4 M9 13h1.5a1.5 1.5 0 0 0 0-3H9v6 M14 10v6',
  clip: 'M12 3l2.5 5.5L20 9.3l-4 4 1 5.7-5-2.8L7 19l1-5.7-4-4 5.5-.8z M3 21l18-18',
  simplify: 'M3 17c3-1 4-9 9-10s5 6 9 4 M3 17h.01 M12 7h.01 M21 11h.01',
  fx: 'M5 4h14v16H5z M9 9h6 M9 12h6 M9 15h4',
  shadow: 'M4 4h11v11H4z M8 19h12V8',
  paint: 'M18.4 3.6a2 2 0 0 1 2.9 2.9L12.5 15.3l-2.9-2.9z M8.3 13.6c-1.9 0-3.3 1.5-3.3 3.3 0 1.3-.8 2.2-2 2.6 2.7 1.3 6.6.5 7.8-2.4',
  noFill: 'M4 4h16v16H4z M4 20L20 4',
  adjust: 'M4 7h9 M17 7h3 M4 17h3 M11 17h9 M15 4.5v5 M9 14.5v5',
  slides: 'M3 4.5h18v12H3z M8 20.5h8 M12 16.5v4 M7 9h6 M7 12h9',
  quote: 'M5 17c2-1.2 3-3.2 3-6V7H4v5h4 M14 17c2-1.2 3-3.2 3-6V7h-4v5h4',
  play: 'M3 5h18v14H3z M10 9v6l5-3z',
  phone: 'M7 2.5h10v19H7z M10.5 5.2h3 M11 18.5h2',
  square: 'M4 4h16v16H4z M4 15l4.5-4.5 4 4 3-3L20 16 M15.5 8.5a1 1 0 1 1-.01 0z',
  portrait: 'M5 3h14v18H5z M5 15l4-4 3.5 3.5L15 12l4 4',
  card: 'M3 6h18v12H3z M7 10h7 M7 13.5h10',
  cover: 'M2 8h20v8H2z M6 12h6',
  bulletin: 'M4 5l8-2 8 2v14l-8 2-8-2z M12 3v18 M6.5 8h3.5 M14 8h3.5 M6.5 11h3.5 M14 11h3.5',
  flyer: 'M6 3h9l4 4v14H6z M15 3v4h4 M9 12h7 M9 15h7 M9 18h4',
  poster: 'M5 2.5h14v19H5z M8 6h8v6H8z M8 15h8 M8 18h5',
  custom: 'M4 9V4h5 M20 15v5h-5 M4 15v5h5 M20 9V4h-5 M9 12h6 M12 9v6',
  curve: 'M4 19c1-7 4-13 9-13s6 4 7 5 M4 19a1.5 1.5 0 1 0 .01 0 M13 6a1.5 1.5 0 1 0 .01 0 M20 11a1.5 1.5 0 1 0 .01 0',
  tools: 'M5 3l12 6.2-5.3 1.6L9 16.2z M14 14l6 6 M17.5 20.5l3-3',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  qr: 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h2.5v2.5H14z M18 14h2 M14 19.5h2 M18 18v2.5h2.5 M7 7h.01 M17 7h.01 M7 17h.01',
  star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z',
  warp: 'M3 8c3-3 6-3 9 0s6 3 9 0 M3 16c3-3 6-3 9 0s6 3 9 0 M3 8v8 M21 8v8',
  textPath: 'M3 18c4-9 14-9 18 0 M8.5 6.5V4h7v2.5 M12 4v6',
  zoomIn: 'M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13z M15.2 15.2L20 20 M10.5 8v5 M8 10.5h5',
  shapes: 'M7 3.5l4 7H3z M17.5 7a3.5 3.5 0 1 1-.01 0z M3.5 14.5h7v6h-7z M17.5 14l3.5 3.5-3.5 3.5-3.5-3.5z',
  line: 'M4 20L20 4',
  sticker: 'M4 4h16v9l-7 7H4z M13 20v-4a3 3 0 0 1 3-3h4',
  chart: 'M4 20V10 M10 20V4 M16 20v-7 M3 20h18',
  back2: 'M15 6l-6 6 6 6',
};
function icon(name, size = 18) {
  const d = ICONS[name] || ICONS.more;
  return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
}

/* ---------- toasts ---------- */
function toast(msg, kind = 'info', ms = 3400) {
  const host = $('#toasts');
  if (!host) return;
  const t = el('div', { class: 'toast toast-' + kind, role: 'status' }, msg);
  host.append(t);
  while (host.children.length > 3) host.firstChild.remove();
  requestAnimationFrame(() => t.classList.add('in'));
  setTimeout(() => { t.classList.remove('in'); setTimeout(() => t.remove(), 300); }, ms);
}

/* ---------- busy overlay ---------- */
function busy(on, label = 'Working…') {
  const b = $('#busy');
  if (!b) return;
  b.hidden = !on;
  const l = $('#busyLabel');
  if (l) l.textContent = label;
}
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 16)));

/* ---------- modal ---------- */
function openModal({ title, body, actions = [], wide = false, onClose, cls = '' }) {
  closeModal();
  const back = el('div', { class: 'modal-back', id: 'modalBack' });
  const box = el('div', { class: 'modal' + (wide ? ' modal-wide' : '') + (cls ? ' ' + cls : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
  const head = el('div', { class: 'modal-head' }, el('h2', {}, title),
    el('button', { class: 'icon-btn', title: 'Close', 'aria-label': 'Close', onclick: () => closeModal(), html: icon('close') }));
  const bodyWrap = el('div', { class: 'modal-body' });
  if (typeof body === 'string') bodyWrap.innerHTML = body; else if (body) bodyWrap.append(body);
  const foot = el('div', { class: 'modal-foot' });
  for (const a of actions) {
    foot.append(el('button', { class: 'btn ' + (a.primary ? 'btn-primary' : a.danger ? 'btn-danger' : ''), onclick: async () => {
      const r = await a.onClick?.(bodyWrap);
      if (r !== false) closeModal();
    } }, a.label));
  }
  box.append(head, bodyWrap);
  if (actions.length) box.append(foot);
  back.append(box);
  back.addEventListener('pointerdown', (e) => { if (e.target === back) closeModal(); });
  back._onClose = onClose;
  document.body.append(back);
  const first = box.querySelector('input:not([type=range]),select,button.btn-primary');
  setTimeout(() => first?.focus(), 30);
  return bodyWrap;
}
function closeModal() {
  const m = $('#modalBack');
  if (m) { m._onClose?.(); m.remove(); }
}
function confirmBox(title, text, okLabel = 'OK', danger = false) {
  return new Promise((res) => {
    let done = false;
    openModal({
      title, body: el('p', { class: 'modal-text' }, text),
      actions: [
        { label: 'Cancel', onClick: () => { done = true; res(false); } },
        { label: okLabel, primary: !danger, danger, onClick: () => { done = true; res(true); } },
      ],
      onClose: () => { if (!done) res(false); },
    });
  });
}

/* ---------- popover (anchored floating panel) ---------- */
let _pop = null;
function closePopover() {
  if (!_pop) return false;
  _pop.el.remove(); _pop.onClose?.(); _pop = null;
  return true;
}
function openPopover(anchor, content, { placement = 'below', cls = '', onClose, width } = {}) {
  closePopover();
  const p = el('div', { class: 'popover ' + cls });
  if (width) p.style.width = width + 'px';
  p.append(content);
  document.body.append(p);
  const r = anchor.getBoundingClientRect();
  const pr = p.getBoundingClientRect();
  let x = r.left, y = placement === 'above' ? r.top - pr.height - 8 : r.bottom + 6;
  if (placement === 'right') { x = r.right + 8; y = r.top; }
  if (placement === 'above-center') { x = r.left + r.width / 2 - pr.width / 2; y = r.top - pr.height - 10; }
  x = clamp(x, 8, window.innerWidth - pr.width - 8);
  y = clamp(y, 8, window.innerHeight - pr.height - 8);
  p.style.left = x + 'px'; p.style.top = y + 'px';
  _pop = { el: p, anchor, onClose };
  return p;
}
document.addEventListener('pointerdown', (e) => {
  if (_pop && !_pop.el.contains(e.target) && !_pop.anchor.contains(e.target)) closePopover();
}, true);

function download(blob, name) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
