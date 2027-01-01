/**
 * clouds.mjs - the bank of cloud over the edge of the falls, looked at in the real game.
 *
 * It has one job that can be tested to the last dot: nothing behind it is ever seen, from
 * anywhere on the lake. The rest is looks, and of those a test can only say that each part is
 * there: switch one thing off, draw the same moment again and count what changes.
 *
 * It plays on a clock it holds itself, like the others.
 *
 * Usage: node tools/clouds.mjs [--url http://127.0.0.1:4199/] [--only 2,0]     only these levels
 */
import { chromium } from 'playwright';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const URL_ = arg('--url', 'http://127.0.0.1:4199/');
const LEVELS = arg('--only', '2,0,1,3,4').split(',').map(Number);
const PINNED = '/opt/pw-browsers/chromium';
let fails = 0;
const ok = (name, pass, note = '') => { console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${name}${note ? ' -- ' + note : ''}`); if (!pass) fails++; };
const part = (name) => console.log(`\n== ${name} ==`);
/**
 * How many layers of cloud a dot may have to pay for, on average, this far from the edge (844 x 390).
 * It is what the bank of puffs before this one cost there, and seven tenths of a screen; at level 0 what that one cost
 * and no more. What the solid slope hides is not counted, for no card pays for it: it is drawn first, and is solid.
 * At level 0 the slope itself is not counted either: under the old bank every dot of it was paid for as sky, and under
 * this one the sky comes after it (renderOrder 50) and has nothing left to do there.
 */
const WAS = [[-240, 0.64], [-268, 1.03], [-292, 1.79], [-304, 2.80], [-310, 3.68], [-314, 4.29]];

part('the files');
{
  const A = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets');
  const n = ['cloud.webp', 'cloud_s.webp'].map((f) => statSync(join(A, f)).size);
  ok('both sizes of the page are under 250 kB together', n[0] + n[1] <= 250e3, `${n[0]} and ${n[1]} bytes`);
  ok('and it says where they come from', /cloud\.webp/.test(readFileSync(join(A, 'CREDITS.md'), 'utf8')));
}

const browser = await chromium.launch({
  ...(existsSync(PINNED) ? { executablePath: PINNED } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'],
});

async function open(q, { block = false, size = { width: 422, height: 195 } } = {}) {
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1, ...(q < 4 ? { hasTouch: true, isMobile: true } : {}) });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (!block && (m.type() === 'error' || (/GL_INVALID|THREE\.WebGL/i.test(t) && !/KHR_parallel/.test(t)))) errors.push(t.slice(0, 300)); });
  if (block) await page.route('**/assets/cloud*.webp*', (r) => r.abort());
  await page.addInitScript(() => {
    let held = [];
    window.__held = null;
    window.requestAnimationFrame = (f) => { held.push(f); window.__held = (t) => { const r = held; held = []; for (const g of r) g(t); }; return 0; };
  });
  await page.goto(`${URL_}${URL_.includes('?') ? '&' : '?'}q=${q}`, { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => !!window.__EMEEM__ && !!window.__held, null, { timeout: 600000, polling: 100 });
  await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, R = E.engine.renderer, gl = R.getContext(), draw = E.engine.render, THREE = E.ctx.THREE;
    let now = performance.now() + 1e6;
    const bank = E.falls.bankGroup, part = (n) => bank.getObjectByName(`falls-cloud-${n}`);
    const T = window.__T = {
      draw, bank, part, THREE,
      step(drawn) { E.engine.render = drawn ? draw : () => {}; now += 1000 / 30; window.__held(now); E.engine.render = draw; },
      calm() { S.monster.pos.set(S.player.pos.x + 20, 0, S.player.pos.z + 130); },
      begin(time = 'day', weather = 'clear') { S.env.time = time; S.env.weather = weather; S.spawn.x = 0; S.spawn.z = -232; E.startRun(); S.spawn.x = S.spawn.z = 0; T.calm(); T.step(); },
      /** Here, for a few frames, and the last of them drawn. */
      at(x, z, up = 0, drawn = 1) { for (let i = 0; i < 8; i++) { S.player.pos.set(x, up, z); T.calm(); T.step(i >= 8 - drawn); } S.player.pos.set(x, up, z); },
      grab() { const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, b = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; },
      shot() { const a = R.shadowMap.autoUpdate; R.shadowMap.autoUpdate = false; R.setRenderTarget(null); R.render(E.engine.scene, E.engine.camera); R.shadowMap.autoUpdate = a; return T.grab(); },
      apart(a, b, over = 12) { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > over) n++; return +(n / a.length * 400).toFixed(2); },
      hide(...names) { const l = names.map(part).filter(Boolean); const a = T.shot(); for (const o of l) o.visible = false; const b = T.shot(); for (const o of l) o.visible = true; return T.apart(a, b); },
      /** The picture with some words of the cloud's own program changed. */
      without(swaps, ...names) { return T.changed(12, swaps, ...names); },
      changed(over, swaps, ...names) {
        const a = T.shot(), back = []; let hit = 0;
        for (const o of names.map(part).filter(Boolean)) {
          const was = o.material, m = was.clone(); m.uniforms = was.uniforms;
          for (const [from, to] of swaps) { const p = m.fragmentShader.split(from); hit += p.length - 1; m.fragmentShader = p.join(to); }
          o.material = m; back.push(() => { o.material = was; m.dispose(); });
        }
        if (!hit) throw new Error(`not in the program: ${swaps[0][0]}`);
        const b = T.shot(); for (const f of back) f(); return T.apart(a, b, over);
      },
      /** What is drawn, besides the sky, the water and the ground, whose middle lies past the edge. */
      beyond() {
        const lip = (x) => -316 - Math.sin(x / 19) * 4 - Math.sin(x / 7 + 1.7) * 2, out = {}, m = new THREE.Matrix4(), p = new THREE.Vector3();
        const see = (o) => {
          if (!o.visible || o === bank || /^(sky|water|player)/.test(o.name)) return;
          if (o.isInstancedMesh) for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); p.setFromMatrixPosition(m).applyMatrix4(o.matrixWorld); if (p.z < lip(p.x) - 0.5) out[o.name || o.parent.name || 'instances'] = (out[o.name || o.parent.name || 'instances'] || 0) + 1; }
          for (const c of o.children) see(c);
        };
        see(E.engine.scene);
        return out;
      },
      /**
       * A wall of signal red right behind the solid slope, and another one higher up: how much of them comes through?
       * Only cloud is drawn besides, so it does not depend on what happens to stand there today.
       */
      leak(aspect, tall, back) {
        const cam = E.engine.camera.clone(); cam.aspect = aspect; cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
        const s = new THREE.Scene(); s.fog = E.engine.scene.fog; const home = bank.parent; s.add(bank);
        // It follows the edge, as far behind it as it is told.
        const P = []; const y0 = bank.position.y;
        for (let x = -600; x < 600; x += 6) { const a = -316 - Math.sin(x / 19) * 4 - Math.sin(x / 7 + 1.7) * 2 - back, x1 = x + 6, b = -316 - Math.sin(x1 / 19) * 4 - Math.sin(x1 / 7 + 1.7) * 2 - back; P.push(x, y0 - 1, a, x1, y0 - 1, b, x1, y0 + tall, b, x, y0 - 1, a, x1, y0 + tall, b, x, y0 + tall, a); }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
        const wall = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xff0000, fog: false, side: THREE.DoubleSide, toneMapped: false })); wall.frustumCulled = false; wall.position.x = cam.position.x; wall.position.x = 0; s.add(wall);
        const t = new THREE.WebGLRenderTarget(480, Math.round(480 / aspect)), c = new THREE.Color(), al = R.getClearAlpha(); R.getClearColor(c);
        const see = (walled) => { wall.visible = walled; R.setRenderTarget(t); R.setClearColor(0x808080, 1); R.clear(); R.render(s, cam); const b = new Uint8Array(t.width * t.height * 4); R.readRenderTargetPixels(t, 0, 0, t.width, t.height, b); return b; };
        const a = see(true), b = see(false); let n = 0, worst = 0; for (let i = 0; i < a.length; i += 4) { const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]); if (d > worst) worst = d; if (d > 10) n++; }
        R.setRenderTarget(null); R.setClearColor(c, al); t.dispose(); g.dispose(); wall.material.dispose(); home.add(bank);
        return { part: +(n / a.length * 400).toFixed(3), worst };
      },
      /** How many layers of cloud lie on a dot, on average: all of it, and without the solid slope. */
      layers() {
        const t = new THREE.WebGLRenderTarget(422, 195), c = new THREE.Color(), al = R.getClearAlpha(); R.getClearColor(c); R.setClearColor(0, 0);
        const s = new THREE.Scene(), home = bank.parent; s.fog = E.engine.scene.fog; s.add(bank); const sums = {};
        const l = ['core', 'heaps', 'mist'].map(part);
        for (const n of ['core', 'heaps', 'mist']) { const o = part(n); const m = o.material.clone(); m.uniforms = o.material.uniforms; m.fragmentShader = `void main() { gl_FragColor = vec4( ${n === 'core' ? '0.0, 1.0' : '1.0, 0.0'}, 0.0, 255.0 ) / 255.0; }`; m.transparent = true; m.blending = THREE.CustomBlending; m.blendSrc = m.blendDst = THREE.OneFactor; m.depthWrite = n === 'core'; o.userData.was = o.material; o.material = m; }
        R.setRenderTarget(t); R.clear(); R.render(s, E.engine.camera); const b = new Uint8Array(422 * 195 * 4); R.readRenderTargetPixels(t, 0, 0, 422, 195, b); sums.cards = sums.core = 0; for (let i = 0; i < b.length; i += 4) { sums.cards += b[i]; sums.core += b[i + 1]; }
        for (const o of l) { o.material.dispose(); o.material = o.userData.was; delete o.userData.was; }
        home.add(bank); R.setRenderTarget(null); R.setClearColor(c, al); t.dispose();
        return { all: +((sums.cards + sums.core) / 422 / 195).toFixed(2), cards: +(sums.cards / 422 / 195).toFixed(2) };
      },
    };
  });
  return { page, errors };
}

const PLACES = [];
for (const z of [-234, -256, -278, -296, -306, -313]) for (const x of [-130, -66, 0, 45, 130]) PLACES.push([x, z, (x + z) % 2 ? 0 : 2.4]);

for (const q of LEVELS) {
  part(`level ${q}`);
  const { page, errors } = await open(q);
  const lvl = await page.evaluate(() => ({ level: window.__EMEEM__.engine.level, studio: !!window.__EMEEM__.engine.studio }));
  ok('it is the level that was asked for', q === 4 ? lvl.studio : lvl.level === q, JSON.stringify(lvl));

  const first = await page.evaluate(() => {
    const T = window.__T, E = window.__EMEEM__, I = E.engine.renderer.info; T.begin();
    for (let i = 0; i < 4; i++) { E.state.player.pos.set(0, 0, 0); T.calm(); T.step(i === 3); }
    const hidden = !T.bank.visible, before = I.programs.map((p) => p.cacheKey);
    T.at(0, -240, 0, 2);
    return { hidden, shown: T.bank.visible, made: I.programs.filter((p) => /falls-cloud/.test(p.name) && !before.includes(p.cacheKey)).length, real: E.falls.cloud().real };
  });
  ok('it is not there in the forest, and it is there at the lake', first.hidden && first.shown);
  ok('it is the real thing', first.real);
  ok('and no program of it is made on the way', first.made === 0, `${first.made}`);

  // ------------------------------------------------------------ nothing behind it
  const seen = await page.evaluate((places) => {
    const T = window.__T, E = window.__EMEEM__; const things = {}, out = { low: 0, lowAt: null, high: 0, highAt: null, off: 0 };
    for (const [x, z, up] of places) {
      T.at(x, z, up, 0);
      if (E.falls.active()) { out.off++; T.begin(); continue; }
      T.step(true);
      if (E.falls.active()) { out.off++; T.begin(); continue; }
      for (const [k, v] of Object.entries(T.beyond())) things[k] = Math.max(things[k] || 0, v);
      for (const a of [2.16, 3.56]) {
        const l = T.leak(a, 7.5, 64), h = T.leak(a, 14, 66);
        if (l.part > out.low) { out.low = l.part; out.lowAt = [x, z, up, a, l.worst]; }
        if (h.part > out.high) { out.high = h.part; out.highAt = [x, z, up, a, h.worst]; }
      }
    }
    return { things, ...out };
  }, q === 2 || q === 0 ? PLACES : PLACES.filter((_, i) => i % 4 === 0));
  ok('nothing that stands past the edge is drawn, from anywhere on the lake', Object.keys(seen.things).length === 0 && seen.off === 0, Object.keys(seen.things).length ? JSON.stringify(seen.things) : `${q === 2 || q === 0 ? PLACES.length : Math.ceil(PLACES.length / 4)} places`);
  ok('and if it were: a red wall behind it, seven metres high, does not show at all', seen.low === 0, `${seen.low}% ${JSON.stringify(seen.lowAt)}`);
  ok('nor does one of fourteen metres, but for a trace', seen.high < 0.4, `${seen.high}% ${JSON.stringify(seen.highAt)}`);

  // ------------------------------------------------------------------ cost
  const cost = await page.evaluate((at) => { const T = window.__T, E = window.__EMEEM__, out = []; T.begin(); for (const [z] of at) { T.at(0, z); out.push({ z, layers: T.layers(), calls: E.engine.gpu.calls, tris: E.engine.gpu.triangles }); } return out; }, WAS);
  const paid = (c) => (q ? c.layers.all : c.layers.cards), over = cost.map((c, i) => +(paid(c) - WAS[i][1]).toFixed(2));
  const note = cost.map((c, i) => `${c.z}: ${c.layers.all}, the slope ${(c.layers.all - c.layers.cards).toFixed(2)} of it (was ${WAS[i][1]})`).join('; ');
  if (q < 4) ok(q ? 'no more than seven tenths of a screen over what there was' : 'no more than what there was', Math.max(...over) <= (q ? 0.7 : 0), note);
  else console.log(`        layers: ${note}`);
  ok('inside the drawing budget', q > 2 || (Math.max(...cost.map((c) => c.calls)) < 320 && Math.max(...cost.map((c) => c.tris)) < 400000), `at most ${Math.max(...cost.map((c) => c.calls))} calls, ${Math.max(...cost.map((c) => c.tris))} triangles`);

  // --------------------------------------------------------- the thirteen, and the hours
  if (q === 2) {
    const o = await page.evaluate(() => {
      const T = window.__T, E = window.__EMEEM__, H = ['heaps', 'mist'], o = {}; T.begin(); T.at(0, -268);
      o.again = T.apart(T.shot(), T.shot());
      o.noise = T.without([['vec2 bend = ', 'vec2 bend = 0.0 * ']], ...H);
      o.normal = T.without([['smoothstep( 0.10, 1.0, sun )', '0.5']], 'heaps');
      o.occ = T.without([['sky * 1.15', '1.0']], 'heaps');
      o.through = T.changed(5, [['0.50 * ( 1.0 - smoothstep( 0.40', '0.0 * ( 1.0 - smoothstep( 0.40']], 'heaps');
      o.air = T.without([['smoothstep( 0.0, vLook.w * 1.5, high )', '1.0']], 'heaps');
      const settle = (n = 6) => { for (let i = 0; i < n; i++) T.draw(); return T.grab(); };
      // Only the lower third of the picture, where there is water and no cloud.
      const with_ = settle(); T.bank.visible = false; const none = settle(); T.bank.visible = true; settle();
      const third = Math.round(with_.length / 12) * 4; o.mirror = T.apart(with_.subarray(0, third), none.subarray(0, third), 8);
      const P = E.engine.lens && E.engine.lens.post; if (P) { const all = settle(); o.still = T.apart(all, settle(2), 24); P.on.grade = false; o.grade = T.apart(all, settle()); P.on.grade = true; settle(); }
      T.at(0, -313); o.mist = T.hide('mist'); o.core = T.hide('core'); o.heaps = T.hide('heaps');
      return o;
    });
    const see = (name, n, least = 0.5) => ok(name, n > least, `${n}% of the picture`);
    ok('the same moment twice is the same picture', o.again === 0, `${o.again}%`);
    see('1  noise: it boils', o.noise, 3);
    see('2  shape: every billow has a side to the sun', o.normal, 8);
    see('4  occlusion: it is dark in the folds', o.occ, 5);
    see('8  light through: the thin edges glow', o.through, 1);
    see('9  particles: mist over the water and before the heaps', o.mist, 2);
    see('10 air: its foot goes out into haze', o.air, 1);
    see('7  reflection: the water has the bank in it', o.mirror, 1);
    see('11 grade: the lens gives it its colours', o.grade, 2);
  }
  {
    // Lit by what there is to light it, and never a hole or a lamp.
    const hours = await page.evaluate(() => {
      const T = window.__T, out = {};
      for (const [t, w] of [['day', 'clear'], ['dusk', 'clear'], ['night', 'clear'], ['day', 'rain']]) {
        T.begin(t, w); T.at(28, -262); const b = T.shot(), n = b.length / 4, W = T.THREE ? window.__EMEEM__.engine.renderer.getContext().drawingBufferWidth : 1, H = n / W; let l = 0, k = 0, r = 0, bl = 0, white = 0;
        for (let y = Math.round(H * 0.64); y < H * 0.74; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; l += b[i] * 0.3 + b[i + 1] * 0.59 + b[i + 2] * 0.11; r += b[i]; bl += b[i + 2]; if (b[i] > 252 && b[i + 1] > 252 && b[i + 2] > 252) white++; k++; }
        out[`${t} ${w}`] = { light: +(l / k).toFixed(0), warm: +(r / bl).toFixed(2), white: +(white / k * 100).toFixed(1) };
      }
      return out;
    });
    const [day, dusk, night, rain] = Object.values(hours);
    ok('it is bright by day, warm at dusk, dark by night and grey in the rain', day.light > 150 && dusk.warm > day.warm + 0.05 && dusk.light < day.light && night.light < day.light * 0.6 && night.light > 12 && rain.light < day.light - 8, JSON.stringify(hours));
    ok('and never burnt out', Math.max(day.white, dusk.white, night.white, rain.white) < 3);
  }

  // ------------------------------------------------------------- over you go
  const go = await page.evaluate(() => {
    const T = window.__T, E = window.__EMEEM__, S = E.state; T.begin(); T.at(3, -300, 0, 0); const there = T.bank.visible;
    let i = 0; for (; i < 300 && !E.falls.active(); i++) { T.calm(); S.input.z = 1; T.step(i % 20 === 0); } S.input.z = 0;
    const z = S.player.pos.z; T.step(true);
    const o = { there, frames: i, z: +z.toFixed(2), over: E.falls.active(), gone: !T.bank.visible };
    for (let k = 0; k < 900 && E.falls.active(); k++) T.step(k % 60 === 0);
    for (let k = 0; k < 10; k++) T.step(k > 8);
    return { ...o, phase: S.phase, after: T.bank.visible };
  });
  ok('you go over as before, and then it is gone for good', go.there && go.over && go.gone && go.phase === 'playing' && !go.after, JSON.stringify(go));
  ok('no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
  await page.close();
}

part('if the page never comes');
{
  const { page, errors } = await open(1, { block: true });
  const r = await page.evaluate(() => { const T = window.__T, E = window.__EMEEM__; T.begin(); T.at(0, -262); return { real: E.falls.cloud().real, there: T.hide('heaps'), low: T.leak(2.16, 7.5, 64).part }; });
  ok('heaps made of noise stand there instead, and hide as much', !r.real && r.there > 5 && r.low === 0 && errors.length === 0, JSON.stringify(r) + (errors[0] || ''));
  await page.close();
}
await browser.close();
console.log(fails ? `\n${fails} FAILED` : '\nall good');
process.exit(fails ? 1 : 0);
