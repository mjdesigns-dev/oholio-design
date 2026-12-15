/* Oholio Design — template catalog: categories (add, rename, delete), built-in and personal templates,
   the Create a Template flow, and template editing mode (Export becomes Save Template). */
'use strict';

/* ============ catalog data (per profile) ============
   cats: ordered categories. hidden: built-in templates the person deleted. moved/renamed: built-in overrides.
   Personal templates carry their own `cat`. */
const MINE = 'mine';
const defaultCatalog = () => ({ v: 2, cats: [{ id: MINE, name: 'My templates' }], hidden: [], moved: {}, renamed: {} });
const Catalog = {
  get data() {
    let c = Library.data.catalog;
    if (!c || !Array.isArray(c.cats)) { c = defaultCatalog(); Library.data.catalog = c; }
    c.hidden = c.hidden || []; c.moved = c.moved || {}; c.renamed = c.renamed || {};
    if (!c.cats.some((x) => x.id === MINE)) c.cats.unshift({ id: MINE, name: 'My templates' });
    // v0.11 retired the built-in templates: drop their categories unless the person saved their own templates there
    if ((c.v || 1) < 2) {
      const used = new Set(Library.templates().map((t) => t.cat));
      c.cats = c.cats.filter((x) => !x.builtin || used.has(x.id));
      for (const x of c.cats) delete x.builtin;
      c.hidden = []; c.moved = {}; c.renamed = {}; c.v = 2;
      Promise.resolve().then(() => this.save());
    }
    return c;
  },
  cats() { return this.data.cats; },
  has(id) { return this.data.cats.some((c) => c.id === id); },
  name(id) { return this.data.cats.find((c) => c.id === id)?.name || 'My templates'; },
  async save() {
    const c = this.data;
    try { await Library.backend.catalog(JSON.parse(JSON.stringify(c))); }
    catch (err) { console.error(err); toast('Couldn’t save your template categories: ' + (err?.message || err), 'error', 5000); }
  },
  builtinCat(t) { return this.data.moved[t.id] || t.cat; },
  userCat(t) { return t.cat && this.has(t.cat) ? t.cat : MINE; },
  /* every visible template as a uniform item */
  items() {
    const c = this.data;
    const mine = Library.templates().map((t) => ({ kind: 'user', id: t.id, t, name: t.name, cat: this.userCat(t), w: t.w, h: t.h }));
    const built = TEMPLATES.filter((t) => !c.hidden.includes(t.id) && this.has(this.builtinCat(t)))
      .map((t) => ({ kind: 'builtin', id: t.id, t, name: c.renamed[t.id] || t.name, cat: this.builtinCat(t), w: t.w, h: t.h }));
    return [...mine, ...built];
  },
  inCat(id) { return this.items().filter((it) => it.cat === id); },
  hiddenCount() { return this.data.hidden.length; },

  /* ---------- categories ---------- */
  nameTaken(name, except = null) { return this.data.cats.some((c) => c.id !== except && c.name.trim().toLowerCase() === name.trim().toLowerCase()); },
  async addCategory(name) {
    const c = { id: uid('c'), name: name.trim().slice(0, 40) };
    this.data.cats.push(c);
    await this.save();
    return c;
  },
  async renameCategory(id, name) { const c = this.data.cats.find((x) => x.id === id); if (!c) return; c.name = name.trim().slice(0, 40); await this.save(); },
  async deleteCategory(id) {
    if (id === MINE) return;
    const c = this.data;
    const mine = Library.templates().filter((t) => t.cat === id).map((t) => t.id);
    if (mine.length) await Library.backend.tpl('move', { ids: mine, cat: MINE });
    for (const t of TEMPLATES) if (this.builtinCat(t) === id && !c.hidden.includes(t.id)) c.hidden.push(t.id);
    for (const [k, v] of Object.entries(c.moved)) if (v === id) delete c.moved[k];
    c.cats = c.cats.filter((x) => x.id !== id);
    await this.save();
    await Library.refresh();
  },

  /* ---------- templates ---------- */
  async renameItem(it, name) {
    name = String(name || '').trim(); if (!name) return;
    if (it.kind === 'user') { await Library.renameTemplate(it.id, name); return; }
    if (name === it.t.name) delete this.data.renamed[it.id]; else this.data.renamed[it.id] = name.slice(0, 120);
    await this.save();
  },
  async moveItem(it, cat) {
    if (it.kind === 'user') { await Library.backend.tpl('move', { ids: [it.id], cat }); await Library.refresh(); return; }
    if (cat === it.t.cat) delete this.data.moved[it.id]; else this.data.moved[it.id] = cat;
    await this.save();
  },
  async deleteItem(it) {
    if (it.kind === 'user') { await Library.removeTemplate(it.id); return; }
    if (!this.data.hidden.includes(it.id)) this.data.hidden.push(it.id);
    await this.save();
  },
};
UI.home.tplCat = 'all';
UI.tplManage = false;
UI.refreshTemplateViews = function () {
  if (UI.homeOpen()) UI.renderHome();
  else if (UI.drawer === 'design' || UI.drawer === 'projects') UI.refreshDrawer();
};

