// Oholio Design — Electron main process
'use strict';

const { app, BrowserWindow, Menu, dialog, ipcMain, shell, session, net, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const fsSync = require('fs');
const os = require('os');
const { pathToFileURL } = require('url');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');

const APP_NAME = 'Oholio Design';
app.setName(APP_NAME);
const isMac = process.platform === 'darwin';
/* The app used to be called Oholi and kept its profiles, keys and library index in
   ~/Library/Application Support/Oholi. The first time Oholio Design opens it takes that folder over
   (a rename, so nothing is copied or lost). */
(function useAppDataFolder() {
  try {
    const base = app.getPath('appData');
    const next = path.join(base, APP_NAME), old = path.join(base, 'Oholi');
    if (!process.env.OHOLI_USER_DATA && !fsSync.existsSync(next) && fsSync.existsSync(old)) fsSync.renameSync(old, next);
    app.setPath('userData', process.env.OHOLI_USER_DATA || next);
  } catch (err) { console.warn('App data folder:', err); }
})();
let win = null;
let dirty = false;
let rendererReady = false;
let allowClose = false;
let quitting = false;
let closeTimer = 0;
let closing = false;
const pendingOpen = [];
/* Designs are .od files. Files from earlier versions (.oholi, and .ochre from the very first ones) still open, and
   are renamed to .od: a rename only, so what's inside never changes. */
const DESIGN_EXT = '.od';
const OLD_EXTS = ['.oholi', '.ochre'];
const PROJECT_EXTS = [DESIGN_EXT, ...OLD_EXTS];
const isProject = (p) => PROJECT_EXTS.includes(path.extname(String(p || '')).toLowerCase());

function createWindow() {
  win = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1000,
    minHeight: 660,
    title: APP_NAME,
    backgroundColor: '#f4f5f8',
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    autoHideMenuBar: !isMac,
    trafficLightPosition: { x: 18, y: 20 },
    icon: path.join(__dirname, 'build', isMac ? 'icon.png' : 'icon-win.png'),
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true },
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.once('ready-to-show', () => { win.show(); if (isMac && pendingOpen.length) app.focus({ steal: true }); });
  allowClose = false;
  closing = false;
  // Designs autosave to the library. Before the window closes, let the renderer write the last changes.
  win.on('close', (e) => {
    if (allowClose || !rendererReady) return;
    e.preventDefault();
    closing = true;
    win.webContents.send('menu', 'flushAndClose');
    clearTimeout(closeTimer);
    const closingWin = win;
    closeTimer = setTimeout(() => { if (win && win === closingWin && !allowClose) { allowClose = true; win.close(); } }, 6000);
  });
  win.on('closed', () => {
    clearTimeout(closeTimer);
    win = null; rendererReady = false; closing = false;
    if (quitting) app.quit();
    else if (pendingOpen.length) createWindow(); // a file was opened from Finder while the window was closing
  });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) { e.preventDefault(); shell.openExternal(url); } });
}

