/**
 * Learn mode among the houses of the city, in plain node: the real world.js with the real
 * houses, and the real learn/play.js that puts the stones down. Only what is there to be
 * looked at is left out: the signs, the card, the water, the leaves, the trees.
 *
 *   node tools/learn-city-node.mjs [--rounds 60] [--tell] [--shut] [--seed 1]
 *
 * On four sizes of screen. For every stone that is put down: does any of it stand in a house or its steps, is there
 * a house between it and the camera, or one between it and the hand? And because the town
 * is built while you run, all that lie there are asked again twice a second. With --shut
 * the town does not make room for the lesson, and then it has to fail.
 */
import { registerHooks } from 'node:module';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const ROUNDS = +arg('--rounds', 60), TELL = process.argv.includes('--tell');
// The same run every time it is asked, and another one with --seed.
let dice = +arg('--seed', 1) * 7919 + 13; Math.random = () => { dice = (dice * 48271) % 2147483647; return dice / 2147483647; }; let day = 1.8e12; Date.now = () => (day += 977);

/* ------------------------------------------------- what is only looked at */
/** Takes everything that is asked of it, and is nothing. */
const nothing = () => { const f = function () {}; return new Proxy(f, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : k === Symbol.iterator ? function* () {} : (t[k] ??= nothing())), apply: () => nothing(), construct: () => nothing(), set: (t, k, v) => { t[k] = v; return true; } }); };
globalThis.nothing = nothing;
const EMPTY = ['createWater', 'createWakes', 'createLitter', 'createWeather', 'createMotes', 'createLeaves', 'createSkyline', 'createIce'];
const shell = (names) => `import * as THREE from 'three'; const part = () => { const n = globalThis.nothing(), g = new THREE.Group(); return new Proxy({}, { get: (t, k) => (k in t ? t[k] : ['group', 'mesh', 'air', 'puffs', 'spray'].includes(k) ? (t[k] = new THREE.Group()) : n[k]), set: (t, k, v) => { t[k] = v; return true; } }); };\n` + names.map((n) => `export const ${n} = () => part();`).join('\n');
const STAND = {
  'world/props.js': (real) => `import * as THREE from 'three'; import { createBuildings } from './buildings.js'; import { NIGHT, duneHeight } from '${real}?real'; export { NIGHT, duneHeight };
    export function createProps(ctx) {
      const group = new THREE.Group(), blank = new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1), tex = new Proxy({}, { get: () => blank });
      const buildings = createBuildings({ kinds: {}, tex, night: NIGHT, group, engine: ctx.engine });
      return { group, buildings, kinds: {}, kind() {}, put() {}, fill() {}, footprint: (k, sx, sz, yaw, out) => { out[0] = out[1] = 0; out[2] = sx; out[3] = sz; return out; },
        trees: { put() {}, young() {}, at() {}, begin() {} }, materials: globalThis.nothing(), info: new Proxy({}, { get: () => ({ size: [1, 1, 1], lods: [] }) }) };
    }`,
  'world/ground.js': (real) => `export * from '${real}?real'; import * as THREE from 'three'; export const createGroundMaterial = () => new THREE.MeshBasicMaterial(); export const setGroundDetail = () => {};`,
  'entities/signs.js': () => 'export const createSigns = () => globalThis.signs;',
  'ui/learn.js': () => 'export const createLearnUI = () => ({ update() {} });',
  'learn/rest.js': () => 'export const createRest = () => ({ reset() {}, pose() {} });',
};
registerHooks({
  load(url, context, next) {
    const at = url.replace(/.*\/src\//, ''), name = at.replace(/^world\/|\.js$/g, ''), one = EMPTY.find((n) => n.toLowerCase() === 'create' + name);
    if (one) return { format: 'module', shortCircuit: true, source: shell([one]) };
    if (STAND[at]) return { format: 'module', shortCircuit: true, source: STAND[at](url) };
    return next(url.replace('?real', ''), context);
  },
});
const shelf = new Map();
Object.assign(globalThis, {
  window: globalThis, innerWidth: 832, innerHeight: 384, addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), location: { search: '?detail=0.3', href: 'http://x/' },
  localStorage: { getItem: (k) => shelf.get(k) ?? null, setItem: (k, v) => shelf.set(k, String(v)), removeItem: (k) => shelf.delete(k) },
  document: { body: { classList: { add() {}, remove() {} } }, addEventListener() {}, visibilityState: 'visible', createElement: () => nothing(), querySelectorAll: (q) => (/emtc-btn/.test(q) ? [{ getBoundingClientRect: () => ({ right: 212 }) }] : []), querySelector: () => null },
});