/* ============ cards ============ */
function itemThumb(it, w, h, maxSide) {
  if (it.kind === 'builtin') return templateThumbAt(it.t, w, h, maxSide);
  return it.t.thumbUrl ? el('img', { class: 'tpl-img', src: it.t.thumbUrl, alt: '', draggable: 'false', loading: 'lazy' }) : el('span', { class: 'dc-noimg', html: logoImg('empty-mark') });
}
function itemSub(it, w, h) {
  const resized = w && (it.w !== w || it.h !== h);
  if (it.kind === 'user') return resized ? 'My template · resized to fit' : `My template · ${it.w} × ${it.h}${it.t.pages > 1 ? ` · ${it.t.pages} artboards` : ''}`;
  return resized ? `Adapted from ${Catalog.name(it.cat)}` : `${it.w} × ${it.h}`;
}
function catalogCard(it, { w = 0, h = 0, onPick, menu = true, maxSide = 320 } = {}) {
  const pick = onPick || ((x) => useItem(x));
  const card = el('div', { class: 'tpl-card utpl', 'data-tpl': it.id },
    el('button', { class: 'utpl-open', onclick: () => pick(it), title: `Use ${it.name}` },
      el('span', { class: 'tpl-frame' }, itemThumb(it, w, h, maxSide)),
      el('span', { class: 'tpl-name', title: it.name }, it.name),
      el('span', { class: 'tpl-size' }, itemSub(it, w, h))));
  if (menu) {
    const more = el('button', { class: 'utpl-more', title: 'More', 'aria-label': 'More actions for ' + it.name, html: icon('more', 18) });
    more.addEventListener('click', (e) => { e.stopPropagation(); const r = more.getBoundingClientRect(); UI.templateMenu(r.right - 190, r.bottom + 4, it); });
    card.addEventListener('contextmenu', (e) => { e.preventDefault(); UI.templateMenu(e.clientX, e.clientY, it); });
    card.append(more);
  }
  return card;
}
/* the "+ Create template" wireframe card that closes every template list */
function createTemplateCard(cat) {
  return el('div', { class: 'tpl-card create-card' },
    el('button', { class: 'utpl-open', onclick: () => UI.openCreateTemplate({ cat }), title: 'Create a template' },
      el('span', { class: 'tpl-frame create-frame', html: `<span class="cc-plus">${icon('plus', 26)}</span><b>Create template</b>` }),
      el('span', { class: 'tpl-name' }, 'Create template'),
      el('span', { class: 'tpl-size' }, 'Pick a size and a category')));
}
async function useItem(it, opts = {}) {
  if (it.kind === 'builtin') return openTemplate(it.t, { ...opts, name: opts.name || it.name, abName: opts.name || null });
  return openUserTemplate(it.t, opts);
}
UI.templateMenu = function (x, y, it) {
  const others = Catalog.cats().filter((c) => c.id !== it.cat);
  showMenu(x, y, [
    { label: 'Use template', run: () => useItem(it) },
    { label: 'Edit template', run: () => UI.editTemplate(it) },
    { label: 'Rename…', run: async () => { const n = await promptBox('Rename template', 'Template name', it.name); if (n) { await Catalog.renameItem(it, n); UI.refreshTemplateViews(); } } },
    '-',
    { heading: 'Move to category' },
    ...others.map((c) => ({ label: c.name, run: async () => { await Catalog.moveItem(it, c.id); UI.refreshTemplateViews(); toast(`Moved “${it.name}” to ${c.name}`); } })),
    '-',
    { label: 'Delete template', danger: true, run: async () => {
      const text = it.kind === 'user'
        ? `“${it.name}” will be removed from ${Catalog.name(it.cat)}. Designs you already made from it stay in Your designs.`
        : `“${it.name}” will be removed from ${Catalog.name(it.cat)}. Built-in templates can be brought back from the ⋯ next to the categories.`;
      if (await confirmBox('Delete template?', text, 'Delete', true)) { await Catalog.deleteItem(it); UI.refreshTemplateViews(); toast('Template deleted'); }
    } },
  ]);
};

/* Using a personal template starts a new design; the template itself never changes. */
async function openUserTemplate(t, { w, h, dpi, unit, name } = {}) {
  if ((await Library.flush({ leaving: true })) === false) return;
  let r;
  try { r = await Library.openTemplateText(t.id); }
  catch (err) { toast('Couldn’t open that template. ' + (err?.message || ''), 'error', 5200); return; }
  try {
    await IO.loadProject(r.project || JSON.parse(r.text), null, { name: name || t.name, abName: name || null, quiet: true });
    const ab = App.doc.artboards[0];
    if (w && h && (ab.w !== w || ab.h !== h)) {
      const m = buildResizedDesign(w, h, { scale: true, dpi, unit });
      newDocument({ name: name || t.name, artboards: m.artboards, layers: m.layers, groups: m.groups, tab: 'replace' });
      if (m.grid) App.doc.grid = m.grid;
    }
  } catch (err) { console.error(err); toast('That template couldn’t be read.', 'error', 5000); return; }
  UI.hideHome();
  setTool('move');
  fitView(App.doc.artboards.length > 1 ? 'all' : 'active');
  toast(`Started a new design from “${t.name}”. The template stays as it is.`, 'info', 4200);
}