/* ---------- menu ---------- */
function buildMenu() {
  const send = (cmd) => () => win?.webContents.send('menu', cmd);
  const template = [
    ...(isMac ? [{ label: APP_NAME, submenu: [{ role: 'about' }, { label: 'Check for Updates…', click: send('checkUpdates') }, { type: 'separator' }, { label: 'Design Storage…', click: send('storage') }, { type: 'separator' }, { role: 'services' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'New Design…', accelerator: 'CmdOrCtrl+N', click: send('new') },
        { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: send('open') },
        { label: 'Your Designs', accelerator: 'Shift+CmdOrCtrl+H', click: send('library') },
        { label: 'Close Tab', accelerator: 'CmdOrCtrl+W', click: send('closeTab') },
        { label: 'Switch Profile…', click: send('signOut') },
        { type: 'separator' },
        { label: 'Save', accelerator: 'CmdOrCtrl+S', click: send('save') },
        { label: 'Save a Copy as File…', accelerator: 'Shift+CmdOrCtrl+S', click: send('saveAs') },
        { label: 'Move To…', click: send('moveTo') },
        { label: 'Save as Template…', click: send('saveTemplate') },
        { label: 'Export…', accelerator: 'CmdOrCtrl+E', click: send('export') },
        { label: 'Export as PDF…', accelerator: 'Alt+CmdOrCtrl+P', click: send('exportPdf') },
        { label: 'Export SVG…', click: send('exportSvg') },
        { label: 'Export for Illustrator…', click: send('exportAi') },
        { type: 'separator' },
        { label: 'Show Rulers', id: 'rulers', type: 'checkbox', accelerator: 'Shift+CmdOrCtrl+R', click: send('toggleRulers') },
        { label: 'Show Grid', id: 'grid', type: 'checkbox', accelerator: "CmdOrCtrl+'", click: send('toggleGrid') },
        { label: 'Show Guides', id: 'guides', type: 'checkbox', accelerator: 'CmdOrCtrl+;', click: send('toggleGuides') },
        { label: 'Add Guide…', click: send('addGuide') },
        { type: 'separator' },
        { label: 'Add Artboard', click: send('addArtboard') },
        { label: 'Resize Design…', click: send('reframe') },
        ...(isMac ? [] : [{ type: 'separator' }, { role: 'quit' }]),
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: send('undo') },
        { label: 'Redo', accelerator: 'Shift+CmdOrCtrl+Z', click: send('redo') },
        { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' },
        { label: 'Select All', accelerator: 'CmdOrCtrl+A', click: send('selectAll') },
        { type: 'separator' },
        { label: 'Duplicate', accelerator: 'CmdOrCtrl+D', click: send('duplicate') },
        { label: 'Group', accelerator: 'CmdOrCtrl+G', click: send('group') },
        { label: 'Ungroup', accelerator: 'Shift+CmdOrCtrl+G', click: send('ungroup') },
        { type: 'separator' },
        { label: 'Clip Image with Shape', accelerator: 'CmdOrCtrl+7', click: send('clip') },
        { label: 'Release Clipping Shape', accelerator: 'Alt+CmdOrCtrl+7', click: send('releaseClip') },
        { label: 'Simplify Path…', click: send('simplify') },
      ],
    },
    {
      label: 'Arrange',
      submenu: [
        { label: 'Bring to Front', accelerator: 'Shift+CmdOrCtrl+]', click: send('front') },
        { label: 'Bring Forward', accelerator: 'CmdOrCtrl+]', click: send('forward') },
        { label: 'Send Backward', accelerator: 'CmdOrCtrl+[', click: send('backward') },
        { label: 'Send to Back', accelerator: 'Shift+CmdOrCtrl+[', click: send('back') },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Zoom In', accelerator: 'CmdOrCtrl+=', click: send('zoomIn') },
        { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: send('zoomOut') },
        { label: 'Fit Artboard', accelerator: 'CmdOrCtrl+0', click: send('fit') },
        { label: 'Fit All Artboards', accelerator: 'Shift+CmdOrCtrl+0', click: send('fitAll') },
        { label: 'Actual Size', accelerator: 'CmdOrCtrl+1', click: send('actual') },
        { type: 'separator' },
        { label: 'Rulers', id: 'rulers2', type: 'checkbox', click: send('toggleRulers') },
        { label: 'Grid', id: 'grid2', type: 'checkbox', click: send('toggleGrid') },
        { label: 'Guides', id: 'guides2', type: 'checkbox', click: send('toggleGuides') },
        { label: 'Snap to Grid and Guides', id: 'snap2', type: 'checkbox', click: send('toggleSnapGrid') },
        { type: 'separator' },
        { role: 'togglefullscreen' }, { role: 'reload' }, { role: 'toggleDevTools' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        ...(isMac ? [{ role: 'zoom' }] : []),
        { type: 'separator' },
        // the window passes these keys on, so they work while you're typing too
        { label: 'Show Next Tab', accelerator: 'Ctrl+Tab', registerAccelerator: false, click: send('nextTab') },
        { label: 'Show Previous Tab', accelerator: 'Ctrl+Shift+Tab', registerAccelerator: false, click: send('prevTab') },
        { type: 'separator' },
        { label: 'Close Window', accelerator: 'Shift+CmdOrCtrl+W', role: 'close' },
        ...(isMac ? [{ type: 'separator' }, { role: 'front' }] : []),
      ],
    },
    { role: 'help', submenu: [{ label: 'Keyboard Shortcuts', click: send('shortcuts') }, { label: 'Check for Updates…', click: send('checkUpdates') }, { label: 'Oholio Design Download Page', click: () => shell.openExternal(DOWNLOAD_PAGE) }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* ---------- files ---------- */
const toBuffer = (data) => {
  if (typeof data === 'string') return Buffer.from(data, 'utf8');
  if (data instanceof ArrayBuffer) return Buffer.from(new Uint8Array(data));
  return Buffer.from(data);
};
/* A file the window asked to open. Big Illustrator files, PDFs and Photoshop files (they can be gigabytes) aren't read here: the
   window gets their name and size and reads just the parts it needs with read-file-range, so the whole file never
   has to fit through to the window or sit in memory at once. */
const LAZY_EXTS = ['.ai', '.pdf', '.psd', '.idml', '.indd', '.od', '.oholi', '.ochre', '.json'];
const LAZY_FROM = 32 * 1024 * 1024;            // bigger than this: read in parts
const TOO_BIG = 200 * 1024 * 1024;             // pictures bigger than this can't be sent to the window in one go
const openedPaths = new Set();                 // files the person picked, which the window may read parts of
async function readForRenderer(p) {
  const st = await fs.stat(p);
  // an Illustrator file: the window may also ask for Illustrator's own data inside it (live effects and such)
  if (path.extname(p).toLowerCase() === '.ai') openedPaths.add(p);
  const base = { name: path.basename(p), path: p, size: st.size };
  if (LAZY_EXTS.includes(path.extname(p).toLowerCase()) && st.size > LAZY_FROM) { openedPaths.add(p); return { ...base, data: null, lazy: true }; }
  if (st.size > TOO_BIG) return { ...base, data: null, tooBig: true };
  const data = await fs.readFile(p);
  return { ...base, data: new Uint8Array(data) };
}
/* one part of a big file (open handles are kept briefly, since the reader asks for many parts in a row) */
const rangeHandles = new Map();
ipcMain.handle('read-file-range', async (_e, { path: p, start, end }) => {
  if (!openedPaths.has(p)) throw new Error('That file wasn’t opened.');
  const len = Math.max(0, Math.min(end, 2 ** 53) - start);
  if (!(start >= 0) || len > 256 * 1024 * 1024) throw new Error('Bad range');
  let h = rangeHandles.get(p);
  if (!h) { h = { fh: await fs.open(p, 'r'), timer: null }; rangeHandles.set(p, h); }
  clearTimeout(h.timer);
  h.timer = setTimeout(() => { rangeHandles.delete(p); h.fh.close().catch(() => {}); }, 30000);
  const buf = Buffer.allocUnsafe(len);
  const { bytesRead } = await h.fh.read(buf, 0, len, start);
  return new Uint8Array(buf.buffer, buf.byteOffset, bytesRead);
});
/* The pictures an InDesign file links to (see indesign.js). Links hold the path on the computer that made the file,
   so each is looked for next to the file the person opened: by its last folders and name, in a Links folder, and
   where the link points. Only picture and graphic files are looked for, and only those found can then be read. */
const LINK_EXTS = /\.(png|jpe?g|gif|webp|bmp|tiff?|psd|pdf|ai|eps|svg|heic|avif|idml)$/i;
ipcMain.handle('find-links', async (_e, { from, links }) => {
  const out = {};
  if (typeof from !== 'string' || !path.isAbsolute(from)) return out;
  const dir = path.dirname(from);
  for (const uri of (Array.isArray(links) ? links : []).slice(0, 5000)) {
    let p = String(uri || '').replace(/^file:/i, '');
    try { p = decodeURIComponent(p); } catch (_) { /* as written */ }
    const segs = p.split(/[\\/]+/).filter((x) => x && x !== '.' && x !== '..');
    const base = segs[segs.length - 1] || '';
    if (!LINK_EXTS.test(base)) continue;
    const cands = [];
    for (let k = 1; k <= Math.min(4, segs.length); k++) cands.push(path.join(dir, ...segs.slice(-k)));
    cands.push(path.join(dir, 'Links', base));
    if (process.platform !== 'win32' && p.startsWith('/')) cands.push(path.join('/', ...segs));
    for (const c of cands) {
      try {
        const st = await fs.stat(c);
        if (st.isFile() && st.size > 0) { openedPaths.add(c); out[uri] = { path: c, size: st.size }; break; }
      } catch (_) { /* not there */ }
    }
  }
  return out;
});
/* Illustrator's own data inside an .ai file the person opened (see ainative.js) */
let aiNativeLib = null;
ipcMain.handle('ai-native', async (_e, p) => {
  p = String(p || '');
  if (!openedPaths.has(p) || path.extname(p).toLowerCase() !== '.ai') throw new Error('That file wasn’t opened.');
  if (!aiNativeLib) aiNativeLib = require('./ainative.js');
  return aiNativeLib.readAiNative(p);
});
/* the folder a save box starts in: the open design's own folder (near: its file, or a folder), else where the last
   export went, else Documents. You can still pick any other folder in the box. */
let lastSaveDir = null;
async function saveDirFor(near) {
  const tries = [];
  if (typeof near === 'string' && path.isAbsolute(near)) tries.push(path.extname(near) ? path.dirname(near) : near, path.dirname(near));
  tries.push(lastSaveDir);
  for (const d of tries) {
    if (!d || inTrash(d)) continue;   // a design in the Trash: not there
    try { if ((await fs.stat(d)).isDirectory()) return d; } catch (_) { /* gone */ }
  }
  return app.getPath('documents');
}
/* files saved through a save box or into an Export Here folder: the only files the window can ask to show in Finder */
const savedPaths = new Set();
// always through the save box: the window never names a path to write. reveal: show it in Finder once it's written
ipcMain.handle('save-file', async (_e, { defaultName, near, filters, data, token, thumb, reveal }) => {
  const res = await dialog.showSaveDialog(win, { defaultPath: path.join(await saveDirFor(near), path.basename(String(defaultName || 'Untitled'))), filters });
  if (res.canceled || !res.filePath) return null;
  const target = res.filePath;
  lastSaveDir = path.dirname(target);
  if (token) await writeAtomicFrom(target, await takeUpload(token)); else await fs.writeFile(target, toBuffer(data));
  if (isProject(target)) { app.addRecentDocument(target); if (thumb) designIcon({ path: target, id: null, updated: Date.now() }, thumb); }
  savedPaths.add(target);
  if (reveal) shell.showItemInFolder(target);
  return { path: target };
});
// an export is done: Finder opens on it (the file selected)
ipcMain.handle('show-saved', async (_e, p) => {
  p = String(p || '');
  if (!savedPaths.has(p)) return false;
  shell.showItemInFolder(p);
  return true;
});
ipcMain.handle('open-file', async (_e, { filters }) => {
  const res = await dialog.showOpenDialog(win, { properties: ['openFile'], ...(Array.isArray(filters) && filters.length ? { filters } : {}) });
  if (res.canceled || !res.filePaths.length) return null;
  const p = res.filePaths[0];
  if (isProject(p)) app.addRecentDocument(p);
  return readForRenderer(p);
});
ipcMain.handle('read-path', async (_e, p) => {
  if (!isProject(p)) throw new Error('Only Oholio Design projects can be reopened from Recent.');
  return readForRenderer(p);
});
const exportDirs = new Set();   // folders picked in the Export Here box: the only places write-file writes
ipcMain.handle('choose-folder', async (_e, o) => {
  const res = await dialog.showOpenDialog(win, { defaultPath: await saveDirFor(o?.near), properties: ['openDirectory', 'createDirectory'], buttonLabel: 'Export Here' });
  if (res.canceled || !res.filePaths.length) return null;
  const dir = res.filePaths[0];
  exportDirs.add(dir);
  lastSaveDir = dir;
  return dir;
});
ipcMain.handle('write-file', async (_e, { dir, name, data, token }) => {
  if (!exportDirs.has(String(dir))) throw new Error('Choose a folder to export to first.');
  const safe = path.basename(String(name));
  const target = path.join(dir, safe);
  if (token) await writeAtomicFrom(target, await takeUpload(token)); else await fs.writeFile(target, toBuffer(data));
  savedPaths.add(target);
  return { path: target };
});
ipcMain.on('set-dirty', (_e, d) => { dirty = !!d; win?.setDocumentEdited?.(dirty); });
ipcMain.on('renderer-ready', async () => {
  rendererReady = true;
  while (pendingOpen.length) {
    const p = pendingOpen.shift();
    try { win?.webContents.send('open-path', await readForRenderer(p)); } catch (err) { console.error(err); }
  }
});


/* ---------- view state → menu checkmarks ---------- */
ipcMain.on('view-state', (_e, st) => {
  const m = Menu.getApplicationMenu();
  if (!m || !st) return;
  for (const [id, v] of Object.entries({ rulers: st.rulers, rulers2: st.rulers, grid: st.grid, grid2: st.grid, guides: st.guides, guides2: st.guides, snap2: st.snapGrid })) {
    const it = m.getMenuItemById(id);
    if (it) it.checked = !!v;
  }
});
ipcMain.on('close-ok', () => { allowClose = true; win?.close(); });
// the renderer is asking about an unsaved template: wait for the answer, and stay open on Cancel
ipcMain.on('close-hold', () => clearTimeout(closeTimer));
ipcMain.on('close-cancel', () => { clearTimeout(closeTimer); quitting = false; closing = false; });
app.on('before-quit', () => { quitting = true; });

/* ---------- design library ----------
   Designs autosave as .od files in the profile's designs folder (iCloud Drive › Oholio Designs once it has
   moved there, Documents › Oholi Designs before that). The index (names, folders, dates), thumbnails and
   templates live in its "App Data" folder (in the app's own data folder until the move). Folders in the
   library are organizational only; files stay put. */
const LIB = {
  dir: () => signedIn().dir,
  data: () => signedIn().data,
  index: () => path.join(LIB.data(), 'index.json'),
  thumb: (id) => path.join(LIB.data(), 'thumbs', String(id).replace(/[^a-z0-9-]/gi, '') + '.jpg'),
};
let libIndex = null;
let libChain = Promise.resolve();
const libQueue = (fn) => { const p = libChain.then(fn); libChain = p.catch(() => {}); return p; };
async function libLoad() {
  if (libIndex) return libIndex;
  try { libIndex = JSON.parse(await fs.readFile(LIB.index(), 'utf8')); } catch (_) { libIndex = null; }
  if (!libIndex || !Array.isArray(libIndex.designs)) libIndex = { version: 1, folders: [], designs: [] };
  libIndex.folders = libIndex.folders || [];
  libIndex.templates = libIndex.templates || [];
  libIndex.catalog = libIndex.catalog || null;
  return libIndex;
}
async function writeAtomic(target, buf) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  const tmp = target + '.saving';
  await fs.writeFile(tmp, buf);
  await fs.rename(tmp, target);
}
/* Big designs come from the window in pieces (Chromium stops a window that sends one message over 256 MB): each
   piece is added to a temporary file, which then replaces the target in one step. */
const uploads = new Map();
async function dropUpload(id) {
  const u = uploads.get(id); if (!u) return;
  uploads.delete(id);
  await u.fh.close().catch(() => {});
  await fs.unlink(u.p).catch(() => {});
}
app.on('will-quit', () => { for (const u of uploads.values()) { try { fsSync.closeSync(u.fh.fd); fsSync.unlinkSync(u.p); } catch (_) { /* gone */ } } });
ipcMain.handle('upload-begin', async () => {
  // a save that stopped halfway (the window closed or reloaded) leaves its piece file: clear those out
  for (const [old, u] of uploads) if (Date.now() - u.at > 15 * 60 * 1000) await dropUpload(old);
  const id = crypto.randomUUID();
  const p = path.join(app.getPath('temp'), `oholio-save-${id}.part`);
  uploads.set(id, { p, fh: await fs.open(p, 'w'), at: Date.now() });
  return id;
});
ipcMain.handle('upload-chunk', async (_e, id, data) => {
  const u = uploads.get(id);
  if (!u) throw new Error('That save was cancelled.');
  u.at = Date.now();
  await u.fh.write(toBuffer(data));
  return true;
});
async function takeUpload(id) {
  const u = uploads.get(id);
  if (!u) throw new Error('That save was cancelled.');
  uploads.delete(id);
  await u.fh.close();
  return u.p;
}
async function writeAtomicFrom(target, tempPath) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  const tmp = target + '.saving';
  try { await fs.rename(tempPath, tmp); } catch (_) { await fs.copyFile(tempPath, tmp); await fs.unlink(tempPath).catch(() => {}); }
  await fs.rename(tmp, target);
}
/* the design (or template) text a save request carries: inline, or a finished upload */
async function writeSaved(target, req, field = 'json') {
  if (req[field + 'Token']) await writeAtomicFrom(target, await takeUpload(req[field + 'Token']));
  else await writeAtomic(target, toBuffer(req[field]));
}
/* a design file for the window: inline when it's small, otherwise its size and path to read in parts */
async function fileForWindow(p) {
  const st = await fs.stat(p);
  if (st.size > LAZY_FROM) { openedPaths.add(p); return { big: true, size: st.size, path: p }; }
  return { data: new Uint8Array(await fs.readFile(p)) };
}
async function libWrite() { await writeAtomic(LIB.index(), JSON.stringify(libIndex)); }
const safeFile = (s) => String(s || 'Untitled design').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/^\.+/, '').trim().slice(0, 120) || 'Untitled design';
async function uniquePath(dir, base, ext = DESIGN_EXT, except = null) {
  for (let i = 1; i < 10000; i++) {
    const p = path.join(dir, (i === 1 ? base : `${base} ${i}`) + ext);
    if (p === except) return p;
    try { await fs.access(p); } catch (_) { return p; }
  }
  return path.join(dir, `${base} ${Date.now()}${ext}`);
}
const insideLib = (p) => { const rel = path.relative(LIB.dir(), p); return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel); };
async function entryOut(e) {
  const where = await fileState(e.path);
  const missing = where === 'missing';
  let thumbUrl = null;
  try { await fs.access(LIB.thumb(e.id)); thumbUrl = pathToFileURL(LIB.thumb(e.id)).href + '?v=' + (e.updated || 0); } catch (_) { /* no thumbnail yet */ }
  return { ...e, missing, cloud: where === 'cloud', thumbUrl };
}
const findEntry = (id) => libIndex.designs.find((d) => d.id === id);
async function writeThumb(id, thumb) {
  if (!thumb) return;
  await fs.mkdir(path.dirname(LIB.thumb(id)), { recursive: true });
  await fs.writeFile(LIB.thumb(id), toBuffer(thumb));
}
/* ---- where a new design is saved: a place the person picks (it still shows in Your designs) ---- */
const placedPaths = new Set();   // file paths picked in the save box, the only outside paths a save may create
async function pickDesignPath({ name, hint, title, button } = {}) {
  await libLoad();
  let dir = null;
  // next to the file it came from (an opened Illustrator file, say), else where the last one went, else Oholio Designs
  for (const d of [hint && path.extname(hint) ? path.dirname(hint) : hint, libIndex.place, LIB.dir()]) {
    if (!d) continue;
    try { if ((await fs.stat(d)).isDirectory()) { dir = d; break; } } catch (_) { /* gone */ }
  }
  const res = await dialog.showSaveDialog(win, {
    title: title || 'Save your new design',
    message: 'Choose a folder for this design. It will also show in Your designs.',
    buttonLabel: button || 'Save',
    defaultPath: path.join(dir || LIB.dir(), safeFile(name) + DESIGN_EXT),
    filters: [{ name: 'Oholio Design', extensions: ['od'] }],
    properties: ['createDirectory', 'showOverwriteConfirmation'],
  });
  if (res.canceled || !res.filePath) return null;
  let p = res.filePath;
  if (path.extname(p).toLowerCase() !== DESIGN_EXT) p += DESIGN_EXT;
  libIndex.place = path.dirname(p);
  return p;
}
ipcMain.handle('design-place', async (_e, o) => {
  signedIn();
  if (process.env.OHOLI_NO_PLACE) return null;   // automated tests
  const p = await pickDesignPath(o || {});
  if (p) placedPaths.add(p);
  return p;
});
/* ---- design previews as Finder icons, and bookmarks that follow a file when it's moved (Mac, see designicons.js) ---- */
let icons = null;
let designIcons = null;
const iconsLib = () => designIcons || (designIcons = require('./designicons.js'));
/* automated tests (not on a Mac): a stand-in for bookmarks, the file's number on the disk, found again by looking
   through the test's folder. Only when OHOLI_TEST_BOOKMARKS names that folder. */
const TEST_BM = !isMac && process.env.OHOLI_TEST_BOOKMARKS ? process.env.OHOLI_TEST_BOOKMARKS : '';
async function testBookmarks(list) {
  const where = new Map();
  const walk = async (d, depth) => {
    let names = []; try { names = await fs.readdir(d, { withFileTypes: true }); } catch (_) { return; }
    for (const n of names) {
      const p = path.join(d, n.name);
      if (n.isDirectory() && depth < 6) await walk(p, depth + 1);
      else if (n.isFile()) { try { where.set('test:' + (await fs.stat(p)).ino, p); } catch (_) { /* gone */ } }
    }
  };
  await walk(TEST_BM, 0);
  return list.map((bm) => where.get(bm) || '');
}
const resolveBookmarks = (list) => (TEST_BM ? testBookmarks(list) : iconsLib().resolveBookmarks(list));
function designIcon(e, thumb = null, { icon = true } = {}) {
  if (TEST_BM && e?.path && e.id) {
    const { id, path: p } = e;
    fs.stat(p).then((st) => libQueue(async () => { const d = libIndex && findEntry(id); if (d && d.path === p) { d.bm = 'test:' + st.ino; await libWrite(); } })).catch(() => {});
    return;
  }
  if (!isMac || !e?.path) return;
  if (!icons) {
    icons = iconsLib().iconQueue({
      nativeImage,
      tempDir: () => app.getPath('temp'),
      thumbFor: (j) => (j.id ? fs.readFile(LIB.thumb(j.id)).catch(() => null) : null),
      onDone: (done) => libQueue(async () => {
        if (!libIndex) return;
        let n = 0;
        for (const j of done) {
          const d = findEntry(j.id);
          if (!d || d.path !== j.file) continue;
          if (j.iconSet) d.iconAt = j.stamp;
          if (j.bm) d.bm = j.bm;
          n++;
        }
        if (n) await libWrite();
      }).catch(() => {}),
    });
  }
  icons.add({ file: e.path, id: e.id, stamp: e.updated || e.created || 1, thumb: thumb ? toBuffer(thumb) : null, icon });
}
/* iCloud keeps only a placeholder on the Mac for a file that hasn't been opened in a while: it has a size but no
   space on the disk. Reading it, or giving it an icon, would download it, so those wait until it's opened. */
const cloudOnly = (st) => isMac && st.size > 0 && st.blocks === 0;
/* designs whose file hasn't got its preview icon or its bookmark yet (saved before, or by an older version) */
async function designIconsCatchUp() {
  if (TEST_BM) { for (const e of libIndex.designs) if (!e.bm && !e.trashed && (await fileState(e.path)) === 'here') designIcon(e); return; }
  if (!isMac) return;
  for (const e of libIndex.designs) {
    let needIcon = e.iconAt !== (e.updated || e.created || 1);
    if ((!needIcon && e.bm) || e.trashed) continue;
    let st; try { st = await fs.stat(e.path); } catch (_) { continue; }
    if (cloudOnly(st)) { if (e.bm) continue; needIcon = false; }
    designIcon(e, null, { icon: needIcon });
  }
}

/* ---- keeping Your designs and Finder in step ----
   A design keeps a bookmark of its file: macOS's way of finding a file again after it's been moved or renamed (the
   way Finder's Recent items still open after you move them). A design whose file isn't where it was is looked up by
   its bookmark, wherever it went, and takes the file's new name. Renaming a design in the app renames its file. A
   file moved to the Trash drops out of Your designs, and comes back if it's put back. The check runs when Your
   designs is shown, when you come back to the app, and when a folder that holds a design changes. */
const nfc = (s) => String(s || '').normalize('NFC');
const baseOf = (p) => path.basename(p, path.extname(p));
const inTrash = (p) => /(^|[\\/])\.Trash(es)?([\\/]|$)/.test(p) || /[\\/]\$Recycle\.Bin[\\/]/i.test(p);
/* the file moved to p: follow it (and its new name, if Finder renamed it). True if anything changed. */
function followFile(e, p) {
  if (!p || p === e.path) return false;
  const was = e.trashed ? (e.home || e.path) : e.path;
  if (inTrash(p)) { if (!e.trashed) { e.trashed = true; e.home = e.path; } e.path = p; return true; }
  delete e.trashed; delete e.home;
  e.path = p;
  if (nfc(baseOf(was)) !== nfc(baseOf(p))) e.name = baseOf(p);
  return true;
}
/* the design's own ID, from the start of its file (a saved design starts with its details, then its layers) */
async function designUidOf(p) {
  let fh = null;
  try {
    fh = await fs.open(p, 'r');
    const buf = Buffer.alloc(256 * 1024);
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    const s = buf.toString('utf8', 0, bytesRead);
    const i = s.indexOf('"doc":');
    const m = i >= 0 ? /"uid":"([^"\\]{1,80})"/.exec(s.slice(i, s.indexOf('"layers"', i) > 0 ? s.indexOf('"layers"', i) : undefined)) : null;
    return m ? m[1] : null;
  } catch (_) { return null; } finally { await fh?.close().catch(() => {}); }
}
/* design files in your home folder, from Spotlight (Mac): skips the Trash, apps and hidden or system folders */
async function spotlightDesigns() {
  if (!isMac || process.env.OHOLI_NO_SPOTLIGHT) return [];
  const home = os.homedir();
  const q = PROJECT_EXTS.map((x) => `kMDItemFSName == "*${x}"c`).join(' || ');
  const out = await new Promise((res) => execFile('/usr/bin/mdfind', ['-0', '-onlyin', home, q], { timeout: 20000, maxBuffer: 1 << 25 }, (err, so) => res(err ? '' : String(so))));
  const cloud = path.join('Library', 'Mobile Documents', 'com~apple~CloudDocs') + path.sep;
  return out.split('\0').filter(Boolean).filter((p) => {
    if (!isProject(p) || inTrash(p) || /\.app[\\/]/i.test(p)) return false;
    const r = path.relative(home, p);
    if (r.startsWith('..') || path.isAbsolute(r)) return false;
    if (r.startsWith('Library' + path.sep) && !r.startsWith(cloud)) return false;
    return !r.split(path.sep).slice(0, -1).some((s) => s.startsWith('.'));
  });
}
const spotTried = new Map();   // design → when Spotlight last looked for its file
const uidSeen = new Map();     // design files Spotlight found → their design ID (read once per version of the file)
const bmTried = new Map();   // bookmark → when it last failed to find its file (asked again after a while)
/* designs whose file isn't where it was: find each one again */
async function relink(list) {
  const changed = [];
  const ask = list.filter((e) => e.bm && (!bmTried.has(e.bm) || Date.now() - bmTried.get(e.bm) > 15000 || e.trashed));
  const where = ask.length ? await resolveBookmarks(ask.map((e) => e.bm)) : [];
  const answer = new Map(ask.map((e, i) => [e, where[i]]));
  for (const e of list) {
    let p = answer.get(e);
    if (p && !isProject(p)) p = null;                 // renamed to something that isn't a design any more
    if (!p) {
      // renamed to .od before the list was saved (the same design: its ID inside matches)
      const ext = path.extname(e.path);
      if (OLD_EXTS.includes(ext.toLowerCase())) {
        const q = e.path.slice(0, -ext.length) + DESIGN_EXT;
        if ((await fileState(q)) === 'here') { const u = await designUidOf(q); if (!e.uid || !u || u === e.uid) p = q; }
      }
    }
    // never two designs for one file
    if (p && libIndex.designs.some((d) => d !== e && d.path === p)) p = null;
    if (p) { bmTried.delete(e.bm); spotTried.delete(e.id); if (followFile(e, p)) changed.push(e); continue; }
    if (answer.has(e)) {
      if (e.bm) bmTried.set(e.bm, Date.now());
      // the Trash was emptied: the design was deleted in Finder
      if (e.trashed && answer.get(e) === '') { e.gone = true; changed.push(e); }
    }
  }
  // still not found (moved to another disk, or before it had a bookmark): Spotlight may know where its file went
  // (right away for a design that's just gone missing, then every couple of minutes)
  const still = list.filter((e) => !changed.includes(e) && e.uid && !e.trashed && Date.now() - (spotTried.get(e.id) || 0) > 120000);
  if (still.length) {
    for (const e of still) spotTried.set(e.id, Date.now());
    const want = new Map(still.map((e) => [e.uid, e]));
    const known = new Set(libIndex.designs.map((d) => d.path));
    let read = 0;
    for (const p of await spotlightDesigns()) {
      if (known.has(p)) continue;
      let st; try { st = await fs.stat(p); } catch (_) { continue; }
      if (cloudOnly(st)) continue;
      const key = `${st.mtimeMs}:${st.size}`;
      let seen = uidSeen.get(p);
      if (!seen || seen.key !== key) { if (read++ > 120) continue; seen = { key, uid: await designUidOf(p) }; uidSeen.set(p, seen); }
      const e = want.get(seen.uid);
      if (!e || libIndex.designs.some((d) => d !== e && d.path === p)) continue;
      want.delete(e.uid);
      followFile(e, p); delete e.bm; changed.push(e);
      if (!want.size) break;
    }
  }
  return changed;
}
/* the design is renamed: its file too, wherever it is. Finder can't have two files with the same name in a folder,
   so a name that's taken gets a number ("Poster 2"), and the design takes that name too. */
async function renameDesign(e, name) {
  name = String(name || '').trim().slice(0, 200);
  if (!name) return false;
  const was = e.name;
  if (e.trashed || (await fileState(e.path)) !== 'here') { e.name = name; return was !== name; }
  const ext = path.extname(e.path) || DESIGN_EXT, dir = path.dirname(e.path), want = safeFile(name);
  if (nfc(baseOf(e.path)) !== nfc(want)) {
    let target = path.join(dir, want + ext);
    // a change of capitals only is the same file to the Mac
    if (target.toLowerCase() !== e.path.toLowerCase()) target = await uniquePath(dir, want, ext, e.path);
    try { noteWrite(e.path); noteWrite(target); await fs.rename(e.path, target); e.path = target; } catch (_) { e.name = name; return was !== name; }
  }
  if (nfc(baseOf(e.path)) === nfc(want)) { e.name = name; return true; }
  e.name = baseOf(e.path);
  return 'taken';
}
/* a design file from an earlier version (.oholi): renamed to .od */
async function renameToOd(e) {
  const ext = path.extname(e.path);
  if (!OLD_EXTS.includes(ext.toLowerCase()) || e.trashed || (await fileState(e.path)) !== 'here') return false;
  const base = baseOf(e.path);
  const target = await uniquePath(path.dirname(e.path), base, DESIGN_EXT);
  try { noteWrite(e.path); noteWrite(target); await fs.rename(e.path, target); } catch (_) { return false; }
  e.path = target;
  if (nfc(baseOf(target)) !== nfc(base) && nfc(safeFile(e.name)) === nfc(base)) e.name = baseOf(target);
  return true;
}
/* one time: design files from earlier versions that aren't in Your designs (saved copies, say) are renamed to .od
   too: the ones in folders that hold your designs, and the ones Spotlight finds in your home folder */
async function renameLooseFiles() {
  const dirs = new Set([LIB.dir(), libIndex.place, ...libIndex.designs.map((d) => path.dirname(d.path))].filter(Boolean));
  const files = new Set(await spotlightDesigns());
  for (const d of dirs) { try { for (const n of await fs.readdir(d)) files.add(path.join(d, n)); } catch (_) { /* gone */ } }
  const known = new Set(libIndex.designs.map((d) => d.path));
  let n = 0;
  for (const p of files) {
    const ext = path.extname(p);
    if (!OLD_EXTS.includes(ext.toLowerCase()) || known.has(p) || inTrash(p) || inside(LIB.data(), p)) continue;   // templates are renamed on their own
    try { if (!(await fs.lstat(p)).isFile()) continue; } catch (_) { continue; }
    try { const target = await uniquePath(path.dirname(p), path.basename(p, ext), DESIGN_EXT); await fs.rename(p, target); n++; } catch (_) { /* locked or read-only: it still opens */ }
  }
  return n;
}
/* the window hears what changed, so Your designs and the open design's name stay current */
function tellWindow(list, extra = {}) {
  if (!win || (!list.length && !Object.keys(extra).length)) return;
  win.webContents.send('lib-changed', { ...extra, designs: list.map((e) => ({ id: e.id, name: e.name, path: e.path, trashed: !!e.trashed, removed: !!e.gone })) });
}
async function syncFiles() {
  if (!libIndex) return [];
  const changed = new Set();
  let save = false;
  const lost = [];
  for (const e of libIndex.designs) if ((await fileState(e.path)) === 'missing') lost.push(e);
  if (lost.length) for (const e of await relink(lost)) changed.add(e);
  const gone = libIndex.designs.filter((e) => e.gone);
  if (gone.length) { libIndex.designs = libIndex.designs.filter((e) => !e.gone); for (const e of gone) fs.unlink(LIB.thumb(e.id)).catch(() => {}); }
  // design files from earlier versions are renamed to .od as they're seen (one in iCloud waits until it's on this Mac)
  let renamed = 0;
  for (const e of libIndex.designs) if (await renameToOd(e)) { changed.add(e); renamed++; }
  if (!libIndex.odV) {
    await migrateTemplates();
    renamed += await renameLooseFiles();
    libIndex.odV = 1; save = true;
  }
  // one time: designs renamed in the app before this version kept their old file name; each file now takes its
  // design's name (one this app didn't make keeps its file name, and the design takes that instead)
  if (!libIndex.namesV) {
    for (const e of libIndex.designs) {
      if (e.trashed || (await fileState(e.path)) !== 'here' || nfc(safeFile(e.name)) === nfc(baseOf(e.path))) continue;
      if (e.owned) await renameDesign(e, e.name); else e.name = baseOf(e.path);
      changed.add(e);
    }
    libIndex.namesV = 1; save = true;
  }
  if (changed.size || save) await libWrite();
  const list = [...changed];
  for (const e of list) if (!e.gone && !e.trashed) designIcon(e, null, { icon: false });   // a fresh bookmark for where it is now
  tellWindow(list, renamed && libIndex.odNotice !== 1 ? { odRenamed: renamed } : {});
  if (renamed && libIndex.odNotice !== 1) { libIndex.odNotice = 1; await libWrite(); }
  watchFolders();
  return list;
}
/* watch the folders that hold designs, so a move or rename in Finder shows up right away */
const watchers = new Map();
const ownWrites = new Map();   // files this app just wrote or renamed (their folder's change isn't news)
function noteWrite(p) { ownWrites.set(p, Date.now()); if (ownWrites.size > 500) for (const [k, t] of ownWrites) if (Date.now() - t > 10000) ownWrites.delete(k); }
let syncTimer = 0;
function syncSoon(ms = 0) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    if (!activeProfile) return;
    libQueue(async () => { await libLoad(); await syncFiles(); }).catch((err) => console.warn('Design files', err));
  }, ms);
}
function watchFolders() {
  const dirs = new Set();
  if (libIndex) for (const e of libIndex.designs) if (!e.trashed) dirs.add(path.dirname(e.path));
  for (const [d, w] of watchers) if (!dirs.has(d)) { try { w.close(); } catch (_) { /* closed */ } watchers.delete(d); }
  for (const d of dirs) {
    if (watchers.has(d) || watchers.size >= 200) continue;
    try {
      const w = fsSync.watch(d, { persistent: false }, (_ev, name) => {
        const n = String(name || '');
        if (n.endsWith('.saving')) return;
        const t = ownWrites.get(path.join(d, n));
        if (t && Date.now() - t < 4000) return;
        syncSoon(600);
      });
      w.on('error', () => { try { w.close(); } catch (_) { /* closed */ } watchers.delete(d); });
      watchers.set(d, w);
    } catch (_) { /* the folder is gone, or can't be watched */ }
  }
}
async function moveFile(from, to) {
  if (from === to) return;
  await fs.mkdir(path.dirname(to), { recursive: true });
  try { await fs.rename(from, to); }
  catch (err) {
    if (err.code !== 'EXDEV') throw err;
    await fs.copyFile(from, to);
    await fs.unlink(from);
  }
}
ipcMain.handle('lib', (_e, req) => libQueue(async () => {
  signedIn();
  await libLoad();
  const { op } = req || {};
  const now = Date.now();
  switch (op) {
    case 'list': {
      try { await syncFiles(); } catch (err) { console.warn('Design files', err); }
      designIconsCatchUp().catch(() => {});
      return { folders: libIndex.folders, designs: await Promise.all(libIndex.designs.filter((d) => !d.trashed).map(entryOut)), templates: await Promise.all(libIndex.templates.map(tplOut)), catalog: libIndex.catalog, dir: LIB.dir() };
    }
    case 'save': {
      let e = req.id ? findEntry(req.id) : null;
      let moved = false, nameTaken = null;
      if (e) {
        // moved or renamed in Finder since the last save: save where the file is now, under its new name
        if ((await fileState(e.path)) === 'missing') moved = (await relink([e])).length > 0;
        // the Trash was emptied while the design was open: it's saved again where it was
        if (e.gone) {
          delete e.gone; delete e.trashed;
          const dir = e.home ? path.dirname(e.home) : LIB.dir();
          delete e.home; delete e.bm;
          e.path = await uniquePath((await fileState(dir)) === 'here' ? dir : LIB.dir(), safeFile(e.name));
          moved = true;
        }
        if (await renameToOd(e)) moved = true;
        // renamed in the app since the last save: the file takes the new name. Renamed in Finder since then (the
        // window still had the old name): Finder's name stays.
        const typed = String(req.name || '').trim();
        if (typed && typed !== e.name && (req.knownName == null || req.knownName === e.name)) {
          const r = await renameDesign(e, typed);
          if (r) moved = true;
          if (r === 'taken') nameTaken = typed;
        }
      } else {
        let p;
        if (req.path && placedPaths.has(req.path)) {
          // a new design saved where the person picked; a design already listed at that path is replaced by it
          p = req.path; placedPaths.delete(p);
          libIndex.designs = libIndex.designs.filter((d) => d.path !== p);
        } else {
          await fs.mkdir(LIB.dir(), { recursive: true });
          p = await uniquePath(LIB.dir(), safeFile(req.name));
        }
        // the design is called what its file is called ("Untitled design 2" when that name was taken)
        const name = String(req.name || '').trim() || 'Untitled design';
        e = { id: crypto.randomUUID(), name: nfc(safeFile(name)) === nfc(baseOf(p)) ? name : baseOf(p), path: p, folder: req.folder || null, created: now, owned: true };
        libIndex.designs.push(e);
      }
      noteWrite(e.path);
      await writeSaved(e.path, req);
      Object.assign(e, { updated: now, opened: now, w: req.meta?.w, h: req.meta?.h, pages: req.meta?.pages || 1 });
      // a design ID another design already has (a copy made in Finder or with Duplicate): the window makes a new one
      let renewUid = false;
      if (req.uid) {
        const id = String(req.uid).slice(0, 80);
        if (libIndex.designs.some((d) => d !== e && d.uid === id)) renewUid = true; else e.uid = id;
      }
      await writeThumb(e.id, req.thumb);
      await libWrite();
      app.addRecentDocument(e.path);
      designIcon(e, req.thumb);
      if (moved) watchFolders();
      return { ...(await entryOut(e)), renewUid, nameTaken };
    }
    case 'open': {
      const e = findEntry(req.id);
      if (!e) throw new Error('That design is no longer in your library.');
      // moved or renamed in Finder: open it from where it is now
      if ((await fileState(e.path)) === 'missing' && (await relink([e])).length) { await libWrite(); watchFolders(); }
      if ((await fileState(e.path)) === 'missing') throw new Error(`Its file isn’t where it was, and it couldn’t be found. Click ⋯ on the design and choose Find File… to show where it is now.`);
      if (!(await ensureLocal(e.path))) throw new Error('This design is still in iCloud and hasn’t downloaded yet. Check that your Mac is online, then try again.');
      const file = await fileForWindow(e.path);
      e.opened = now; await libWrite();
      return { entry: await entryOut(e), ...file };
    }
    case 'register': {
      const p = String(req.path || '');
      if (!isProject(p)) throw new Error('Not an Oholio Design project');
      let e = libIndex.designs.find((d) => d.path === p);
      // the same design moved or renamed in Finder: its entry follows it (and takes the file's name)
      if (!e) {
        const lost = [];
        for (const d of libIndex.designs) if ((await fileState(d.path)) === 'missing') lost.push(d);
        if (lost.length) { await relink(lost); e = libIndex.designs.find((d) => d.path === p) || null; }
      }
      if (!e && req.uid) {
        const same = libIndex.designs.find((d) => d.uid === req.uid);
        if (same && (await fileState(same.path)) === 'missing') { followFile(same, p); e = same; }
      }
      const created = !e;
      // a design opened from Finder is called what its file is called
      if (!e) {
        e = { id: crypto.randomUUID(), name: baseOf(p), path: p, folder: null, created: now, updated: now, owned: insideLib(p) };
        libIndex.designs.push(e);
      }
      let renewUid = false;
      if (req.uid) {
        const id = String(req.uid).slice(0, 80);
        if (libIndex.designs.some((d) => d !== e && d.uid === id)) renewUid = created; else if (!e.uid) e.uid = id;
      }
      await renameToOd(e);
      e.opened = now;
      await libWrite();
      designIcon(e, null, { icon: e.iconAt !== (e.updated || e.created || 1) });   // its preview icon, if it hasn't one, and a bookmark
      watchFolders();
      return { ...(await entryOut(e)), renewUid };
    }
    case 'rename': {
      const e = findEntry(req.id); if (!e) return null;
      if ((await fileState(e.path)) === 'missing') await relink([e]);
      // its file takes the new name too, wherever it is
      await renameDesign(e, req.name);
      await libWrite();
      watchFolders();
      return entryOut(e);
    }
    case 'duplicate': {
      const e = findEntry(req.id); if (!e) return null;
      // next to the original when Oholio Design made it, else in Oholio Designs
      const dir = e.owned ? path.dirname(e.path) : LIB.dir();
      await fs.mkdir(dir, { recursive: true });
      const name = req.name || e.name + ' copy';
      const p = await uniquePath(dir, safeFile(name));
      await ensureLocal(e.path);
      noteWrite(p);
      await fs.copyFile(e.path, p);
      const d = { ...e, id: crypto.randomUUID(), name: nfc(safeFile(name)) === nfc(baseOf(p)) ? name : baseOf(p), path: p, created: now, updated: now, opened: 0, owned: true };
      delete d.uid; delete d.bm; delete d.trashed; delete d.home;
      libIndex.designs.push(d);
      try { await fs.copyFile(LIB.thumb(e.id), LIB.thumb(d.id)); } catch (_) { /* no thumbnail */ }
      d.iconAt = 0;
      await libWrite();
      designIcon(d);
      return entryOut(d);
    }
    case 'delete': {
      const e = findEntry(req.id); if (!e) return true;
      if (e.owned && req.trash !== false) { try { noteWrite(e.path); await shell.trashItem(e.path); } catch (_) { /* already gone */ } }
      libIndex.designs = libIndex.designs.filter((d) => d.id !== e.id);
      try { await fs.unlink(LIB.thumb(e.id)); } catch (_) { /* none */ }
      await libWrite();
      return true;
    }
    case 'move': {
      const ids = Array.isArray(req.ids) ? req.ids : [req.id];
      for (const id of ids) { const e = findEntry(id); if (e) e.folder = req.folder || null; }
      await libWrite();
      return true;
    }
    case 'folder': {
      if (req.action === 'create') {
        const f = { id: crypto.randomUUID(), name: String(req.name || 'New folder').slice(0, 80), created: now };
        libIndex.folders.push(f); await libWrite(); return f;
      }
      const f = libIndex.folders.find((x) => x.id === req.id);
      if (!f) return null;
      if (req.action === 'rename') f.name = String(req.name || f.name).slice(0, 80);
      if (req.action === 'delete') { libIndex.folders = libIndex.folders.filter((x) => x.id !== f.id); for (const d of libIndex.designs) if (d.folder === f.id) d.folder = null; }
      await libWrite();
      return f;
    }
    case 'relocate': {
      // Move To…: the design's file moves to a folder the person picks (it stays in Your designs)
      const e = findEntry(req.id);
      if (!e) throw new Error('That design is no longer in your library.');
      if (!(await ensureLocal(e.path))) throw new Error('This design is still in iCloud and hasn’t downloaded yet. Check that your Mac is online, then try again.');
      const target = await pickDesignPath({ name: path.basename(e.path, path.extname(e.path)), hint: libIndex.place || path.dirname(e.path), title: `Move “${e.name}” to…`, button: 'Move' });
      if (!target || target === e.path) return entryOut(e);
      const other = libIndex.designs.find((d) => d.path === target && d.id !== e.id);
      if (other) libIndex.designs = libIndex.designs.filter((d) => d !== other);
      noteWrite(e.path); noteWrite(target);
      await moveFile(e.path, target);
      followFile(e, target); e.owned = true; e.iconAt = 0;
      await libWrite();
      designIcon(e);
      watchFolders();
      return entryOut(e);
    }
    case 'locate': {
      // a design whose file was moved: point it at the file again
      const e = findEntry(req.id);
      if (!e) return null;
      const res = await dialog.showOpenDialog(win, { title: `Find “${e.name}”`, buttonLabel: 'Choose', properties: ['openFile'], filters: [{ name: 'Oholio Design', extensions: ['od', 'oholi', 'ochre'] }] });
      if (res.canceled || !res.filePaths.length) return null;
      const p = res.filePaths[0];
      const other = libIndex.designs.find((d) => d.path === p && d.id !== e.id);
      if (other) libIndex.designs = libIndex.designs.filter((d) => d !== other);
      if (!followFile(e, p)) e.path = p;
      e.iconAt = 0;
      await renameToOd(e);
      await libWrite();
      designIcon(e);
      watchFolders();
      return entryOut(e);
    }
    case 'reveal': {
      const e = req.id ? findEntry(req.id) : null;
      if (e) shell.showItemInFolder(e.path);
      else { await fs.mkdir(LIB.dir(), { recursive: true }); shell.openPath(LIB.dir()); }
      return true;
    }
    case 'tpl': return tplOp(req, now);
    case 'catalog': {
      // template categories, hidden built-ins and built-in overrides for this profile
      libIndex.catalog = req.catalog && typeof req.catalog === 'object' ? req.catalog : null;
      await libWrite();
      return libIndex.catalog;
    }
    default: throw new Error('Unknown library request');
  }
}));

