/**
 * EMEEM - the frozen lake, played in the real game.
 *
 * tools/ice-node.mjs holds core/glide.js to its numbers: how wide a curve, how long a
 * stop, the same at every frame rate. This plays it: across on foot and on skates, the
 * pair picked up and left again, a run that ends out there and the next one, the
 * Protector sitting down and getting up, what lies on the ice, whether each part of its
 * look does anything, and what it costs.
 *
 * As in seasons.mjs the frame loop is held and handed its clock by this file.
 *
 * Usage: node tools/ice.mjs [--url http://127.0.0.1:4199/] [--only parts]
 *        parts: cross,skate,again,him,lie,each,light,cost
 */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';

const arg = (n) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : ''; };
const URL_ = arg('--url') || 'http://127.0.0.1:4199/';
const ONLY = arg('--only') ? arg('--only').split(',') : null;
const part = (n) => !ONLY || ONLY.includes(n);
const PINNED = '/opt/pw-browsers/chromium';
const fails = [];
const ok = (label, cond, detail = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? ' -- ' + detail : ''}`);
  if (!cond) fails.push(label + (detail ? ': ' + detail : ''));
};

const browser = await chromium.launch({
  ...(existsSync(PINNED) ? { executablePath: PINNED } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'],
});
const errors = [];
async function open(q, { width = 844, height = 390, search = '', block = null } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (!block && (m.type() === 'error' || (/GL_INVALID|shader|THREE\.WebGL/i.test(t) && !/KHR_parallel/.test(t)))) errors.push(t.slice(0, 300)); });
  await page.addInitScript(() => {
    let q = [];
    window.__held = null;
    window.requestAnimationFrame = (f) => { q.push(f); window.__held = (t) => { const r = q; q = []; for (const g of r) g(t); }; return 0; };
  });
  if (block) await page.route(block, (r) => r.abort());
  await page.goto(`${URL_}?q=${q}${search}`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.__EMEEM__ && !!window.__held, null, { timeout: 300000, polling: 100 });
  await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, draw = E.engine.render, R = E.engine.renderer, gl = R.getContext();
    let now = performance.now() + 1e5;
    const T = window.__T = {
      chase: false, pin: null,
      step(dt = 1 / 30, drawn = false) { E.engine.render = drawn ? draw : () => {}; now += dt * 1000; window.__held(now); E.engine.render = draw; },
      him() { const p = S.player.pos; if (T.chase) S.monster.pos.set(p.x + 1.5, S.monster.pos.y, p.z - 9); else S.monster.pos.set(p.x, S.monster.pos.y, p.z + 45); S.monster.vel.set(0, 0, 0); },
      stand(x, z, weather = 'seasons', time = 'day', steps = 30) {
        S.spawn.x = x; S.spawn.z = z; S.env.weather = weather; S.env.time = time; E.startRun(); S.spawn.x = S.spawn.z = 0;
        for (let i = 0; i < steps; i++) { T.him(); T.step(); }
        for (let i = 0; i < 2; i++) { T.him(); T.step(1 / 30, true); }
      },
      /** What is on the glass now, as it was last drawn. */
      shot() {
        E.engine.render();
        const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4);
        R.setRenderTarget(null); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); T.w = w; T.h = h; return px;
      },
      /** Share of the picture that is not the same without it, in hundredths. */
      without(off, on, least = 9) {
        const settle = () => { for (let i = 0; i < 3; i++) E.engine.render(); return T.shot(); };
        const a = settle(); off(); const b = settle(); on();
        let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > least) n++;
        return +(n / a.length * 400).toFixed(2);
      },
      /** Nails a value down that is written again every frame. Call what it returns to let go. */
      nail(o, k, v) { const was = o[k]; Object.defineProperty(o, k, { get: () => v, set() {}, configurable: true, enumerable: true }); return () => Object.defineProperty(o, k, { value: was, writable: true, configurable: true, enumerable: true }); },
      /** The same for what is faint: eight pictures laid over each other, so that the grain in them goes. */
      faint(off, on, least) {
        const mean = () => { let A = null; for (let k = 0; k < 8; k++) { const p = T.shot(); A ??= new Float32Array(p.length / 4); for (let i = 0; i < A.length; i++) A[i] += (p[i * 4] + p[i * 4 + 1] + p[i * 4 + 2]) / 24; } return A; };
        const a = mean(); off(); const b = mean(); on(); const end = Math.floor(T.h * 0.66) * T.w;
        let n = 0; for (let i = 0; i < end; i++) if (Math.abs(a[i] - b[i]) > least) n++; return +(n / end * 100).toFixed(3);
      },
      named: (n) => E.engine.scene.getObjectByName(n),
      key(code, down) { window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: code, bubbles: true })); },
      keys(...on) { for (const c of ['KeyW', 'KeyA', 'KeyS', 'KeyD']) T.key(c, on.includes(c)); },
      far: false,
    };
  });
  return page;
}
// The first frozen lake, and a place on its shore where you would run past the skates.
const LAKE = -1432;
const page = await open(2);

/* --------------------------------------------------------------- across it */
if (part('cross')) {
  console.log('\n== across on foot ==');
  const r = await page.evaluate((z0) => {
    const T = window.__T, E = window.__EMEEM__, S = E.state, out = {};
    T.stand(40, z0 + 52); const spots = E.ctx.skates.debug().spots, free = Math.max(...spots.map((s) => s.x)) + 9;
    T.stand(free, z0 + 52, 'seasons', 'day', 4);
    T.keys('KeyW'); let t = 0, still = 0, top = 0, wet = 0, sunk = 0; const P = S.player;
    while (P.pos.z > z0 - 43 && t < 40) { T.him(); T.step(); t += 1 / 30; const v = Math.hypot(P.vel.x, P.vel.z); if (v < 1 && t > 1 && !still++) out.where = [P.pos.x, P.pos.z, P.vel.x, P.ice].map((q) => +q.toFixed(2)); top = Math.max(top, v); wet = Math.max(wet, P.wet || 0); sunk = Math.min(sunk, P.pos.y); }
    out.t = t; out.still = still; out.top = top; out.wet = wet; out.sunk = sunk; out.boat = !!P.boat; out.skates = P.skates;
    // Turned hard in the middle, and let go in the middle.
    const mid = () => { T.keys(); P.pos.set(free - 20, 0, z0 + 12); P.vel.set(0, 0, -6.6); P.yaw = 0; };
    mid(); T.keys('KeyD'); const x0 = P.pos.x, zA = P.pos.z; let n = 0; while (Math.abs(P.vel.z) > 0.7 && n++ < 200) { T.him(); T.step(); } out.turn = { on: zA - P.pos.z, t: n / 30 };
    mid(); T.keys(); n = 0; const zB = P.pos.z; while (Math.hypot(P.vel.x, P.vel.z) > 0.5 && n++ < 400) { T.him(); T.step(); } out.glide = { on: zB - P.pos.z, t: n / 30 };
    mid(); T.keys('KeyW'); T.him(); T.step(); const v0 = P.vel.z; T.key('Space', true); let air = 0; for (let i = 0; i < 30; i++) { T.him(); T.step(); if (!P.grounded) air++; if (i === 2) T.key('Space', false); } out.hop = { air, v0, v1: P.vel.z };
    T.keys(); return out;
  }, LAKE);
  ok('you run onto it and over it without once standing still', r.t < 22 && r.still === 0 && r.wet === 0 && r.sunk > -0.01 && !r.boat && r.skates === 0, `${r.t.toFixed(1)} s for 95 m, top ${r.top.toFixed(1)} m/s${r.where ? `, held up at ${r.where}` : ''}`);
  ok('the other way you get, but wide', r.turn.on > 1.5 && r.turn.on < 6 && r.turn.t < 1.8, `${r.turn.on.toFixed(1)} m further on, ${r.turn.t.toFixed(2)} s`);
  ok('let go and you glide, and do stop', r.glide.on > 6 && r.glide.on < 20, `${r.glide.on.toFixed(1)} m`);
  ok('a hop is a hop', r.hop.air > 8 && Math.abs(r.hop.v1) > Math.abs(r.hop.v0) - 1.5, JSON.stringify(r.hop));
}

/* ---------------------------------------------------------------- on skates */
if (part('skate')) {
  console.log('\n== on skates ==');
  const r = await page.evaluate((z0) => {
    const T = window.__T, E = window.__EMEEM__, S = E.state, P = S.player, K = () => E.ctx.skates.debug(), out = {};
    let told = 0; E.bus.on('skates', (e) => { if (e.first) told++; });
    T.stand(40, z0 + 52, 'seasons', 'day', 3); const s = K().spots[1];
    T.stand(s.x + 0.8, s.z + 7, 'seasons', 'day', 3); out.before = K().on;
    T.keys('KeyW'); let t = 0; while (!K().on && t < 4) { T.him(); T.step(); t += 1 / 30; } out.on = K().on; out.at = t;
    for (let i = 0; i < 3; i++) { T.him(); T.step(1 / 30, true); }
    out.line = [...document.querySelectorAll('.emlv-toast')].map((n) => n.textContent).join('');
    t = 0; let top = 0, still = 0; while (P.pos.z > z0 - 20 && t < 20) { T.him(); T.step(); t += 1 / 30; const v = Math.hypot(P.vel.x, P.vel.z); top = Math.max(top, v); if (v < 1) still++; } out.top = top; out.still = still; out.cuts = K().cuts;
    // A hard turn and back again, half way.
    P.pos.set(s.x - 15, 0, z0 + 10); P.vel.set(0, 0, -10.5); T.keys('KeyD'); let n = 0; const zA = P.pos.z; let edge = 0; while (Math.abs(P.vel.z) > 1 && n++ < 90) { T.him(); T.step(); edge = Math.max(edge, Math.abs(P.edge)); } out.turn = { on: zA - P.pos.z, t: n / 30, edge, v: Math.hypot(P.vel.x, P.vel.z) };
    P.pos.set(s.x - 15, 0, z0 + 10); P.vel.set(0, 0, -10.5); T.keys('KeyS'); n = 0; const zB = P.pos.z; let stop = 0; while (P.vel.z < -0.5 && n++ < 90) { T.him(); T.step(); stop = Math.max(stop, P.stop); } out.stop = { on: zB - P.pos.z, t: n / 30, stop };
    T.keys('KeyW'); t = 0; while (K().on && t < 20) { T.him(); T.step(); t += 1 / 30; } out.off = { z: P.pos.z, left: K().off, ice: E.world.iceAt(P.pos.x, P.pos.z) };
    for (let i = 0; i < 20; i++) { T.him(); T.step(); } out.run = { v: Math.hypot(P.vel.x, P.vel.z), skates: P.skates };
    // Turn back, and they are there.
    T.keys('KeyS'); t = 0; while (!K().on && t < 8) { if (K().off) { const dx = K().off.x - P.pos.x; T.keys('KeyS', dx > 0.5 ? 'KeyD' : dx < -0.5 ? 'KeyA' : ''); } T.him(); T.step(); t += 1 / 30; } out.back = K().on; out.told = told;
    // Put on and carried inland instead: nobody walks about in skates for long.
    T.stand(40, z0 + 52, 'seasons', 'day', 3); const q = K().spots[1]; T.stand(q.x, q.z + 1, 'seasons', 'day', 3); out.again = K().on; T.keys('KeyS'); t = 0; while (K().on && t < 12) { T.him(); T.step(); t += 1 / 30; } out.land = t; T.keys();
    return out;
  }, LAKE);
  ok('run past them and you have them on', !r.before && r.on, `after ${r.at.toFixed(1)} s`);
  ok('one short line, the first time', /Skates! Ice is fast now\./.test(r.line) && r.told <= 1, r.line);
  ok('faster than he is', r.top > 10 && r.still === 0, `${r.top.toFixed(1)} m/s`);
  ok('a hard turn holds', r.turn.t < 1 && r.turn.v > 8 && r.turn.edge > 0.6, `${r.turn.on.toFixed(1)} m on, ${r.turn.t.toFixed(2)} s, ${r.turn.v.toFixed(1)} m/s after it`);
  ok('across the blades, and you stop', r.stop.on < 5 && r.stop.stop > 0.5, `${r.stop.on.toFixed(1)} m`);
  ok('two lines are cut into the ice', r.cuts > 100, `${r.cuts} pieces`);
  ok('on the far shore they come off by themselves and lie there', !!r.off.left && r.off.ice === 0 && r.off.z < LAKE - 26 && r.run.skates === 0 && r.run.v > 5, JSON.stringify(r.off));
  ok('turn back and they go on again', r.back);
  ok('inland they come off too', r.again && r.land < 7, `${r.land.toFixed(1)} s`);
}

/* ------------------------------------------------------ over, and once more */
if (part('again')) {
  console.log('\n== a run that ends out there, and the next one ==');
  const r = await page.evaluate((z0) => {
    const T = window.__T, E = window.__EMEEM__, S = E.state, P = S.player, K = () => E.ctx.skates.debug(), out = {};
    T.stand(40, z0 + 52, 'seasons', 'day', 3); const s = K().spots[1]; T.stand(s.x, s.z + 1, 'seasons', 'day', 3); T.keys('KeyW');
    for (let i = 0; i < 60; i++) { T.him(); T.step(); } out.there = E.world.iceAt(P.pos.x, P.pos.z) > 0 && K().on;
    for (let i = 0; i < 200 && S.phase === 'playing'; i++) { S.monster.pos.set(P.pos.x, S.monster.pos.y, P.pos.z + 0.6); S.monster.sitT = 0; T.step(); } out.phase = S.phase;
    for (let i = 0; i < 60; i++) T.step(1 / 30, i % 20 === 0); out.z = P.pos.z; out.nan = !Number.isFinite(P.pos.x + P.pos.z + S.monster.pos.x + S.monster.pos.z);
    T.keys(); E.bus.emit('restart'); for (let i = 0; i < 5; i++) { T.him(); T.step(1 / 30, i === 4); } out.now = { phase: S.phase, z: P.pos.z, ice: P.ice, skates: P.skates, on: K().on, cuts: K().cuts, lake: K().lake, slip: S.monster.slip, sit: S.monster.sitT, shown: T.named('ice').parent.visible };
    return out;
  }, LAKE);
  ok('caught on the ice, on skates, is caught', r.there && r.phase === 'dead' && !r.nan);
  ok('and the next run starts at home, in shoes, with no ice', r.now.phase === 'playing' && r.now.z > -5 && !r.now.on && r.now.skates === 0 && r.now.ice === 0 && r.now.cuts === 0 && r.now.lake === -1 && r.now.sit === 0 && !r.now.shown, JSON.stringify(r.now));
}

/* ----------------------------------------------------------- him, out there */
if (part('him')) {
  console.log('\n== the Protector on it ==');
  const r = await page.evaluate((z0) => {
    const T = window.__T, E = window.__EMEEM__, S = E.state, P = S.player, M = S.monster, out = {};
    const sat = []; E.bus.on('sat', () => sat.push(1));
    // You cut corners in front of him and he goes after you. What he does is his own affair.
    const game = (seconds, steer, skates) => {
      T.stand(23, z0 + 16, 'seasons', 'day', 2); M.pos.set(23, M.pos.y, z0 + 28); M.vel.set(0, 0, 0); sat.length = 0;
      let t = 0, far = 0, still = 0, longest = 0, over = 0, sitting = 0, ends = 0, caught = 0;
      while (t < seconds) {
        P.skates = skates ? 1 : 0; const d = Math.hypot(P.pos.x - M.pos.x, P.pos.z - M.pos.z);
        steer(t, d); if (S.phase !== 'playing') { caught++; break; }
        const a = Math.atan2(P.pos.x - M.pos.x, P.pos.z - M.pos.z), v = Math.hypot(M.vel.x, M.vel.z), b = Math.atan2(M.vel.x, M.vel.z);
        if (v > 3 && Math.cos(a - b) < -0.3) over++;
        T.step(); t += 1 / 30; far = Math.max(far, d); if (M.sitT > 0) sitting++;
        if (v < 0.3 && !(M.sitT > 0)) { still++; longest = Math.max(longest, still); } else still = 0;
      }
      return { t, caught, falls: sat.length, past: over, sitting: sitting / 30, far, still: longest / 30, end: Math.hypot(P.pos.x - M.pos.x, P.pos.z - M.pos.z) };
    };
    // Round and round in the middle: a big circle, and he cuts it. Too near, and you make off.
    const ring = (r0) => (t, d) => { const cx = 23, cz = z0, a = Math.atan2(P.pos.x - cx, P.pos.z - cz) + 0.5; let tx = cx + Math.sin(a) * r0 - P.pos.x, tz = cz + Math.cos(a) * r0 - P.pos.z; if (d < 9) { tx = (P.pos.x - M.pos.x) * 2; tz = (P.pos.z - M.pos.z) * 2; } T.keys(tx > 1 ? 'KeyD' : tx < -1 ? 'KeyA' : '', tz > 1 ? 'KeyS' : tz < -1 ? 'KeyW' : ''); };
    out.feet = game(40, ring(17), false); out.skates = game(40, ring(17), true);
    // When he falls is a matter of luck, so luck gets three goes and not one.
    const goes = [out.skates, game(40, ring(17), true), game(40, ring(17), true)];
    out.falls = goes.map((g) => g.falls); out.lasts = goes.map((g) => +g.t.toFixed(0));
    // Straight on, on foot, from ten metres: he still is who he is.
    const line = () => T.keys('KeyA'); T.stand(90, z0, 'seasons', 'day', 2);
    for (let i = 0; i < 75; i++) { line(); M.pos.set(P.pos.x + 8, M.pos.y, P.pos.z); M.vel.set(P.vel.x, 0, 0); M.sitT = 0; T.step(); }
    sat.length = 0; let t = 0, slow = 0, was = 0; while (t < 9 && S.phase === 'playing') { line(); T.step(); t += 1 / 30; const v = Math.hypot(M.vel.x, M.vel.z); if (v < M.speed * 0.9) slow++; was = Math.max(was, v); } out.straight = { falls: sat.length, slow: slow / 30, v: was, wants: M.speed };
    // Standing in the middle of the lake waiting for him is a bad idea.
    T.stand(23, z0, 'seasons', 'day', 2); T.keys(); M.pos.set(23, M.pos.y, z0 + 25); t = 0; while (t < 25 && S.phase === 'playing') { T.step(); t += 1 / 30; } out.wait = { t, phase: S.phase };
    // Left behind with skates and then on by land: the leash still holds.
    T.stand(23, z0 + 20, 'seasons', 'day', 2); M.pos.set(23, M.pos.y, z0 + 34); M.sitT = 2.7; T.keys('KeyW'); t = 0; let most = 0; while (t < 30 && S.phase === 'playing') { P.skates = E.world.iceAt(P.pos.x, P.pos.z) > 0 ? 1 : 0; T.step(); t += 1 / 30; most = Math.max(most, Math.hypot(P.pos.x - M.pos.x, P.pos.z - M.pos.z)); } out.leash = { most, end: Math.hypot(P.pos.x - M.pos.x, P.pos.z - M.pos.z), mz: M.pos.z, card: M.distanceToPlayer, phase: S.phase }; T.keys();
    return out;
  }, LAKE);
  for (const k in r) console.log(`        ${k}: ${JSON.stringify(r[k])}`);
  { const n = r.falls.reduce((a, b) => a + b); ok('run circles on the ice and he sits down, again and again', n >= 4 && n < 30, `${r.falls.join(', ')} times in three goes of 40 s, on skates; ${r.feet.falls} in ${r.feet.t.toFixed(0)} s on foot`); }
  // Teasing him like this goes wrong four times in ten (42 goes), but never before 25 s.
  ok('on skates you get away with it for a good while', r.lasts.every((t) => t >= 20), `${r.lasts.join(', ')} of 40 s`);
  ok('he is never stuck', r.skates.still < 2.5 && r.feet.still < 2.5, `${Math.max(r.skates.still, r.feet.still).toFixed(1)} s at most`);
  ok('in a straight line he is as fast as on land, but for a fall now and then', r.straight.falls <= 1 && r.straight.slow < 0.5 + r.straight.falls * 5, JSON.stringify(r.straight));
  ok('wait for him and he has you', r.wait.phase === 'dead', `${r.wait.t.toFixed(1)} s`);
  ok('and he is not left behind for good', r.leash.phase === 'dead' || (r.leash.end < 75 && r.leash.mz < LAKE), JSON.stringify(r.leash));
  ok('the card says how far he really is', Math.abs(r.leash.card - r.leash.end) < 1.5);
}

/* ------------------------------------------------ the canoe that froze in */
if (part('canoe')) {
  console.log('\n== the canoe nobody pulled out ==');
  const r = await page.evaluate((z0) => {
    const T = window.__T, E = window.__EMEEM__, S = E.state, P = S.player, M = S.monster, out = { waits: [], jumps: [] };
    const at = () => { T.stand(60, z0 + 40, 'seasons', 'day', 3); return E.ctx.skates.debug().canoe; };
    // Standing behind it, close or a few steps back, and him coming from the other side: he has you.
    for (const off of [0.95, 1.4, 2.5, 5]) for (const side of [1, -1]) for (const along of [-1.1, 0, 1.1]) {
      const c = at(), s = Math.sin(c.yaw), k = Math.cos(c.yaw), x = c.x + k * side * off + s * along, z = c.z - s * side * off + k * along;
      P.pos.set(x, 0, z); P.vel.set(0, 0, 0); T.keys(); M.pos.set(c.x - k * side * 9, M.pos.y, c.z + s * side * 9); M.vel.set(0, 0, 0);
      let t = 0; while (t < 14 && S.phase === 'playing') { T.step(); t += 1 / 30; } out.waits.push(S.phase === 'playing' ? 99 : +t.toFixed(1));
    }
    // Hopped onto it: never flung aside. What a frame moves you by, over what your speed explains.
    for (const skates of [0, 1]) for (const from of [1, -1]) for (let d = 3; d < 8; d += 0.5) for (const off of [0, 0.7]) {
      const c = at(), v = skates ? 10.8 : 7.2; let hop = 0, most = 0, on = 0;
      P.pos.set(c.x + off, 0, c.z + 9 * from); P.vel.set(0, 0, -v * from); T.keys(from > 0 ? 'KeyW' : 'KeyS');
      for (let i = 0; i < 60 && S.phase === 'playing'; i++) {
        P.skates = skates; M.pos.set(P.pos.x, M.pos.y, P.pos.z + 45); M.vel.set(0, 0, 0); const x = P.pos.x, z = P.pos.z, y = P.pos.y;
        if (!hop && Math.abs(z - c.z) < d) { hop = 1; T.key('Space', true); } T.step(); T.key('Space', false);
        if (i > 1) most = Math.max(most, Math.hypot(P.pos.x - x - P.vel.x / 30, P.pos.z - z - P.vel.z / 30));
        if (y > 0.3 && Math.hypot(P.pos.x - c.x, P.pos.z - c.z) < 1) on++;
      }
      out.jumps.push(+most.toFixed(2)); out.over = (out.over || 0) + (on > 0);
    }
    T.keys(); return out;
  }, LAKE);
  ok('behind it nobody is safe for good', r.waits.every((t) => t < 12), `caught after ${Math.min(...r.waits)} to ${Math.max(...r.waits)} s, ${r.waits.length} places`);
  ok('whoever hops onto it slides off and is not flung', r.over > 20 && Math.max(...r.jumps) < 0.3, `${r.over} of ${r.jumps.length} hops went over it, at most ${Math.max(...r.jumps)} m in a frame more than your speed explains`);
}

/* -------------------------------------------------------- what lies on it */
if (part('lie')) {
  console.log('\n== what lies on it ==');
  const r = await page.evaluate((z0) => {
    const T = window.__T, E = window.__EMEEM__, S = E.state, out = { on: 0, off: 0, hazards: 0, boats: 0 };
    T.stand(23, z0 + 30, 'seasons', 'day', 40); const b = T.named('boats');
    b.traverse((o) => { if (o.isMesh && o.visible && Math.abs(o.getWorldPosition(E.engine.camera.position.clone()).z - z0) < 60 && o.parent.visible) out.boats++; });
    const spots = (o, f) => { const v = E.engine.camera.position.clone(); T.named(o).traverse((q) => { if (q.isMesh && q.visible) { let p = q, on = true; while (p) { on = on && p.visible; p = p.parent; } if (on) { q.getWorldPosition(v); f(v.x, v.z); } } }); };
    spots('hazards', (x, z) => { if (E.world.iceAt(x, z) > 0.2) out.hazards++; });
    let off = 0; for (const o of E.emeems.group.children) if (o.isMesh && o.visible && o.userData.kind && E.world.iceAt(o.position.x, o.position.z) > 0.3) {
      out.on++; if (o.userData.kind === 'runner') continue;
      // On one of the curves, or half way between two: core/glide.js.
      const w = E.CONFIG.ice.sweets, at = (o.position.x - Math.sin(o.position.z / w.wave) * w.sway) / w.lane * 2; if (Math.abs(at - Math.round(at)) * w.lane / 2 > 0.6) off++;
    } out.strewn = off;
    return out;
  }, LAKE);
  ok('no canoe to get into, and nothing sharp on the ice', r.boats === 0 && r.hazards === 0, JSON.stringify(r));
  ok('there are sweets on it, threaded on curves', r.on > 4 && r.strewn <= r.on * 0.25, `${r.on}, ${r.strewn} of them off the line`);
}

/* ------------------------------------------- each part of it changes the picture */
if (part('each')) {
  console.log('\n== each part of it changes the picture ==');
  // x, z: where the hand stands. Out on the clear ice, and on the drifts at its edge.
  const OUT = [30, LAKE + 7], EDGE = [18, LAKE + 30];
  // `how`: by how much a dot has to change to count. `him`: he stands by, and because what
  // covers little of the picture drowns in what the upscaler changes anyway, it is left out.
  const seen = async (label, least, [x, z], off, on, how = 9, him = false, by = 'without') => {
    const [v, idle] = await page.evaluate(({ x, z, off, on, least, him, by }) => {
      const T = window.__T, E = window.__EMEEM__, M = E.engine.matter, P = E.engine.lens.post; T.chase = him; T.stand(x, z); T.chase = false; T.named('weather').material.visible = false;      // flakes are never the same twice
      let I = null; const i = T.named('ice'); I = E.engine.renderer.properties.get(i.material).uniforms.uIceIs.value; const a = [T, M, E, P, I];
      if (him) { P.on.stretch = true; P.on.film = false; } E.engine.reset(); for (let i = 0; i < 8; i++) E.engine.render(); const idle = T[by](() => {}, () => {}, least);
      const v = T[by](new Function('T', 'M', 'E', 'P', 'I', off).bind(null, ...a), new Function('T', 'M', 'E', 'P', 'I', on).bind(null, ...a), least); T.named('weather').material.visible = true; if (him) { P.on.stretch = false; P.on.film = true; }
      return [v, idle];
    }, { x, z, off, on, least: how, him, by });
    ok(label, v - idle >= least && v > idle * 1.5, `${v}% of the picture, ${idle}% with nothing taken away`);
  };
  await seen('1     cracks', 4, [-14, LAKE + 6], 'I.x = 0;', 'I.x = 1;');
  await seen('      what is caught in it', 0.2, OUT, 'I.y = 0;', 'I.y = 1;', 40, true);
  await seen('      frost', 1, EDGE, 'I.w = 0;', 'I.w = 1;');
  await seen('2, 3  its fine work: bumps, polish and frost in the light', 3, OUT, 'T.k = M.uMatter.value.x; M.uMatter.value.x = 0;', 'M.uMatter.value.x = T.k;');
  await seen('4     the shade in its corners', 0.3, EDGE, 'P.on.ao = false;', 'P.on.ao = true;', 6);
  await seen('5     the sky in it', 4, OUT, 'I.z = 0;', 'I.z = 1;');
  await seen('6     soft shadows on it', 0.05, EDGE, "T.off = T.nail(M.uPenumbra.value, 'w', 0);", 'T.off();', 4, true, 'faint');
  await seen('7     what stands on it, mirrored', 0.2, OUT, "T.off = T.nail(M.uMirrorOn, 'value', 0);", 'T.off();', 40, true);
  await seen('11    the film it is printed on', 20, OUT, 'P.on.grade = false;', 'P.on.grade = true;');
  await seen('13    the small picture made large, and not just stretched', 1, OUT, 'P.on.stretch = true;', 'P.on.stretch = false;');
  const still = await page.evaluate(([x, z]) => {
    const T = window.__T, E = window.__EMEEM__; T.stand(x, z); const m = T.named('weather').material; m.visible = false;
    for (let i = 0; i < 10; i++) E.engine.render();
    let worst = 0, a = T.shot();
    for (let k = 0; k < 6; k++) { const b = T.shot(); let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i + 1] - b[i + 1]) > 16) n++; worst = Math.max(worst, n / a.length * 400); a = b; }
    m.visible = true; return worst;
  }, OUT);
  ok('12    with the clock held, cracks and bubbles do not shimmer', still < 0.6, `at most ${still.toFixed(2)}% of the picture from one frame to the next`);
  // 9: what the blades throw up, and the lines they leave.
  const t = await page.evaluate((z0) => {
    const T = window.__T, E = window.__EMEEM__, P = E.state.player; T.stand(40, z0 + 52, 'seasons', 'day', 3); const s = E.ctx.skates.debug().spots[1]; T.stand(s.x, s.z + 1, 'seasons', 'day', 3);
    T.keys('KeyW'); for (let i = 0; i < 60; i++) { T.him(); T.step(); } T.keys('KeyD'); for (let i = 0; i < 12; i++) { T.him(); T.step(); } for (let i = 0; i < 3; i++) { T.him(); T.step(1 / 30, true); } T.keys();
    const on = E.engine.lens.post.on, m = T.named('puffs').material, c = T.named('wake cuts'), h = E.player.hand.feet, out = {}; T.named('weather').material.visible = false; on.stretch = true; on.film = false; E.engine.reset(); for (let i = 0; i < 8; i++) E.engine.render(); out.idle = T.without(() => {}, () => {}, 40);
    out.dust = T.without(() => { m.visible = false; }, () => { m.visible = true; }, 40); out.cuts = T.without(() => { c.material.visible = false; }, () => { c.material.visible = true; }, 40);
    out.boots = T.without(() => { for (const f of h) f.visible = false; }, () => { for (const f of h) f.visible = true; }, 40); T.named('weather').material.visible = true; on.stretch = false; on.film = true; return out;
  }, LAKE);
  ok('9     ice dust in a hard turn', t.dust > t.idle * 1.5 + 0.03, `${t.dust}%, ${t.idle}% with nothing taken away`);
  ok('      the two lines', t.cuts > t.idle * 1.5 + 0.03, `${t.cuts}%`);
  ok('      and the skates are to be seen', t.boots > t.idle * 1.5 + 0.03, `${t.boots}%`);
}

/* ------------------------------------------------ nothing crosses the ice as a light */
if (part('light')) {
  console.log('\n== nothing crosses the ice as a light ==');
  const r = await page.evaluate((z0) => {
    const T = window.__T, E = window.__EMEEM__, S = E.state; T.stand(30, z0 + 7); T.shot();
    const hide = ['weather', 'motes', 'puffs', 'emeems', 'pickups', 'boats', 'friends', 'cars'].map(T.named).filter(Boolean);
    for (const o of hide) if (o.material && !Array.isArray(o.material)) o.material.visible = false; else o.traverse((q) => { if (q.isMesh || q.isSprite) { q.userData.was = q.layers.mask; q.layers.mask = 0; } });
    const C = E.engine.matter.uMatter.value, W = T.w, H = T.h, y1 = Math.floor(H * 0.42), n = 14, all = [], at = S.player.pos.clone();
    for (let k = 0; k < n; k++) {
      for (let i = 0; i < 6; i++) { S.player.pos.copy(at); S.player.vel.set(0, 0, 0); T.him(); T.step(1 / 30); C.y = 0; }
      T.step(1 / 30, true); C.y = 0; const px = T.shot(), g = new Uint8Array(W * y1); for (let i = 0; i < g.length; i++) g[i] = px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11; all.push(g);
    }
    for (const o of hide) if (o.material && !Array.isArray(o.material)) o.material.visible = true; else o.traverse((q) => { if (q.userData.was !== undefined) q.layers.mask = q.userData.was; });
    const B = 8, bw = Math.floor(W / B), bh = Math.floor(y1 / B), v = new Float32Array(n); let worst = 0, spots = 0;
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      if (bx * B > W * 0.38 && bx * B < W * 0.62 && by * B > H * 0.1) continue;
      for (let k = 0; k < n; k++) { let s = 0; for (let y = 0; y < B; y++) for (let x2 = 0; x2 < B; x2++) s += all[k][(by * B + y) * W + bx * B + x2]; v[k] = s / (B * B); }
      const q = Array.from(v).sort((a, b) => a - b), up = q[n - 1] - q[n >> 1]; if (up > worst) worst = up; if (up > 7) spots++;
    }
    return { worst, spots, blocks: bw * bh };
  }, LAKE);
  ok('no patch of ice lights up and goes dark again', r.spots <= r.blocks * 0.002, `brightest moment ${r.worst.toFixed(1)} of 255 above the usual, ${r.spots} of ${r.blocks} patches over 7`);
}

/* ---------------------------------------------------------------------- the cost */
if (part('cost')) {
  console.log('\n== what it costs ==');
  const P = [['shore', 20, LAKE + 46], ['on it', 23, LAKE + 20], ['the middle', 23, LAKE], ['far side', 23, LAKE - 30]];
  for (const size of [[844, 390], [1280, 720]]) {
    await page.setViewportSize({ width: size[0], height: size[1] });
    for (const level of [2, 1, 0]) {
      const cost = await page.evaluate(({ P, level }) => {
        const T = window.__T, E = window.__EMEEM__; E.engine.setTier(level); E.world.setGrass(); E.world.refreshProps(); E.engine.resize();
        const out = []; T.chase = true; for (const [n, x, z] of P) { T.stand(x, z, 'seasons', 'day', 16); out.push([n, E.engine.gpu.calls, E.engine.gpu.triangles]); } T.chase = false; return out;
      }, { P, level });
      const c = Math.max(...cost.map((v) => v[1])), t = Math.max(...cost.map((v) => v[2]));
      ok(`${size.join('x')}, level ${level}, with him at your heels`, c < 320 && t < 400000, cost.map((v) => `${v[0]} ${v[1]}/${Math.round(v[2] / 1000)}k`).join(', '));
    }
    await page.evaluate(() => { const E = window.__EMEEM__; E.engine.setTier(2); E.world.setGrass(); E.world.refreshProps(); });
  }
  // Nothing is built when the lake comes into sight: it all happened behind the card.
  const fresh = await open(2);
  const late = await fresh.evaluate((z0) => {
    const T = window.__T, E = window.__EMEEM__, R = E.engine.renderer, n0 = R.info.programs.length, x0 = R.info.memory.textures;
    T.stand(20, z0 + 60, 'seasons', 'day', 6); const s = E.ctx.skates.debug().spots[1]; T.stand(s.x, s.z + 1, 'seasons', 'day', 3); T.keys('KeyW'); for (let i = 0; i < 40; i++) { T.him(); T.step(1 / 30, i % 8 === 0); } E.state.monster.sitT = 2.5; T.him(); T.step(1 / 30, true); T.keys('KeyD'); for (let i = 0; i < 8; i++) { T.him(); T.step(1 / 30, i % 2 === 0); } T.keys();
    const S = [0x8B5E, 0x8B60, 0x8DC1, 0x8B62, 0x8B5F], gl = R.getContext(); let most = 0, who = '', bad = 0;
    for (const p of R.info.programs) { if (!gl.getProgramParameter(p.program, gl.LINK_STATUS)) bad++; let n = 0; const c = gl.getProgramParameter(p.program, gl.ACTIVE_UNIFORMS); for (let i = 0; i < c; i++) { const u = gl.getActiveUniform(p.program, i); if (S.includes(u.type)) n += u.size; } if (n > most) { most = n; who = p.name || p.type; } }
    return { built: R.info.programs.slice(n0).map((p) => p.name || p.type), programs: R.info.programs.length - n0, textures: R.info.memory.textures - x0, most, who, bad };
  }, LAKE);
  ok('no shader is built when the lake comes into sight', late.programs === 0, JSON.stringify(late.built) + `, ${late.textures} pictures more`);
  ok('every shader is a good one, and none reads more than sixteen pictures', late.bad === 0 && late.most <= 16, `${late.most} in ${late.who}`);
  await fresh.close();
}

ok('no errors in the console', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED\n - ${fails.join('\n - ')}\n` : '\nall passed\n');
process.exit(fails.length ? 1 : 0);