/* ============ category chips: All · categories · (+) · (⋯) ============ */
function categoryChips({ current, onPick, manage = false, compact = false }) {
  const row = el('div', { class: 'tpl-chips' + (compact ? ' tpl-chips-sm' : '') + (manage && UI.tplManage ? ' managing' : '') });
  row.append(el('button', { class: 'tpl-chip' + (current === 'all' ? ' on' : ''), onclick: () => onPick('all') }, 'All'));
  for (const c of Catalog.cats()) {
    const chip = el('div', { class: 'tpl-chip-wrap' });
    chip.append(el('button', { class: 'tpl-chip' + (current === c.id ? ' on' : ''), onclick: () => onPick(c.id) }, c.name));
    if (manage) {
      const tools = el('span', { class: 'chip-tools' });
      const pen = el('button', { class: 'chip-tool', title: `Rename “${c.name}”`, 'aria-label': `Rename ${c.name}`, html: icon('pencil', 13) });
      pen.addEventListener('click', (e) => { e.stopPropagation(); UI.renameCategoryPop(pen, c); });
      tools.append(pen);
      if (c.id !== MINE) {
        const del = el('button', { class: 'chip-tool chip-tool-del', title: `Delete “${c.name}”`, 'aria-label': `Delete ${c.name}`, html: icon('minus', 13) });
        del.addEventListener('click', (e) => { e.stopPropagation(); UI.deleteCategoryPop(del, c); });
        tools.append(del);
      }
      chip.append(tools);
    }
    row.append(chip);
  }
  if (manage) {
    const add = el('button', { class: 'tpl-chip chip-icon chip-add', title: 'Add a category', 'aria-label': 'Add a category', html: icon('plus', 17) });
    add.addEventListener('click', () => UI.addCategoryPop(add));
    const dots = el('button', { class: 'tpl-chip chip-icon chip-manage' + (UI.tplManage ? ' on' : ''), title: UI.tplManage ? 'Done editing categories' : 'Rename or delete categories', 'aria-label': 'Edit categories', 'aria-pressed': String(UI.tplManage), html: UI.tplManage ? `<span>Done</span>` : icon('more', 18) });
    dots.addEventListener('click', () => { UI.tplManage = !UI.tplManage; closePopover(); UI.renderHome(); });
    row.append(add, dots);
  }
  return row;
}
/* small anchored boxes for category edits */
function popBox(anchor, title, body, actions, width = 260) {
  const box = el('div', { class: 'cat-pop' }, el('div', { class: 'cat-pop-title' }, title), body,
    el('div', { class: 'cat-pop-actions' }, ...actions));
  openPopover(anchor, box, { placement: 'below', width });
  return box;
}
function nameInputPop(anchor, { title, value = '', okLabel = 'Save', except = null, onSave }) {
  const inp = el('input', { class: 'text-input', value, maxlength: 40, 'aria-label': 'Category name', placeholder: 'Category name' });
  const err = el('p', { class: 'cat-pop-err' });
  const save = async () => {
    const v = inp.value.trim();
    if (!v) { err.textContent = 'Type a name.'; inp.focus(); return; }
    if (Catalog.nameTaken(v, except)) { err.textContent = 'You already have a category with that name.'; inp.select(); return; }
    closePopover();
    await onSave(v);
  };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } if (e.key === 'Escape') { e.preventDefault(); closePopover(); } });
  popBox(anchor, title, el('div', {}, inp, err), [
    el('button', { class: 'btn btn-small btn-primary', onclick: save }, okLabel),
    el('button', { class: 'btn btn-small', onclick: () => closePopover() }, 'Cancel'),
  ]);
  setTimeout(() => { inp.focus(); inp.select(); }, 30);
}
UI.addCategoryPop = function (anchor) {
  nameInputPop(anchor, { title: 'New category', okLabel: 'Save', onSave: async (name) => {
    const c = await Catalog.addCategory(name);
    UI.home.tplCat = c.id;
    UI.renderHome();
    toast(`Added “${c.name}”`, 'ok');
  } });
};
UI.renameCategoryPop = function (anchor, c) {
  nameInputPop(anchor, { title: 'Rename category', value: c.name, except: c.id, onSave: async (name) => { await Catalog.renameCategory(c.id, name); UI.renderHome(); } });
};
UI.deleteCategoryPop = function (anchor, c) {
  const n = Catalog.inCat(c.id);
  const mine = n.filter((x) => x.kind === 'user').length;
  const detail = !n.length ? `“${c.name}” is empty.` : `Your ${mine} template${mine === 1 ? '' : 's'} in “${c.name}” will move to My templates.`;
  popBox(anchor, 'Are you sure?', el('p', { class: 'cat-pop-text' }, detail), [
    el('button', { class: 'btn btn-small btn-danger', onclick: async () => {
      closePopover();
      await Catalog.deleteCategory(c.id);
      if (UI.home.tplCat === c.id) UI.home.tplCat = 'all';
      UI.renderHome();
      toast(`Deleted “${c.name}”`);
    } }, 'Yes'),
    el('button', { class: 'btn btn-small', onclick: () => closePopover() }, 'No'),
  ], 250);
};

