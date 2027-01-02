/**
 * EMEEM - the weather of endless mode, verified in the real game.
 *
 * tools/seasons-node.mjs holds the plan to its promises in numbers. This looks at
 * what the chip makes of it: that the snow, the rain and the haze are there, that
 * each part of them changes the picture when it is taken away, that nothing in the
 * picture jumps on the way from one place to the next, that NOTHING CROSSES THE
 * GROUND AS A LIGHT, that prints stay in snow, and what all of it costs.
 *
 * As in ground.mjs the frame loop is held and handed its clock by this file.
 *
 * Usage: node tools/seasons.mjs [--url http://127.0.0.1:4199/] [--only parts]
 *        --save dir   a picture of every place where the ground lit up, and where in it
 *        parts: there,each,light,glide,prints,cost,start,levels,poor
 */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';

const arg = (n) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : ''; };
const URL_ = arg('--url') || 'http://127.0.0.1:4199/';
const SAVE = arg('--save');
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
      /** As without(), for what is faint: eight pictures laid over each other, and no upscaler. */
      faint(off, on, least) {
        const P = E.engine.lens.post; P.on.stretch = true; P.on.film = false; E.engine.reset(); for (let i = 0; i < 4; i++) E.engine.render();
        const mean = () => { let A = null; for (let k = 0; k < 8; k++) { const p = T.shot(); A ??= new Float32Array(p.length / 4); for (let i = 0; i < A.length; i++) A[i] += (p[i * 4] + p[i * 4 + 1] + p[i * 4 + 2]) / 24; } return A; };
        const a = mean(); off(); const b = mean(); on(); P.on.stretch = false; P.on.film = true;
        let n = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > least) n++; return +(n / a.length * 100).toFixed(3);
      },
      /** Nails a value down that is written again every frame. Call what it returns to let go. */
      nail(o, k, v) { const was = o[k]; Object.defineProperty(o, k, { get: () => v, set() {}, configurable: true, enumerable: true }); return () => Object.defineProperty(o, k, { value: was, writable: true, configurable: true, enumerable: true }); },
      named: (n) => E.engine.scene.getObjectByName(n),
      snow() { let u = null; E.engine.scene.getObjectByName('world').traverse((o) => { if (!u && o.name === 'ground' && o.material) u = o.material; }); return u; },
    };
  });
  return page;
}
const WINTER = [-22, -1336];
const page = ['there', 'each', 'light', 'glide', 'prints', 'cost', 'levels'].some(part) ? await open(2) : null;

/* ------------------------------------------------------------------- is it there */
if (part('there')) {
  console.log('\n== it is there ==');
  const r = await page.evaluate(() => {
    const T = window.__T, E = window.__EMEEM__, out = {};
    const see = (px, y0, y1) => { let r = 0, g = 0, b = 0, n = 0; for (let y = Math.floor(T.h * y0); y < T.h * y1; y += 2) for (let x = 0; x < T.w; x += 2) { if (x > T.w * 0.4 && x < T.w * 0.6) continue; const i = (y * T.w + x) * 4; r += px[i]; g += px[i + 1]; b += px[i + 2]; n++; } return [r / n, g / n, b / n]; };
    for (const [n, z] of [['first round', -168], ['first snow', -952], ['storm', -1048], ['winter wood', -1240], ['deep winter', -1336], ['snowy city', -1528], ['thaw', -1624], ['night', -1912], ['spring', -2392]]) {
      T.stand(0, z); const px = T.shot(); const L = E.engine.look;
      let burnt = 0, all = 0; for (let i = 0; i < px.length * 0.5; i += 16) { all++; if (px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11 > 245) burnt++; }
      out[n] = { burnt: burnt / all * 100, floor: see(px, 0.03, 0.3), sky: see(px, 0.75, 0.98), falls: T.named('weather').visible, flakes: L.flakes, rain: L.rain, night: L.night, lamps: L.night };
    }
    return out;
  });
  const lum = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  for (const n in r) console.log(`        ${n}: floor ${r[n].floor.map(Math.round)}, sky ${r[n].sky.map(Math.round)}, flakes ${r[n].flakes.toFixed(2)}, rain ${r[n].rain.toFixed(2)}, burnt ${r[n].burnt.toFixed(1)}%`);
  ok('a fine day in round one, and nothing falls', !r['first round'].falls && r['first round'].flakes === 0);
  ok('snow falls on the mountain behind the first city, and lies there', r['first snow'].falls && lum(r['first snow'].floor) > 120);
  ok('deep winter is white, and not burnt out', lum(r['deep winter'].floor) > 140 && lum(r['deep winter'].floor) < 232, `${lum(r['deep winter'].floor).toFixed(0)} of 255`);
  const white = Object.keys(r).reduce((a, b) => (r[b].burnt > r[a].burnt ? b : a));
  ok('snow in the sun keeps its shape: next to nothing is plain white', r[white].burnt < 4, `${r[white].burnt.toFixed(1)}% of the ground, in the ${white}`);
  ok('the storm has a dark sky over it', r.storm.falls && lum(r.storm.sky) < 110, `${lum(r.storm.sky).toFixed(0)}`);
  ok('night comes, and it is dark but not black', r.night.night > 0.9 && lum(r.night.floor) > 12 && lum(r.night.floor) < 90, `${lum(r.night.floor).toFixed(0)}`);
  ok('and after it another fine day', !r.spring.falls && r.spring.night === 0);
}

