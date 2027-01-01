/**
 * gorge.mjs - the rock round the waterfall, looked at in the real game.
 *
 * Looks are for people. What a test can do is switch one thing off, draw the same
 * moment again and count what changes: a thing that changes nothing is not there. And
 * it can see to it that nobody waits: not for the game to start, and not at the edge.
 *
 * It plays on a clock it holds itself, like the others.
 *
 * Usage: node tools/gorge.mjs [--url http://127.0.0.1:4199/] [--quick]     quick: one level instead of four
 */
import { chromium } from 'playwright';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const URL_ = arg('--url', 'http://127.0.0.1:4199/');
const quick = process.argv.includes('--quick');
const PINNED = '/opt/pw-browsers/chromium';
let fails = 0;
const ok = (name, pass, note = '') => { console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${name}${note ? ' -- ' + note : ''}`); if (!pass) fails++; };
const part = (name) => console.log(`\n== ${name} ==`);
/** Main pass, rock and water together; and what of it may be rock. */
const MOST = { calls: 250, tris: [150000, 380000, 380000, 380000] };

/* ----------------------------------------------------------- what is sent */
part('the files');
const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets', 'gorge');
const head = JSON.parse(readFileSync(join(DIR, 'gorge.json'), 'utf8'));
{
  const bytes = readdirSync(DIR).reduce((s, f) => s + statSync(join(DIR, f)).size, 0);
  ok('they stay under 1.6 MB together', bytes <= 1.6e6, `${(bytes / 1e6).toFixed(3)} MB`);
  const used = new Set(head.stones.map((s) => s[0]));
  ok('at least eight different stones lie at the foot', used.size >= 8, `${used.size} of ${head.shapes.length} shapes, ${head.stones.length} stones`);
  // Of any two that are the same one: far apart, or turned another way, or of quite another size.
  let twins = 0;
  for (let i = 0; i < head.stones.length; i++) {
    for (let j = 0; j < i; j++) {
      const a = head.stones[i];
      const b = head.stones[j];
      if (a[0] !== b[0] || Math.max(a[5], b[5]) < 0.8) continue;
      const turn = Math.abs(Math.atan2(Math.sin(a[8] - b[8]), Math.cos(a[8] - b[8]))) + Math.abs(a[9] - b[9]) + Math.abs(a[10] - b[10]);
      if (Math.hypot(a[2] - b[2], a[3] - b[3], a[4] - b[4]) < 12 && turn < 0.4) twins++;
    }
  }
  ok('and no big one lies beside its own twin, turned the same way', twins === 0, `${twins} pairs`);
}

/* ---------------------------------------------------------------- the game */
const browser = await chromium.launch({
  ...(existsSync(PINNED) ? { executablePath: PINNED } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'],
});

async function open(q, { block = false, size = { width: 844, height: 390 } } = {}) {
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const errors = [];
  const asked = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (!block && (m.type() === 'error' || (/GL_INVALID|THREE\.WebGL|gorge:/i.test(t) && !/KHR_parallel/.test(t)))) errors.push(t.slice(0, 300)); });
  page.on('request', (r) => { if (/assets\/gorge\//.test(r.url())) asked.push(r.url()); });
  if (block) await page.route('**/assets/gorge/**', (r) => r.abort());
  await page.addInitScript(() => {
    let held = [];
    window.__held = null;
    window.requestAnimationFrame = (f) => { held.push(f); window.__held = (t) => { const r = held; held = []; for (const g of r) g(t); }; return 0; };
  });
  await page.goto(`${URL_}${URL_.includes('?') ? '&' : '?'}q=${q}`, { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => !!window.__EMEEM__ && !!window.__held, null, { timeout: 400000, polling: 100 });
  const before = asked.length;
  await page.evaluate(() => {
    const E = window.__EMEEM__;
    const S = E.state;
    const R = E.engine.renderer;
    const gl = R.getContext();
    const draw = E.engine.render;
    let now = performance.now() + 1e6;
    const T = window.__T = {
      DT: 1 / 30, draw, met: new Set(),
      step(drawn) { E.engine.render = drawn ? draw : () => {}; now += T.DT * 1000; window.__held(now); E.engine.render = draw; },
      calm() { S.monster.pos.set(S.player.pos.x + 20, 0, S.player.pos.z + 130); },
      begin() { S.env.time = 'day'; S.env.weather = 'clear'; S.spawn.x = 0; S.spawn.z = -236; E.startRun(); S.spawn.x = S.spawn.z = 0; T.calm(); T.step(); },
      /** In the forest, until the rock is there. */
      async ready(drawn) {
        const G = E.falls.gorge();
        const here = () => { S.player.pos.set(0, 0, -236); T.calm(); };
        for (let i = 0; i < 900 && !G.log.built && !G.log.error; i++) { here(); if (i % 5 === 0) T.step(drawn && i % 20 === 0); await new Promise((r) => setTimeout(r, 50)); }
        // And then the water has to find its way round it, a little in every frame.
        for (let i = 0; i < 9000 && !G.ready && !G.log.error; i++) { here(); T.step(); if (i % 20 === 0) await new Promise((r) => setTimeout(r, 4)); }
        return { ready: G.ready, error: G.log.error, steps: G.log.steps, took: G.log.took };
      },
      /** To the edge with the new rock there and the water only half way round it: nobody waits for that. */
      async edge() {
        const G = E.falls.gorge(), W = E.falls.group.getObjectByName('falls-wet').userData.water;
        for (let i = 0; i < 2400 && !G.log.built && !G.log.error; i++) { S.player.pos.set(0, 0, -236); T.calm(); T.step(); await new Promise((r) => setTimeout(r, 50)); }
        for (let i = 0; i < 20; i++) { S.player.pos.set(0, 0, -236); T.calm(); T.step(); }
        const half = W.debug().left && !G.ready, was = W.begin; let took = 0;
        W.begin = () => { const a = performance.now(); was(); took = performance.now() - a; };
        // On a fast machine it would be done before he has walked there: on that walk it gets no time.
        const work = W.prepare; W.prepare = () => false;
        T.over(); W.begin = was; W.prepare = work; const old = W.debug().stats.triangles; T.to(3, 0);
        return { half, took: +took.toFixed(1), during: G.ready, over: E.falls.active(), old };
      },
      /** To the edge and over it. Nothing is drawn. */
      over() { S.player.pos.set(3, 0, -307); for (let i = 0; i < 300 && !E.falls.active(); i++) { T.calm(); S.input.z = 1; T.step(); } S.input.z = 0; T.t = 0; return E.falls.active(); },
      to(t, drawn = 1) { while (T.t < t && E.falls.active()) { T.t += T.DT; T.step(T.t > t - drawn * T.DT); } const g = E.engine.gpu; return { calls: g.calls, tris: g.triangles, mode: E.falls.debug().mode }; },
      grab() { const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, b = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; },
      /** The scene as it stands, straight to the glass: no lens, so that only what is switched can change it. */
      shot() { const a = R.shadowMap.autoUpdate; R.shadowMap.autoUpdate = false; R.setRenderTarget(null); R.render(E.engine.scene, E.engine.camera); R.shadowMap.autoUpdate = a; return T.grab(); },
      /** Share of the picture that is not the same, in hundredths. */
      apart(a, b, over = 18) { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > over) n++; return +(n / a.length * 400).toFixed(2); },
      black(a) { let n = 0; for (let i = 0; i < a.length; i += 4) if (a[i] + a[i + 1] + a[i + 2] < 15) n++; return +(n / a.length * 400).toFixed(1); },
      named(...names) { const l = []; E.falls.gorge().group.traverse((o) => { if (o.isMesh && names.includes(o.name)) l.push(o); }); return l; },
      /** The picture without these, and with them again. */
      hide(...names) { const l = T.named(...names); const a = T.shot(); for (const o of l) o.visible = false; const b = T.shot(); for (const o of l) o.visible = true; return T.apart(a, b); },
      /** The picture with some words of the stone's own program changed. Nothing of this is in the game: it is asked here, of a copy. */
      without(swaps, ...names) {
        const mats = [...new Set(T.named(...names).map((o) => o.material))];
        const a = T.shot();
        const back = mats.map((m) => {
          // The patch itself, and not the wrapper the sky puts round every one of them (engine/atmosphere.js).
          const inner = Object.getOwnPropertySymbols(m).find((x) => x.description === 'inner');
          const was = m[inner];
          const key = m.customProgramCacheKey;
          let hit = 0;
          m.onBeforeCompile = (s, r) => { was.call(m, s, r); for (const [from, to] of swaps) { const p = s.fragmentShader.split(from); hit += p.length - 1; s.fragmentShader = p.join(to); } };
          m.customProgramCacheKey = () => `${key.call(m)}|${swaps.join()}`;
          m.needsUpdate = true;
          return () => { m.onBeforeCompile = was; m.customProgramCacheKey = key; m.needsUpdate = true; const k = `${m.uuid}${swaps.join()}`; if (hit) T.met.add(k); if (!T.met.has(k)) throw new Error(`not in the program: ${swaps[0][0]}`); };
        });
        const b = T.shot();
        for (const f of back) f();
        return T.apart(a, b);
      },
      rock() { let n = 0; E.falls.gorge().group.traverse((o) => { if (!o.isMesh || !o.visible) return; const g = o.geometry; n += (g.index ? g.index.count : g.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : g.isInstancedBufferGeometry ? g.instanceCount : 1); }); return n; },
    };
  });
  return { page, errors, asked, before };
}

part('level 2: nobody waits for it');
const main = await open(2);
const { page } = main;
ok('nothing of it is fetched before the first run has begun', main.before === 0, `${main.before} files`);
const here = await page.evaluate(async () => {
  const T = window.__T, E = window.__EMEEM__; T.begin();
  const then = E.falls.gorge().ready; const r = await T.ready(true);
  return { then, ...r, began: E.falls.gorge().group.children.length };
});
ok('what came with the game stands there until it has come', here.then === false && here.ready && !here.error, here.error || `${here.took.toFixed(0)} ms after it was asked for, with air between its ${here.steps.length} steps`);
{
  const sum = {};
  for (const [n, ms] of here.steps) sum[n] = Math.max(sum[n] || 0, ms);
  const worst = Object.entries(sum).sort((a, b) => b[1] - a[1]).slice(0, 3);
  // On this kind of machine, without a graphics chip, a frame of the forest takes about a second.
  ok('no step of it is long enough to be felt', worst[0][1] < 160, worst.map(([n, ms]) => `${n} ${ms} ms`).join(', '));
}
const edge = await page.evaluate(() => {
  const T = window.__T, E = window.__EMEEM__, I = E.engine.renderer.info;
  // The boat is in the shadow map for the first time here, and was before there was any of this: that is not asked about.
  const keys = () => I.programs.map((p) => p.cacheKey).filter((k) => !/^(depth|distance)/.test(k.replace(/^[^a-z]*/i, '')));
  T.over();
  const a = keys(); const shapes = I.memory.geometries;
  T.step(true); T.t += T.DT;
  const b = keys(); const own = new Set(); E.falls.gorge().group.traverse((o) => { if (o.isMesh) own.add(o.geometry); });
  for (const t of [1.5, 3, 4.5, 5.5, 6]) T.to(t);
  return { first: b.filter((k) => !a.includes(k)).length, later: keys().filter((k) => !b.includes(k)).length, shapes: I.memory.geometries - shapes, own: own.size };
});
const first = await page.evaluate(() => { const E = window.__EMEEM__, R = E.engine.renderer, out = []; E.falls.gorge().group.traverse((o) => { if (o.isMesh) { const p = R.properties.get(o.material); out.push([o.name, !!p.currentProgram, !!(p.programs && p.programs.size > 1)]); } }); return out; });
ok('no program is made in the first frame of the shot, nor in any after it', edge.first === 0 && edge.later === 0, `${edge.first} in the first, ${edge.later} later`);
ok('and of its shapes none has to be sent then', edge.shapes < edge.own, `${edge.shapes} shapes, and it has ${edge.own}`);
ok('and none of its own had to be made twice', first.every((f) => f[1] && !f[2]), first.filter((f) => !f[1] || f[2]).map((f) => f[0]).join(', ') || `${first.length} meshes, one program each`);

part('level 2: the thirteen, one at a time');
const off = await page.evaluate(() => {
  window.__T.begin(); window.__T.over(); window.__T.to(3.5);
  const T = window.__T, W = ['gorge-wall', 'gorge-stones'], o = {};
  o.again = T.apart(T.shot(), T.shot());
  o.noise = T.without([['float broad = texture2D( tNoise', 'float broad = 0.5 + 0.0 * texture2D( tNoise'], ['ragged = texture2D( tNoise', 'ragged = 0.5 + 0.0 * texture2D( tNoise']], ...W);
  o.normal = T.without([['gN = normalize( gN + tip', 'gN = normalize( vPN + 0.0 * tip'], ['gN = normalize( g + tip', 'gN = normalize( g + 0.0 * tip']], ...W);
  o.rough = T.without([['gDamp * 0.9;', 'gDamp * 0.9; gRough = 0.9;']], ...W);
  o.occ = T.without([['gShine = 1.0 +', 'gOcc = 1.0; gShine = 1.0 +']], ...W);
  o.sky = T.without([['gShine = 1.0 +', 'gShine = 0.0 * ']], ...W);
  o.shadow = T.without([['gSun = wl.r;', 'gSun = 1.0;'], ['gSun = vLit.r;', 'gSun = 1.0;']], ...W);
  o.moss = T.without([['* moss * wl.r * 0.13', '* 0.0'], ['* moss * vLit.r * 0.09', '* 0.0']], ...W);
  o.runs = T.hide('gorge-runs'); o.beams = T.hide('gorge-beams');
  o.green = T.hide('gorge-fern_a', 'gorge-fern_b', 'gorge-fern_c', 'gorge-fern_d', 'gorge-shrub_a', 'gorge-shrub_b', 'gorge-shrub_c', 'gorge-bush_a');
  return o;
});
const near = await page.evaluate(() => {
  const T = window.__T, E = window.__EMEEM__, W = ['gorge-wall', 'gorge-stones'];
  const g = T.to(5.45); const o = { g };
  o.window = T.without([['gGlint = MATTER_ON', 'gGlint = false']], ...W);
  o.fine = T.without([['float near = MATTER_ON', 'float near = false']], ...W);
  // With the lens on again: the same moment without one of its parts.
  const P = E.engine.lens.post; const settle = () => { for (let i = 0; i < 20; i++) T.draw(); return T.grab(); };
  const all = settle(); o.still = T.apart(all, settle(), 30); P.on.grade = false; o.grade = T.apart(all, settle()); P.on.grade = true;
  Object.assign(P.on, { film: false, grade: false, glow: false, ao: false, air: false });
  const THREE = E.ctx.THREE, R = E.engine.renderer, gl = R.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  const up = settle(); P.on.stretch = true; P.on.sharpen = false; T.draw(); const plain = T.grab(); P.on.stretch = false; P.on.sharpen = true;
  const t = new THREE.WebGLRenderTarget(w * 4, h * 4, { colorSpace: THREE.SRGBColorSpace, internalFormat: 'RGBA8' }); t.isXRRenderTarget = true;
  R.setRenderTarget(t); R.render(E.engine.scene, E.engine.camera); const big = new Uint8Array(w * h * 64); R.readRenderTargetPixels(t, 0, 0, w * 4, h * 4, big); R.setRenderTarget(null); t.dispose();
  const best = new Float32Array(w * h); for (let y = 0; y < h * 4; y++) for (let x = 0; x < w * 4; x++) { const i = (y * w * 4 + x) * 4; best[((y / 4) | 0) * w + ((x / 4) | 0)] += (big[i] * 0.3 + big[i + 1] * 0.59 + big[i + 2] * 0.11) / 16; }
  // Only where there is rock and it stands still: the left third, above the water.
  const like = (a) => { let e = 0, n = 0; for (let y = Math.round(h * 0.42); y < h * 0.95; y++) for (let x = 2; x < w * 0.3; x++) { const i = y * w + x; const d = a[i * 4] * 0.3 + a[i * 4 + 1] * 0.59 + a[i * 4 + 2] * 0.11 - best[i]; e += d * d; n++; } return 10 * Math.log10(65025 / (e / n)); };
  o.up = like(up); o.plain = like(plain); o.small = [P.width, w]; o.black = T.black(all);
  Object.assign(P.on, { film: true, grade: true, glow: true, ao: true, air: true });
  return o;
});
const seen = (name, n, least = 0.5) => ok(name, n > off.again + least, `${n}% of the picture`);
seen('1  noise: the kinds of stone end along ragged lines', off.noise);
seen('2  normal map: every crack turns the light', off.normal, 5);
seen('3  roughness: wet shines, dry does not, moss never', off.rough);
seen('4  occlusion: it is dark in the clefts', off.occ, 5);
seen('5  sky: the sky lies on whatever is wet', off.sky);
seen('6  shadows: the gorge throws its own onto itself', off.shadow, 5);
seen('7  reflection: wet stone by the pool has the fall for a mirror', near.window, 0.2);
seen('8  light through: in the cushions of moss', off.moss, 0.05);
seen('   and ferns, grass and scrub are there to be seen', off.green, 0.3);
seen('9  particles: water runs and drips beside the fall', off.runs, 0.1);
seen('10 volumetric light: sun between the trees, on the mist', off.beams, 1);
seen('11 grade: the lens gives the gorge its colours', near.grade, 2);
ok('12 smooth edges, 13 rebuilt: nearer to the truth than the small picture stretched', near.up > near.plain + 0.3, `${near.up.toFixed(2)} dB against ${near.plain.toFixed(2)}; ${near.small[0]} dots across made into ${near.small[1]}`);
seen('   and grain on the stone the lens is right in front of', near.fine, 0.5);
ok('nothing has gone black', near.black < 12, `${near.black}%`);
{
  const soft = await page.evaluate(async () => {
    // Between a tree and where its shadow lies there are thirty metres: the edge must be wide there.
    const im = await createImageBitmap(await (await fetch('assets/gorge/wall_l.webp')).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const c = new OffscreenCanvas(im.width, im.height), g = c.getContext('2d'); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, im.width, im.height).data;
    let lit = 0, half = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] > 200) lit++; else if (d[i] > 50) half++; } return [lit / d.length * 400, half / d.length * 400];
  });
  ok('6  and the edges of them are soft', soft[1] > soft[0] * 0.15, `${soft[0].toFixed(0)}% of the rock in the sun, ${soft[1].toFixed(0)}% in half shade`);
}
const rocks = await page.evaluate(() => {
  // The water asks for this: what of the rock comes through the pool.
  const E = window.__EMEEM__; let cut = 0;
  for (const m of E.falls.gorge().rocks()) { const p = m.geometry.attributes.position, ix = m.geometry.index.array; for (let i = 0; i < ix.length; i += 3) { const y = [0, 1, 2].map((k) => p.getY(ix[i + k])); if (Math.min(...y) < -46 && Math.max(...y) > -46) cut++; } }
  return cut;
});
ok('the water can find out where the rock stands in it', rocks > 500, `${rocks} faces cut by the pool`);

async function sums(p, q) {
  const list = await p.evaluate(() => { const T = window.__T, E = window.__EMEEM__, out = []; T.begin(); T.over(); for (const t of [0.5, 2.6, 4.5, 5.5]) out.push({ t, ...T.to(t) }); return { out, rock: T.rock(), lens: !!(E.engine.lens && E.engine.lens.on) }; });
  const c = Math.max(...list.out.map((x) => x.calls));
  const t = Math.max(...list.out.map((x) => x.tris));
  ok(`level ${q}: inside the drawing budget all the way down`, c < MOST.calls && t < MOST.tris[q], `at most ${c} calls and ${t} triangles`);
  ok(`level ${q}: and no more than two thirds of it is rock`, list.rock <= MOST.tris[q] * 2 / 3, `${list.rock.toFixed(0)} triangles`);
}
part('what it costs');
await sums(page, 2);
ok('no errors', main.errors.length === 0, main.errors.slice(0, 3).join(' | '));
await page.close();
if (!quick) {
  for (const q of [0, 1, 3]) {
    const p = await open(q, { size: { width: 422, height: 195 } });
    if (q === 1) {
      const swap = await p.page.evaluate(async () => {
        const T = window.__T, G = window.__EMEEM__.falls.gorge(); T.begin(); T.over(); T.to(1, 0);
        for (let i = 0; i < 1800 && !G.log.built && !G.log.error; i++) await new Promise((r) => setTimeout(r, 50));
        await new Promise((r) => setTimeout(r, 1000));
        T.to(2, 0); const during = G.ready; T.to(99, 0); T.begin(); await T.ready(false);
        return { built: G.log.built, during, after: G.ready };
      });
      ok('whoever is over the edge before it is done sees no change of walls', swap.built && !swap.during && swap.after, JSON.stringify(swap));
    }
    if (q === 0) {
      const e = await p.page.evaluate(async () => { window.__T.begin(); return window.__T.edge(); });
      ok('nobody waits at the edge for the water to find its way round new rock', e.half && e.over && !e.during && e.took < 8, JSON.stringify(e));
    }
    const r = await p.page.evaluate(async () => { window.__T.to(99, 0); window.__T.begin(); return window.__T.ready(false); });
    ok(`level ${q}: it is ready in the forest`, r.ready && p.before === 0, r.error || `${r.took.toFixed(0)} ms`);
    await sums(p.page, q);
    if (q === 0) ok('level 0: no beams there, and a picture all the same', await p.page.evaluate(() => { const T = window.__T; T.begin(); T.over(); T.to(2.6); return T.named('gorge-beams').length === 0 && T.black(T.shot()) < 25; }));
    ok(`level ${q}: no errors`, p.errors.length === 0, p.errors.slice(0, 2).join(' | '));
    await p.page.close();
  }
}

part('if it never comes');
{
  const p = await open(1, { block: true, size: { width: 422, height: 195 } });
  const r = await p.page.evaluate(async () => { const T = window.__T, E = window.__EMEEM__; T.begin(); const a = await T.ready(false); T.over(); const g = T.to(2.6); const b = T.black(T.shot()); T.to(99); return { ...a, g, b, off: !E.falls.active() && E.state.phase }; });
  ok('the gorge that came with the game is there instead', !r.ready && !!r.error && r.g.tris > 40000 && r.b < 30, `${r.g.tris} triangles, ${r.b}% black`);
  ok('and the run goes on', r.off === 'playing' && p.errors.length === 0, p.errors[0] || r.off);
}
await browser.close();
console.log(fails ? `\n${fails} FAILED` : '\nall good');
process.exit(fails ? 1 : 0);