/* ============ Templates tab (home) ============ */
function catGrid(items, cat, { w = 0, h = 0, compact = false } = {}) {
  const tall = items.length && items.filter((x) => x.h > x.w * 1.3).length > items.length / 2;
  const g = el('div', { class: compact ? 'tpl-grid' : 'home-templates' + (tall ? ' tall' : '') });
  for (const it of items) g.append(catalogCard(it, { w, h, maxSide: compact ? 220 : 320 }));
  g.append(createTemplateCard(cat));
  return g;
}
UI.renderTemplatesView = function (main) {
  if (UI.home.tplCat !== 'all' && !Catalog.has(UI.home.tplCat)) UI.home.tplCat = 'all';
  const bar = el('div', { class: 'tpl-bar' },
    categoryChips({ current: UI.home.tplCat, manage: true, onPick: (id) => { UI.home.tplCat = id; UI.renderHome(); } }),
    textButton('Create a template', () => UI.openCreateTemplate({ cat: UI.home.tplCat === 'all' ? MINE : UI.home.tplCat }), 'btn-primary create-tpl-btn', 'plus'));
  main.append(bar);
  if (UI.tplManage) {
    main.append(el('div', { class: 'manage-note' },
      el('span', { html: `${icon('pencil', 14)} Rename or ${icon('minus', 14)} delete a category from its chip. My templates can be renamed but not deleted.` })));
  }
  for (const c of Catalog.cats()) {
    if (UI.home.tplCat !== 'all' && UI.home.tplCat !== c.id) continue;
    const items = Catalog.inCat(c.id);
    main.append(el('div', { class: 'home-row-head' }, el('h2', { class: 'home-h' }, c.name), el('span', { class: 'tpl-size' }, `${items.length} template${items.length === 1 ? '' : 's'}`)), catGrid(items, c.id));
  }
};
UI.renderSearchResults = function (main) {
  const q = UI.home.query.trim().toLowerCase();
  const designs = Library.data.designs.filter((d) => d.name.toLowerCase().includes(q));
  const tpls = Catalog.items().filter((it) => (it.name + ' ' + Catalog.name(it.cat)).toLowerCase().includes(q));
  const sizes = PRESETS.filter((p) => (p.label + ' ' + (p.short || '')).toLowerCase().includes(q));
  if (sizes.length) { const r = el('div', { class: 'sz-track sz-wrap', role: 'list' }); sizes.forEach((p) => r.append(sizeItem(p))); main.append(el('h2', { class: 'home-h' }, 'Sizes'), r); }
  if (tpls.length) { const g = el('div', { class: 'home-templates' }); tpls.forEach((it) => g.append(catalogCard(it))); main.append(el('h2', { class: 'home-h' }, 'Templates'), g); }
  main.append(el('h2', { class: 'home-h' }, 'Your designs'), designGrid(designs, `No designs match “${UI.home.query.trim()}”.`));
};

/* ============ editor Design panel ============ */
UI.renderDrawerTemplates = function (body) {
  const cat = UI.drawerTplCat && (UI.drawerTplCat === 'all' || Catalog.has(UI.drawerTplCat)) ? UI.drawerTplCat : 'all';
  body.append(el('h3', { class: 'drawer-sub' }, 'Templates'),
    categoryChips({ current: cat, compact: true, onPick: (id) => { UI.drawerTplCat = id; UI.refreshDrawer(); } }),
    textButton('Create a template', () => UI.openCreateTemplate({ cat: cat === 'all' ? MINE : cat }), 'btn-small btn-block', 'plus'),
    el('p', { class: 'drawer-note' }, 'Opening a template starts a new design. Your current one stays saved in Your designs.'));
  for (const c of Catalog.cats()) {
    if (cat !== 'all' && cat !== c.id) continue;
    const items = Catalog.inCat(c.id);
    if (!items.length && cat === 'all') continue;
    body.append(el('h3', { class: 'drawer-sub drawer-sub-sm' }, c.name), catGrid(items, c.id, { compact: true }));
  }
};

