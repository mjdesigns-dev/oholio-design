/* Oholio Design — boot */
'use strict';

function fontsStylesheetHref() {
  // The desktop build ships its fonts; the single-file web preview pulls the same families from Google Fonts.
  if (isNative() || document.querySelector('meta[name="oholi-build"][content="desktop"]')) return 'fonts/fonts.css';
  const fam = BUNDLED_FONTS.map((f) => {
    const name = f.name.replace(/ /g, '+');
    return f.weights.length > 1 || f.weights[0] !== 400 ? `family=${name}:wght@${f.weights.join(';')}` : `family=${name}`;
  });
  return 'https://fonts.googleapis.com/css2?' + fam.join('&') + '&display=swap';
}

async function flushAndClose() {
  if (App.editingTextId) commitTextEdit();
  // an unsaved template (in any tab) asks first; Cancel keeps the window open
  if (Tabs.dirtyTemplates().length) {
    window.oholiNative?.closeHold?.();
    const ok = await Tabs.askTemplates('close');
    if (!ok) { window.oholiNative?.closeCancel?.(); return; }
  }
  try {
    const flush = Tabs.flushAll().then(() => true, () => true);
    const done = await Promise.race([flush, new Promise((r) => setTimeout(() => r(false), 5000))]);
    // a big design can take longer than that to write: keep the window until it's saved (up to 2 minutes)
    if (!done && Library.saving) {
      window.oholiNative?.closeHold?.();
      busy(true, 'Saving your design…');
      await Promise.race([flush, new Promise((r) => setTimeout(r, 120000))]);
    }
  } finally { window.oholiNative?.closeOk?.(); }
}
function runCommand(cmd) {
  const typing = isTypingTarget(document.activeElement);
  switch (cmd) {
    case 'new': return UI.showHome('home');
    case 'library': return UI.showHome('all');
    case 'closeTab': return Tabs.list.length ? Tabs.close() : null;
    case 'nextTab': return Tabs.cycle(1);
    case 'prevTab': return Tabs.cycle(-1);
    case 'open': return IO.openDialog();
    case 'save': return IO.saveProject();
    case 'saveAs': return IO.saveCopyAs();
    case 'moveTo':
      if (!App.doc) return;
      if (App.libId) return Library.relocate(App.libId);
      App.placeAsk = true; return Library.askPlace();
    case 'saveTemplate': return App.tplEdit ? UI.saveTemplateNow() : UI.saveAsTemplate();
    case 'signOut': return Profiles.signOut();
    case 'flushAndClose': return flushAndClose();
    case 'export': return UI.openExport();
    case 'exportPdf': return UI.openExport(false, 'pdf');
    case 'exportSvg': return UI.openExport(false, 'svg');
    case 'exportAi': return UI.openExport(false, 'ai');
    case 'toggleRulers': return toggleViewAid('rulers');
    case 'toggleGrid': return toggleViewAid('grid');
    case 'toggleGuides': return toggleViewAid('guides');
    case 'toggleSnapGrid': return toggleViewAid('snapGrid');
    case 'addGuide': return UI.openAddGuide();
    case 'clip': return Actions.clip();
    case 'releaseClip': return Actions.releaseClip();
    case 'simplify': return openSimplify();
    case 'reframe': return UI.openReframe();
    case 'addArtboard': return App.doc && addArtboard();
    case 'undo': return typing ? document.execCommand('undo') : undo();
    case 'redo': return typing ? document.execCommand('redo') : redo();
    case 'duplicate': return typing ? null : Actions.duplicate();
    case 'selectAll': return typing ? document.execCommand('selectAll') : Actions.selectAll();
    case 'group': return Actions.group();
    case 'ungroup': return Actions.ungroup();
    case 'zoomIn': return zoomStep(1);
    case 'zoomOut': return zoomStep(-1);
    case 'fit': return fitView('active');
    case 'fitAll': return fitView('all');
    case 'actual': return zoomAt(1);
    case 'shortcuts': return UI.openShortcuts();
    case 'checkUpdates': return Updates.check(true);
    case 'storage': return Profiles.current ? UI.openStorage() : toast('Sign in first.', 'info');
    case 'forward': return Actions.arrange('forward');
    case 'backward': return Actions.arrange('backward');
    case 'front': return Actions.arrange('front');
    case 'back': return Actions.arrange('back');
  }
}

async function boot() {
  const link = el('link', { rel: 'stylesheet', href: fontsStylesheetHref() });
  const sheetReady = new Promise((res) => { link.onload = res; link.onerror = res; setTimeout(res, 3000); });
  document.head.append(link);
  initUI();
  initStage();
  initTools();
  initIO();
  initStockDrop();
  initElementDrop();
  $('#profileBtn').addEventListener('click', (e) => UI.openProfileMenu(e.currentTarget));
  await Profiles.init();
  if (Profiles.current) await Profiles.activate(Profiles.current);
  else UI.showAuth();
  App.opts.trimView = !!store.get('trimView', false);
  syncViewAids();
  if (isNative()) {
    window.oholiNative.onMenu?.((cmd) => runCommand(cmd));
    window.oholiNative.onOpenPath?.(async (f) => {
      if (!f) return;
      if (!Profiles.current) { Profiles.pendingFiles.push(f); toast('Sign in to open that file.', 'info'); return; }
      await IO.handleBlob(IO.fromNative(f), f.name, f.path);
    });
    window.oholiNative.ready?.();
    Updates.init();
    loadLocalFonts();   // the desktop app may read installed fonts without asking
  }
  initBrandFont();
  window.addEventListener('beforeunload', (e) => { if (!isNative() && Library.pending()) { Library.save(); if (!Library.persistent) { e.preventDefault(); e.returnValue = ''; } } });
  document.addEventListener('visibilitychange', () => { if (document.hidden) Library.flush(); });

  // Warm up the faces templates and text styles use, then redraw previews.
  await sheetReady;
  _fontLoads.clear();
  const wanted = new Set();
  for (const c of [...TEXT_COMBOS, ...TEXT_LOOKS]) for (const p of c.layers) wanted.add(`${p.props.italic ? 'italic ' : ''}${p.props.weight || 400} 40px "${p.props.font}"`);
  const kit = brandKit();
  for (const f of [kit.heading, kit.body]) for (const w of [400, 700, 800]) wanted.add(`${w} 40px "${f}"`);
  await Promise.race([Promise.all([...wanted].map((f) => document.fonts.load(f).catch(() => null))), new Promise((r) => setTimeout(r, 4000))]);
  _fontEpoch++;
  _fontLoads.clear();
  if (UI.homeOpen()) UI.renderHomeTemplates();
  if (UI.drawer) UI.refreshDrawer();
  for (const L of App.layers) if (L.type === 'text') remeasureText(L);
  UI.refreshProps?.(true);
  requestRender();
}

boot();