/* ---------------------------------------------- the list, one thing at a time */
if (part('each')) {
  console.log('\n== each part of it changes the picture ==');
  const eye = (x, z, off, on, least, by) => page.evaluate(({ x, z, off, on, least, by }) => {
    const T = window.__T, E = window.__EMEEM__, M = E.engine.matter, P = E.engine.lens.post; T.stand(x, z);
    const G = T.snow().userData.snow.value; const a = [T, M, E, P, G];
    // The upscaler never draws the same picture twice. What changes when NOTHING is taken
    // away is its doing, and proves nothing.
    const idle = T[by](() => {}, () => {}, least);
    return [T[by](new Function('T', 'M', 'E', 'P', 'G', off).bind(null, ...a), new Function('T', 'M', 'E', 'P', 'G', on).bind(null, ...a), least), idle];
  }, { x, z, off, on, least, by });
  const seen = async (label, least, x, z, off, on, how, by = 'without') => { const [v, idle] = await eye(x, z, off, on, how, by); ok(label, v - idle >= least && v > idle * 1.5, `${v}% of the picture, ${idle}% with nothing taken away`); };
  await seen('1, 2  the shape the wind gave the snow', 6, ...WINTER, 'G.w = 0;', 'G.w = 1;');
  await seen('3, 5  the sky it sends back: snow', 1, ...WINTER, 'T.k = M.uSkyL.value.clone(); M.uSkyL.value.set(0, 0, 0);', 'M.uSkyL.value.copy(T.k);', 3, 'faint');
  await seen('3, 5  the sky it sends back: a wet street', 5, 0, -1144, 'T.k = M.uSkyL.value.clone(); M.uSkyL.value.set(0, 0, 0);', 'M.uSkyL.value.copy(T.k);');
  await seen('      all of its fine work together', 1, ...WINTER, 'T.k = M.uMatter.value.x; M.uMatter.value.x = 0;', 'M.uMatter.value.x = T.k;', 3, 'faint');
  await seen('4     the shade in its corners', 1, ...WINTER, 'P.on.ao = false;', 'P.on.ao = true;', 6);
  await seen('6     soft shadows on it', 0.05, 0, -1380, "T.off = T.nail(M.uPenumbra.value, 'w', 0);", 'T.off();', 3, 'faint');
  await seen('7     the town standing in the wet street', 1, 0, -1144, "T.off = T.nail(M.uMirrorOn, 'value', 0);", 'T.off();');
  await seen('8     the light that goes into the snow', 1, 0, -1380, 'G.x = 0;', 'G.x = 1;', 3, 'faint');
  await seen('9     flakes', 0.3, ...WINTER, "T.named('weather').material.visible = false;", "T.named('weather').material.visible = true;", 3, 'faint');
  await seen('9     rain', 0.3, 0, -1048, "T.named('weather').material.visible = false;", "T.named('weather').material.visible = true;", 3, 'faint');
  await seen('10    lit air in the thaw', 3, 0, -1624, 'P.on.air = false;', 'P.on.air = true;');
  await seen('11    the film it is printed on', 20, ...WINTER, 'P.on.grade = false;', 'P.on.grade = true;');
  await seen('13    the small picture made large, and not just stretched', 2, ...WINTER, 'P.on.stretch = true;', 'P.on.stretch = false;');
  const still = await page.evaluate(({ x, z }) => {
    const T = window.__T, E = window.__EMEEM__; T.stand(x, z); const m = T.named('weather').material; m.visible = false;
    for (let i = 0; i < 10; i++) E.engine.render();
    let worst = 0, a = T.shot();
    for (let k = 0; k < 6; k++) { const b = T.shot(); let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i + 1] - b[i + 1]) > 16) n++; worst = Math.max(worst, n / a.length * 400); a = b; }
    m.visible = true; return worst;
  }, { x: WINTER[0], z: WINTER[1] });
  ok('12    with the clock held, snow, twigs and needles do not shimmer', still < 0.6, `at most ${still.toFixed(2)}% of the picture from one frame to the next`);
  await seen('      crystals', 0.01, 0, -1380, 'G.y = 0;', 'G.y = 1;', 3, 'faint');
  const veil = await page.evaluate(({ x, z }) => {
    const T = window.__T, M = window.__EMEEM__.engine.matter; T.stand(x, z); const G = T.snow().userData.snow.value; let most = 0;
    for (let i = 0; i < 6; i++) { for (let k = 0; k < 20; k++) { T.him(); T.step(); } most = Math.max(most, T.without(() => { G.z = 0; }, () => { G.z = 1; }, 4) - T.without(() => {}, () => {}, 4)); }
    return { most, wind: M.uWind.value.z };
  }, { x: WINTER[0], z: WINTER[1] });
  ok('      a breath of blown snow along the ground', veil.most > 0.3, `up to ${veil.most.toFixed(2)}% of the picture more than with nothing taken away`);
}

