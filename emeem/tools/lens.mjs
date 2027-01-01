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
 *   --all   judges the rebuilt picture in all four places, not only forest and city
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
  if (T.post < 2) return { before, shown: size(T.dpr), drawn: size(T.dpr), lens: 0, up: size(T.up.dpr, T.up.phone[0]) };
  const shown = size(T.up.dpr);
  const drawn = size(T.up.dpr, T.up.phone[0]);
  const lens = (drawn / 4) * (5 + T.taps[0] + T.steps[0] * 3)   // contact and air: which way it faces, taps; smoke, shadow and leaves a step
    + (drawn / 4) * 10                                  // smoothed across and down
    + drawn * 6                                         // put together
    + shown * 16                                        // rebuilt: nine neighbours, five of the past, its depth, and who moved
    + drawn * 0.5                                       // who moves, and how far: a read for each pixel of the hand, him and the sweets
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
const PX = (l, s, kind = 'phone', dpr = 3) => 780 * Math.min(dpr, TIERS[l].up.dpr) * TIERS[l].up[kind][s];
/** Plays a made-up phone to the governor: `ms(level, step)` is how long its frames take. */
function phone(start, ms, frames = 9000) {
  const said = [];
  let level = start;
  let step = 0;
  const g = createGovernor({ level: start, pinned: false }, (l) => { level = l; step = 0; said.push('level ' + l); },
    { count: () => TIERS[level].up.phone.length, set: (i) => { step = i; said.push('step ' + i); }, across: (i) => PX(level, i) });
  for (let i = 0; i < frames; i++) g.sample(ms(level, step));
  return { level, step, said, ms: ms(level, step) };
}
{
  const fast = phone(3, () => 16.7);
  ok('A fast phone is left alone', fast.said.length === 0, fast.said.join(', '));
  let tick = 0;
  const pixels = phone(3, (l, s) => (32 + (tick++ % 5) * 2) * (TIERS[l].up.phone[s] / TIERS[3].up.phone[0]) ** 2 * (l < 3 ? 0.7 : 1));
  ok('Too many pixels costs resolution first, and only that if it is enough', pixels.said[0] === 'step 1' && pixels.level === 3, pixels.said.join(', '));
  const slow = phone(3, (l, s) => 20 + l * 14 - s);
  ok('A slow phone ends up a level or more down', slow.level < 3, slow.said.join(', '));
  const locked = phone(3, () => 33.4);
  ok('A phone locked at 30 frames gets its picture back', locked.level === 3 && locked.step === 0, locked.said.join(', '));
  // Phones that take as long as the work does: the world by the pixel, the lens
  // by the read, and a few milliseconds nothing can take away. Uneven, as real
  // ones are. They were once helped a little and then sent back to the top.
  const work = (l, s) => { const c = cost(l, 780, 360, 3), T = TIERS[l], k = (T.up.phone[s] / T.up.phone[0]) ** 2; return (c.up || c.drawn) * k * 70 * (0.64 + 0.12 * l) + (c.up || c.drawn) * k * 8 + 17 * (780 * 360 * T.up.dpr ** 2) / 1e6 + 6 * (780 * 360 * T.up.dpr ** 2) / 1e6; };
  for (const start of [3, 2]) for (const first of [36, 60, 90, 130]) {
    let seed = 9;
    const r = phone(start, (l, s) => { seed = (seed * 16807) % 2147483647; return Math.max(16.7, (4 + (first - 4) * work(l, s) / work(start, 0)) * (0.85 + 0.3 * seed / 2147483647)); });
    ok(`Frames of ${first} ms at ${TIERS[start].name}: relief, and for good`, r.ms < Math.max(30, first * 0.5) && !(r.level === start && r.step === 0), `${r.ms.toFixed(0)} ms by ${r.said.join(', ')}`);
  }
  let heavier = '';
  for (const [kind, dpr] of [['phone', 3], ['phone', 2], ['pc', 2], ['pc', 1]]) {
    let l = 3, s = 0, was = Infinity;
    const g = createGovernor({ level: 3, pinned: false }, (x) => { l = x; s = 0; }, { count: () => TIERS[l].up[kind].length, set: (i) => { s = i; }, across: (i) => PX(l, i, kind, dpr) });
    for (let i = 0; i < 9000; i++) { const now = PX(l, s, kind, dpr); if (now > was * 1.01) heavier += ` ${kind} at ${dpr}: level ${l} step ${s}`; was = now; g.sample(70 + (i % 7) * 4); }
  }
  ok('Every step down really draws less', !heavier, heavier);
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
    // Dice are thrown while files arrive, and those come in any order.
    window.__dice = () => { s = 777; };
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
      fresh(x, z) { window.__dice(); S.env.time = 'day'; S.env.weather = 'clear'; S.spawn.x = x; S.spawn.z = z; E.startRun(); T.calm(); },
      /** Only the last few frames are drawn, and the picture remembers no more than those. */
      run(n, drawn = 0) { for (let i = 0; i < n; i++) { T.calm(); T.step(1 / 60, i >= n - drawn); } },
      grab() { const w = R.domElement.width, h = R.domElement.height, b = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); return { w, h, b }; },
      /** Which pixels are this body's, a pixel wider all round. */
      only(name, best) {
        const o = E.engine.scene.getObjectByName(name), sh = R.shadowMap; o.visible = false; sh.autoUpdate = false; const bare = T.best(); o.visible = true; sh.autoUpdate = true;
        const { w, h } = best, a = new Uint8Array(w * h), m = new Uint8Array(w * h);
        for (let i = 0; i < a.length; i++) a[i] = Math.abs(best.b[i * 4] - bare.b[i * 4]) + Math.abs(best.b[i * 4 + 1] - bare.b[i * 4 + 1]) + Math.abs(best.b[i * 4 + 2] - bare.b[i * 4 + 2]) > 12 ? 1 : 0;
        for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; m[i] = a[i] | a[i - 1] | a[i + 1] | a[i - w] | a[i + w]; }
        return m;
      },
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
      like(a, r, box, mask) {
        const { w, h } = a, [x0, y0, x1, y1] = box || [2, 2, w - 2, h - 2], over = [];
        let e = 0, n = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { if (mask && !mask[y * w + x]) continue; const i = (y * w + x) * 4, d = (a.b[i] - r.b[i]) * 0.299 + (a.b[i + 1] - r.b[i + 1]) * 0.587 + (a.b[i + 2] - r.b[i + 2]) * 0.114; e += d * d; n++; over.push(d); }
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
  if (name !== 'forest' && name !== 'city' && !process.argv.includes('--all')) continue;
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
      const best = T.best(), mine = T.only('player', best);
      Object.assign(P.on, { ao: true, air: true, glow: true, grade: true, film: true, stretch: false, sharpen: true });
      E.engine.setPortraitRect = rect; T.key('KeyW', false);
      const c = new E.ctx.THREE.Vector3(S.player.pos.x, S.player.pos.y + 0.7, S.player.pos.z).project(E.engine.camera);
      const x = ((c.x * 0.5 + 0.5) * up.w) | 0, y = ((c.y * 0.5 + 0.5) * up.h) | 0;
      const hand = [x - 60, y - 45, x + 60, y + 55];
      const round = T.sweets(up.w, up.h).map((b) => [T.like(up, best, b).db, T.like(plain, best, b).db]);
      return { round, speed, up: T.like(up, best), plain: T.like(plain, best), handUp: T.like(up, best, hand), handPlain: T.like(plain, best, hand), skinUp: T.like(up, best, null, mine), skinPlain: T.like(plain, best, null, mine) };
    }, [at, mode]);
    for (const [a, b] of r.round) { sweets.n++; sweets.up += 10 ** (-a / 10); sweets.plain += 10 ** (-b / 10); }
    ok(`${name}, ${mode}: closer to the truth than stretching`, r.up.db > r.plain.db + 0.3, `${r.up.db.toFixed(2)} dB against ${r.plain.db.toFixed(2)}, at ${r.speed.toFixed(1)} m/s`);
    ok(`${name}, ${mode}: no bright trail behind the hand`, r.handUp.over < r.handPlain.over + 6 && r.up.over <= r.plain.over, `brightest error ${r.handUp.over.toFixed(0)} against ${r.handPlain.over.toFixed(0)} round the hand, ${r.up.over.toFixed(0)} against ${r.plain.over.toFixed(0)} overall`);
    // Not in the forest, where half of what is on the hand is the grass in front of it.
    if (name !== 'forest') ok(`${name}, ${mode}: the hand itself is about as true as a stretched one`, r.skinUp.db > r.skinPlain.db - 1, `${r.skinUp.db.toFixed(2)} dB against ${r.skinPlain.db.toFixed(2)}`);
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
  // From one frame to the next, once it has seen everything; and the same when it may remember nothing.
  const next = (each) => { let d = 0; each(); T.draw(); let a = T.grab(); for (let i = 0; i < 4; i++) { each(); T.draw(); const c = T.grab(); d += T.apart(a, c) / 4; a = c; } return d; };
  const bare = next(() => P.upscaler.cut());
  for (let i = 0; i < 32; i++) T.draw();
  const still = next(() => {}), all = settle(), out = { still, bare, noise: T.apart(all, settle()), black: T.black(all) };
  for (const k of ['ao', 'air', 'grade']) { P.on[k] = false; out[k] = T.apart(all, settle()); P.on[k] = true; }
  // The shade itself, before it is laid over the picture: how much light it takes off what is near.
  settle();
  const t = P.targets.airA, px = new Uint16Array(t.width * t.height * 4), R = E.engine.renderer, num = E.ctx.THREE.DataUtils.fromHalfFloat;
  R.readRenderTargetPixels(t, 0, 0, t.width, t.height, px); R.setRenderTarget(null);
  let sum = 0, n = 0;
  for (let i = 0; i < px.length; i += 4) if (num(px[i + 3]) < 30) { sum += 1 - num(px[i]); n++; }
  out.shade = sum / n; out.near = n / (px.length / 4);
  return out;
});
ok('Standing still, the picture holds still', seen.still < 1 && seen.still < seen.bare * 0.2, `${seen.still.toFixed(2)} of 255 from one frame to the next, grain included; ${seen.bare.toFixed(2)} if it remembered nothing`);
for (const [k, name] of [['air', 'Misty light'], ['grade', 'The grade']]) ok(`${name} changes the forest`, seen[k] > seen.noise + 1, `${seen[k].toFixed(1)} of 255`);
// Needles fall and crowns sway, which is a good part of any difference between two pictures. So the shade is asked for twice.
ok('Contact shade changes the forest', seen.ao > seen.noise * 1.5, `${seen.ao.toFixed(2)} of 255, and ${seen.noise.toFixed(2)} with nothing changed`);
ok('And it takes light off what is near', seen.near > 0.2 && seen.shade > 0.08 && seen.shade < 0.5, `${(seen.shade * 100).toFixed(1)}% on average, over ${(seen.near * 100).toFixed(0)}% of the picture`);
ok('And nothing has gone black', seen.black < 0.1, `${(seen.black * 100).toFixed(1)}%`);