/* ---------- My templates ----------
   Saved in the app's data folder as .od files with a thumbnail each. Using one starts a new design. */
const TPL = {
  dir: () => path.join(LIB.data(), 'templates'),
  file: (id) => path.join(TPL.dir(), String(id).replace(/[^a-z0-9-]/gi, '') + DESIGN_EXT),
  old: (id) => path.join(TPL.dir(), String(id).replace(/[^a-z0-9-]/gi, '') + '.oholi'),
  thumb: (id) => path.join(TPL.dir(), String(id).replace(/[^a-z0-9-]/gi, '') + '.jpg'),
};
async function tplOut(t) {
  let thumbUrl = null;
  try { await fs.access(TPL.thumb(t.id)); thumbUrl = pathToFileURL(TPL.thumb(t.id)).href + '?v=' + (t.updated || 0); } catch (_) { /* no thumbnail */ }
  return { ...t, thumbUrl };
}
/* a template's file: .od, or .oholi from before (until it's renamed) */
async function tplFile(id) {
  if ((await fileState(TPL.file(id))) !== 'missing') return TPL.file(id);
  return (await fileState(TPL.old(id))) !== 'missing' ? TPL.old(id) : TPL.file(id);
}
/* templates saved as .oholi: renamed to .od (a rename only) */
async function migrateTemplates() {
  for (const t of libIndex.templates) {
    const from = TPL.old(t.id), to = TPL.file(t.id);
    if ((await fileState(from)) !== 'here' || (await fileState(to)) !== 'missing') continue;
    try { await fs.rename(from, to); } catch (_) { /* leave it; it still opens */ }
  }
}
async function tplOp(req, now) {
  const find = (id) => libIndex.templates.find((t) => t.id === id);
  switch (req.action) {
    case 'save':
    case 'from-design': {
      let json = req.json, thumb = req.thumb || null, meta = req.meta || {};
      if (req.action === 'from-design') {
        const d = findEntry(req.designId);
        if (!d) throw new Error('That design is no longer in your library.');
        await ensureLocal(d.path);
        json = await fs.readFile(d.path);
        try { thumb = await fs.readFile(LIB.thumb(d.id)); } catch (_) { thumb = null; }
        meta = { w: d.w, h: d.h, pages: d.pages || 1 };
      }
      if (!json && !req.jsonToken) throw new Error('Nothing to save');
      let t = req.replaceId ? find(req.replaceId) : null;
      if (!t) { t = { id: crypto.randomUUID(), created: now, cat: 'mine' }; libIndex.templates.push(t); }
      Object.assign(t, { name: String(req.name || 'My template').slice(0, 120), updated: now, w: meta.w, h: meta.h, pages: meta.pages || 1 });
      if (req.cat) t.cat = String(req.cat).slice(0, 80);
      if (req.jsonToken && req.action !== 'from-design') await writeSaved(TPL.file(t.id), req);
      else await writeAtomic(TPL.file(t.id), toBuffer(json));
      // replaced: an older .oholi copy of it isn't needed (the new one was written first)
      if ((await fileState(TPL.old(t.id))) === 'here') await fs.unlink(TPL.old(t.id)).catch(() => {});
      if (thumb) await writeAtomic(TPL.thumb(t.id), toBuffer(thumb));
      else { try { await fs.unlink(TPL.thumb(t.id)); } catch (_) { /* none */ } }
      await libWrite();
      return tplOut(t);
    }
    case 'open': {
      const t = find(req.id);
      if (!t) throw new Error('That template is no longer in My templates.');
      const f = await tplFile(t.id);
      if (!(await ensureLocal(f))) throw new Error('This template is still in iCloud and hasn’t downloaded yet. Check that your Mac is online, then try again.');
      return { entry: await tplOut(t), ...(await fileForWindow(f)) };
    }
    case 'rename': {
      const t = find(req.id); if (!t) return null;
      t.name = String(req.name || t.name).slice(0, 120);
      await libWrite();
      return tplOut(t);
    }
    case 'move': {
      const ids = Array.isArray(req.ids) ? req.ids : [req.id];
      for (const id of ids) { const t = find(id); if (t) t.cat = String(req.cat || 'mine').slice(0, 80); }
      await libWrite();
      return true;
    }
    case 'delete': {
      const t = find(req.id); if (!t) return true;
      libIndex.templates = libIndex.templates.filter((x) => x.id !== t.id);
      for (const f of [TPL.file(t.id), TPL.old(t.id), TPL.thumb(t.id)]) { try { await fs.unlink(f); } catch (_) { /* gone */ } }
      await libWrite();
      return true;
    }
    default: throw new Error('Unknown template request');
  }
}