/* ============ after picking a size: start from scratch, or from one of your templates for that size ============ */
/* templates made in this shape (same proportions: they open at the picked size without being rearranged) */
function templatesForSize(w, h) {
  const a = w / h;
  return Catalog.items().filter((it) => it.w && it.h && Math.abs(it.w / it.h - a) / a < 0.015);
}
UI.chooseStart = function (p) {
  const w = p.w, h = p.h;
  const fits = templatesForSize(w, h);
  // the design's name comes first: it names the design and its artboard
  const nameIn = el('input', { class: 'text-input start-name-in', type: 'text', maxlength: 80, placeholder: 'e.g. Easter Sunday post', 'aria-label': 'Design name', autocomplete: 'off', spellcheck: 'false' });
  const nameMsg = el('p', { class: 'start-name-msg', hidden: true }, 'Give your design a name first.');
  const named = () => {
    const n = nameIn.value.trim();
    if (n) return n;
    nameMsg.hidden = false; nameIn.classList.add('bad'); nameIn.focus();
    return null;
  };
  nameIn.addEventListener('input', () => { nameMsg.hidden = true; nameIn.classList.remove('bad'); });
  const scratchGo = () => { const n = named(); if (!n) return; closeModal(); UI.startBlank(w, h, n, p.dpi, true, p.unit); };
  nameIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); scratchGo(); } });
  const pick = (it) => { const n = named(); if (!n) return; closeModal(); useItem(it, { w, h, dpi: p.dpi, unit: p.unit, name: n }); };
  const nameRow = el('label', { class: 'start-name' }, el('span', { class: 'start-name-label' }, 'Design name'), nameIn, nameMsg);
  const body = el('div', { class: 'start-pick' });
  const options = () => {
    const scratch = el('button', { class: 'ct-opt start-opt', onclick: scratchGo },
      el('span', { class: 'ct-wf', html: WIREFRAMES.scratch }),
      el('b', { class: 'ct-name' }, 'Start from scratch'),
      el('span', { class: 'ct-desc' }, 'A blank page at this size, ready for your own design.'));
    const tpl = el('button', { class: 'ct-opt start-opt' + (fits.length ? '' : ' start-none'), disabled: fits.length ? null : true, onclick: () => templates('all') },
      el('span', { class: 'ct-wf', html: WIREFRAMES.template }),
      el('b', { class: 'ct-name' }, 'Start with a template'),
      el('span', { class: 'ct-desc' }, fits.length ? `Pick one of your ${fits.length === 1 ? 'templates' : `${fits.length} templates`} for this size. It opens as a new design.` : 'No templates available. Start from scratch.'));
    body.replaceChildren(el('p', { class: 'modal-text start-how' }, 'How do you want to start?'), el('div', { class: 'ct-options' }, scratch, tpl));
  };
  // your templates for this size, by category
  const templates = (cat) => {
    const cats = Catalog.cats().filter((c) => fits.some((it) => it.cat === c.id));
    if (cat !== 'all' && !cats.some((c) => c.id === cat)) cat = 'all';
    const chips = el('div', { class: 'tpl-chips tpl-chips-sm' });
    if (cats.length > 1) {
      chips.append(el('button', { class: 'tpl-chip' + (cat === 'all' ? ' on' : ''), onclick: () => templates('all') }, 'All'));
      for (const c of cats) chips.append(el('button', { class: 'tpl-chip' + (cat === c.id ? ' on' : ''), onclick: () => templates(c.id) }, `${c.name} · ${fits.filter((it) => it.cat === c.id).length}`));
    }
    const g = el('div', { class: 'tpl-grid tpl-grid-wide' });
    for (const it of fits.filter((x) => cat === 'all' || x.cat === cat)) g.append(catalogCard(it, { w, h, onPick: pick, menu: false }));
    body.replaceChildren(
      el('div', { class: 'start-tpl-head' }, textButton('Back', () => options(), 'btn-small btn-ghost', 'chevLeft'),
        el('p', { class: 'modal-text' }, 'Pick a template. It opens as a new design, and the template stays as it is.')),
      ...(cats.length > 1 ? [chips] : []), g);
  };
  options();
  openModal({ title: `${p.label} · ${w} × ${h}`, body: el('div', { class: 'start-wrap' }, nameRow, body), wide: true, cls: 'modal-start' });
  setTimeout(() => nameIn.focus(), 60);
};

