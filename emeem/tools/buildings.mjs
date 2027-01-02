/**
 * EMEEM - the houses of the city, verified in the real game: the kit, the plans
 * the street builder gets, that no two in sight are alike, what is solid, whether
 * there is always a way through and something to climb on, and what it all costs.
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
    /** What is drawn of the houses right now: for the picture, for the sun and for the puddles. */
    houses() {
      const m = T.H.mesh, on = m.visible && m.main.n > 0, multi = !!E.engine.renderer.getContext().getExtension('WEBGL_multi_draw');
      return { calls: on ? (multi ? 3 : m.main.n + m.sun.n + m.pool.n) : 0, tris: on ? (m.main.corners + m.sun.corners + m.pool.corners) / 3 : 0, runs: m.main.n + m.sun.n + m.pool.n, slots: m.slots };
    },
    /** Every house the world has built round here, five chunks by five, each as the plan it came from and where it stands. */
    here(x, z, aside = 0) {
      // Nothing is put where you start, so whoever counts what lies about starts next door.
      S.spawn.x = x + aside; S.spawn.z = z; E.startRun(); S.spawn.x = S.spawn.z = 0;
      for (const a of [-32, 0, 32]) for (const b of [-32, 0, 32]) E.world.primeAround(x + a, z + b, 0);
      list.length = 0; listening = true; E.world.refreshProps(); listening = false;
      return list.slice();
    },
  };
  // props.fill() is given every chunk there is, and leaves out by itself what is not in sight.
  const list = []; let listening = false; const fill = E.world.props.fill;
  E.world.props.fill = (chunks, ...rest) => {
    const all = [...chunks];
    T.biome = Object.fromEntries(all.map((c) => [c.id, c.biome]));
    if (listening) for (const c of all) for (const it of c.items) if (it.k && it.k.house && it.p.kind !== 'works') list.push({ x: it.x, z: it.z, p: it.p, f: [it.face[0], it.face[1]] });
    return fill(all, ...rest);
  };
});

/* --------------------------------------------------------------------- the kit */
console.log('\n== the kit ==');
const kit = await page.evaluate(() => {
  const { H } = window.__T, g = H.mesh.geometry, P = g.attributes.position.array, N = g.attributes.normal.array, K = g.attributes.aKind.array, I = g.index.array, out = [];
  for (const part of Object.values(H.parts)) {
    const row = { name: part.name, tris: [], box: [], bad: 0, against: 0 };
    for (const runs of part.g.slice(0, 3)) {
      const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; let n = 0;
      for (const [, first, , count] of runs) {
        n += count / 3;
        for (let i = first; i < first + count; i += 3) {
          const A = I[i] * 3, B = I[i + 1] * 3, C = I[i + 2] * 3;
          for (const v of [A, B, C]) for (let a = 0; a < 3; a++) { const q = P[v + a]; if (!Number.isFinite(q)) row.bad++; lo[a] = Math.min(lo[a], q); hi[a] = Math.max(hi[a], q); }
          // A wall seen from behind is a wall that is not there: the way it is wound and the way it says it faces must agree.
          const ux = P[B] - P[A], uy = P[B + 1] - P[A + 1], uz = P[B + 2] - P[A + 2], vx = P[C] - P[A], vy = P[C + 1] - P[A + 1], vz = P[C + 2] - P[A + 2];
          const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz), j = I[i] * 4;
          if (l < 0.12) continue;            // less than a hand: the kink of a pipe, the mitre of a cornice
          if (nx * N[j] + ny * N[j + 1] + nz * N[j + 2] < -l * 20) row.against++;
        }
      }
      row.tris.push(n); row.box.push([lo, hi]);
    }
    out.push(row);
  }
  // Each run is there twice, the second time wound the other way, for a house that is its own mirror image.
  let mirror = 0;
  for (const part of Object.values(H.parts)) for (const runs of part.g) for (const [, a, b, n] of runs) for (let i = 0; i < n; i += 3) if (I[a + i] + I[a + i + 1] + I[a + i + 2] !== I[b + i] + I[b + i + 1] + I[b + i + 2]) mirror++;
  return { out, mirror, detail: H.detail, verts: g.attributes.position.count, tris: g.index.count / 3, kinds: H.kinds, looks: H.looks.n };
});
const ps = kit.out, sum = (i) => ps.reduce((n, p) => n + p.tris[i], 0);
ok('at least twelve kinds of house', kit.kinds.length >= 12, `${kit.kinds.length}: ${kit.kinds.join(', ')}`);
ok('put together from a stock of pieces', ps.length > 60, `${ps.length} pieces, ${kit.verts} corners, ${Math.round(kit.tris / 2)} triangles, detail ${kit.detail}`);
ok('every number in them is a number', ps.every((p) => !p.bad), ps.filter((p) => p.bad).map((p) => p.name).join(', '));
ok('and every wall faces the way it is built', ps.every((p) => p.against === 0), ps.filter((p) => p.against).map((p) => `${p.name} ${p.against}`).join(', '));
ok('mirrored houses are made of the same triangles', kit.mirror === 0, `${kit.mirror}`);
const off = ps.filter((p) => p.box.some(([lo, hi]) => Math.abs(hi[0] - lo[0] - (p.box[0][1][0] - p.box[0][0][0])) > 1.7 || Math.abs(hi[1] - p.box[0][1][1]) > 1.6));
ok('near, middle and far are the same size', off.length === 0, off.map((p) => `${p.name} ${p.box.map(([lo, hi]) => `${(hi[0] - lo[0]).toFixed(1)}x${hi[1].toFixed(1)}`).join('/')}`).join(', '));
ok('far costs a fraction of near', sum(2) < sum(0) * (kit.detail > 0 ? 0.2 : 0.6) && ps.every((p) => p.tris[2] <= p.tris[0] && p.tris[2] <= 900), `all pieces ${[0, 1, 2].map(sum).join(' / ')}`);

