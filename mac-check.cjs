// Checks on a real Mac: finding a file again after it was moved or renamed, and setting a Finder icon.
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');
const { setIcons } = require('./designicons.js');

const log = (...a) => console.log(...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))));
const T = fs.mkdtempSync(path.join(os.homedir(), 'ohcheck-'));
fs.mkdirSync(path.join(T, 'A')); fs.mkdirSync(path.join(T, 'B'));
const jxa = (src, ...args) => execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', src, ...args], { encoding: 'utf8' }).trim();

const RESOLVE_REF = `function run(argv) { ObjC.import('Foundation'); const out = [];
  for (const id of argv) { const u = $.NSURL.URLWithString('file:///.file/id=' + id + '/'); let p = '';
    try { const f = u.filePathURL; if (f && !f.isNil()) p = f.path.js; } catch (e) { p = 'ERR ' + e; } out.push(p || ''); }
  return out.join('\\n'); }`;
const BOOKMARK = `function run(argv) { ObjC.import('Foundation'); const u = $.NSURL.fileURLWithPath(argv[0]);
  const d = u.bookmarkDataWithOptionsIncludingResourceValuesForKeysRelativeToURLError(0, $(), $(), null);
  return d.base64EncodedStringWithOptions(0).js; }`;
const RESOLVE_BM = `function run(argv) { ObjC.import('Foundation'); const d = $.NSData.alloc.initWithBase64EncodedStringOptions(argv[0], 0);
  const stale = Ref(); const u = $.NSURL.URLByResolvingBookmarkDataOptionsRelativeToURLBookmarkDataIsStaleError(d, 1 << 8, $(), stale, null);
  return (u && !u.isNil()) ? u.path.js : ''; }`;

function tryAll(label, st, bm) {
  const r = {};
  const t0 = Date.now();
  try { r.vol = fs.realpathSync.native(`/.vol/${st.dev}/${st.ino}`); } catch (e) { r.vol = 'ERR ' + e.code; }
  r.volMs = Date.now() - t0;
  const t1 = Date.now();
  try { r.ref = jxa(RESOLVE_REF, `${st.dev}.${st.ino}`); } catch (e) { r.ref = 'ERR ' + String(e.message).slice(0, 200); }
  r.refMs = Date.now() - t1;
  if (bm) { try { r.bm = jxa(RESOLVE_BM, bm); } catch (e) { r.bm = 'ERR ' + String(e.message).slice(0, 200); } }
  log(label, r);
  return r;
}

// 1. move + rename across folders
let a = path.join(T, 'A', 'Theme Banner.oholi');
fs.writeFileSync(a, JSON.stringify({ app: 'oholio', doc: { uid: 'doc-test1', name: 'Theme Banner' } }));
let st = fs.statSync(a);
log('dev/ino', st.dev, st.ino, 'home', os.homedir(), 'T', T);
let bm = ''; try { bm = jxa(BOOKMARK, a); log('bookmark bytes', bm.length); } catch (e) { log('bookmark ERR', e.message); }
tryAll('before move (expect A path)', st, bm);
const b = path.join(T, 'B', 'Renamed Banner.oholi');
fs.renameSync(a, b);
tryAll('after move+rename (expect B path)', st, bm);

// 2. a folder that holds it is renamed
fs.renameSync(path.join(T, 'B'), path.join(T, 'B2'));
tryAll('after folder rename (expect B2 path)', st, bm);
const b2 = path.join(T, 'B2', 'Renamed Banner.oholi');

// 3. an atomic save (write temp, rename over) gives a new file ID
fs.writeFileSync(b2 + '.saving', 'x'); fs.renameSync(b2 + '.saving', b2);
const st2 = fs.statSync(b2);
log('ino after atomic save', st2.ino, 'changed', st2.ino !== st.ino);
tryAll('old id after atomic save (expect nothing)', st, null);
tryAll('new id after atomic save (expect B2)', st2, null);

// 4. moved to the Trash with Finder-style rename into ~/.Trash
const trash = path.join(os.homedir(), '.Trash');
log('trash exists', fs.existsSync(trash));
try { fs.mkdirSync(trash, { recursive: true }); const tp = path.join(trash, 'Renamed Banner.oholi'); fs.renameSync(b2, tp); tryAll('in Trash', st2, null); fs.renameSync(tp, b2); } catch (e) { log('trash test ERR', e.message); }

// 5. deleted: id no longer resolves
const c = path.join(T, 'A', 'Gone.oholi'); fs.writeFileSync(c, 'x'); const st3 = fs.statSync(c); fs.unlinkSync(c);
tryAll('deleted (expect nothing)', st3, null);

// 6. Finder icon: set one, check the file keeps its id and gains the icon data
function png(w, h) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; for (let x = 0; x < w; x++) { const o = y * (w * 4 + 1) + 1 + x * 4; raw[o] = 20; raw[o + 1] = 140; raw[o + 2] = 60; raw[o + 3] = 255; } }
  const crc = (buf) => { let c = ~0; for (const v of buf) { c ^= v; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc(td)); return Buffer.concat([len, td, cr]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
(async () => {
  const icon = path.join(T, 'icon.png'); fs.writeFileSync(icon, png(512, 512));
  const before = fs.statSync(b2).ino;
  const ok = await setIcons([[icon, b2]]);
  log('setIcons returned', ok);
  log('ino unchanged by icon', fs.statSync(b2).ino === before);
  try { log('xattr', execFileSync('xattr', ['-l', b2], { encoding: 'utf8' }).split('\n').filter((l) => /^com\.apple/.test(l)).map((l) => l.slice(0, 60))); } catch (e) { log('xattr ERR', e.message); }
  try { log('FinderInfo custom-icon flag', execFileSync('GetFileInfo', ['-aC', b2], { encoding: 'utf8' }).trim()); } catch (e) { log('GetFileInfo n/a'); }
  // the icon travels with a move
  const moved = path.join(T, 'A', 'Moved with icon.oholi'); fs.renameSync(b2, moved);
  try { log('xattr after move', execFileSync('xattr', [moved], { encoding: 'utf8' }).trim().split('\n')); } catch (e) { log('xattr ERR', e.message); }

  // 7. fs.watch on a folder sees a file moved out of it and renamed in it
  const W = path.join(T, 'A'); const seen = [];
  const w = fs.watch(W, (ev, name) => seen.push(ev + ':' + name));
  await new Promise((r) => setTimeout(r, 500));
  fs.renameSync(moved, path.join(T, 'A', 'Renamed in place.oholi'));
  await new Promise((r) => setTimeout(r, 800));
  fs.renameSync(path.join(T, 'A', 'Renamed in place.oholi'), path.join(T, 'Outside.oholi'));
  await new Promise((r) => setTimeout(r, 1500));
  w.close();
  log('watch events', seen);
  log('node', process.version, 'macOS', execFileSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim());
})();
