/**
 * EMEEM - the road between the places, in the real game.
 *
 * tools/seams-node.mjs holds world/coast.js and world/way.js to their numbers. This asks the
 * picture and the feet: does the graphics chip draw the same shore and the same wall that you
 * walk on, is there ever more than one horizon in the sky, do you get through every border
 * without a thought, and he behind you, does each thing stand in its own country, is there
 * nothing of the town before the falls, and what does it all cost.
 *
 * As in ice.mjs the frame loop is held and handed its clock by this file.
 *
 * Usage: node tools/seams.mjs [--url http://127.0.0.1:4199/] [--only parts]
 *        parts: twins,sky,stand,run,car,him,falls,cost
 */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { FIELD_PARS } from '../src/world/ground.js';
import { COVE_HALF, beachIndex, coveAt, coveField, wetAt, waterBy } from '../src/world/coast.js';
import { WAY_PARS, FRONT, GATES, GATE_HALF, PARK_AT, pathHalf, pathX, placeAt, wayAt } from '../src/world/way.js';

const arg = (n) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : ''; };
const URL_ = arg('--url') || 'http://127.0.0.1:4199/';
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
      /** Nails a value down that is written again every frame. Call what it returns to let go. */
      nail(o, k, v) { const was = o[k]; Object.defineProperty(o, k, { get: () => v, set() {}, configurable: true, enumerable: true }); return () => Object.defineProperty(o, k, { value: was, writable: true, configurable: true, enumerable: true }); },
      /** The same for what is faint: eight pictures laid over each other, so that the grain in them goes. */
      faint(off, on, least) {
        const mean = () => { let A = null; for (let k = 0; k < 8; k++) { const p = T.shot(); A ??= new Float32Array(p.length / 4); for (let i = 0; i < A.length; i++) A[i] += (p[i * 4] + p[i * 4 + 1] + p[i * 4 + 2]) / 24; } return A; };
        const a = mean(); off(); const b = mean(); on(); const end = Math.floor(T.h * 0.66) * T.w;
        let n = 0; for (let i = 0; i < end; i++) if (Math.abs(a[i] - b[i]) > least) n++; return +(n / end * 100).toFixed(3);
      },
      named: (n) => E.engine.scene.getObjectByName(n),
      key(code, down) { window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: code, bubbles: true })); },
      keys(...on) { for (const c of ['KeyW', 'KeyA', 'KeyS', 'KeyD']) T.key(c, on.includes(c)); },
      far: false,
    };
  });
  return page;
}

const road = { weather: 'seasons', time: 'day' };
/** The borders past the falls that a good run reaches: what ends there, and the z of it in the middle of the road. */
const EDGES = [['beach to city', -712], ['city to forest', -796], ['forest to mountain', -904], ['mountain to beach', -1000], ['beach to city', -1096], ['city to forest', -1180], ['forest to mountain', -1288], ['mountain to lake', -1384], ['lake to city', -1480], ['city to forest', -1564], ['mountain to beach', -1768], ['beach to city', -1864], ['mountain to beach', -2152], ['beach to city', -2248]];

