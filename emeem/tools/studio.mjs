/**
 * EMEEM - the studio level, verified: the fifth row of the quality table, for a
 * computer with one of Apple's big chips. And the other half of the bargain: that
 * nobody else's picture has changed by it.
 *
 * As in lens.mjs the page's frame loop is held and handed its clock by this file.
 * There is no graphics chip here, so this says whether the picture is right and
 * what it costs to draw, and never how fast it is.
 *
 * Usage: node tools/studio.mjs [--url http://127.0.0.1:4199/] [parts]
 *   --brake            the governor, against made-up computers. Needs no browser
 *   --level            who gets it, what it is made of, the badge, the two keys
 *   --shadow           how far the shadows reach, and that nothing falls out of a list
 *   --secret           no house is drawn before the falls
 *   --cost             calls and triangles of the six views
 *   --phones           everybody else: every shader, every download and a picture,
 *                      against the same from an older build. Give one of
 *       --base URL       that build, served somewhere, or
 *       --list FILE      what --make wrote about it
 *   --make FILE        write that list about the build at --url
 *   --only phone0,pc3  with --phones and --make: just these devices
 *   --pictures DIR     the six views at levels 3 and 4, and side by side
 *       [--views forest,beach] [--size 1280x720] [--levels 3,4]
 * Without parts: brake, level, shadow, secret, cost.
 */
import { chromium } from 'playwright';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { STUDIO, TIERS, budgetSteps, createGovernor, grade, isStudio } from '../src/engine/quality.js';