/* ------------------------------------------------------ nothing crosses the ground */
if (part('light')) {
  console.log('\n== nothing crosses the ground as a light ==');
  // What grows is hidden too: it sways in the wind, and what is behind it shows. Leaves and stones stay.
  for (const [name, x, z] of [['deep winter', ...WINTER], ['first snow', 4, -952], ['the frozen shore', 23, -1380], ['a snowy street at dusk', 0, -1528], ['the storm', 6, -1048]]) {
    const r = await page.evaluate(({ x, z }) => {
      const T = window.__T, E = window.__EMEEM__, S = E.state; T.stand(x, z); T.shot();
      // (A falling leaf is darker than snow: where one has lain for a while, the snow would seem to light up as it goes.)
      const hide = ['weather', 'motes', 'puffs', 'emeems', 'pickups', 'boats', 'friends', 'cars', 'leaves falling', 'leaves shade'].map(T.named).filter(Boolean);
      E.engine.scene.traverse((q) => { if (q.isMesh && /^(bush|grass|marram|fern|rosette|celandine|alpine|sprigs)/.test(q.name)) hide.push({ traverse: (f) => f(q) }); });
      for (const o of hide) if (o.material && !Array.isArray(o.material)) o.material.visible = false; else o.traverse((q) => { if (q.isMesh || q.isSprite) { q.userData.was = q.layers.mask; q.layers.mask = 0; } });
      const C = E.engine.matter.uMatter.value, W = T.w, H = T.h, y1 = Math.floor(H * 0.42), n = 14;
      // A cloud's shadow may pass over: that is shade, and slow. For this the sky is clear.
      const all = []; const at = S.player.pos.clone();
      for (let k = 0; k < n; k++) {
        for (let i = 0; i < 6; i++) { S.player.pos.copy(at); S.player.vel.set(0, 0, 0); T.him(); T.step(1 / 30); C.y = 0; }
        T.step(1 / 30, true); C.y = 0; const px = T.shot(), g = new Uint8Array(W * y1);
        for (let i = 0; i < g.length; i++) g[i] = px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11;
        all.push(g);
      }
      for (const o of hide) if (o.material && !Array.isArray(o.material)) o.material.visible = true; else o.traverse((q) => { if (q.userData.was !== undefined) q.layers.mask = q.userData.was; });
      // Brighter for a moment than it mostly is, in patches the size of a hand or more.
      const B = 8, bw = Math.floor(W / B), bh = Math.floor(y1 / B); let worst = 0, spots = 0; const list = [];
      const v = new Float32Array(n);
      for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
        if (bx * B > W * 0.38 && bx * B < W * 0.62 && by * B > H * 0.1) continue;      // the hand, and his shadow
        for (let k = 0; k < n; k++) { let s = 0; for (let y = 0; y < B; y++) for (let x2 = 0; x2 < B; x2++) s += all[k][(by * B + y) * W + bx * B + x2]; v[k] = s / (B * B); }
        const sorted = Array.from(v).sort((a, b) => a - b), up = sorted[n - 1] - sorted[n >> 1];
        if (up > worst) worst = up; if (up > 7) { spots++; list.push([bx * B, H - by * B - B, Math.round(up), Array.from(v, (q) => Math.round(q)).join(' ')]); }
      }
      return { worst, spots, blocks: bw * bh, list: list.sort((a, b) => b[2] - a[2]).slice(0, 12) };
    }, { x, z });
    if (r.spots && SAVE) { await page.screenshot({ path: `${SAVE}/${name.replace(/ /g, '-')}.png`, timeout: 120000 }); for (const l of r.list) console.log('        ', l.join(' | ')); }
    ok(`${name}: no patch of ground lights up and goes dark again`, r.spots <= r.blocks * 0.002, `brightest moment ${r.worst.toFixed(1)} of 255 above the usual, ${r.spots} of ${r.blocks} patches over 7`);
  }
  const only = await page.evaluate(({ x, z }) => {
    const T = window.__T; T.stand(x, z); const G = T.snow().userData.snow.value, up = [];
    for (let i = 0; i < 5; i++) { for (let k = 0; k < 25; k++) { T.him(); T.step(); } for (let k = 0; k < 3; k++) T.shot(); const a = T.shot(); for (let k = 0; k < 3; k++) T.shot(); const c = T.shot(); G.z = 0; for (let k = 0; k < 3; k++) T.shot(); const b = T.shot(); G.z = 1; let n = 0, idle = 0; for (let j = 0; j < a.length * 0.42; j += 4) { if (a[j + 1] - b[j + 1] > 6) n++; if (a[j + 1] - c[j + 1] > 6) idle++; } up.push((n - idle) / a.length * 400); }
    return Math.max(...up);
  }, { x: WINTER[0], z: WINTER[1] });
  ok('blown snow never makes the ground brighter than it is without', only < 0.05, `${only.toFixed(3)}% of the picture, past what it flickers anyway`);
}

