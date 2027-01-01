/**
 * EMEEM - the picture pipeline, verified in the real game: drawing small and
 * rebuilding sharp, contact shade, misty light, the grade, and every way out of
 * it when a device cannot manage.
 *
 * A picture is judged against the best this scene can look: the same frame drawn
 * at sixteen times the pixels and averaged down. The page's frame loop is held
 * and handed its clock by this file, so every frame measured is a real one.
 *
 * Usage: node tools/lens.mjs [--url http://127.0.0.1:4199/] [--all] [--cost]
 *   --all   judges the rebuilt picture in all four places, not only the forest
 *   --cost  only prints what each level costs a phone, and needs no browser
 */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { TIERS, createGovernor } from '../src/engine/quality.js';

const _u = process.argv.indexOf('--url');
const URL = (_u >= 0 && process.argv[_u + 1]) || 'http://127.0.0.1:4199/';
const PINNED = '/opt/pw-browsers/chromium';
const fails = [];
const ok = (label, cond, detail = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? ' -- ' + detail : ''}`);
  if (!cond) fails.push(label + (detail ? ': ' + detail : ''));
};

/* ------------------------------------------------- what a phone is asked for */
/**
 * Counted in texture reads, which is what the lens passes are made of. They are
 * counted from the shaders in post.js and upscale.js. What a pixel of the WORLD
 * costs was measured against them in the same renderer (time against size, with
 * nothing else changing): as long as fifty reads in the city, ninety in the
 * forest, where grass is drawn in front of trees in front of rocks. What
 * multisampling cost before is left out, so "before" is a little flattered.
 */
const WORLD = { city: 50, forest: 90 };
function cost(level, cssW, cssH, dpr) {
  const T = TIERS[level];
  const size = (d, k = 1) => Math.round(Math.round(cssW * Math.min(dpr, d)) * k) * Math.round(Math.round(cssH * Math.min(dpr, d)) * k) / 1e6;
  const before = size([1.0, 1.25, 1.6, 2.0][level]);
  if (T.post < 2) return { before, shown: size(T.dpr), drawn: size(T.dpr), lens: 0 };
  const shown = size(T.up.dpr);
  const drawn = size(T.up.dpr, T.up.phone[0]);
  const lens = (drawn / 4) * (5 + T.taps[0] + T.steps[0] * 3)   // contact and air: which way it faces, taps; smoke, shadow and leaves a step
    + (drawn / 4) * 10                                  // smoothed across and down
    + drawn * 6                                         // put together
    + shown * 16                                        // rebuilt: nine neighbours, five of the past, two depths
    + (shown / 16) * (4 + 5 + 9) * 1.33                 // glare
    + shown * 6;                                        // finish: sharpen, glare, grade
  return { before, shown, drawn, lens };
}

console.log('\n--- what it costs a 2340x1080 phone (780x360 at 3x), in millions ---');
for (let l = 3; l >= 0; l--) {
  const c = cost(l, 780, 360, 3);
  const was = (p) => c.before * WORLD[p], now = (p) => c.drawn * WORLD[p] + c.lens;
  console.log(`  ${TIERS[l].name.padEnd(7)} before: ${c.before.toFixed(3)} px drawn = ${was('city').toFixed(0)} reads in the city, ${was('forest').toFixed(0)} in the forest`
    + `   now: ${c.drawn.toFixed(3)} px drawn for ${c.shown.toFixed(3)} shown, + ${c.lens.toFixed(0)} for the lens = ${now('city').toFixed(0)} and ${now('forest').toFixed(0)}`);
  ok(`${TIERS[l].name} costs a phone no more than it did`, now('city') <= was('city') * 1.005 && now('forest') <= was('forest') * 1.005, `${Math.round((now('city') / was('city')) * 100)}% in the city, ${Math.round((now('forest') / was('forest')) * 100)}% in the forest`);
}
if (process.argv.includes('--cost')) process.exit(fails.length ? 1 : 0);

/* ------------------------------------------------------------- the stopwatch */
console.log('\n--- the stopwatch ---');
/** Plays a made-up phone to the governor: `ms(level, step)` is how long its frames take. */
function phone(start, ms, frames = 6000) {
  const said = [];
  let level = start;
  let step = 0;
  const g = createGovernor({ level: start, pinned: false }, (l) => { level = l; step = 0; said.push('level ' + l); },
    { count: () => TIERS[level].up.phone.length, set: (i) => { step = i; said.push('step ' + i); } });
  for (let i = 0; i < frames; i++) g.sample(ms(level, step));
  return { level, step, said };
}
{
  const fast = phone(3, () => 16.7);
  ok('A fast phone is left alone', fast.said.length === 0, fast.said.join(', '));
  const pixels = phone(3, (l, s) => 34 * (TIERS[l].up.phone[s] / TIERS[3].up.phone[0]) ** 2 * (l < 3 ? 0.7 : 1));
  ok('Too many pixels costs resolution first, and only that if it is enough', pixels.said[0] === 'step 1' && pixels.level === 3, pixels.said.join(', '));
  const slow = phone(3, (l, s) => 20 + l * 14 - s);
  ok('A slow phone ends up a level or more down', slow.level < 3, slow.said.join(', '));
  const locked = phone(3, () => 33.4);
  ok('A phone locked at 30 frames gets its picture back', locked.level === 3 && locked.step === 0, locked.said.join(', '));
}

/* ------------------------------------------------------------------ the game */
const browser = await chromium.launch({
  ...(existsSync(PINNED) ? { executablePath: PINNED } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'],
});
async function open(query, before) {
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  await page.addInitScript(() => {
    let s = 12345;
    Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    window.__held = null;
    window.requestAnimationFrame = (f) => { window.__held = f; return 0; };
  });
  if (before) await page.addInitScript(before);
  await page.goto(URL + (URL.includes('?') ? '&' : '?') + query, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.__EMEEM__ && !!window.__held, null, { timeout: 120000, polling: 100 });
  await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, THREE = E.ctx.THREE;
    const R = E.engine.renderer, gl = R.getContext();
    const draw = E.engine.render;
    let now = performance.now();
    const T = window.__T = {
      draw,
      step(dt = 1 / 60, drawn = false) { E.engine.render = drawn ? draw : () => {}; now += dt * 1000; window.__held(now); E.engine.render = draw; },
      key(code, down) { window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: code, bubbles: true })); },
      calm() { S.monster.pos.set(S.player.pos.x, S.monster.pos.y, S.player.pos.z + 45); S.monster.vel.set(0, 0, 0); },
      fresh(x, z) { S.env.time = 'day'; S.env.weather = 'clear'; S.spawn.x = x; S.spawn.z = z; E.startRun(); T.calm(); },
      /** Only the last few frames are drawn, and the picture remembers no more than those. */
      run(n, drawn = 0) { for (let i = 0; i < n; i++) { T.calm(); T.step(1 / 60, i >= n - drawn); } },
      grab() { const w = R.domElement.width, h = R.domElement.height, b = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); return { w, h, b }; },
      /** The same frame, sixteen samples a pixel, straight from the scene. */
      best(k = 4) {
        const w = R.domElement.width, h = R.domElement.height;
        const t = new THREE.WebGLRenderTarget(w * k, h * k, { colorSpace: THREE.SRGBColorSpace, internalFormat: 'RGBA8' });
        t.isXRRenderTarget = true;                             // tone mapped as it is drawn; see post.js
        R.setRenderTarget(t); R.render(E.engine.scene, E.engine.camera);
        const b = new Uint8Array(w * k * h * k * 4);
        R.readRenderTargetPixels(t, 0, 0, w * k, h * k, b); R.setRenderTarget(null); t.dispose();
        const o = new Float32Array(w * h * 4);
        for (let y = 0; y < h * k; y++) { const Y = ((y / k) | 0) * w; for (let x = 0; x < w * k; x++) { const i = (y * w * k + x) * 4, j = (Y + ((x / k) | 0)) * 4; o[j] += b[i]; o[j + 1] += b[i + 1]; o[j + 2] += b[i + 2]; } }
        for (let i = 0; i < o.length; i++) o[i] /= k * k;
        return { w, h, b: o };
      },
      /** Decibels of likeness, and how much too bright the worst pixel in a thousand is. */
      like(a, r, box) {
        const { w, h } = a, [x0, y0, x1, y1] = box || [2, 2, w - 2, h - 2], over = [];
        let e = 0, n = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * w + x) * 4, d = (a.b[i] - r.b[i]) * 0.299 + (a.b[i + 1] - r.b[i + 1]) * 0.587 + (a.b[i + 2] - r.b[i + 2]) * 0.114; e += d * d; n++; over.push(d); }
        over.sort((p, q) => p - q);
        return { db: 10 * Math.log10(65025 / (e / n)), over: over[Math.floor(n * 0.999)] };
      },
      /** Boxes round the sweets near enough to look at. They bob and spin, so they smear first. */
      sweets(w, h) {
        const cam = E.engine.camera, out = [], at = new THREE.Vector3(), size = new THREE.Vector3();
        for (const o of E.engine.scene.getObjectByName('emeems').children) {
          if (!o.isMesh || !o.visible) continue;
          const d = o.getWorldPosition(at).distanceTo(cam.position);
          if (d < 2 || d > 12) continue;
          if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
          const r = Math.ceil(o.geometry.boundingSphere.radius * o.getWorldScale(size).x * h / 2 * cam.projectionMatrix.elements[5] / d) + 1;
          at.project(cam);
          const x = ((at.x * 0.5 + 0.5) * w) | 0, y = ((at.y * 0.5 + 0.5) * h) | 0;
          if (r > 4 && at.z < 1 && x > r + 2 && y > r + 2 && x < w - r - 2 && y < h - r - 2) out.push([x - r, y - r, x + r, y + r]);
        }
        return out;
      },
      apart(a, b) { let e = 0; for (let i = 0; i < a.b.length; i += 4) e += Math.abs(a.b[i] - b.b[i]) + Math.abs(a.b[i + 1] - b.b[i + 1]) + Math.abs(a.b[i + 2] - b.b[i + 2]); return e / (a.b.length / 4) / 3; },
      black(a) { let n = 0; for (let i = 0; i < a.b.length; i += 4) if (a.b[i] + a.b[i + 1] + a.b[i + 2] < 24) n++; return n / (a.b.length / 4); },
    };
  });
  return { page, errors };
}

const main = await open('q=3');
const page = main.page;

console.log('\n--- a phone, held sideways ---');
const start = await page.evaluate(() => {
  const E = window.__EMEEM__, L = E.engine.lens, R = E.engine.renderer;
  __T.fresh(0, 0); __T.run(6, 2);
  const inner = [L.post.width, L.post.height], out = [R.domElement.width, R.domElement.height];
  const e = E.engine.camera.projectionMatrix.elements;
  return { on: L.on, up: L.up, inner, out, aa: R.getContext().getContextAttributes().antialias, nudge: [e[8], e[9]], gpu: { ...E.engine.gpu }, spend: { ...L.spend } };
});
ok('The lens and the rebuilt picture are on without being asked for', start.on && start.up);
ok('The world is drawn small and shown full size', start.inner[0] < start.out[0] * 0.75, `${start.inner.join('x')} for ${start.out.join('x')}`);
ok('Nobody pays for a multisampled screen the world never touches', !start.aa);
ok('The nudge is off the camera again after every frame', start.nudge[0] === 0 && start.nudge[1] === 0, start.nudge.join(', '));
ok('Inside the drawing budget', start.gpu.calls < 320 && start.gpu.triangles < 400000, `${start.gpu.calls} calls, ${start.gpu.triangles} triangles`);

console.log('\n--- rebuilt, against the best it could be ---');
const sweets = { n: 0, up: 0, plain: 0 };
const places = { forest: [0, 0], mountain: [0, -165], city: [0, -350], beach: [0, -640] };
for (const [name, at] of Object.entries(places)) {
  if (name !== 'forest' && !process.argv.includes('--all')) continue;
  for (const mode of ['running', 'standing']) {
    const r = await page.evaluate(([at, mode]) => {
      const E = window.__EMEEM__, S = E.state, P = E.engine.lens.post, T = window.__T;
      // Only the rebuilding is on trial, so nothing else may touch the picture.
      Object.assign(P.on, { ao: false, air: false, glow: false, grade: false, film: false });
      const rect = E.engine.setPortraitRect; rect(null); E.engine.setPortraitRect = () => {};
      T.fresh(...at); T.key('KeyW', true); T.run(70);
      if (mode === 'standing') { T.key('KeyW', false); T.run(40); }
      T.run(24, 24);
      const speed = Math.hypot(S.player.vel.x, S.player.vel.z);
      const up = T.grab();
      P.on.stretch = true; P.on.sharpen = false; T.draw(); const plain = T.grab();
      const best = T.best();
      Object.assign(P.on, { ao: true, air: true, glow: true, grade: true, film: true, stretch: false, sharpen: true });
      E.engine.setPortraitRect = rect; T.key('KeyW', false);
      const c = new E.ctx.THREE.Vector3(S.player.pos.x, S.player.pos.y + 0.7, S.player.pos.z).project(E.engine.camera);
      const x = ((c.x * 0.5 + 0.5) * up.w) | 0, y = ((c.y * 0.5 + 0.5) * up.h) | 0;
      const hand = [x - 60, y - 45, x + 60, y + 55];
      const round = T.sweets(up.w, up.h).map((b) => [T.like(up, best, b).db, T.like(plain, best, b).db]);
      return { round, speed, up: T.like(up, best), plain: T.like(plain, best), handUp: T.like(up, best, hand), handPlain: T.like(plain, best, hand) };
    }, [at, mode]);
    for (const [a, b] of r.round) { sweets.n++; sweets.up += 10 ** (-a / 10); sweets.plain += 10 ** (-b / 10); }
    ok(`${name}, ${mode}: closer to the truth than stretching`, r.up.db > r.plain.db + 0.3, `${r.up.db.toFixed(2)} dB against ${r.plain.db.toFixed(2)}, at ${r.speed.toFixed(1)} m/s`);
    ok(`${name}, ${mode}: no bright trail behind the hand`, r.handUp.over < r.handPlain.over + 6 && r.up.over <= r.plain.over, `brightest error ${r.handUp.over.toFixed(0)} against ${r.handPlain.over.toFixed(0)} round the hand, ${r.up.over.toFixed(0)} against ${r.plain.over.toFixed(0)} overall`);
  }
}

{
  const db = (e) => -10 * Math.log10(e / sweets.n);
  ok('The sweets come out at least as well as stretched ones', sweets.n > 0 && db(sweets.up) >= db(sweets.plain), `${db(sweets.up).toFixed(2)} dB against ${db(sweets.plain).toFixed(2)}, ${sweets.n} of them`);
}

console.log('\n--- each effect can be seen ---');
const seen = await page.evaluate(() => {
  const E = window.__EMEEM__, P = E.engine.lens.post, T = window.__T;
  T.fresh(0, 0); T.key('KeyW', true); T.run(60); T.key('KeyW', false); T.run(20, 8);
  const settle = () => { for (let i = 0; i < 6; i++) T.draw(); return T.grab(); };
  const all = settle(), out = { still: T.apart(all, settle()), black: T.black(all) };
  for (const k of ['ao', 'air', 'grade']) { P.on[k] = false; out[k] = T.apart(all, settle()); P.on[k] = true; }
  return out;
});
ok('Standing still, the picture holds still', seen.still < 2.0, `${seen.still.toFixed(2)} of 255 between frames, grain and grass included`);
for (const [k, name] of [['ao', 'Contact shade'], ['air', 'Misty light'], ['grade', 'The grade']]) ok(`${name} changes the forest`, seen[k] > seen.still + 1, `${seen[k].toFixed(1)} of 255`);
ok('And nothing has gone black', seen.black < 0.1, `${(seen.black * 100).toFixed(1)}%`);

console.log('\n--- cuts, steps and levels ---');
const cuts = await page.evaluate(() => {
  const E = window.__EMEEM__, En = E.engine, T = window.__T, V = E.ctx.THREE.Vector3;
  const age = () => En.lens.post.upscaler.age;
  const two = () => { T.draw(); T.draw(); };
  const out = {};
  two(); En.snapCamera(E.state.player.pos); out.snap = age();
  two(); En.setCinematic(new V(0, 4, 6), new V(0, 1, 0)); out.cinema = age(); T.step(1 / 60, true); two();
  En.setCinematic(new V(30, 4, 6), new V(30, 1, 0)); T.step(1 / 60, true); out.jump = age();      // a hard cut nobody announced
  En.setCinematic(null, null); out.cinemaEnd = age();
  two(); T.fresh(0, 0); out.newRun = age();
  T.run(2, 2); En.setScaleStep(1); T.draw(); out.step = [En.lens.post.width, En.lens.scale]; out.stepBlack = T.black(T.grab()); En.setScaleStep(0);
  out.levels = [];
  for (const l of [2, 1, 0]) { En.setTier(l); out.levelCut = age(); two(); out.levels.push({ l, on: En.lens.on, w: En.lens.post.width, out: En.renderer.domElement.width, black: T.black(T.grab()), calls: En.gpu.calls, tris: En.gpu.triangles }); }
  En.setTier(3);
  return out;
});
ok('Forgets when the camera is snapped, taken over, handed back, or a run starts', [cuts.snap, cuts.cinema, cuts.cinemaEnd, cuts.newRun, cuts.levelCut].every((a) => a === 0), JSON.stringify([cuts.snap, cuts.cinema, cuts.cinemaEnd, cuts.newRun, cuts.levelCut]));
ok('Notices a jump nobody announced', cuts.jump === 1, `age ${cuts.jump}`);
ok('A step down draws smaller and still draws', cuts.step[0] < start.inner[0] && cuts.stepBlack < 0.2, cuts.step.join(' wide at '));
ok('Every level below still draws, through the same lens', cuts.levels.every((l) => l.on && l.w < l.out && l.black < 0.2), cuts.levels.map((l) => `${l.l}: ${l.w} for ${l.out}`).join(', '));
ok('Level 2 is inside the drawing budget', cuts.levels[0].calls < 320 && cuts.levels[0].tris < 400000, `${cuts.levels[0].calls} calls, ${cuts.levels[0].tris} triangles`);

console.log('\n--- ways out ---');
const drop = await page.evaluate(() => { const E = window.__EMEEM__; E.engine.lens.drop('the suite asked'); __T.run(2, 2); return { on: E.engine.lens.on, black: __T.black(__T.grab()) }; });
ok('Dropping it mid-game goes straight to the screen', !drop.on && drop.black < 0.2);
ok('No errors on the page', main.errors.length === 0, main.errors.slice(0, 2).join(' | '));
await page.close();

const look = () => { const E = window.__EMEEM__, L = E.engine.lens; __T.fresh(0, 0); __T.run(4, 2); return { on: L.on, up: L.up, aa: E.engine.renderer.getContext().getContextAttributes().antialias, samples: L.post ? L.post.targets.main.samples : 0, black: __T.black(__T.grab()) }; };
{
  // A phone that cannot draw into half-float pictures.
  const p = await open('q=2', () => { const g = WebGL2RenderingContext.prototype, was = g.getExtension; g.getExtension = function (n) { return /color_buffer_(half_)?float/.test(n) ? null : was.call(this, n); }; });
  const r = await p.page.evaluate(look);
  ok('No half-float pictures: straight to a smoothed screen', !r.on && r.aa && r.black < 0.2, JSON.stringify(r));
  await p.page.close();
}
{
  // A phone whose compiler chokes on the biggest of the new shaders.
  const p = await open('q=2', () => { const g = WebGL2RenderingContext.prototype, was = g.shaderSource; g.shaderSource = function (s, t) { was.call(this, s, /post-upscale/.test(t) ? t + '\nthis is not a shader' : t); }; });
  const r = await p.page.evaluate(look);
  ok('A shader that will not build: straight to the screen', !r.on && r.black < 0.2, JSON.stringify(r));
  await p.page.close();
}
{
  const p = await open('q=2&up=0');
  const r = await p.page.evaluate(look);
  ok('?up=0 keeps the lens and multisamples instead', r.on && !r.up && r.samples === 4 && r.black < 0.2, JSON.stringify(r));
  await p.page.close();
}
{
  const p = await open('q=1');
  const r = await p.page.evaluate(look);
  ok('A modest phone draws straight to a multisampled screen', !r.on && r.aa && r.black < 0.2, JSON.stringify(r));
  await p.page.close();
}

await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED\n` : '\nall good\n');
process.exit(fails.length ? 1 : 0);
