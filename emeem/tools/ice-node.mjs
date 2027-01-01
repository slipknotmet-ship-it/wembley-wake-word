/**
 * Moving on ice, checked in plain node: no browser, no GPU.
 *
 *   node tools/ice-node.mjs
 *
 * core/glide.js is three functions that turn one velocity into the next. Here they are
 * driven the way main.js drives them - whole 120 Hz steps out of whatever the frame
 * brought - so that a curve, a stop and a slide can be measured with a ruler, with
 * skates and without, and come out the same on a slow phone as on a fast one.
 */
import { CONFIG } from '../src/core/config.js';
import { newGlide, walkOn, skateOn, slipOn, slideOn, iceGrip, onCurve } from '../src/core/glide.js';
import { lakeCentreX, lakeCentreZ, waterAt, LAKE_HALF_Z, boatSpot, BOATS_PER_LAKE } from '../src/world/biome.js';
import { iceAt, lakeFrozen } from '../src/core/seasons.js';

const fails = [];
const ok = (label, cond, detail = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? ' -- ' + detail : ''}`);
  if (!cond) fails.push(label);
};
const I = CONFIG.ice, P = CONFIG.player, FIXED = 1 / 120;
const g = newGlide();

/** Runs `sec` seconds at `fps`, steering by `steer(t)` -> [dx, dz] (or null to let go). */
function drive(fps, sec, v0, how, steer) {
  const b = { x: 0, z: 0, vx: v0[0], vz: v0[1], t: 0, path: [], far: 0 };
  let acc = 0;
  for (let f = 0; f < Math.round(sec * fps); f++) {
    acc = Math.min(acc + Math.min(1 / fps, CONFIG.render.maxDelta), 0.25);
    const w = steer(f / fps) || [0, 0];            // the thumb is read once a frame, like the game does
    while (acc >= FIXED) {
      acc -= FIXED;
      const push = Math.hypot(w[0], w[1]) > 0;
      if (how === 'skate') skateOn(I, b.vx, b.vz, w[0], w[1], I.skate.speed, FIXED, g);
      else if (how === 'him') slipOn(I, 1, b.vx, b.vz, w[0] * 6, w[1] * 6, 0, FIXED, g);
      else walkOn(I, 1, P.accel, b.vx, b.vz, w[0] * P.walkSpeed, w[1] * P.walkSpeed, push, FIXED, g);
      b.vx = g.x; b.vz = g.z; b.x += b.vx * FIXED; b.z += b.vz * FIXED; b.t += FIXED;
      b.path.push([b.x, b.z, Math.hypot(b.vx, b.vz)]);
    }
  }
  return b;
}
/** Metres on along the old way before you are going the new one (within a tenth of a radian). */
function turn(fps, how, v, sec = 4) {
  const r = drive(fps, sec, [0, -v], how, () => [1, 0]);
  const i = r.path.findIndex((p, n) => n > 2 && Math.abs(r.path[n][1] - r.path[n - 1][1]) < 0.1 * Math.abs(r.path[n][0] - r.path[n - 1][0]));
  return { on: -r.path[Math.max(0, i)][1], after: i * FIXED, speed: r.path[Math.max(0, i)][2], least: Math.min(...r.path.slice(0, i + 1).map((p) => p[2])) };
}
/** Metres to a standstill when you push back the way you came. */
function stop(fps, how, v) {
  const r = drive(fps, 6, [0, -v], how, () => [0, 1]);
  return -Math.min(...r.path.map((p) => p[1]));
}
const near = (a, tol) => Math.max(...a) - Math.min(...a) <= tol;
const f2 = (a) => a.map((v) => v.toFixed(2)).join(' ');

console.log('\non foot');
{
  const t = turn(60, 'walk', 7.2), s = stop(60, 'walk', 7.2);
  ok('a turn is a wide curve: three to seven metres on before you go the new way', t.on > 3 && t.on < 7, `${t.on.toFixed(2)} m in ${t.after.toFixed(2)} s`);
  ok('it brakes badly, and it does brake: two to five metres', s > 2 && s < 5, `${s.toFixed(2)} m; on land ${(7.2 * 7.2 / 110).toFixed(2)} m`);
  const r = drive(60, 20, [0, -7.2], 'walk', () => null);
  ok('let go and you glide on, eight to twenty metres, and then you stand', -r.z > 8 && -r.z < 20 && Math.hypot(r.vx, r.vz) === 0, `${(-r.z).toFixed(1)} m`);
  const up = drive(60, 2.5, [0, 0], 'walk', () => [0, -1]);
  ok('from a standstill you are running again inside a second', Math.hypot(up.path[119][2]) > 7.1, `${up.path[59][2].toFixed(1)} m/s after half of one`);
}
console.log('\non skates');
{
  const t = turn(60, 'skate', 10.8), s = stop(60, 'skate', 10.8), w = turn(60, 'walk', 7.2);
  ok('tighter than on foot, though half as fast again', t.after < w.after && t.on < w.on + 0.5, `${t.on.toFixed(2)} m in ${t.after.toFixed(2)} s, on foot ${w.on.toFixed(2)} m in ${w.after.toFixed(2)} s`);
  ok('and a turn hardly costs speed', t.least > 9, `never under ${t.least.toFixed(2)} of 10.8`);
  ok('blades across stop you in under four metres', s < 4, `${s.toFixed(2)} m`);
  ok('faster than he ever is', I.skate.speed > Math.max(...CONFIG.levels.map((l) => l.speed)) + 1, `${I.skate.speed} against ${Math.max(...CONFIG.levels.map((l) => l.speed))}`);
  const r = drive(60, 1.6, [0, 0], 'skate', () => [0.7071, -0.7071]);
  ok('pushes off from nothing', Math.hypot(r.vx, r.vz) > 10 && Math.abs(r.x + r.z) < 0.01, `${Math.hypot(r.vx, r.vz).toFixed(2)} m/s after 1.6 s`);
  const q = drive(60, 3, [0, -10.8], 'skate', () => [0, 1]);
  ok('straight back again turns you round and does not hang', q.vz > 9, `${q.vz.toFixed(1)} m/s the other way after 3 s`);
  const slow = drive(60, 3, [0, 0], 'skate', () => [0, -0.4]);
  ok('a light push is a slow glide', Math.abs(Math.hypot(slow.vx, slow.vz) - I.skate.speed * 0.4) < 0.2);
  let worst = 0, last = null;
  for (let a = 0; a < 6.283; a += 0.05) {       // every direction asked for, from every speed: nothing may jump
    for (const v of [0.2, 0.85, 0.95, 3, 10.8]) {
      skateOn(I, 0, -v, Math.sin(a), Math.cos(a), I.skate.speed, FIXED, g);
      const d = Math.hypot(g.x, g.z + v);
      if (!Number.isFinite(d)) worst = Infinity;
      worst = Math.max(worst, d); last = d;
    }
  }
  ok('no step changes your way by more than the edge can hold', worst <= 40 * FIXED && last !== null, `${(worst / FIXED).toFixed(1)} m/s2 at most`);
}
console.log('\nhim');
{
  const t = turn(60, 'him', 6, 8), s = stop(60, 'him', 6), w = turn(60, 'walk', 6), ws = stop(60, 'walk', 6);
  ok('shoots past where you turn, further than you ever would', t.on > w.on * 1.6, `${t.on.toFixed(1)} m on, you ${w.on.toFixed(1)}`);
  ok('and takes longer to stop', s > ws * 1.6, `${s.toFixed(1)} m against ${ws.toFixed(1)}`);
  const r = drive(60, 4, [0, 0], 'him', () => [0, -1]);
  ok('but in a straight line he comes', -r.vz > 5.9, `${(-r.vz).toFixed(2)} of 6`);
  let x = 0, vx = 6, n = 0;
  while (vx > 0 && n++ < 3000) { slideOn(I, vx, 0, FIXED, g); vx = g.x; x += vx * FIXED; if (n * FIXED > I.protector.sit) break; }
  ok('on his behind he slides a good way', x > 7 && x < 14, `${x.toFixed(1)} m while he sits`);
}
console.log('\nthe same on every machine');
for (const how of ['walk', 'skate', 'him']) {
  const v = how === 'skate' ? 10.8 : how === 'walk' ? 7.2 : 6;
  const T = [20, 40, 60, 120].map((fps) => turn(fps, how, v, 8).on), S = [20, 40, 60, 120].map((fps) => stop(fps, how, v));
  ok(`${how}: curve and stop at 20, 40, 60 and 120 frames a second`, near(T, 0.02) && near(S, 0.02), `curve ${f2(T)} m, stop ${f2(S)} m`);
  // A zigzag, where the thumb changes its mind: up to a frame late at 20, and no worse than that.
  const Z = [20, 40, 60, 120].map((fps) => { const r = drive(fps, 6, [0, -v], how, (t) => (Math.floor(t / 0.8 + 1e-6) % 2 ? [0.8, -0.6] : [-0.8, -0.6])); return [r.x, r.z]; });
  const off = Math.max(...Z.map((p) => Math.hypot(p[0] - Z[3][0], p[1] - Z[3][1])));
  ok(`${how}: six seconds of zigzag end in the same place`, off < 0.6, `${off.toFixed(2)} m apart`);
}
console.log('\nthe lake');
{
  const env = { weather: 'seasons', time: 'day' };
  ok('the first is never frozen, the second always, the third is for the canoe', !lakeFrozen(0, env) && lakeFrozen(1, env) && !lakeFrozen(2, env) && lakeFrozen(3, env));
  ok('no level has ice', !['clear', 'rain', 'snow', 'fog'].some((weather) => lakeFrozen(1, { weather, time: 'day' })));
  const cx = lakeCentreX(1), cz = lakeCentreZ(1);
  let worst = 0, was = null;
  for (let z = cz + LAKE_HALF_Z + 12; z > cz; z -= 0.06) { const k = iceGrip(iceAt(cx, z, env)); if (was !== null) worst = Math.max(worst, Math.abs(k - was)); was = k; }
  ok('the grip goes as you step on, not all at once', worst > 0 && worst < 0.06 && was === 1, `${worst.toFixed(3)} a step at a run`);
  const o = { x: 0, z: 0 };
  let dry = 0, apart = 9e9, all = [];
  for (let z = cz - 30; z < cz + 30; z += 0.7) for (let x = cx - 40; x < cx + 40; x += 1.3) { onCurve(I, x, z, false, o); all.push(`${o.x.toFixed(2)},${o.z.toFixed(2)}`); if (waterAt(o.x, o.z) <= 0) dry++; onCurve(I, x, z, true, o); const q = { ...o }; onCurve(I, q.x, q.z, false, o); apart = Math.min(apart, Math.hypot(o.x - q.x, o.z - q.z)); }
  const spots = [...new Set(all)].map((s) => s.split(',').map(Number));
  // Along one curve: could a hand on foot follow it at a run?
  const w = I.sweets, bend = w.sway / (w.wave * w.wave), need = 7.2 * 7.2 * bend;
  ok('the sweets lie on curves you can follow at a run', need < I.grip, `${need.toFixed(1)} of the ${I.grip} m/s2 you have, ${spots.length} places`);
  ok('and what you must not touch is a good way off them', apart > 5, `${apart.toFixed(1)} m`);
  const s = {};
  let bad = 0;
  for (let i = 0; i < BOATS_PER_LAKE; i++) { boatSpot(1, i, s); const k = iceAt(s.x, s.z, env); if (!(k > 0 && k < 0.5)) bad++; }
  ok('the skates lie at the edge of it, where the canoes would', bad === 0);
}
console.log(fails.length ? `\n${fails.length} FAILED\n${fails.join('\n')}` : '\nALL PASS');
process.exit(fails.length ? 1 : 0);