const WIREFRAMES = {
  scratch: `<svg class="wf" viewBox="0 0 240 160" aria-hidden="true">
    <rect class="wf-board wf-dash" x="52" y="10" width="136" height="140" rx="10"/>
    <rect class="wf-bar wf-soft" x="70" y="28" width="62" height="9" rx="4.5"/>
    <rect class="wf-bar" x="70" y="43" width="40" height="6" rx="3"/>
    <circle class="wf-accent" cx="120" cy="92" r="21"/>
    <path class="wf-plus" d="M120 82v20M110 92h20"/>
    <rect class="wf-bar" x="70" y="128" width="100" height="6" rx="3"/>
    <path class="wf-cursor" d="M168 112l14 7-6 2-2 6z"/>
  </svg>`,
  template: `<svg class="wf" viewBox="0 0 240 160" aria-hidden="true">
    <defs><linearGradient id="wft" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0b8433"/><stop offset="1" stop-color="#c8fbd8"/></linearGradient></defs>
    <rect class="wf-board" x="24" y="22" width="66" height="96" rx="8" opacity=".55"/>
    <rect class="wf-board" x="150" y="22" width="66" height="96" rx="8" opacity=".55"/>
    <rect class="wf-board wf-pick" x="78" y="12" width="84" height="122" rx="10"/>
    <path d="M88 64v-18a32 32 0 0 1 64 0v18z" fill="url(#wft)"/>
    <rect class="wf-bar" x="92" y="76" width="56" height="9" rx="4.5"/>
    <rect class="wf-bar wf-soft" x="98" y="91" width="44" height="5" rx="2.5"/>
    <rect class="wf-accent" x="104" y="106" width="32" height="10" rx="5"/>
    <rect class="wf-bar" x="34" y="34" width="46" height="7" rx="3.5" opacity=".6"/>
    <rect class="wf-bar" x="160" y="34" width="46" height="7" rx="3.5" opacity=".6"/>
    <path class="wf-cursor" d="M150 116l14 7-6 2-2 6z"/>
  </svg>`,
};
function categorySelect(cat) {
  const sel = el('select', { class: 'select', 'aria-label': 'Category' });
  for (const c of Catalog.cats()) sel.append(el('option', { value: c.id }, c.name));
  sel.value = Catalog.has(cat) ? cat : MINE;
  return sel;
}
/* ============ Create a Template: a size and a category, then design it ============ */
UI.openCreateTemplate = function ({ cat = MINE } = {}) {
  const st = { size: null, custom: false, cat: Catalog.has(cat) ? cat : MINE };
  const NEW = '__new';
  // sizes: the presets, or a custom one
  const grid = el('div', { class: 'ct-sizes', role: 'radiogroup', 'aria-label': 'Size' });
  const size = sizeInput({ fresh: true, compact: true });
  const customBox = el('div', { class: 'ct-custom', hidden: true }, size.node);
  const go = textButton('Create template', () => create(), 'btn-primary');
  const paint = () => {
    for (const b of grid.querySelectorAll('.ct-size')) b.classList.toggle('on', st.custom ? b.dataset.id === 'custom' : !!st.size && b.dataset.id === st.size.id);
    customBox.hidden = !st.custom;
    go.disabled = !st.size && !st.custom;
  };
  for (const p of PRESETS) {
    grid.append(el('button', { class: 'cm-item ct-size', 'data-id': p.id, role: 'radio', onclick: () => { st.size = p; st.custom = false; paint(); } },
      el('span', { class: 'cm-ic', html: icon(p.icon || 'square', 18) }), el('span', { class: 'cm-name' }, p.label), el('span', { class: 'cm-size' }, p.note || `${p.w} × ${p.h}`)));
  }
  grid.append(el('button', { class: 'cm-item ct-size', 'data-id': 'custom', role: 'radio', onclick: () => { st.custom = true; st.size = null; paint(); setTimeout(() => size.focus(), 30); } },
    el('span', { class: 'cm-ic', html: icon('custom', 18) }), el('span', { class: 'cm-name' }, 'Custom size'), el('span', { class: 'cm-size' }, 'pixels, inches or feet')));
  // the category: one you have, or a new one
  const sel = el('select', { class: 'select', 'aria-label': 'Category' });
  const fillCats = () => {
    sel.replaceChildren();
    for (const c of Catalog.cats()) sel.append(el('option', { value: c.id }, c.name));
    sel.append(el('option', { value: NEW }, '+ New category…'));
    sel.value = st.cat;
  };
  fillCats();
  const newName = el('input', { type: 'text', class: 'text-input ct-newcat', placeholder: 'New category name', maxlength: 40, 'aria-label': 'New category name', hidden: true });
  const catMsg = el('p', { class: 'ct-cat-msg', hidden: true });
  sel.addEventListener('change', () => {
    st.cat = sel.value;
    newName.hidden = st.cat !== NEW; catMsg.hidden = true;
    if (st.cat === NEW) setTimeout(() => newName.focus(), 30);
  });
  newName.addEventListener('input', () => { catMsg.hidden = true; });
  newName.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); create(); } });
  const create = async () => {
    let w, h, dpi, label, unit;
    if (st.custom) {
      const r = size.read();
      if (!r) { toast('Enter a width and height.', 'info'); size.focus(); return; }
      ({ w, h, unit } = r); dpi = r.dpi || undefined; label = r.unit === 'px' ? undefined : r.label;
    } else if (st.size) ({ w, h, dpi, label } = st.size);
    else { toast('Pick a size first.', 'info'); return; }
    let catId = st.cat;
    if (catId === NEW) {
      const name = newName.value.trim();
      const bad = !name ? 'Give the new category a name.' : Catalog.nameTaken(name) ? 'You already have a category with that name. Pick it from the list instead.' : '';
      if (bad) { catMsg.textContent = bad; catMsg.hidden = false; newName.focus(); return; }
      go.disabled = true;
      catId = (await Catalog.addCategory(name)).id;
    }
    closeModal();
    UI.startTemplateBlank(w, h, { cat: catId, dpi, label, unit });
  };
  const body = el('div', { class: 'ct' },
    el('p', { class: 'modal-text' }, 'Pick a size and a category, then design your template.'),
    el('h3', { class: 'drawer-sub ct-h' }, 'Size'), grid, customBox,
    el('h3', { class: 'drawer-sub ct-h' }, 'Category'),
    el('div', { class: 'ct-catrow' }, sel, newName), catMsg,
    el('div', { class: 'ct-foot' }, textButton('Cancel', () => closeModal(), 'btn-small btn-ghost'), go));
  paint();
  openModal({ title: 'Create a template', body, wide: true, cls: 'modal-create' });
};

