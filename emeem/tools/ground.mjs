/**
 * EMEEM - the ground and what lies on it, verified in the real game.
 *
 * Whether moss looks like moss is for eyes. What can be counted is counted here:
 * that it is there and how much it costs, that nothing is strewn where it would
 * be in the way or give a secret away, that it is always the same twice, that
 * nothing appears or goes while it can be seen, and that prints stay where they
 * were made and fill in again.
 *
 * As in friends.mjs the frame loop is held and handed its clock by this file.
 *
 * Usage: node tools/ground.mjs [--url http://127.0.0.1:4199/] [--quick] [--only parts]
 *        parts: look,strewn,pop,tracks,cost,poor
 */
import { chromium } from 'playwright';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { carKeep, fallsLipZ, inFallsVoid, waterAt } from '../src/world/biome.js';

const arg = (n) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : ''; };
const URL_ = arg('--url') || 'http://127.0.0.1:4199/';
const ONLY = arg('--only') ? arg('--only').split(',') : null;
const part = (n) => !ONLY || ONLY.includes(n);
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
async function open(q, { width = 844, height = 390, touch = true, block = null } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (!block && (m.type() === 'error' || (/GL_INVALID|shader|THREE\.WebGL/i.test(t) && !/KHR_parallel/.test(t)))) errors.push(t.slice(0, 300)); });
  await page.addInitScript(() => {
    let q = [];
    window.__held = null;
    window.requestAnimationFrame = (f) => { q.push(f); window.__held = (t) => { const r = q; q = []; for (const g of r) g(t); }; return 0; };
  });
  if (block) await page.route(block, (r) => r.abort());
  await page.goto(`${URL_}${URL_.includes('?') ? '&' : '?'}q=${q}&post=0`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.__EMEEM__ && !!window.__held, null, { timeout: 120000, polling: 100 });
  await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, draw = E.engine.render, R = E.engine.renderer, gl = R.getContext();
    let now = performance.now() + 1e5;
    const T = window.__T = {
      L: E.world.litter, chase: false,
      step(dt = 1 / 30, drawn = false) { E.engine.render = drawn ? draw : () => {}; now += dt * 1000; window.__held(now); E.engine.render = draw; },
      him() { const p = S.player.pos; if (T.chase) S.monster.pos.set(p.x + 1.5, S.monster.pos.y, p.z - 9); else S.monster.pos.set(p.x, S.monster.pos.y, p.z + 45); S.monster.vel.set(0, 0, 0); },
      stand(x, z, weather = 'clear', time = 'day', steps = 45) {
        S.spawn.x = x; S.spawn.z = z; S.env.weather = weather; S.env.time = time; E.startRun(); S.spawn.x = S.spawn.z = 0;
        for (let i = 0; i < steps; i++) { T.him(); T.step(); }
        for (let i = 0; i < 2; i++) { T.him(); T.step(1 / 30, true); }
      },
      shot() {
        const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4);
        R.setRenderTarget(null); R.render(E.engine.scene, E.engine.camera); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); return px;
      },
      /** Share of the picture that is not the same without it, in hundredths. */
      without(off, on) {
        const a = T.shot(); off(); const b = T.shot(); on();
        let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 18) n++;
        return +(n / a.length * 400).toFixed(2);
      },
      /** Everything in the batches now: kind, x, y, z, size, and how far off it may be seen. */
      drawn() {
        const out = [];
        T.L.kinds.forEach((k) => k.lod.forEach((l, far) => { if (!l) return; for (let i = 0; i < l.n; i++) { const o = i * 12, a = l.a; out.push([k.name, a[o], a[o + 1], a[o + 2], a[o + 3], a[o + 7], far]); } }));
        return out;
      },
    };
  });
  return page;
}
const PLACES = [['forest', 0, 0], ['mountain', -22, -165], ['beach', 6, -640], ['city', 6, -345], ['lake', 4, -236], ['far shore', 3, -1478]];

const page = part('look') || part('strewn') || part('pop') || part('tracks') || part('cost') ? await open(2) : null;

