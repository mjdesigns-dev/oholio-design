// Checks on a real Mac with the app's own helper (designicons.js): bookmarks that follow moved and renamed files.
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');
const { setIcons, resolveBookmarks } = require('./designicons.js');
const log = (...a) => console.log(...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))));
const T = fs.mkdtempSync(path.join(os.homedir(), 'ohcheck-'));
for (const d of ['A', 'B']) fs.mkdirSync(path.join(T, d));
const rel = (p) => (p ? path.relative(T, p) : p);
function png(w, h) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 4 + 1) + 1 + x * 4; raw[o] = 20; raw[o + 1] = 140; raw[o + 2] = 60; raw[o + 3] = 255; }
  const crc = (buf) => { let c = ~0; for (const v of buf) { c ^= v; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc(td)); return Buffer.concat([len, td, cr]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const atomic = (p, s) => { fs.writeFileSync(p + '.saving', s); fs.renameSync(p + '.saving', p); };
(async () => {
  const icon = path.join(T, 'icon.png'); fs.writeFileSync(icon, png(512, 512));
  const files = ['A/One.od', 'A/Two.od', 'A/Three.od', 'A/Four.od', 'A/Five.od'].map((f) => path.join(T, f));
  files.forEach((f, i) => fs.writeFileSync(f, JSON.stringify({ app: 'oholi', doc: { name: 'x', uid: 'doc-' + i } })));
  let t0 = Date.now();
  const res = await setIcons(files.map((f, i) => [i === 4 ? '' : icon, f]));
  log('setIcons ms', Date.now() - t0, res.map((r) => [rel(r.file), r.icon, r.bm.length]));
  const bm = Object.fromEntries(res.map((r) => [r.file, r.bm]));
  // One: moved + renamed. Two: saved (replaced) in place. Three: saved, then moved. Four: Trash. Five: deleted.
  fs.renameSync(files[0], path.join(T, 'B', 'One renamed.od'));
  atomic(files[1], 'saved again');
  atomic(files[2], 'saved again'); fs.renameSync(files[2], path.join(T, 'B', 'Three moved.od'));
  const trash = path.join(os.homedir(), '.Trash'); fs.mkdirSync(trash, { recursive: true });
  fs.renameSync(files[3], path.join(trash, 'Four.od'));
  fs.unlinkSync(files[4]);
  t0 = Date.now();
  const r = await resolveBookmarks(files.map((f) => bm[f]));
  log('resolve ms', Date.now() - t0);
  log('One moved+renamed (expect B/One renamed.od):', rel(r[0]));
  log('Two saved in place (expect A/Two.od):', rel(r[1]));
  log('Three saved then moved (old bookmark; expect empty):', rel(r[2]));
  log('Four in Trash (expect ~/.Trash/Four.od):', r[3]);
  log('Five deleted (expect empty):', JSON.stringify(r[4]));
  // a folder renamed with the design in it; a name with accents and spaces
  const acc = path.join(T, 'A', 'Café – Ősz.od'); fs.writeFileSync(acc, 'x');
  const [ra] = await setIcons([['', acc]]);
  fs.renameSync(path.join(T, 'A'), path.join(T, 'A renamed'));
  log('accented name in renamed folder:', rel((await resolveBookmarks([ra.bm]))[0]));
  // a garbage bookmark
  log('bad bookmark (expect empty):', JSON.stringify((await resolveBookmarks(['bm90IGEgYm9va21hcms=']))[0]));
  // the icon flag after a rename keeps
  try { log('custom icon flag after move', execFileSync('GetFileInfo', ['-aC', path.join(T, 'B', 'One renamed.od')], { encoding: 'utf8' }).trim()); } catch (_) { log('GetFileInfo n/a'); }
  // Spotlight on this machine
  try { log('mdutil', execFileSync('mdutil', ['-s', '/'], { encoding: 'utf8' }).trim().split('\n').slice(-1)); } catch (e) { log('mdutil ERR'); }
  try { const out = execFileSync('mdfind', ['-0', '-onlyin', os.homedir(), 'kMDItemFSName == "*.od"c'], { encoding: 'utf8', timeout: 20000 }); log('mdfind .od count', out.split('\0').filter(Boolean).length); } catch (e) { log('mdfind ERR', String(e.message).slice(0, 120)); }
  log('node', process.version, 'macOS', execFileSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim());
})();