/* ------------------------------------------------- the picture and the feet */
if (part('twins')) {
  console.log('\n== the picture means the same lines as the feet ==');
  const page = await browser.newPage();
  const by = { x: 0, z: 0, n: 0, side: 0, r: 0 }, w = {}; const ask = [];
  for (const z0 of [-1048, -1096, -1180, -1432, -1480, -1816, -2200]) { waterBy(z0, road, by); for (let i = 0; i < 400; i++) ask.push([((i * 37) % 200) - 100, z0 + ((i * 53) % 120) - 60, by.x, by.z, by.side]); }
  const got = await page.evaluate(({ pars, ask }) => {
    const c = document.createElement('canvas'), gl = c.getContext('webgl2'), sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, `#version 300 es\nin vec4 a; in float s; out vec4 v; ${pars}\nvoid main(){ v = vec4( lakeField( a.xy ), wayField( a.xy, lakeField( a.xy ) ).xy, wayPath( a.x, 20.0 ) ); gl_Position = vec4( 0.0 ); }`.replace('uniform vec4 uLake;', '#define uLake vec4( a.zw, 0.0, 0.0 )').replace('uniform float uCove;', '#define uCove s').replace('uniform float uRoad;', '#define uRoad 1.0')));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float; out vec4 o; void main(){ o = vec4( 1.0 ); }'));
    gl.transformFeedbackVaryings(p, ['v'], gl.INTERLEAVED_ATTRIBS); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); gl.useProgram(p);
    const buf = (name, n, a) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(a), gl.STATIC_DRAW); const l = gl.getAttribLocation(p, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 0, 0); };
    buf('a', 4, ask.flatMap((q) => q.slice(0, 4))); buf('s', 1, ask.map((q) => q[4]));
    const out = gl.createBuffer(); gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, out); gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, ask.length * 16, gl.STREAM_READ); gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, out);
    gl.enable(gl.RASTERIZER_DISCARD); gl.beginTransformFeedback(gl.POINTS); gl.drawArrays(gl.POINTS, 0, ask.length); gl.endTransformFeedback(); gl.finish();
    const r = new Float32Array(ask.length * 4); gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, r); return [...r];
  }, { pars: FIELD_PARS + WAY_PARS, ask });
  let sea = 0, line = 0, park = 0, path = 0;
  ask.forEach(([x, z, , , side], i) => {
    const r = beachIndex(z);
    if (side && coveAt(z, road)) sea = Math.max(sea, Math.abs(Math.min(got[i * 4], COVE_HALF) - Math.min(coveField(x, z, r), COVE_HALF)));
    wayAt(x, z, w);
    if (w.on > -50 && w.on < 84) line = Math.max(line, Math.abs(got[i * 4 + 1] - w.town));
    park = Math.max(park, Math.abs(got[i * 4 + 2] - w.park));
    // (Half way between two gates it is a toss of the coin which is the nearer, and no path is anywhere near.)
    path = Math.max(path, Math.abs(Math.max(got[i * 4 + 3], -8) - Math.max(pathHalf(20) - Math.abs(x - pathX(x, 20)), -8)));
  });
  ok('the chip draws the shore where the water begins', sea < 0.02, `${(sea * 100).toFixed(2)} cm apart at the most, ${ask.length} places`);
  ok('and the wall, the kerb and the paths where they are', line < 0.02 && park < 0.02 && path < 0.02, `${(line * 100).toFixed(2)}, ${(park * 100).toFixed(2)} and ${(path * 100).toFixed(2)} cm`);
  await page.close();
}

const page = ['sky', 'stand', 'run', 'car', 'him', 'falls', 'cost'].some(part) ? await open(2) : null;

/* ------------------------------------------------------------- one horizon */
if (part('sky')) {
  console.log('\n== never two horizons at once ==');
  const r = await page.evaluate((EDGES) => {
    const T = window.__T, E = window.__EMEEM__, out = [];
    // The dome by itself: everything else is taken out of the picture, and the film with it.
    const P = E.engine.lens ? E.engine.lens.post : null, was = P && { ...P.on };
    const sharp = () => {
      const sky = T.named('sky'); const off = [];
      E.engine.scene.traverse((o) => { if (o !== sky && o.visible && (o.isMesh || o.isPoints || o.isSprite)) { off.push(o); o.visible = false; } });
      if (P) for (const k of ['ao', 'air', 'glow', 'film']) P.on[k] = false;
      const px = T.shot(); off.forEach((o) => { o.visible = true; }); if (P) Object.assign(P.on, was);
      // How much there is to see just above the horizon: neighbours that are not alike.
      let n = 0, all = 0; const y0 = Math.floor(T.h * 0.52), y1 = Math.floor(T.h * 0.80);
      for (let y = y0; y < y1; y += 2) for (let x = 4; x < T.w - 4; x += 2) { const i = (y * T.w + x) * 4, j = i + 16; n += Math.abs(px[i] + px[i + 1] + px[i + 2] - px[j] - px[j + 1] - px[j + 2]) / 3; all++; }
      return n / all;
    };
    for (const [name, z] of EDGES) {
      const row = { name, z, at: [] };
      for (let d = 48; d >= -42; d -= 6) { T.stand(0, z + d, 'seasons', 'day', 4); const L = E.engine.look; row.at.push([d, +L.w.toFixed(2), +sharp().toFixed(2)]); }
      out.push(row);
    }
    return out;
  }, EDGES.filter((e, i) => [0, 1, 2, 3, 4, 8].includes(i)));
  // The grain of the film alone makes 1.0 to 1.7 of it; a horizon with something on it 2.5 to 8. (The
  // storm has none: its clouds are as soft as the mist, so it can't be measured against its own.)
  const MIST = 1.9;
  for (const e of r) {
    const m = [...e.at].filter((a) => a[1] > 0).sort((a, b) => Math.abs(a[1] - 0.5) - Math.abs(b[1] - 0.5))[0][2];
    ok(`${e.name} at ${e.z}: between the one and the other there is nothing in the sky but haze`, m < MIST, `${m}; on the way ${e.at.map((a) => `${a[0]}:${a[1]}/${a[2]}`).join(' ')}`);
  }
}