console.log('\n--- who moves, and what is in the way ---');
const moves = await page.evaluate(() => {
  const E = window.__EMEEM__, S = E.state, En = E.engine, P = En.lens.post, U = P.upscaler, T = window.__T, THREE = E.ctx.THREE, R = En.renderer;
  const out = {};
  const half = (t) => { const a = new Uint16Array(t.width * t.height * 4); R.readRenderTargetPixels(t, 0, 0, t.width, t.height, a); R.setRenderTarget(null); return a; };
  const num = THREE.DataUtils.fromHalfFloat;
  // He stands alone in front of the lens and is moved by hand: what is written
  // down for him must be that, and not what some walker's bones are doing.
  T.fresh(0, -640); T.run(4);
  const him = En.scene.getObjectByName('monster');
  const put = () => { S.monster.pos.set(S.player.pos.x + 2, S.monster.pos.y, S.player.pos.z - 5); S.monster.vel.set(0, 0, 0); };
  for (let i = 0; i < 4; i++) { put(); T.step(1 / 60, i > 1); }
  T.draw();
  const at = () => him.getWorldPosition(new THREE.Vector3()).setY(1.6).project(En.camera);
  const a = at(); him.position.x += 0.12; him.updateMatrixWorld(true); T.draw(); const b = at();
  const m = half(U.motion.target), W = U.motion.target.width, H = U.motion.target.height;
  const cx = ((b.x * 0.5 + 0.5) * W) | 0, cy = ((b.y * 0.5 + 0.5) * H) | 0, xs = [];
  for (let y = cy - 20; y < cy + 20; y++) for (let x = cx - 12; x < cx + 12; x++) { const i = (y * W + x) * 4; if (num(m[i + 3]) > 0.5) xs.push(num(m[i]) * W); }
  xs.sort((p, q) => p - q);
  out.him = { seen: xs.length, moved: xs[xs.length >> 1], truth: (a.x - b.x) * 0.5 * W };
  // He is between the lens and the hand, and opens up. Dots: pixels far from all eight round them.
  const dots = (g, x0, y0, x1, y1) => {
    let n = 0; const l = (i) => g.b[i] * 0.299 + g.b[i + 1] * 0.587 + g.b[i + 2] * 0.114;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * g.w + x) * 4, v = l(i); let lo = 255, hi = 0; for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) if (j || k) { const q = l(i + (j * g.w + k) * 4); if (q < lo) lo = q; if (q > hi) hi = q; } if (v > hi + 9 || v < lo - 9) n++; }
    return n;
  };
  const close = () => {
    for (let i = 0; i < 12; i++) { S.monster.pos.set(S.player.pos.x + 0.4, S.monster.pos.y, S.player.pos.z + 3.2); T.step(1 / 60, i > 2); }
    const g = T.grab(), c = new THREE.Vector3(S.player.pos.x, S.player.pos.y + 0.6, S.player.pos.z).project(En.camera), x = ((c.x * 0.5 + 0.5) * g.w) | 0, y = ((c.y * 0.5 + 0.5) * g.h) | 0;
    return dots(g, x - 60, Math.max(1, y - 120), x + 60, y + 45);   // down to his shorts
  };
  S.player.invuln = 99;
  T.fresh(0, -640); S.player.invuln = 99; T.run(20); out.glass = close();
  const see = U.uniforms.uSee; U.uniforms.uSee = { value: new THREE.Vector4() }; U.materials[0].needsUpdate = true;
  T.fresh(0, -640); S.player.invuln = 99; T.run(20); out.plain = close();
  U.uniforms.uSee = see; U.materials[0].needsUpdate = true;
  // A canoe is not one of the things that open: it must come out the same whether
  // or not the upscaler looks out for them. If it could not tell, `fooled` says by how much.
  T.fresh(0, -240); T.run(2);
  const c = E.boats.debug().boats[0]; S.player.pos.set(c.x, 0, c.z + 0.3); T.calm(); T.run(3); out.aboard = !!S.player.boat;
  // Out of the reeds, and then always sixteen frames: one whole round of nudges.
  T.key('KeyW', true); T.key('KeyD', true); T.run(50); T.key('KeyD', false); T.run(16); T.key('KeyW', false); T.run(4, 1);
  const settle = () => { for (let i = 0; i < 16; i++) T.draw(); return T.grab(); };
  const apart = (p, q) => { const v = new THREE.Vector3(S.player.pos.x, S.player.pos.y + 0.4, S.player.pos.z).project(En.camera), x = ((v.x * 0.5 + 0.5) * p.w) | 0, y = ((v.y * 0.5 + 0.5) * p.h) | 0; let d = 0, n = 0; for (let j = y - 50; j < y + 30; j++) for (let k = x - 40; k < x + 40; k++) { const i = (j * p.w + k) * 4 + 1; d += Math.abs(p.b[i] - q.b[i]); n++; } return d / n; };
  Object.assign(P.on, { film: false });
  settle(); const once = settle(), real = settle(), mark = U.uniforms.tMark.value;
  // (A third is what see.js leaves on the things that open. Nought would say that it is all water,
  // and nought is also what is read outside a picture: so this one is as big as the real one.)
  U.uniforms.tMark.value = new THREE.DataTexture(new Uint8Array(mark.image.width * mark.image.height * 4).fill(85), mark.image.width, mark.image.height); U.uniforms.tMark.value.needsUpdate = true;
  const all = settle();
  U.uniforms.tMark.value = mark; U.uniforms.uSee = { value: new THREE.Vector4() }; U.materials[0].needsUpdate = true;
  const none = settle();
  U.uniforms.uSee = see; U.materials[0].needsUpdate = true;
  out.canoe = apart(real, none); out.same = apart(real, once); out.fooled = apart(all, none);
  // Rain, which no two frames agree about.
  T.fresh(0, -350); S.env.weather = 'rain'; T.run(80); T.run(8, 8);
  const wet = T.grab(), fall = En.scene.getObjectByName('weather'); out.raining = fall.visible;
  fall.visible = false; T.draw(); const dry = T.grab(); fall.visible = true; P.on.film = true;
  let n = 0; for (let i = 0; i < wet.b.length; i += 4) if (wet.b[i + 1] > dry.b[i + 1] + 8) n++;
  out.streaks = n; out.hidden = fall.visible; S.env.weather = 'clear';
  // His portrait, inside its round corners.
  T.fresh(0, -640); T.run(30, 2);
  const hole = document.querySelector('.emhud-porthole').getBoundingClientRect(), g = T.grab();
  const px = (x, y) => { const i = ((g.h - 1 - Math.round(y)) * g.w + Math.round(x)) * 4; return g.b[i] + g.b[i + 1] + g.b[i + 2]; };
  out.corner = px(hole.left + 1, hole.top + 1); out.top = px(hole.left + hole.width / 2, hole.top + 2);
  return out;
});
ok('He is followed by where he is himself', moves.him.seen > 300 && moves.him.moved / moves.him.truth > 0.97 && moves.him.moved / moves.him.truth < 1.15, `${moves.him.moved?.toFixed(2)} pixels, and ${moves.him.truth.toFixed(2)} for the middle of him, whose front is nearer; over ${moves.him.seen} pixels`);
ok('Standing in the way he is glass, not dots', moves.glass < moves.plain * 0.4, `${moves.glass} specks round the hand, ${moves.plain} without`);
ok('A canoe is solid, and is left that way', moves.aboard && moves.canoe < moves.same + 0.6 && moves.fooled > moves.same + 1.2, `${moves.canoe.toFixed(2)} of 255 apart, ${moves.same.toFixed(2)} when nothing is changed, ${moves.fooled.toFixed(2)} if everything were taken for him`);
ok('The rain can be seen', moves.raining && moves.streaks > 250, `${moves.streaks} pixels of it`);
ok('His portrait has round corners', moves.corner > moves.top + 60, `${moves.corner} outside the curve, ${moves.top} inside the frame`);

