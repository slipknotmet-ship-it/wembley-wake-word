/**
 * tools/water13.mjs - the owner's thirteen points, on the lake and on the surf.
 *
 *   node tools/water13.mjs --url http://127.0.0.1:4199/ [--shots DIR]
 *
 * For each of them: take it away and the picture must change, where it stands and by
 * enough to be seen. The clock is held, so that two pictures of the same moment are
 * the same picture, and the first check makes sure of that. What is taken away is a
 * line of the very shader that ships: if that line is not there any more, the check
 * says so and fails, and does not pass on a picture that nothing was taken from.
 */
import { createRequire } from 'node:module';
import { existsSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const URL = arg('--url', 'http://127.0.0.1:4199/'), SHOTS = arg('--shots', '');
const PINNED = '/opt/pw-browsers/chromium';
const fails = [];
const ok = (label, cond, detail = '') => { console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? ' -- ' + detail : ''}`); if (!cond) fails.push(label + (detail ? ': ' + detail : '')); };

const browser = await chromium.launch({
  ...(existsSync(PINNED) ? { executablePath: PINNED } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'],
});
const errors = [];
async function open(query) {
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  await page.addInitScript(() => {
    let s = 12345;
    Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    window.__held = null;
    window.requestAnimationFrame = (f) => { window.__held = f; return 0; };
  });
  await page.goto(URL + '?' + query, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.__EMEEM__ && !!window.__held, null, { timeout: 180000, polling: 100 });
  await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, THREE = E.ctx.THREE, R = E.engine.renderer, gl = R.getContext(), draw = E.engine.render;
    // His picture in the corner breathes by itself, and it is not water.
    E.engine.setPortraitRect(null); E.engine.setPortraitRect = () => {};
    let now = performance.now();
    const T = window.__T = {
      step(dt = 1 / 60, drawn = false) { E.engine.render = drawn ? draw : () => {}; now += dt * 1000; window.__held(now); E.engine.render = draw; },
      away() { S.monster.pos.set(S.player.pos.x + 30, 0, S.player.pos.z + 40); S.monster.vel.set(0, 0, 0); },
      run(n, x = 0, z = 0) { for (let i = 0; i < n; i++) { S.input.x = x; S.input.z = z; S.player.hull = 1; T.away(); T.step(); } S.input.x = S.input.z = 0; },
      fresh(x, z, time = 'day', weather = 'clear') { S.env.time = time; S.env.weather = weather; S.spawn.x = x; S.spawn.z = z; E.startRun(); T.away(); T.step(); S.player.pos.set(x, 0, z); T.step(); T.step(); },
      /** The same moment again: nothing moves, only the picture is made. */
      shot(frames = 1) { for (let i = 0; i < frames; i++) E.engine.render(0); const w = R.domElement.width, h = R.domElement.height, b = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); return { w, h, b }; },
      /** Share of the lower part of the picture, where the water is, that changed; by how much where it did; and the box it lies in. */
      diff(a, b) { let n = 0, sum = 0; const box = [a.w, a.h, 0, 0], end = a.w * Math.round(a.h * 0.64) * 4; for (let i = 0; i < end; i += 4) { const d = (Math.abs(a.b[i] - b.b[i]) + Math.abs(a.b[i + 1] - b.b[i + 1]) + Math.abs(a.b[i + 2] - b.b[i + 2])) / 3; if (d > 3 && !(T.own && T.own[i / 4])) { n++; sum += d; const x = (i / 4) % a.w, y = a.h - 1 - Math.floor(i / 4 / a.w); box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); } } return { share: n / (end / 4), by: n ? sum / n : 0, box }; },
      url(a) { const c = document.createElement('canvas'); c.width = a.w; c.height = a.h; const x = c.getContext('2d'), im = x.createImageData(a.w, a.h); for (let y = 0; y < a.h; y++) for (let q = 0; q < a.w * 4; q++) im.data[y * a.w * 4 + q] = (q & 3) === 3 ? 255 : a.b[(a.h - 1 - y) * a.w * 4 + q]; x.putImageData(im, 0, 0); return c.toDataURL('image/png'); },
      /** One picture with some lines of a shader changed. `cuts` is [[what, instead], ...]. */
      without(mat, cuts) {
        const was = mat.fragmentShader;
        let s = was;
        for (const [a, b] of cuts) { const r = new RegExp(a); if (!r.test(s)) return { gone: a }; s = s.replace(r, b); }
        mat.fragmentShader = s; mat.needsUpdate = true;
        const p = T.shot();
        mat.fragmentShader = was; mat.needsUpdate = true;
        return p;
      },
      best(k = 3) {
        const w = R.domElement.width, h = R.domElement.height, t = new THREE.WebGLRenderTarget(w * k, h * k, { colorSpace: THREE.SRGBColorSpace, internalFormat: 'RGBA8' });
        t.isXRRenderTarget = true;
        R.setRenderTarget(t); R.render(E.engine.scene, E.engine.camera);
        const b = new Uint8Array(w * k * h * k * 4); R.readRenderTargetPixels(t, 0, 0, w * k, h * k, b); R.setRenderTarget(null); t.dispose();
        const o = new Float32Array(w * h * 4);
        for (let y = 0; y < h * k; y++) { const Y = ((y / k) | 0) * w; for (let x = 0; x < w * k; x++) { const i = (y * w * k + x) * 4, j = (Y + ((x / k) | 0)) * 4; o[j] += b[i]; o[j + 1] += b[i + 1]; o[j + 2] += b[i + 2]; } }
        for (let i = 0; i < o.length; i++) o[i] /= k * k;
        return { w, h, b: o };
      },
      /** Decibels of likeness over the lower part of the picture, which is where the water is. */
      like(a, r) { const { w, h } = a; let e = 0, n = 0; for (let y = 4; y < h * 0.6; y++) for (let x = 4; x < w - 4; x++) { const i = (y * w + x) * 4, d = (a.b[i] - r.b[i]) * 0.299 + (a.b[i + 1] - r.b[i + 1]) * 0.587 + (a.b[i + 2] - r.b[i + 2]) * 0.114; e += d * d; n++; } return 10 * Math.log10(65025 / (e / n)); },
    };
  });
  return page;
}

const LZ = -280;
/**
 * ONE RULE FOR ALL OF THEM: spread over all the water there is in the picture, what is
 * taken away must have been worth this many steps of 255. That is a hundredth of the
 * water changed by eight steps, or a tenth of it by one: less than that nobody sees.
 */
const SEEN = 0.08;
/** Each point, and what is taken out of the lake's shader. */
const CUTS = {
  '1 procedural noise: where foam lies and how ragged it is': { at: 'canoe', cuts: [['if \\( f < 9\\.0 \\|\\| vE > 0\\.06 \\|\\| mark\\.b > 0\\.01 \\)', 'if ( false )']] },
  '2 normal map: small ripples on the backs of the waves': { at: 'canoe', cuts: [['vec2 small = ', 'vec2 small = 0.0 * ']] },
  '3 roughness: glass in the lee, ruffled in a gust and far away': { at: 'canoe', cuts: [['float rough = clamp\\(', 'float rough = 0.0 * clamp(']] },
  '4 ambient occlusion: dark in the troughs and round whatever stands in it': { at: 'hand', cuts: [['float open = openTo\\(', 'dark = 1.0; float open = openTo('], ['0\\.66 \\+ 0\\.42 \\* smoothstep', '1.0 + 0.0 * smoothstep']] },
  '5 HDRI sky: the sky of the place is what is mirrored': { at: 'canoe', cuts: [['vec3 mirror = skyAt\\( rd,[^;]*;', 'vec3 mirror = vec3( 0.5 );']] },
  // (In the shallows. On deep clear water there is next to nothing for a shadow to lie on.)
  '6 soft shadows: the canoe, he, the trees and the clouds lie on it': { at: 'shore', cuts: [['float open = openTo\\([^;]*;', 'float open = 1.0;']] },
  '8 subsurface: green light through a crest': { at: 'hand', cuts: [['body \\+= vec3\\( 0\\.026', 'body += 0.0 * vec3( 0.026']] },
  '10 volumetric light: what the ripples gather lies on the bed': { at: 'shore', cuts: [['smoothstep\\( 0\\.60, 0\\.96, net \\)', '0.0']] },
};
const SURF = {
  'surf, 1 noise': { cuts: [['float nb = textureLod[^;]*;', 'float nb = 0.5, na = 0.5;']] },
  'surf, 2 ripples': { cuts: [['vec2 rip = ', 'vec2 rip = 0.0 * ']] },
  'surf, 4 occlusion and the shade of the foam': { cuts: [['float dim = ', 'float dim = 1.0; dim += 0.0 * ']] },
  'surf, 5 sky': { cuts: [['vec3 sky = skyAt\\([^;]*;', 'vec3 sky = vec3( 0.5 );']] },
  'surf, 6 shadows': { cuts: [['float open = openTo\\([^;]*;', 'float open = 1.0;']] },
};
const measure = (page, name, c, mat) => page.evaluate(({ c, mat }) => {
  const T = window.__T, m = mat === 'surf' ? window.__EMEEM__.falls.surf.mesh.material : window.__EMEEM__.world.water.material;
  const a = T.shot(), b = T.without(m, c.cuts);
  return b.gone ? { gone: b.gone } : { ...T.diff(a, b), a: c.keep ? T.url(a) : '', b: c.keep ? T.url(b) : '' };
}, { c: { ...c, keep: !!SHOTS }, mat }).then((r) => {
  if (SHOTS && r.b) { const f = name.replace(/[^a-z0-9]+/gi, '-').slice(0, 24); writeFileSync(`${SHOTS}/${f}-with.png`, Buffer.from(r.a.split(',')[1], 'base64')); writeFileSync(`${SHOTS}/${f}-without.png`, Buffer.from(r.b.split(',')[1], 'base64')); }
  ok(name, !r.gone && r.share * r.by > SEEN, r.gone ? `the shader has no such line any more: ${r.gone}` : `${(r.share * 100).toFixed(1)}% of the water, by ${r.by.toFixed(0)} of 255`);
});

/* ---------------------------------------------------- plainly drawn: one frame, one picture */
{
  const page = await open('q=2&post=0');
  const canoe = () => page.evaluate((LZ) => { const T = window.__T, E = window.__EMEEM__, s = E.state; T.fresh(0, LZ + 22); const d = E.boats.debug().boats[1]; s.player.pos.set(d.x, 0, d.z); T.run(4); E.boats.placeRider(0, LZ + 22); T.run(70, 0, 1); T.run(45, 1, 0.4); }, LZ);
  const hand = () => page.evaluate((LZ) => { const T = window.__T; T.fresh(4, LZ + 12); T.run(70); }, LZ);
  const shore = () => page.evaluate((LZ) => { const T = window.__T; T.fresh(8, LZ + 36.5); T.run(70); }, LZ);
  const go = { canoe, hand, shore };
  console.log('\n== taken away, one at a time ==');
  let at = '';
  for (const [name, c] of Object.entries(CUTS)) {
    if (c.at !== at) {
      await go[c.at](); at = c.at;
      // The boat's and the hand's own soft shade is never twice the same. That is not the water, so
      // whatever changes by itself in six pictures of one moment is left out of what follows.
      const same = await page.evaluate(() => {
        const T = window.__T, a = T.shot(), own = new Uint8Array(a.b.length / 4); T.own = null;
        let n = 0;
        for (let k = 0; k < 5; k++) { const b = T.shot(); for (let i = 0; i < own.length; i++) if (!own[i] && Math.abs(a.b[i * 4] - b.b[i * 4]) + Math.abs(a.b[i * 4 + 1] - b.b[i * 4 + 1]) + Math.abs(a.b[i * 4 + 2] - b.b[i * 4 + 2]) > 6) { own[i] = 1; n++; } }
        T.own = own;
        return { ...T.diff(T.shot(), T.shot()), own: n / own.length };
      });
      ok(`${at}: the same moment twice is the same picture`, same.share < 0.0005 && same.own < 0.02, `${(same.share * 100).toFixed(3)}%${same.share ? ' in ' + same.box : ''}, and ${(same.own * 100).toFixed(2)}% restless by itself and left out`);
    }
    await measure(page, name, c, 'lake');
  }
  await canoe();
  await page.evaluate(() => { window.__T.own = null; });
  const more = await page.evaluate(() => {
    const T = window.__T, E = window.__EMEEM__, out = {};
    const full = T.shot();
    // 7: the mirror
    const m = E.world.water.material;
    out.seven = (() => { const b = T.without(m, [['stands = textureLod\\(', 'stands = 0.0 * textureLod(']]); return b.gone ? b : T.diff(full, b); })();
    // 9: the drops
    E.world.wakes.splash(E.state.player.pos.x - 1.2, E.state.player.pos.z - 0.6, 0.5, -0.5, 2.6, 14, 0.14, 0.7, 3);
    for (let i = 0; i < 9; i++) T.step();
    const a = T.shot(), s = E.world.wakes.spray; const vis = s.visible; s.visible = false; const b = T.shot(); s.visible = vis;
    out.nine = T.diff(a, b); out.spray = vis;
    return out;
  });
  ok('7 planar reflection: what stands over it stands on its head in it', !more.seven.gone && more.seven.share * more.seven.by > SEEN, more.seven.gone || `${(more.seven.share * 100).toFixed(1)}% of the water, by ${more.seven.by.toFixed(0)}`);
  ok('9 particles: drops off the oar and the bow', more.spray && more.nine.share * more.nine.by > SEEN, `${(more.nine.share * 100).toFixed(1)}% of the water, by ${more.nine.by.toFixed(0)}`);
  // 11: colours a camera would give back, by day and at dusk and in rain
  for (const [time, weather] of [['day', 'clear'], ['dusk', 'clear'], ['day', 'rain']]) {
    const c = await page.evaluate(({ LZ, time, weather }) => {
      const T = window.__T; T.fresh(4, LZ + 12, time, weather); T.run(60);
      const p = T.shot(); let burnt = 0, neon = 0, n = 0; const sum = [0, 0, 0];
      for (let y = 4; y < p.h * 0.55; y++) for (let x = 0; x < p.w; x++) { const i = (y * p.w + x) * 4, r = p.b[i], g = p.b[i + 1], b = p.b[i + 2]; n++; sum[0] += r; sum[1] += g; sum[2] += b; if (r > 250 && g > 250 && b > 250) burnt++; if (g > 90 && g - r > 95) neon++; }
      return { burnt: burnt / n, neon: neon / n, mean: sum.map((v) => Math.round(v / n)) };
    }, { LZ, time, weather });
    ok(`11 colour grade, ${time} ${weather}: nothing burnt out and nothing neon`, c.burnt < 0.004 && c.neon < 0.01, `${(c.burnt * 100).toFixed(2)}% burnt, ${(c.neon * 100).toFixed(2)}% neon, on average rgb(${c.mean})`);
  }
  console.log('\n== and the sea that washes you up ==');
  await page.evaluate((LZ) => { const T = window.__T, E = window.__EMEEM__, s = E.state; T.fresh(2, LZ - 33); const d = E.boats.debug().boats[1]; s.player.pos.set(d.x, 0, d.z); T.run(4); E.boats.placeRider(2, LZ - 33);
    for (let i = 0; i < 4000 && !E.falls.ashore(); i++) { s.input.z = 1; s.player.hull = 1; T.step(); } s.input.z = 0; for (let i = 0; i < 420; i++) { T.away(); T.step(); } }, LZ);
  for (const [name, c] of Object.entries(SURF)) await measure(page, name, c, 'surf');
  // The complaint was a net of white over all of it, the same everywhere.
  const foam = await page.evaluate(() => { const T = window.__T, m = window.__EMEEM__.falls.surf.mesh, sh = []; for (let k = 0; k < 6; k++) { for (let i = 0; i < 60; i++) { T.away(); T.step(); } const a = T.shot(); m.visible = false; const b = T.shot(); m.visible = true; let wet = 0, white = 0; for (let y = 0; y < a.h * 0.55; y++) for (let x = 0; x < a.w; x++) { const i = (y * a.w + x) * 4; if (Math.abs(a.b[i] - b.b[i]) + Math.abs(a.b[i + 1] - b.b[i + 1]) + Math.abs(a.b[i + 2] - b.b[i + 2]) > 8) { wet++; if (Math.min(a.b[i], a.b[i + 1], a.b[i + 2]) > 165) white++; } } sh.push(white / Math.max(wet, 1)); } return sh; });
  ok('foam is a front and some lace behind it, and never a net over all of it', Math.max(...foam) < 0.22 && Math.max(...foam) > 0.01, foam.map((v) => `${(v * 100).toFixed(0)}%`).join(', ') + ' of the water is white');
  await page.close();
}

/* ------------------------------------------------------- 12 and 13: as it is really shown */
console.log('\n== edges, and the picture that is built up out of frames ==');
for (const q of [0, 1]) {
  const page = await open(`q=${q}`);
  const r = await page.evaluate((LZ) => { const T = window.__T, E = window.__EMEEM__; T.fresh(4, LZ + 12); T.run(60); return { aa: E.engine.renderer.getContext().getContextAttributes().antialias, calls: E.engine.gpu.calls }; }, LZ);
  ok(`12 anti-aliasing at ?q=${q}: several samples to a pixel`, r.aa === true);
  await page.close();
}
{
  const page = await open('q=2');
  const r = await page.evaluate((LZ) => {
    const T = window.__T, E = window.__EMEEM__, L = E.engine.lens, P = L.post, out = { on: L.up };
    T.fresh(4, LZ + 12); T.run(60);
    // Only the rebuilding is on trial, so nothing else may touch the picture: the best there
    // is comes straight from the scene, without the colours and the haze of the lens.
    Object.assign(P.on, { ao: false, air: false, glow: false, grade: false, film: false });
    // (Nor the grain of the film, which is meant to be different every time.)
    T.shot(24); out.crawl = T.diff(T.shot(1), T.shot(1));
    for (const mode of ['still', 'moving']) {
      if (mode === 'moving') for (let i = 0; i < 24; i++) { T.away(); T.step(1 / 60, true); }
      const up = T.shot(mode === 'still' ? 24 : 1);
      P.on.stretch = true; P.on.sharpen = false; const plain = T.shot(1);
      const best = T.best();
      P.on.stretch = false; P.on.sharpen = true;
      out[mode] = { up: T.like(up, best), plain: T.like(plain, best) };
    }
    T.fresh(0, 0); T.run(60); T.shot(24); out.floor = T.diff(T.shot(1), T.shot(1));
    return out;
  }, LZ);
  ok('12 anti-aliasing at ?q=2: water that stands still crawls no more than the floor of the forest', r.crawl.share * r.crawl.by <= Math.max(SEEN, r.floor.share * r.floor.by), `${(r.crawl.share * 100).toFixed(1)}% by ${r.crawl.by.toFixed(0)}, the forest ${(r.floor.share * 100).toFixed(1)}% by ${r.floor.by.toFixed(0)}`);
  ok('13 the lake is rebuilt: nearer to the best there is than one merely stretched', r.on && r.still.up > r.still.plain + 0.3, `${r.still.up.toFixed(2)} dB against ${r.still.plain.toFixed(2)}`);
  // (Real clouds stand over this lake and in it, fine detail that drifts: 0.16 dB of gain where the smooth ones left 0.6.)
  ok('13 and while the waves run', r.moving.up > r.moving.plain + 0.05, `${r.moving.up.toFixed(2)} dB against ${r.moving.plain.toFixed(2)}`);
  await page.close();
}
ok('no errors in the console', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
if (fails.length) { console.log(`\n${fails.length} OF THE THIRTEEN DO NOT HOLD:`); for (const f of fails) console.log('  - ' + f); process.exitCode = 1; } else console.log('\nAll thirteen hold.');
