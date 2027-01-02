/**
 * EMEEM - what things are made of and how light meets them, verified in the
 * real game: roughness and occlusion, the sky as a light, soft shadows, the
 * mirror in the water, cloud and wind, light through flesh and leaves, motes.
 *
 * Most of it is a matter of looks, and a test cannot judge those. What it can do
 * is switch one thing off, draw the very same moment again, and count the pixels
 * that change: a feature that moves none is not there, whatever the code says.
 *
 * As in friends.mjs the frame loop is held and handed its clock by this file.
 *
 * Usage: node tools/matter.mjs [--url http://127.0.0.1:4199/] [--quick]
 */
import { chromium } from 'playwright';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boatSpot } from '../src/world/biome.js';

const _u = process.argv.indexOf('--url');
const URL_ = (_u >= 0 && process.argv[_u + 1]) || 'http://127.0.0.1:4199/';
const quick = process.argv.includes('--quick');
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
async function open(q, size = { width: 844, height: 390 }, sabotage = null) {
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    const t = m.text();
    if (m.type() === 'error' || (/GL_INVALID|shader|THREE\.WebGL|shadows:/i.test(t) && !/KHR_parallel/.test(t))) errors.push(t.slice(0, 300));
  });
  await page.addInitScript(() => {
    // A queue, not one slot: a level's first screen asks for a frame of its own.
    let q = [];
    window.__held = null;
    window.requestAnimationFrame = (f) => { q.push(f); window.__held = (t) => { const r = q; q = []; for (const g of r) g(t); }; return 0; };
  });
  if (sabotage) await page.addInitScript(sabotage);
  await page.goto(`${URL_}${URL_.includes('?') ? '&' : '?'}q=${q}&post=0`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.__EMEEM__ && !!window.__held, null, { timeout: 120000, polling: 100 });
  await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, draw = E.engine.render, R = E.engine.renderer, gl = R.getContext();
    let now = performance.now() + 1e5;
    const T = window.__T = {
      step(dt = 1 / 30, drawn = false) { E.engine.render = drawn ? draw : () => {}; now += dt * 1000; window.__held(now); E.engine.render = draw; },
      calm() { S.monster.pos.set(S.player.pos.x, S.monster.pos.y, S.player.pos.z + 45); S.monster.vel.set(0, 0, 0); },
      /** Stand somewhere for a second and a half, then draw twice: the soft shadows look at the frame before. */
      stand(x, z, weather = 'clear', time = 'day') {
        S.spawn.x = x; S.spawn.z = z; S.env.weather = weather; S.env.time = time; E.startRun(); S.spawn.x = S.spawn.z = 0;
        for (let i = 0; i < 45; i++) { T.calm(); T.step(); }
        for (let i = 0; i < 2; i++) { T.calm(); T.step(1 / 30, true); }
      },
      /** The scene once more as it stands, straight to the canvas, and its pixels. */
      shot() {
        const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4);
        const auto = R.shadowMap.autoUpdate; R.shadowMap.autoUpdate = false;
        R.setRenderTarget(null); R.render(E.engine.scene, E.engine.camera); R.shadowMap.autoUpdate = auto;
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); return px;
      },
      /** Share of the picture that is not the same without it, in hundredths. */
      without(off, on) {
        const a = T.shot(); off(); const b = T.shot(); on();
        let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 18) n++;
        return +(n / a.length * 400).toFixed(2);
      },
      gpu() { const g = E.engine.gpu, m = E.engine.mirror; return { calls: g.calls, tris: g.triangles, mirror: m.on, mc: m.gpu.calls, mt: m.gpu.triangles }; },
    };
  });
  return page;
}

/**
 * Where the first canoe lies, and how dark the rain should make the ground. Asphalt was
 * 0.53 while a dark block of flats stood in every puddle; now it is open sky. Without what
 * the water mirrors it is 0.54 of what it is dry, before and after.
 */
const BOAT = boatSpot(0, 1, {});
const WET = { stone: 0.51, 'leaf mould': 0.60, asphalt: 0.58, sand: 0.56 };
/** How rough the lake looks on the smallest phone. It was 4.5 when it had gone flat and 10 before. */
const CHOP = 7;

