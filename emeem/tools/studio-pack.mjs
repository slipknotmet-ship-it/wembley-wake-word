/**
 * EMEEM - the large pictures of the Studio level (engine/studio/pack.js), verified.
 *
 * As in lens.mjs the page's frame loop is held and handed its clock by this file.
 * There is no graphics chip here: this says whether each picture arrives, where it
 * goes and what it costs to download, and never how fast it is.
 *
 * Usage: node tools/studio-pack.mjs [--url http://127.0.0.1:4579/] [parts]
 *   --files     what is in the folder and how big, for each place. Needs no browser
 *   --phones    levels 0 to 3 ask for nothing of it, and their script does not know it
 *   --swap      all of it arrives, in the right order, a piece in a frame, with no complaint
 *   --blocked   with the folder gone the game is the game without the pack (--keep PATH: its pictures)
 * Without parts: all of them.
 */
import { chromium } from 'playwright';
import { existsSync, readdirSync, statSync, writeFileSync } from 'node:fs';

const arg = (n) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : ''; };
const PARTS = ['--files', '--phones', '--swap', '--blocked'];
const part = (n) => process.argv.includes(n) || !PARTS.some((p) => process.argv.includes(p));
const URL_ = arg('--url') || 'http://127.0.0.1:4579/';
const PINNED = '/opt/pw-browsers/chromium';
const GROUNDS = ['forest', 'mountain', 'beach', 'city', 'moss', 'mud', 'scree', 'shingle', 'setts'];
const SKIES = ['forest', 'mountain', 'beach', 'city', 'dusk'];
const fails = [];
const ok = (label, cond, detail = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? ' -- ' + detail : ''}`);
  if (!cond) fails.push(label);
};
const mb = (n) => (n / 1048576).toFixed(2);

if (part('--files')) {
  console.log('\n== the folder ==');
  const home = new URL('../public/assets/studio/', import.meta.url);
  const size = (f) => (existsSync(new URL(f, home)) ? statSync(new URL(f, home)).size : 0);
  const g = Object.fromEntries(GROUNDS.map((n) => [n, size(`ground/${n}_c.avif`) + size(`ground/${n}_n.avif`)]));
  const s = Object.fromEntries(SKIES.map((n) => [n, size(`sky/${n}.avif`)]));
  for (const [n, v] of Object.entries(g)) console.log(`  ground ${n.padEnd(9)} ${mb(v)} MB`);
  for (const [n, v] of Object.entries(s)) console.log(`  sky    ${n.padEnd(9)} ${mb(v)} MB`);
  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  console.log(`  forest ${mb(g.forest + g.moss + g.mud + s.forest)}, mountain ${mb(g.mountain + g.scree + s.mountain)} (and the forest's moss), beach ${mb(g.beach + g.shingle + s.beach)}, city ${mb(g.city + g.setts + s.city)}, dusk ${mb(s.dusk)}`);
  ok('every ground and every sky is there', Object.values(g).every((v) => v > 1e5) && Object.values(s).every((v) => v > 1e5));
  const there = readdirSync(home, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).length;
  ok('and nothing else', there === GROUNDS.length * 2 + SKIES.length, `${there} files`);
  ok('in all it stays under 60 MB', sum(g) + sum(s) < 60 * 1048576, `${mb(sum(g) + sum(s))} MB`);
}

