// Builds a single-file web preview of Oholio Design (no install needed; AI Cutout, installed fonts and file saving need the desktop app).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = (p) => readFileSync(join(root, 'src', p), 'utf8');
const dataURI = (p) => 'data:image/png;base64,' + readFileSync(join(root, 'src', p)).toString('base64');
const inlineBrand = (s) => s.replace(/brand\/[a-z0-9-]+\.png/g, (m) => dataURI(m));
const html = src('index.html');
const body = html.split('<!--OHOLI:BODY-->')[1].split('<!--/OHOLI:BODY-->')[0];
const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => src(m[1]));
const out = [
  '<title>Oholio Design</title>',
  '<meta name="description" content="Oholio Design: photo editing, layout and vector design in one place.">',
  '<style>', src('styles.css'), '</style>',
  inlineBrand(body.trim()),
  '<script>', inlineBrand(scripts.join('\n;\n')).replace(/<\/script>/gi, '<\\/script>'), '</script>',
].join('\n');
mkdirSync(join(root, 'dist-web'), { recursive: true });
writeFileSync(join(root, 'dist-web', 'oholi-preview.html'), out);
console.log('wrote dist-web/oholi-preview.html', (out.length / 1024).toFixed(0) + ' KB');
