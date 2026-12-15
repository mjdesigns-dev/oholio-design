/* Oholio Design — open designs as tabs: several designs open at once, one shown at a time.
   The shown design's state lives where it always has (App, History, Library); each other open design keeps
   its own copy in its tab until it's shown again. Every design is saved before it's put away. */
'use strict';

/* what belongs to one open design */
const TAB_FIELDS = ['doc', 'layers', 'groups', 'sel', 'editingTextId', 'crop', 'pen', 'curve', 'direct', 'marquee', 'hoverId', 'artboardSelected',
  'dirty', 'filePath', 'libId', 'libName', 'libFolder', 'savePath', 'placeAsk', 'placeHint', 'tplEdit'];

const Tabs = {
  list: [],          // { id, s: its state while it's put away (null for the one shown), thumb }
  active: null,
  busy: null,        // a switch or close in progress
  _sig: '',

  cur() { return this.list.find((t) => t.id === this.active) || null; },
  get(id) { return this.list.find((t) => t.id === id) || null; },
  /* a tab's state: App for the one shown, its own copy for the others */
  stateOf(t) { return t.id === this.active ? App : t.s; },
  nameOf(t) { return this.stateOf(t)?.doc?.name || 'Untitled design'; },
  /* the open tab with this design in it (from Your designs, or a file) */
  find({ libId = null, path = null } = {}) {
    return this.list.find((t) => {
      const s = this.stateOf(t);
      return !!s?.doc && ((libId && s.libId === libId) || (path && s.filePath === path));
    }) || null;
  },
  /* calls fn on each put-away design that's this design in Your designs */
  eachParked(libId, fn) {
    if (!libId) return;
    for (const t of this.list) if (t.id !== this.active && t.s?.libId === libId) fn(t.s, t);
    this._sig = '';
  },

  capture() {
    const s = {};
    for (const k of TAB_FIELDS) s[k] = App[k];
    s.view = { zoom: App.view.zoom, panX: App.view.panX, panY: App.view.panY };
    s.hist = { stack: History.stack, index: History.index };
    s.seq = Library.seq; s.savedSeq = Library.savedSeq;
    return s;
  },
  restore(s) {
    for (const k of TAB_FIELDS) App[k] = s[k];
    App.marquee = null; App.hoverId = null;
    App.view.zoom = s.view.zoom; App.view.panX = s.view.panX; App.view.panY = s.view.panY;
    History.stack = s.hist.stack; History.index = s.hist.index;
    clearTimeout(Library.timer);
    Library.seq = s.seq; Library.savedSeq = s.savedSeq;
  },
  /* finish whatever's half done in the shown design (typing, a crop, a path being drawn) */
  settle() {
    if (!App.doc) return;
    if (App.editingTextId) commitTextEdit();
    if (App.pen) { if (App.pen.pencil) App.pen = null; else finishPen(); }
    if (App.curve) finishCurve();
    if (App.crop) applyCrop();
    closeContextMenu?.();
  },
  /* the shown design after a switch */
  shown(s) {
    if (isNative()) window.oholiNative.setDirty?.(!!App.dirty);
    $('#textEditor').hidden = true;
    UI.refreshTemplateMode?.();
    UI.refreshAll?.();
    UI.hideHome();
    // changes it had that weren't saved yet (rare: it was put away mid-save) save now
    if (s.seq !== s.savedSeq) Library.changed();
    if (!this.cur()?.thumb) this.touch();
    requestRender();
  },

  /* a design is about to be opened or started (newDocument): the one shown now keeps its tab, and the new one gets
     a tab of its own. replace: the new design takes the shown one's place (a template resized as it opens). */
  willOpen({ replace = false } = {}) {
    let cur = this.cur();
    if (App.doc && !cur) {   // never happens, but a design is never lost: it gets a tab first
      cur = { id: uid('tab'), s: null, thumb: null };
      this.list.push(cur); this.active = cur.id;
    }
    if (cur && App.doc && !replace) {
      this.snapThumb(cur);
      cur.s = this.capture();
      cur = null;
    }
    if (!cur) {
      const t = { id: uid('tab'), s: null, thumb: null };
      this.list.push(t);
      this.active = t.id;
    } else cur.thumb = null;
    this._sig = '';
    clearTimeout(this.thumbTimer);
  },

  /* show another open design */
  async activate(id) {
    const t = this.get(id);
    if (!t) return false;
    if (this.busy) await this.busy;
    if (id === this.active) { if (App.doc) UI.hideHome(); return true; }
    const job = (async () => {
      if (App.doc) {
        this.settle();
        if (Library.placing) await Library.placing;   // a new design's save box is open
        await Library.flush();
        const cur = this.cur();
        if (cur) { this.snapThumb(cur); cur.s = this.capture(); }
      }
      const s = t.s;
      t.s = null;
      this.active = id;
      this.restore(s);
      this._sig = '';
      this.shown(s);
      return true;
    })();
    this.busy = job;
    try { return await job; } finally { if (this.busy === job) this.busy = null; }
  },
  /* the design in Your designs (or a file) is open already: show its tab. True when it was. */
  async showOpen(q) {
    const t = this.find(q);
    if (!t) return false;
    await this.activate(t.id);
    UI.hideHome();
    return true;
  },
  cycle(step = 1) {
    if (this.list.length < 2) return;
    const i = this.list.findIndex((t) => t.id === this.active);
    const n = this.list.length;
    this.activate(this.list[((i < 0 ? 0 : i) + step + n) % n].id);
  },

  /* close a tab: its design is saved first (an edited template asks). The tab to its right is shown next, else the
     one to its left; with none left, Home. Returns false when it stays open. */
  async close(id = this.active) {
    if (this.busy) await this.busy;
    const t = this.get(id);
    if (!t) return false;
    if (id !== this.active) {
      const s = t.s;
      // put away with changes still to save, or a template with changes: shown first, so it can save (or ask)
      if (s.tplEdit?.dirty || s.seq !== s.savedSeq) { await this.activate(id); return this.close(id); }
      this.list.splice(this.list.indexOf(t), 1);
      this._sig = '';
      this.render();
      return true;
    }
    const job = (async () => {
      this.settle();
      if (App.tplEdit?.dirty && !(await UI.guardTemplateLeave())) return false;
      if (Library.placing) await Library.placing;
      await Library.flush();
      // it couldn't be saved (a full disk, say): closing would lose the latest changes, so ask
      if (Library.pending() && !(await confirmBox(`Close “${App.doc.name}” without saving?`, 'Its latest changes couldn’t be saved, so closing it now would lose them. Cancel keeps it open; try File › Save a Copy as File… to keep a copy.', 'Close anyway', true))) return false;
      const i = this.list.indexOf(t);
      this.list.splice(i, 1);
      const next = this.list[i] || this.list[i - 1] || null;
      this._sig = '';
      if (next) {
        const s = next.s;
        next.s = null;
        this.active = next.id;
        this.restore(s);
        this.shown(s);
      } else {
        this.active = null;
        this.clear();
        UI.showHome('home');
      }
      return true;
    })();
    this.busy = job;
    try { return await job; } finally { if (this.busy === job) this.busy = null; }
  },
  async closeOthers(id) {
    for (const t of this.list.slice()) {
      if (t.id === id || !this.get(t.id)) continue;
      if (!(await this.close(t.id))) return;
    }
    await this.activate(id);
  },
  /* nothing open: the editor is empty (Home shows) */
  clear() {
    Object.assign(App, { doc: null, layers: [], groups: {}, sel: [], editingTextId: null, crop: null, pen: null, curve: null, direct: { id: null, nodes: [] },
      marquee: null, hoverId: null, artboardSelected: false, dirty: false, filePath: null, libId: null, libName: null, libFolder: null,
      savePath: null, placeAsk: false, placeHint: null, tplEdit: null });
    History.stack = []; History.index = -1;
    clearTimeout(Library.timer);
    Library.seq = Library.savedSeq = 0;
    $('#textEditor').hidden = true;
    document.body.classList.remove('tpl-mode');
    $('#tplBadge')?.remove();
    document.title = 'Oholio Design';
    if (isNative()) window.oholiNative.setDirty?.(false);
    this.render();
    requestRender();
  },
  /* signed out: every tab goes (their designs were saved first) */
  reset() {
    clearTimeout(this.thumbTimer);
    this.list = []; this.active = null; this._sig = '';
    this.render();
  },

  /* leaving every design (closing the window, switching profile, installing an update): each template with changes
     is shown and asks first. False means stay. */
  dirtyTemplates() { return this.list.filter((t) => this.stateOf(t)?.tplEdit?.dirty); },
  async askTemplates(why = 'leave') {
    if (App.editingTextId) commitTextEdit();
    for (const t of this.dirtyTemplates()) {
      if (!this.get(t.id)) continue;
      if (t.id !== this.active) await this.activate(t.id);
      if (!(await UI.guardTemplateLeave(why))) return false;
    }
    return true;
  },
  /* everything saved: the shown design, and any put away before its last changes were saved */
  async flushAll() {
    if (this.busy) await this.busy;
    this.settle();
    for (const t of this.list.slice()) if (t.id !== this.active && t.s && t.s.seq !== t.s.savedSeq) await this.activate(t.id);
    await Library.flush();
    return true;
  },
  async leaveAll({ why = 'leave', discard = false } = {}) {
    if (!discard && !(await this.askTemplates(why))) return false;
    if (discard) for (const t of this.list) { const s = this.stateOf(t); if (s?.tplEdit) s.tplEdit.dirty = false; }
    return this.flushAll();
  },

  /* ---------- thumbnails ---------- */
  snapThumb(t = this.cur()) {
    if (!t || t.id !== this.active || !App.doc?.artboards?.length) return;
    try {
      const r = renderToCanvas(1, { abId: App.doc.artboards[0].id, maxSide: 112 });
      const n = 48, c = newCanvas(n, n), x = c.getContext('2d');
      x.fillStyle = '#ffffff'; x.fillRect(0, 0, n, n);
      const k = Math.max(n / r.width, n / r.height), w = r.width * k, h = r.height * k;
      x.drawImage(r, (n - w) / 2, (n - h) / 2, w, h);
      t.thumb = c.toDataURL('image/png');
      t.thumbV = (t.thumbV || 0) + 1;
      this._sig = '';
    } catch (err) { console.error(err); }
  },
  /* the shown design changed: its tab's picture follows a moment later */
  touch() {
    clearTimeout(this.thumbTimer);
    this.thumbTimer = setTimeout(() => { if (!App.doc || $('#docTabs')?.hidden) return; this.snapThumb(); this.render(); }, 1200);
  },

  /* ---------- the row of tabs ---------- */
  build() {
    const row = $('#docTabs');
    if (!row || row.dataset.built) return;
    row.dataset.built = '1';
    row.append(
      el('button', { class: 'dt-home', title: 'Home: all your designs', 'aria-label': 'Home', html: icon('home', 18), onclick: () => UI.showHome() }),
      el('div', { class: 'dt-list', role: 'tablist', 'aria-label': 'Open designs' }),
      el('button', { class: 'dt-new', title: 'New design or open another', 'aria-label': 'New design or open another', 'data-menu': '', html: icon('plus', 18), onclick: (e) => this.plusMenu(e.currentTarget) }),
    );
  },
  render() {
    const row = $('#docTabs');
    if (!row) return;
    this.build();
    const show = this.list.length > 0;
    $('#app')?.classList.toggle('has-tabs', show);
    row.hidden = !show;
    if (!show) { this._sig = ''; return; }
    if (this.renaming || this.dragging) return;
    const items = this.list.map((t) => {
      const s = this.stateOf(t);
      return { t, name: this.nameOf(t), tpl: !!s?.tplEdit, dirty: !!s?.tplEdit?.dirty, on: t.id === this.active };
    });
    const sig = JSON.stringify(items.map((i) => [i.t.id, i.name, i.tpl, i.dirty, i.on, i.t.thumbV || 0]));
    if (sig === this._sig) return;
    this._sig = sig;
    const list = row.querySelector('.dt-list');
    list.innerHTML = '';
    for (const it of items) list.append(this.tabEl(it));
    list.querySelector('.dt-tab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (!this.cur()?.thumb && App.doc) this.touch();
  },
  tabEl({ t, name, tpl, dirty, on }) {
    const x = el('button', { class: 'dt-x', title: `Close (${MOD}W)`, 'aria-label': `Close ${name}`, html: icon('close', 14) });
    x.addEventListener('pointerdown', (e) => e.stopPropagation());
    x.addEventListener('click', (e) => { e.stopPropagation(); this.close(t.id); });
    const tab = el('div', { class: 'dt-tab' + (on ? ' on' : '') + (dirty ? ' dirty' : ''), role: 'tab', 'aria-selected': String(on), tabindex: on ? '0' : '-1', title: tpl ? `${name} (template)` : name, 'data-id': t.id },
      t.thumb ? el('img', { class: 'dt-thumb', src: t.thumb, alt: '', draggable: 'false' }) : el('span', { class: 'dt-thumb' }),
      el('span', { class: 'dt-name' }, name),
      tpl ? el('span', { class: 'dt-tag' }, 'Template') : null,
      x);
    tab.addEventListener('pointerdown', (e) => this.press(e, t.id));
    tab.addEventListener('auxclick', (e) => { if (e.button === 1) { e.preventDefault(); this.close(t.id); } });
    tab.addEventListener('dblclick', (e) => { if (!e.target.closest('.dt-x')) this.rename(t.id); });
    tab.addEventListener('contextmenu', (e) => { e.preventDefault(); this.menu(e.clientX, e.clientY, t.id); });
    tab.addEventListener('keydown', (e) => { if (e.target === tab && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); this.activate(t.id); } });
    return tab;
  },
  /* click shows a tab; dragging it sideways moves it */
  press(e, id) {
    if (e.button !== 0 || e.target.closest('.dt-rename')) return;
    const tab = e.currentTarget, list = tab.parentElement, x0 = e.clientX;
    let moved = false;
    const move = (ev) => {
      if (!moved) { if (Math.abs(ev.clientX - x0) < 6) return; moved = true; this.dragging = true; tab.classList.add('dragging'); }
      const others = [...list.children].filter((n) => n !== tab);
      const before = others.find((n) => { const r = n.getBoundingClientRect(); return ev.clientX < r.left + r.width / 2; }) || null;
      if (before !== tab.nextElementSibling) {
        list.insertBefore(tab, before);
        this.list = [...list.children].map((n) => this.get(n.dataset.id)).filter(Boolean);
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      tab.classList.remove('dragging');
      if (moved) { this.dragging = false; this._sig = ''; this.render(); }
      else this.activate(id);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  },
  async rename(id) {
    if (!(await this.activate(id)) || !App.doc) return;
    const tab = document.querySelector(`#docTabs .dt-tab[data-id="${id}"]`);
    const nameEl = tab?.querySelector('.dt-name');
    if (!nameEl) return;
    const inp = el('input', { class: 'dt-rename', value: App.doc.name, spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Design name' });
    this.renaming = true;
    nameEl.replaceWith(inp);
    inp.focus(); inp.select();
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      this.renaming = false;
      const v = inp.value.trim();
      this._sig = '';
      if (save && v && App.doc && v !== App.doc.name) UI.renameDesign(v);
      else this.render();
    };
    inp.addEventListener('pointerdown', (e) => e.stopPropagation());
    inp.addEventListener('dblclick', (e) => e.stopPropagation());
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    inp.addEventListener('blur', () => finish(true));
  },
  menu(x, y, id) {
    const s = this.stateOf(this.get(id));
    const native = Library.backend?.kind === 'native';
    showMenu(x, y, [
      { label: 'Rename…', run: () => this.rename(id) },
      native && s?.libId && Library.entry(s.libId) && !Library.entry(s.libId).missing ? { label: 'Show in Finder', run: () => Library.backend.reveal(s.libId) } : null,
      '-',
      { label: 'Close', key: MOD + 'W', run: () => this.close(id) },
      { label: 'Close other tabs', disabled: this.list.length < 2, run: () => this.closeOthers(id) },
    ]);
  },
  plusMenu(btn) {
    const r = btn.getBoundingClientRect();
    const open = new Set(this.list.map((t) => this.stateOf(t)?.libId).filter(Boolean));
    const recent = Library.recent(14).filter((d) => !open.has(d.id) && !d.missing).slice(0, 5);
    btn.classList.add('open');
    showMenu(r.left - 4, r.bottom + 6, [
      { label: 'New design…', icon: 'plus', key: MOD + 'N', run: () => UI.showHome('home') },
      { label: 'Open a file…', icon: 'folder', key: MOD + 'O', run: () => IO.openDialog() },
      recent.length ? '-' : null,
      recent.length ? { heading: 'Recent designs' } : null,
      ...recent.map((d) => ({ label: d.name, thumb: d.thumbUrl || '', run: () => Library.openDesign(d.id) })),
    ]);
    const m = $('#ctxMenu');
    const off = () => { if (m.hidden) { btn.classList.remove('open'); obs.disconnect(); } };
    const obs = new MutationObserver(off);
    obs.observe(m, { attributes: true, attributeFilter: ['hidden'] });
  },
};

/* Home: each open design, to go back to it */
UI.homeBack = function () {
  if (!App.doc) return null;
  if (Tabs.list.length <= 1) {
    return textButton('Back to “' + (App.doc.name.length > 24 ? App.doc.name.slice(0, 24) + '…' : App.doc.name) + '”', () => UI.hideHome(), 'btn-small home-back', 'arrowRight');
  }
  const box = el('div', { class: 'home-tabs', role: 'group', 'aria-label': 'Open designs' }, el('span', { class: 'home-tabs-label' }, 'Open'));
  for (const t of Tabs.list) {
    const name = Tabs.nameOf(t);
    box.append(el('button', { class: 'home-tab' + (t.id === Tabs.active ? ' on' : ''), title: `Back to “${name}”`, onclick: () => Tabs.activate(t.id) },
      t.thumb ? el('img', { src: t.thumb, alt: '' }) : el('i', { class: 'ht-blank' }), el('span', {}, name)));
  }
  return box;
};