/* ---------- where designs are kept: iCloud Drive › Oholio Designs ----------
   A profile's designs folder holds its .od files and an Uploads folder; its "App Data" folder holds the
   library index, thumbnails, templates and the uploads list. Moving the library moves all of it at once.
   On the same disk a move is a rename, so it's instant and never makes a second copy. */
const ICLOUD_DRIVE = process.env.OHOLI_ICLOUD_DIR || (process.platform === 'win32' ? path.join(os.homedir(), 'iCloudDrive') : path.join(os.homedir(), 'Library', 'Mobile Documents', 'com~apple~CloudDocs'));
const STORE_BASE = 'Oholio Designs';
async function icloudAvailable() {
  if (!isMac && process.platform !== 'win32' && !process.env.OHOLI_ICLOUD_DIR) return false;
  try { return (await fs.stat(ICLOUD_DRIVE)).isDirectory(); } catch (_) { return false; }
}
const inside = (dir, p) => { const rel = path.relative(dir, p); return !rel.startsWith('..') && !path.isAbsolute(rel); };
/* iCloud may keep only a stand-in (".name.icloud") on the Mac for a file that hasn't been opened in a while */
const cloudStandIn = (p) => path.join(path.dirname(p), '.' + path.basename(p) + '.icloud');
async function fileState(p) {
  try { await fs.access(p); return 'here'; } catch (_) { /* not on this Mac */ }
  try { await fs.access(cloudStandIn(p)); return 'cloud'; } catch (_) { return 'missing'; }
}
/* make sure a file is really on this Mac, asking iCloud to download it if needed (up to a minute) */
async function ensureLocal(p) {
  const st = await fileState(p);
  if (st !== 'cloud') return st === 'here';
  if (isMac) execFile('/usr/bin/brctl', ['download', p], () => {});
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try { await fs.access(p); return true; } catch (_) { /* still downloading */ }
  }
  return false;
}
async function moveAny(from, to) {
  await fs.mkdir(path.dirname(to), { recursive: true });
  try { await fs.rename(from, to); return; } catch (err) { if (err.code !== 'EXDEV') throw err; }
  // a different disk: copy, then remove the original
  await fs.cp(from, to, { recursive: true, errorOnExist: false, force: true });
  await fs.rm(from, { recursive: true, force: true });
}
/* move one folder's contents into another; when both have the same subfolder, its contents are merged */
async function mergeInto(from, to) {
  let names = [];
  try { names = await fs.readdir(from); } catch (_) { return; }
  await fs.mkdir(to, { recursive: true });
  for (const n of names) {
    if (n === '.DS_Store') continue;
    const a = path.join(from, n), b = path.join(to, n);
    const st = await fs.stat(a).catch(() => null);
    if (!st) continue;
    const there = await fs.stat(b).catch(() => null);
    if (!there) await moveAny(a, b);
    else if (st.isDirectory() && there.isDirectory()) await mergeInto(a, b);
    else if (n !== 'index.json' && n !== 'uploads.json') await moveAny(a, await uniquePath(to, path.basename(n, path.extname(n)), path.extname(n)));
  }
  try { await fs.rmdir(from); } catch (_) { /* something stayed behind */ }
}
async function folderSize(dir, depth = 0) {
  let total = 0;
  let list = [];
  try { list = await fs.readdir(dir, { withFileTypes: true }); } catch (_) { return 0; }
  for (const d of list) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) { if (depth < 6) total += await folderSize(p, depth + 1); }
    else { try { total += (await fs.stat(p)).size; } catch (_) { /* gone */ } }
  }
  return total;
}
function placeLabel(dir) {
  if (inside(ICLOUD_DRIVE, dir)) return 'iCloud Drive › ' + path.relative(ICLOUD_DRIVE, dir).split(path.sep).join(' › ');
  const home = os.homedir();
  if (inside(home, dir)) return path.relative(home, dir).split(path.sep).join(' › ');
  return dir;
}
async function storageInfo(withSize = false) {
  const p = signedIn();
  const info = { dir: p.dir, data: p.data, label: placeLabel(p.dir), inCloud: inside(ICLOUD_DRIVE, p.dir), icloud: await icloudAvailable(), icloudTarget: placeLabel(path.join(ICLOUD_DRIVE, storeFolderName(p))) };
  if (withSize) {
    await libLoad();
    let designs = 0;
    for (const e of libIndex.designs) { if (e.owned && insideLib(e.path)) { try { designs += (await fs.stat(e.path)).size; } catch (_) { /* in iCloud only */ } } }
    info.bytes = designs + (inside(p.dir, p.data) ? 0 : await folderSize(p.data)) + await folderSize(path.join(p.dir, 'Uploads')) + (inside(p.dir, p.data) ? await folderSize(p.data) : 0);
    info.count = libIndex.designs.length;
  }
  return info;
}
const storeFolderName = (p) => (p.legacy ? STORE_BASE : `${STORE_BASE} – ${safeFile(p.username)}`);
async function moveLibrary(newRoot) {
  const p = signedIn();
  const prof = profilesDB.profiles.find((x) => x.id === p.id) || p;
  newRoot = path.resolve(newRoot);
  const oldRoot = path.resolve(p.dir), oldData = path.resolve(p.data);
  if (newRoot === oldRoot) return { ok: true, same: true };
  if (inside(oldRoot, newRoot)) return { ok: false, error: 'Pick a folder that isn’t inside your current designs folder.' };
  const newData = path.join(newRoot, 'App Data');
  return libQueue(async () => {
    await libLoad();
    upIndex = null;
    const ours = (await upLoad()).items;
    await fs.mkdir(newData, { recursive: true });
    // another library already lives there (iCloud from another Mac): its list is merged with this one
    let theirs = null;
    try { theirs = JSON.parse(await fs.readFile(path.join(newData, 'index.json'), 'utf8')); } catch (_) { theirs = null; }
    // 1. the design files this library made
    let moved = 0;
    for (const e of libIndex.designs) {
      if (!e.owned || !inside(oldRoot, e.path)) continue;
      const st = await fileState(e.path);
      if (st === 'missing') continue;
      if (st === 'cloud') await ensureLocal(e.path);
      const ext = path.extname(e.path);
      const target = await uniquePath(newRoot, path.basename(e.path, ext), ext);
      await moveAny(e.path, target);
      e.path = target; moved++;
    }
    // 2. uploads (one by one, so a name already taken there gets a new one)
    for (const it of ours) {
      const from = path.join(oldRoot, 'Uploads', it.file);
      if ((await fileState(from)) === 'missing') continue;
      await ensureLocal(from);
      const ext = path.extname(it.file);
      const to = await uniquePath(path.join(newRoot, 'Uploads'), path.basename(it.file, ext), ext);
      await moveAny(from, to);
      it.file = path.basename(to);
    }
    await mergeInto(path.join(oldRoot, 'Uploads'), path.join(newRoot, 'Uploads'));
    // 3. index, thumbnails, templates, uploads list
    if (oldData !== path.resolve(newData)) await mergeInto(oldData, newData);
    if (theirs && Array.isArray(theirs.designs)) {
      const have = new Set(libIndex.designs.map((d) => d.id));
      libIndex.designs.push(...theirs.designs.filter((d) => !have.has(d.id)));
      const hf = new Set(libIndex.folders.map((f) => f.id));
      libIndex.folders.push(...(theirs.folders || []).filter((f) => !hf.has(f.id)));
      const ht = new Set(libIndex.templates.map((t) => t.id));
      libIndex.templates.push(...(theirs.templates || []).filter((t) => !ht.has(t.id)));
    }
    prof.dir = newRoot; prof.data = newData;
    if (activeProfile && activeProfile !== prof) Object.assign(activeProfile, { dir: newRoot, data: newData });
    await libWrite();
    // uploads: this library's list plus any that was already there
    upIndex = null;
    const there = (await upLoad()).items;
    const seen = new Set();
    upIndex.items = [...ours, ...there].filter((it) => { const k = it.hash || it.id; if (seen.has(k)) return false; seen.add(k); return true; });
    await upWrite();
    await profilesWrite();
    try { await fs.rmdir(oldRoot); } catch (_) { /* other files are still there; they stay */ }
    return { ok: true, moved };
  });
}
ipcMain.handle('storage', async (_e, req = {}) => {
  signedIn();
  await profilesLoad();
  switch (req.op) {
    case 'info': return storageInfo(!!req.size);
    case 'move': {
      let root;
      if (req.to === 'icloud') {
        if (!(await icloudAvailable())) return { ok: false, error: 'iCloud Drive isn’t turned on for this Mac.', code: 'no-icloud' };
        root = path.join(ICLOUD_DRIVE, storeFolderName(signedIn()));
      } else if (req.to === 'documents') root = path.join(app.getPath('documents'), storeFolderName(signedIn()));
      else if (req.to === 'choose') {
        const res = await dialog.showOpenDialog(win, { title: 'Choose where to keep your designs', properties: ['openDirectory', 'createDirectory'], buttonLabel: 'Keep Designs Here', defaultPath: (await icloudAvailable()) ? ICLOUD_DRIVE : app.getPath('documents') });
        if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true };
        const pick = res.filePaths[0];
        root = path.basename(pick).startsWith(STORE_BASE) ? pick : path.join(pick, storeFolderName(signedIn()));
      } else if (req.to === 'path' && process.env.OHOLI_TEST_STORAGE) root = String(req.path);
      else throw new Error('Unknown storage place');
      try {
        const r = await moveLibrary(root);
        return { ...r, info: await storageInfo(true) };
      } catch (err) {
        console.error(err);
        return { ok: false, error: 'Some files couldn’t be moved: ' + (err.message || err) + '. Nothing was deleted; the files that moved are listed in your library.' };
      }
    }
    case 'reveal': { const p = signedIn(); await fs.mkdir(p.dir, { recursive: true }); shell.openPath(p.dir); return true; }
    default: throw new Error('Unknown storage request');
  }
});