console.log('\n--- a long evening ---');
const long = await page.evaluate(() => {
  const E = window.__EMEEM__, En = E.engine, R = En.renderer, T = window.__T, gl = R.getContext(), at = [0, -165, -350, -640];
  const count = () => R.info.memory.textures + R.info.memory.geometries;
  const ours = () => R.info.programs.filter((p) => /^(post|motion|portrait|weather)/.test(p.name)).length;
  const out = { black: 0 };
  for (let i = 0; i < 4; i++) { T.fresh(0, at[i]); T.run(6, 2); }
  out.had = count(); out.built = ours();
  for (let i = 0; i < 12; i++) { T.fresh(0, at[i % 4]); E.state.env.time = ['day', 'dusk', 'night'][i % 3]; E.state.env.weather = ['clear', 'rain', 'snow', 'fog'][(i >> 1) % 4]; T.run(6, 2); }
  for (const dt of [1 / 30, 1 / 120, 0.5, 3, 0]) { T.fresh(0, -350); T.key('KeyW', true); for (let i = 0; i < 12; i++) { T.calm(); T.step(dt, i > 8); } T.key('KeyW', false); out.black = Math.max(out.black, T.black(T.grab())); }
  out.has = count(); out.builds = ours(); out.gl = gl.getError();
  return out;
});
ok('Twelve more runs keep nothing', long.has <= long.had + 6, `${long.had} textures and shapes, then ${long.has}`);
ok('No lens shader is built while you play', long.builds === long.built, `${long.built}, then ${long.builds}`);
ok('Slow frames, quick ones and long stalls all draw', long.black < 0.2 && long.gl === 0, `${(long.black * 100).toFixed(1)}% black, error ${long.gl}`);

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
  // And one of the small ones, which is not even used until somebody moves.
  const p = await open('q=2', () => { const g = WebGL2RenderingContext.prototype, was = g.shaderSource; g.shaderSource = function (s, t) { was.call(this, s, /SHADER_NAME motion/.test(t) ? t + '\nthis is not a shader' : t); }; });
  const r = await p.page.evaluate(look);
  ok('Nor one that says who moves: straight to the screen', !r.on && r.black < 0.2, JSON.stringify(r));
  await p.page.close();
}
{
  // The lowest level is for the phones that have nothing to spare. It is smoothed
  // now, and that is all: no dearer texture reads, no second picture of him.
  const p = await open('q=0');
  const r = await p.page.evaluate(look);
  const e = await p.page.evaluate(() => {
    const E = window.__EMEEM__, T = window.__T, R = E.engine.renderer, gl = R.getContext();
    T.fresh(0, -640); T.run(30, 2);
    const hole = document.querySelector('.emhud-porthole').getBoundingClientRect(), g = T.grab();
    const px = (x, y) => { const i = ((g.h - 1 - Math.round(y)) * g.w + Math.round(x)) * 4; return g.b[i] + g.b[i + 1] + g.b[i + 2]; };
    // The function itself: the ground names it too, in lines that only count where it is there.
    const dear = R.info.programs.filter((q) => (gl.getAttachedShaders(q.program) || []).some((s) => /vec4 mipRead\(/.test(gl.getShaderSource(s)))).length;
    return { dear, of: R.info.programs.length, corner: px(hole.left + 1, hole.top + 1), top: px(hole.left + hole.width / 2, hole.top + 2), gl: gl.getError() };
  });
  ok('The lowest level is smoothed, and pays for nothing else', !r.on && r.aa && r.black < 0.2 && e.dear === 0 && e.gl === 0 && p.errors.length === 0, `${e.dear} of ${e.of} shaders read the dear way` + p.errors.slice(0, 1));
  ok('And his portrait has round corners there too', e.corner > e.top + 60, `${e.corner} outside the curve, ${e.top} inside the frame`);
  await p.page.close();
}
for (const q of ['q=0&up=1', 'q=1&post=1', 'q=2&post=0&up=1']) {
  const p = await open(q);
  const r = await p.page.evaluate(look);
  ok(`?${q} draws`, r.on && r.black < 0.2 && p.errors.length === 0, JSON.stringify(r) + p.errors.slice(0, 1));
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
