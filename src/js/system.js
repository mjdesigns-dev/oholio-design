/* Oholio Design — updates and design storage.
   Updates: each time the app opens it asks GitHub for a newer version. A notice appears at the bottom right,
   and Profile › Check for updates does the same any time. Update now downloads the new version, checks it,
   and the app reopens on it.
   Storage: where the designs folder is (iCloud Drive › Oholio Designs), and moving it. */
'use strict';

const Updates = {
  info: null, found: null, checking: false, hidden: null, installing: false, last: 0,
  native: () => isNative() && typeof window.oholiNative.update === 'function',
  async init() {
    if (!this.native()) return;
    try { this.info = await window.oholiNative.update({ op: 'info' }); } catch (_) { this.info = null; }
    window.oholiNative.onUpdateProgress?.((m) => this.progress(m));
    setTimeout(() => this.check(false), 3500);
    setInterval(() => this.check(false), 6 * 3600e3);
  },
  version() { return this.info?.version || ''; },
  async check(manual) {
    if (!this.native()) return null;
    if (this.checking) { if (manual) toast('Checking for updates…', 'info'); return null; }
    this.checking = true;
    if (manual) toast('Checking for updates…', 'info', 2000);
    let r;
    try { r = await window.oholiNative.update({ op: 'check' }); }
    catch (err) { r = { state: 'error', error: String(err.message || err) }; }
    this.checking = false; this.last = Date.now();
    if (r.state === 'available') {
      this.found = r;
      UI.renderProfileButton?.();
      if (manual || this.hidden !== r.version) this.showCard();
    } else if (manual) {
      if (r.state === 'error') toast(r.error, 'error', 6000);
      else if (r.dev) toast(`This copy runs from source (version ${r.version}), so it doesn’t update itself. The installed app does.`, 'info', 5600);
      else toast(`You’re up to date. Oholio Design ${r.version} is the newest version.`, 'ok', 4200);
    }
    return r;
  },
  why(r) {
    return {
      'not-installed': 'Oholio Design is running from the disk image or Downloads. Drag it into your Applications folder, open it from there, and updates install in one click.',
      permission: 'macOS won’t let Oholio Design replace itself in this folder, so download the new version and drag it into Applications.',
      dev: 'This copy runs from source, so it doesn’t replace itself. Download the new version instead.',
      'no-zip': 'This release doesn’t have a one-click update file, so download it instead.',
    }[r?.why] || '';
  },
  notesList(text, max = 4) {
    return String(text || '').split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•]|\d+\.)\s+/, '').replace(/\*\*|__|`/g, '').trim())
      .filter((l) => l && !/^#+\s/.test(l) && !/^download/i.test(l)).slice(0, max);
  },
  /* the notice at the bottom right */
  showCard() {
    const r = this.found;
    if (!r) return;
    $('#updateCard')?.remove();
    const notes = this.notesList(r.notes);
    const card = el('div', { class: 'update-card', id: 'updateCard', role: 'dialog', 'aria-label': 'Update available' });
    const close = el('button', { class: 'icon-btn update-x', title: 'Later', 'aria-label': 'Close', html: icon('close', 16), onclick: () => this.later() });
    const head = el('div', { class: 'update-head' }, el('span', { class: 'update-mark', html: logoImg('update-logo') }),
      el('div', { class: 'update-titles' }, el('b', {}, 'Update available'), el('span', {}, `Oholio Design ${r.version} · you have ${r.current || this.version()}`)), close);
    card.append(head);
    if (notes.length) card.append(el('ul', { class: 'update-notes' }, ...notes.map((n) => el('li', {}, n))));
    const why = r.canInstall ? '' : this.why(r);
    if (why) card.append(el('p', { class: 'update-why' }, why));
    const foot = el('div', { class: 'update-foot' },
      el('button', { class: 'btn btn-small', onclick: () => this.later() }, 'Later'),
      r.canInstall ? el('button', { class: 'btn btn-small btn-primary', onclick: () => this.install() }, 'Update now')
        : el('button', { class: 'btn btn-small btn-primary', onclick: () => { window.oholiNative.update({ op: 'page' }); this.later(); } }, 'Download'));
    card.append(foot);
    document.body.append(card);
    requestAnimationFrame(() => card.classList.add('in'));
  },
  later() {
    this.hidden = this.found?.version || null;
    const c = $('#updateCard');
    if (c) { c.classList.remove('in'); setTimeout(() => c.remove(), 250); }
  },
  async install() {
    if (this.installing) return;
    // save everything first (an unsaved template asks)
    if (App.editingTextId) commitTextEdit();
    if ((await Library.flush({ leaving: true })) === false) return;
    this.installing = true;
    const card = $('#updateCard') || (this.showCard(), $('#updateCard'));
    card.querySelector('.update-foot')?.remove();
    card.querySelector('.update-x')?.remove();
    card.querySelector('.update-notes')?.remove();
    const bar = el('div', { class: 'update-bar' }, el('i'));
    const label = el('p', { class: 'update-status' }, 'Starting the download…');
    card.append(bar, label);
    this.ui = { bar, label };
    const r = await window.oholiNative.update({ op: 'install' });
    if (!r.ok) {
      this.installing = false;
      this.ui = null;
      card.remove();
      if (r.why) { this.found.canInstall = false; this.found.why = r.why; this.showCard(); return; }
      toast(r.error || 'The update didn’t install.', 'error', 7000);
      this.showCard();
    }
  },
  progress(m) {
    const u = this.ui; if (!u) return;
    if (m.phase === 'download') {
      const pct = m.total ? Math.min(100, Math.round((m.got / m.total) * 100)) : 0;
      u.bar.firstChild.style.width = pct + '%';
      u.label.textContent = m.total ? `Downloading… ${pct}% (${mb(m.got)} of ${mb(m.total)})` : `Downloading… ${mb(m.got)}`;
    } else if (m.phase === 'install') { u.bar.firstChild.style.width = '100%'; u.bar.classList.add('busy'); u.label.textContent = 'Checking and installing…'; }
    else if (m.phase === 'restart') u.label.textContent = 'Done. Oholio Design is reopening on the new version…';
  },
};
const mb = (b) => (b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? Math.round(b / 1e6) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB');

/* ---------- where designs are kept ---------- */
const DesignStore = {
  native: () => isNative() && typeof window.oholiNative.storage === 'function',
  info: (size = false) => window.oholiNative.storage({ op: 'info', size }),
  async move(to) {
    busy(true, to === 'icloud' ? 'Moving your designs to iCloud Drive…' : 'Moving your designs…');
    let r;
    try {
      if ((await Library.flush({ leaving: false })) === false) return null;
      r = await window.oholiNative.storage({ op: 'move', to });
    } catch (err) { r = { ok: false, error: String(err.message || err) }; }
    finally { busy(false); }
    if (r?.canceled) return r;
    if (!r?.ok) { toast(r?.error || 'Your designs couldn’t be moved.', 'error', 7000); return r; }
    await Library.refresh?.();
    Uploads.reset(); Uploads.load();
    if (UI.homeOpen?.()) UI.renderHome();
    if (!r.same) toast(`Your designs are now in ${r.info.label}.`, 'ok', 5200);
    return r;
  },
};
function icloudHelp() {
  return el('div', { class: 'store-help' },
    el('b', {}, 'Free up space on this Mac'),
    el('p', {}, 'Keeping designs in iCloud Drive frees space only when macOS is allowed to keep older files in iCloud alone. To turn that on:'),
    el('ol', {},
      el('li', {}, 'Open the  menu at the top left of your screen and choose ', el('b', {}, 'System Settings'), '.'),
      el('li', {}, 'Click your name at the top of the sidebar, then ', el('b', {}, 'iCloud'), '.'),
      el('li', {}, 'Click ', el('b', {}, 'Drive'), ' (on some versions, ', el('b', {}, 'iCloud Drive › Options'), ').'),
      el('li', {}, 'Turn on ', el('b', {}, 'Optimize Mac Storage'), '.')),
    el('p', {}, 'To check it worked: in Finder, designs you haven’t opened in a while show a small cloud next to their name. They download by themselves when you open them.'));
}
UI.openStorage = async function () {
  if (!DesignStore.native()) { toast('Design storage is set in the Mac app.', 'info'); return; }
  let info;
  try { info = await DesignStore.info(false); } catch (err) { toast(String(err.message || err), 'error'); return; }
  const size = el('span', { class: 'store-size' }, 'Adding up…');
  const where = el('div', { class: 'store-where' },
    el('span', { class: 'store-ic', html: icon(info.inCloud ? 'cloud' : 'folder', 22) }),
    el('div', {}, el('b', {}, info.label), size));
  const body = el('div', { class: 'store-body' }, el('p', { class: 'modal-text' }, 'Your designs, templates and uploads are kept in:'), where,
    textButton('Show in Finder', () => window.oholiNative.storage({ op: 'reveal' }), 'btn-small', 'folder'));
  const opts = el('div', { class: 'store-opts' });
  if (!info.inCloud) {
    opts.append(el('button', { class: 'store-opt' + (info.icloud ? '' : ' off'), disabled: !info.icloud, onclick: async () => { closeModal(); const r = await DesignStore.move('icloud'); if (r?.ok) UI.openStorage(); } },
      el('span', { class: 'store-ic', html: icon('cloud', 20) }),
      el('div', {}, el('b', {}, 'Move to iCloud Drive'), el('span', {}, info.icloud ? `They’ll be in ${info.icloudTarget}, backed up and on your other devices.` : isMac ? 'iCloud Drive isn’t turned on for this Mac. Turn it on in System Settings › your name › iCloud › Drive, then come back here.' : 'iCloud Drive isn’t set up on this computer. Install iCloud for Windows from the Microsoft Store, sign in and turn on iCloud Drive, then come back here.'))));
  }
  opts.append(el('button', { class: 'store-opt', onclick: async () => { closeModal(); const r = await DesignStore.move('choose'); if (r?.ok) UI.openStorage(); } },
    el('span', { class: 'store-ic', html: icon('folder', 20) }),
    el('div', {}, el('b', {}, 'Choose another folder…'), el('span', {}, 'Everything moves there together, and Oholio Design keeps working from the new place.'))));
  body.append(el('h3', { class: 'store-h' }, 'Move them'), opts);
  // new designs: ask where each one is saved (a folder of your own; it still shows in Your designs)
  const ask = el('input', { type: 'checkbox', checked: store.get('askPlace', true), onchange: () => store.set('askPlace', ask.checked) });
  body.append(el('h3', { class: 'store-h' }, 'New designs'), el('label', { class: 'store-check' }, ask, el('span', {}, el('b', {}, 'Ask where to save each new design'), el('span', {}, 'Pick a folder on your Mac for each new design. Every design still shows in Your designs, wherever it’s saved. Turned off, new designs save in the folder above.'))));
  if (isMac && (info.inCloud || info.icloud)) body.append(icloudHelp());
  openModal({ title: 'Design storage', body, cls: 'modal-storage', actions: [{ label: 'Done', primary: true }] });
  DesignStore.info(true).then((i) => { size.textContent = `${i.count} design${i.count === 1 ? '' : 's'} · ${mb(i.bytes || 0)}`; }).catch(() => { size.textContent = ''; });
};
/* once per profile: offer to move an older library into iCloud Drive */
async function offerICloudMove() {
  if (!DesignStore.native() || store.get('icloudAsked', false)) return;
  let info;
  try { info = await DesignStore.info(false); } catch (_) { return; }
  if (info.inCloud || !info.icloud) return;
  store.set('icloudAsked', true);
  openModal({
    title: 'Keep your designs in iCloud Drive?',
    body: el('div', { class: 'stack-form' },
      el('p', { class: 'modal-text' }, `Oholio Design can move your designs, templates and uploads from ${info.label} to a folder called `, el('b', {}, 'Oholio Designs'), isMac ? ' in iCloud Drive. They’ll be backed up and on your other Apple devices, and macOS can free up space on this Mac by keeping older designs only in iCloud.' : ' in iCloud Drive. They’ll be backed up and on your other devices.'),
      el('p', { class: 'modal-text soft' }, 'You can change this any time from your profile picture › Design storage.')),
    actions: [{ label: 'Not now' }, { label: 'Move to iCloud Drive', primary: true, onClick: async () => { setTimeout(async () => { const r = await DesignStore.move('icloud'); if (r?.ok) UI.openStorage(); }, 30); } }],
  });
}