/* ============ template editing mode ============ */
function enterTemplateMode(te) {
  App.tplEdit = { id: null, builtin: null, cat: MINE, dirty: false, ...te };
  UI.hideHome();
  setTool('move');
  UI.refreshTemplateMode();
  UI.refreshDrawer?.();
}
UI.startTemplateBlank = async function (w, h, { cat = MINE, dpi, label, unit } = {}) {
  if ((await Library.flush({ leaving: true })) === false) return;
  newDocument({ width: w, height: h, background: '#ffffff', name: 'Untitled template', dpi, unit, place: false });
  enterTemplateMode({ cat });
  toast(`Designing a new template${label ? ` (${label})` : ''}. Press Save Template when it’s ready.`, 'info', 4600);
};
UI.editTemplate = async function (it) {
  if ((await Library.flush({ leaving: true })) === false) return;
  if (it.kind === 'builtin') {
    const { ab, layers } = buildTemplateAt(it.t);
    newDocument({ name: it.name, artboards: [ab], layers });
    enterTemplateMode({ builtin: it.id, cat: it.cat });
    toast(`Editing “${it.name}”. Saving keeps your version in its place.`, 'info', 4600);
    return;
  }
  let r;
  try { r = await Library.openTemplateText(it.id); }
  catch (err) { toast('Couldn’t open that template. ' + (err?.message || ''), 'error', 5200); return; }
  try { await IO.loadProject(r.project || JSON.parse(r.text), null, { name: it.name, quiet: true }); }
  catch (err) { console.error(err); toast('That template couldn’t be read.', 'error', 5000); return; }
  enterTemplateMode({ id: it.id, cat: it.cat });
  fitView(App.doc.artboards.length > 1 ? 'all' : 'active');
  toast(`Editing “${it.name}”. Press Save Template to keep your changes.`, 'info', 4200);
};
UI.refreshTemplateMode = function () {
  const te = App.tplEdit;
  const btn = $('#exportBtn');
  btn.classList.toggle('btn-save-tpl', !!te);
  btn.innerHTML = te ? icon('save', 16) + '<span>Save Template</span>' : '<span>Export</span>' + icon('arrowRight', 16);
  btn.title = te ? `Save this template (${MOD}S)` : 'Export';
  document.body.classList.toggle('tpl-mode', !!te);
  let badge = $('#tplBadge');
  if (te) {
    if (!badge) { badge = el('span', { class: 'tpl-badge', id: 'tplBadge' }); $('#docName').after(badge); }
    badge.textContent = te.dirty ? `Template · ${Catalog.name(te.cat)} · unsaved` : `Template · ${Catalog.name(te.cat)}`;
    badge.classList.toggle('dirty', !!te.dirty);
  } else badge?.remove();
  UI.refreshSaveState?.();
  if (typeof Tabs !== 'undefined') Tabs.render();   // the template's tab shows a dot while it has changes
};
UI.exportOrSave = function () { return App.tplEdit ? UI.saveTemplateNow() : UI.openExport(); };

/* name + category for a template that hasn't been saved yet */
function templateSaveDialog({ name, cat, note = '', okLabel = 'Save template' }) {
  return new Promise((res) => {
    let done = false;
    const finish = (v) => { done = true; res(v); };
    const inp = el('input', { class: 'text-input', value: name, maxlength: 120, 'aria-label': 'Template name' });
    const sel = categorySelect(cat);
    const submit = () => { const v = inp.value.trim(); finish(v ? { name: v, cat: sel.value } : null); };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); closeModal(); } });
    openModal({
      title: 'Save template',
      body: el('div', { class: 'stack-form' },
        el('label', { class: 'ctl stack-field' }, el('span', { class: 'ctl-top' }, 'Template name'), inp),
        el('label', { class: 'ctl stack-field' }, el('span', { class: 'ctl-top' }, 'Category'), sel),
        el('p', { class: 'modal-text tpl-save-note' }, note || 'Using a template later starts a new design, so the template itself never changes.')),
      actions: [{ label: 'Cancel', onClick: () => finish(null) }, { label: okLabel, primary: true, onClick: submit }],
      onClose: () => { if (!done) res(null); },
    });
    setTimeout(() => { inp.focus(); inp.select(); }, 40);
  });
}
function templateClashBox(name) {
  return new Promise((res) => {
    let done = false;
    const finish = (v) => { done = true; res(v); };
    openModal({
      title: 'Replace template?',
      body: el('p', { class: 'modal-text' }, `You already have a template called “${name}”. Replace it, or keep both?`),
      actions: [{ label: 'Cancel', onClick: () => finish(null) }, { label: 'Keep both', onClick: () => finish('keep') }, { label: 'Replace', primary: true, onClick: () => finish('replace') }],
      onClose: () => { if (!done) res(null); },
    });
  });
}
/* returns { name, replaceId } after resolving a clash with an existing personal template, or null */
async function resolveTemplateName(name, except = null) {
  const taken = (n) => Library.templates().find((t) => t.id !== except && t.name.trim().toLowerCase() === n.trim().toLowerCase());
  const clash = taken(name);
  if (!clash) return { name, replaceId: null };
  await nextFrame();
  const choice = await templateClashBox(clash.name);
  if (!choice) return null;
  await nextFrame();
  if (choice === 'replace') return { name, replaceId: clash.id };
  let i = 2; while (taken(`${name} ${i}`)) i++;
  return { name: `${name} ${i}`, replaceId: null };
}

