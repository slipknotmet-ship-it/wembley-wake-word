import * as THREE from 'three';
import { CITY, BEACH } from './biome.js';
import { layMix } from './way.js';
import { PUDDLES, puddleStands } from '../engine/mirror.js';
import { MATTER } from '../engine/matter.js';
import { SEASONS, coverAt, roadAt, wetLies } from '../core/seasons.js';
import { carModel, AXLE_F, AXLE_R, WHEEL_XF, WHEEL_XR } from '../entities/carAsset.js';
import { NIGHT } from './props.js';
import { HIP_X } from '../entities/monsterBody.js';
import { createSplash, BEADS, SHEET, MIST, LOW, CROWN } from './splash.js';
import { FACE, ringAt, trackAt, tickFace, clearFace, faceInfo } from './puddleFace.js';

/**
 * world/puddles.js - WHO STEPS IN IT, and how hard.
 *
 * What a puddle looks like when something falls into it is in puddleFace.js, what flies out
 * of it in splash.js. Here is who does it: your hand, the Protector, the three who live here,
 * whoever comes down from a jump, and a car.
 *
 * HOW MUCH comes from two numbers, how deep the water is there and how fast they go, and
 * never from a list of special cases. standsAt() is the twin of the sum in the ground's
 * shader: it says where there is water, so that nothing ever splashes beside a puddle. The
 * lake is not its business (wakes.js does that), and neither is anything frozen.
 */

const _m = { a: 0, b: 0, w: 0, front: 0, lawn: 0 };
const TAU = Math.PI * 2;
/** How long (x, z) is. Math.hypot says the same, but makes a little array of its two numbers every time it is asked. */
const long = (x, z) => Math.sqrt(x * x + z * z);
/** How far from the eye anybody's feet are still worth a splash. */
const FAR = 30;

/**
 * @param {object} ctx
 * @param {{sampleGroundY:Function, waterAt:Function, iceAt:Function, lamps:Function}} place
 * @param {number} tier  0..3, where the page starts
 * @param {number} most  the highest it may be set to later
 */
