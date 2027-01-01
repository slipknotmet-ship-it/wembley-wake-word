/**
 * EMEEM - the houses of the city, verified in the real game: the kit, the plans
 * the street builder gets, what is solid, whether there is always a way through,
 * and what it all costs.
 *
 * As in matter.mjs the frame loop is held and handed its clock by this file. A tier
 * is chosen when the page loads, so one run looks at one tier:
 *
 * Usage: node tools/buildings.mjs [--url http://127.0.0.1:4199/] [--tier 0|1|2] [--desk]
 */
import { chromium } from 'playwright';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (k) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : ''; };
const URL_ = arg('--url') || 'http://127.0.0.1:4199/';
const desk = process.argv.includes('--desk');
const tier = desk ? 3 : +(arg('--tier') || 2);
const PINNED = '/opt/pw-browsers/chromium';
const fails = [];
let checks = 0;
const ok = (label, cond, detail = '') => {
  checks++;
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? ' -- ' + detail : ''}`);
  if (!cond) fails.push(label + (detail ? ': ' + detail : ''));
};

/* ------------------------------------------------------------------ the files */
console.log('\n== the files ==');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets', 'city');
const files = readdirSync(root);
const bytes = files.reduce((n, f) => n + statSync(join(root, f)).size, 0);
ok('the scans stay under six megabytes', bytes < 6e6, `${files.length} files, ${(bytes / 1e6).toFixed(2)} MB`);

const browser = await chromium.launch({
  ...(existsSync(PINNED) ? { executablePath: PINNED } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'],
});
const errors = [];
// A small window of the same shape sees the same things and is drawn much sooner.
const page = await browser.newPage({ viewport: { width: 422, height: 195 }, deviceScaleFactor: 1, ...(desk ? {} : { hasTouch: true, isMobile: true }) });
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  const t = m.text();
  if (m.type() === 'error' || (/GL_INVALID|shader|THREE\.WebGL|shadows:/i.test(t) && !/KHR_parallel/.test(t))) errors.push(t.slice(0, 300));
});
await page.addInitScript(() => {
  window.__held = null;
  window.requestAnimationFrame = (f) => { window.__held = f; return 0; };
  // A picture counts as stalled after 45 seconds. Drawn in software, that is no sign of anything.
  const st = window.setTimeout; window.setTimeout = (f, t, ...a) => st(f, t > 20000 ? t * 10 : t, ...a);
});
await page.goto(`${URL_}${URL_.includes('?') ? '&' : '?'}q=${tier}&post=0`, { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => !!window.__EMEEM__ && !!window.__held, null, { timeout: 240000, polling: 100 });
await page.evaluate(() => {
  const E = window.__EMEEM__, S = E.state, draw = E.engine.render;
  let now = performance.now() + 1e5;
  const T = window.__T = {
    H: E.world.props.buildings, K: E.world.props.kinds,
    step(dt = 1 / 30, drawn = false) { E.engine.render = drawn ? draw : () => {}; now += dt * 1000; window.__held(now); E.engine.render = draw; },
    calm() { S.monster.pos.set(S.player.pos.x, S.monster.pos.y, S.player.pos.z + 45); S.monster.vel.set(0, 0, 0); },
    stand(x, z, time = 'day', frames = 12) {
      S.spawn.x = x; S.spawn.z = z; S.env.weather = 'clear'; S.env.time = time; E.startRun(); S.spawn.x = S.spawn.z = 0;
      for (let i = 0; i < frames; i++) { T.calm(); T.step(); }
      for (let i = 0; i < 2; i++) { T.calm(); T.step(1 / 30, true); }
    },
    /** What is drawn of the houses right now. */
    houses() {
      let calls = 0, tris = 0; const on = [];
      E.world.group.traverse((o) => { if (o.isInstancedMesh && /^bld\d/.test(o.name) && o.visible && o.count) { calls++; tris += o.geometry.index.count / 3 * o.count; on.push(o); } });
      return { calls, tris, on };
    },
  };
});

/* --------------------------------------------------------------------- the kit */
console.log('\n== the kit ==');
const kit = await page.evaluate(() => {
  const { K, H } = window.__T, out = [];
  for (const k of Object.values(K)) {
    if (!k.K) continue;
    const row = { name: k.name, w: k.W, d: k.D, lo: k.K.min, hi: k.K.n, rows: k.rows.length, tris: [], box: [], bad: 0 };
    for (const b of [k.near, k.mid || k.near, k.far]) {
      const g = b.mesh.geometry, p = g.attributes.position, n = g.attributes.normal, ix = g.index;
      row.tris.push(ix.count / 3);
      const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      for (let i = 0; i < p.count; i++) for (let a = 0; a < 3; a++) { const v = p.array[i * 3 + a]; if (!Number.isFinite(v)) row.bad++; lo[a] = Math.min(lo[a], v); hi[a] = Math.max(hi[a], v); }
      for (let i = 0; i < ix.count; i++) if (ix.array[i] >= p.count) row.bad++;
      // A wall seen from behind is a wall that is not there: the way it is wound and the way it says it faces must agree.
      let against = 0;
      for (let i = 0; i < ix.count; i += 3) {
        const A = ix.array[i] * 3, B = ix.array[i + 1] * 3, C = ix.array[i + 2] * 3, q = p.array;
        const ux = q[B] - q[A], uy = q[B + 1] - q[A + 1], uz = q[B + 2] - q[A + 2], vx = q[C] - q[A], vy = q[C + 1] - q[A + 1], vz = q[C + 2] - q[A + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
        if (l < 0.04) continue;            // under two hundred square centimetres: the kink of a pipe
        const j = ix.array[i] * 4;
        if (nx * n.array[j] + ny * n.array[j + 1] + nz * n.array[j + 2] < -l * 20) against++;
      }
      row.against = (row.against || 0) + against;
      row.box.push([lo, hi]);
    }
    out.push(row);
  }
  return { out, detail: H.detail };
});
const ks = kit.out;
ok('at least ten kinds of house', ks.length >= 10, `${ks.length}: ${ks.map((k) => k.name).join(', ')}`);
ok('from three storeys or fewer to ten or more', Math.min(...ks.map((k) => k.lo)) <= 3 && Math.max(...ks.map((k) => k.hi)) >= 10, `${Math.min(...ks.map((k) => k.lo))} to ${Math.max(...ks.map((k) => k.hi))}`);
ok('each comes in three colours or more', ks.every((k) => k.rows >= 3), `${ks.reduce((n, k) => n + k.rows, 0)} liveries`);
ok('every number in them is a number', ks.every((k) => !k.bad));
ok('and every wall faces the way it is built', ks.every((k) => k.against === 0), ks.filter((k) => k.against).map((k) => `${k.name} ${k.against}`).join(', '));
ok('near, middle and far are the same size', ks.every((k) => k.box.every(([lo, hi]) => Math.abs(hi[0] - lo[0] - (k.box[0][1][0] - k.box[0][0][0])) < 1.6 && Math.abs(hi[1] - k.box[0][1][1]) < 1)), ks.map((k) => `${k.name} ${k.box.map(([lo, hi]) => `${(hi[0] - lo[0]).toFixed(1)}x${hi[1].toFixed(1)}`).join('/')}`).join(', '));
ok('far costs a fraction of near', ks.every((k) => k.tris[2] < 2600 && k.tris[2] <= k.tris[0]), ks.map((k) => `${k.name} ${k.tris.join('/')}`).join(', '));
ok('nothing hangs more than two metres over the pavement', ks.every((k) => k.box[0][1][2] - k.d / 2 <= 2.01), ks.map((k) => (k.box[0][1][2] - k.d / 2).toFixed(2)).join(' '));

/* ------------------------------------------------------------------- the plans */
console.log('\n== the plans ==');
const plans = await page.evaluate(() => {
  const { H } = window.__T, plain = (p) => JSON.stringify({ ...p, k: undefined });
  const r = { same: true, kinds: new Set(), looks: new Set(), wide: 0, doors: 0, floors: 0, asked: 0, rowOff: 0, twins: 0, empty: 0, area: 0, big: 0, n: 0, turned: 0 };
  for (let s = 1; s <= 600; s++) {
    const w = 6 + (s % 15), o = s % 3 ? { width: w } : {};
    const p = H.plan(s, o), q = H.plan(s, o);
    if (plain(p) !== plain(q)) r.same = false;
    r.kinds.add(p.kind); r.looks.add(`${p.kind} ${p.row} ${p.floors}`);
    if (s % 3 && w >= 6 && w <= 19 && Math.abs(p.w - w) > w * 0.16) r.wide++;
    if (p.doors.some((d) => Math.abs(d.x) + d.w / 2 > p.w / 2 + 0.05 || d.w < 0.9)) r.doors++;
    if (p.floors < p.k.K.min || p.floors > p.k.K.n || p.cut !== p.k.K.n - p.floors) r.floors++;
    // What is solid is the house and nothing but the house.
    for (const yaw of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
      const c = H.colliders(p, 10, 20, yaw), t = Math.abs(Math.sin(yaw)) > 0.5;
      const a = c.reduce((n, b) => n + b.hx * b.hz * 4, 0);
      if (Math.abs(a - p.w * p.d) > 0.01) r.area++;
      const x0 = Math.min(...c.map((b) => b.x - b.hx)), x1 = Math.max(...c.map((b) => b.x + b.hx));
      if (Math.abs(x1 - x0 - (t ? p.d : p.w)) > 0.01 || Math.abs(x0 + x1 - 20) > 0.01) r.turned++;
      if (c.some((b) => b.hx > 4.95 || b.hz > 4.95)) r.big++;
    }
  }
  for (const k of H.kinds) { const p = H.plan(5, { kind: k, floors: 4 }); if (p.kind !== k) r.asked++; }
  for (let L = 12; L <= 90; L += 1.7) for (let s = 1; s < 8; s++) {
    const row = H.row(s * 7919 + Math.round(L * 10), L); r.n++;
    if (!row.length) { r.empty++; continue; }
    const last = row[row.length - 1];
    if (Math.abs(last.at + last.w / 2 - L) > 0.02) r.rowOff++;
    for (let i = 1; i < row.length; i++) if (row[i].kind === row[i - 1].kind) r.twins++;
  }
  r.kinds = r.kinds.size; r.looks = r.looks.size;
  return r;
});
ok('the same seed gives the same house', plans.same);
ok('seeds bring up every kind', plans.kinds === ks.length, `${plans.kinds} kinds, ${plans.looks} different looks in 600 plans`);
ok('a width asked for is a width had', plans.wide === 0, `${plans.wide} out`);
ok('a kind asked for is a kind had', plans.asked === 0);
ok('storeys stay within what the kind can lose', plans.floors === 0);
ok('doors are in the front, and a person fits through', plans.doors === 0);
ok('a row fills its length to the centimetre', plans.rowOff === 0 && plans.empty === 0, `${plans.rowOff} of ${plans.n} short, ${plans.empty} empty`);
ok('and no two neighbours are the same kind', plans.twins === 0, `${plans.twins}`);
ok('what is solid is exactly the house, whichever way it stands', plans.area === 0 && plans.turned === 0, `${plans.area}, ${plans.turned}`);
ok('in pieces small enough for the chunk that owns them', plans.big === 0, `${plans.big}`);

/* -------------------------------------------------------------------- the city */
console.log('\n== the city ==');
const city = await page.evaluate(() => {
  const E = window.__EMEEM__, T = window.__T, W = E.world, r = { seen: 0, hollow: 0, kinds: new Set(), stuck: [], cars: 0, tight: [], grown: 0, before: [] };
  // The falls hide the city. Nothing of it may be drawn from this side of them.
  for (const [x, z] of [[0, 0], [0, -165], [4, -236], [0, -270]]) { T.stand(x, z); const h = T.houses(); if (h.calls) r.before.push(`${z}: ${h.calls}`); }
  const hit = [];
  for (const z0 of [-328, -712, -1096]) {
    for (const x0 of [-64, 0, 64]) {
      T.stand(x0, z0 - 12); T.stand(x0, z0 - 50);
      // Where houses stand: as drawn, and as felt.
      const m = new E.ctx.THREE.Matrix4(), v = new E.ctx.THREE.Vector3();
      for (const o of T.houses().on) {
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, m); v.setFromMatrixPosition(m);
          if (Math.hypot(v.x - x0, v.z - z0 + 50) > 60) continue;
          r.seen++; r.kinds.add(o.name.split(' ')[0]);
          W.queryAABB({ x: v.x - 1.5, y: 0.4, z: v.z - 1.5 }, { x: v.x + 1.5, y: 1.4, z: v.z + 1.5 }, hit);
          if (!hit.length) r.hollow++;
          // Nothing grows out of a front room.
          for (const c of E.cars ? E.cars.debug().cars : []) if (Math.abs(c.x - v.x) < 4.5 && Math.abs(c.z - v.z) < 4.5) r.cars++;
        }
      }
      // A way through, for somebody a metre and a half wide, from one end to the other.
      const N = 96, free = new Uint8Array(N * N), q = [];
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
        const x = x0 - 48 + i, z = z0 - j;
        W.queryAABB({ x: x - 0.75, y: 0.4, z: z - 0.75 }, { x: x + 0.75, y: 1.4, z: z + 0.75 }, hit);
        free[j * N + i] = hit.length ? 0 : 1;
      }
      for (let i = 0; i < N; i++) if (free[2 * N + i]) { q.push(2 * N + i); free[2 * N + i] = 2; }
      let far = 0;
      while (q.length) {
        const c = q.pop(), i = c % N, j = (c - i) / N; far = Math.max(far, j);
        for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + a, y = j + b; if (x >= 0 && y >= 0 && x < N && y < N && free[y * N + x] === 1) { free[y * N + x] = 2; q.push(y * N + x); } }
      }
      if (far < N - 6) r.stuck.push(`${x0},${z0} got ${far} m`);
      let cut = 0, open = 0; for (const f of free) { if (f === 1) cut++; else if (f === 2) open++; }
      r.tight.push(+(cut / (cut + open) * 100).toFixed(1));
    }
  }
  r.kinds = r.kinds.size;
  return r;
});
ok('no house is drawn before the falls', city.before.length === 0, city.before.join(', '));
ok('the city has houses in it', city.seen > 60 && city.kinds >= 8, `${city.seen} drawn within sixty metres of nine places, ${city.kinds} kinds`);
ok('and every one of them is solid', city.hollow === 0, `${city.hollow} hollow`);
ok('no car is parked in a front room', city.cars === 0, `${city.cars}`);
ok('there is always a way through to the far end', city.stuck.length === 0, city.stuck.join('; '));
ok('and nowhere to be shut in', Math.max(...city.tight) < 3, `${city.tight.join(' ')} % of the open ground cannot be reached`);

/* ------------------------------------------------------------------ the budget */
console.log(`\n== the budget, tier ${tier}${desk ? ', a computer' : ''} ==`);
const LIMIT = desk ? { calls: 600, tris: 1.2e6, bt: 600000 } : { calls: 320, tris: 400000, bt: 190000 };
for (const size of [[422, 195], [448, 252]]) {
  await page.setViewportSize({ width: size[0], height: size[1] });
  const c = await page.evaluate((xs) => {
    const E = window.__EMEEM__, T = window.__T, top = { calls: 0, tris: 0, bc: 0, bt: 0 }, at = {};
    E.engine.resize();
    for (const z of [-334, -352, -372, -716, -740, -1100, -1128]) for (const x of xs) {
      T.stand(x, z, 'day', 3);
      const g = E.engine.gpu, h = T.houses(), now = { calls: g.calls, tris: g.triangles, bc: h.calls, bt: h.tris };
      for (const k in now) if (now[k] > top[k]) { top[k] = now[k]; at[k] = `${x},${z}`; }
    }
    return { top, at };
  }, size[0] === 422 ? [-60, -32, 0, 32, 60] : [-32, 0, 32]);
  const shape = size[0] === 422 ? '844x390' : '1280x720';
  ok(`${shape}: the whole picture`, c.top.calls < LIMIT.calls && c.top.tris < LIMIT.tris, `at most ${c.top.calls} calls (${c.at.calls}), ${c.top.tris} triangles (${c.at.tris})`);
  ok(`${shape}: the houses in it`, c.top.bc < 70 && c.top.bt < LIMIT.bt, `at most ${c.top.bc} calls, ${c.top.bt} triangles (${c.at.bt})`);
}

/* ------------------------------------------------------------------ the shader */
console.log('\n== the shader ==');
const sh = await page.evaluate(() => {
  const E = window.__EMEEM__, R = E.engine.renderer, gl = R.getContext(), out = [];
  for (const p of R.info.programs) {
    if (!/emeem-house/.test(p.cacheKey)) continue;
    const n = gl.getProgramParameter(p.program, gl.ACTIVE_UNIFORMS);
    let s = 0;
    for (let i = 0; i < n; i++) { const u = gl.getActiveUniform(p.program, i); if ([gl.SAMPLER_2D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_ARRAY, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_2D_ARRAY_SHADOW, gl.SAMPLER_3D, gl.SAMPLER_CUBE_SHADOW].includes(u.type)) s += u.size; }
    out.push({ s, linked: gl.getProgramParameter(p.program, gl.LINK_STATUS) });
  }
  return out;
});
ok('one picture of a house, and one of its shadow', sh.length >= 1 && sh.every((p) => p.linked), `${sh.length} programs`);
ok('reading no more than sixteen textures', sh.every((p) => p.s <= 16), sh.map((p) => p.s).join(', '));
ok('nothing was said on the console', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
console.log(`\n${checks - fails.length} of ${checks} checks passed`);
if (fails.length) { console.log('\nFAILED:'); for (const f of fails) console.log('  ' + f); }
process.exit(fails.length ? 1 : 0);