/* ---------- Uploads: every picture you upload, kept for all your designs ----------
   The files go in the designs folder's Uploads folder (so they're in iCloud with everything else); the list,
   with names, dates and thumbnails, is in App Data. The same picture uploaded twice is kept once. */
const UP = {
  dir: () => path.join(LIB.dir(), 'Uploads'),
  index: () => path.join(LIB.data(), 'uploads.json'),
  thumb: (id) => path.join(LIB.data(), 'upload-thumbs', String(id).replace(/[^a-z0-9-]/gi, '') + '.jpg'),
};
const UP_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.bmp': 'image/bmp', '.svg': 'image/svg+xml' };
let upIndex = null;
async function upLoad() {
  if (upIndex) return upIndex;
  try { upIndex = JSON.parse(await fs.readFile(UP.index(), 'utf8')); } catch (_) { upIndex = null; }
  if (!upIndex || !Array.isArray(upIndex.items)) upIndex = { version: 1, items: [] };
  return upIndex;
}
async function upWrite() { await writeAtomic(UP.index(), JSON.stringify(upIndex)); }
async function upOut(it) {
  let thumbUrl = null;
  try { await fs.access(UP.thumb(it.id)); thumbUrl = pathToFileURL(UP.thumb(it.id)).href; } catch (_) { /* no thumbnail */ }
  return { id: it.id, name: it.name, added: it.added, w: it.w, h: it.h, bytes: it.bytes, thumbUrl };
}
ipcMain.handle('uploads', (_e, req = {}) => libQueue(async () => {
  signedIn();
  await upLoad();
  const now = Date.now();
  const find = (id) => upIndex.items.find((x) => x.id === id);
  switch (req.op) {
    case 'list': {
      const items = [...upIndex.items].sort((a, b) => (b.added || 0) - (a.added || 0));
      return { items: await Promise.all(items.map(upOut)) };
    }
    case 'add': {
      const buf = toBuffer(req.data);
      if (!buf.length) throw new Error('Nothing to upload');
      const hash = crypto.createHash('sha256').update(buf).digest('hex');
      let it = upIndex.items.find((x) => x.hash === hash);
      if (it) {
        // uploaded before: it moves back to the top
        it.added = now;
        if (req.thumb) await writeAtomic(UP.thumb(it.id), toBuffer(req.thumb));
        await upWrite();
        return { item: await upOut(it), existed: true };
      }
      const ext = UP_TYPES[String(req.ext || '').toLowerCase()] ? String(req.ext).toLowerCase() : '.png';
      await fs.mkdir(UP.dir(), { recursive: true });
      const file = await uniquePath(UP.dir(), safeFile(req.name || 'Photo'), ext);
      await writeAtomic(file, buf);
      it = { id: crypto.randomUUID(), name: String(req.name || 'Photo').slice(0, 160), file: path.basename(file), added: now, w: +req.w || 0, h: +req.h || 0, bytes: buf.length, hash };
      if (req.thumb) await writeAtomic(UP.thumb(it.id), toBuffer(req.thumb));
      upIndex.items.push(it);
      await upWrite();
      return { item: await upOut(it) };
    }
    case 'read': {
      const it = find(req.id);
      if (!it) throw new Error('That upload is no longer in your library.');
      const p = path.join(UP.dir(), it.file);
      if (!(await ensureLocal(p))) throw new Error('This picture is still in iCloud and hasn’t downloaded yet. Check that your Mac is online, then try again.');
      return { name: it.name, type: UP_TYPES[path.extname(p).toLowerCase()] || 'image/png', data: new Uint8Array(await fs.readFile(p)) };
    }
    case 'delete': {
      const ids = Array.isArray(req.ids) ? req.ids : [req.id];
      for (const id of ids) {
        const it = find(id); if (!it) continue;
        try { await shell.trashItem(path.join(UP.dir(), it.file)); } catch (_) { /* already gone */ }
        try { await fs.unlink(UP.thumb(it.id)); } catch (_) { /* none */ }
        upIndex.items = upIndex.items.filter((x) => x.id !== id);
      }
      await upWrite();
      return true;
    }
    default: throw new Error('Unknown uploads request');
  }
}));

/* ---------- updates ----------
   New versions are published on GitHub (mjdesigns-dev/oholio-design › Releases). Each launch asks GitHub for
   the newest release. Installing downloads the Mac zip, checks it byte for byte against the release's
   checksum, unpacks it, and swaps it in for this copy once the app has quit, then opens the new version.
   The app isn't signed by Apple, so it can't use the usual macOS updater; a copy downloaded by the app itself
   isn't quarantined, so macOS opens the new version without asking again. On Windows, electron-updater
   downloads the new installer and runs it quietly. */