export function createPuddles(ctx, place, tier, most = tier) {
  const splash = createSplash(tier, Math.max(tier, most), bodyTop());
  const { add, push, card: c_, rnd, uniforms: U } = splash;
  U.tNoise = splash.mesh.material.uniforms.tNoise = MATTER.tNoise;
  const count = { hand: 0, him: 0, friend: 0, land: 0, car: 0, mist: 0 };
  let level = tier, clock = 0, L = null;

  /** Points on everything of a car that faces up, for the rain to hit. */
  function bodyTop() {
    const far = carModel().far || carModel().mid;
    const g = far && (far.all || Object.values(far)[0]);
    if (!g || !g.index) return null;
    const p = g.attributes.position, n = g.attributes.normal, out = [];
    for (let i = 0; i < g.index.count; i += 3) {
      const [a, b, c] = [g.index.getX(i), g.index.getX(i + 1), g.index.getX(i + 2)];
      if ((n.getY(a) + n.getY(b) + n.getY(c)) / 3 < 0.55) continue;
      const q = [p, p, p].map((v, k) => new THREE.Vector3().fromBufferAttribute(v, [a, b, c][k]));
      if ((q[0].y + q[1].y + q[2].y) / 3 < 0.5) continue;
      // By how large it is, so that the roof gets as much as is its due.
      const area = q[1].clone().sub(q[0]).cross(q[2].clone().sub(q[0])).length() / 2;
      for (let k = 0; k < Math.min(24, Math.ceil(area * 90)); k++) {
        let u = (k * 0.7549) % 1, v = (k * 0.5698) % 1;
        if (u + v > 1) { u = 1 - u; v = 1 - v; }
        out.push(q[0].x + (q[1].x - q[0].x) * u + (q[2].x - q[0].x) * v, q[0].y + (q[1].y - q[0].y) * u + (q[2].y - q[0].y) * v, q[0].z + (q[1].z - q[0].z) * u + (q[2].z - q[0].z) * v);
      }
    }
    return out.length ? new Float32Array(out) : null;
  }

  /** How wet the ground is at (x, z), snow taken off. */
  function dampAt(x, z) {
    const env = ctx.state.env;
    if (!L || L.gorge || coverAt(env, x, z) > 0.3) return 0;
    return env && env.weather === SEASONS ? wetLies(roadAt(x, z)) : L.wet;
  }
  /** How far the water stands over the ground at (x, z), in the noise's own measure: 0 dry, 0.05 a film, 0.25 as deep as it gets. */
  function standsAt(x, z) {
    const env = ctx.state.env;
    if (!L || L.gorge || coverAt(env, x, z) > 0.3) return 0;
    const wet = dampAt(x, z);
    if (level === 0 && wet < 0.45) return 0;
    if (place.waterAt(x, z) > 0 || place.iceAt(x, z) > 0) return 0;
    if (place.sampleGroundY(x, z) > 0.02) return 0;
    layMix(x, z, env, _m);
    const town = (_m.a === CITY ? 1 - _m.w : 0) + (_m.b === CITY ? _m.w : 0), sand = (_m.a === BEACH ? 1 - _m.w : 0) + (_m.b === BEACH ? _m.w : 0);
    if (town > 0.6) return Math.max(0, puddleStands(x, z, PUDDLES.dry + (PUDDLES.wet - PUDDLES.dry) * wet + place.drawAt(x, z)));
    if (town + sand > 0.3 || wet < 0.5) return 0;
    const t = Math.min(1, Math.max(0, (wet - 0.3) / 0.6)), full = t * t * (3 - 2 * t);
    return Math.max(0, puddleStands(x, z, PUDDLES.wild - 0.10 * (1 - full)));
  }
  /** How far the water goes from (x, z), the longest way there is: no ring comes out of one puddle and into the next. */
  function reachOf(x, z, most_) {
    let far = 0.3;
    for (let k = 0; k < 8; k++) {
      const c = Math.cos(k * TAU / 8), s = Math.sin(k * TAU / 8);
      for (let d = 0.5; d <= most_; d += 0.5) { if (standsAt(x + c * d, z + s * d) <= 0) break; if (d + 0.25 > far) far = d + 0.25; }
    }
    return far;
  }
  /** 0..1: how much of a splash this much water makes. A film of it makes little, a hand's depth all. */
  const deepness = (h) => Math.min(1, 0.30 + h * 5);

  /**
   * SOMETHING COMES DOWN IN A PUDDLE. Water goes out on all sides, most of it the way it was
   * going, torn sheets first and beads after them.
   * @param {number} r     how large it is, metres
   * @param {number} hard  0..1 and a little over
   * @param {number} high  more than 1 throws it higher
   */
  function stomp(x, z, vx, vz, r, hard, sheets, beads, mist, what = SHEET, high = 1) {
    const few = splash.few, v = long(vx, vz);
    const n = Math.max(1, Math.round(sheets * few)), a0 = rnd() * TAU;
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * TAU + (rnd() - 0.5) * 0.5, c = Math.cos(a), s = Math.sin(a);
      // Ahead of the foot it is thrown far and flat, behind it hardly at all.
      const ahead = v > 0.5 ? Math.max(0.35, 1 + 0.75 * (c * vx + s * vz) / v) : 1;
      const out = (0.7 + 1.5 * hard) * (0.75 + 0.5 * rnd()) * ahead, up = (1.1 + 2.1 * hard) * (0.75 + 0.5 * rnd()) * high;
      c_[0] = x + c * r * 0.7; c_[1] = 0; c_[2] = z + s * r * 0.7; c_[3] = 0.02 * rnd();
      c_[4] = c * out + vx * 0.16; c_[5] = up; c_[6] = s * out + vz * 0.16; c_[7] = 0.30 + 0.28 * hard + 0.12 * rnd();
      c_[8] = r * (1.1 + 0.9 * hard) * (0.75 + 0.5 * rnd()); c_[9] = what; c_[11] = 0;
      push();
    }
    const q = Math.round(beads * few);
    for (let i = 0; i < q; i++) {
      const a = rnd() * TAU, c = Math.cos(a), s = Math.sin(a), ahead = v > 0.5 ? Math.max(0.3, 1 + 0.8 * (c * vx + s * vz) / v) : 1;
      const out = (0.8 + 2.4 * hard) * (0.4 + 0.8 * rnd()) * ahead, up = (1.4 + 3.0 * hard) * (0.45 + 0.7 * rnd()) * high;
      c_[0] = x + c * r * 0.8; c_[1] = 0.02; c_[2] = z + s * r * 0.8; c_[3] = 0.03 * rnd();
      c_[4] = c * out + vx * 0.2; c_[5] = up; c_[6] = s * out + vz * 0.2; c_[7] = 0.25 + up * 0.2;
      c_[8] = 0.035 + 0.05 * rnd() * (0.5 + hard) + r * 0.05; c_[9] = BEADS; c_[11] = 0;
      push();
    }
    for (let i = 0; i < Math.round(mist * few); i++) {
      const a = rnd() * TAU;
      add(MIST, x + Math.cos(a) * r, 0.12 + 0.2 * rnd() * hard, z + Math.sin(a) * r, Math.cos(a) * 0.9 + vx * 0.25, 0.7 + hard * rnd(), Math.sin(a) * 0.9 + vz * 0.25, 0.8 + 0.6 * rnd(), r * (1.4 + rnd()), 0, 0.05);
    }
  }
  /** Is it near enough to the eye to be seen? */
  const near = (x, z) => { const e = ctx.camera && ctx.camera.position; return !e || (x - e.x) ** 2 + (z - e.z) ** 2 < FAR * FAR; };

  /* --------------------------------------------------------------- the hand */
  const you = { x: 1e9, z: 0, gone: 0, side: 1, since: 9, down: true };
  function hand(dt, p) {
    you.since += dt;
    // Reaching for a sweet it is up in the air, whatever its place on the ground says.
    const on = p.grounded && !(p.reach > 0.5) && !p.boat && !p.car && p.pos.y - (p.groundY || 0) < 0.35 && p.pos.y < 0.9;
    const d = long(p.pos.x - you.x, p.pos.z - you.z);
    you.x = p.pos.x; you.z = p.pos.z;
    if (d > 2) { you.gone = 0; return; }
    if (!on) return;
    you.gone += d;
    const v = long(p.vel.x, p.vel.z);
    // It runs in threes. Nobody can see every finger: every stride is one slap of the palm.
    if (you.gone < Math.max(0.55, v * 0.13) || v < 0.4) return;
    you.gone = 0;
    you.side = -you.side;
    const hx = p.vel.x / v, hz = p.vel.z / v, x = p.pos.x + hx * 0.16 - hz * you.side * 0.12, z = p.pos.z + hz * 0.16 + hx * you.side * 0.12;
    const h = standsAt(x, z);
    if (h <= 0) return;
    const k = deepness(h), hard = k * Math.min(1, 0.25 + v * 0.07);
    count.hand++;
    stomp(x, z, p.vel.x, p.vel.z, 0.13, hard, 4, 3, hard > 0.7 ? 1 : 0);
    ringAt(clock, x, z, 0.34 + 0.22 * hard, 0.13, 0.10 + 0.05 * hard, reachOf(x, z, 1.7), 0.55);
  }
  /** Down from a jump, or off something: one real ring of it. */
  function land(e) {
    const p = e && e.position ? e.position : ctx.state.player.pos;
    if (!p || p.y > 0.6) return;
    const h = standsAt(p.x, p.z);
    if (h <= 0 || ctx.state.player.boat || ctx.state.player.car) return;
    const v = ctx.state.player.vel, hard = deepness(h) * Math.min(1.1, 0.45 + Math.abs(e.impact || 6) * 0.045);
    count.land++;
    stomp(p.x, p.z, v.x * 0.5, v.z * 0.5, 0.22, hard, 9, 7, 2, LOW);
    add(CROWN, p.x, 0, p.z, v.x * 0.1, 0, v.z * 0.1, 0.42, 0.42 + 0.2 * hard);
    ringAt(clock, p.x, p.z, 0.75, 0.17, 0.26, reachOf(p.x, p.z, 2.5), 0.75);
  }
  if (ctx.bus) ctx.bus.on('land', land);

  /* ---------------------------------------------------------- the Protector */
  const him = { beat: -1, since: 9 };
  function protector(dt, m) {
    him.since += dt;
    const v = long(m.vel.x, m.vel.z);
    // His legs go by a clock of their own, and a foot comes down where it is farthest forward.
    const beat = Math.floor(((m.gait || 0) / TAU + 0.25) * 2) % 2;
    if (beat === him.beat) return;
    const first = him.beat < 0;
    him.beat = beat;
    // At full speed his legs whirl. More than seven splashes a second are one long smear.
    if (first || him.since < 0.14 || v < 0.8 || m.pos.y > 0.5 || !near(m.pos.x, m.pos.z)) return;
    him.since = 0;
    const big = Math.max(0.6, m.scale || 1), side = beat ? -1 : 1, s = Math.sin(m.yaw), k = Math.cos(m.yaw);
    const fx = side * HIP_X * big, fz = -0.34 * big * Math.min(1, v / 4);
    const x = m.pos.x + k * fx + s * fz, z = m.pos.z - s * fx + k * fz;
    const h = standsAt(x, z);
    if (h <= 0) return;
    const hard = deepness(h) * Math.min(1.25, 0.55 + v * 0.07);
    count.him++;
    stomp(x, z, m.vel.x, m.vel.z, 0.40 * big, hard, 7, 8, 3, SHEET, 1.25);
    stomp(x, z, m.vel.x * 0.6, m.vel.z * 0.6, 0.38 * big, hard * 0.7, 4, 2, 0, LOW);
    ringAt(clock, x, z, 0.95, 0.24 * big, 0.34 * big, reachOf(x, z, 3.5), 0.95);
  }

  /* ------------------------------------------------------------ the walkers */
  const was = new Map();
  const WHO = ['grownup', 'redhead', 'kid'];
  for (let i = 0; i < 3; i++) was.set(WHO[i], [true, true]);
  function folk(people) {
    for (let n = 0; n < 3; n++) {
      const one = people[WHO[n]];
      if (!one) continue;
      const foot = one.foot, w = was.get(WHO[n]);
      for (let i = 0; i < 2; i++) {
        const o = foot[i], came = w[i] && !o.air;
        w[i] = o.air;
        if (!came || o.gy > 0.05 || !near(o.x, o.z)) continue;
        const h = standsAt(o.x, o.z);
        if (h <= 0) continue;
        const far = long(o.x - o.fx, o.z - o.fz), v = Math.min(5, far * 2.2), hard = deepness(h) * Math.min(0.85, 0.22 + v * 0.13);
        count.friend++;
        const c = far > 0.05 ? (o.x - o.fx) / far : 0, s = far > 0.05 ? (o.z - o.fz) / far : 0;
        stomp(o.x, o.z, c * v, s * v, 0.12, hard, 4, 3, 0);
        ringAt(clock, o.x, o.z, 0.30 + 0.25 * hard, 0.14, 0.12, reachOf(o.x, o.z, 1.6), 0.55);
      }
    }
  }

  /* ---------------------------------------------------------------- the car */
  const ride = { gone: 0, mist: 0, mark: 0, x: 0, z: 0, wet: false, open: false };
  const SIDE = [1, -1, 1, -1], WHEEL_X = [WHEEL_XF, WHEEL_XF, WHEEL_XR, WHEEL_XR], WHEEL_Z = [AXLE_F, AXLE_F, AXLE_R, AXLE_R];
  function wheels(dt, c) {
    const v = long(c.v, c.s), go = c.v < 0 ? -1 : 1;
    const s = Math.sin(c.syaw), k = Math.cos(c.syaw);
    const step = v * dt;
    if (long(c.sx - ride.x, c.sz - ride.z) > 3) { ride.open = false; ride.gone = 0; }
    ride.x = c.sx; ride.z = c.sz;
    if (c.y > 0.3) return;
    // Over the ground it goes this way, and that is the way everything it throws is carried.
    const wx = -s * c.v + k * c.s, wz = -k * c.v - s * c.s;
    ride.gone += step; ride.mist += step;
    const fast = Math.min(1, v / 14), beat = ride.gone > 0.36, hang = ride.mist > 0.45;
    let any = 0;
    for (let i = 0; i < 4; i++) {
      const side = SIDE[i], x0 = WHEEL_X[i], z0 = WHEEL_Z[i];
      const x = c.sx + k * side * x0 + s * z0, z = c.sz - s * side * x0 + k * z0;
      const h = standsAt(x, z), rear = i > 1;
      if (h > 0) {
        any = Math.max(any, deepness(h));
        if (!beat || v < 1.2) continue;
        const d = deepness(h) * (rear ? 0.75 : 1), few = splash.few;
        count.car++;
        // THE WING. Out to the side, up as high as the speed allows, and carried along.
        const ox = k * side, oz = -s * side;
        const n = 1 + (rnd() < few * 0.8 ? 1 : 0);
        for (let j = 0; j < n; j++) {
          const out = (0.9 + 3.6 * fast * d) * (0.75 + 0.5 * rnd()), up = (0.8 + 4.6 * fast * d) * (0.7 + 0.6 * rnd());
          let at = rnd() * step * 2;
          // It is strewn back along the way it came, but not to before the water began.
          if (standsAt(x - (wx / Math.max(v, 1)) * at, z - (wz / Math.max(v, 1)) * at) <= 0) at = 0;
          add(rnd() < 0.7 ? SHEET : LOW, x + ox * 0.12 - wx / Math.max(v, 1) * at, 0, z + oz * 0.12 - wz / Math.max(v, 1) * at, ox * out + wx * 0.48, up, oz * out + wz * 0.48, 0.34 + 0.42 * fast, (0.24 + 0.78 * fast * d) * (0.8 + 0.5 * rnd()));
        }
        // Inside the wing it is so fine that it is white: that is what gives it a body.
        if (!rear) add(MIST, x + ox * 0.2, 0.12, z + oz * 0.2, ox * (1.5 + 4.5 * fast * d) + wx * 0.55, 1.2 + 4.2 * fast * d, oz * (1.5 + 4.5 * fast * d) + wz * 0.55, 0.5 + 0.3 * fast, 0.30 + 0.55 * fast * d);
        for (let j = 0; j < Math.round((rear ? 0.6 : 1.4) * few * (0.4 + fast)); j++) {
          const out = (0.8 + 4.6 * fast) * (0.35 + 0.9 * rnd()), up = (0.9 + 4.4 * fast * d) * (0.4 + 0.7 * rnd());
          add(BEADS, x + ox * 0.14, 0.04, z + oz * 0.14, ox * out + wx * (0.15 + 0.35 * rnd()), up, oz * out + wz * (0.15 + 0.35 * rnd()), 0.25 + up * 0.2, 0.05 + 0.07 * rnd() * (0.5 + fast));
        }
      }
      // Fine mist hangs behind it: a lot after a puddle, a little off any wet street.
      if (rear && hang && v > 3) {
        const damp = dampAt(x, z), full = h > 0;
        if (!full && (damp < 0.4 || place.waterAt(x, z) > 0 || place.sampleGroundY(x, z) > 0.05)) continue;
        count.mist++;
        const size = full ? 0.42 + 0.50 * fast : 0.28 + 0.34 * fast, up = full ? 0.9 + 1.6 * fast : 0.35 + 0.7 * fast;
        add(MIST, x + s * go * 0.35 + (rnd() - 0.5) * 0.3, 0.10 + 0.25 * rnd() * (full ? 1 : 0.3), z + k * go * 0.35 + (rnd() - 0.5) * 0.3, wx * 0.42 + (rnd() - 0.5) * 0.8 + k * side * 0.3, up, wz * 0.42 + (rnd() - 0.5) * 0.8 - s * side * 0.3, (full ? 1.1 : 0.55) + 0.5 * rnd(), size * (0.8 + 0.5 * rnd()));
        if (!full && level > 0) add(BEADS, x + s * go * 0.2, 0.06, z + k * go * 0.2, wx * 0.35 + (rnd() - 0.5) * 0.7, 0.9 + 1.5 * fast * rnd(), wz * 0.35 + (rnd() - 0.5) * 0.7, 0.4, 0.035 + 0.03 * rnd());
      }
    }
    if (beat) ride.gone = 0;
    if (hang) ride.mist = 0;
    // And the two tracks, which close again behind it.
    if (v > 0.6) {
      ride.mark += step;
      if (any > 0) {
        const str = (0.35 + 0.65 * fast) * any, fresh = ride.mark > 1.9 || !ride.open;
        // A track runs between two spots. So it starts with two where the water starts, and one of no strength
        // before them parts it from the last puddle's. And it ends where the last one lies.
        if (!ride.open) { trackAt(clock, c.sx, c.sz, 0, true); trackAt(clock, c.sx, c.sz, str, true); }
        trackAt(clock, c.sx, c.sz, str, fresh);
        if (fresh) ride.mark = 0;
      }
      ride.open = any > 0;
    }
  }

  /* ------------------------------------------------------------ what lights it */
  const lamps = U.uLamps.value, best = [0, 0, 0, 0];
  let lampT = 0;
  const _v = new THREE.Vector3();
  /** The four lamps nearest to where you are going, off the ones that are being drawn. */
  function lights(dt, p) {
    const on = NIGHT.value;
    for (let i = 0; i < 4; i++) if (lamps[i * 4 + 3] > 0) lamps[i * 4 + 3] = Math.max(0.0001, on);
    if (on <= 0.01) { lamps.fill(0); lampT = 0; return; }
    lampT -= dt;
    if (lampT > 0) return;
    lampT = 0.35;
    best.fill(1e9); lamps.fill(0);
    const kind = place.lamps();
    for (let w = 0; kind && w < 2; w++) {
      const b = w ? kind.far : kind.near, a = b.mesh.instanceMatrix.array;
      for (let i = 0; i < b.mesh.count; i++) {
        const x = a[i * 16 + 12], z = a[i * 16 + 14], d = (x - p.x) ** 2 + (z - p.z + 5) ** 2;
        for (let j = 0; j < 4; j++) {
          if (d >= best[j]) continue;
          for (let q = 3; q > j; q--) { best[q] = best[q - 1]; lamps.copyWithin(q * 4, q * 4 - 4, q * 4); }
          best[j] = d;
          lamps[j * 4] = x; lamps[j * 4 + 1] = 5.0; lamps[j * 4 + 2] = z; lamps[j * 4 + 3] = on;
          break;
        }
      }
    }
  }
  function light() {
    // Overhead it is what the ground is lit by, low down half of that and half the haze.
    // How bright is the sky's business, and what colour mostly the haze's: straight overhead the
    // sky of this town is violet, and water that flies about before grey houses is not.
    const k0 = 0.25 * (1 - 0.48 * L.night), a = L.sh[0], h = L.haze;
    const k1 = 0.7 * k0 * (a.x * 0.30 + a.y * 0.59 + a.z * 0.11) / Math.max(0.0005, h.r * 0.30 + h.g * 0.59 + h.b * 0.11), k2 = 0.3 * k0;
    const up = U.uHigh.value, sun = U.uSunC.value, e = ctx.camera.matrixWorldInverse.elements;
    up.r = a.x * k2 + h.r * k1; up.g = a.y * k2 + h.g * k1; up.b = a.z * k2 + h.b * k1;
    U.uLow.value.copy(U.uHigh.value).multiplyScalar(0.5).lerp(h, 0.5);
    // Behind rain clouds there is a sun, but no rays of it.
    const k = Math.min(0.9, L.sunI * 0.22) * (1 - L.night) * (1 - 0.85 * Math.min(1, L.rain));
    sun.r = L.sun.r * k; sun.g = L.sun.g * k; sun.b = L.sun.b * k;
    if (ctx.engine && ctx.engine.sunDir) U.uSunD.value.copy(ctx.engine.sunDir).normalize();
    U.uReach.value.set(L.near, L.far);
    // Straight up, as the eye sees it: that is the second column, and no sum is needed for it.
    const u = U.uUp.value; u.x = e[4]; u.y = e[5]; u.z = e[6];
  }

  /* -------------------------------------------------------------- every frame */
  /**
   * @param {number} dt
   * @param {object} s     the game's state
   * @param {object} look  engine/look.js's answer: what falls, and the light it falls in
   * @param {number} time  the world's own clock, which the ground's shader has as uTime
   */
  function update(dt, s, look, time) {
    L = look;
    clock = time;
    if (!L || !ctx.camera) return;
    // Whether it is raining HERE, in the lens of the one who looks; on the water it is the same.
    const rain = L.gorge ? 0 : L.rain;
    tickFace(dt, time, rain);
    FACE.uSay.value = ctx.engine && ctx.engine.lens && ctx.engine.lens.up ? 1 : 0;
    const p = s.player;
    if (p && dt > 0 && s.phase !== 'falling' && !L.gorge) {
      const live = s.phase === 'playing' || s.phase === 'dead' || s.phase === 'won';
      if (live) {
        hand(dt, p);
        if (s.monster) protector(dt, s.monster);
        let cur = null;
        if (p.car && ctx.cars) for (let i = 0; i < ctx.cars.pool.length; i++) if (ctx.cars.pool[i].mode === 'driven') { cur = ctx.cars.pool[i]; break; }
        if (cur) wheels(dt, cur); else ride.open = false;
      }
      if (ctx.friends && ctx.friends.people) folk(ctx.friends.people);
    }
    splash.update(dt, rain);
    if (!splash.mesh.visible) return;
    light();
    lights(dt, p ? p.pos : ctx.camera.position);
    ctx.camera.getWorldDirection(_v);
    U.uAt.value.set(ctx.camera.position.x + _v.x * 5.2, ctx.camera.position.z + _v.z * 5.2);
    // The rain drums on the car you are in, or the one that stands nearest.
    let c = null, d = 16 * 16;
    if (ctx.cars && rain > 0.01 && level > 0) for (let i = 0; i < ctx.cars.pool.length; i++) {
      const q = ctx.cars.pool[i];
      if (!q.key) continue;
      const e = q.mode === 'driven' ? -1 : (q.x - U.uAt.value.x) ** 2 + (q.z - U.uAt.value.y) ** 2;
      if (e < d) { d = e; c = q; }
    }
    if (c) { U.uCar.value.set(c.mode === 'driven' ? c.sx : c.x, c.mode === 'driven' ? c.sz : c.z, c.mode === 'driven' ? c.syaw : c.yaw, 1); U.uCarY.value = c.y; } else U.uCar.value.w = 0;
  }

  function reset() {
    splash.reset();
    clearFace();
    you.x = 1e9; you.gone = 0; him.beat = -1; him.since = 9; ride.open = false; ride.gone = ride.mist = ride.mark = 0; lampT = 0;
    for (let i = 0; i < 3; i++) { const w = was.get(WHO[i]); w[0] = w[1] = true; }
  }

  return {
    mesh: splash.mesh, update, reset, standsAt, dampAt,
    setTier(t) { level = Math.max(0, Math.min(3, t | 0)); splash.setTier(level); },
    /** For tools/puddles.mjs: what there is, and who has done what. */
    info: () => ({ ...faceInfo(), ...count, thrown: splash.thrown, size: splash.size, cards: splash.cards(), on: splash.mesh.visible, lamps: [...lamps] }),
    splash, count,
    dispose() { splash.dispose(); },
  };
}