/* --------------------------------------------------------------- it glides */
if (part('glide')) {
  console.log('\n== nothing in the picture jumps ==');
  const r = await page.evaluate(() => {
    const T = window.__T, E = window.__EMEEM__, S = E.state; const out = [];
    // The world is left standing where it is, and only the light walks on: what changes
    // from one metre to the next is the weather's doing and nothing else's.
    for (const [x, from] of [[0, -832], [0, -976], [0, -1072], [0, -1168], [0, -1264], [23, -1350], [0, -1492], [0, -1588], [0, -1780], [0, -1872], [0, -2150], [0, -2250]]) {
      T.stand(x, from); const Lk = E.engine; let prev = null, worst = 0, where = 0;
      const wm = T.named('weather').material; wm.visible = false;
      for (let k = 0; k <= 10; k++) {
        Lk.setDread(0, x, from - k * 2); for (let i = 0; i < 2; i++) Lk.render();
        const px = T.shot(), m = []; const X = 12, Y = 6, s = new Float64Array(X * Y * 3), c = new Float64Array(X * Y);
        for (let y = 0; y < T.h; y += 3) for (let q = 0; q < T.w; q += 3) { const b = Math.floor(y / T.h * Y) * X + Math.floor(q / T.w * X), i = (y * T.w + q) * 4; s[b * 3] += px[i]; s[b * 3 + 1] += px[i + 1]; s[b * 3 + 2] += px[i + 2]; c[b]++; }
        for (let b = 0; b < c.length; b++) m.push(s[b * 3] / c[b], s[b * 3 + 1] / c[b], s[b * 3 + 2] / c[b]);
        if (prev) for (let b = 0; b < m.length; b++) { const d = Math.abs(m[b] - prev[b]) / 2; if (d > worst) { worst = d; where = from - k * 2; } }
        prev = m;
      }
      wm.visible = true; out.push({ from, worst, where });
    }
    return out;
  });
  const top = r.reduce((a, b) => (b.worst > a.worst ? b : a));
  ok('a metre further on no part of the picture is another colour', top.worst < 3, `at most ${top.worst.toFixed(1)} of 255 a metre, at ${top.where}; ${r.map((v) => `${-v.from}: ${v.worst.toFixed(1)}`).join(', ')}`);
}