const arg = (n) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : ''; };
const has = (n) => process.argv.includes(n);
const URL_ = arg('--url') || 'http://127.0.0.1:4199/';
const PARTS = ['--brake', '--level', '--shadow', '--secret', '--cost', '--phones', '--make', '--pictures'];
const all = !PARTS.some(has);
const part = (n) => has(n) || (all && PARTS.indexOf(n) < 5);
const PINNED = '/opt/pw-browsers/chromium';
const fails = [];
const ok = (label, cond, detail = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? ' -- ' + detail : ''}`);
  if (!cond) fails.push(label + (detail ? ': ' + detail : ''));
};
const done = () => { console.log(fails.length ? `\n${fails.length} FAILED\n - ${fails.join('\n - ')}\n` : '\nall passed\n'); process.exit(fails.length ? 1 : 0); };

/* --------------------------------------------------------------- the brake */
if (part('--brake')) {
  console.log('\n== the brake ==');
  /** Screens, as the page sees them: its own dots, and real ones to each. */
  const SCREENS = { '5K': [2560, 1440, 2], '4K': [1920, 1080, 2], '1440p': [2560, 1440, 1], 'a small window': [1100, 700, 2] };
  /** Plays a made-up computer to the governor. `ms(pixels drawn, level, step)` is how long a frame is. */
  function computer(size, ms, { frames = 9000, resize = null } = {}) {
    let [w, h, dpr] = SCREENS[size];
    let level = STUDIO, step = 0;
    const said = [], drew = [];
    const shown = () => { const k = Math.min(dpr, TIERS[level].up.dpr); return [Math.round(w * k), Math.round(h * k)]; };
    const steps = () => { const [a, b] = shown(); return budgetSteps(TIERS[level].up, a * b); };
    const px = () => { const [a, b] = shown(), k = steps()[step]; return Math.round(a * k) * Math.round(b * k); };
    const g = createGovernor({ level: STUDIO, pinned: false }, (l) => { level = l; step = 0; said.push('level ' + l); },
      { count: () => steps().length, set: (i) => { step = i; said.push('step ' + (i + 1)); }, across: (i) => shown()[0] * steps()[i] });
    drew.push([level, px()]);
    for (let i = 0; i < frames; i++) {
      if (resize && i === resize.at) [w, h, dpr] = resize.to;
      const l = level, s = step;
      g.sample(ms(px(), level, step, i));
      if (l !== level || s !== step) drew.push([level, px(), !resize || i < resize.at ? 0 : 1]);
    }
    return { level, step, said, drew, ms: ms(px(), level, step, 0), px: px() };
  }
  const MP = 1e6;
  // What a screen of sixty a second makes of it: the next turn, or the one after.
  const sixty = (ms) => Math.max(1, Math.ceil(ms / 16.67 - 0.02)) * 16.67;
  for (const s of Object.keys(SCREENS)) {
    const [w, h, d] = SCREENS[s], all_ = w * h * d * d, k = budgetSteps(TIERS[STUDIO].up, all_);
    ok(`${s}: it starts at ${(all_ * k[0] ** 2 / MP).toFixed(1)} of ${(all_ / MP).toFixed(1)} million pixels, and may go to ${(all_ * k[3] ** 2 / MP).toFixed(1)}`, all_ * k[0] ** 2 <= 7.51 * MP && k[0] <= 1);
  }
  for (const s of Object.keys(SCREENS)) ok(`${s}: a computer that keeps up is left alone`, computer(s, () => 16.7).said.length === 0);
  ok('A screen that runs at fifty is at rest too', computer('5K', (p, l, t, i) => 20 + ((i * 7) % 5 - 2) * 0.3).said.length === 0);
  for (const s of ['5K', '4K', '1440p']) {
    // Just too slow: even thirtieths of a second, and one step is all it takes.
    const start = computer(s, () => 1, { frames: 0 }).px;
    const r = computer(s, (p) => sixty(18 * p / start));
    ok(`${s}: an even 33 ms that one step cures costs exactly one step`, r.said.join() === 'step 2' && r.ms < 17, r.said.join(', '));
    const slow = computer(s, (p, l, t, i) => (5 + 40 * (p / start) * [0.35, 0.5, 0.62, 0.8, 1][l]) * (0.94 + 0.12 * ((i * 37) % 11) / 10), { frames: 30000 });
    ok(`${s}: 45 ms comes to rest under 21`, slow.ms < 21.5, `${slow.ms.toFixed(1)} ms at ${TIERS[slow.level].name} step ${slow.step + 1}, by ${slow.said.join(', ')}`);
    const locked = computer(s, () => 33.4);
    ok(`${s}: a screen that runs at thirty gets its picture back`, locked.level === STUDIO && locked.step === 0, locked.said.join(', '));
    for (const resize of [null, { at: 900, to: [1100, 700, 2] }, { at: 900, to: [2560, 1440, 2] }]) {
      const r2 = computer(s, (p, l, t, i) => 70 + (i % 7) * 4, { resize, frames: 30000 });
      const up = r2.drew.filter((v, i) => i && v[2] === r2.drew[i - 1][2] && v[1] > r2.drew[i - 1][1] * 1.03);
      ok(`${s}${resize ? `, its window made ${resize.to[0]} wide half way` : ''}: every stage draws no more than the one before`, !up.length && r2.level === 0, r2.drew.map((v) => `${v[0]}:${(v[1] / MP).toFixed(1)}`).join(' '));
    }
  }
}
if (!PARTS.slice(1).some(has) && !all) done();

/* ------------------------------------------------------------------ the game */
const browser = await chromium.launch({
  ...(existsSync(PINNED) ? { executablePath: PINNED } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'],
});
const errors = [];
const DEVICES = {
  phone: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true },
  pc: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 },
};
async function open(query, device = 'pc', { size = null, url = URL_, chip = '', light = false } = {}) {
  const ctx = await browser.newContext({ ...DEVICES[device], ...(size ? { viewport: { width: size[0], height: size[1] } } : {}), acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || (/GL_INVALID|THREE\.WebGL/i.test(t) && !/KHR_parallel/.test(t))) errors.push(t.slice(0, 300)); });
  const files = [];
  page.on('request', (r) => { const u = r.url(); if (/\/assets\//.test(u) && !/\/assets\/index-[^/]*\.(js|css)$/.test(u)) files.push(u.slice(u.indexOf('/assets/') + 8)); });
  await page.addInitScript(({ chip, light }) => {
    // Files arrive in any order, and dice are thrown while they do. So until the game is
    // held every line of it that throws has dice of its own, and it does not matter who
    // was first. All begin with the same throw: in another build the lines lie elsewhere.
    let s = 12345, early = true;
    const roll = (v) => (v * 1664525 + 1013904223) >>> 0, own = new Map();
    Math.random = () => {
      if (!early) { s = roll(s); return s / 4294967296; }
      const line = new Error().stack.split('\n')[2], v = roll(own.get(line) ?? 12345);
      own.set(line, v); return v / 4294967296;
    };
    window.__dice = () => { early = false; s = 777; };
    let q = [];
    window.__held = null;
    window.requestAnimationFrame = (f) => { q.push(f); window.__held = (t) => { const r = q; q = []; for (const g of r) g(t); }; return 0; };
    const P = WebGL2RenderingContext.prototype, source = P.shaderSource, ask = P.getParameter;
    window.__src = [];
    P.shaderSource = function (o, text) { window.__src.push(text); return source.call(this, o, text); };
    if (chip) P.getParameter = function (n) { return n === 37446 || n === this.RENDERER ? chip : ask.call(this, n); };
    // For looking at the badge only: nothing is drawn, so nobody waits for it.
    if (light) { P.drawElements = P.drawArrays = P.drawElementsInstanced = P.drawArraysInstanced = () => {}; }
  }, { chip: chip === 'none' ? ' ' : chip, light });
  await page.goto(`${url}${url.includes('?') ? '&' : '?'}${query}`, { waitUntil: 'load', timeout: 100000 });
  await page.waitForFunction(() => !!window.__EMEEM__ && !!window.__held, null, { timeout: 280000, polling: 100 });
  await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, THREE = E.ctx.THREE, R = E.engine.renderer, gl = R.getContext(), draw = E.engine.render;
    let now = performance.now() + 1e5;
    const T = window.__T = {
      draw, hold: null,
      step(dt = 1 / 30, drawn = false) { E.engine.render = drawn ? draw : () => {}; now += dt * 1000; window.__held(now); E.engine.render = draw; },
      him() { const p = S.player.pos, h = T.hold || [0, 45]; S.monster.pos.set(p.x + h[0], S.monster.pos.y, p.z + h[1]); S.monster.vel.set(0, 0, 0); },
      stand(x, z, { weather = 'clear', time = 'day', steps = 45, drawn = 2, him = null } = {}) {
        window.__dice(); T.hold = him;
        S.spawn.x = x; S.spawn.z = z; S.env.weather = weather; S.env.time = time; E.startRun(); S.spawn.x = S.spawn.z = 0;
        for (let i = 0; i < steps; i++) { T.him(); T.step(); }
        for (let i = 0; i < drawn; i++) { T.him(); T.step(1 / 30, true); }
      },
      /** The scene on its own, without the lens, as bytes. */
      shot() {
        const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4);
        R.setRenderTarget(null); R.render(E.engine.scene, E.engine.camera); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); return { px, w, h };
      },
      /** What is on the screen. Only in the same breath as a frame that was drawn. */
      screen() { const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); return { px, w, h }; },
      /** How far away each pixel of the last frame is, in metres. */
      far() {
        const post = E.engine.lens.post, t = post.targets.whole[1], n = t.width * t.height * 4, a = new Uint16Array(n), b = new Uint16Array(n);
        R.readRenderTargetPixels(post.targets.whole[0], 0, 0, t.width, t.height, a); R.readRenderTargetPixels(t, 0, 0, t.width, t.height, b);
        const z = new Float32Array(n / 4); for (let i = 0; i < z.length; i++) z[i] = THREE.DataUtils.fromHalfFloat(b[i * 4 + 3]);
        return { z, w: t.width, h: t.height };
      },
      async digest(x) { const d = await crypto.subtle.digest('SHA-1', typeof x === 'string' ? new TextEncoder().encode(x) : x); return [...new Uint8Array(d)].map((v) => v.toString(16).padStart(2, '0')).join('').slice(0, 20); },
    };
  });
  page.files = files;
  page.shut = () => ctx.close();
  return page;
}

/** The plan's six views, always the same, always from the game's own camera. */
const VIEWS = {
  forest: [0, 0, {}],
  mountain: [-22, -165, {}],
  lake: [4, -268, {}],
  city: [6, -345, {}],
  rain: [6, -420, { weather: 'rain', time: 'dusk' }],
  beach: [6, -640, { him: [1.2, 5.5] }],
};

/* ------------------------------------------------ everybody else's picture */
async function portrait(name, url) {
  const device = name.replace(/\d/, ''), q = +name.slice(-1);
  const page = await open(`q=${q}`, device, { url });
  // Some files come after the game has begun, or when a place is first seen, and nothing
  // waits for them: on a busy machine one picture was taken with and the other without.
  // So every place is seen once and the files are waited for, and then the pictures are
  // taken in one breath. Any waiting between them lets something in.
  const places = [VIEWS.forest, VIEWS.lake, VIEWS.rain];
  await page.evaluate((places) => { for (const [x, z, o] of places) window.__T.stand(x, z, { ...o, steps: 20, drawn: 2 }); }, places);
  await page.waitForLoadState('networkidle', { timeout: 90000 }).catch(() => {});
  const r = await page.evaluate(async (places) => {
    const { hazards, pickups } = window.__EMEEM__.ctx; await Promise.all([hazards && hazards.ready, pickups && pickups.ready]);
    const T = window.__T, seen = [], shots = [];
    for (const [x, z, o] of places) { T.stand(x, z, { ...o, steps: 20, drawn: 2 }); shots.push(T.screen().px); }
    for (const px of shots) seen.push(await T.digest(px));
    const shaders = {};
    for (const text of window.__src) { const m = /SHADER_NAME (\S+)/.exec(text); const k = `${await T.digest(text)} ${text.includes('gl_Position') ? 'v' : 'f'} ${m ? m[1] : ''}`; shaders[k] = 1; }
    return { seen, shaders: Object.keys(shaders).sort() };
  }, places);
  const files = [...new Set(page.files)].sort();
  await page.shut();
  return { ...r, files };
}
if (has('--phones') || has('--make')) {
  const names = (arg('--only') || 'phone0,phone1,phone2,phone3,pc3').split(',');
  const list = arg('--list') || arg('--make');
  const known = list && existsSync(list) ? JSON.parse(readFileSync(list, 'utf8')) : {};
  if (!has('--make')) console.log('\n== everybody else ==');
  // One and the same build has more than one picture of the town, and two shaders more or
  // less: it depends on which of its files came first. So one load says little. Whatever
  // this build shows, in any of its loads, has to be something the other one shows too;
  // where it is not at first, the other one is loaded again, and then this one as well.
  const one = { shaders: (v) => v.shaders.join(), files: (v) => v.files.join(), seen: (v) => v.seen.join() };
  const lost = (mine, base, k) => mine.filter((m) => !base.some((b) => one[k](b) === one[k](m)));
  for (const n of names) {
    const mine = [await portrait(n, URL_)];
    if (has('--make')) { known[n] = [...(known[n] || []), mine[0]]; writeFileSync(list, JSON.stringify(known, null, 1)); console.log(`  ${n}: ${mine[0].shaders.length} shaders, ${mine[0].files.length} files`); continue; }
    const base = arg('--base') ? [await portrait(n, arg('--base'))] : [known[n] || []].flat();
    if (!base.length) { ok(`${n}: there is something to compare with`, false); continue; }
    const apart = () => Object.keys(one).some((k) => lost(mine, base, k).length);
    for (let i = 0; i < 8 && arg('--base') && apart(); i++) base.push(await portrait(n, arg('--base')));
    if (base.length > 1 && arg('--base')) mine.push(await portrait(n, URL_));
    for (let i = 0; i < 4 && arg('--base') && apart(); i++) base.push(await portrait(n, arg('--base')));
    const kinds = (a, f) => [...new Set(a.map(f))].join(' or '), loads = `${mine.length} and ${base.length} loads`;
    const not = (k) => { const b = base.flatMap((v) => v[k]), l = [...new Set(mine.flatMap((v) => v[k]).filter((v) => !b.includes(v)))]; return l.length ? `, never there before: ${l.slice(0, 6).join(', ')}` : ''; };
    ok(`${n}: the text of every shader is what it was`, !lost(mine, base, 'shaders').length && mine[0].shaders.length > 40, `${kinds(mine, (v) => v.shaders.length)} now, ${kinds(base, (v) => v.shaders.length)} then, ${loads}${not('shaders')}`);
    ok(`${n}: and so is the list of downloads`, !lost(mine, base, 'files').length && mine[0].files.length > 40, `${kinds(mine, (v) => v.files.length)} now, ${kinds(base, (v) => v.files.length)} then${not('files')}`);
    const short = (v) => v.seen.map((t) => t.slice(0, 6)).join('/');
    ok(`${n}: the pictures are the same to the last bit`, !lost(mine, base, 'seen').length, `${kinds(mine, short)} now, ${kinds(base, short)} then`);
  }
}

/* ------------------------------------------------------------ who gets it */
const M1 = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Max, Unspecified Version)';
if (part('--level')) {
  console.log('\n== who gets it ==');
  for (const [name, yes] of [[M1, true], [M1.replace('M1 Max', 'M3 Ultra'), true], [M1.replace('M1 Max', 'M4 Max'), true], [M1.replace('M1 Max', 'M2'), false], [M1.replace('M1 Max', 'M2 Pro'), false], ['Apple GPU', false], ['Apple M1, or similar', false], ['', false]]) ok(`${name || 'a chip without a name'}: ${yes ? 'studio' : 'not studio'}`, isStudio(name) === yes);
  const badge = () => ({ text: document.getElementById('tier').textContent, bars: document.querySelectorAll('#tier .bars i').length, on: document.querySelectorAll('#tier .bars i.on').length, level: window.__EMEEM__.engine.level, studio: window.__EMEEM__.engine.studio });
  // The lower half of the page is never drawn for these: it is the words that are looked at.
  for (const [what, device, query, chip, want] of [
    ['a Mac with an M1 Max', 'pc', 'x=1', M1, ['studio graphics', 5, 5, 3, true]],
    ['the same with a browser that says nothing', 'pc', 'x=1', 'none', null],
    ['a phone that asks for the fifth', 'phone', 'q=4', '', ['ultra graphics', 4, 4, 3, false]],
  ]) {
    const page = await open(query, device, { chip, light: true, size: device === 'pc' ? [640, 360] : null });
    const b = await page.evaluate(badge);
    // Where the chip is not named the cores decide, and this machine has few: which it gets is not the question.
    if (!want) ok(`${what}: not studio, and four bars as it always was`, !b.studio && b.bars === 4 && b.on === b.level + 1, JSON.stringify(b));
    else ok(`${what}: ${want[0]}, ${want[1]} bars`, b.text === want[0] && b.bars === want[1] && b.on === want[2] && b.level === want[3] && b.studio === want[4], JSON.stringify(b));
    await page.shut();
  }

  console.log('\n== what it is made of ==');
  const page = await open('q=4', 'pc', { size: [960, 540] });
  const b = await page.evaluate(badge);
  ok('?q=4 on any computer is studio, with five bars', b.text === 'studio graphics' && b.bars === 5 && b.on === 5 && b.studio, JSON.stringify(b));
  const r = await page.evaluate((v) => {
    const E = window.__EMEEM__, T = window.__T, e = E.engine; T.stand(...v);
    const near = []; E.ctx.world.group.traverse((o) => { if (o.isInstancedMesh || o.isMesh) near.push(o.name); });
    const sun = e.sun.shadow, L = E.world.litter.stats;
    return { level: e.level, studio: e.studio, map: sun.mapSize.x, wide: sun.camera.right * 2, soft: e.shade.works, small: e.shade.target.width, taps: e.matter.uMatter.value.toArray(), scale: e.lens.scale, things: L.things,
      fine: near.some((n) => /hi|best|fine/i.test(n)), motes: E.world.group.children.some((o) => o.geometry && o.geometry.instanceCount >= 270 && o.visible),
      aniso: E.ctx.assets.tex.groundD.anisotropy, max: E.ctx.renderer.capabilities.getMaxAnisotropy(), textures: (() => { const gl = E.ctx.renderer.getContext(); let most = 0, who = ''; for (const p of E.ctx.renderer.info.programs) { let n = 0; for (let i = 0; i < gl.getProgramParameter(p.program, gl.ACTIVE_UNIFORMS); i++) { const u = gl.getActiveUniform(p.program, i); if ([gl.SAMPLER_2D, gl.SAMPLER_CUBE, gl.SAMPLER_3D, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_2D_ARRAY, gl.SAMPLER_2D_ARRAY_SHADOW].includes(u.type)) n += u.size; } if (n > most) { most = n; who = p.name; } } return [most, who]; })() };
  }, VIEWS.forest);
  ok('a map four times as large over a box twice as wide, and the soft edges work on it', r.map === 4096 && r.wide === 96 && r.small === 512 && r.soft === true, JSON.stringify([r.map, r.wide, r.small, r.soft]));
  ok('the ground is filtered as far as the chip can', r.aniso === Math.min(16, r.max), `${r.aniso} of ${r.max}`);
  ok('grass and motes are there', r.things > 1000 && r.motes, `${r.things} things on the ground`);
  ok('no shader reads more than sixteen pictures', r.textures[0] <= 16, `${r.textures[0]} in ${r.textures[1]}`);
  const files = page.files.join(' ');
  ok('the finest people and the fine car are fetched', /car-hi\.bin/.test(files) && /people\//.test(files), page.files.filter((f) => /car|people/.test(f)).join(', ').slice(0, 300));
  // What studio has more of, switched off one thing at a time: if the picture does not change it is not there.
  const without = await page.evaluate(({ v, strewn }) => {
    const E = window.__EMEEM__, T = window.__T, L = E.world.litter, lens = E.engine.lens.spend;
    // Time stands still, so that it is the switch and not the wind. Eight frames, for the upscaler to settle.
    const look = () => { for (let i = 0; i < 8; i++) T.step(0, true); return { s: T.screen().px, n: L.stats.things }; };
    T.stand(v[0], v[1], { ...v[2], drawn: 1 });
    const apart = (a, b) => { let n = 0; for (let i = 0; i < a.s.length; i += 4) if (Math.abs(a.s[i] - b.s[i]) + Math.abs(a.s[i + 1] - b.s[i + 1]) + Math.abs(a.s[i + 2] - b.s[i + 2]) > 24) n++; return +(400 * n / a.s.length).toFixed(1); };
    look(); look();
    const all = look(), again = look(), out = { same: apart(all, again), things: all.n };
    lens.studio = false; out.lens = apart(all, look()); lens.studio = true;
    const on = E.engine.lens.post.on; on.rays = false; out.rays = apart(all, look()); on.rays = true;
    const M = E.ctx.meadow.group, where = M.parent; out.blades = E.ctx.meadow.stats.triangles; where.remove(M); out.meadow = apart(all, look()); where.add(M);
    const lit = E.engine.relit; E.engine.relight(null); out.light = apart(all, look()); E.engine.relight(lit);
    L.setDetail(3, 1); const thin = look(); out.strewn = apart(all, thin); out.then = thin.n; L.setDetail(3, strewn);
    return out;
  }, { v: VIEWS.forest, strewn: TIERS[STUDIO].strewn });
  // Not quite: in a picture this small a blade of grass is thinner than a dot, and the upscaler never makes up its mind about it.
  ok('the same moment twice is the same picture', without.same < 3, `${without.same}% of it differs`);
  ok('farther beams and full-size contact shade: switched off, it is another picture', without.lens > Math.max(3, without.same * 3), `${without.lens}% of it differs`);
  ok('more on the ground: likewise', without.strewn > 10 && without.things > without.then * 1.5, `${without.strewn}% of it differs, ${without.things} things instead of ${without.then}`);
  ok('every leaf has a shadow of its own: likewise', without.rays > Math.max(2, without.same * 3), `${without.rays}% of it differs`);
  ok('the meadow: likewise', without.meadow > 10 && without.blades > 1e5, `${without.meadow}% of it differs, ${without.blades} triangles`);
  ok('studio\'s own light: likewise', without.light > 20, `${without.light}% of it differs`);
  const street = await page.evaluate((v) => {
    const E = window.__EMEEM__, T = window.__T; T.stand(v[0], v[1], { ...v[2], drawn: 1 });
    const look = () => { for (let i = 0; i < 8; i++) T.step(0, true); return T.screen().px; }, town = E.engine.relit.places[3], wet = town.wet;
    look(); const a = look(); town.wet = 0; const b = look(); town.wet = wet; let n = 0;
    for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24) n++;
    return { off: +(400 * n / a.length).toFixed(1) };
  }, VIEWS.city);
  ok('the street shines: dried, it is another picture', street.off > 8, `${street.off}% of it differs`);
  await page.evaluate((v) => { window.__T.stand(...v); }, VIEWS.forest);
  // Stepping down in the middle of a run builds nothing: a hitch is what it is there to stop.
  const down = await page.evaluate((v) => {
    const E = window.__EMEEM__, T = window.__T, R = E.ctx.renderer, out = {}; const n = R.info.programs.length, s = window.__src.length;
    E.engine.setTier(3); E.world.setGrass(); E.world.refreshProps(); for (let i = 0; i < 3; i++) { T.him(); T.step(1 / 30, true); }
    const sun = E.engine.sun.shadow; out.map = sun.mapSize.x; out.wide = sun.camera.right * 2; out.soft = E.engine.matter.uPenumbra.value.w; out.scale = E.engine.lens.scale;
    out.shaders = window.__src.length - s; out.programs = R.info.programs.length - n; out.studio = E.engine.studio; out.things = E.world.litter.stats.things; out.meadow = E.ctx.meadow.group.visible; return out;
  }, VIEWS.forest);
  ok('stepping down to ultra goes back to the old box, soft edges and all, and builds no shader', down.map === 2048 && down.wide === 48 && down.soft === 1 && !down.studio && down.shaders === 0 && !down.meadow && down.things < r.things * 0.7, JSON.stringify(down));

  console.log('\n== the two keys ==');
  const meters = () => page.files.filter((f) => /meter-/.test(f)).length;
  ok('nothing of them is fetched until one is pressed', meters() === 0);
  await page.keyboard.press('KeyF');
  await page.waitForSelector('#meter', { timeout: 20000, state: 'attached' });
  const before = await page.evaluate(() => { const T = window.__T; window.__EMEEM__.engine.setTier(4); for (let i = 0; i < 120; i++) { T.him(); T.step(i === 20 ? 0.05 : 1 / 60); } return document.getElementById('meter').textContent; });
  ok('F shows a counter', /frames a second/.test(before) && /worst 50\.0/.test(before) && /1 late/.test(before) && /triangles/.test(before), before.replace(/\n/g, ' | '));
  await page.keyboard.down('Meta'); await page.keyboard.press('KeyF'); await page.keyboard.up('Meta');
  ok('and leaves the browser its own keys', await page.evaluate(() => !!document.getElementById('meter')));
  const saved = []; page.on('download', (d) => saved.push(d));
  await page.keyboard.press('KeyG');
  for (let i = 0; i < 100 && saved.length < 2; i++) await page.waitForTimeout(200);
  const png = saved.find((d) => /\.png$/.test(d.suggestedFilename())), txt = saved.find((d) => /\.txt$/.test(d.suggestedFilename()));
  const read = async (d) => { const all = []; if (d) for await (const b of await d.createReadStream()) all.push(b); return Buffer.concat(all); };
  const bytes = await read(png), words = (await read(txt)).toString('utf8');
  let drawn = null;
  if (bytes.length) { const { PNG } = (await import('pngjs')).default; try { const im = PNG.sync.read(bytes); let s = 0; for (let i = 0; i < im.data.length; i += 4) s += im.data[i + 1]; drawn = [im.width, im.height, Math.round(s / im.data.length * 4)]; } catch (e) { drawn = [String(e)]; } }
  ok('G saves the picture, and it is not empty', !!drawn && drawn[0] === 960 && drawn[2] > 20, `${png && png.suggestedFilename()} ${JSON.stringify(drawn)}`);
  ok('with its numbers beside it, and inside it', /forest, day, clear/.test(words) && /\?.*q=4/.test(words) && bytes.includes('forest, day, clear'), words.split('\n').slice(0, 11).join(' | '));
  await page.keyboard.press('KeyF');
  ok('F again and it is gone', await page.evaluate(() => !document.getElementById('meter')));
  // Full screen, or carried to another screen: the window is suddenly larger.
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(300);
  const grown = await page.evaluate(() => {
    const E = window.__EMEEM__, T = window.__T, P = E.engine.lens.post; for (let i = 0; i < 3; i++) { T.him(); T.step(1 / 60, true); }
    const s = T.screen(); let sum = 0; for (let i = 0; i < s.px.length; i += 4) sum += s.px[i + 1]; const k = E.engine.lens.scale;
    return { shown: [s.w, s.h], drawn: [P.width, P.height], want: [Math.round(s.w * k), Math.round(s.h * k)], bright: Math.round(sum / s.px.length * 4) };
  });
  ok('the window made larger: the picture is as large, drawn to match, and not black', grown.shown.join() === '1280,720' && Math.abs(grown.drawn[0] - grown.want[0]) < 3 && grown.bright > 20, JSON.stringify(grown));
  await page.shut();
}

/* ------------------------------------------------------------- the shadows */
if (part('--shadow')) {
  console.log('\n== how far the shadows reach ==');
  const BANDS = [0, 20, 37, 53, 65, 84, 100];
  const reach = {};
  for (const q of [3, 4]) {
    const page = await open(`q=${q}`, 'pc', { size: [640, 360] });
    for (const n of ['forest', 'mountain', 'beach']) {
      reach[n + q] = await page.evaluate(({ v, BANDS }) => {
        const T = window.__T, E = window.__EMEEM__, sun = E.engine.sun; T.stand(...v);
        const f = T.far(), a = T.shot(); sun.shadow.intensity = 0; const b = T.shot(); sun.shadow.intensity = 1;
        const out = BANDS.slice(1).map(() => [0, 0]);
        for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
          const z = f.z[Math.min(f.h - 1, Math.floor((y + 0.5) / a.h * f.h)) * f.w + Math.min(f.w - 1, Math.floor((x + 0.5) / a.w * f.w))], i = (y * a.w + x) * 4;
          for (let k = 0; k < out.length; k++) if (z >= BANDS[k] && z < BANDS[k + 1]) { out[k][0]++; if (Math.abs(a.px[i] - b.px[i]) + Math.abs(a.px[i + 1] - b.px[i + 1]) + Math.abs(a.px[i + 2] - b.px[i + 2]) > 6) out[k][1]++; }
        }
        return out.map(([all, dark]) => +(100 * dark / Math.max(1, all)).toFixed(1));
      }, { v: VIEWS[n], BANDS });
    }
    if (q === 4) {
      // Every crown that should be throwing one has to have found room in its list.
      const full = await page.evaluate(() => {
        const T = window.__T, E = window.__EMEEM__, most = {}, out = [], strewn = {};
        for (const [x, z] of [[0, 0], [0, -30], [-20, -60], [20, -90], [0, -120], [0, -150], [-22, -165], [10, -190], [-30, -215], [0, -235], [0, -420], [6, -345], [-20, -500], [6, -600], [6, -640], [-20, -690], [30, -760], [0, -850], [0, -940], [0, -1010]]) {
          T.stand(x, z, { steps: 2, drawn: 0 }); E.world.refreshProps();
          for (const [n, k] of Object.entries(E.world.props.kinds)) { if (/^(contact|pool)$/.test(n)) continue; const m = most[n] = most[n] || [0, k.near.cap, k.near.mesh.castShadow]; m[0] = Math.max(m[0], k.near.n); }
          for (const b of E.world.props.trees.batches) { const m = most[b.mesh.name || b.name] = most[b.mesh.name || b.name] || [0, b.cap, b.mesh.castShadow]; m[0] = Math.max(m[0], b.n); }
          for (const k of E.world.litter.kinds) k.lod.forEach((l, i) => { if (!l) return; const n = k.name + (i ? ' far' : ''), m = strewn[n] = strewn[n] || [0, l.cap]; if (l.n > m[0]) { m[0] = l.n; m[2] = `${x},${z}`; } });
        }
        for (const [n, m] of Object.entries(most)) if (m[0]) out.push([n, ...m]);
        return { out: out.sort((a, b) => b[1] / b[2] - a[1] / a[2]), strewn: Object.entries(strewn).map(([n, m]) => [n, ...m]).sort((a, b) => b[1] / b[2] - a[1] / a[2]) };
      });
      const { out: trees, strewn } = full;
      ok('no list of things near by is full, in twenty places', trees.every((m) => m[1] < m[2]), trees.slice(0, 8).map((m) => `${m[0]} ${m[1]}/${m[2]}`).join(', '));
      ok('and no list of what lies on the ground', strewn.every((m) => m[1] < m[2]), strewn.slice(0, 8).map((m) => `${m[0]} ${m[1]}/${m[2]} at ${m[3]}`).join(', '));
    }
    await page.shut();
  }
  for (const n of ['forest', 'mountain', 'beach']) {
    const [a, b] = [reach[n + 3], reach[n + 4]], say = (v) => v.map((x, i) => `${BANDS[i]}-${BANDS[i + 1]} m ${x}%`).join(', ');
    // Of what stands 53 to 84 m from the lens: how much of it is darker for having shadows. Haze hides most of it.
    ok(`${n}: shade from fifty to eighty metres, where there was next to none`, b[3] + b[4] > 0.4 && b[3] + b[4] > 5 * (a[3] + a[4]), `ultra ${say(a)}; studio ${say(b)}`);
    ok(`${n}: and no less of it close by`, b[1] > a[1] * 0.9, `${a[1]} then, ${b[1]} now`);
  }
}

/* -------------------------------------------------------------- the secret */
if (part('--secret')) {
  console.log('\n== the secret ==');
  const page = await open('q=4', 'pc', { size: [640, 360] });
  const r = await page.evaluate(() => {
    const T = window.__T, E = window.__EMEEM__, out = []; let beyond = 0;
    // Every piece of a house that is drawn, in the picture, in the shadow map or in a puddle (world/buildingBatch.js).
    const houses = () => { const m = E.world.props.buildings.mesh; return m.visible ? m.main.n + m.sun.n + m.pool.n : 0; };
    for (const [x, z] of [[0, -236], [-60, -250], [60, -262], [0, -280], [-40, -296], [40, -296], [0, -314], [-30, -309], [30, -315]]) {
      T.stand(x, z, { steps: 3, drawn: 1 }); E.world.refreshProps(); out.push([x, z, houses()]);
      // Nor one blade of grass on the far side of the edge.
      for (const m of E.ctx.meadow.group.children) for (let i = 0; i < m.geometry.instanceCount; i++) if (m.geometry.attributes.aWhere.array[i * 2 + 1] < -322) beyond++;
    }
    T.stand(6, -400, { steps: 3, drawn: 1 }); E.world.refreshProps();
    return { out, beyond, city: houses() };
  });
  ok('not one house is drawn, in the picture or in the shadow map, from nine places before the falls', r.out.every((v) => v[2] === 0), r.out.map((v) => v.join('/')).join(' '));
  ok('nor does any grass stand beyond the edge', r.beyond === 0, `${r.beyond} pieces`);
  ok('and in the city there are some, so the question means something', r.city > 5, `${r.city}`);
  await page.shut();
}

/* ------------------------------------------------------------------ the cost */
if (part('--cost')) {
  console.log('\n== what it draws ==');
  for (const q of [3, 4]) {
    const page = await open(`q=${q}`, 'pc');
    const r = await page.evaluate((V) => {
      const T = window.__T, E = window.__EMEEM__, g = E.engine.gpu;
      return Object.entries(V).map(([n, v]) => { T.stand(v[0], v[1], { ...v[2], drawn: 1 }); return [n, g.calls, g.triangles, E.engine.mirror.gpu.calls, E.engine.mirror.gpu.triangles]; });
    }, VIEWS);
    const line = r.map((v) => `${v[0]} ${v[1]}/${Math.round(v[2] / 1000)}k`).join(', ');
    if (q === 4) ok('studio stays under 700 calls and two million triangles', r.every((v) => v[1] < 700 && v[2] < 2e6), line);
    else ok('ultra stays under 600 and 1.2 million, as before', r.every((v) => v[1] < 600 && v[2] < 1.2e6), line);
    await page.shut();
    if (q !== 4) continue;
    // And all the way along, not only where the pictures are taken.
    const small = await open('q=4', 'pc', { size: [480, 270] });
    const way = await small.evaluate(() => {
      const T = window.__T, g = window.__EMEEM__.engine.gpu, out = [];
      for (let z = -30; z > -960; z -= 37.5) for (const x of [-24, 0, 12]) { T.stand(x, z, { steps: 6, drawn: 1 }); out.push([x, z, g.calls, g.triangles]); }
      return out.sort((a, b) => b[3] - a[3]);
    });
    const most = Math.max(...way.map((v) => v[2]));
    ok(`and from ${way.length} places along the way`, most < 700 && way[0][3] < 2e6, `at most ${most} calls; the heaviest are ${way.slice(0, 5).map((v) => `${v[0]},${v[1]}: ${Math.round(v[3] / 1000)}k`).join(', ')}`);
    await small.shut();
  }
}

/* -------------------------------------------------------------- the pictures */
if (has('--pictures')) {
  const dir = arg('--pictures');
  mkdirSync(dir, { recursive: true });
  const { PNG } = (await import('pngjs')).default;
  const size = (arg('--size') || '1280x720').split('x').map(Number), levels = (arg('--levels') || '3,4').split(',').map(Number);
  const names = (arg('--views') || Object.keys(VIEWS).join(',')).split(','), tag = size[0] === 1280 ? '' : `-${size[0]}`, frames = +(arg('--frames') || 10);
  const got = {};
  for (const q of levels) {
    const page = await open(`q=${q}`, 'pc', { size });
    for (const n of names) {
      const url = await page.evaluate(({ v, frames }) => { const T = window.__T, E = window.__EMEEM__; T.stand(v[0], v[1], { ...v[2], drawn: 0 }); for (let i = 0; i < frames; i++) { T.him(); T.step(1 / 60, true); } return [E.engine.renderer.domElement.toDataURL('image/png'), E.engine.gpu.calls, E.engine.gpu.triangles]; }, { v: VIEWS[n], frames });
      const b = Buffer.from(url[0].split(',')[1], 'base64'), file = join(dir, `${n}-q${q}${tag}.png`);
      writeFileSync(file, b); (got[n] = got[n] || {})[q] = b;
      console.log(`  ${file}  ${url[1]} calls, ${Math.round(url[2] / 1000)}k triangles`);
    }
    await page.shut();
  }
  if (levels.length === 2) for (const n of names) {
    const [a, b] = levels.map((q) => PNG.sync.read(got[n][q])), gap = 8, both = new PNG({ width: a.width * 2 + gap, height: a.height });
    both.data.fill(255); PNG.bitblt(a, both, 0, 0, a.width, a.height, 0, 0); PNG.bitblt(b, both, 0, 0, b.width, b.height, a.width + gap, 0);
    writeFileSync(join(dir, `${n}-side${tag}.png`), PNG.sync.write(both));
  }
}

ok('no errors in the console', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
done();