/* ------------------------------------------------------------------- the plans */
console.log('\n== the plans ==');
const plans = await page.evaluate(() => {
  const { H } = window.__T, plain = (p) => JSON.stringify({ ...p, wish: 0, pieces: p.pieces.map((e) => ({ ...e, part: e.part.name })) });
  const r = { same: true, again: true, kinds: new Set(), shapes: new Set(), looks: new Set(), wide: 0, doors: 0, floors: [99, 0], asked: 0, rowOff: 0, twins: 0, empty: 0, hollow: 0, out: 0, big: 0, n: 0, over: 0, who: {} };
  for (let s = 1; s <= 600; s++) {
    const w = 6 + (s % 13), o = s % 3 ? { width: w } : {};
    const p = H.plan(s, o), q = H.plan(s, o);
    if (plain(p) !== plain(q)) r.same = false;
    if (plain(H.plan(p.seed, p.wish)) !== plain(p)) { r.again = false; r.why = r.why || `${p.kind} ${p.shape} row ${p.row} became ${(() => { const t = H.plan(p.seed, p.wish); return `${t.kind} ${t.shape} row ${t.row} w ${p.w}/${t.w} d ${p.d}/${t.d} die ${p.die}/${t.die}`; })()}`; }
    r.kinds.add(p.kind); r.shapes.add(`${p.kind} ${p.shape}`); r.looks.add(`${p.kind} ${p.shape} ${p.row}`);
    r.floors[0] = Math.min(r.floors[0], p.floors); r.floors[1] = Math.max(r.floors[1], p.floors);
    if (s % 3 && Math.abs(p.w - w) > w * 0.16) r.wide++;
    if (!p.doors.length || p.doors.some((d) => Math.abs(d.x) + d.w / 2 > p.w / 2 + 0.3 || d.w < 0.9)) r.doors++;
    if (p.front > 2.95) r.over++;
    // What is solid is the whole house, its steps and its little garden, and nothing beyond `front`.
    for (const yaw of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
      const c = H.colliders(p, 10, 20, yaw), g = {};
      const solid = (lx, lz) => { H.place(p, 10, 20, yaw, lx, lz, g); return c.some((b) => Math.abs(g.x - b.x) <= b.hx + 1e-3 && Math.abs(g.z - b.z) <= b.hz + 1e-3); };
      for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) if (!solid(p.w * (i / 8 - 0.5), p.d * (j / 8 - 0.5))) r.hollow++;
      for (let i = 0; i <= 8; i++) if (solid(p.w * (i / 8 - 0.5), p.d / 2 + Math.max(p.front, 0.1) + 0.15)) { r.out++; r.who[p.kind] = (r.who[p.kind] || 0) + 1; }
      for (let j = 0; j <= 8; j++) for (const e of [-1, 1]) if (solid(e * (p.w / 2 + p.side + 0.3), p.d * (j / 8 - 0.5))) { r.out++; r.who[`${p.kind} side`] = (r.who[`${p.kind} side`] || 0) + 1; }
      if (c.some((b) => b.hx > 4.95 || b.hz > 4.95)) r.big++;
    }
  }
  for (const k of H.kinds) { const p = H.plan(5, { kind: k }); if (p.kind !== k) r.asked++; }
  for (let L = 12; L <= 90; L += 1.7) for (let s = 1; s < 8; s++) {
    const row = H.row(s * 7919 + Math.round(L * 10), L); r.n++;
    if (!row.length) { r.empty++; continue; }
    const last = row[row.length - 1];
    if (Math.abs(last.at + last.w / 2 - L) > 0.02) r.rowOff++;
    for (let i = 1; i < row.length; i++) if (row[i].shape === row[i - 1].shape) r.twins++;
  }
  r.kinds = r.kinds.size; r.shapes = r.shapes.size; r.looks = r.looks.size;
  return r;
});
ok('the same seed gives the same house', plans.same);
ok('and the same again with the wishes it came from', plans.again, plans.why);
ok('from three storeys or fewer to seven or more', plans.floors[0] <= 3 && plans.floors[1] >= 7, plans.floors.join(' to '));
ok('at least twenty-four geometries', plans.shapes >= 24, `${plans.shapes} geometries of ${plans.kinds} kinds and ${plans.looks} different houses in 600 plans`);
ok('a width asked for is a width had', plans.wide === 0, `${plans.wide} out`);
ok('a kind asked for is a kind had', plans.asked === 0);
ok('doors are in the front, and a person fits through', plans.doors === 0, `${plans.doors}`);
ok('a row fills its length to the centimetre', plans.rowOff === 0 && plans.empty === 0, `${plans.rowOff} of ${plans.n} short, ${plans.empty} empty`);
ok('and no two neighbours are of one shape', plans.twins === 0, `${plans.twins}`);
ok('all of the house is solid, whichever way it stands', plans.hollow === 0, `${plans.hollow}`);
ok('and nothing is beyond what the plan says', plans.out === 0 && plans.over === 0, `${JSON.stringify(plans.who)}, ${plans.over}`);
ok('in pieces small enough for the chunk that owns them', plans.big === 0, `${plans.big}`);

