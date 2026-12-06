/* Oholio Design — profiles: each person signs in with a username and password and gets their own
   designs, templates, brand kit and settings on this computer. */
'use strict';

/* ---------- desktop: profiles live in the app's data folder; passwords are scrypt hashes ---------- */
const NativeProfiles = {
  call: (req) => window.oholiNative.profile(req),
  state() { return this.call({ op: 'state' }); },
  create(o) { return this.call({ op: 'create', ...o }); },
  signIn(id, password, keep) { return this.call({ op: 'signin', id, password, keep }); },
  signOut() { return this.call({ op: 'signout' }); },
  async hint(id) { return (await this.call({ op: 'hint', id })).hint || ''; },
  changePassword(current, next, hint) { return this.call({ op: 'password', current, next, hint }); },
  remove(password) { return this.call({ op: 'delete', password }); },
};

/* ---------- web preview: profiles live in this browser (PBKDF2 hashes where the browser allows it) ---------- */
const WebProfiles = {
  mem: null, current: null, checked: false,
  load() { const d = this.mem || store.getRaw('profiles', null); return d && Array.isArray(d.profiles) ? d : { profiles: [], keep: null }; },
  save(d) { this.mem = store.setRaw('profiles', d) ? null : d; },
  async derive(pw, salt) {
    const enc = new TextEncoder();
    try {
      const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
      const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode(salt), iterations: 150000, hash: 'SHA-256' }, key, 256);
      return 'p2:' + [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch (_) {
      // no WebCrypto (an insecure page): a slow FNV-style hash keeps the preview working
      let h = 2166136261 >>> 0; const s = salt + ':' + pw;
      for (let r = 0; r < 4000; r++) for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i) + r; h = Math.imul(h, 16777619) >>> 0; }
      return 'f1:' + h.toString(16);
    }
  },
  pub: (p) => (p ? { id: p.id, username: p.username, color: p.color, created: p.created, hasHint: !!p.hint, legacy: !!p.legacy, db: p.db } : null),
  problem(d, u, pw) {
    if (u.length < 2) return 'Use at least 2 characters for the username.';
    if (u.length > 24) return 'Keep the username to 24 characters or fewer.';
    if (!/^[\p{L}\p{N}][\p{L}\p{N} ._'-]*$/u.test(u)) return 'Use letters, numbers, spaces, dots, dashes or underscores.';
    if (d.profiles.some((p) => p.username.toLowerCase() === u.toLowerCase())) return 'That username is already in this browser.';
    if (String(pw || '').length < 4) return 'Use at least 4 characters for the password.';
    return null;
  },
  async state() {
    const d = this.load();
    if (!this.checked) { this.checked = true; const k = d.profiles.find((p) => p.id === d.keep); if (k) this.current = k; }
    return { profiles: d.profiles.map(this.pub), current: this.pub(this.current) };
  },
  async create({ username, password, hint, keep }) {
    const d = this.load();
    const u = String(username || '').replace(/\s+/g, ' ').trim();
    const bad = this.problem(d, u, password);
    if (bad) return { error: bad };
    const id = uid('u');
    const salt = uid('s') + uid('s');
    const first = d.profiles.length === 0;
    const p = { id, username: u, color: PROFILE_COLORS[d.profiles.length % PROFILE_COLORS.length], created: Date.now(), hint: String(hint || '').slice(0, 120), salt, hash: await this.derive(password, salt), legacy: first, db: first ? 'oholi-library' : 'oholi-library-' + id };
    d.profiles.push(p); d.keep = keep ? id : null;
    this.save(d); this.current = p;
    return { profile: this.pub(p) };
  },
  async signIn(id, password, keep) {
    const d = this.load();
    const p = d.profiles.find((x) => x.id === id);
    if (!p) return { error: 'That profile is no longer in this browser.' };
    if ((await this.derive(password, p.salt)) !== p.hash) return { error: 'That password doesn’t match.' };
    d.keep = keep ? p.id : (d.keep === p.id ? null : d.keep);
    this.save(d); this.current = p;
    return { profile: this.pub(p) };
  },
  async signOut() { const d = this.load(); if (this.current && d.keep === this.current.id) { d.keep = null; this.save(d); } this.current = null; return true; },
  async hint(id) { return this.load().profiles.find((p) => p.id === id)?.hint || ''; },
  async changePassword(current, next, hint) {
    const d = this.load(); const p = this.current && d.profiles.find((x) => x.id === this.current.id);
    if (!p) return { error: 'Sign in first.' };
    if ((await this.derive(current, p.salt)) !== p.hash) return { error: 'Your current password doesn’t match.' };
    if (String(next || '').length < 4) return { error: 'Use at least 4 characters for the password.' };
    p.hash = await this.derive(next, p.salt);
    if (hint != null) p.hint = String(hint).slice(0, 120);
    this.save(d); this.current = p;
    return { ok: true };
  },
  async remove(password) {
    const d = this.load(); const p = this.current && d.profiles.find((x) => x.id === this.current.id);
    if (!p) return { error: 'Sign in first.' };
    if ((await this.derive(password, p.salt)) !== p.hash) return { error: 'That password doesn’t match.' };
    try { indexedDB.deleteDatabase(p.db); } catch (_) { /* storage blocked */ }
    d.profiles = d.profiles.filter((x) => x.id !== p.id);
    if (d.keep === p.id) d.keep = null;
    this.save(d); this.current = null;
    return { ok: true };
  },
};
const PROFILE_COLORS = ['#08875a', '#03604a', '#12b47a', '#04573b', '#038d6e', '#2fbf86'];

/* ---------- the signed-in person ---------- */
const Profiles = {
  backend: null, list: [], current: null, pendingFiles: [],
  async init() {
    this.backend = isNative() && typeof window.oholiNative.profile === 'function' ? NativeProfiles : WebProfiles;
    await this.refresh();
  },
  async refresh() { const st = await this.backend.state(); this.list = st.profiles || []; this.current = st.current || null; return st; },
  /* after signing in: switch settings, library and theme over to this person */
  async activate(p) {
    this.current = p;
    store.profile = p.id; store.inherit = !!p.legacy;
    applyTheme(store.get('theme', 'light'), false);
    await Library.init(p);
    Uploads.reset(); Uploads.load();
    UI.home.view = 'home'; UI.home.folder = null; UI.home.query = ''; UI.home.tplCat = 'all'; UI.tplManage = false;
    $('#auth')?.remove();
    UI.showHome('home');
    UI.renderProfileButton();
    setTimeout(() => offerICloudMove(), 700);
    const files = this.pendingFiles.splice(0);
    for (const f of files) await IO.handleBlob(new Blob([f.data]), f.name, f.path);
  },
  async signOut() {
    if (!this.current) return;
    if (App.editingTextId) commitTextEdit();
    if ((await Library.flush({ leaving: true })) === false) return;
    await this.backend.signOut();
    this.current = null;
    resetWorkspace();
    store.profile = null; store.inherit = false;
    applyTheme(store.get('theme', 'light'), false);
    await this.refresh();
    UI.showAuth();
  },
};

/* clear everything that belonged to the person who signed out */
function resetWorkspace() {
  closeModal(); closePopover(); closeContextMenu();
  Object.assign(App, { doc: null, layers: [], groups: {}, sel: [], editingTextId: null, crop: null, pen: null, curve: null, direct: { id: null, nodes: [] }, libId: null, libFolder: null, filePath: null, tplEdit: null, uploads: [] });
  LayerClipboard = null;
  Uploads.reset();
  if (typeof AI !== 'undefined') { AI.results = []; AI.refs = []; AI.prompt = ''; AI.error = null; AI.status = null; }
  History.stack = []; History.index = -1;
  Library.data = { folders: [], designs: [], templates: [], catalog: null, dir: null };
  $('#textEditor').hidden = true;
  UI.drawer = 'tools';
  $('#home').hidden = false;
  requestRender();
}

const initialOf = (name) => (Array.from(String(name || '?').trim())[0] || '?').toUpperCase();
function avatar(p, cls = '') {
  const c = p?.color || '#08875a';
  return el('span', { class: 'avatar ' + cls, style: { '--a': c, '--b': mixHex(c, '#bdf5da', 0.45) }, 'aria-hidden': 'true' }, initialOf(p?.username));
}

/* ============ sign-in screen ============ */
UI.showAuth = function (view) {
  $('#auth')?.remove();
  const list = Profiles.list;
  const st = { view: view || (list.length ? 'pick' : 'create'), profile: null };
  const shell = el('div', { class: 'auth', id: 'auth', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Sign in to Oholio Design' });
  const card = el('div', { class: 'auth-card' });
  shell.append(el('div', { class: 'auth-glow', 'aria-hidden': 'true' }), card);
  document.body.append(shell);

  const header = (title, sub) => [
    el('div', { class: 'auth-brand', html: logoImg('auth-logo') + '<span>Oholio Design</span>' }),
    el('h1', { class: 'auth-title' }, title),
    sub ? el('p', { class: 'auth-sub' }, sub) : null,
  ].filter(Boolean);
  const field = (label, input, extra) => el('label', { class: 'auth-field' }, el('span', {}, label), input, extra || null);
  const errLine = () => el('p', { class: 'auth-error', role: 'alert' });
  const keepBox = () => el('input', { type: 'checkbox', class: 'auth-check-input', checked: true });
  const busyBtn = async (btn, fn) => { btn.disabled = true; try { await fn(); } finally { btn.disabled = false; } };
  const fail = (box, msg) => { box.textContent = msg; card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake'); };

  const render = () => {
    card.innerHTML = '';
    if (st.view === 'pick') {
      const grid = el('div', { class: 'auth-tiles' });
      for (const p of Profiles.list) grid.append(el('button', { class: 'auth-tile', onclick: () => { st.view = 'signin'; st.profile = p; render(); } }, avatar(p, 'avatar-xl'), el('span', { class: 'auth-tile-name' }, p.username)));
      grid.append(el('button', { class: 'auth-tile auth-tile-add', onclick: () => { st.view = 'create'; render(); } }, el('span', { class: 'avatar avatar-xl avatar-add', html: icon('plus', 30) }), el('span', { class: 'auth-tile-name' }, 'Add profile')));
      card.append(...header('Who’s designing?', 'Pick your profile to see your designs and templates.'), grid);
      setTimeout(() => grid.querySelector('.auth-tile')?.focus(), 30);
      return;
    }
    if (st.view === 'signin') {
      const p = st.profile;
      const pw = el('input', { type: 'password', class: 'text-input auth-input', autocomplete: 'current-password', 'aria-label': 'Password', placeholder: 'Password' });
      const keep = keepBox();
      const err = errLine();
      const hintBox = el('p', { class: 'auth-hint', hidden: true });
      const go = el('button', { class: 'btn btn-primary auth-go', type: 'submit' }, 'Sign in');
      const form = el('form', { class: 'auth-form', onsubmit: (e) => { e.preventDefault(); busyBtn(go, async () => {
        if (!pw.value) { fail(err, 'Type your password.'); return; }
        const r = await Profiles.backend.signIn(p.id, pw.value, keep.checked);
        if (r.error) { fail(err, r.error); pw.select(); return; }
        await Profiles.activate(r.profile);
        toast(`Welcome back, ${r.profile.username}`, 'ok');
      }); } },
        el('div', { class: 'auth-who' }, avatar(p, 'avatar-xl'), el('strong', {}, p.username)),
        field('Password', pw), err,
        el('label', { class: 'auth-check' }, keep, el('span', {}, 'Keep me signed in on this computer')),
        go, hintBox,
        el('div', { class: 'auth-links' },
          el('button', { type: 'button', class: 'btn-link', onclick: () => { st.view = 'pick'; render(); } }, '← All profiles'),
          el('button', { type: 'button', class: 'btn-link', onclick: async () => {
            const h = await Profiles.backend.hint(p.id);
            hintBox.hidden = false;
            hintBox.textContent = h ? `Your hint: ${h}` : 'There’s no hint for this profile. Your designs are still safe on this computer.';
          } }, 'Forgot password?')));
      card.append(...header('Sign in', null), form);
      setTimeout(() => pw.focus(), 30);
      return;
    }
    // create
    const first = !Profiles.list.length;
    const user = el('input', { class: 'text-input auth-input', autocomplete: 'username', maxlength: 24, placeholder: 'e.g. Jordan', 'aria-label': 'Username' });
    const pw = el('input', { type: 'password', class: 'text-input auth-input', autocomplete: 'new-password', placeholder: 'At least 4 characters', 'aria-label': 'Password' });
    const pw2 = el('input', { type: 'password', class: 'text-input auth-input', autocomplete: 'new-password', placeholder: 'Type it again', 'aria-label': 'Confirm password' });
    const hint = el('input', { class: 'text-input auth-input', maxlength: 120, placeholder: 'Optional, shown if you forget', 'aria-label': 'Password hint' });
    const keep = keepBox();
    const err = errLine();
    const go = el('button', { class: 'btn btn-primary auth-go', type: 'submit' }, first ? 'Create my profile' : 'Create profile');
    const form = el('form', { class: 'auth-form', onsubmit: (e) => { e.preventDefault(); busyBtn(go, async () => {
      if (pw.value !== pw2.value) { fail(err, 'The two passwords don’t match.'); pw2.select(); return; }
      const r = await Profiles.backend.create({ username: user.value, password: pw.value, hint: hint.value, keep: keep.checked });
      if (r.error) { fail(err, r.error); return; }
      await Profiles.refresh();
      await Profiles.activate(r.profile);
      toast(first ? `Welcome to Oholio Design, ${r.profile.username}` : `Profile “${r.profile.username}” is ready`, 'ok', 4200);
    }); } },
      field('Username', user), field('Password', pw), field('Confirm password', pw2), field('Password hint', hint), err,
      el('label', { class: 'auth-check' }, keep, el('span', {}, 'Keep me signed in on this computer')),
      go,
      first ? null : el('div', { class: 'auth-links' }, el('button', { type: 'button', class: 'btn-link', onclick: () => { st.view = 'pick'; render(); } }, '← All profiles')));
    card.append(...header(first ? 'Welcome to Oholio Design' : 'Add a profile',
      first ? 'Create your profile to get started. Anything you’ve already made in Oholio Design will be in it.' : 'Each profile has its own designs, templates and brand kit on this computer.'), form);
    setTimeout(() => user.focus(), 30);
  };
  render();
};

/* ============ profile button + menu ============ */
UI.renderProfileButton = function () {
  const p = Profiles.current;
  const tb = $('#profileBtn');
  if (tb) {
    tb.innerHTML = '';
    if (p) { tb.append(avatar(p, 'avatar-sm')); tb.title = `Signed in as ${p.username}`; }
    // a dot on the picture when a new version is ready
    if (typeof Updates !== 'undefined' && Updates.found) { tb.append(el('span', { class: 'update-dot', 'aria-hidden': 'true' })); tb.title += ` · Oholio Design ${Updates.found.version} is available`; }
  }
  if (UI.homeOpen?.() && $('#homeRail')) UI.renderHomeRail();
};
UI.openProfileMenu = function (anchor) {
  const p = Profiles.current; if (!p) return;
  const r = anchor.getBoundingClientRect();
  const atLeft = r.left < innerWidth / 2;
  const native = isNative();
  const up = native && Updates.native() ? [
    '-',
    Updates.found ? { label: `Update to version ${Updates.found.version}`, badge: true, run: () => Updates.showCard() } : { label: 'Check for updates', run: () => Updates.check(true) },
    { heading: `Oholio Design ${Updates.version()}` },
  ] : [];
  showMenu(atLeft ? r.right + 8 : r.right - 230, atLeft ? r.bottom - 230 : r.bottom + 6, [
    { heading: `Signed in as ${p.username}` },
    ...(native && DesignStore.native() ? [{ label: 'Design storage…', run: () => UI.openStorage() }] : []),
    { label: 'Change password…', run: () => UI.openChangePassword() },
    { label: 'Switch profile', run: () => Profiles.signOut() },
    { label: 'Sign out', run: () => Profiles.signOut() },
    ...up,
    '-',
    { label: 'Delete profile…', danger: true, run: () => UI.openDeleteProfile() },
  ]);
};
UI.openChangePassword = function () {
  const cur = el('input', { type: 'password', class: 'text-input', autocomplete: 'current-password', 'aria-label': 'Current password' });
  const next = el('input', { type: 'password', class: 'text-input', autocomplete: 'new-password', 'aria-label': 'New password' });
  const next2 = el('input', { type: 'password', class: 'text-input', autocomplete: 'new-password', 'aria-label': 'Confirm new password' });
  const hint = el('input', { class: 'text-input', maxlength: 120, placeholder: 'Optional', 'aria-label': 'Password hint' });
  const err = el('p', { class: 'auth-error', role: 'alert' });
  const f = (l, i) => el('label', { class: 'ctl stack-field' }, el('span', { class: 'ctl-top' }, l), i);
  openModal({
    title: 'Change password',
    body: el('div', { class: 'stack-form' }, f('Current password', cur), f('New password', next), f('Confirm new password', next2), f('New password hint', hint), err),
    actions: [{ label: 'Cancel' }, { label: 'Change password', primary: true, onClick: async () => {
      if (next.value !== next2.value) { err.textContent = 'The new passwords don’t match.'; return false; }
      const r = await Profiles.backend.changePassword(cur.value, next.value, hint.value);
      if (r.error) { err.textContent = r.error; return false; }
      toast('Password changed', 'ok');
    } }],
  });
};
UI.openDeleteProfile = function () {
  const p = Profiles.current; if (!p) return;
  const pw = el('input', { type: 'password', class: 'text-input', autocomplete: 'current-password', 'aria-label': 'Password' });
  const err = el('p', { class: 'auth-error', role: 'alert' });
  openModal({
    title: `Delete “${p.username}”?`,
    body: el('div', { class: 'stack-form' },
      el('p', { class: 'modal-text' }, isNative() ? 'This profile is removed from this computer. Its designs folder and templates move to the Trash, so they can still be recovered from there.' : 'This profile and its designs are removed from this browser.'),
      el('label', { class: 'ctl stack-field' }, el('span', { class: 'ctl-top' }, 'Type your password to confirm'), pw), err),
    actions: [{ label: 'Cancel' }, { label: 'Delete profile', danger: true, onClick: async () => {
      if ((await Library.flush({ leaving: true, discard: true })) === false) return false;
      const r = await Profiles.backend.remove(pw.value);
      if (r.error) { err.textContent = r.error; return false; }
      Profiles.current = null;
      resetWorkspace();
      store.profile = null; store.inherit = false;
      await Profiles.refresh();
      setTimeout(() => { UI.showAuth(); toast(`Deleted “${p.username}”`, 'info'); }, 30);
    } }],
  });
};