const fails = []; let count = 0;
const ok = (label, cond, detail = '') => { count++; console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? ' -- ' + detail : ''}`); if (!cond) fails.push(label); };

/* -------------------------------------------------------------- the town */
const THREE = await import('three');
const { CONFIG } = await import('../src/core/config.js');
const { state, resetState } = await import('../src/core/state.js');
const { createWorld } = await import('../src/world/world.js');
const { createLearn } = await import('../src/learn/play.js');
const { stoneOf } = await import('../src/learn/stones.js');
const { STEPS } = await import('../src/learn/steps.js');

const camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, innerWidth / innerHeight, 0.1, 200); camera.updateProjectionMatrix();
const heard = {}, bus = { on: (k, f) => (heard[k] ||= []).push(f), emit: (k, e) => (heard[k] || []).forEach((f) => f(e)), off() {} };
const engine = { level: 1, tier: { near: 18 }, camera, sunDir: new THREE.Vector3(-0.56, 0.68, 0.47).normalize(), isDeathCamera: () => false, isCinematic: () => false, setCinematic() {} };
const off = { group: new THREE.Group() };
const ctx = { THREE, CONFIG, state, bus, scene: new THREE.Scene(), camera, renderer: {}, engine, assets: nothing(), audio: nothing(), campaign: { leave() {}, status: 'idle', objectives: [] }, friends: off, pickups: off, falls: { ashore: () => false, used: () => false }, cars: null };
let laid = [], key = 0;
globalThis.signs = {
  group: new THREE.Group(), all: [], swatch() {}, clear() { laid = []; }, give(k) { laid = laid.filter((s) => s.key !== k); }, sink(k) { laid = laid.filter((s) => s.key !== k); }, nudge() {}, shower() {}, update() {}, find: () => null,
  put(text, x, z, wait, from, dress) { const s = { key: ++key, text, x, z, half: stoneOf(text, dress).half }; beside(s); laid.push(s); look(s, 'when it comes up'); seen++; return s.key; },
};
resetState();
ctx.world = createWorld(ctx);
const emeems = { group: new THREE.Group() }, monster = { group: new THREE.Group(), fixedUpdate() {} };
const startRun = () => { resetState(); state.player.pos.set(state.spawn.x, 0, state.spawn.z); ctx.world.reset(); learn.onRunStart(); runs++; for (const [who, a] of [['you', state.player.pos], ['he', state.monster.pos]]) for (const c of around(a.x - 0.5, a.x + 0.5, 0.3, 1.5, a.z - 0.5, a.z + 0.5)) if (c.home) bad.who.push(`${who} at ${a.x.toFixed(1)}, ${a.z.toFixed(1)}`); };
const learn = ctx.learn = createLearn(ctx, { uiRoot: null, emeems, monster, cars: {}, startRun });
bus.on('restart', startRun);
if (process.argv.includes('--shut')) learn.glade = () => false;

/* ------------------------------------------------- is a house in the way? */
const lo = new THREE.Vector3(), hi = new THREE.Vector3(), hits = [], bad = { in: [], camera: [], hand: [], other: [], gone: [], moved: [], who: [] }; let longest = 0, seen = 0, runs = 0, houses = 0, nearest = 99;
const around = (x0, x1, y0, y1, z0, z1) => { lo.set(Math.min(x0, x1), y0, Math.min(z0, z1)); hi.set(Math.max(x0, x1), y1, Math.max(z0, z1)); return ctx.world.queryAABB(lo, hi, hits); };
/** Does the line from a to b go through this box? */
function through(a, b, c) { let t0 = 0, t1 = 1; for (const k of ['x', 'y', 'z']) { const d = b[k] - a[k]; if (Math.abs(d) < 1e-9) { if (a[k] < c.min[k] || a[k] > c.max[k]) return false; continue; } const u = (c.min[k] - a[k]) / d, v = (c.max[k] - a[k]) / d; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); } return t0 <= t1; }
const lane = (z) => state.spawn.x + Math.sin((z - state.spawn.z) / 34) * 5;
/** How many points of the picture are free between this one and the next, as it comes up. Less than none: one hides the edge of the other. */
const gaps = {};
function beside(s) {
  const p = state.player.pos, px = camera.projectionMatrix.elements[0] * innerWidth / 2, eye = p.z + CONFIG.camera.distance; let least = 999;
  for (const o of laid) { const a = eye - s.z, b = eye - o.z; if (a > 8 && b > 8) least = Math.min(least, (Math.abs((s.x - p.x) / a - (o.x - p.x) / b) - s.half[0] / a - o.half[0] / b) * px); }
  if (least < 999) (gaps[innerWidth] ||= []).push([least, learn.view.q.field.length]);
}
function look(s, when) {
  const p = state.player.pos, [hx, hy] = s.half, say = (c) => `${s.text} at ${s.x.toFixed(1)}, ${s.z.toFixed(1)}, ${when}: ${(c.max.x - c.min.x).toFixed(1)} by ${(c.max.z - c.min.z).toFixed(1)}, ${c.max.y.toFixed(1)} high, from ${c.min.x.toFixed(1)}, ${c.min.z.toFixed(1)}; you at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}, ${Math.abs(p.x - lane(p.z)).toFixed(1)} m beside the lane that begins at ${state.spawn.x}`;
  for (const c of around(s.x - hx, s.x + hx, 0.05, hy * 2, s.z - 0.45, s.z + 0.45)) (c.home ? bad.in : bad.other).push(say(c));
  for (const c of around(s.x - hx - 12, s.x + hx + 12, 0.05, 9, s.z - 12, s.z + 12)) if (c.home) { houses++; nearest = Math.min(nearest, Math.hypot(Math.max(0, c.min.x - s.x - hx, s.x - hx - c.max.x), Math.max(0, c.min.z - s.z, s.z - c.max.z))); }
  const eye = { x: p.x, y: CONFIG.camera.height, z: p.z + CONFIG.camera.distance }, hand = { x: p.x, y: 0.5, z: p.z };
  let gone = '';
  const row = around(Math.min(p.x, s.x - hx), Math.max(p.x, s.x + hx), 0.05, 9, s.z, eye.z).filter((c) => c.home);
  for (const c of row) {
    if ([-0.9, 0, 0.9].some((k) => through(eye, { x: s.x + hx * k, y: hy, z: s.z + 0.3 }, c))) { if (when) bad.camera.push(say(c)); else if (through(eye, { x: s.x, y: hy, z: s.z + 0.3 }, c)) gone = say(c); break; }
  }
  // While you run past the corner of a house one goes out of sight, and then it has to come up again.
  if (!when) { s.gone = gone ? (s.gone || 0) + 1 : 0; longest = Math.max(longest, s.gone); if (s.gone === 4) bad.gone.push(gone); return; }
  for (const c of row) if (through(hand, { x: s.x, y: 0.5, z: s.z + 0.3 }, c)) { bad.hand.push(say(c)); break; }
}

/* ------------------------------------------------------- somebody plays */
console.log('\n== stones and houses ==');
let r = 7; const rnd = () => { r = (r * 48271) % 2147483647; return r / 2147483647; };
/** A step of somebody who runs: stopped by what is solid, and slides along it. */
function run(dx, dz, dt) {
  const p = state.player, d = Math.hypot(dx, dz) || 1, v = 7.2; p.vel.set(dx / d * v, 0, dz / d * v); state.input.x = dx / d; state.input.z = dz / d;
  for (const k of ['x', 'z']) { const q = p.pos.clone(); q[k] += p.vel[k] * dt; if (around(q.x - 0.45, q.x + 0.45, 0.4, 1.2, q.z - 0.45, q.z + 0.45).length) p.vel[k] = 0; else p.pos.copy(q); }
}
const moved = [0, 0, 0, 0], slow = []; let places = 0, rounds = 0; const streets = new Set();
const kinds = Object.keys(STEPS), DT = 1 / 30, SIZES = [[832, 384], [667, 375], [1024, 768], [1000, 360], [568, 320]];
while (rounds < ROUNDS) {
  const kind = kinds[places % 3], grade = 2 + places % 4; places++;
  const size = SIZES[(places >> 1) % SIZES.length]; [globalThis.innerWidth, globalThis.innerHeight] = size; camera.aspect = size[0] / size[1]; camera.updateProjectionMatrix();
  learn.core.setGrade(grade); learn.start(kind, 'city');
  // Two rounds are a visit; this one runs straight at it, that one takes the wrong ones, the next runs down the street.
  streets.add(state.spawn.x); const how = places % 4; let was = learn.core.round, n = 0, aim = 0, away = 0;
  for (let f = 0; f < 30 * 240; f++) {
    const before = learn.stage, off = Math.abs(state.player.pos.x - lane(state.player.pos.z)); const t0 = performance.now(); learn.update(DT); slow.push(performance.now() - t0); if (learn.stage === 'veil' && (before === 'play' || before === 'ready') && state.player.pos.z > -1008) { moved[how]++; if (off < 11) bad.moved.push(`${off.toFixed(1)} m beside the lane, how ${how}, ${before}`); } learn.late(DT); ctx.world.update(DT, ctx);
    if (learn.view.place !== 'city' || learn.stage === 'sleep' || learn.stage === 'card') break;
    if (learn.core.round !== was) { was = learn.core.round; n++; }
    const p = state.player; p.vel.set(0, 0, 0); state.input.x = state.input.z = 0;
    if (learn.stage === 'play' && learn.lying.length) {
      if (f % 45 === 0) { aim = rnd(); away = how === 3 ? 1 : 0; }
      const fits = learn.fits(), good = learn.lying.filter((o) => fits.includes(o.text)), l = how === 1 && aim < 0.5 ? learn.lying : good.length ? good : learn.lying, o = l[Math.floor(aim * l.length)] || l[0];
      if (away && aim < 0.6) run(rnd() - 0.5 + (aim - 0.3) * 3, -1, DT); else run(o.x - p.pos.x, o.z - p.pos.z, DT);
    } else if (how === 2 && learn.stage === 'done') run(0.3, -1, DT);
    if (f % 15 === 0) for (const s of laid) look(s, '');
  }
  rounds += Math.max(1, n); learn.leave();
}
const some = (l) => { const u = [...new Set(l)]; return u.length ? `${u.length}: ${u.slice(0, TELL ? 40 : 3).join(' | ')}` : ''; };
ok(`${seen} stones in ${streets.size} streets, ${rounds} rounds, and there were houses about`, houses > 100 && seen > ROUNDS * 5, `the nearest house ${nearest.toFixed(1)} m from a stone`);
ok('none of them stands in a house or its steps', !bad.in.length, some(bad.in));
ok('no house between the camera and any of them when it comes up', !bad.camera.length, some(bad.camera));
ok('and none that you have run past stays behind one', !bad.gone.length, `the longest ${longest / 2} s ${some(bad.gone)}`);
ok('whoever stays in the street is never taken to another one', !bad.moved.length, `others were, ${moved.join(', ')} times: straight to the stones, to wrong ones too, on after each, and off down the street; ${some(bad.moved)}`);
ok('no house between the hand and any of them', !bad.hand.length, some(bad.hand));
ok(`nobody begins in a house, in ${runs} beginnings`, !bad.who.length, some(bad.who));
ok('nor does a stone stand in anything else that is solid', !bad.other.length, some(bad.other));
const close = (l, n) => l.filter((g) => g[0] < n).length / l.length * 100;
ok('in the picture hardly any hides the edge of another, on a screen of 832 and up', close(Object.entries(gaps).flatMap(([w, l]) => (+w < 800 ? [] : l)), 0) < 7, Object.entries(gaps).map(([w, l]) => `${w} wide: ${close(l, 0).toFixed(1)}% of ${l.length}, ${close(l, 8).toFixed(1)}% nearer than 8 points`).join('; '));
slow.sort((a, b) => a - b); console.log(`  a frame of play.js here: ${slow[slow.length >> 1].toFixed(3)} ms, one in a hundred ${slow[Math.floor(slow.length * 0.99)].toFixed(2)}, the longest ${slow.at(-1).toFixed(1)}`);
console.log(`\n${count} checks, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