/* Save Template (button, ⌘S, File menu) */
UI.saveTemplateNow = async function ({ asNew = false } = {}) {
  const te = App.tplEdit;
  if (!te || !App.doc) return false;
  if (App.editingTextId) commitTextEdit();
  if (App.crop) applyCrop();
  let name = String(App.doc.name || '').trim() || 'Untitled template', cat = te.cat, replaceId = asNew ? null : te.id;
  const replacingBuiltin = !asNew && !te.id && te.builtin;
  if (!replaceId) {
    const r = await templateSaveDialog({ name: asNew ? name + ' copy' : name, cat, note: replacingBuiltin ? `Your version takes the place of the built-in “${name}”. You can bring the original back from the ⋯ next to the categories.` : '' });
    if (!r) return false;
    await nextFrame();
    const n = await resolveTemplateName(r.name);
    if (!n) return false;
    name = n.name; cat = r.cat; replaceId = n.replaceId;
  } else if (!Catalog.has(cat)) cat = MINE;
  busy(true, 'Saving template…');
  try {
    const t = await Library.saveTemplate({ name, replaceId, cat });
    if (replacingBuiltin && !Catalog.data.hidden.includes(te.builtin)) { Catalog.data.hidden.push(te.builtin); await Catalog.save(); }
    Object.assign(te, { id: t.id, builtin: null, cat: t.cat || cat, dirty: false });
    App.doc.name = t.name;
    UI.refreshDocInfo();
    UI.refreshTemplateMode();
    if (UI.drawer === 'design') UI.refreshDrawer();
    toast(`Saved “${t.name}” to ${Catalog.name(te.cat)}`, 'ok');
    return true;
  } catch (err) {
    console.error(err);
    toast('Couldn’t save the template: ' + (err?.message || err), 'error', 6000);
    return false;
  } finally { busy(false); }
};

/* Leaving an edited template asks first. Returns false to stay. */
UI.guardTemplateLeave = function (why = 'leave') {
  const te = App.tplEdit;
  if (!te || !te.dirty) return Promise.resolve(true);
  return new Promise((res) => {
    let done = false;
    const finish = (v) => { done = true; res(v); };
    openModal({
      title: `Save changes to “${App.doc?.name || 'this template'}”?`,
      body: el('p', { class: 'modal-text' }, why === 'close' ? 'This template has changes that haven’t been saved. Save them before Oholio Design closes?' : 'This template has changes that haven’t been saved.'),
      actions: [
        { label: 'Don’t save', danger: true, onClick: () => finish('discard') },
        { label: 'Cancel', onClick: () => finish(null) },
        { label: 'Save Template', primary: true, onClick: () => finish('save') },
      ],
      onClose: () => { if (!done) res(null); },
    });
  }).then(async (choice) => {
    if (!choice) return false;
    if (choice === 'discard') { te.dirty = false; return true; }
    await nextFrame();
    return UI.saveTemplateNow();
  });
};

/* Save a design (the open one, or one in the library) as a template */
UI.saveAsTemplate = async function (designId = null) {
  const d = designId ? Library.data.designs.find((x) => x.id === designId) : null;
  if (designId && !d) return;
  if (!designId) {
    if (!App.doc) return;
    if (App.tplEdit) return UI.saveTemplateNow({ asNew: true });
    if (App.editingTextId) commitTextEdit();
    if (App.crop) applyCrop();
  }
  const r = await templateSaveDialog({ name: d ? d.name : App.doc.name, cat: MINE, note: `Using it later starts a new design, so the template never changes. ${d ? 'The design stays where it is.' : 'This design stays as it is too.'}` });
  if (!r) return;
  await nextFrame();
  const n = await resolveTemplateName(r.name);
  if (!n) return;
  busy(true, 'Saving template…');
  try {
    const t = d ? await Library.templateFromDesign(d.id, { name: n.name, replaceId: n.replaceId, cat: r.cat }) : await Library.saveTemplate({ name: n.name, replaceId: n.replaceId, cat: r.cat });
    toast(`Saved “${t.name}” to ${Catalog.name(r.cat)}`, 'ok');
    UI.refreshTemplateViews();
  } catch (err) {
    console.error(err);
    toast('Couldn’t save the template: ' + (err?.message || err), 'error', 6000);
  } finally { busy(false); }
};