/* --------------------------------------------------------------- the pictures */
console.log('\n== the scans ==');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets');
const page = await open(2);
const maps = [];
for (const d of ['ground', 'prop']) for (const f of readdirSync(join(root, d))) if (/_n(or)?\.webp$/.test(f)) maps.push([`${d}/${f}`, readFileSync(join(root, d, f)).toString('base64')]);
const packed = [];
for (const [name, b64] of maps) {
  packed.push(await page.evaluate(async ({ name, b64 }) => {
    const bits = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const im = await createImageBitmap(new Blob([bits], { type: 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const c = new OffscreenCanvas(64, 64), g = c.getContext('2d'); g.globalCompositeOperation = 'copy'; g.drawImage(im, 0, 0, 64, 64);
    const d = g.getImageData(0, 0, 64, 64).data; let b = 0, lo = 255, hi = 0, a = 0;
    for (let i = 0; i < d.length; i += 4) { b += d[i + 2]; lo = Math.min(lo, d[i + 2]); hi = Math.max(hi, d[i + 2]); a += d[i + 3]; }
    return { name, rough: b / 4096, span: hi - lo, occ: a / 4096 };
  }, { name, b64 }));
}
ok('every normal map carries a roughness in its blue, not the old z', packed.length >= 25 && packed.every((p) => p.rough < 250), packed.filter((p) => p.rough >= 250).map((p) => p.name).join(', ') || `${packed.length} maps`);
ok('and it varies across the surface, as a real one does', packed.filter((p) => p.span > 14).length >= packed.length * 0.8, `${packed.filter((p) => p.span > 14).length} of ${packed.length}`);
ok('and an occlusion in its alpha', packed.filter((p) => p.occ < 252).length >= packed.length * 0.6, `${packed.filter((p) => p.occ < 252).length} of ${packed.length}`);

/* ------------------------------------------------------------------ the light */
console.log('\n== the sky as a light ==');
const light = await page.evaluate(() => {
  const E = window.__EMEEM__, T = window.__T, out = {};
  for (const [n, x, z] of [['forest', 0, 0], ['mountain', 0, -165], ['beach', 6, -640], ['city', 6, -345]]) {
    T.stand(x, z); const s = E.engine.look.sh[0];
    // The average of the sky, as the ambient light has it and as the reflections do.
    out[n] = [(0.2126 * s.x + 0.7152 * s.y + 0.0722 * s.z) * 0.282095, E.engine.skyMean[n] * E.engine.look.skyL.y];
  }
  return out;
});
for (const n in light) ok(`${n}: what it lights with and what it mirrors are the same sky`, light[n][0] / light[n][1] > 0.6 && light[n][0] / light[n][1] < 1.7, `ambient ${light[n][0].toFixed(2)}, mirrored ${light[n][1].toFixed(2)}`);

/* ---------------------------------------------------------- one thing at a time */
console.log('\n== each of them changes the picture ==');
const eye = async (x, z, weather, off, on) => page.evaluate(({ x, z, weather, off, on }) => {
  const T = window.__T, E = window.__EMEEM__, M = E.engine.matter; T.stand(x, z, weather); T.M = M; T.E = E;
  return T.without(new Function('T', 'M', 'E', off).bind(null, T, M, E), new Function('T', 'M', 'E', on).bind(null, T, M, E));
}, { x, z, weather, off, on });
const seen = async (label, least, x, z, weather, off, on) => { const v = await eye(x, z, weather, off, on); ok(label, v >= least, `${v}% of the picture`); };
await seen('soft shadows on the beach', 0.3, 6, -640, 'clear', 'T.k = M.uPenumbra.value.w; M.uPenumbra.value.w = 0;', 'M.uPenumbra.value.w = T.k;');
await seen('pools of light in the forest', 10, 0, 0, 'clear', 'T.k = M.uCloud.value.w; M.uCloud.value.w = 0;', 'M.uCloud.value.w = T.k;');
await seen('roughness, occlusion and the sky in dry stone', 5, -22, -165, 'clear', 'T.k = M.uMatter.value.x; M.uMatter.value.x = 0;', 'M.uMatter.value.x = T.k;');
await seen('and more of it in the rain', 10, 6, -345, 'rain', 'T.k = M.uMatter.value.x; M.uMatter.value.x = 0;', 'M.uMatter.value.x = T.k;');
await seen('buildings standing in the puddles', 1, 6, -345, 'rain', 'M.uMirrorOn.value = 0;', 'M.uMirrorOn.value = 1;');
await seen('a town standing in the second lake', 1, 3, -1444, 'clear', 'M.uMirrorOn.value = 0;', 'M.uMirrorOn.value = 1;');
// In town one chimney in three smokes, and every other grating: from one spot there may be none, so four are looked at.
// (The third was 38, -350 up to 3.9.0. Since the houses stand along sidewalks what smoked there is gone, and there is more of it elsewhere.)
const AIR = ["T.o = ['motes', 'house breath'].map((n) => E.engine.scene.getObjectByName(n)); T.v = T.o.map((o) => o.visible); T.o.forEach((o) => { o.visible = false; });", 'T.o.forEach((o, i) => { o.visible = T.v[i]; });'];
await seen('something in the air: forest', 0.1, 0, 0, 'clear', ...AIR);
const air = [];
for (const [x, z] of [[6, -345], [-26, -360], [-14, -332], [6, -375]]) air.push(await eye(x, z, 'clear', ...AIR));
ok('something in the air: city', Math.max(...air) >= 0.1, `${air.join(', ')}% of the picture, from four places`);

/* ------------------------------------------------------------------ the shadows */
console.log('\n== the shadows ==');
const shade = await page.evaluate(() => {
  const E = window.__EMEEM__, T = window.__T; T.stand(6, -640);
  const t = E.engine.shade.target, px = new Uint8Array(t.width * t.height * 4);
  E.engine.renderer.readRenderTargetPixels(t, 0, 0, t.width, t.height, px);
  let hi = 0, none = 0; for (let i = 0; i < px.length; i += 4) { if (px[i + 1] > 40) hi = Math.max(hi, (px[i] / 255) ** 2 * 32); if (px[i + 1] < 3) none++; }
  return { works: E.engine.shade.works, hi, none: none / (px.length / 4), compare: !!E.engine.sun.shadow.map.depthTexture.compareFunction };
});
ok('this chip can read its own shadow map, and that was found out behind the card', shade.works === true);
ok('it knows a crown overhead from a stone on the ground', shade.hi > 4 && shade.hi <= 32, `tallest ${shade.hi.toFixed(1)}m`);
ok('most of an open beach is under nothing, and costs nothing', shade.none > 0.3, `${(shade.none * 100).toFixed(0)}% clear`);
ok('the map is still the comparison map everybody else expects', shade.compare);

const cut = await page.evaluate(() => {
  const E = window.__EMEEM__, T = window.__T, S = E.state, P = E.engine.matter.uPenumbra.value; T.stand(6, -640);
  S.spawn.x = 0; S.spawn.z = 0; E.startRun(); T.calm(); T.step(1 / 30, true); const first = P.w; T.calm(); T.step(1 / 30, true); return { first, then: P.w };
});
ok('a new run far away starts with plain shadows, not with none', cut.first === 0 && cut.then === 1, JSON.stringify(cut));
const wet = await page.evaluate(() => {
  const T = window.__T, M = window.__EMEEM__.engine.matter, out = {};
  // The bottom of the picture either side of the hand: nothing but ground there. A
  // cloud goes over when it likes, so for this there are none.
  const ground = () => { M.uMatter.value.y = M.uCloud.value.w = 0; const px = T.shot(); let sum = 0, n = 0; for (let y = 10; y < 130; y++) for (let x = 0; x < 844; x++) { if (x > 330 && x < 510) continue; const i = (y * 844 + x) * 4; sum += px[i] * 0.3 + px[i + 1] * 0.6 + px[i + 2] * 0.1; n++; } return sum / n; };
  for (const [n, x, z] of [['stone', -22, -165], ['leaf mould', 0, 0], ['asphalt', 6, -345], ['sand', 6, -640]]) { T.stand(x, z); const a = ground(); T.stand(x, z, 'rain'); out[n] = ground() / a; }
  return out;
});
for (const n in wet) ok(`rain makes ${n} dark`, wet[n] < WET[n], `${wet[n].toFixed(2)} of what it is dry`);

/* ------------------------------------------------------------------- the mirror */
console.log('\n== the mirror ==');
const where = await page.evaluate(() => {
  const T = window.__T, out = {};
  for (const [n, x, z, w] of [['forest', 0, 0], ['mountain', -22, -165], ['beach', 6, -640], ['lake', 4, -250], ['city', 6, -345], ['wet city', 6, -345, 'rain']]) { T.stand(x, z, w); out[n] = T.gpu(); }
  return out;
});
ok('no mirror where there is no water', !where.forest.mirror && !where.mountain.mirror && !where.beach.mirror);
ok('one at the lake and one in the street', where.lake.mirror && where.city.mirror && where['wet city'].mirror);
for (const n of ['lake', 'city', 'wet city']) console.log(`        ${n}: ${where[n].mc} calls and ${where[n].mt} triangles for the reflection, apart from ${where[n].calls} and ${where[n].tris}`);
const same = await page.evaluate(() => {
  const E = window.__EMEEM__, T = window.__T; T.stand(6, -345, 'rain'); const a = T.gpu(); const m = E.engine.mirror.render; const s = T.shot();
  const names = []; E.engine.scene.traverse((o) => { if (!o.visible) names.push(o.name); });
  E.engine.render(); const after = []; E.engine.scene.traverse((o) => { if (!o.visible) after.push(o.name); });
  return { a, b: T.gpu(), kept: names.join() === after.join(), n: s.length, m: !!m };
});
ok('the numbers for the picture itself do not include it', same.a.calls === same.b.calls && same.a.calls !== same.a.mc + same.b.calls, `${same.a.calls} calls`);
ok('and everything it hides comes back', same.kept);
const secret = await page.evaluate(() => {
  const E = window.__EMEEM__, T = window.__T; T.stand(4, -314);
  const R = E.engine.renderer, m = E.engine.mirror; const seen = [];
  // Whatever is drawn into the mirror here is drawn with these switched on. `world`
  // is only a box of other things, so it is opened.
  const was = R.render; R.render = function (s, c) { const box = s.getObjectByName('world'); if (R.getRenderTarget() === m.target) for (const o of box.visible ? [...s.children, ...box.children] : s.children) if (o.visible && !o.isLight && o.name !== 'world' && (o.children.length || o.isMesh)) seen.push(o.name || o.type); return was.call(R, s, c); };
  E.engine.render(); R.render = was; return { on: m.on, seen: seen.join(' ') };
});
ok('the first lake never mirrors what lies past the falls', secret.on && secret.seen.split(' ').every((n) => /^(player|monster|boats|falls.*)$/.test(n)), secret.seen);
const canoe = await page.evaluate((B) => {
  const E = window.__EMEEM__, T = window.__T, R = E.engine.renderer, m = E.engine.mirror, boats = E.engine.scene.getObjectByName('boats');
  T.stand(B.x, B.z + 1.2);
  const look = () => { E.engine.render(); const t = m.target, px = new Uint8Array(t.width * t.height * 4); R.readRenderTargetPixels(t, 0, 0, t.width, t.height, px); return px; };
  const a = look(); boats.visible = false; const b = look(); boats.visible = true;
  let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 3] - b[i + 3]) > 18) n++; return n / a.length * 400;
}, BOAT);
ok('but it does mirror the canoe', canoe > 0.3, `${canoe.toFixed(2)}% of the mirror is canoe`);

