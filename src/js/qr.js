/* Oholio Design — QR codes: a link, text, email, phone number or Wi-Fi login as a crisp vector you can recolor and resize.
   Encoding by qrcode-generator (MIT, Kazuhiko Arase). */
'use strict';

if (typeof qrcode !== 'undefined' && qrcode.stringToBytesFuncs?.['UTF-8']) qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];

const QR_TYPES = [['link', 'Link'], ['text', 'Text'], ['email', 'Email'], ['phone', 'Phone'], ['wifi', 'Wi-Fi']];
const QR_STYLES = [['classic', 'Classic'], ['rounded', 'Rounded'], ['dots', 'Dots']];
const QR_ECC = [['L', 'Low (7%)'], ['M', 'Medium (15%)'], ['Q', 'High (25%)'], ['H', 'Highest (30%)']];
const QR = {
  cfg: { type: 'link', link: '', text: '', email: '', subject: '', phone: '', ssid: '', pass: '', sec: 'WPA', ecc: 'M', style: 'classic', fg: '#14173a', bg: '#ffffff', clear: false, margin: 2, ...(store.get('qr', null) || {}) },
  editing: null,      // id of the QR layer being changed
  save() { const { link, text, email, subject, phone, ssid, pass, ...keep } = this.cfg; store.set('qr', keep); },
};
const wifiEsc = (s) => String(s || '').replace(/([\\;,:"])/g, '\\$1');
function qrPayload(c = QR.cfg) {
  switch (c.type) {
    case 'link': { const u = c.link.trim(); return !u ? '' : /^[a-z][a-z0-9+.-]*:/i.test(u) ? u : 'https://' + u; }
    case 'text': return c.text;
    case 'email': return c.email.trim() ? `mailto:${c.email.trim()}${c.subject.trim() ? '?subject=' + encodeURIComponent(c.subject.trim()) : ''}` : '';
    case 'phone': { const n = c.phone.replace(/[^\d+]/g, ''); return n ? 'tel:' + n : ''; }
    case 'wifi': return c.ssid.trim() ? `WIFI:T:${c.sec === 'nopass' ? 'nopass' : c.sec};S:${wifiEsc(c.ssid)};${c.sec === 'nopass' ? '' : `P:${wifiEsc(c.pass)};`};` : '';
  }
  return '';
}
function qrMatrix(text, ecc) {
  const q = qrcode(0, ecc || 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  return { n, dark: (r, c) => r >= 0 && c >= 0 && r < n && c < n && q.isDark(r, c) };
}
/* the code as vector subpaths in module units (1 = one square), with the three corner "eyes" drawn on their own */
function qrSubs(M, style) {
  const n = M.n;
  const eyeAt = [[0, 0], [0, n - 7], [n - 7, 0]];
  const inEye = (r, c) => eyeAt.some(([er, ec]) => r >= er && r < er + 7 && c >= ec && c < ec + 7);
  const d = [];
  const R = (x, y, w, h, r = 0) => d.push(recordPath((p) => p.roundRect(x, y, w, h, r)));
  if (style === 'dots') {
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (M.dark(r, c) && !inEye(r, c)) d.push(recordPath((p) => { p.arc(c + 0.5, r + 0.5, 0.46, 0, Math.PI * 2); p.closePath(); }));
  } else {
    // runs of dark squares across, stacked down when they line up, so the code has few points
    const used = Array.from({ length: n }, () => new Uint8Array(n));
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (!M.dark(r, c) || inEye(r, c) || used[r][c]) continue;
        let w = 1; while (c + w < n && M.dark(r, c + w) && !inEye(r, c + w) && !used[r][c + w]) w++;
        let h = 1;
        const rowOK = (rr) => { for (let k = 0; k < w; k++) if (!M.dark(rr, c + k) || inEye(rr, c + k) || used[rr][c + k]) return false; return (c === 0 || !M.dark(rr, c - 1) || used[rr][c - 1] || inEye(rr, c - 1)) && (c + w >= n || !M.dark(rr, c + w) || inEye(rr, c + w)); };
        while (r + h < n && rowOK(r + h)) h++;
        for (let rr = r; rr < r + h; rr++) for (let k = 0; k < w; k++) used[rr][c + k] = 1;
        R(c, r, w, h);
      }
    }
  }
  const round = style !== 'classic';
  for (const [er, ec] of eyeAt) {
    // outer ring (an outside square and a hole) and the solid center
    d.push(recordPath((p) => { p.roundRect(ec, er, 7, 7, round ? 1.25 : 0); }));
    d.push(recordPath((p) => {
      const x = ec + 1, y = er + 1, s = 5, rr = round ? 0.75 : 0;
      // drawn the other way round so it cuts a hole
      if (!rr) { p.moveTo(x, y); p.lineTo(x, y + s); p.lineTo(x + s, y + s); p.lineTo(x + s, y); p.closePath(); }
      else { p.moveTo(x + rr, y); p.ellipse(x + rr, y + rr, rr, rr, 0, -Math.PI / 2, -Math.PI, true); p.lineTo(x, y + s - rr); p.ellipse(x + rr, y + s - rr, rr, rr, 0, Math.PI, Math.PI / 2, true, true); p.lineTo(x + s - rr, y + s); p.ellipse(x + s - rr, y + s - rr, rr, rr, 0, Math.PI / 2, 0, true, true); p.lineTo(x + s, y + rr); p.ellipse(x + s - rr, y + rr, rr, rr, 0, 0, -Math.PI / 2, true, true); p.closePath(); }
    }));
    R(ec + 2, er + 2, 3, 3, round ? 0.6 : 0);
  }
  return parsePathD(d.join(' '));
}
function qrPaths(text, c = QR.cfg) {
  const M = qrMatrix(text, c.ecc);
  const m = clamp(+c.margin || 0, 0, 8), size = M.n + m * 2;
  const sub = qrSubs(M, c.style);
  shiftNodes(sub, m, m);
  const solid = (col) => ({ type: 'solid', color: col, color2: col, angle: 90 });
  const paths = [];
  if (!c.clear) paths.push(makePath(parsePathD(`M0 0H${size}V${size}H0Z`), { fill: solid(c.bg), name: 'Background' }));
  paths.push(makePath(sub, { fill: solid(c.fg), rule: 'nonzero', name: 'Code' }));
  return { paths, size, modules: M.n };
}
function qrPreview(text, px = 200) {
  const c = document.createElement('canvas');
  const dpr = 2; c.width = c.height = px * dpr;
  c.className = 'qr-canvas';
  if (!text) return c;
  try {
    const { paths, size } = qrPaths(text);
    const x = c.getContext('2d');
    x.setTransform(dpr * px / size, 0, 0, dpr * px / size, (dpr * px) / 2, (dpr * px) / 2);
    drawVector(x, { w: size, h: size, vw: size, vh: size, paths });
  } catch (err) { console.warn(err); }
  return c;
}
function placeQR() {
  const text = qrPayload();
  if (!text) { toast('Type what the code should open first.', 'info'); return; }
  if (!App.doc) return;
  let made;
  try { made = qrPaths(text); } catch (err) { toast('That’s too much for one QR code. Try a shorter link or text.', 'error', 5000); return; }
  const { paths, size } = made;
  const meta = { ...QR.cfg };
  const old = QR.editing && getLayer(QR.editing);
  if (old && old.qr) {
    // update the selected code in place, keeping its size and spot
    Object.assign(old, { paths, vw: size, vh: size, qr: meta, name: 'QR code' });
    for (const p of old.paths) touchPath(p);
    commit('Update QR code'); UI.selectionChanged(); requestRender();
    toast('QR code updated. Scan it with your phone to check.', 'ok');
    return;
  }
  const a = AB();
  const side = Math.round(abMin(a) * 0.32);
  const c = abCenter(a);
  const L = makeVectorLayer({ paths, vw: size, vh: size, w: side, h: side, cx: c.x, cy: c.y, name: 'QR code' });
  L.qr = meta;
  addLayer(L, { index: App.layers.length });
  QR.editing = L.id;
  commit('Add QR code'); UI.selectionChanged(); setTool('move'); UI.refreshDrawer();
  toast('QR code added. Scan it with your phone camera before you print.', 'ok', 4500);
}
UI.editQR = function (L) {
  if (!L?.qr) return;
  QR.cfg = { ...QR.cfg, ...L.qr };
  QR.editing = L.id;
  UI.openDrawer('qr');
};
function drawerQR(body) {
  const c = QR.cfg;
  const sel = selectedLayer();
  // a selected QR code opens ready to change
  if (sel?.qr && QR.editing !== sel.id) { QR.cfg = { ...QR.cfg, ...sel.qr }; QR.editing = sel.id; }
  if (QR.editing && (!sel || sel.id !== QR.editing || !sel.qr)) QR.editing = null;
  const editing = !!QR.editing;
  const preview = el('div', { class: 'qr-preview' });
  const paint = () => {
    const text = qrPayload();
    let cv;
    try { cv = qrPreview(text, 176); } catch (_) { cv = qrPreview('', 176); }
    preview.replaceChildren(text ? cv : el('div', { class: 'qr-empty', html: icon('qr', 40) + '<span>Your code shows here</span>' }));
    preview.classList.toggle('clear', !!c.clear);
  };
  const change = () => { QR.save(); paint(); };
  const field = (key, label, ph, type = 'text') => {
    const inp = el(type === 'area' ? 'textarea' : 'input', { class: 'text-input', type: type === 'area' ? null : type, rows: type === 'area' ? 3 : null, value: c[key] || '', placeholder: ph, 'aria-label': label, spellcheck: 'false' });
    if (type === 'area') inp.value = c[key] || '';
    inp.addEventListener('input', () => { c[key] = inp.value; change(); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && type !== 'area') { e.preventDefault(); placeQR(); } });
    return el('label', { class: 'ctl' }, el('span', { class: 'ctl-top' }, label), inp);
  };
  const types = el('div', { class: 'tpl-chips tpl-chips-sm qr-types' });
  for (const [id, label] of QR_TYPES) types.append(el('button', { class: 'tpl-chip' + (c.type === id ? ' on' : ''), onclick: () => { c.type = id; QR.save(); UI.refreshDrawer(); } }, label));
  body.append(el('p', { class: 'drawer-note' }, editing ? 'Changing the selected QR code. Update it when you’re done.' : 'Make a code people can scan with their phone camera.'), types);
  if (c.type === 'link') body.append(field('link', 'Website or link', 'yourchurch.org/give'));
  if (c.type === 'text') body.append(field('text', 'Text', 'Anything you like', 'area'));
  if (c.type === 'email') body.append(field('email', 'Email address', 'hello@yourchurch.org', 'email'), field('subject', 'Subject (optional)', 'Prayer request'));
  if (c.type === 'phone') body.append(field('phone', 'Phone number', '+1 555 123 4567', 'tel'));
  if (c.type === 'wifi') {
    const sec = el('select', { class: 'select select-small', 'aria-label': 'Security' });
    for (const [v, t] of [['WPA', 'WPA / WPA2 / WPA3'], ['WEP', 'WEP'], ['nopass', 'No password']]) sec.append(el('option', { value: v }, t));
    sec.value = c.sec;
    sec.addEventListener('change', () => { c.sec = sec.value; QR.save(); UI.refreshDrawer(); });
    body.append(field('ssid', 'Network name', 'Church Guest'), c.sec !== 'nopass' ? field('pass', 'Password', '', 'text') : null, el('label', { class: 'ctl' }, el('span', { class: 'ctl-top' }, 'Security'), sec));
  }
  body.append(preview);
  paint();
  // look
  const styles = el('div', { class: 'seg seg-full qr-styles' });
  for (const [id, label] of QR_STYLES) styles.append(el('button', { class: 'seg-btn' + (c.style === id ? ' on' : ''), onclick: () => { c.style = id; QR.save(); UI.refreshDrawer(); } }, label));
  const col = (key, label) => {
    const inp = el('input', { type: 'color', class: 'color-native', value: c[key], 'aria-label': label });
    const sw = el('span', { class: 'swatch swatch-sm', style: { '--c': c[key] } }, inp);
    inp.addEventListener('input', () => { c[key] = inp.value; sw.style.setProperty('--c', inp.value); change(); });
    return el('label', { class: 'qr-color' }, sw, el('span', {}, label));
  };
  const clear = el('input', { type: 'checkbox', checked: !!c.clear });
  clear.addEventListener('change', () => { c.clear = clear.checked; change(); });
  const ecc = el('select', { class: 'select select-small', 'aria-label': 'Error correction' });
  for (const [v, t] of QR_ECC) ecc.append(el('option', { value: v }, t));
  ecc.value = c.ecc;
  ecc.addEventListener('change', () => { c.ecc = ecc.value; change(); });
  const margin = el('input', { type: 'range', class: 'range', min: 0, max: 6, value: c.margin, 'aria-label': 'Margin' });
  const mv = el('span', { class: 'opt-val' }, String(c.margin));
  setRangeFill(margin);
  margin.addEventListener('input', () => { c.margin = +margin.value; mv.textContent = margin.value; setRangeFill(margin); change(); });
  body.append(sub('Style'), styles,
    el('div', { class: 'qr-colors' }, col('fg', 'Code'), col('bg', 'Background')),
    el('label', { class: 'opt-check' }, clear, el('span', {}, 'Transparent background')),
    el('div', { class: 'ctl' }, el('div', { class: 'ctl-top' }, el('label', {}, 'Margin around the code'), mv), margin),
    el('label', { class: 'ctl' }, el('span', { class: 'ctl-top' }, 'Damage tolerance'), ecc));
  body.append(textButton(editing ? 'Update QR code' : 'Add to design', () => placeQR(), 'btn-primary btn-block qr-go', editing ? 'check' : 'plus'));
  if (editing) body.append(textButton('Add as a new code instead', () => { QR.editing = null; placeQR(); }, 'btn-small btn-block'));
  body.append(el('p', { class: 'drawer-note' }, 'Dark code on a light background scans best. Keep a little margin around it, and test it with your phone before printing.'));
}
/* a QR code layer gets an Edit button at the top of its properties */
const _buildVectorProps = buildVectorProps;
buildVectorProps = function (box, L) {
  if (L.qr) {
    const p = qrPayload({ ...QR.cfg, ...L.qr });
    box.append(section('QR code', el('p', { class: 'help qr-what' }, p ? p.replace(/^WIFI:.*S:([^;]*).*$/, 'Wi-Fi: $1') : ''), textButton('Edit QR code', () => UI.editQR(L), 'btn-primary btn-block', 'qr')));
  }
  _buildVectorProps(box, L);
};
