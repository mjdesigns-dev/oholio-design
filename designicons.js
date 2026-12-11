/* Oholio Design — design previews as Finder icons (Mac).
   A design file shows its first artboard as its icon in Finder, on the Desktop and in Open boxes, the way photos and
   documents do. Each save hands over the design's thumbnail; it's turned into a square icon (the preview fitted in,
   with a hairline edge and a soft shadow) and set as the file's own icon. Saving replaces the file, which drops the
   old icon, so the icon is set again after saves, a few seconds after the last one. */
'use strict';
const fs = require('fs/promises');
const path = require('path');
const { execFile } = require('child_process');

const SIZE = 512, PAD = 28;

/* the thumbnail (PNG or JPEG bytes) → a 512 × 512 PNG icon, or null */
function iconPng(nativeImage, buf) {
  const img = nativeImage.createFromBuffer(Buffer.from(buf));
  if (img.isEmpty()) return null;
  const { width: w0, height: h0 } = img.getSize();
  if (!w0 || !h0) return null;
  const k = Math.min((SIZE - PAD * 2) / w0, (SIZE - PAD * 2) / h0);
  const r = img.resize({ width: Math.max(1, Math.round(w0 * k)), height: Math.max(1, Math.round(h0 * k)), quality: 'best' });
  const { width: w, height: h } = r.getSize();
  const src = r.toBitmap();
  if (src.length < w * h * 4) return null;
  const out = Buffer.alloc(SIZE * SIZE * 4);
  const x0 = Math.round((SIZE - w) / 2), y0 = Math.round((SIZE - h) / 2);
  // a soft shadow under the page (black with a little alpha, rings fading out; channel order doesn't matter for black)
  const put = (x, y, a) => { if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return; const i = (y * SIZE + x) * 4 + 3; if (out[i] < a) out[i] = a; };
  for (let ring = 10; ring >= 1; ring--) {
    const a = Math.round(26 * Math.pow((11 - ring) / 10, 2));
    for (let y = y0 - ring + 3; y < y0 + h + ring + 3; y++) for (let x = x0 - ring; x < x0 + w + ring; x++) {
      if (y >= y0 + 3 && y < y0 + h + 3 && x >= x0 && x < x0 + w) continue;
      put(x, y, a);
    }
  }
  for (let y = y0 + 3; y < y0 + h + 3; y++) for (let x = x0; x < x0 + w; x++) put(x, y, 30);
  // the preview itself
  for (let y = 0; y < h; y++) src.copy(out, ((y0 + y) * SIZE + x0) * 4, y * w * 4, (y + 1) * w * 4);
  // a hairline edge, so a white design still shows its shape (gray: the same in any channel order)
  const edge = (x, y) => { const i = (y * SIZE + x) * 4; out[i] = out[i + 1] = out[i + 2] = 196; out[i + 3] = 255; };
  for (let x = x0; x < x0 + w; x++) { edge(x, y0); edge(x, y0 + h - 1); }
  for (let y = y0; y < y0 + h; y++) { edge(x0, y); edge(x0 + w - 1, y); }
  return nativeImage.createFromBitmap(out, { width: SIZE, height: SIZE }).toPNG();
}

/* Set the icons and take a bookmark of each file: pairs of [icon PNG path, or '' for a bookmark only, file path].
   A bookmark is macOS's way of finding a file again after it's been moved or renamed (the way Recent items in
   Finder still open after you move them), so a design keeps track of its file when it's moved in Finder.
   Resolves to [{ file, icon: took its icon, bm: the bookmark (base64) or '' }]. */