/* -------------------------------------------------------------------- the city */
console.log('\n== the city ==');
const city = await page.evaluate(() => {
  const E = window.__EMEEM__, T = window.__T, W = E.world, r = { seen: 0, hollow: 0, kinds: new Set(), stuck: [], cars: 0, tight: [], before: [] };
  // The falls hide the city. Nothing of it may be drawn from this side of them.
  for (const [x, z] of [[0, 0], [0, -165], [4, -236], [0, -270]]) { T.stand(x, z); const h = T.houses(); if (h.calls) r.before.push(`${z}: ${h.calls}`); }
  const hit = [];
  for (const z0 of [-328, -712, -1096]) {
    for (const x0 of [-64, 0, 64]) {
      T.stand(x0, z0 - 12); T.stand(x0, z0 - 50);
      // Where houses stand: as drawn, and as felt.
      for (const { x, z, p } of T.here(x0, z0 - 50)) {
        if (Math.hypot(x - x0, z - z0 + 50) > 60) continue;
        r.seen++; r.kinds.add(p.kind);
        W.queryAABB({ x: x - 1.5, y: 0.4, z: z - 1.5 }, { x: x + 1.5, y: 1.4, z: z + 1.5 }, hit);
        if (!hit.length) r.hollow++;
        // Nothing grows out of a front room.
        for (const c of E.cars ? E.cars.debug().cars : []) if (Math.abs(c.x - x) < 4.5 && Math.abs(c.z - z) < 4.5) r.cars++;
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

/* ------------------------------------------------------------------- no twins */
console.log('\n== no two alike ==');
const twins = await page.evaluate(() => {
  const T = window.__T, r = { places: 0, pairs: 0, same: [], side: [], shapes: new Set(), houses: new Map(), few: [], nearest: [1e9, 0] };
  // Two hundred places along three cities, up and down every avenue.
  for (let i = 0; i < 200; i++) {
    const band = [-322, -706, -1090][i % 3], t = Math.floor(i / 3) / 67, x = [-64, -32, 0, 32, 64][i % 5] + ((i * 7) % 9) - 4, z = band - t * 102;
    const all = T.here(x, z).map((h) => ({ ...h, d: Math.hypot(h.x - x, h.z - z) })).sort((a, b) => a.d - b.d), near = all.slice(0, 30);
    r.places++; if (near.length < 30) r.few.push(near.length); else { r.nearest[0] = Math.min(r.nearest[0], near[29].d); r.nearest[1] = Math.max(r.nearest[1], near[29].d); }
    for (const h of near) { r.shapes.add(`${h.p.kind} ${h.p.shape}`); r.houses.set(`${h.x.toFixed(1)},${h.z.toFixed(1)}`, 1); }
    for (let a = 0; a < near.length; a++) for (let b = a + 1; b < near.length; b++) {
      const A = near[a], B = near[b]; r.pairs++;
      if (A.p.kind !== B.p.kind || A.p.shape !== B.p.shape) continue;
      const where = `${A.p.kind} ${A.p.shape} at ${A.x.toFixed(0)},${A.z.toFixed(0)} and ${B.x.toFixed(0)},${B.z.toFixed(0)}`;
      if (A.p.row === B.p.row) { if (!r.same.includes(where)) r.same.push(where); }
      // Side by side: looking the same way out of one front line, and no room between them.
      if (Math.abs(A.f[0] - B.f[0]) + Math.abs(A.f[1] - B.f[1]) < 0.1 && Math.min(Math.abs(A.x - B.x), Math.abs(A.z - B.z)) < 1.2 && Math.hypot(A.x - B.x, A.z - B.z) < (A.p.w + B.p.w) / 2 + 1.5 && !r.side.includes(where)) r.side.push(where);
    }
  }
  return { ...r, shapes: r.shapes.size, houses: r.houses.size };
});
ok('thirty houses stand round each of two hundred places', twins.few.length < 20, `${twins.houses} houses looked at, the thirtieth ${twins.nearest.map((d) => d.toFixed(0)).join(' to ')} m off; fewer at ${twins.few.length} places`);
ok('no two of them share both geometry and colours', twins.same.length === 0, `${twins.pairs} pairs; ${twins.same.length} alike ${twins.same.slice(0, 4).join('; ')}`);
ok('and never the same geometry side by side', twins.side.length === 0, `${twins.side.length} ${twins.side.slice(0, 4).join('; ')}`);
ok('at least twenty-four geometries stand in the streets', twins.shapes >= 24, `${twins.shapes}`);

const climb = await page.evaluate(() => {
  const E = window.__EMEEM__, T = window.__T, out = [], hit = [], CS = 32;
  for (const cz of [-11, -12, -13, -23, -24, -25]) for (let cx = -3; cx < 3; cx++) {
    const x = cx * CS, z = cz * CS; T.here(x + CS / 2, z + CS / 2, CS * 1.5);
    if (T.biome[`${cx},${cz}`] !== 3) continue;      // where the town frays out into the beach, some are beach
    E.world.queryAABB({ x, y: 0.3, z }, { x: x + CS, y: 40, z: z + CS }, hit);
    const mine = hit.filter((c) => { const m = (c.min.x + c.max.x) / 2, n = (c.min.z + c.max.z) / 2; return m >= x && m < x + CS && n >= z && n < z + CS; });
    const tall = (c) => c.max.y - (c.on || 0);      // from the sidewalk, if it stands on one
    const up = mine.filter((c) => tall(c) >= 0.5 && tall(c) <= 2.35 && c.max.x - c.min.x >= 1.4 && c.max.z - c.min.z >= 1.4);
    out.push({ at: `${cx},${cz}`, n: up.length, low: up.filter((c) => tall(c) <= 1.525).length });
  }
  return out;
});
ok('something to climb on in every part of the city', climb.length > 30 && climb.every((c) => c.n >= 4), `${climb.length} chunks: ${climb.map((c) => c.n).join(' ')}; within one hop ${climb.map((c) => c.low).join(' ')}`);

/* ------------------------------------------------------------------ the budget */
console.log(`\n== the budget, tier ${tier}${desk ? ', a computer' : ''} ==`);
const LIMIT = desk ? { calls: 600, tris: 1.2e6, bt: 600000 } : { calls: 320, tris: 370000, bt: 130000 };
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

/* ------------------------------------------------- what stands behind what */
console.log('\n== what is left out because something stands before it ==');
const behind = await page.evaluate(() => {
  const E = window.__EMEEM__, T = window.__T, H = T.H, gl = E.engine.renderer.getContext(), cam = E.ctx.camera, r = { places: 0, saved: 0, of: 0, off: 0, worst: '', worstN: 0 };
  const shot = () => { E.engine.render(); E.engine.render(); gl.bindFramebuffer(gl.FRAMEBUFFER, null); const a = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4); gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, a); return a; };
  const list = (on) => { H.hiding = on; E.world.refreshProps(); E.world.refreshProps(); };
  // The lists are good for two and a half metres, and for a jump. So the camera goes there and looks again.
  for (const [x, z] of [[0, -334], [-60, -334], [32, -345], [-32, -372], [0, -716], [-32, -740], [32, -1100], [0, -1128]]) {
    T.stand(x, z, 'day', 3);
    for (const [a, b, c] of [[0, 0, 0], [2.3, 0, -1], [-2.3, 2.4, -2]]) {
      const look = (on) => { list(on); cam.position.x += a; cam.position.y += b; cam.position.z += c; cam.updateMatrixWorld(); const s = shot(), n = E.engine.gpu.triangles; cam.position.x -= a; cam.position.y -= b; cam.position.z -= c; cam.updateMatrixWorld(); return [n, s]; };
      const [n0, all] = look(false), [n1, some] = look(true); let off = 0;
      for (let i = 0; i < all.length; i += 4) if (Math.abs(all[i] - some[i]) + Math.abs(all[i + 1] - some[i + 1]) + Math.abs(all[i + 2] - some[i + 2]) > 24) off++;
      r.places++; r.size = all.length / 4; r.saved += n0 - n1; r.of += n0; r.off += off; if (off > r.worstN) { r.worstN = off; r.worst = `${x},${z} moved ${a},${b},${c}`; }
    }
  }
  H.hiding = true;
  return r;
});
// (Two houses that touch do so within a hair, and through it a pixel or two of the next street came.)
ok('nobody is left out who could be seen', behind.worstN <= 24, `${behind.off} pixels of ${behind.places * behind.size} in ${behind.places} pictures${behind.worst ? `, most at ${behind.worst}: ${behind.worstN}` : ''}`);
ok('and it is worth it', behind.saved > behind.of * 0.06, `${Math.round(behind.saved / behind.of * 100)} % of all triangles`);

/* ------------------------------------------------------- the thirteen points */
console.log('\n== the thirteen points: what is switched off is missed ==');
await page.setViewportSize({ width: 422, height: 195 });
const points = await page.evaluate(async (tier) => {
  const E = window.__EMEEM__, T = window.__T, H = T.H, R = E.engine.renderer, gl = R.getContext(), THREE = E.ctx.THREE, r = {};
  E.engine.resize();
  // (Three times: how soft a shadow is comes from the frame before, and the puddles show that one frame later still.)
  const shot = () => { E.engine.render(); E.engine.render(); E.engine.render(); gl.bindFramebuffer(gl.FRAMEBUFFER, null); const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, a = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a); return a; };
  const mesh = H.mesh, U = () => R.properties.get(H.material).uniforms;
  /** Mean difference over the pixels of a mask, and how many of them differ at all. */
  const diff = (a, b, on) => { let t = 0, n = 0, m = 0; for (let i = 0; i < on.length; i++) { if (!on[i]) continue; const j = i * 4, d = (Math.abs(a[j] - b[j]) + Math.abs(a[j + 1] - b[j + 1]) + Math.abs(a[j + 2] - b[j + 2])) / 3; t += d; m++; if (d > 1.5) n++; } return m ? { mean: +(t / m).toFixed(2), share: +(n / m * 100).toFixed(1), of: m } : { mean: 0, share: 0, of: 0 }; };
  const mask = () => { const n = mesh.sun.n; mesh.sun.n = 0; const a = shot(); mesh.visible = false; const b = shot(); mesh.visible = true; mesh.sun.n = n; const on = new Uint8Array(a.length / 4); for (let i = 0; i < on.length; i++) on[i] = Math.abs(a[i * 4] - b[i * 4]) + Math.abs(a[i * 4 + 1] - b[i * 4 + 1]) + Math.abs(a[i * 4 + 2] - b[i * 4 + 2]) > 18 ? 1 : 0; return { a: shot(), on }; };
  const swap = (values, f) => { const u = U(), was = {}; for (const k in values) { was[k] = u[k]; u[k] = { value: values[k] }; } const x = f(); for (const k in was) u[k] = was[k]; return x; };
  const grey = (v) => { const t = new THREE.DataTexture(new Uint8Array(v), 1, 1, THREE.RGBAFormat); t.needsUpdate = true; return t; };

  // The relief of the walls, its roughness and its crevices lie in one picture. Here it is small, and each of the three flattened in turn.
  const files = [...new Set(performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /city\/\w+_n\.webp/.test(n) && !/bits_n/.test(n)))], S = 128;
  const base = new Uint8Array(S * S * 4 * files.length), c = Object.assign(document.createElement('canvas'), { width: S, height: S }).getContext('2d', { willReadFrequently: true });
  for (let i = 0; i < files.length; i++) { const im = new Image(); im.src = files[i]; await im.decode(); c.globalCompositeOperation = 'copy'; c.drawImage(im, 0, 0, S, S); base.set(c.getImageData(0, 0, S, S).data, i * S * S * 4); }
  const wall = (f) => { const d = base.slice(); if (f) for (let i = 0; i < d.length; i += 4) f(d, i); const t = new THREE.DataArrayTexture(d, S, S, files.length); t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; };
  const W0 = wall(), W2 = wall((d, i) => { d[i] = d[i + 1] = 128; }), W3 = wall((d, i) => { d[i + 2] = 205; }), W4 = wall((d, i) => { d[i + 3] = 255; });

  T.stand(0, -334, 'day', 12);
  const { a, on } = mask();
  r.again = diff(a, shot(), on);
  r.noise = diff(a, swap({ tNoise: grey([128, 128, 128, 128]) }, shot), on);
  const w0 = swap({ tWallN: W0 }, shot);
  r.normal = diff(w0, swap({ tWallN: W2 }, shot), on);
  r.rough = diff(w0, swap({ tWallN: W3 }, shot), on);
  r.crevice = diff(w0, swap({ tWallN: W4 }, shot), on);
  r.wet = diff(a, swap({ uWetK: new THREE.Vector4(1, 1, 1, 1) }, shot), on);
  { // Shade baked into the corners of the pieces: take it all away.
    const D = mesh.geometry.attributes.aDirt, was = D.array.slice(), K = mesh.geometry.attributes.aKind.array;
    for (let i = 0; i < D.count; i++) if (K[i * 4] < 32.5 || K[i * 4] === 35) D.array[i * 4] = 255;
    D.needsUpdate = true; r.baked = diff(a, shot(), on); D.array.set(was); D.needsUpdate = true;
  }
  const g = grey([128, 128, 128, 255]);
  r.sky = diff(a, swap({ skyPA: g, skyPB: g, tLightA: g, tLightB: g }, shot), on);
  mesh.receiveShadow = false; r.shade = diff(a, shot(), on); mesh.receiveShadow = true;
  r.thrown = mesh.sun.n;
  // Colour: what a card held against the wall would say, and what reaches the eye.
  const L = H.looks.data, P = { dark: 1, light: 0, brick: 0 }, eye = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
  for (let i = 0; i < L.length; i += 4) { const hi = Math.max(L[i], L[i + 1], L[i + 2]), lo = Math.min(L[i], L[i + 1], L[i + 2]); if (!hi && !L[i + 3]) continue; P.dark = Math.min(P.dark, hi); P.light = Math.max(P.light, hi); if ([0, 1, 8].includes((i / 4) % 16)) P.brick = Math.max(P.brick, (eye(hi) - eye(lo)) / eye(hi)); }
  r.palette = P;
  { const sat = []; let bright = 0, n = 0; for (let i = 0; i < on.length; i++) if (on[i]) { const hi = Math.max(a[i * 4], a[i * 4 + 1], a[i * 4 + 2]), lo = Math.min(a[i * 4], a[i * 4 + 1], a[i * 4 + 2]); n++; if (hi > 40) sat.push((hi - lo) / hi); if (lo > 245) bright++; } sat.sort((x, y) => x - y); r.seen = { sat95: +sat[Math.floor(sat.length * 0.95)].toFixed(2), mid: +sat[Math.floor(sat.length * 0.5)].toFixed(2), burnt: +(bright / n * 100).toFixed(2) }; }
  { // The edges: how far the picture is from the same one made of nine times the pixels, as a share of what it changes by from pixel to pixel.
    const w = gl.drawingBufferWidth, dpr = R.getPixelRatio(); R.setPixelRatio(dpr * 3); const big = shot(), W = gl.drawingBufferWidth, t = new Float32Array(a.length); R.setPixelRatio(dpr); shot();
    for (let i = 0; i < big.length / 4; i++) { const q = (Math.floor(Math.floor(i / W) / 3) * w + Math.floor((i % W) / 3)) * 4; for (let k = 0; k < 3; k++) t[q + k] += big[i * 4 + k] / 9; }
    const torn = (sel) => { let e = 0, s2 = 0; for (let i = 0; i < on.length - 1; i++) { if (on[i] !== sel || on[i + 1] !== sel) continue; const j = i * 4; for (let k = 0; k < 3; k++) { const d = a[j + k] - t[j + k], v = t[j + 4 + k] - t[j + k]; e += d * d; s2 += v * v; } } return s2 ? +Math.sqrt(e / s2).toFixed(2) : 0; };
    r.torn = { houses: torn(1), rest: torn(0) };
  }
  { // One shape giving way to the next: walk on until somebody starts to, then look at every thirtieth and sixtieth of a second of it.
    const at = mesh.at, coming = () => { let n = 0; for (let i = 0; i < mesh.slots; i++) { const k = Math.floor(at[i * 16 + 7]); if (k < 64) n++; } return n; };
    T.stand(0, -345, 'day', 12); const t0 = mesh.made; mesh.made = t0 - 5; const rest = shot(); mesh.made = t0;
    r.rest = { half: coming(), d: diff(rest, shot(), new Uint8Array(rest.length / 4).fill(1)) };
    // (The first that does may be round a corner: then the next.)
    const look = (t) => { const now = mesh.made; mesh.made = now - t; const x = shot(); mesh.made = now; return x; };
    let n = 0, first, on, whole = 0, where = 0, made = -1;
    for (let k = 0, tries = 0; k < 400 && tries < 12 && where < 100; k++) {
      E.state.player.pos.z -= 0.25; T.calm(); T.step(); if (mesh.made === made || !(n = coming())) continue;
      tries++; made = mesh.made; first = look(0); const last = look(1); on = new Uint8Array(first.length / 4);
      for (let i = 0; i < on.length; i++) { const j = i * 4; on[i] = Math.abs(first[j] - last[j]) + Math.abs(first[j + 1] - last[j + 1]) + Math.abs(first[j + 2] - last[j + 2]) > 9 ? 1 : 0; }
      ({ mean: whole, of: where } = diff(first, last, on));
    }
    const worst = (fps) => { let was = first, w = 0; for (let t = 1 / fps; t < 0.37; t += 1 / fps) { const x = look(t); w = Math.max(w, diff(was, x, on).mean); was = x; } return +(w / whole * 100).toFixed(0); };
    r.turn = { n, whole, where, at30: worst(30), at60: worst(60) };
  }
  // Puddles in the rain: the houses stand in them on their heads.
  { S_(E).weather = 'rain'; T.stand(3, -372, 'day', 12); S_(E).weather = 'rain'; for (let i = 0; i < 3; i++) { S_(E).weather = 'rain'; T.calm(); T.step(1 / 30, true); } const x = shot(), all = new Uint8Array(x.length / 4).fill(1), n = mesh.pool.n; mesh.pool.n = 0; r.puddle = { ...diff(x, shot(), all), runs: n }; mesh.pool.n = n; S_(E).weather = 'clear'; }
  // After dark: light that comes through curtains, and the glow round the lamps.
  T.stand(0, -352, 'night', 12);
  { const m = mask(); r.through = diff(m.a, swap({ uThru: 0 }, shot), m.on); }
  const B = H.breath, all = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight).fill(1);
  r.halo = { n: B ? B.count.lamps : 0, d: { mean: 0, share: 0 } };
  if (B) { const x = shot(); B.mesh.visible = false; r.halo.d = diff(x, shot(), all); B.mesh.visible = true; }
  // And smoke, wherever there is some.
  r.smoke = { n: 0, d: { mean: 0, share: 0 }, places: 0 };
  for (const [x, z] of [[0, -334], [0, -352], [-32, -340], [32, -345], [0, -716], [-32, -740], [32, -740]]) { T.stand(x, z, 'day', 3); const n = B ? B.count.pots : 0; if (!n) continue; r.smoke.places++; const y = shot(); B.mesh.visible = false; const d = diff(y, shot(), all); B.mesh.visible = true; if (d.share > r.smoke.d.share) r.smoke = { ...r.smoke, n, d }; }
  return r;
  function S_(e) { return e.state.env; }
}, tier);
const say = (d) => `${d.mean} of 255 on the average, ${d.share} % of the pixels`;
const low = tier === 0, missed = (d, mean = 0.25, share = 3) => d.mean >= mean && d.share >= share;
ok('the same frame twice is the same frame', points.again.mean === 0, say(points.again));
ok(' 1 noise', low || missed(points.noise), low ? 'left out on the lowest level' : say(points.noise));
ok(' 2 relief', missed(points.normal), say(points.normal));
ok(' 3 roughness, by the texel', low || missed(points.rough, 0.05, 0.5), low ? 'left out on the lowest level' : say(points.rough)); ok(' 3 and the rain changes it', missed(points.wet, 1, 20), say(points.wet));
ok(' 4 shade in the joints', missed(points.crevice), say(points.crevice)); ok(' 4 and in the corners', missed(points.baked), say(points.baked));
ok(' 5 the measured sky, in the panes and on the walls', missed(points.sky, 1, 20), say(points.sky));
ok(' 6 shadows fall on them, and they throw some', missed(points.shade, 0.1, 1) && points.thrown > 0, `${say(points.shade)}; ${points.thrown} stretches thrown`);
ok(' 7 they stand in the puddles', tier < 2 || missed(points.puddle, 0.1, 1), tier < 2 ? 'no mirror on this level' : say(points.puddle));
ok(' 8 light through curtains', low || missed(points.through, 0.05, 0.5), low ? 'left out on the lowest level' : say(points.through));
ok(' 9 smoke and steam, each out of something', low || (points.smoke.n > 0 && points.smoke.d.share > 0.05), low ? 'left out on the lowest level' : `at ${points.smoke.places} of 7 places; ${say(points.smoke.d)}`);
ok('10 halos round the lamps', low || (points.halo.n > 0 && points.halo.d.share > 0.1), low ? 'left out on the lowest level' : `${points.halo.n} lamps; ${say(points.halo.d)}`);
ok('11 colours a real wall can have', points.palette.light < 0.72 && points.palette.brick < 0.6 && points.seen.sat95 < 0.72 && points.seen.burnt < 1, `lightest ${points.palette.light.toFixed(2)}, darkest ${points.palette.dark.toFixed(3)}, strongest wall ${points.palette.brick.toFixed(2)}; on screen saturation ${points.seen.mid}, at most ${points.seen.sat95} for 95 %, ${points.seen.burnt} % burnt out`);
ok('12 nobody stands there half changed', points.rest.half === 0 && points.rest.d.mean === 0, `${points.rest.half} pieces; ${say(points.rest.d)}`);
ok('12 and the change goes by in small steps', points.turn.n > 0 && points.turn.where > 100 && points.turn.at30 <= 25 && points.turn.at60 <= 15, `${points.turn.n} pieces at once, ${points.turn.where} pixels that change by ${points.turn.whole} of 255; the largest step is ${points.turn.at30} % of it at 30 frames a second, ${points.turn.at60} % at 60`);
ok('12 their edges are as clean as the street they stand in', points.torn.houses > 0 && points.torn.houses <= points.torn.rest * 1.1, `off by ${points.torn.houses} of its contrast from a picture of nine times the pixels, the street by ${points.torn.rest}`);
console.log('        13 sharp on the move: tools/lens.mjs judges the city against sixteen times the pixels');