/* ------------------------------------------------------------------- is it there */
if (part('look')) {
  console.log('\n== what it does to the picture ==');
  for (const [n, x, z] of PLACES.slice(0, 4)) {
    const r = await page.evaluate(({ x, z }) => { const T = window.__T; T.stand(x, z); return { v: T.without(() => { T.L.group.visible = false; }, () => { T.L.group.visible = true; }), things: T.L.stats.things, tris: T.L.stats.triangles, kinds: new Set(T.drawn().map((d) => d[0])).size }; }, { x, z });
    // (A street is swept: no leaves, those are for the wood. What is left are pebbles, rubbish and what grows in the joints, and hardly any of it on the sidewalks.)
    ok(`${n}: things lie on the ground`, r.v > (n === 'city' ? 0.1 : 1.5) && r.things > (n === 'city' ? 60 : 300) && r.kinds >= 6, `${r.v}% of the picture, ${r.things} things of ${r.kinds} kinds, ${r.tris} triangles`);
  }
  const rel = await page.evaluate(() => {
    const T = window.__T, E = window.__EMEEM__; T.stand(-22, -165);
    const M = E.engine.matter.uMatter.value, k = M.x;
    return { soft: T.without(() => { M.x = 1.4; }, () => { M.x = k; }) };
  });
  ok('stones stand out of the earth: the relief moves what you see', rel.soft > 4, `${rel.soft}% of the picture`);
}

/* ------------------------------------------------------------- where it may not be */
if (part('strewn')) {
  console.log('\n== where it lies ==');
  const all = [];
  for (const [n, x, z] of [...PLACES, ['lip', 4, -316], ['cars', 20, -400], ['border', 0, -136]]) {
    const d = await page.evaluate(({ x, z }) => { const T = window.__T; T.stand(x, z); return T.drawn(); }, { x, z });
    all.push([n, d]);
  }
  const every = all.flatMap(([, d]) => d);
  ok('nothing but pebbles lies in the water', every.every((d) => waterAt(d[1], d[3]) < 0.25 || /pebble|kelp/.test(d[0])), `${every.length} things looked at`);
  ok('nothing hangs in the air where the ground stops', every.every((d) => !inFallsVoid(d[1], d[3], 0)));
  ok('nothing grows through a parked car', every.every((d) => !carKeep(d[1], d[3], 0, false)));
  // Out on the lake at the lip there is nothing to either side, so a list of none
  // proves nothing by itself: once the falls are behind you there must be some. That is
  // looked at 14 m further on: the dune grass, which could be seen from the lip, ends
  // before the houses now, and leaves and paper are only drawn from nearer by.
  const lip = await page.evaluate((spots) => {
    const T = window.__T, E = window.__EMEEM__, F = E.falls, real = F.used, before = [], after = [];
    for (const [x, z] of spots) {
      T.stand(x, z); before.push(...T.drawn());
      T.stand(x, z - 14); F.used = () => true; E.world.reset(); for (let i = 0; i < 3; i++) { T.him(); T.step(1 / 30, true); } after.push(...T.drawn()); F.used = real;
    }
    return { before, after };
  }, [-60, -30, 4, 30, 60].map((x) => [x, fallsLipZ(x) + 2]));   // the lip is not a straight line, and past it you have been over
  const past = (l) => l.filter((d) => d[3] < fallsLipZ(d[1]) - 1.5).length;
  ok('and from the falls nobody sees what lies past them', past(lip.before) === 0 && past(lip.after) > 20, `${past(lip.before)} things past the lip, ${past(lip.after)} once you have been over`);
  ok('every number of every thing is a number', every.every((d) => d.slice(1).every(Number.isFinite)));
  const city = all.find((a) => a[0] === 'city')[1];
  ok('no wood in the street and no rubbish in the wood', !city.some((d) => /fern|mushroom|^cone/.test(d[0])) && !all.find((a) => a[0] === 'forest')[1].some((d) => /paper|can|cup|box/.test(d[0])));

  const haz = await page.evaluate(() => {
    const E = window.__EMEEM__, T = window.__T, H = E.hazards, out = { near: 0, seen: 0 };
    for (const [x, z] of [[0, -30], [-22, -190], [6, -660], [6, -400]]) {
      T.stand(x, z);
      const P = E.state.player.pos;
      // Put the eye beside every hazard there is, so that the ones in view are really looked at.
      for (let i = 0; i < 12; i++) { P.z -= 2.5; T.him(); T.step(); for (const d of T.drawn()) { out.seen++; if (H.near(d[1], d[3], 0)) out.near++; } }
    }
    return out;
  });
  ok('mud, thorns, quicksand and vents are left clear to be seen', haz.near === 0, `${haz.near} of ${haz.seen}`);

  const twice = await page.evaluate(() => {
    const T = window.__T, E = window.__EMEEM__; const pick = () => T.drawn().map((d) => d.map((v) => (typeof v === 'number' ? v.toFixed(3) : v)).join()).sort().join(';');
    T.stand(0, 0, 'clear', 'day', 6); E.engine.camera.updateMatrixWorld(); const a = pick(); T.stand(6, -640); T.stand(0, 0, 'clear', 'day', 6); return { same: a === pick(), n: a.length };
  });
  ok('it lies the same when you come back', twice.same && twice.n > 1000);
}