const SCRIPT = `function run(argv) {
  ObjC.import('AppKit');
  var ws = $.NSWorkspace.sharedWorkspace, out = [];
  for (var i = 0; i + 1 < argv.length; i += 2) {
    var icon = argv[i], file = argv[i + 1], set = 0, bm = '';
    if (icon) { var img = $.NSImage.alloc.initWithContentsOfFile(icon); if (img && !img.isNil() && ws.setIconForFileOptions(img, file, 0)) set = 1; }
    try {
      var d = $.NSURL.fileURLWithPath(file).bookmarkDataWithOptionsIncludingResourceValuesForKeysRelativeToURLError(0, $(), $(), null);
      if (d && !d.isNil()) bm = d.base64EncodedStringWithOptions(0).js;
    } catch (e) { bm = ''; }
    out.push(set + '\\t' + bm + '\\t' + file);
  }
  return out.join('\\n');
}`;
const osa = (script, args, timeout = 60000) => new Promise((res) => execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script, ...args], { timeout, maxBuffer: 1 << 24 }, (err, out) => res(err ? null : String(out))));
async function setIcons(pairs) {
  if (process.platform !== 'darwin' || !pairs.length) return [];
  const out = await osa(SCRIPT, pairs.flat());
  if (out == null) { console.warn('Couldn’t set design icons'); return []; }
  return out.split('\n').filter(Boolean).map((line) => {
    const a = line.indexOf('\t'), b = line.indexOf('\t', a + 1);
    return { icon: line.slice(0, a) === '1', bm: line.slice(a + 1, b), file: line.slice(b + 1) };
  });
}
/* where bookmarked files are now: a path for each, '' when the file is gone, or null when it couldn't be asked */
const RESOLVE = `function run(argv) {
  ObjC.import('Foundation');
  var out = [];
  for (var i = 0; i < argv.length; i++) {
    var p = '';
    try {
      var d = $.NSData.alloc.initWithBase64EncodedStringOptions(argv[i], 0);
      if (d && !d.isNil()) {
        var u = $.NSURL.URLByResolvingBookmarkDataOptionsRelativeToURLBookmarkDataIsStaleError(d, 768, $(), Ref(), null);
        if (u && !u.isNil()) p = u.path.js;
      }
    } catch (e) { p = ''; }
    out.push(p);
  }
  return out.join('\\n');
}`;
async function resolveBookmarks(list) {
  const result = list.map(() => null);
  if (process.platform !== 'darwin' || !list.length) return result;
  for (let i = 0; i < list.length; i += 100) {
    const part = list.slice(i, i + 100);
    const out = await osa(RESOLVE, part, 30000);
    if (out == null) continue;
    const lines = out.replace(/\n$/, '').split('\n');
    part.forEach((_, k) => { result[i + k] = (lines[k] || '').trim(); });
  }
  return result;
}

/* a queue that waits for saves to settle, then sets icons (and takes bookmarks) in batches */
function iconQueue({ nativeImage, tempDir, thumbFor, onDone }) {
  const jobs = new Map();
  let timer = 0, running = false;
  const run = async () => {
    if (running) { timer = setTimeout(run, 1500); return; }
    running = true;
    let dir = null;
    try {
      const batch = [...jobs.values()].slice(0, 40);
      batch.forEach((j) => jobs.delete(j.file));
      dir = await fs.mkdtemp(path.join(tempDir(), 'oholio-icons-'));
      const pairs = [], used = [];
      for (const j of batch) {
        try {
          await fs.access(j.file);
          let f = '';
          if (j.icon !== false) {
            const buf = j.thumb || (await thumbFor(j));
            const png = buf && iconPng(nativeImage, buf);
            if (png) { f = path.join(dir, `${pairs.length}.png`); await fs.writeFile(f, png); }
          }
          pairs.push([f, j.file]); used.push(j);
        } catch (_) { /* gone or unreadable: skip */ }
      }
      const got = new Map((await setIcons(pairs)).map((r) => [r.file, r]));
      onDone?.(used.filter((j) => got.has(j.file)).map((j) => ({ ...j, iconSet: got.get(j.file).icon, bm: got.get(j.file).bm })));
    } catch (err) { console.warn('Design icons', err); }
    finally {
      if (dir) fs.rm(dir, { recursive: true, force: true }).catch(() => {});
      running = false;
      if (jobs.size) timer = setTimeout(run, 400);
    }
  };
  return {
    /* file: the design's path; thumb: its thumbnail bytes (or null to look it up); id/stamp: for remembering it;
       icon: false to take a bookmark only */
    add(job, wait = 1000) {
      if (process.platform !== 'darwin' || !job?.file) return;
      const was = jobs.get(job.file);
      jobs.set(job.file, was && was.icon !== false && job.icon === false ? { ...job, icon: true, thumb: was.thumb, stamp: was.stamp } : job);
      clearTimeout(timer);
      timer = setTimeout(run, wait);
    },
  };
}

module.exports = { iconPng, setIcons, resolveBookmarks, iconQueue };
