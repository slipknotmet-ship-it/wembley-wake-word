/**
 * tools/edition.mjs  -  an update reaches whoever opens the game.
 *
 * Serves the built game itself, so that it can play a server on which a newer one
 * has just arrived: a page that is not the newest goes and gets it, once; no
 * answer, a wrong answer and a game being played all leave it where it is. And
 * every file the game asks for carries the stamp of what is in it.
 *
 * Usage: npm run build && node tools/edition.mjs [--dist dist]
 */
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const args = process.argv.slice(2), at = args.indexOf('--dist'), DIST = at >= 0 ? args[at + 1] : 'dist';
const LOCAL = '/opt/pw-browsers/chromium';
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.css': 'text/css' };
let bad = 0;
const ok = (what, yes, more = '') => { if (!yes) bad++; console.log(`  ${yes ? 'PASS' : 'FAIL'}  ${what}${more ? ` -- ${more}` : ''}`); };

const mine = JSON.parse(readFileSync(join(DIST, 'version.json'), 'utf8'));
let says = JSON.stringify(mine), asked = [], pages = 0;
const server = createServer((q, r) => {
  const u = new URL(q.url, 'http://x'), path = normalize(decodeURIComponent(u.pathname)).replace(/^\/+/, '') || 'index.html', file = join(DIST, path);
  asked.push(path + u.search);
  if (path === 'index.html') pages++;
  if (path === 'version.json') { if (says === null) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': TYPE['.json'] }); r.end(says); } return; }
  if (!existsSync(file) || !statSync(file).isFile()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPE[extname(file)] || 'application/octet-stream' }); r.end(readFileSync(file));
});
await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
const URL_ = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: existsSync(LOCAL) ? LOCAL : undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'] });
const errors = [];

/** Opens the page with no game in it: this is about the page. */
async function open(query, { game = false, before } = {}) {
  const page = await browser.newPage({ viewport: { width: 480, height: 222 } });
  page.on('pageerror', (e) => errors.push(e.message));
  if (!game) await page.route('**/*.js', (r) => r.fulfill({ contentType: 'text/javascript', body: before || '' }));
  asked = []; pages = 0;
  await page.goto(URL_ + query, { waitUntil: 'load' });
  await page.waitForTimeout(900);
  return page;
}

console.log('\n== the newest one ==');
let p = await open('?q=0');
ok('the newest page stays where it is', pages === 1 && p.url() === `${URL_}?q=0`, p.url());
ok('and says which update it is', (await p.textContent('#edition')) === `Update ${mine.update}`, await p.textContent('#edition'));
await p.close();

says = JSON.stringify({ build: 'newer', update: 99 });
p = await open('?q=0&post=0');
ok('a page that is not the newest goes and gets it, once, and keeps what it was asked', pages === 2 && p.url() === `${URL_}?q=0&post=0&v=newer`, `${pages} pages, ${p.url()}`);
await p.close();

p = await open('', { before: "document.body.classList.add('playing')" });
ok('but not in the middle of a game', pages === 1, `${pages} pages`);
await p.close();

for (const [name, what] of [['no answer', null], ['an answer that is not one', '<html>'], ['half an answer', '{}']]) {
  says = what; p = await open('');
  ok(`${name}: it carries on`, pages === 1, `${pages} pages`);
  await p.close();
}

console.log('\n== and the files that go with it ==');
says = JSON.stringify(mine);
p = await open('?q=0&post=0', { game: true });
await p.waitForFunction(() => !!window.__EMEEM__, null, { timeout: 240000, polling: 200 });
const files = asked.filter((f) => /^assets\//.test(f) && !/^assets\/[^/]+-[\w-]{8}\.(js|css)$/.test(f));
const wrong = files.filter((f) => { const [name, stamp] = f.split('?'); return stamp !== createHash('md5').update(readFileSync(join(DIST, name))).digest('hex').slice(0, 8); });
ok('every picture, model and number is asked for with the stamp of what is in it', files.length > 30 && !wrong.length, `${files.length} files${wrong.length ? `, not: ${wrong.slice(0, 5).join(', ')}` : ''}`);
ok('and none of them twice', new Set(files).size === files.length, files.filter((f, i) => files.indexOf(f) !== i).slice(0, 5).join(', '));
ok('the number is on the start card', await p.evaluate(() => { const e = document.getElementById('edition'), b = e.getBoundingClientRect(); return getComputedStyle(e).display !== 'none' && b.left >= 0 && b.bottom <= innerHeight; }));
ok('with how good a picture this device gets behind it', (await p.textContent('#tier')) === 'low graphics' && (await p.locator('#tier .on').count()) === 1, `${await p.textContent('#tier')}, ${await p.locator('#tier .on').count()} of ${await p.locator('#tier i').count()} bars`);
ok('no errors', !errors.length, errors.slice(0, 2).join('; '));
await browser.close(); server.close();
console.log(bad ? `\n${bad} failed` : '\nall passed');
process.exit(bad ? 1 : 0);