// The points that look for puddles miss a small one now and then. It used to
// switch the whole reflection off for that frame, a fiftieth of the picture.
const stroll = await page.evaluate(() => {
  const E = window.__EMEEM__, T = window.__T, S = E.state, R = E.engine.renderer, M = E.engine.matter, out = [];
  const real = R.render;
  for (const hz of [30, 60, 120]) for (const x of [6, -20]) {
    T.stand(x, -350); let was = M.uMirrorOn.value, flips = 0, jump = 0, steps = 0;
    R.render = () => {};
    for (let k = 0; k < 8 * hz && S.phase === 'playing'; k++) {
      S.player.pos.set(x, 0, S.player.pos.z - 9 / hz); S.player.vel.set(0, 0, 0); T.calm(); T.step(1 / hz, true);
      const v = M.uMirrorOn.value; if ((v > 0) !== (was > 0)) flips++; jump = Math.max(jump, Math.abs(v - was)); was = v; steps++;
    }
    R.render = real; out.push({ hz, x, flips, jump, steps });
  }
  // And when it does go, it goes by degrees: straight out of the street, on foot.
  T.stand(-20, -400); R.render = () => {}; const all = [];
  for (let k = 0; k < 400 && M.uMirrorOn.value > 0; k++) { S.player.pos.set(-20, 0, S.player.pos.z - 0.4); S.player.vel.set(0, 0, 0); T.calm(); T.step(1 / 30, true); all.push(M.uMirrorOn.value); }
  R.render = real;
  let drop = 0; for (let i = 1; i < all.length; i++) drop = Math.max(drop, all[i - 1] - all[i]);
  return { out, drop, left: all[all.length - 1] };
});
ok('it does not blink as you walk down a dry street', stroll.out.every((r) => r.flips === 0 && r.jump < 0.2 && r.steps > 100), stroll.out.map((r) => `${r.hz}fps x${r.x}: ${r.flips}`).join(', '));
ok('and leaving the street it fades instead of switching off', stroll.left === 0 && stroll.drop > 0 && stroll.drop < 0.2, `largest step ${stroll.drop.toFixed(2)}, down to ${stroll.left}`);