/* ------------------------------------------------------------------- the snow */
console.log('\n== winter: what lies on them ==');
const winter = await page.evaluate(async () => {
  const E = window.__EMEEM__, T = window.__T, S = E.state, H = T.H, mesh = H.mesh, R = E.engine.renderer, gl = R.getContext(), THREE = E.ctx.THREE, r = {};
  const g = mesh.geometry, L = g.attributes.aLip, N = g.attributes.normal, K = g.attributes.aKind.array, GLASS = [33, 34, 37, 39];
  r.lids = r.steep = r.glass = 0;
  for (let i = 0; i < L.count; i++) if (L.getX(i) > 0) { r.lids++; if (GLASS.includes(K[i * 4])) r.glass++; }
  // Whatever three corners are all covered is the top of something, or a hand's breadth of the end of it.
  const I = g.index.array, P = g.attributes.position;
  for (let i = 0; i < I.length; i += 3) if (L.getX(I[i]) > 0 && L.getX(I[i + 1]) > 0 && L.getX(I[i + 2]) > 0 && N.getY(I[i]) < 0.35) { const y = [0, 1, 2].map((k) => P.getY(I[i + k])); if (Math.max(...y) - Math.min(...y) > 0.1) r.steep++; }
  const shot = () => { E.engine.render(); E.engine.render(); E.engine.render(); gl.bindFramebuffer(gl.FRAMEBUFFER, null); const a = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4); gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, a); return a; };
  const at = (x, z, weather, time) => { const env = S.env; T.stand(x, z, time, 3); env.weather = weather; for (let i = 0; i < 12; i++) { env.weather = weather; T.calm(); T.step(); } env.weather = weather; for (let i = 0; i < 3; i++) { T.calm(); T.step(1 / 30, true); } };
  const mask = () => { const a = shot(); mesh.visible = false; const b = shot(); mesh.visible = true; const on = []; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24) on.push(i); return { a, on }; };
  const without = (f) => { const u = R.properties.get(H.material).uniforms, was = u.uSnowK; u.uSnowK = { value: new THREE.Vector4(0, 0, 0, 0) }; const x = f(); u.uSnowK = was; return x; };
  const count = (a, b, on) => { let up = 0, n = 0; for (const i of on) { const d = a[i] + a[i + 1] + a[i + 2] - b[i] - b[i + 1] - b[i + 2]; if (Math.abs(d) > 18) { n++; if (d > 0) up++; } } return { share: +(n / on.length * 100).toFixed(1), up: n ? +(up / n * 100).toFixed(0) : 0 }; };
  // Where in the stock the heaps lie, and how many of them are in the picture.
  const heaps = []; for (const p of Object.values(H.parts)) for (const runs of p.g) for (const q of runs) if (q[0] >= 256) { heaps.push(q[1] * 4, q[2] * 4); r.kinds = (r.kinds || 0) + 1; }
  const lain = () => { let n = 0; const m = mesh.main; for (let i = 0; i < m.n; i++) if (heaps.some((a) => a >= m.starts[i] && a < m.starts[i] + m.counts[i] * 4)) n++; return n; };
  at(0, -334, 'snow', 'day'); { const { a, on } = mask(); r.day = count(a, without(shot), on); r.slid = lain(); }
  at(0, -334, 'clear', 'day'); { const { a, on } = mask(); r.summer = count(a, without(shot), on); r.bare = lain(); }
  return r;
});
ok('snow lies on what faces up, and on no glass', winter.lids > 2000 && winter.steep === 0 && winter.glass === 0, `${winter.lids} corners; ${winter.steep} covered sides, ${winter.glass} on glass`);
ok('a snowy day shows on the houses, and makes them lighter', winter.day.share > 4 && winter.day.up > 80, `${winter.day.share} % of their pixels, ${winter.day.up} % of those lighter`);
ok('and a dry one does not', winter.summer.share === 0, `${winter.summer.share} %`);
ok('it is heaped against the walls only in winter', tier === 0 || (winter.kinds > 0 && winter.slid > 8 && winter.bare === 0), tier === 0 ? 'no heaps on the lowest level' : `${winter.kinds} of them in stock; ${winter.slid} in the picture, and ${winter.bare} on a dry day`);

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