const UPDATE_OWNER = 'mjdesigns-dev', UPDATE_REPO = 'oholio-design';
const DOWNLOAD_PAGE = `https://${UPDATE_OWNER}.github.io/${UPDATE_REPO}/`;
const UPDATE_API = process.env.OHOLI_UPDATE_API || `https://api.github.com/repos/${UPDATE_OWNER}/${UPDATE_REPO}/releases/latest`;
const UA = { 'User-Agent': 'Oholio-Design' };
let updateFound = null, updateBusy = false;
function newerVersion(a, b) {
  const x = String(a).split(/[.-]/).map((n) => parseInt(n, 10) || 0), y = String(b).split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
  return false;
}
function appVersion() { return process.env.OHOLI_TEST_VERSION || app.getVersion(); }
function bundlePath() {
  if (process.env.OHOLI_TEST_BUNDLE) return process.env.OHOLI_TEST_BUNDLE;
  const m = app.getPath('exe').match(/^(.*?\.app)\/Contents\/MacOS\//);
  return m ? m[1] : null;
}
function selfUpdate() {
  if (process.platform === 'win32') return app.isPackaged ? { ok: true, win: true } : { ok: false, why: 'dev' };
  if (!process.env.OHOLI_TEST_BUNDLE && (!isMac || !app.isPackaged)) return { ok: false, why: 'dev' };
  const b = bundlePath();
  if (!b) return { ok: false, why: 'dev' };
  if (/\/AppTranslocation\//.test(b) || b.startsWith('/Volumes/')) return { ok: false, why: 'not-installed' };
  try { fsSync.accessSync(path.dirname(b), fsSync.constants.W_OK); fsSync.accessSync(b, fsSync.constants.W_OK); } catch (_) { return { ok: false, why: 'permission' }; }
  return { ok: true, bundle: b };
}
const runTool = (cmd, args) => new Promise((res, rej) => execFile(cmd, args, { timeout: 300000, maxBuffer: 1 << 20 }, (err, out) => (err ? rej(err) : res(String(out)))));
async function checkForUpdate() {
  if (!app.isPackaged && !process.env.OHOLI_UPDATE_API) return { state: 'none', version: appVersion(), dev: true };
  const r = await net.fetch(UPDATE_API, { headers: { ...UA, Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20000) });
  if (r.status === 404) return { state: 'none', version: appVersion() };
  if (!r.ok) throw new Error('GitHub answered ' + r.status);
  const j = await r.json();
  const v = String(j.tag_name || '').replace(/^v/i, '');
  if (!v || !newerVersion(v, appVersion())) return { state: 'none', version: appVersion() };
  const assets = Array.isArray(j.assets) ? j.assets : [];
  const win = process.platform === 'win32';
  const zip = win ? assets.find((a) => /\.exe$/i.test(a.name)) : assets.find((a) => /\.zip$/i.test(a.name) && /mac/i.test(a.name)) || assets.find((a) => /\.zip$/i.test(a.name));
  const yml = assets.find((a) => (win ? /^latest\.yml$/i : /^latest-mac\.yml$/i).test(a.name));
  updateFound = { version: v, notes: String(j.body || '').slice(0, 2000), zip: zip?.browser_download_url || null, size: zip?.size || 0, zipName: zip?.name || '', yml: yml?.browser_download_url || null, page: DOWNLOAD_PAGE };
  const can = selfUpdate();
  const has = !!updateFound.zip && !!updateFound.yml;
  return { state: 'available', version: v, current: appVersion(), notes: updateFound.notes, size: updateFound.size, canInstall: can.ok && has, why: can.ok ? (has ? null : 'no-zip') : can.why, page: DOWNLOAD_PAGE };
}
/* the release's own checksum for the zip (electron-builder writes it into latest-mac.yml) */
async function expectedSha512(name) {
  const r = await net.fetch(updateFound.yml, { headers: UA, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('The update’s checksum didn’t download (' + r.status + ').');
  const text = await r.text();
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*-?\s*url:\s*(.+?)\s*$/);
    if (m && m[1].replace(/^['"]|['"]$/g, '') === name) {
      for (let k = i + 1; k < Math.min(lines.length, i + 4); k++) { const s = lines[k].match(/^\s*sha512:\s*(\S+)/); if (s) return s[1]; }
    }
  }
  const top = text.match(/^path:\s*(.+)$/m), sum = text.match(/^sha512:\s*(\S+)/m);
  if (top && sum && top[1].trim() === name) return sum[1];
  throw new Error('The update’s checksum is missing, so it wasn’t installed.');
}
const SWAP_SCRIPT = `#!/bin/bash
# Oholio Design update: waits for the app to quit, swaps in the new version, opens it.
PID="$1"; OLD="$2"; NEW="$3"; TMP="$4"
for i in $(seq 1 600); do kill -0 "$PID" 2>/dev/null || break; sleep 0.2; done
BAK="$OLD.previous-version"
rm -rf "$BAK"
if mv "$OLD" "$BAK"; then
  if mv "$NEW" "$OLD" 2>/dev/null || ditto "$NEW" "$OLD"; then
    rm -rf "$BAK"
  else
    rm -rf "$OLD"; mv "$BAK" "$OLD"
  fi
fi
xattr -dr com.apple.quarantine "$OLD" 2>/dev/null
[ -n "$OHOLI_UPDATE_NO_OPEN" ] || open "$OLD"
rm -rf "$TMP"
`;
async function installUpdate(sender) {
  if (updateBusy) return { ok: false, error: 'An update is already being installed.' };
  if (!updateFound || !updateFound.zip) return { ok: false, error: 'There’s no update to install. Check for updates first.' };
  const can = selfUpdate();
  if (!can.ok) return { ok: false, why: can.why, page: DOWNLOAD_PAGE };
  const progress = (m) => { try { sender.send('update-progress', m); } catch (_) { /* window closed */ } };
  updateBusy = true;
  if (can.win) return installUpdateWindows(progress);
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'oholio-update-'));
  try {
    const want = await expectedSha512(updateFound.zipName);
    const r = await net.fetch(updateFound.zip, { headers: { ...UA, Accept: 'application/octet-stream' } });
    if (!r.ok || !r.body) throw new Error('The download didn’t start (GitHub answered ' + r.status + ').');
    const total = +r.headers.get('content-length') || updateFound.size || 0;
    const zipPath = path.join(tmp, 'update.zip');
    const fh = await fs.open(zipPath, 'w');
    const hash = crypto.createHash('sha512');
    let got = 0, last = 0;
    try {
      const reader = r.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        hash.update(value); await fh.write(value); got += value.length;
        if (Date.now() - last > 120) { last = Date.now(); progress({ phase: 'download', got, total }); }
      }
    } finally { await fh.close(); }
    progress({ phase: 'download', got, total: total || got });
    if (hash.digest('base64') !== want) throw new Error('The download didn’t match the release exactly, so it wasn’t installed. Try again.');
    progress({ phase: 'install' });
    const out = path.join(tmp, 'unpacked');
    await fs.mkdir(out);
    if (process.env.OHOLI_UPDATE_UNZIP) await runTool(process.env.OHOLI_UPDATE_UNZIP, ['-q', zipPath, '-d', out]);
    else await runTool('/usr/bin/ditto', ['-x', '-k', zipPath, out]);
    const name = (await fs.readdir(out)).find((n) => n.endsWith('.app'));
    if (!name) throw new Error('The download didn’t contain the app.');
    const fresh = path.join(out, name);
    if (isMac) {
      const v = (await runTool('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', path.join(fresh, 'Contents', 'Info.plist')])).trim();
      if (v !== updateFound.version) throw new Error(`The download is version ${v}, not ${updateFound.version}.`);
      await runTool('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', fresh]).catch(() => {});
    }
    const script = path.join(tmp, 'swap.sh');
    await fs.writeFile(script, SWAP_SCRIPT, { mode: 0o755 });
    spawn('/bin/bash', [script, String(process.pid), can.bundle, fresh, tmp], { detached: true, stdio: 'ignore' }).unref();
    progress({ phase: 'restart' });
    setTimeout(() => { allowClose = true; quitting = true; app.quit(); }, 600);
    return { ok: true };
  } catch (err) {
    updateBusy = false;
    fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
    const m = String(err && err.message || err);
    return { ok: false, error: AI_CONN_ERR.test(m) ? 'Couldn’t reach GitHub to download the update. Check your internet connection.' : m };
  }
}
/* Windows: electron-updater downloads the new installer (checked against the release's latest.yml) and runs it */
async function installUpdateWindows(progress) {
  try {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.removeAllListeners('download-progress');
    autoUpdater.on('download-progress', (p) => progress({ phase: 'download', got: p.transferred || 0, total: p.total || 0 }));
    const r = await autoUpdater.checkForUpdates();
    if (!r || !r.updateInfo || !newerVersion(r.updateInfo.version, appVersion())) throw new Error('There’s no newer version to install.');
    await autoUpdater.downloadUpdate();
    progress({ phase: 'restart' });
    setTimeout(() => { allowClose = true; quitting = true; autoUpdater.quitAndInstall(true, true); }, 600);
    return { ok: true };
  } catch (err) {
    updateBusy = false;
    const m = String(err && err.message || err);
    return { ok: false, error: AI_CONN_ERR.test(m) ? 'Couldn’t reach GitHub to download the update. Check your internet connection.' : m };
  }
}
ipcMain.handle('update', async (e, req = {}) => {
  switch (req.op) {
    case 'info': return { version: appVersion(), page: DOWNLOAD_PAGE, packaged: app.isPackaged };
    case 'check':
      try { return await checkForUpdate(); } catch (err) {
        const m = String(err && err.message || err);
        return { state: 'error', error: AI_CONN_ERR.test(m) || /Timeout/i.test(m) ? 'Couldn’t reach GitHub to check for updates. Check your internet connection.' : 'Couldn’t check for updates: ' + m };
      }
    case 'install': return installUpdate(e.sender);
    case 'page': shell.openExternal(DOWNLOAD_PAGE); return true;
    default: throw new Error('Unknown update request');
  }
});

/* ---------- profiles ----------
   Each person on this Mac signs in with a username and password. A profile has its own designs folder
   (iCloud Drive › Oholio Designs, or Oholio Designs – <name>; older ones start in Documents › Oholi Designs)
   and its own index, thumbnails, templates and uploads.
   Passwords are stored only as salted scrypt hashes. The first profile keeps the designs made before profiles existed. */
const PROFILES_FILE = () => path.join(app.getPath('userData'), 'profiles.json');
const PROFILE_COLORS = ['#0b8433', '#08702b', '#19b34d', '#06501f', '#10933c', '#22c358'];
let profilesDB = null;
let activeProfile = null;
let autoSignInChecked = false;
function signedIn() { if (!activeProfile) throw new Error('Sign in to a profile first.'); return activeProfile; }
async function profilesLoad() {
  if (profilesDB) return profilesDB;
  try { profilesDB = JSON.parse(await fs.readFile(PROFILES_FILE(), 'utf8')); } catch (_) { profilesDB = null; }
  if (!profilesDB || !Array.isArray(profilesDB.profiles)) profilesDB = { version: 1, profiles: [], keep: null };
  // paths saved by Oholi pointed into its old data folder, which is now Oholio Design's
  const old = path.join(app.getPath('appData'), 'Oholi') + path.sep, now = app.getPath('userData') + path.sep;
  let fixed = false;
  for (const p of profilesDB.profiles) for (const k of ['data', 'dir']) {
    if (typeof p[k] === 'string' && p[k].startsWith(old) && old !== now) { p[k] = now + p[k].slice(old.length); fixed = true; }
  }
  // profile pictures made with earlier colors (the blues, then the first greens) take the matching new green
  const OLD_COLORS = [['#5465ff', '#3f4ff0', '#788bff', '#2b34b8', '#6d5efc', '#9bb1ff'], ['#08875a', '#03604a', '#12b47a', '#04573b', '#038d6e', '#2fbf86']];
  for (const p of profilesDB.profiles) {
    for (const set of OLD_COLORS) {
      const i = set.indexOf(String(p.color || '').toLowerCase());
      if (i >= 0) { p.color = PROFILE_COLORS[i]; fixed = true; }
    }
  }
  if (fixed) await profilesWrite();
  return profilesDB;
}
async function profilesWrite() { await writeAtomic(PROFILES_FILE(), JSON.stringify(profilesDB, null, 1)); }
const scryptKey = (pw, salt) => new Promise((res, rej) => crypto.scrypt(String(pw), salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? rej(e) : res(k))));
async function hashPassword(pw) { const salt = crypto.randomBytes(16); return { salt: salt.toString('hex'), hash: (await scryptKey(pw, salt)).toString('hex') }; }
async function passwordOk(p, pw) {
  const k = await scryptKey(pw, Buffer.from(p.salt, 'hex'));
  const h = Buffer.from(p.hash, 'hex');
  return h.length === k.length && crypto.timingSafeEqual(h, k);
}
const publicProfile = (p) => (p ? { id: p.id, username: p.username, color: p.color, created: p.created, hasHint: !!p.hint, legacy: !!p.legacy, dir: p.dir, inCloud: inside(ICLOUD_DRIVE, p.dir) } : null);
const cleanUsername = (u) => String(u || '').replace(/\s+/g, ' ').trim();
function usernameProblem(u, except = null) {
  if (u.length < 2) return 'Use at least 2 characters for the username.';
  if (u.length > 24) return 'Keep the username to 24 characters or fewer.';
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._'-]*$/u.test(u)) return 'Use letters, numbers, spaces, dots, dashes or underscores.';
  if (profilesDB.profiles.some((p) => p.id !== except && p.username.toLowerCase() === u.toLowerCase())) return 'That username is already on this Mac.';
  return null;
}
const passwordProblem = (pw) => (String(pw || '').length < 4 ? 'Use at least 4 characters for the password.' : null);
async function setActiveProfile(p) {
  await libQueue(async () => { activeProfile = p || null; libIndex = null; upIndex = null; watchFolders(); });
}
ipcMain.handle('profile', async (_e, req = {}) => {
  await profilesLoad();
  const find = (id) => profilesDB.profiles.find((p) => p.id === id);
  switch (req.op) {
    case 'state': {
      if (!autoSignInChecked) {
        autoSignInChecked = true;
        const k = profilesDB.keep && find(profilesDB.keep);
        if (k && !activeProfile) await setActiveProfile(k);
      }
      return { profiles: profilesDB.profiles.map(publicProfile), current: publicProfile(activeProfile) };
    }
    case 'create': {
      const username = cleanUsername(req.username);
      const bad = usernameProblem(username) || passwordProblem(req.password);
      if (bad) return { error: bad };
      const id = crypto.randomUUID();
      const first = profilesDB.profiles.length === 0;
      let dir, data;
      const legacyDir = path.join(app.getPath('documents'), 'Oholi Designs');
      if (first && fsSync.existsSync(legacyDir)) {
        // the first profile keeps everything made before profiles existed (it can move to iCloud later)
        dir = legacyDir;
        data = path.join(app.getPath('userData'), 'library');
      } else {
        // a new library starts in iCloud Drive › Oholio Designs when iCloud Drive is on, otherwise in Documents
        const base = (await icloudAvailable()) ? ICLOUD_DRIVE : app.getPath('documents');
        dir = first ? path.join(base, STORE_BASE) : await uniquePath(base, `${STORE_BASE} – ${safeFile(username)}`, '');
        data = path.join(dir, 'App Data');
      }
      const p = { id, username, color: PROFILE_COLORS[profilesDB.profiles.length % PROFILE_COLORS.length], created: Date.now(), hint: String(req.hint || '').slice(0, 120), dir, data, legacy: first, ...(await hashPassword(req.password)) };
      profilesDB.profiles.push(p);
      profilesDB.keep = req.keep ? id : null;
      await profilesWrite();
      await setActiveProfile(p);
      return { profile: publicProfile(p) };
    }
    case 'signin': {
      const p = find(req.id);
      if (!p) return { error: 'That profile is no longer on this Mac.' };
      if (!(await passwordOk(p, req.password))) return { error: 'That password doesn’t match.' };
      profilesDB.keep = req.keep ? p.id : (profilesDB.keep === p.id ? null : profilesDB.keep);
      await profilesWrite();
      await setActiveProfile(p);
      return { profile: publicProfile(p) };
    }
    case 'signout': {
      if (activeProfile && profilesDB.keep === activeProfile.id) { profilesDB.keep = null; await profilesWrite(); }
      await setActiveProfile(null);
      return true;
    }
    case 'hint': { const p = find(req.id); return { hint: p?.hint || '' }; }
    case 'password': {
      const p = activeProfile && find(activeProfile.id);
      if (!p) return { error: 'Sign in first.' };
      if (!(await passwordOk(p, req.current))) return { error: 'Your current password doesn’t match.' };
      const bad = passwordProblem(req.next);
      if (bad) return { error: bad };
      Object.assign(p, await hashPassword(req.next));
      if (req.hint != null) p.hint = String(req.hint).slice(0, 120);
      await profilesWrite();
      return { ok: true };
    }
    case 'delete': {
      const p = activeProfile && find(activeProfile.id);
      if (!p) return { error: 'Sign in first.' };
      if (!(await passwordOk(p, req.password))) return { error: 'That password doesn’t match.' };
      await setActiveProfile(null);
      // designs and the profile's data go to the Trash, so they can still be recovered
      for (const target of [p.dir, p.data]) { try { await fs.access(target); await shell.trashItem(target); } catch (_) { /* nothing there */ } }
      profilesDB.profiles = profilesDB.profiles.filter((x) => x.id !== p.id);
      if (profilesDB.keep === p.id) profilesDB.keep = null;
      await profilesWrite();
      return { ok: true };
    }
    default: throw new Error('Unknown profile request');
  }
});

/* ---------- files that ship inside the app (the text reader's engine and model) ---------- */
ipcMain.handle('asset', async (_e, name) => {
  const rel = String(name || '');
  if (!/^[a-z0-9._/-]+$/i.test(rel) || rel.includes('..')) throw new Error('Not an Oholio Design asset');
  return new Uint8Array(await fs.readFile(path.join(__dirname, 'src', 'vendor', rel)));
});

/* ---------- images Chromium can't open (HEIC from iPhones, PDF, TIFF): macOS converts them with sips ---------- */
ipcMain.handle('convert-image', async (_e, { data, name }) => {
  if (!isMac) throw new Error('Only the Mac app can convert this kind of file.');
  const { execFile } = require('child_process');
  const os = require('os');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oholi-'));
  const ext = (path.extname(String(name || '')) || '.img').toLowerCase().replace(/[^.a-z0-9]/g, '');
  const src = path.join(dir, 'in' + ext), out = path.join(dir, 'out.png');
  try {
    await fs.writeFile(src, toBuffer(data));
    await new Promise((res, rej) => execFile('/usr/bin/sips', ['-s', 'format', 'png', src, '--out', out], { timeout: 30000 }, (err) => (err ? rej(err) : res())));
    return new Uint8Array(await fs.readFile(out));
  } finally { fs.rm(dir, { recursive: true, force: true }).catch(() => {}); }
});

/* ---------- AI Image: shared bits ---------- */
const aiJobs = new Map();
const AI_CONN_ERR = /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|Failed to fetch|fetch failed|net::ERR_(CONNECTION|EMPTY|NAME|INTERNET|NETWORK|TUNNEL|PROXY|ADDRESS|TIMED_OUT|SSL|CERT)/i;

/* ---------- AI Image in the cloud: OpenAI GPT Image 2.5 (the model behind ChatGPT's pictures) ----------
   Uses the person's own API key, billed per picture by OpenAI. The key is kept in a private file in
   Oholio Design's app data (readable only by this Mac user) and never handed back to the window. */
