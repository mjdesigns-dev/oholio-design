// Oholio Design — preload: the small, explicit bridge between the window and the computer
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('oholiNative', {
  platform: process.platform,
  saveFile: (opts) => ipcRenderer.invoke('save-file', opts),
  openFile: (opts) => ipcRenderer.invoke('open-file', opts),
  readPath: (p) => ipcRenderer.invoke('read-path', p),
  readFileRange: (opts) => ipcRenderer.invoke('read-file-range', opts),
  uploadBegin: () => ipcRenderer.invoke('upload-begin'),
  uploadChunk: (id, data) => ipcRenderer.invoke('upload-chunk', id, data),
  chooseFolder: () => ipcRenderer.invoke('choose-folder'),
  writeFile: (dir, name, data) => ipcRenderer.invoke('write-file', { dir, name, data }),
  removeBackground: (pngBytes) => ipcRenderer.invoke('remove-bg', pngBytes),
  getBrandFont: () => ipcRenderer.invoke('brand-font'),
  setDirty: (d) => ipcRenderer.send('set-dirty', !!d),
  lib: (req) => ipcRenderer.invoke('lib', req),
  profile: (req) => ipcRenderer.invoke('profile', req),
  readAsset: (name) => ipcRenderer.invoke('asset', name),
  convertImage: (data, name) => ipcRenderer.invoke('convert-image', { data, name }),
  ai: (req) => ipcRenderer.invoke('ai', req),
  stock: (req) => ipcRenderer.invoke('stock', req),
  icons: (req) => ipcRenderer.invoke('icons', req),
  fontFiles: (q) => ipcRenderer.invoke('font-files', q),
  onAIProgress: (cb) => ipcRenderer.on('ai-progress', (_e, m) => cb(m)),
  storage: (req) => ipcRenderer.invoke('storage', req),
  uploads: (req) => ipcRenderer.invoke('uploads', req),
  update: (req) => ipcRenderer.invoke('update', req),
  onUpdateProgress: (cb) => ipcRenderer.on('update-progress', (_e, m) => cb(m)),
  closeOk: () => ipcRenderer.send('close-ok'),
  closeHold: () => ipcRenderer.send('close-hold'),
  closeCancel: () => ipcRenderer.send('close-cancel'),
  viewState: (st) => ipcRenderer.send('view-state', st),
  onMenu: (cb) => ipcRenderer.on('menu', (_e, cmd) => cb(cmd)),
  onOpenPath: (cb) => ipcRenderer.on('open-path', (_e, file) => cb(file)),
  ready: () => ipcRenderer.send('renderer-ready'),
});