/* ------------------------------------------------ everything in its own place */
if (part('stand')) {
  console.log('\n== each thing in its own country ==');
  const r = await page.evaluate((EDGES) => {
    const T = window.__T, E = window.__EMEEM__, out = [];
    for (const [, z] of EDGES) {
      T.stand(0, z + 20, 'seasons', 'day', 40);
      const seen = [];
      T.named('props').traverse((m) => { if (!m.isInstancedMesh || !m.count) return; const k = m.name.split(' ')[0]; if (!/^(wall|post|rail|dune|lamp|bench)/.test(k)) return; const a = m.instanceMatrix.array; for (let i = 0; i < m.count; i++) seen.push([k, a[i * 16 + 12], a[i * 16 + 14], Math.hypot(a[i * 16], a[i * 16 + 2])]); });
      // A house is where you run into one (world/buildings.js draws them all as one thing): its corners, and its middle.
      for (const c of E.world.colliders) if (c.home) for (const [x, z] of [[c.min.x, c.min.z], [c.max.x, c.min.z], [c.min.x, c.max.z], [c.max.x, c.max.z]]) seen.push(['home', x, z]);
      const tall = E.world.colliders.filter((c) => c.max.y > 4).map((c) => [(c.min.x + c.max.x) / 2, (c.min.z + c.max.z) / 2, (c.max.x - c.min.x) / 2]);
      // Where a bench is there is something to run into, and a street cover lies in a street.
      const bench = seen.filter((a) => a[0] === 'bench' && Math.hypot(a[1] - E.state.player.pos.x, a[2] - E.state.player.pos.z) < 40)
        .map(([, x, z]) => [x, z, E.world.colliders.some((c) => c.min.x < x && c.max.x > x && c.min.z < z && c.max.z > z && c.max.y > 0.5)]);
      E.state.levelIndex = 9; for (let i = 0; i < 20; i++) { T.him(); T.step(); }      // the covers only come further into a run
      const vents = E.hazards.spots.filter((s) => s.active && s.kind === 'vents').map((s) => [s.x, s.z]);
      out.push({ z, seen, tall, bench, vents });
    }
    return out;
  }, EDGES);
  const w = {}; let houses = 0, lost = 0, wet = 0, front = 0, walls = 0, offWall = 0, rails = 0, seats = 0, ghosts = 0, vents = 0, astray = 0;
  for (const e of r) {
    for (const [k, x, z] of e.seen) {
      wayAt(x, z, w);
      if (k === 'home') { houses++; if (placeAt(x, z) !== 3 || w.town < FRONT + 3 || w.park > -3) lost++; }
      if (k !== 'dune' && wetAt(x, z, road) > 0) wet++;
      if (k === 'wall') { walls++; if (Math.abs(w.town - 0.36) > 0.6) offWall++; }
      if (k === 'rail') rails++;
      if (k === 'lamp' && w.town > 0 && w.town < FRONT) front++;
    }
    for (const [x, z] of e.tall) if (wetAt(x, z, road) > 0) wet++;
    for (const [x, z, solid] of e.bench) { wayAt(x, z, w); if (w.town > 0 && w.town < FRONT || w.park > 0) { seats++; if (!solid) ghosts++; } }
    for (const [x, z] of e.vents) { vents++; if (placeAt(x, z) !== 3) astray++; }
  }
  ok('no house outside the town, and none on its front', houses > 30 && lost === 0, `${houses} corners of houses`);
  ok('nothing stands in the water', wet === 0);
  ok('the wall runs where the floor rises, all along the sand', walls > 200 && offWall === 0, `${walls} pieces, ${rails} of the rail, ${front} lamps on the front`);
  ok('a bench on the front or in the park is there when you run into it', seats > 3 && ghosts === 0, `${seats} benches, ${ghosts} of them air`);
  ok('a steaming street cover lies in a street, never in the lawn or the sand', vents > 3 && astray === 0, `${vents} covers, ${astray} astray`);
}