if (part('--phones') || part('--swap') || part('--blocked')) {
  const browser = await chromium.launch({
    ...(existsSync(PINNED) ? { executablePath: PINNED } : {}),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'],
  });
  const open = async (query, { block = false, size = [640, 360] } = {}) => {
    const page = await browser.newPage({ viewport: { width: size[0], height: size[1] } });
    const asked = [], said = [];
    page.on('request', (r) => asked.push(new URL(r.url()).pathname + new URL(r.url()).search));
    page.on('pageerror', (e) => said.push(e.message));
    page.on('console', (m) => { if (/error|warning/.test(m.type()) && !/KHR_parallel|GPU stall|ERR_FAILED|404/.test(m.text())) said.push(m.text().slice(0, 300)); });
    if (block) await page.route('**/assets/studio/**', (r) => r.abort());
    await page.addInitScript(() => {
      // The same throws of the dice and the same clock on every page, or two pages never show the same moment.
      let seed = 7;
      Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      let q = [];
      window.requestAnimationFrame = (f) => { q.push(f); return 0; };
      window.__frame = () => { const r = q; q = []; window.__now = (window.__now || 1e6) + 1000 / 60; for (const f of r) f(window.__now); };
      // How much is handed to the chip between one frame and the next.
      window.__handed = [0];
      const sub = WebGL2RenderingContext.prototype.texSubImage2D;
      WebGL2RenderingContext.prototype.texSubImage2D = function (...a) { if (window.__count && ArrayBuffer.isView(a[8])) { const h = window.__handed; h[h.length - 1] += a[8].byteLength; } return sub.apply(this, a); };
    });
    await page.goto(`${URL_}?${query}`, { waitUntil: 'load' });
    await page.waitForFunction(() => !!window.__EMEEM__, null, { timeout: 180000, polling: 200 });
    return { page, asked, said };
  };
  /** One view, stood still, after the same number of frames. */
  const look = (page, z = 0) => page.evaluate((at) => {
    const E = window.__EMEEM__;
    E.state.spawn.x = 6; E.state.spawn.z = at; E.startRun(); E.state.spawn.x = E.state.spawn.z = 0;
    const draw = E.engine.render;
    E.engine.render = () => {};
    for (let i = 0; i < 40; i++) { E.state.monster.pos.set(6, E.state.monster.pos.y, at + 45); window.__frame(); }
    E.engine.render = draw;
    for (let i = 0; i < 8; i++) { E.state.monster.pos.set(6, E.state.monster.pos.y, at + 45); window.__frame(); }
  }, z).then(() => page.screenshot({ timeout: 120000 }));
  const studio = (l) => l.filter((u) => u.includes('assets/studio/'));
  const script = (l) => l.filter((u) => /\/assets\/(pack|unpack)-[^/]*\.js/.test(u));

  if (part('--phones')) {
    console.log('\n== everybody else ==');
    for (const q of (arg('--only') || '0,1,2,3').split(',')) {
      const { page, asked } = await open(`q=${q}`);
      await page.waitForTimeout(1500);
      ok(`level ${q} asks for none of it`, !studio(asked).length && !script(asked).length, `${asked.length} files, ${studio(asked).length + script(asked).length} of them ours`);
      if (q === '0') {
        const main = await page.evaluate(async () => (await Promise.all([...document.scripts].filter((s) => s.src).map((s) => fetch(s.src).then((r) => r.text())))).join(''));
        ok('and its script carries no list of it', !/moss_c\.avif/.test(main), `${(main.length / 1024).toFixed(0)} KB`);
      }
      await page.close();
    }
  }

  if (part('--swap')) {
    console.log('\n== the swap ==');
    const { page, asked, said } = await open(`q=${arg('--level') || 2}&pack=1`, { size: [480, 270] });
    const t0 = Date.now();
    await page.evaluate(() => { window.__count = true; });
    let s;
    for (;;) {
      s = await page.evaluate(async () => {
        const E = window.__EMEEM__, r = E.engine.renderer, draw = E.engine.render;
        // Counting as if a frame had been drawn is enough for most of them: a real one takes this machine a second.
        E.engine.render = () => { r.info.render.frame++; };
        for (let i = 0; i < 12; i++) { window.__handed.push(0); window.__frame(); await new Promise((d) => setTimeout(d, 8)); }
        E.engine.render = draw;
        const p = E.ctx.assets.pack;
        if (!p) return { over: false };
        // A bare false would win this race every time: a promise kept long ago still answers a step later.
        return { ...p.state, over: await Promise.race([p.over.then(() => true), new Promise((d) => setTimeout(d, 0, false))]), most: Math.max(...window.__handed), size: E.ctx.assets.tex.groundD.image.width, gl: r.getContext().getError(), skies: Object.fromEntries(Object.entries(E.ctx.assets.skies).map(([n, k]) => [n, k.front.image.width])) };
      });
      if (s.over || Date.now() - t0 > 420000) break;
    }
    ok('all of it came', s.over && s.done.length === 14 && !s.lost.length, `${s.done.join(' ')}${s.lost.length ? ' LOST ' + s.lost.join(' ') : ''}, ${mb(s.bytes)} MB`);
    ok('the forest first, and its sky before that', s.done[0] === 'sky/forest' && s.done[1] === 'forest');
    // Not the storm's: there is nothing in it but soft cloud, and nothing of it gets sharper by being larger.
    ok('the skies are the large ones', SKIES.every((k) => s.skies[k] > 3000), JSON.stringify(s.skies));
    ok('the grounds too', s.size === 2048);
    ok('never more than one piece between two frames', s.most > 0 && s.most <= 4 << 20, `${mb(s.most)} MB at most`);
    ok('every file carries its stamp', studio(asked).length === 23 && studio(asked).every((u) => /\?[0-9a-f]{8}$/.test(u)), studio(asked)[0]);
    await look(page);
    ok('no complaint from the graphics side', !said.length && s.gl === 0 && !(await page.evaluate(() => window.__EMEEM__.engine.renderer.getContext().getError())), said.join(' | '));
    await page.close();
  }

  if (part('--blocked')) {
    console.log('\n== the folder gone ==');
    const { PNG } = await import('pngjs');
    const shots = [];
    // Twice without the pack: what those two differ by is the page's own doing, and not the pack's.
    for (const [query, block] of [['q=2&pack=0', false], ['q=2&pack=0', false], ['q=2&pack=1', true]]) {
      const { page } = await open(query, { block });
      await look(page);
      if (block) {
        await page.waitForFunction(() => !!window.__EMEEM__.ctx.assets.pack, null, { timeout: 60000, polling: 100 });
        await page.evaluate(() => Promise.race([window.__EMEEM__.ctx.assets.pack.over, new Promise((d) => setTimeout(d, 60000))]));
        const s = await page.evaluate(() => window.__EMEEM__.ctx.assets.pack.state);
        ok('it gives up, and says what is missing', s.lost.length === 4 && !s.done.length && !s.busy, s.lost.join(' '));
      }
      const shot = await look(page);
      if (arg('--keep')) writeFileSync(`${arg('--keep')}${shots.length}.png`, shot);
      shots.push(PNG.sync.read(shot).data);
      await page.close();
    }
    const apart = (a, b) => { let sum = 0; for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]); return sum / a.length; };
    const own = apart(shots[0], shots[1]), packs = apart(shots[0], shots[2]);
    ok('and the picture is the one without the pack', packs < 1.5, `${packs.toFixed(2)} of 255 apart on average, and two pages without the pack ${own.toFixed(2)}`);
  }
  await browser.close();
}
console.log(fails.length ? `\n${fails.length} FAILED\n - ${fails.join('\n - ')}\n` : '\nall passed\n');
process.exit(fails.length ? 1 : 0);