/* ------------------------------------------------------------------- the budget */
console.log('\n== the budget ==');
const PLACES = [['forest', 0, 0], ['mountain', -22, -165], ['beach', 6, -640], ['city', 6, -345], ['lake', 4, -236], ['far lake', 3, -1444]];
const motes = await page.evaluate(() => {
  const E = window.__EMEEM__, T = window.__T; T.stand(6, -640); const g = E.engine.gpu, s = E.engine.scene;
  const A = s.getObjectByName('motes'), B = s.getObjectByName('puffs'); B.visible = true; E.engine.render(); const a = g.calls; A.visible = B.visible = false; E.engine.render(); const b = g.calls; A.visible = true; return a - b;
});
ok('the air is two draw calls', motes > 0 && motes <= 2, `${motes}`);
for (const size of quick ? [[844, 390]] : [[844, 390], [1280, 720]]) {
  await page.setViewportSize({ width: size[0], height: size[1] });
  const cost = await page.evaluate((P) => { const T = window.__T, E = window.__EMEEM__; E.engine.resize(); return P.map(([n, x, z]) => { T.stand(x, z); return { n, ...T.gpu() }; }); }, PLACES);
  for (const c of cost) ok(`${size.join('x')} ${c.n}`, c.calls < 320 && c.tris < 400000, `${c.calls} calls, ${c.tris} triangles${c.mirror ? ` (and ${c.mc}, ${c.mt} for the mirror)` : ''}`);
}

