'use strict';
// Autor: Mateusz Bartoszewicz
// Buduje stronę tablicy: web/ -> public/ (jeden pakiet JS z podziałem na części, CSS i index.html).
// Uruchomienie: npm run build. Bot serwuje katalog public/ (w Dockerze budowany w osobnym etapie obrazu).
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..');

async function build({ outdir = path.join(ROOT, 'public'), minify = true, sourcemap = false, quiet = false } = {}) {
  fs.rmSync(outdir, { recursive: true, force: true });
  fs.mkdirSync(outdir, { recursive: true });
  const common = { absWorkingDir: ROOT, outdir, minify, sourcemap, legalComments: 'none', logLevel: quiet ? 'silent' : 'info', target: ['es2020', 'chrome90', 'safari14'] };
  await esbuild.build({
    ...common,
    entryPoints: { app: 'web/src/main.js' },
    bundle: true,
    format: 'esm',
    splitting: true,
    chunkNames: 'chunk-[hash]',
    // Strona pracuje tylko w przeglądarce; zmienne środowiskowe nie mają tu czego szukać.
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  await esbuild.build({ ...common, entryPoints: { app: 'web/app.css' }, bundle: true });
  // Adres pliku zawiera skrót jego treści. Cloudflare każe przeglądarkom trzymać .js i .css przez wiele dni, więc bez tego
  // po wdrożeniu ludzie dalej widzieliby starą stronę. Sam index.html nie jest zapamiętywany.
  let html = fs.readFileSync(path.join(ROOT, 'web', 'index.html'), 'utf8');
  for (const name of ['app.js', 'app.css']) {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(outdir, name))).digest('hex').slice(0, 10);
    if (!html.includes(`"/${name}"`)) throw new Error(`web/index.html nie odwołuje się do /${name}`);
    html = html.replace(`"/${name}"`, `"/${name}?v=${hash}"`);
  }
  fs.writeFileSync(path.join(outdir, 'index.html'), html);
  return outdir;
}

module.exports = { build };

if (require.main === module) {
  build().catch((err) => { console.error(err.message || err); process.exit(1); });
}