/* ------------------------------------------------------------------ nothing pops */
if (part('pop')) {
  console.log('\n== nothing comes or goes in plain sight ==');
  for (const [n, x, z] of PLACES.slice(0, 4)) {
    const r = await page.evaluate(({ x, z }) => {
      const E = window.__EMEEM__, T = window.__T, S = E.state, cam = E.engine.camera; T.stand(x, z);
      const eye = T.L.uniforms.uEye.value; const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
      // How big a thing really is drawn from here: the same sum as here() in grass.js.
      const size = (d) => { const r = Math.hypot(d[1] - eye.x, d[2] - eye.y, d[3] - eye.z); const w = T.L.swapAt(d[4]); const k = 1 - smooth(d[5] * 0.86, d[5], r); return d[6] ? k * smooth(w * 0.72, w * 0.86, r) : k; };
      const p = { x: 0, y: 0 };
      const seen = (d) => { p.v = cam.position.clone().set(d[1], d[2], d[3]).project(cam); return p.v.z < 1 && Math.abs(p.v.x) < 1 && Math.abs(p.v.y) < 1; };
      let was = null, worst = 0, who = '', frames = 0;
      for (let i = 0; i < 90; i++) {
        S.player.pos.z -= 0.3; T.him(); T.step(1 / 30); cam.updateMatrixWorld();
        const now = new Map(); for (const d of T.drawn()) now.set(`${d[0]},${d[6]},${d[1].toFixed(3)},${d[3].toFixed(3)}`, d);
        if (was) for (const [a, b] of [[was, now], [now, was]]) for (const [k, d] of a) if (!b.has(k) && seen(d)) { const s = size(d); if (s > worst) { worst = s; who = k; } }
        was = now; frames++;
      }
      return { worst, who, frames };
    }, { x, z });
    ok(`${n}: whatever comes or goes is down to nothing when it does`, r.worst < 0.06 && r.frames === 90, `at most ${(r.worst * 100).toFixed(1)}% of its size, ${r.who}`);
  }
}

/* -------------------------------------------------------------------- the prints */
if (part('tracks')) {
  console.log('\n== marks in soft ground ==');
  const t = await page.evaluate(() => {
    const E = window.__EMEEM__, T = window.__T, S = E.state, tr = T.L.tracks; const at = () => tr.mesh.geometry.attributes.iA.data.array; const out = {};
    const count = () => { let n = 0; const a = at(); for (let i = 0; i < a.length; i += 12) if (a[i + 6] > 0.05) n++; return n; };
    const walk = (x, z, weather, n = 60) => { T.stand(x, z, weather); S.player.vel.set(0, 0, 0); const a = count(); for (let i = 0; i < n; i++) { S.player.pos.z -= 0.25; S.player.pos.y = E.world.sampleGroundY(S.player.pos.x, S.player.pos.z); T.him(); T.step(); } return count() - a; };
    out.sand = walk(6, -640); E.engine.camera.updateMatrixWorld(); E.engine.render();
    out.seen = T.without(() => { tr.mesh.visible = false; }, () => { tr.mesh.visible = true; });
    // Stand still for longer than any print lasts.
    for (let i = 0; i < 30 * 16; i++) { T.him(); T.step(); }
    out.gone = !tr.mesh.visible;
    out.street = walk(6, -400); out.snow = walk(6, -400, 'snow'); out.wood = walk(0, -10);
    E.startRun(); out.fresh = count();
    return out;
  });
  ok('the hand leaves prints in sand', t.sand >= 10 && t.seen > 0.02, `${t.sand} prints, ${t.seen}% of the picture`);
  ok('and in snow, and fainter ones in a wood', t.snow >= 10 && t.wood >= 10, `${t.snow} and ${t.wood}`);
  ok('but none on a dry street', t.street === 0, `${t.street}`);
  ok('they are gone again a quarter of a minute later', t.gone === true);
  ok('and a new run starts on clean ground', t.fresh === 0);
}