/* ------------------------------------------------------------- turning it down */
console.log('\n== turned down ==');
const down = await page.evaluate(() => {
  const E = window.__EMEEM__, T = window.__T, M = E.engine.matter, out = [];
  T.stand(6, -345, 'rain');
  // A shape that throws a shadow for the first time needs a three-line shader, which nobody notices.
  const built = () => E.engine.renderer.info.programs.filter((q) => !q.cacheKey.startsWith('depth,')).length, p0 = built();
  for (const level of [1, 0, 2]) {
    E.engine.setTier(level); E.world.refreshProps();
    for (let i = 0; i < 3; i++) { T.calm(); T.step(1 / 30, true); }
    out.push({ level, soft: M.uPenumbra.value.w, mirror: E.engine.mirror.on, cloud: M.uCloud.value.w + M.uMatter.value.y, gust: M.uWind.value.z, motes: E.engine.scene.getObjectByName('motes').visible, fresh: built() - p0 });
  }
  return out;
});
ok('a phone one step down keeps soft shadows and the air, and drops the mirror', down[0].soft === 1 && down[0].motes && !down[0].mirror);
ok('the smallest has none of it', down[1].soft === 0 && !down[1].motes && !down[1].mirror && down[1].cloud === 0 && down[1].gust === 0, JSON.stringify(down[1]));
ok('and back up again it all returns', down[2].soft === 1 && down[2].motes && down[2].mirror);
ok('without a single new shader on the way', down.every((d) => d.fresh === 0), down.map((d) => d.fresh).join(', '));