/* ------------------------------------------------------------------ the prints */
if (part('prints')) {
  console.log('\n== prints in the snow ==');
  const t = await page.evaluate(({ x, z }) => {
    const E = window.__EMEEM__, T = window.__T, S = E.state, tr = E.world.litter.tracks, u = tr.mesh.material.uniforms; const out = {};
    const a = () => tr.mesh.geometry.attributes.iA.data.array;
    const fresh = () => { let n = 0; const d = a(); for (let i = 0; i < d.length; i += 12) if (d[i + 6] > 0.05 && (u.uNow.value - d[i + 4]) / d[i + 7] < 0.45) n++; return n; };
    T.stand(x, z); S.player.vel.set(0, 0, 0);
    for (let i = 0; i < 50; i++) { S.player.pos.z -= 0.2; S.player.pos.y = E.world.sampleGroundY(S.player.pos.x, S.player.pos.z); T.him(); T.step(); }
    out.made = fresh();
    // Back to where they can be seen: they lie in front of you now.
    for (let i = 0; i < 40; i++) { S.player.pos.z += 0.25; S.player.pos.x += 0.02; T.him(); T.step(); }
    T.step(1 / 30, true);
    out.seen = T.without(() => { tr.mesh.visible = false; }, () => { tr.mesh.visible = true; }, 30); out.idle = T.without(() => {}, () => {}, 30);
    const n = fresh(); const at = S.player.pos.clone();
    for (let i = 0; i < 25 * 20; i++) { S.player.pos.copy(at); T.him(); T.step(1 / 20); }
    out.later = fresh() / n; out.tint = 0;
    return out;
  }, { x: WINTER[0], z: WINTER[1] });
  ok('the hand leaves prints in the snow, and you see them', t.made >= 10 && t.seen - t.idle > 0.05 && t.seen > t.idle * 1.5, `${t.made} prints, ${t.seen}% of the picture, ${t.idle}% with nothing taken away`);
  ok('and they are as deep half a minute later', t.later > 0.8, `${(t.later * 100).toFixed(0)}% of them`);
}

/* -------------------------------------------------------- a level is a level */
if (part('levels')) {
  console.log('\n== a level has its own sky, and endless gets the road back ==');
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, T = window.__T, out = {};
    E.campaign.start('peaks-4'); for (let i = 0; i < 4; i++) { T.him(); T.step(); } out.level = [S.env.weather, S.env.time, E.engine.look.snow, E.engine.look.flakes, E.engine.look.skyA];
    E.bus.emit('start'); for (let i = 0; i < 4; i++) { T.him(); T.step(); } out.endless = [S.env.weather, S.env.time, E.engine.look.flakes, S.spawn.x, S.spawn.z];
    // However the run before it left the sky, and whichever kind of run that was.
    S.env.weather = 'clear'; S.env.time = 'night'; E.bus.emit('start'); T.him(); T.step(); out.after = [S.env.weather, S.env.time];
    return out;
  });
  ok('the snow level snows', r.level[0] === 'snow' && r.level[2] === 1 && r.level[3] === 1 && r.level[4] === 'mountain', JSON.stringify(r.level));
  ok('and endless after it starts at home on a fine day, with the road ahead', r.endless[0] === 'seasons' && r.endless[2] === 0 && r.endless[4] === 0, JSON.stringify(r.endless));
  ok('      and has its own weather whatever was there before', r.after[0] === 'seasons' && r.after[1] === 'day', JSON.stringify(r.after));
}