/* ---------------------------------------------------------------------- the cost */
if (part('cost')) {
  console.log('\n== what it costs ==');
  const cpu = await page.evaluate(() => {
    const E = window.__EMEEM__, T = window.__T, L = T.L, u = L.update, out = {};
    for (const level of [2, 0]) {
      E.engine.setTier(level); E.world.setGrass(); T.stand(-22, -165); const batch = []; let ms = 0, worst = 0;
      L.update = (...a) => { const t = performance.now(); u(...a); const d = performance.now() - t; ms += d; worst = Math.max(worst, d); };
      // Three metres to a batch, so that every one of them has new ground to lay.
      for (let b = 0; b < 16; b++) { ms = 0; for (let i = 0; i < 20; i++) { E.state.player.pos.z -= 0.15; T.him(); T.step(1 / 60); } batch.push(ms / 20); }
      L.update = u; batch.sort((a, b) => a - b); out[level] = [batch[4], batch[8], worst];
    }
    E.engine.setTier(2); E.world.setGrass(); return out;
  });
  // As in friends.mjs: in batches, and the better quarter of them, because all that the
  // other work on this machine can do to a batch is make it longer.
  const say = (c) => `${c[0].toFixed(2)} ms a frame running, in the better quarter of 16 batches (${c[1].toFixed(2)} in the middle one, ${c[2].toFixed(1)} the worst frame)`;
  ok('running all day costs the processor next to nothing', cpu[2][0] < 1, say(cpu[2]));
  ok('and the smallest phone less than half of that', cpu[0][0] < 0.5, say(cpu[0]));
  for (const size of quick ? [[844, 390]] : [[844, 390], [1280, 720]]) {
    await page.setViewportSize({ width: size[0], height: size[1] });
    for (const level of [2, 1, 0]) {
      const cost = await page.evaluate(({ P, level }) => {
        const T = window.__T, E = window.__EMEEM__; E.engine.setTier(level); E.world.setGrass(); E.world.refreshProps(); E.engine.resize();
        const out = []; for (const [n, x, z] of P) { let c = 0, t = 0; for (const near of [false, true]) { T.chase = near; T.stand(x, z, 'clear', 'day', 20); c = Math.max(c, E.engine.gpu.calls); t = Math.max(t, E.engine.gpu.triangles); } T.chase = false; out.push([n, c, t]); } return out;
      }, { P: PLACES, level });
      const c = Math.max(...cost.map((v) => v[1])); const t = Math.max(...cost.map((v) => v[2]));
      ok(`${size.join('x')}, level ${level}, with him at your heels`, c < 320 && t < 400000, cost.map((v) => `${v[0]} ${v[1]}/${Math.round(v[2] / 1000)}k`).join(', '));
    }
    await page.evaluate(() => { window.__EMEEM__.engine.setTier(2); window.__EMEEM__.world.setGrass(); });
  }
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets', 'ground');
  const size = readdirSync(root).reduce((s, f) => s + statSync(join(root, f)).size, 0);
  // It was 3.5 MB with four grounds and nothing on them; six more is the most that was asked for.
  ok('the pictures of it are not too much to send', size < 9.4e6, `${(size / 1e6).toFixed(1)} MB`);
}
if (page) await page.close();

/* ---------------------------------------------------------- computers and the poor */
if (part('poor')) {
  console.log('\n== a computer, and a small phone ==');
  const pc = await open(3, { width: 1280, height: 720, touch: false });
  const rich = await pc.evaluate((P) => { const T = window.__T, E = window.__EMEEM__; return P.map(([n, x, z]) => { T.chase = true; T.stand(x, z, 'clear', 'day', 20); return [n, E.engine.gpu.calls, E.engine.gpu.triangles]; }); }, PLACES);
  ok('a computer gets more, within its own limits', rich.every((v) => v[1] < 600 && v[2] < 1.2e6), rich.map((v) => `${v[0]} ${v[1]}/${Math.round(v[2] / 1000)}k`).join(', '));
  await pc.close();
  // Without any of it the loading card has to say so. Nothing may wait for ever for a frame that never comes.
  const bare = await browser.newPage({ viewport: { width: 844, height: 390 } });
  await bare.route(/ground\/(leaf_d|litter)/, (r) => r.abort());
  await bare.goto(URL_, { waitUntil: 'commit', timeout: 60000 });
  const card = await bare.waitForFunction(() => { const c = document.getElementById('loading'); return c && c.classList.contains('failed') && getComputedStyle(c.querySelector('.oops')).display !== 'none' && c.querySelector('.oops').textContent; }, null, { timeout: 120000, polling: 200 }).then((h) => h.jsonValue()).catch(() => '');
  ok('with all of its pictures lost there is an error card, and no half a game', card.length > 10 && !(await bare.evaluate(() => !!window.__EMEEM__)), `"${card}"`);
  await bare.close();
  for (const [what, block] of [['plants', /leaf_d/], ['stones', /litter\.(bin|json)/]]) {
    const p = await open(0, { block });
    const v = await p.evaluate(() => { const E = window.__EMEEM__, T = window.__T; T.stand(0, 0); const px = T.shot(); let s = 0; for (let i = 0; i < px.length; i += 4) s += px[i + 1]; return { mean: s / px.length * 4, phase: E.state.phase, things: T.L.stats.things }; });
    ok(`without its ${what} there is still a game and a picture`, v.mean > 15 && v.phase === 'playing', JSON.stringify(v));
    await p.close();
  }
}

ok('no errors in the console', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED\n - ${fails.join('\n - ')}\n` : '\nall passed\n');
process.exit(fails.length ? 1 : 0);