/* ------------------------------------------------------ nobody is ever stopped */
if (part('run')) {
  console.log('\n== a run straight on, without a thought ==');
  const r = await page.evaluate((EDGES) => {
    const T = window.__T, E = window.__EMEEM__, S = E.state, P = S.player, out = [];
    for (const [name, z] of EDGES) for (const x of [0, 4, -7, 11, -18, 24]) {
      T.stand(x, z + 34, 'seasons', 'day', 6); T.keys('KeyW');
      // A tree, a rock or a house is walked round, as anybody would: a step to the side, and a longer one each time.
      let t = 0, side = x > 0 ? 'KeyA' : 'KeyD', aside = 0, tries = 0; const held = [];
      while (P.pos.z > z - 30 && t < 45) {      // (a row of houses is 24 m wide, and whoever runs like this tries both ends of it)
        const a = [P.pos.x, P.pos.z]; for (let i = 0; i < 15; i++) { T.him(); T.step(); } t += 0.5;
        if (aside > 0) { if (--aside === 0) T.keys('KeyW'); continue; }
        if (Math.hypot(a[0] - P.pos.x, a[1] - P.pos.z) < 0.4) { held.push([P.pos.x, P.pos.z, E.world.queryAABB({ x: P.pos.x - 0.6, y: 0.2, z: P.pos.z - 1 }, { x: P.pos.x + 0.6, y: 2, z: P.pos.z + 0.3 }, []).length]); T.keys(side); aside = 1 + tries; if (tries++) side = side === 'KeyA' ? 'KeyD' : 'KeyA'; }
      }
      T.keys(); out.push({ name, z, x, t, held, through: P.pos.z <= z - 30 });
    }
    return out;
  }, EDGES);
  const held = r.filter((a) => !a.through), w = {};
  ok('you get through every border, whatever line you take', held.length === 0, held.map((a) => `${a.name} at x ${a.x}: ${a.held.at(-1)?.slice(0, 2).map((v) => v.toFixed(1))}`).join('; ') || `${r.length} runs, ${Math.max(...r.map((a) => a.t))} s the slowest for 64 m`);
  // (The stone posts of the gates are solid, like a tree: 0.84 m, two every 28 m.)
  const line = r.flatMap((a) => a.held.filter(([x, z]) => { wayAt(x, z, w); return Math.abs(w.town - 0.4) < 1.6 || Math.abs(w.park - 1.3) < 1.3; }).map(([x, z, box]) => ({ a, x, z, box, post: w.on > 40 && Math.abs(Math.abs(x - Math.round(x / GATES) * GATES) - GATE_HALF - 0.35) < 0.95 })));
  // The wall and the rail are ground that rises: if a box stands there, it was that box.
  const atLine = line.filter((h) => !h.post && !h.box).map((h) => `${h.a.name} ${h.x.toFixed(1)}, ${h.z.toFixed(1)}`);
  ok('and neither the sea wall nor the rail of the park ever holds you', atLine.length === 0, atLine.join('; ') || `${line.length} times in ${r.length} it was the post of a gate, or what stood there`);
}
if (part('car')) {
  console.log('\n== out of the town in a car ==');
  // You cannot hop in a car. There is a gate every 28 metres, and everybody misses it.
  const r = await page.evaluate((EDGES) => {
    const T = window.__T, E = window.__EMEEM__, S = E.state, P = S.player, out = [];
    for (const [name, z] of EDGES) for (let x = -14; x < 14; x += 2) {
      T.stand(x, z + 12, 'seasons', 'day', 4);
      E.cars.scan(); const c = E.cars.pool.find((q) => q.key && q.mode === 'parked'); if (!c) { out.push({ name, z, x, none: true }); continue; }
      E.cars.place(E.cars.pool.indexOf(c), x, z + 12, 0); P.pos.set(x, P.pos.y, z + 12); for (let i = 0; i < 20 && !P.car; i++) T.step();
      // Who is held looks where there is room, and drives there: the nearest lane with nothing in it for ten metres.
      const open = (at) => !E.world.colliders.some((b) => b.max.y > 0.5 && b.max.x > at - 1.25 && b.min.x < at + 1.25 && b.max.z > P.pos.z - 12 && b.min.z < P.pos.z + 1);
      let t = 0, to = null; const held = [], slow = []; T.keys('KeyW');
      while (P.pos.z > z - 34 && t < 30 && P.car) {
        const a = [P.pos.x, P.pos.z]; for (let i = 0; i < 6; i++) { T.him(); P.fuel = 1; T.step(); } t += 0.2;
        if (to !== null && Math.abs(P.pos.x - to) < 0.7) { to = null; T.keys('KeyW'); }
        slow.push(Math.hypot(a[0] - P.pos.x, a[1] - P.pos.z)); if (slow.length > 4) slow.shift();
        if (slow.length === 4 && slow.reduce((m, n) => m + n) < 0.5) {
          slow.length = 0; held.push([+P.pos.x.toFixed(1), +P.pos.z.toFixed(1)]); to = null;
          for (let k = 1; k < 24 && to === null; k++) for (const o of x > 0 ? [-k, k] : [k, -k]) if (open(P.pos.x + o * 0.7)) { to = P.pos.x + o * 0.7; break; }
          if (to !== null) T.keys(to < P.pos.x ? 'KeyA' : 'KeyD');
        }
      }
      T.keys(); out.push({ name, z, x, t, held, car: !!P.car, through: P.pos.z <= z - 34, at: [+P.pos.x.toFixed(1), +P.pos.z.toFixed(1)] });
      if (P.car) E.cars.leave();
    }
    return out;
  }, EDGES.filter((e) => e[0] === 'city to forest'));
  if (process.env.SEE) for (const a of r) console.log('  ', JSON.stringify(a));
  const bad = r.filter((a) => !a.through), drove = r.filter((a) => !a.none);
  ok('in a car too you come out of the town wherever you drive', bad.length === 0 && drove.length > 20, bad.slice(0, 6).map((a) => `${a.z} x ${a.x}: ${a.none ? 'no car' : a.at}`).join('; ') || `${drove.length} drives, ${Math.max(...drove.map((a) => a.t))} s the slowest for 46 m`);
  // Over the wall and over the rail, away from the gates: up it goes, with a jolt, and it pays for it.
  const over = await page.evaluate(() => {
    const T = window.__T, E = window.__EMEEM__, S = E.state, P = S.player, out = [];
    for (const [what, x, z, yaw] of [['wall', 4, -724, Math.PI], ['rail', -14, -786, 0], ['rail', 12, -1170, 0]]) {
      T.stand(x, z, 'seasons', 'day', 4); E.cars.scan(); const c = E.cars.pool.find((q) => q.key && q.mode === 'parked'); if (!c) { out.push({ what, none: true }); continue; }
      const i = E.cars.pool.indexOf(c); E.cars.place(i, x, z, yaw); P.pos.set(x, P.pos.y, z); T.step(); T.keys(yaw ? 'KeyS' : 'KeyW');
      let high = 0, sunk = 0, bump = 0, slow = 99, top = 0;
      for (let k = 0; k < 200 && P.car; k++) {
        T.him(); P.fuel = 1; T.step(1 / 60); const g = (a) => E.world.sampleGroundY(c.x - Math.sin(c.yaw) * a, c.z - Math.cos(c.yaw) * a);
        const under = Math.max(g(-1.8), g(-0.9), g(0), g(0.9), g(1.8)); if (under > 0.3) { high = Math.max(high, c.y); sunk = Math.max(sunk, under - c.y); slow = Math.min(slow, Math.abs(c.v)); }
        bump = Math.max(bump, c.bump); top = Math.max(top, Math.abs(c.v));
      }
      T.keys(); out.push({ what, high: +high.toFixed(2), sunk: +sunk.toFixed(2), bump: +bump.toFixed(2), slow: +slow.toFixed(1), top: +top.toFixed(1), z: +c.z.toFixed(1) }); if (P.car) E.cars.leave();
    }
    return out;
  });
  ok('over the sea wall or the rail it is lifted, and you feel it', over.every((a) => a.high > 0.3 && a.sunk < 0.2 && a.bump > 0.5 && a.slow > 2), JSON.stringify(over).replace(/"/g, ''));
}
if (part('him')) {
  console.log('\n== and he comes after you ==');
  const r = await page.evaluate((EDGES) => {
    const T = window.__T, E = window.__EMEEM__, S = E.state, M = S.monster, out = [];
    for (const [name, z] of EDGES) for (const x of [0, 10, -16]) {
      T.stand(x, z - 30, 'seasons', 'day', 6);
      // You wait on the far side of the border and he has to come across it.
      M.pos.set(x + 3, 0, z + 26); M.vel.set(0, 0, 0); let t = 0; const P = S.player;
      while (Math.hypot(M.pos.x - P.pos.x, M.pos.z - P.pos.z) > 5 && t < 40) { P.pos.set(x, P.pos.y, z - 30); P.vel.set(0, 0, 0); if (S.phase !== 'playing') break; for (let i = 0; i < 15; i++) T.step(); t += 0.5; }
      out.push({ name, z, x, t, at: [+M.pos.x.toFixed(1), +M.pos.z.toFixed(1)] });
    }
    return out;
  }, EDGES);
  const held = r.filter((a) => a.t >= 40);
  ok('wall, bench, rail and water never keep him from you', held.length === 0, held.map((a) => `${a.name} x ${a.x}: still at ${a.at}`).join('; ') || `${r.length} times, ${Math.max(...r.map((a) => a.t))} s the slowest for 56 m`);
}

/* -------------------------------------------------------- before the falls */
if (part('falls')) {
  console.log('\n== nothing of the town before the falls ==');
  const r = await page.evaluate(() => {
    const T = window.__T, E = window.__EMEEM__, out = [];
    for (const z of [-120, -200, -240, -290, -310, -650]) { T.stand(0, z, 'seasons', 'day', 30); const B = E.world.props.buildings.mesh, n = { z, bld: B.visible ? B.main.n + B.sun.n + B.pool.n : 0, seam: 0, line: T.named('skyline').visible }; T.named('props').traverse((m) => { if (!m.isInstancedMesh || !m.count) return; if (/^(wall|post|rail) /.test(m.name)) n.seam += m.count; }); out.push(n); }
    return out;
  });
  ok('no house, no wall and no roofs in the haze on the way to the falls', r.slice(0, 5).every((a) => !a.bld && !a.seam && !a.line), r.map((a) => `${a.z}: ${a.bld}/${a.seam}/${a.line}`).join(' '));
  ok('and on the beach behind them there are', r[5].line);
}
await page?.close();

/* -------------------------------------------------------------------- cost */
if (part('cost')) {
  console.log('\n== what it costs ==');
  const AT = [-690, -712, -760, -796, -820, -904, -1000, -1020, -1048, -1080, -1096, -1120, -1180, -1200, -1470, -1564, -1816, -1864, -2200, -2248];
  for (const [q, width, height, calls, tris, search] of [[0, 844, 390, 320, 4e5, ''], [1, 844, 390, 320, 4e5, ''], [2, 844, 390, 320, 4e5, ''], [3, 844, 390, 320, 4e5, ''], [3, 1280, 720, 320, 4e5, '']]) {
    const p = await open(q, { width, height, search });
    const r = await p.evaluate((AT) => { const T = window.__T, E = window.__EMEEM__; return AT.map((z) => { T.stand(0, z, 'seasons', 'day', 40); const g = E.engine.gpu; return [z, g.calls, g.triangles]; }); }, AT);
    const c = r.reduce((a, b) => (b[1] > a[1] ? b : a)), t = r.reduce((a, b) => (b[2] > a[2] ? b : a));
    console.log(`        ?q=${q} ${width}x${height}: ${r.map((a) => `${a[0]}:${a[1]}/${Math.round(a[2] / 1000)}k`).join(' ')}`);
    ok(`?q=${q} at ${width}x${height} stays inside its budget on every border`, c[1] < calls && t[2] < tris, `${c[1]} calls at ${c[0]}, ${Math.round(t[2] / 1000)}k triangles at ${t[0]}`);
    await p.close();
  }
}

await browser.close();
if (errors.length) { console.log('\nconsole:', [...new Set(errors)].slice(0, 8).join('\n         ')); }
ok('no errors on the console', errors.length === 0, `${errors.length}`);
console.log(fails.length ? `\n${fails.length} FAILED\n${fails.join('\n')}` : '\nALL PASS');
process.exit(fails.length ? 1 : 0);