const OPENAI_API = (process.env.OHOLI_OPENAI_API || 'https://api.openai.com/v1').replace(/\/+$/, '');
const OPENAI_MODELS = ['gpt-image-2.5-flare', 'gpt-image-2.5-sunburst'];
// standard API prices per 1M tokens (text in, image in, image out), used to show what each picture cost
const OPENAI_PRICE = { text: 5, imageIn: 8, imageOut: 30 };
// the text models that read designs and lay new ones out (October 2026), with their prices per 1M tokens
const OPENAI_TEXT_MODELS = { 'gpt-6-sol': { in: 2, out: 10 }, 'gpt-6-luna': { in: 0.1, out: 0.5 }, 'gpt-5.6-terra': { in: 2.5, out: 15 }, 'gpt-5.5': { in: 5, out: 30 } };
const OPENAI_TEXT_FALLBACK = ['gpt-6-sol', 'gpt-5.6-terra', 'gpt-5.5'];
/* JSON from a model's answer, even if it wrapped it in a code fence or added a sentence */
function parseModelJSON(t) {
  t = String(t || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(t); } catch (_) { /* look for the outermost object */ }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
  throw new Error('The answer wasn’t readable. Try again.');
}
const secretsPath = () => path.join(app.getPath('userData'), 'keys.json');
async function readSecrets() { try { return JSON.parse(await fs.readFile(secretsPath(), 'utf8')) || {}; } catch (_) { return {}; } }
async function getSecret(name) { return String((await readSecrets())[name] || ''); }
async function setSecret(name, value) {
  const s = await readSecrets();
  if (value) s[name] = value; else delete s[name];
  await fs.mkdir(path.dirname(secretsPath()), { recursive: true });
  await fs.writeFile(secretsPath(), JSON.stringify(s, null, 1), { mode: 0o600 });
  try { await fs.chmod(secretsPath(), 0o600); } catch (_) { /* best effort */ }
}
const keyHint = (k) => (k ? '…' + k.slice(-4) : '');
function openaiError(status, body) {
  let msg = '', code = '', type = '';
  try { const j = JSON.parse(body); msg = j.error?.message || ''; code = j.error?.code || ''; type = j.error?.type || ''; } catch (_) { msg = String(body || '').slice(0, 200); }
  const all = `${msg} ${code} ${type}`;
  if (status === 401 || /invalid_api_key|incorrect api key/i.test(all)) return { error: 'OpenAI didn’t accept the API key. Check that you copied the whole key, or create a new one and use Change key.', code: 'bad-key' };
  if (/verif/i.test(all)) return { error: 'OpenAI needs to verify your organization before its image models work. On platform.openai.com open Settings › Organization › General and click Verify Organization. It can take up to 30 minutes to start working after that.', code: 'verify' };
  if (/insufficient_quota|billing|credit|quota/i.test(all)) return { error: 'Your OpenAI account is out of credit. Add some on platform.openai.com under Settings › Billing, then try again.', code: 'credit' };
  if (status === 429) return { error: 'OpenAI is busy right now (rate limit). Wait a moment and try again.', code: 'rate' };
  if (/moderation|safety|content_policy/i.test(all)) return { error: 'OpenAI’s safety filter turned this prompt down. Try describing it a different way.', code: 'blocked' };
  if (status === 404 && /model/i.test(all)) return { error: 'Your OpenAI account can’t use GPT Image 2.5 yet. Verify your organization (Settings › Organization › General) and make sure the account has credit.', code: 'model' };
  return { error: 'OpenAI: ' + (msg || 'answered ' + status), code: 'other' };
}
async function openaiCheckKey(key) {
  const r = await net.fetch(`${OPENAI_API}/models/${OPENAI_MODELS[0]}`, { headers: { Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(15000) });
  if (r.ok || r.status === 404) return { ok: true };       // 404: the key works, the model may need verification
  return { ok: false, ...openaiError(r.status, await r.text().catch(() => '')) };
}
async function aiOpenAI(e, req) {
  const send = (msg) => { try { e.sender.send('ai-progress', msg); } catch (_) { /* window closed */ } };
  try {
    switch (req.op) {
      case 'status': {
        const key = await getSecret('openai');
        if (!key) return { ok: false, needsKey: true };
        const c = await openaiCheckKey(key);
        return c.ok ? { ok: true, hasKey: true, keyHint: keyHint(key) } : { ok: false, hasKey: true, keyHint: keyHint(key), ...c };
      }
      case 'setKey': {
        const key = String(req.key || '').trim();
        if (!key) { await setSecret('openai', ''); return { ok: true, needsKey: true }; }
        if (!/^sk-[A-Za-z0-9_-]{20,}$/.test(key)) return { ok: false, error: 'That doesn’t look like an OpenAI API key. It starts with “sk-”.' };
        const c = await openaiCheckKey(key);
        if (!c.ok) return c;
        await setSecret('openai', key);
        return { ok: true, hasKey: true, keyHint: keyHint(key) };
      }
      case 'generate': {
        const key = await getSecret('openai');
        if (!key) return { ok: false, error: 'Add your OpenAI API key first.', code: 'no-key' };
        const ctl = new AbortController(); aiJobs.set(req.job, ctl);
        const model = OPENAI_MODELS.includes(req.model) ? req.model : OPENAI_MODELS[0];
        const quality = ['low', 'medium', 'high', 'xhigh', 'max'].includes(req.quality) ? req.quality : 'medium';
        const body = { model, prompt: req.prompt, size: `${req.width}x${req.height}`, quality, n: 1, output_format: 'png', background: req.transparent ? 'transparent' : 'opaque' };
        // reference images (like attaching pictures in ChatGPT) go to the edits endpoint, up to 16, as data URLs
        const refs = Array.isArray(req.refs) ? req.refs.filter((f) => f && f.bytes && f.bytes.length).slice(0, 16) : [];
        if (refs.length) body.images = refs.map((f) => ({ image_url: `data:${f.type === 'image/png' ? 'image/png' : 'image/jpeg'};base64,${Buffer.from(f.bytes).toString('base64')}` }));
        else body.moderation = 'auto';
        // a mask (transparent where to change) limits an edit to part of the picture, like cleaning text off a photo
        if (refs.length && req.mask && req.mask.bytes) body.mask = { image_url: `data:image/png;base64,${Buffer.from(req.mask.bytes).toString('base64')}` };
        send({ job: req.job, phase: 'cloud', refs: refs.length });
        const post = (b) => net.fetch(`${OPENAI_API}/images/${refs.length ? 'edits' : 'generations'}`, {
          method: 'POST', body: JSON.stringify(b), headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
          signal: AbortSignal.any([ctl.signal, AbortSignal.timeout(6 * 60 * 1000)]),
        });
        let r = await post(body);
        let text = await r.text();
        if (!r.ok && body.mask && r.status === 400 && /mask/i.test(text)) { delete body.mask; r = await post(body); text = await r.text(); }
        if (!r.ok) return { ok: false, ...openaiError(r.status, text) };
        const j = JSON.parse(text);
        const image = j.data && j.data[0] && j.data[0].b64_json;
        if (!image) return { ok: false, error: 'OpenAI finished without a picture. Try again.' };
        // what it cost, from OpenAI's token counts when the answer includes them (the window estimates otherwise)
        let cost = null;
        if (j.usage && (j.usage.output_tokens || j.usage.input_tokens)) {
          const u = j.usage, d = u.input_tokens_details || {};
          const textIn = d.text_tokens ?? (d.image_tokens != null ? Math.max(0, (u.input_tokens || 0) - d.image_tokens) : u.input_tokens ?? 0);
          cost = Math.round(((textIn * OPENAI_PRICE.text) + ((d.image_tokens || 0) * OPENAI_PRICE.imageIn) + ((u.output_tokens || 0) * OPENAI_PRICE.imageOut)) / 1e6 * 10000) / 10000;
        }
        return { ok: true, image, cost, size: j.size || body.size, model, refs: refs.length };
      }
      case 'chat': {
        // a text model that reads the description (and pictures) and answers in JSON: AI Image's prompt writer
        const key = await getSecret('openai');
        if (!key) return { ok: false, error: 'Add your OpenAI API key first (AI Image › Settings & API key).', code: 'no-key' };
        const ctl = new AbortController(); if (req.job) aiJobs.set(req.job, ctl);
        const images = Array.isArray(req.images) ? req.images.filter((f) => f && f.bytes && f.bytes.length).slice(0, 6) : [];
        const content = [{ type: 'text', text: String(req.prompt || '') }, ...images.map((f) => ({ type: 'image_url', image_url: { url: `data:${f.type === 'image/png' ? 'image/png' : 'image/jpeg'};base64,${Buffer.from(f.bytes).toString('base64')}`, detail: 'high' } }))];
        const messages = [{ role: 'system', content: String(req.system || '') }, { role: 'user', content }];
        const tryModels = [...new Set([OPENAI_TEXT_MODELS[req.model] ? req.model : OPENAI_TEXT_FALLBACK[0], ...OPENAI_TEXT_FALLBACK])];
        let last = null;
        for (const model of tryModels) {
          send({ job: req.job, phase: 'thinking', model });
          const r = await net.fetch(`${OPENAI_API}/chat/completions`, {
            method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
            body: JSON.stringify({ model, messages, response_format: { type: 'json_object' }, max_completion_tokens: Math.min(32000, +req.maxTokens || 16000) }),
            signal: AbortSignal.any([ctl.signal, AbortSignal.timeout(5 * 60 * 1000)]),
          });
          const text = await r.text();
          if (!r.ok) {
            last = { ok: false, ...openaiError(r.status, text) };
            // this account can't use that model: try the next one
            if ((r.status === 404 || r.status === 400) && /model/i.test(text) && !/image/i.test(text)) continue;
            if (last.code === 'model') last.error = 'OpenAI didn’t accept the request: ' + (JSON.parse(text || '{}').error?.message || r.status);
            return last;
          }
          const j = JSON.parse(text);
          const msg = j.choices && j.choices[0] && j.choices[0].message;
          if (msg && msg.refusal) return { ok: false, error: 'OpenAI declined this one: ' + msg.refusal, code: 'blocked' };
          let json = null;
          try { json = parseModelJSON(msg && msg.content); } catch (_) { /* reported below */ }
          if (!json || typeof json !== 'object') {
            const cut = j.choices && j.choices[0] && j.choices[0].finish_reason === 'length';
            return { ok: false, error: cut ? 'OpenAI ran out of room before it finished. Try again (a shorter description helps).' : 'OpenAI’s answer couldn’t be read. Try again.' };
          }
          const P = OPENAI_TEXT_MODELS[model] || { in: 2.5, out: 15 };
          const u = j.usage || {};
          const cost = Math.round((((u.prompt_tokens || 0) * P.in) + ((u.completion_tokens || 0) * P.out)) / 1e6 * 10000) / 10000;
          return { ok: true, json, model, cost, usage: u };
        }
        return last || { ok: false, error: 'No OpenAI text model was available.' };
      }
      case 'cancel': { aiJobs.get(req.job)?.abort(); return { ok: true }; }
      default: throw new Error('Unknown AI request');
    }
  } catch (err) {
    const m = String(err && err.message || err);
    if (/aborted|AbortError/i.test(m) && !/timeout/i.test(m)) return { ok: false, error: 'Stopped.' };
    if (/TimeoutError|due to timeout/i.test(m)) return { ok: false, error: 'OpenAI took longer than 6 minutes, so Oholio Design stopped waiting. Try again, or pick a lower quality.' };
    if (AI_CONN_ERR.test(m)) return { ok: false, error: 'Couldn’t reach OpenAI. Check your internet connection.' };
    return { ok: false, error: m };
  } finally {
    if (req.op === 'generate' || req.op === 'chat') aiJobs.delete(req.job);
  }
}
ipcMain.handle('ai', (e, req = {}) => aiOpenAI(e, req));

/* ---------- Photos: free photo search on Unsplash and Pixabay ----------
   Each library gives a free key (pasted in the Photos panel). Searches are cached for 24 hours (Pixabay's
   rule); a photo is downloaded at full size only when it goes into a design, and Unsplash is told about
   that download, as its API guidelines ask. */
const STOCK_UTM = 'utm_source=oholi&utm_medium=referral';
const STOCK_HOSTS = { unsplash: process.env.OHOLI_UNSPLASH_API || 'https://api.unsplash.com', pixabay: process.env.OHOLI_PIXABAY_API || 'https://pixabay.com/api/' };
const stockCache = new Map();
const withUtm = (u) => (u ? u + (u.includes('?') ? '&' : '?') + STOCK_UTM : '');
async function stockGet(url, headers = {}, cache = true) {
  const hit = cache && stockCache.get(url);
  if (hit && Date.now() - hit.t < 24 * 3600e3) return hit.data;
  const r = await net.fetch(url, { headers, signal: AbortSignal.timeout(20000) });
  const text = await r.text();
  if (!r.ok) {
    let msg = text; try { const j = JSON.parse(text); msg = (j.errors && j.errors.join(' ')) || j.error || text; } catch (_) { /* plain text */ }
    throw Object.assign(new Error(String(msg).replace(/^\[ERROR \d+\]\s*/, '').slice(0, 200) || 'answered ' + r.status), { status: r.status });
  }
  const data = JSON.parse(text);
  if (cache) {
    stockCache.set(url, { t: Date.now(), data });
    if (stockCache.size > 300) stockCache.delete(stockCache.keys().next().value);
  }
  return data;
}
function stockError(err, source) {
  const name = source === 'unsplash' ? 'Unsplash' : 'Pixabay';
  const m = String(err && err.message || err);
  if (err && (err.status === 401 || /invalid|access token|OAuth/i.test(m))) return `${name} didn’t accept the key. Check it under API keys at the bottom of Photos.`;
  if (err && (err.status === 429 || (err.status === 403 && /rate limit/i.test(m)))) return source === 'unsplash' ? 'Unsplash allows 50 searches an hour on a new key. Try again later, or search Pixabay for now.' : 'Pixabay needs a short break (100 searches a minute). Try again in a moment.';
  if (AI_CONN_ERR.test(m) || /TimeoutError|due to timeout/i.test(m)) return `Couldn’t reach ${name}. Check your internet connection.`;
  return `${name}: ${m}`;
}
async function stockSearch({ source, q = '', page = 1, kind = 'photo', orient = 'all', key }) {
  q = String(q || '').trim().slice(0, 100);
  if (source === 'unsplash') {
    const per = 24;
    const params = new URLSearchParams({ page: String(page), per_page: String(per) });
    let url;
    if (q) {
      params.set('query', q); params.set('content_filter', 'high');
      if (orient !== 'all') params.set('orientation', orient === 'square' ? 'squarish' : orient);
      url = `${STOCK_HOSTS.unsplash}/search/photos?${params}`;
    } else url = `${STOCK_HOSTS.unsplash}/photos?${params}`;
    const j = await stockGet(url, { Authorization: 'Client-ID ' + key, 'Accept-Version': 'v1' });
    const list = Array.isArray(j) ? j : (j.results || []);
    const items = list.filter((p) => p && p.urls && !p.premium && !/plus\.unsplash\.com/.test(p.urls.raw || '')).map((p) => ({
      id: 'u-' + p.id, source: 'unsplash', w: p.width, h: p.height, color: p.color || '#ddd',
      thumb: p.urls.small, alt: p.alt_description || p.description || '',
      author: (p.user && p.user.name) || 'Unsplash', authorUrl: withUtm(p.user && p.user.links && p.user.links.html), pageUrl: withUtm(p.links && p.links.html),
      full: p.urls.raw ? p.urls.raw + (p.urls.raw.includes('?') ? '&' : '?') + 'w=2400&q=85&fm=jpg&fit=max' : p.urls.full, track: p.links && p.links.download_location,
    }));
    const hasMore = Array.isArray(j) ? list.length === per : page < (j.total_pages || 0);
    return { items, hasMore };
  }
  const per = 30;
  const params = new URLSearchParams({ key, page: String(page), per_page: String(per), safesearch: 'true', order: 'popular', image_type: ['photo', 'illustration', 'vector'].includes(kind) ? kind : 'photo' });
  if (q) params.set('q', q);
  if (orient === 'landscape') params.set('orientation', 'horizontal'); else if (orient === 'portrait') params.set('orientation', 'vertical');
  const j = await stockGet(`${STOCK_HOSTS.pixabay}?${params}`);
  let hits = j.hits || [];
  if (orient === 'square') hits = hits.filter((h) => h.imageWidth && Math.abs(h.imageWidth / h.imageHeight - 1) < 0.18);
  const items = hits.map((h) => ({
    id: 'p-' + h.id, source: 'pixabay', w: h.imageWidth || h.webformatWidth, h: h.imageHeight || h.webformatHeight, color: '#e8ebf5',
    thumb: String(h.webformatURL || h.previewURL || '').replace('_640', '_340'), alt: h.tags || '',
    author: h.user || 'Pixabay', authorUrl: h.user ? `https://pixabay.com/users/${encodeURIComponent(h.user)}-${h.user_id}/` : 'https://pixabay.com/', pageUrl: h.pageURL || 'https://pixabay.com/',
    full: h.largeImageURL || h.webformatURL, kind: h.type || kind,
  }));
  return { items, hasMore: page * per < Math.min(j.totalHits || 0, 500) };
}
ipcMain.handle('stock', async (_e, req = {}) => {
  const source = req.source === 'unsplash' ? 'unsplash' : 'pixabay';
  try {
    if (!req.key) throw new Error('needs a key');
    switch (req.op) {
      case 'search': return { ok: true, ...(await stockSearch({ ...req, source })) };
      case 'test': await stockSearch({ source, q: 'church', page: 1, key: req.key }); return { ok: true };
      case 'image': {
        const url = String(req.url || '');
        if (!/^https:\/\/([a-z0-9-]+\.)*(unsplash\.com|pixabay\.com)\//i.test(url) && !process.env.OHOLI_STOCK_TEST) throw new Error('That address isn’t a photo library.');
        const r = await net.fetch(url, { signal: AbortSignal.timeout(60000) });
        if (!r.ok) throw Object.assign(new Error('The photo didn’t download (' + r.status + ')'), { status: r.status });
        const bytes = new Uint8Array(await r.arrayBuffer());
        // Unsplash counts a download each time a photo is used (API guidelines)
        if (source === 'unsplash' && req.track) {
          stockGet(req.track + (req.track.includes('?') ? '&' : '?') + 'client_id=' + encodeURIComponent(req.key), { 'Accept-Version': 'v1' }, false).catch(() => {});
        }
        return { ok: true, bytes, type: r.headers.get('content-type') || '' };
      }
      default: throw new Error('Unknown photo request');
    }
  } catch (err) {
    return { ok: false, error: stockError(err, source), status: err && err.status };
  }
});

/* ---------- Satoshi: fetched once from Fontshare (free ITF license) and kept for offline use ---------- */
ipcMain.handle('brand-font', async () => {
  const dir = path.join(app.getPath('userData'), 'fonts', 'satoshi');
  const cssPath = path.join(dir, 'satoshi.css');
  try { await fs.access(cssPath); return { cssUrl: pathToFileURL(cssPath).href, cached: true }; } catch (_) { /* not cached yet */ }
  const cssUrl = process.env.OHOLI_SATOSHI_CSS_URL || 'https://api.fontshare.com/v2/css?f[]=satoshi@300,400,500,700,900,301,401,501,701,901&display=swap';
  const ua = { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36' };
  const res = await net.fetch(cssUrl, { headers: ua });
  if (!res.ok) throw new Error('Fontshare responded ' + res.status);
  let css = await res.text();
  const woffs = [...new Set([...css.matchAll(/url\((['"]?)([^'")]+?\.woff2)\1\)/g)].map((m) => m[2]))];
  if (!woffs.length) throw new Error('No font files found');
  await fs.mkdir(dir, { recursive: true });
  for (const u of woffs) {
    const abs = u.startsWith('//') ? 'https:' + u : new URL(u, cssUrl).href;
    const r = await net.fetch(abs, { headers: ua });
    if (!r.ok) throw new Error('Font download failed');
    const name = path.basename(new URL(abs).pathname);
    await fs.writeFile(path.join(dir, name), Buffer.from(await r.arrayBuffer()));
    css = css.split(u).join('./' + name);
  }
  css = css.replace(/,\s*url\((['"]?)(?:https?:)?\/\/[^)]*\)\s*format\([^)]*\)/g, '');
  await fs.writeFile(cssPath, css);
  return { cssUrl: pathToFileURL(cssPath).href, cached: false };
});

/* ---------- Letter outlines: the font files behind a family, for warped text and Create outlines ----------
   Bundled fonts come from src/fonts (Fontsource's latin + latin-ext files); Satoshi from its cached copy. */
function cssFaces(css) {
  return [...css.matchAll(/@font-face\s*{([^}]*)}/g)].map((m) => {
    const b = m[1];
    const w = +((b.match(/font-weight:\s*(\d+)/) || [])[1] || 400);
    const italic = /font-style:\s*(italic|oblique)/.test(b);
    const url = (b.match(/url\((['"]?)([^'")]+?\.woff2?)\1\)/) || [])[2];
    return url ? { url, w, italic } : null;
  }).filter(Boolean);
}
/* the weight a browser shows when the exact one isn't there (CSS font matching), so outlines match the page:
   asking for 700 with only 600 and 800 gives 800, asking for 300 gives the next lighter one */
function cssWeight(avail, want) {
  const ws = [...new Set(avail)].sort((a, b) => a - b);
  if (!ws.length || ws.includes(want)) return want;
  const up = ws.filter((x) => x > want), down = ws.filter((x) => x < want).reverse();
  if (want >= 400 && want <= 500) { const mid = up.filter((x) => x <= 500); return mid[0] ?? down[0] ?? up[0]; }
  return want < 400 ? (down[0] ?? up[0]) : (up[0] ?? down[0]);
}
ipcMain.handle('font-files', async (_e, { family = '', weight = 400, italic = false } = {}) => {
  let dir, faces;
  if (String(family) === 'Satoshi') {
    dir = path.join(app.getPath('userData'), 'fonts', 'satoshi');
    try { faces = cssFaces(await fs.readFile(path.join(dir, 'satoshi.css'), 'utf8')).map((f) => ({ ...f, n: path.basename(f.url), subset: 'latin' })); } catch (_) { return []; }
  } else {
    const slug = String(family).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!slug) return [];
    dir = path.join(__dirname, 'src', 'fonts');
    faces = (await fs.readdir(dir)).map((n) => {
      if (!n.startsWith(slug + '-latin')) return null;
      const m = n.slice(slug.length + 1).match(/^(latin(?:-ext)?)-(\d+)-(normal|italic)\.woff2$/);
      return m ? { n, subset: m[1], w: +m[2], italic: m[3] === 'italic' } : null;
    }).filter(Boolean);
  }
  if (!faces.length) return [];
  const same = faces.filter((f) => f.italic === !!italic);
  const pool = same.length ? same : faces.filter((f) => !f.italic).length ? faces.filter((f) => !f.italic) : faces;
  const w = cssWeight(pool.map((f) => f.w), weight);
  const pick = pool.filter((f) => f.w === w).sort((a, b) => (a.subset === 'latin' ? -1 : 0) - (b.subset === 'latin' ? -1 : 0));
  return Promise.all(pick.map(async (f) => ({ name: f.n, italic: f.italic, weight: f.w, data: new Uint8Array(await fs.readFile(path.join(dir, path.basename(f.n)))) })));
});

/* ---------- Icons: free icon sets through Iconify's public API ----------
   Only sets that are free for commercial use with no credit needed (MIT, Apache 2.0, ISC), including Icons8's
   Line Awesome and Windows 10 sets. Results are kept for a day. */
const ICON_API = process.env.OHOLI_ICON_API || 'https://api.iconify.design';
const ICON_SETS = ['mdi', 'ph', 'tabler', 'lucide', 'la', 'icons8', 'fluent', 'material-symbols', 'mingcute', 'carbon', 'heroicons', 'ion', 'bi', 'iconoir', 'hugeicons'];
const iconCache = new Map();
async function iconGet(url) {
  const hit = iconCache.get(url);
  if (hit && Date.now() - hit.t < 24 * 3600e3) return hit.data;
  const r = await net.fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw Object.assign(new Error('The icon library answered ' + r.status), { status: r.status });
  const data = await r.json();
  iconCache.set(url, { t: Date.now(), data });
  if (iconCache.size > 400) iconCache.delete(iconCache.keys().next().value);
  return data;
}
ipcMain.handle('icons', async (_e, req = {}) => {
  try {
    if (req.op === 'search') {
      const q = String(req.q || '').trim().slice(0, 60);
      if (!q) return { ok: true, icons: [], total: 0 };
      const limit = Math.min(240, Math.max(32, +req.limit || 96)), start = Math.max(0, +req.start || 0);
      const d = await iconGet(`${ICON_API}/search?query=${encodeURIComponent(q)}&limit=${limit}&start=${start}&prefixes=${ICON_SETS.join(',')}`);
      const icons = (d.icons || []).filter((id) => ICON_SETS.includes(String(id).split(':')[0]));
      return { ok: true, icons, total: d.total || icons.length, more: (d.icons || []).length >= limit };
    }
    if (req.op === 'get') {
      const by = {};
      for (const id of (req.ids || []).slice(0, 240)) {
        const [prefix, name] = String(id).split(':');
        if (!ICON_SETS.includes(prefix) || !/^[a-z0-9-]+$/.test(name || '')) continue;
        (by[prefix] = by[prefix] || []).push(name);
      }
      const out = {};
      await Promise.all(Object.entries(by).map(async ([prefix, names]) => {
        for (let i = 0; i < names.length; i += 60) {
          const d = await iconGet(`${ICON_API}/${prefix}.json?icons=${names.slice(i, i + 60).join(',')}`);
          const W = d.width || 16, H = d.height || 16;
          for (const n of names.slice(i, i + 60)) {
            const a = d.aliases && d.aliases[n];
            const ic = d.icons && (d.icons[n] || (a && d.icons[a.parent]));
            if (ic && typeof ic.body === 'string') out[`${prefix}:${n}`] = { body: ic.body.slice(0, 60000), width: ic.width || (a && a.width) || W, height: ic.height || (a && a.height) || H };
          }
        }
      }));
      return { ok: true, icons: out };
    }
    throw new Error('Unknown icon request');
  } catch (err) {
    const m = String(err && err.message || err);
    return { ok: false, error: AI_CONN_ERR.test(m) || /TimeoutError|due to timeout/i.test(m) ? 'Couldn’t reach the icon library. Check your internet connection.' : m };
  }
});

/* ---------- AI Cutout (on-device) ----------
   IMG.LY's background-removal model through ONNX Runtime. Images never leave this computer.
   License note: @imgly/background-removal-node is AGPL-3.0. Fine for personal and in-house use;
   swap in a permissively licensed model (e.g. BiRefNet, MIT) before selling or distributing Oholio Design. */
let bgLib = null;
function modelPath() {
  const dist = path.dirname(require.resolve('@imgly/background-removal-node')).replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
  return pathToFileURL(dist).href + '/';
}
ipcMain.handle('remove-bg', async (_e, data) => {
  if (!bgLib) bgLib = require('@imgly/background-removal-node');
  const out = await bgLib.removeBackground(new Blob([toBuffer(data)], { type: 'image/png' }), { publicPath: modelPath(), model: 'medium', output: { format: 'image/png', quality: 1 } });
  return new Uint8Array(await out.arrayBuffer());
});

/* ---------- lifecycle ---------- */
/* A file opened from Finder (double-click, Open With, or dropped on the Dock icon) or, on Windows, from Explorer.
   The app may be running with its window closed, so bring a window up now instead of waiting for a Dock click. */
function showWindow() {
  if (!app.isReady()) return; // still starting up: the window is made as soon as it's ready
  if (!win) { createWindow(); return; }
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.show();
  win.focus();
  if (isMac) app.focus({ steal: true });
}
async function openFromSystem(p) {
  if (win && rendererReady && !closing) {
    showWindow();
    try { win.webContents.send('open-path', await readForRenderer(p)); } catch (err) { console.error(err); }
  } else {
    pendingOpen.push(p);
    if (!closing) showWindow();
  }
}
app.on('open-file', (e, p) => { e.preventDefault(); openFromSystem(p); });
// Windows passes the file on the command line. A second copy hands it to the one already open, then quits.
const OPENABLE = ['.od', '.oholi', '.ochre', '.ai', '.pdf', '.json', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.psd', '.idml', '.indd'];
const fileArgs = (argv) => argv.slice(1).filter((a) => a && !a.startsWith('-') && OPENABLE.includes(path.extname(a).toLowerCase()) && fsSync.existsSync(a));
let secondCopy = false;
if (!isMac && app.isPackaged) {
  if (!app.requestSingleInstanceLock()) { secondCopy = true; app.quit(); }
  else {
    app.on('second-instance', (_e, argv) => { const files = fileArgs(argv); if (files.length) files.forEach(openFromSystem); else showWindow(); });
    pendingOpen.push(...fileArgs(process.argv));
  }
}
app.whenReady().then(() => {
  // Installed fonts (for the font menu) are allowed; everything else is denied by default.
  const allowed = ['local-fonts', 'clipboard-sanitized-write'];
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(allowed.includes(permission)));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed.includes(permission));
  // The installed app uses the icon built into it (drawn by macOS in its own shape, so it matches before and after
  // opening). Only a copy run from source swaps in the picture, since it has no built-in icon of its own.
  if (isMac && !app.isPackaged) app.dock?.setIcon?.(path.join(__dirname, 'build', 'icon.png'));
  buildMenu();
  if (secondCopy) return;
  createWindow();
  // back from Finder: anything moved or renamed there shows up in Your designs
  app.on('browser-window-focus', () => syncSoon(150));
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('window-all-closed', () => { if (!isMac) app.quit(); });