const falls = await page.evaluate(() => {
  const E = window.__EMEEM__, T = window.__T, S = E.state; T.stand(4, -314); let k = 0;
  while (S.phase === 'playing' && k++ < 200) { S.player.pos.z -= 0.3; T.calm(); T.step(); }
  for (let i = 0; i < 3; i++) T.step(1 / 30, true);
  return { phase: S.phase, mirror: E.engine.mirror.on, motes: E.engine.scene.getObjectByName('motes').visible };
});
ok('nothing of it goes over the falls with you', falls.phase === 'falling' && !falls.mirror && !falls.motes, JSON.stringify(falls));

// WebGL2 promises sixteen pictures to a shader and many phones stop exactly there.
const units = await page.evaluate(() => {
  const R = window.__EMEEM__.engine.renderer, gl = R.getContext(); let most = 0, who = '';
  const S = [gl.SAMPLER_2D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_ARRAY, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_3D];
  for (const p of R.info.programs) {
    let n = 0; const c = gl.getProgramParameter(p.program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < c; i++) { const u = gl.getActiveUniform(p.program, i); if (S.includes(u.type)) n += u.size; }
    if (n > most) { most = n; who = p.name || p.type; }
  }
  return { most, who };
});
// Exact about one line of pixels, and it doubled the price of all the ground.
const grad = await page.evaluate(() => { const R = window.__EMEEM__.engine.renderer, gl = R.getContext(); return R.info.programs.filter((p) => gl.getAttachedShaders(p.program).map((s) => gl.getShaderSource(s)).some((s) => /vec3 gLayer/.test(s) && /textureGrad\s*\(/.test(s))).length; });
ok('the ground does not read its pictures the expensive way', grad === 0, `${grad} shaders do`);
ok('no shader reads more than sixteen pictures', units.most > 4 && units.most <= 16, `${units.most} in ${units.who}`);

/* ------------------------------------------------------------- rough handling */
console.log('\n== rough handling ==');
const rough = await page.evaluate(() => {
  const E = window.__EMEEM__, T = window.__T, R = E.engine.renderer, M = E.engine.matter, S = E.state, mem = [], odd = [];
  const P = [[6, -345, 'rain', 'night'], [0, 0, 'clear', 'dusk'], [4, -250, 'clear', 'day'], [6, -640, 'snow', 'day'], [-22, -165, 'fog', 'night']];
  for (let i = 0; i < 30; i++) {
    const q = P[i % 5]; S.spawn.x = q[0]; S.spawn.z = q[1]; S.env.weather = q[2]; S.env.time = q[3]; E.startRun(); S.spawn.x = S.spawn.z = 0;
    for (let k = 0; k < 3; k++) { T.calm(); T.step(1 / 30, true); }
    if (i % 5 === 4) mem.push([R.info.memory.textures, R.info.memory.geometries, R.info.programs.length].join('/'));
  }
  T.stand(6, -345, 'rain');
  for (const dt of [5, 0, 0.0001, 30, 1 / 120]) { T.calm(); T.step(dt, true); const n = [...M.uWind.value, ...M.uBlockAt.value, ...M.uCloud.value, ...M.uMirror.value.elements, M.uMirrorOn.value]; if (!n.every(Number.isFinite) || M.uMirrorOn.value !== 1) odd.push(dt); }
  const levels = []; for (const id of ['city-5', 'shore-5', 'peaks-4', 'pines-3', 'night-3']) { E.campaign.start(id); for (let k = 0; k < 4; k++) { T.calm(); T.step(1 / 30, true); } const px = T.shot(); let s = 0; for (let i = 0; i < px.length; i += 4) s += px[i + 1]; levels.push(Math.round(s / px.length * 4)); }
  return { mem, odd, levels, programs: R.info.programs.length };
});
ok('thirty new runs leave nothing behind', rough.mem.slice(1).every((m) => m === rough.mem[1]), [...new Set(rough.mem)].join(' then '));
ok('a hitch of half a minute breaks nothing', rough.odd.length === 0, rough.odd.join());
ok('levels by night, in fog and in snow all have a picture', rough.levels.every((l) => l > 6 && l < 245), rough.levels.join(', '));
await page.close();

// A chip that refuses the mirror or will not be read back must still get a game.
const poor = await open(2, undefined, () => {
  const G = WebGL2RenderingContext.prototype;
  G.checkFramebufferStatus = () => 0;
  G.readPixels = new Proxy(G.readPixels, { apply(f, me, a) { if (window.__EMEEM__) return Reflect.apply(f, me, a); throw new Error('no read-back'); } });
}).catch(() => null);
const plain = !poor ? { mirror: 'the loading card never lifted' } : await poor.evaluate(() => {
  const E = window.__EMEEM__, T = window.__T; T.stand(6, -345, 'rain'); const px = T.shot(); let s = 0; for (let i = 0; i < px.length; i += 4) s += px[i + 1];
  return { card: !!document.querySelector('#loader:not(.done), .loader:not(.done)'), mirror: E.engine.mirror.on, soft: E.engine.matter.uPenumbra.value.w, mean: s / px.length * 4 };
});
ok('a chip that can do neither still gets its picture', !plain.mirror && plain.soft === 0 && plain.mean > 25 && !plain.card, JSON.stringify(plain));
if (poor) await poor.close();

const small = await open(0);
const low = await small.evaluate(() => {
  const E = window.__EMEEM__, T = window.__T; T.stand(6, -345, 'rain'); const gl = E.engine.renderer.getContext();
  // Whatever the shaders were built with, the driver can be asked for it.
  let extra = 0; for (const p of E.engine.renderer.info.programs) if (gl.getUniformLocation(p.program, 'tMirror') || gl.getUniformLocation(p.program, 'tBlock') || gl.getUniformLocation(p.program, 'tLightA')) extra++;
  E.engine.setTier(2); E.world.refreshProps(); T.step(1 / 30, true);
  const px = T.shot(); let sum = 0; for (let i = 0; i < px.length; i += 4) sum += px[i + 1];
  return { extra, level: E.engine.level, mean: sum / (px.length / 4) };
});
ok('a phone that starts at the bottom gets shaders with none of it in them', low.extra === 0 && low.level === 0, `${low.extra} with, level ${low.level}`);
ok('and a picture, not a black one', low.mean > 25, `average ${low.mean.toFixed(0)} of 255`);
// Gusts are not built in down here, and the water must not go flat for the want of them.
const chop = await small.evaluate(() => {
  const E = window.__EMEEM__, T = window.__T; T.stand(4, -250); const px = T.shot(); let d = 0, n = 0;
  for (let y = 150; y < 205; y++) for (let x = 40; x < 800; x++) { const i = (y * 844 + x) * 4; d += Math.abs(px[i + 1] - px[i + 844 * 4 + 1]); n++; }
  return d / n;
});
ok('and its lake still has waves on it', chop > CHOP, `${chop.toFixed(2)} from one line to the next`);
await small.close();

ok('no errors in the console', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED\n - ${fails.join('\n - ')}\n` : '\nall passed\n');
process.exit(fails.length ? 1 : 0);
