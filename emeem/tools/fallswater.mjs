/**
 * fallswater.mjs - the falling water and the pool it boils in, looked at in the real game.
 *
 * Looks are for people. What a test can do is switch one thing off, draw the same moment
 * again and count what changes: a thing that changes nothing is not there. And it can see
 * to it that nobody waits for any of it: not for the game to start, and not at the edge.
 *
 * It holds the clock itself, like the others, so a slow machine plays the same film.
 *
 * Usage: node tools/fallswater.mjs [--url http://127.0.0.1:4199/] [--quick]     quick: level 1 only
 */
import { chromium } from 'playwright';
import { existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const URL_ = arg('--url', 'http://127.0.0.1:4199/');
const quick = process.argv.includes('--quick');
const PINNED = '/opt/pw-browsers/chromium';
let fails = 0;
const ok = (name, pass, note = '') => { console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${name}${note ? ' -- ' + note : ''}`); if (!pass) fails++; };
const part = (name) => console.log(`\n== ${name} ==`);
/** What the whole shot may cost in the main pass, and the water's third of it. */
const MOST = { calls: 250, tris: [150000, 380000, 380000, 380000], water: [50000, 126000, 126000, 126000] };

part('the file');
const size = statSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets', 'falls.webp')).size;
ok('all the new files together stay under 500 KB', size <= 500e3, `${(size / 1e3).toFixed(1)} KB`);

const browser = await chromium.launch({
  ...(existsSync(PINNED) ? { executablePath: PINNED } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'],
});

async function open(q, { block = false, size: viewport = { width: 844, height: 390 } } = {}) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  page.setDefaultTimeout(400000);
  const errors = [], asked = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (!block && (m.type() === 'error' || (/GL_INVALID|THREE\.WebGL/i.test(t) && !/KHR_parallel/.test(t)))) errors.push(t.slice(0, 300)); });
  page.on('request', (r) => { if (/assets\/falls\.webp/.test(r.url())) asked.push(r.url()); });
  if (block) await page.route('**/assets/falls.webp*', (r) => r.abort());
  await page.addInitScript(() => {
    let held = [];
    window.__held = null;
    window.requestAnimationFrame = (f) => { held.push(f); window.__held = (t) => { const r = held; held = []; for (const g of r) g(t); }; return 0; };
  });
  await page.goto(`${URL_}${URL_.includes('?') ? '&' : '?'}q=${q}`, { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => !!window.__EMEEM__ && !!window.__held, null, { timeout: 400000, polling: 100 });
  const before = asked.length;
  await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, R = E.engine.renderer, gl = R.getContext(), draw = E.engine.render;
    const W = E.falls.group.getObjectByName('falls-wet').userData.water;
    let now = performance.now() + 1e6;
    const T = window.__T = {
      W, DT: 1 / 30, t: 0,
      step(drawn) { E.engine.render = drawn ? draw : () => {}; now += T.DT * 1000; window.__held(now); E.engine.render = draw; },
      draw() { draw(); },
      calm() { S.monster.pos.set(S.player.pos.x + 20, 0, S.player.pos.z + 130); },
      begin() { S.env.time = 'day'; S.env.weather = 'clear'; S.spawn.x = 0; S.spawn.z = -236; E.startRun(); S.spawn.x = S.spawn.z = 0; T.calm(); T.step(); },
      /** In the forest, as the player is there: a frame, a breath, a frame. Until all of it is there. */
      async ready() {
        const real = W.prepare, long = [], same = []; let n = 0;
        // Beside it, every time, a sum that is always the same: what that takes longer than it should is the machine, busy with something else.
        const sum = () => { const a = performance.now(); let x = 1; for (let i = 0; i < 250000; i++) x = Math.sqrt(x + i); return x > 0 ? performance.now() - a : 0; };
        W.prepare = (ms) => { const busy = W.debug().left, a = performance.now(), r = real(ms); if (busy) { long.push(performance.now() - a); n++; same.push(sum()); } return r; };
        // The rock is fetched too, and takes its seconds over it; the water waits for it, for it has to know what it flows round.
        const G = E.falls.gorge && E.falls.gorge(), end = performance.now() + 120000, first = performance.now() + 5000;
        const there = () => W.debug().ready && !W.debug().left && (W.debug().real || performance.now() > first) && (!G || G.ready || G.log.error);
        for (let quiet = 0; quiet < 5 && performance.now() < end; quiet = there() ? quiet + 1 : 0) { S.player.pos.set(0, 0, -236); T.calm(); T.step(); await new Promise((r) => setTimeout(r, 4)); }
        for (let i = 0; i < 40; i++) T.step();
        W.prepare = real; long.sort((a, b) => b - a); same.sort((a, b) => b - a);
        return { ...W.debug(), walls: !G || G.ready, portrait: !!W.debug().portrait, frames: n, all: long.reduce((s, x) => s + x, 0), worst: long[0], most: long[Math.floor(long.length * 0.01)], usual: long[long.length >> 1], late: same[Math.floor(same.length * 0.01)] - same[same.length >> 1] };
      },
      /** To the edge and over it, in the boat. Drawn as you sit in it (a few times: shadows are not drawn in every frame), and then not. What is new on the graphics chip afterwards, was not ready. */
      over(boat = true) {
        if (boat) { const m = E.boats.debug().boats[1]; S.player.pos.set(m.x, 0, m.z); for (let i = 0; i < 20 && !E.boats.riding(); i++) { T.calm(); T.step(); } E.boats.placeRider(3, -305); for (let i = 0; i < 6; i++) { T.step(true); E.boats.placeRider(3, -305); } } else S.player.pos.set(3, 0, -307);
        let took = 0;
        for (let i = 0; i < 300 && !E.falls.active(); i++) { T.calm(); S.input.z = 1; const a = performance.now(); T.step(); took = performance.now() - a; }
        S.input.z = 0; T.t = 0; return { on: E.falls.active(), took };
      },
      to(t) { while (T.t < t - 1e-4 && E.falls.active()) { T.t += T.DT; T.step(); } return E.falls.debug().mode; },
      cost() { T.draw(); const g = E.engine.gpu; let water = 0; W.group.traverse((o) => { if (!o.isMesh || !o.visible) return; const k = o.geometry; water += (k.index ? k.index.count : k.attributes.position.count) / 3 * (k.isInstancedBufferGeometry ? k.instanceCount : 1); }); return { calls: g.calls, tris: g.triangles, water }; },
      grab() { const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, b = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; },
      /** The scene as it stands, straight to the glass: no lens, so that only what is switched can change it. */
      shot() { const a = R.shadowMap.autoUpdate; R.shadowMap.autoUpdate = false; R.setRenderTarget(null); R.render(E.engine.scene, E.engine.camera); R.shadowMap.autoUpdate = a; return T.grab(); },
      apart(a, b, over = 18) { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > over) n++; return +(n / a.length * 400).toFixed(2); },
      bright(a) { const l = []; for (let i = 0; i < a.length; i += 16) l.push(0.21 * a[i] + 0.72 * a[i + 1] + 0.07 * a[i + 2]); l.sort((x, y) => x - y); return { mean: l.reduce((s, x) => s + x, 0) / l.length, top: l[Math.floor(l.length * 0.995)], burnt: l.filter((x) => x > 250).length / l.length * 100 }; },
      named(names) { const l = []; W.group.traverse((o) => { if (o.isMesh && names.includes(o.name)) l.push(o); }); return l; },
      hide(names) { const l = T.named(names), a = T.shot(), was = l.map((o) => o.visible); for (const o of l) o.visible = false; const b = T.shot(); l.forEach((o, i) => { o.visible = was[i]; }); return T.apart(a, b); },
      swap(f) { const a = T.shot(), back = f(E, W); const b = T.shot(); back(); return T.apart(a, b); },
      /** The picture with some words of the water's own program changed. Nothing of this is in the game: it is asked here, of a copy. */
      without(swaps, names) {
        const a = T.shot();
        // Its own words, not what is hung on afterwards: the air hooks itself into onBeforeCompile, and hooked twice it calls itself.
        const back = T.named(names).map((o) => {
          const m = o.material, was = m.fragmentShader; let hit = 0;
          for (const [from, to] of swaps) { const p = m.fragmentShader.split(from); hit += p.length - 1; m.fragmentShader = p.join(to); }
          m.needsUpdate = true;
          return () => { m.fragmentShader = was; m.needsUpdate = true; return hit; };
        });
        const b = T.shot();
        let hits = 0; for (const f of back) hits += f();
        return hits ? T.apart(a, b) : -1;
      },
    };
  });
  return { page, errors, asked, before };
}

/* ------------------------------------------------------------ nobody waits for it */
part('level 1: nobody waits for it');
const main = await open(1);
const { page } = main;
ok('nothing of it is fetched before the first run has begun', main.before === 0, `${main.before} files`);
const got = await page.evaluate(async () => { const T = window.__T, built = T.W.debug().built; T.begin(); const r = await T.ready(); return { ...r, built }; });
ok('then it is, and the pool is found, filled and settled while the player is in the forest', got.ready && got.real && main.asked.length === 1, `${got.stats.triangles} triangles of rock cut at the water's level, ${got.all.toFixed(0)} ms in ${got.frames} frames${got.walls ? '' : ', but the new walls never came'}`);
ok('a little at a time: ninety-nine frames in a hundred give it under 6 ms', got.most - got.late < 6, `${got.most.toFixed(1)} ms, of which the machine was busy elsewhere for ${got.late.toFixed(1)}; usually ${got.usual.toFixed(1)}, and the longest ${got.worst.toFixed(1)}; what is built before the card lifts took ${got.built.toFixed(0)} ms`);
const edge = await page.evaluate(() => {
  const T = window.__T, R = window.__EMEEM__.engine.renderer, mem = () => ({ p: R.info.programs.length, l: R.info.programs.slice(), g: R.info.memory.geometries, t: R.info.memory.textures });
  const left = T.W.debug().left, o = T.over(), a = mem();
  // The first picture of the shot, and the water alone in it.
  const seen = new Set(T.W.group.children.map((m) => m.material.name)); T.draw(); T.to(0.9); T.draw(); const b = mem();
  // And stop where the pool has most of the picture and nothing has hit it yet: for what comes next.
  T.to(5.3); T.draw(); const c = mem();
  return { left, ...o, fresh: b.p - a.p, later: c.p - b.p, what: c.l.filter((x) => !a.l.includes(x)).map((x) => `${x.name || x.type}:${x.cacheKey.slice(0, 200)}`), tex: c.t - a.t, geo: c.g - a.g, kinds: [...seen] };
});
ok('nothing of the water is left to do when the shot begins', edge.on && !edge.left, `that frame took ${edge.took.toFixed(1)} ms`);
ok('no shader is made during it', edge.fresh === 0 && edge.later === 0, `${edge.fresh} at the edge, ${edge.later} later${edge.what.length ? `: ${edge.what.join(' | ')}` : ''}`);
ok('and no picture is sent to the chip in the middle of it', edge.tex <= 1, `${edge.tex} more, ${edge.geo} shapes: all of them rock and wood`);

/* ------------------------------------------------------- the thirteen, one at a time */
part('the thirteen: each of them changes the picture, close to, at 844 x 390');
// How much is little: the same moment twice is the same to the last dot, so what changes a hundredth of the picture is there.
const without = async (label, least, swaps, names) => { const v = await page.evaluate(([s, n]) => window.__T.without(s, n), [swaps, names]); ok(label, v >= least, v < 0 ? 'not in the program any more: this test is out of date' : `${v}% of the picture`); };
const POOL = ['falls-pool'], FALL = ['falls-water'], BOTH = ['falls-pool', 'falls-water'];
await without('1 noise: the small waves and the stones of the bed are made of it', 0.5, [['vec2 fine = ( m1 * 0.9 + m2 * 0.9 ) * wild;', 'vec2 fine = vec2( 0.0 );'], ['float st = ', 'float st = 0.0 * ']], POOL);
await without('2 normals: every rope and every heap leans its own way', 1, [['#define BUMP( t, k ) normalize(', '#define BUMP( t, k ) N0; normalize('], ['( f.b - 0.5 ) * 2.2 + ( f2.b - 0.5 ) * 1.1', '0.0'], ['( f.a - 0.5 ) * 2.2 + ( f2.a - 0.5 ) * 1.1', '0.0']], POOL);
await without('3 roughness: glass where it is quiet, broken where it is not', 0.2, [['float wild = ', 'float wild = 0.05; float wild2 = ']], POOL);
await without('4 occlusion: dark in the folds between ropes and heaps', 8, [['float oa = ', 'float oa = 1.0 + 0.0 * '], ['vec3 white = whiteAt( vP, nw, mix( 0.85, open, thick ), 0.8 );', 'vec3 white = whiteAt( vP, nw, 1.0, 0.8 );']], BOTH);
await without('7 reflection: wet walls, trees and the fall stand in the water', 1, [['gorgeAt( vP, rr )', 'vec3( 0.0 )']], POOL);
const seen7 = await page.evaluate(() => window.__T.swap((E, W) => { const u = W.group.getObjectByName('falls-pool').material.uniforms.uSeen, k = u.value; u.value = 0; window.__k = k; return () => { u.value = k; }; }));
ok('  and that is a picture of this very gorge, taken once', seen7 > 0.08 && await page.evaluate(() => window.__k === 1), `${seen7}% of the picture`);
await without('8 light through it: green in the heart of a wave, white lit from within', 3, [['vec3( 0.27, 0.47, 0.43 )', 'vec3( 0.032, 0.100, 0.086 )'], ['vec3( 0.05, 0.19, 0.145 )', 'vec3( 0.0 )']], POOL);
const spray = await page.evaluate(() => { const T = window.__T; T.to(5.9); return [T.hide(['falls-burst']), T.hide(['falls-splash', 'falls-crown']), T.hide(['falls-mist'])]; });
ok('9 particles: bursts off the foot of it', spray[0] > 8, `${spray[0]}% of the picture`);
ok('  and a crown, a column, clots and drops where the boat went in', spray[1] > 5, `${spray[1]}%`);
ok('10 mist with a depth to it, which takes the light', spray[2] > 8, `${spray[2]}%`);
const white = await page.evaluate(() => { const T = window.__T; return T.bright(T.shot()); });
ok('11 colour: the white is white, and hardly anything of it burnt out', white.top > 185 && white.burnt < 1.5, `brightest ${white.top.toFixed(0)} of 255, ${white.burnt.toFixed(2)}% over 250`);
// Up at the lip for the other two: that is where sun and sky get to it.
await page.evaluate(() => { const T = window.__T; T.to(20); for (let i = 0; i < 30; i++) T.step(); T.begin(); T.over(); T.to(1.2); T.draw(); });
await without('5 the sky, in the glass that bends over the lip', 0.2, [['g = mix( body, skyAt(', 'g = mix( body, 0.0 * skyAt(']], FALL);
await without('6 the shadow of the wall, soft, across the fall', 0.8, [['return smoothstep( -4.5, 4.5, edge', 'return 1.0; return smoothstep( -4.5, 4.5, edge']], FALL);

/* ------------------------------------------------------------------ it is water */
part('it is water, and not a picture of it');
const flow = await page.evaluate(() => {
  const T = window.__T, E = window.__EMEEM__, W = T.W, F = W.flow, out = {};
  const copy = () => Float32Array.from(F.h), diff = (a, b) => { let s = 0, n = 0; for (let k = 0; k < a.length; k++) if (F.sd[k] > 0.3) { s += Math.abs(a[k] - b[k]); n++; } return s / n; };
  const a = copy(); T.to(2.2); const b = copy(); T.to(3.2); const c = copy(); T.to(4.2); const d = copy();
  out.moved = [diff(a, b), diff(b, c), diff(a, d), diff(b, d)];
  // High at the foot, lower and lower away from it. White there too, and clear at the far side.
  const ring = (z0, z1, A) => { let s = 0, n = 0; for (let j = 0; j < F.nz; j++) for (let i = 0; i < F.nx; i++) { const x = -23 + (i + 0.5) * F.dx, z = -27 + (j + 0.5) * F.dx, k = j * F.nx + i; if (Math.abs(x) < 8 && z < z0 && z > z1 && F.sd[k] > 0.3) { s += A === F.h ? A[k] * A[k] : A[k]; n++; } } return A === F.h ? Math.sqrt(s / n) : s / n; };
  out.high = [ring(-1, -5, F.h), ring(-8, -12, F.h), ring(-16, -24, F.h)]; out.foam = [ring(-1, -5, F.foam), ring(-8, -12, F.foam), ring(-16, -24, F.foam)];
  // And it goes round what stands in it.
  let inside = 0, fast = 0, worst = 0; const o = {}; for (let j = 2; j < F.nz - 2; j++) for (let i = 2; i < F.nx - 2; i++) { const k = j * F.nx + i, v = Math.hypot(F.vx[k], F.vz[k]); if (F.sd[k] < -0.6) { inside++; worst = Math.max(worst, v); } else fast = Math.max(fast, v); } void o;
  out.rock = { inside, worst, fast };
  // The fall: what goes past a point high up goes past one low down later, and faster.
  const g = W.group.getObjectByName('falls-water').geometry.attributes.aFall; let lo = null, hi = null; for (let i = 0; i < g.count; i++) { if (Math.abs(g.getX(i)) > 0.6) continue; if (!hi && g.getZ(i) > 4) hi = [g.getY(i), g.getZ(i), g.getW(i)]; if (g.getZ(i) < 44) lo = [g.getY(i), g.getZ(i), g.getW(i)]; } out.fall = [hi, lo];
  // On a clock of its own, which stands still when nobody turns it.
  const s1 = T.shot(), s2 = T.shot(); out.still = T.apart(s1, s2, 6);
  const m0 = E.falls.debug().mode; T.step(); const s3 = T.shot(); out.goes = T.apart(s1, s3, 6); out.mode = m0;
  // Somebody goes in: a wave that runs out, and foam left behind.
  T.to(4.7); const was = F.heightAt(2.1, -7.7); let top = 0, foam0 = 0; for (let t = 4.7; t < 6.4; t += 0.1) { T.to(t); top = Math.max(top, Math.abs(F.heightAt(-1, -9.5) - was)); } for (let k = 0; k < F.foam.length; k++) foam0 += F.foam[k]; out.wave = top; out.left = foam0;
  return out;
});
ok('the pool moves, and is never the same twice', flow.moved.every((v) => v > 0.02), flow.moved.map((v) => v.toFixed(3)).join(', ') + ' m from one second to others');
ok('it stands up where the fall comes in, and dies away from there', flow.high[0] > 1.5 * flow.high[1] && flow.high[1] > flow.high[2], flow.high.map((v) => v.toFixed(2)).join(' > ') + ' m');
ok('so does the white', flow.foam[0] > flow.foam[1] && flow.foam[1] > flow.foam[2], flow.foam.map((v) => v.toFixed(2)).join(' > '));
ok('none of it flows through a rock', flow.rock.inside > 50 && flow.rock.worst < 0.12 * flow.rock.fast, `${flow.rock.worst.toFixed(2)} m/s inside them, ${flow.rock.fast.toFixed(2)} outside`);
ok('the lower it is the faster it falls', flow.fall[1][2] > 2 * flow.fall[0][2] && flow.fall[1][0] > flow.fall[0][0], `${flow.fall[0][2].toFixed(1)} m/s at ${flow.fall[0][1].toFixed(0)} m, ${flow.fall[1][2].toFixed(1)} at ${flow.fall[1][1].toFixed(0)}`);
ok('it moves with the film, and only with the film', flow.still === 0 && flow.goes > 3, `${flow.still}% without a step, ${flow.goes}% with one`);
ok('a wave runs out from where the boat goes in', flow.wave > 0.25, `${flow.wave.toFixed(2)} m, two metres off`);
ok('no errors in the console', main.errors.length === 0, main.errors.slice(0, 3).join(' | '));
await page.close();

/* ------------------------------------------------------------------- the levels */
if (!quick) {
  part('what it costs, and what it looks like, on every level');
  for (const q of [0, 1, 2, 3]) {
    const { page: p, errors } = await open(q);
    const r = await p.evaluate(async (q) => {
      const T = window.__T, E = window.__EMEEM__; T.begin(); const k = await T.ready(); T.over(); T.to(1.5);
      const a = T.cost(); T.to(4.0); const b = T.cost(); T.to(5.9); const c = T.cost();
      const out = { calls: Math.max(a.calls, b.calls, c.calls), tris: Math.max(a.tris, b.tris, c.tris), water: Math.max(a.water, b.water, c.water), portrait: k.portrait, cells: k.cells, look: T.bright(T.grab()) };
      if (q === 2) {
        const post = E.engine.lens.post, up = post.upscaler, mats = T.W.group.children.map((m) => m.material);
        const still = (f) => { for (let i = 0; i < 16; i++) { if (f) f(); T.draw(); } return T.grab(); };
        const smooth = still(), rough = still(() => up.cut()); out.aa = T.apart(smooth, rough);
        out.grade = [post.on.grade]; const g0 = T.grab(); post.on.grade = false; T.draw(); const g1 = T.grab(); post.on.grade = true; out.grade.push(T.apart(g0, g1));
        // Told that it is water, the upscaler does not hold on to it. Without being told, it smears.
        const film = (marked) => { mats.forEach((m) => { m.__b = m.blending; if (!marked) m.blending = E.ctx.THREE.NormalBlending; }); still(); return null; };
        film(true); const before = T.grab(); mats.forEach((m) => { m.blending = E.ctx.THREE.NormalBlending; m.needsUpdate = true; }); still(); const after = T.grab(); mats.forEach((m) => { m.blending = m.__b; m.needsUpdate = true; });
        out.mark = T.apart(before, after, 10); out.marked = mats.every((m) => m.blending === E.ctx.THREE.CustomBlending);
      }
      return out;
    }, q);
    ok(`level ${q}: within its share`, r.calls < MOST.calls && r.tris < MOST.tris[q] && r.water <= MOST.water[q], `${r.calls} calls, ${r.tris} triangles, ${r.water} of them water; the pool is ${r.cells} cells`);
    ok('  a picture, neither black nor burnt', r.look.mean > 40 && r.look.mean < 235 && r.look.burnt < 4, `average ${r.look.mean.toFixed(0)} of 255, ${r.look.burnt.toFixed(1)}% burnt`);
    if (q === 2) {
      ok('  12 smooth edges: sixteen looks at it are not one', r.aa > 1, `${r.aa}% of the picture`);
      ok('  13 the small picture is told that this is water', r.marked && r.mark > 0.3, `${r.mark}% of the picture is not the same when it is not`);
      ok('  11 and the film the place was shot on is on it', r.grade[0] && r.grade[1] > 5, `${r.grade[1]}%`);
    }
    if (q === 0) ok('  without the picture of the gorge, which the smallest phones do not take', !r.portrait);
    ok('  no errors', errors.length === 0, errors.slice(0, 3).join(' | '));
    await p.close();
  }

  part('when the file never comes');
  const { page: p, errors, asked } = await open(1, { block: true });
  const r = await p.evaluate(async () => { const T = window.__T; T.begin(); const k = await T.ready(); T.over(); T.to(5.3); return { real: k.real, ready: k.ready, look: T.bright(T.shot()), fall: T.hide(['falls-water']), pool: T.hide(['falls-pool']) }; });
  ok('the game draws its own instead, and it is still a waterfall', asked.length >= 1 && !r.real && r.ready && r.fall > 8 && r.pool > 8 && r.look.mean > 40, `the fall ${r.fall}% of the picture, the pool ${r.pool}%`);
  ok('and nothing breaks', errors.length === 0, errors.slice(0, 3).join(' | '));
}
await browser.close();
console.log(fails ? `\nFAILED ${fails} check${fails > 1 ? 's' : ''}` : '\nall passed');
process.exit(fails ? 1 : 0);
