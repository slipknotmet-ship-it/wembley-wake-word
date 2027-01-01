import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { defineConfig } from 'vite';

// What is in every file under public/assets, in eight letters: see engine/fresh.js.
const HOME = new URL('./public/assets/', import.meta.url);
const stamps = Object.fromEntries(readdirSync(HOME, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => {
  const path = `${(f.parentPath ?? f.path).replace(/\\/g, '/')}/${f.name}`.split('/public/assets/').pop().replace(/^\/+/, '');
  return [path, createHash('md5').update(readFileSync(new URL(path, HOME))).digest('hex').slice(0, 8)];
}).sort());
// The large pictures of the Studio level (engine/studio/pack.js) are a list of their
// own, which only that file carries: no phone reads it, so no phone should load it.
const STUDIO = 'studio/';
const split = (studio) => Object.fromEntries(Object.entries(stamps).filter(([f]) => f.startsWith(STUDIO) === studio).map(([f, s]) => [studio ? f.slice(STUDIO.length) : f, s]));

/** The number people see: 3 for version 3.0.0, 3.1 for 3.1.0. It goes up with everything that goes live. */
const UPDATE = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version.replace(/(\.0)+$/, '');

/**
 * A browser holds on to index.html for ten minutes after an update, and whoever
 * opens the game then gets the old one and wonders. So the page knows which
 * build it is, version.json next to it says which is the newest, and a page that
 * finds it is not the newest goes and gets it: see the script in index.html.
 */
function edition() {
  let build = 'dev';
  return {
    name: 'edition',
    configResolved(c) { if (c.command === 'build') build = Date.now().toString(36); },
    transformIndexHtml(html) {
      return html.replaceAll('%BUILD%', build).replaceAll('%UPDATE%', UPDATE).replace(/url\(assets\/([^)?]+)\)/g, (all, f) => (stamps[f] ? `url(assets/${f}?${stamps[f]})` : all));
    },
    generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build, update: +UPDATE }) }); },
  };
}

export default defineConfig({
  // Capacitor serves the bundle from the filesystem, so every asset URL has
  // to be relative rather than rooted at "/".
  base: './',
  define: { __STAMPS__: JSON.stringify(split(false)), __STUDIO_STAMPS__: JSON.stringify(split(true)) },
  plugins: [edition()],
  server: { host: '0.0.0.0', port: 5173 },
  build: {
    outDir: 'dist',
    // Safari 15 is the oldest with WebGL2: an iPhone 6s or 7 stops there.
    target: ['es2022', 'safari15', 'chrome90'],
    sourcemap: false,
    chunkSizeWarningLimit: 900,
  },
});
