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
async function open(q, size = { width: 844, height: 390 }) {
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    const t = m.text();
    if (m.type() === 'error' || (/GL_INVALID|shader|THREE\.WebGL|shadows:/i.test(t) && !/KHR_parallel/.test(t))) errors.push(t.slice(0, 300));
  });
  await page.addInitScript(() => {
    window.__held = null;
    window.requestAnimationFrame = (f) => { window.__held = f; return 0; };
  });
  await page.goto(`${URL_}${URL_.includes('?') ? '&' : '?'}q=${q}&post=0`, { waitUntil: 'load', timeout: 60000 });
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
for (const [n, x, z] of [['forest', 0, 0], ['mountain', -22, -165], ['beach', 6, -640], ['city', 6, -345]]) {
  await seen(`something in the air: ${n}`, 0.1, x, z, 'clear', "T.o = E.engine.scene.getObjectByName('motes'); T.o.visible = false;", 'T.o.visible = true;');
}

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
  const R = E.engine.renderer, m = E.engine.mirror; let seen = '';
  // Whatever is drawn into the mirror here is drawn with these switched on.
  const was = R.render; R.render = function (s, c) { if (R.getRenderTarget() === m.target) for (const o of s.children) if (o.visible && !o.isLight && o.children.length) seen += ` ${o.name || o.type}`; return was.call(R, s, c); };
  E.engine.render(); R.render = was; return { on: m.on, seen: seen.trim() };
});
ok('the first lake never mirrors what lies past the falls', secret.on && !/world|props|emeems|pickups|hazards|friends/.test(secret.seen), secret.seen);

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
  T.stand(6, -345, 'rain'); const p0 = E.engine.renderer.info.programs.length;
  for (const level of [1, 0, 2]) {
    E.engine.setTier(level); E.world.refreshProps();
    for (let i = 0; i < 3; i++) { T.calm(); T.step(1 / 30, true); }
    out.push({ level, soft: M.uPenumbra.value.w, mirror: E.engine.mirror.on, cloud: M.uCloud.value.w + M.uMatter.value.y, gust: M.uWind.value.z, motes: E.engine.scene.getObjectByName('motes').visible, fresh: E.engine.renderer.info.programs.length - p0 });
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
ok('no shader reads more than sixteen pictures', units.most > 4 && units.most <= 16, `${units.most} in ${units.who}`);
await page.close();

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
await small.close();

ok('no errors in the console', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED\n - ${fails.join('\n - ')}\n` : '\nall passed\n');
process.exit(fails.length ? 1 : 0);