/* ---------------------------------------------------------------------- the cost */
if (part('cost')) {
  console.log('\n== what it costs ==');
  const P = [['first snow', 0, -952], ['storm', 6, -1040], ['wet city', 0, -1144], ['winter wood', 0, -1240], ['deep winter', ...WINTER], ['frozen shore', 23, -1376], ['snowy city', 0, -1528], ['thaw', 0, -1624], ['night city', 0, -1912]];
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
  const units = await page.evaluate(() => {
    const R = window.__EMEEM__.engine.renderer, gl = R.getContext(); let most = 0, who = '', bad = 0;
    const S = [gl.SAMPLER_2D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_ARRAY, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_3D];
    for (const p of R.info.programs) {
      if (!gl.getProgramParameter(p.program, gl.LINK_STATUS)) bad++;
      let n = 0; const c = gl.getProgramParameter(p.program, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < c; i++) { const u = gl.getActiveUniform(p.program, i); if (S.includes(u.type)) n += u.size; }
      if (n > most) { most = n; who = p.name || p.type; }
    }
    return { most, who, bad, programs: R.info.programs.length };
  });
  ok('every shader is a good one, and none reads more than sixteen pictures', units.bad === 0 && units.most <= 16, `${units.most} in ${units.who}, ${units.programs} shaders`);
}
if (page) await page.close();

/* --------------------------------------------------------------- the address */
if (part('start')) {
  console.log('\n== the address ==');
  for (const [word, lo, hi] of [['ice', -1372, -1330], ['snow', -904, -820]]) {
    const p = await open(1, { search: `&start=${word}` });
    const r = await p.evaluate(() => { const E = window.__EMEEM__, S = E.state, T = window.__T, was = S.spawn.z; E.bus.emit('start'); for (let i = 0; i < 3; i++) { T.him(); T.step(1 / 30, true); } const a = [S.spawn.x, S.spawn.z, S.player.pos.z, S.env.weather, S.mode, S.phase, E.engine.look.snow]; E.bus.emit('restart'); T.him(); T.step(); return { was, a, again: S.player.pos.z, text: document.body.innerText.toLowerCase().includes('start=') }; });
    ok(`?start=${word} starts there, and nowhere else is anything changed`, r.was === 0 && r.a[1] < hi && r.a[1] > lo && Math.abs(r.a[2] - r.a[1]) < 2 && r.a[3] === 'seasons' && r.a[4] === 'endless' && r.a[5] === 'playing' && Math.abs(r.again - r.a[1]) < 2 && !r.text, JSON.stringify(r));
    await p.close();
  }
}

/* ------------------------------------------------------------------- the poor */
if (part('poor')) {
  console.log('\n== a small phone, and lost pictures ==');
  const p = await open(0, { block: /sky\/grey_(front|pano)/ });
  const v = await p.evaluate(() => { const E = window.__EMEEM__, T = window.__T, out = []; for (const z of [-952, -1048, -1336, -1912]) { T.stand(0, z); const px = T.shot(); let s = 0; for (let i = 0; i < px.length; i += 4) s += px[i + 1]; out.push(Math.round(s / px.length * 4)); } return { out, phase: E.state.phase, flakes: T.named('weather').geometry.instanceCount }; });
  ok('without the storm sky, on the smallest setting, there is a picture everywhere', v.phase === 'playing' && v.out.every((m) => m > 12), JSON.stringify(v));
  ok('and no more flakes than it ever drew', v.flakes <= 1100, `${v.flakes}`);
  await p.close();
}

ok('no errors in the console', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED\n - ${fails.join('\n - ')}\n` : '\nall passed\n');
process.exit(fails.length ? 1 : 0);
