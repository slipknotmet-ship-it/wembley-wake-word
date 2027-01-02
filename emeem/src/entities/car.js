import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import {
  cityIndex, carSpot, CAR_PITCH, fallsLipZ, inFallsVoid, biomeMix, CITY,
} from '../world/biome.js';
import { wetOrIce, shoreNear, onRoad } from '../world/coast.js';
import { riseAt } from '../world/way.js';
import { NIGHT } from '../world/props.js';
import { createCarArt, HELM_TURN, WHEEL_R } from './carBody.js';

/**
 * EMEEM - cars you can drive.
 *
 * Parked down every city street, and yours by walking into one. A car is the
 * fastest thing in the game and that is the whole of its case. Against it: it
 * takes a moment to get going, it needs room to turn, it cannot jump, and a city
 * is made of things to hit. Scraping along something costs speed. Hitting it
 * square stops you dead, costs a third of the car, and leaves you sitting there
 * while the Protector walks up.
 *
 * The rules that keep it from being the way to win:
 *   - ONE gauge, for fuel and for damage. Thirty-three seconds at the wheel is
 *     all there is, and every real crash takes eleven of them.
 *   - He cuts corners. chase() works out where you are going to be and sends him
 *     there, so driving round and round him ends with him standing in the road.
 *   - He is left behind but never lost: past CONFIG.world.car.leash he runs as
 *     fast as you drive.
 *
 * DRIVING RUNS IN THE FIXED 120 Hz STEP, from player.fixedUpdate. Everything on
 * screen runs in update(). Nothing here allocates per step.
 *
 * Forward is (-sin yaw, -cos yaw) and right is (cos yaw, -sin yaw), the same
 * convention as the hand, the canoe and the Protector.
 */

const C = CONFIG.world.car;
const GY = CONFIG.world.groundY;
const TAU = Math.PI * 2;
/** Cars that can exist at once. A band shows six; the rest are the ones you left. */
const POOL = 9;
/** Parked cars are put out within this distance and taken in again past the next. */
const SHOW = 82;
const DROP = 100;
/** Beyond this they are drawn from the cheap model. */
const NEAR = 25;

/**
 * THE SHAPE THAT HITS THINGS: circles down the length of the body, [forward,
 * right, radius]. A box has corners that catch; circles slide off what they
 * brush, which is the difference between a scrape and a dead stop.
 */
const HULL = [
  [1.74, -0.40, 0.38], [1.74, 0.40, 0.38],
  [1.05, 0, 0.82], [0, 0, 0.82], [-1.05, 0, 0.86],
  [-1.74, -0.43, 0.38], [-1.74, 0.43, 0.38],
];
const HALF_L = C.length / 2;
const HALF_W = C.width / 2;
/** How far from its middle a car can touch anything. */
const REACH = 2.2;

const wrap = (a) => { let x = (a + Math.PI) % TAU; if (x < 0) x += TAU; return x - Math.PI; };
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));

// Scratch, hoisted: the step runs 120 times a second.
const _lo = new THREE.Vector3();
const _hi = new THREE.Vector3();
const _hits = [];
const _mix = { a: 0, b: 0, w: 0 };
const _spot = { x: 0, z: 0, yaw: 0, paint: 0 };
const _hit = { depth: 0, nx: 0, nz: 0, at: 0, soft: false };

export function createCars(ctx) {
  const { state, bus } = ctx;
  /** Lakes and the sea are walls to a car, and so is ice. */
  const waterAt = (x, z) => wetOrIce(x, z, state.env);
  const group = new THREE.Group();
  group.name = 'cars';
  const art = createCarArt(ctx, group);

  /**
   * `key` names the parking space it came from, 0 for an empty place in the pool.
   * `mode`: 'parked' stands still and is solid, 'driven' has you in it, 'loose'
   * is rolling to a stop with nobody in it.
   */
  const pool = [];
  for (let i = 0; i < POOL; i++) {
    pool.push({
      key: 0, mode: 'parked', x: 0, z: 0, y: GY, yaw: 0, paint: 0, kerb: [0, 0], soft: false,
      v: 0, s: 0,                  // speed forward and sideways, m/s
      steer: 0,                    // -1..1, the front wheels. + turns left
      omega: 0,                    // rad/s it is really turning at
      gauge: 1, hold: false, solid: false,
      dent: [0, 0, 0, 0],          // front, back, left, right
      sx: 0, sz: 0, syaw: 0,       // where it is SEEN, see update()
      // Cosmetic only, written in update():
      spin: 0, lean: 0, squat: 0, slope: 0, brake: 0, bump: 0, lamps: 0, accel: 0, lastV: 0, puff: 0,
      boxes: [0, 1, 2].map(() => ({ min: new THREE.Vector3(), max: new THREE.Vector3() })),
    });
  }
  /** Spaces whose car has been driven off. It does not grow back this run. */
  const taken = new Set();
  /** The one you are in, or null. */
  let cur = null;
  let aboardT = 0;
  let stun = 0;
  let crashCool = 0;
  let backing = false;
  // Up against something: seconds since it was touched, which way off it is, and
  // for how much longer that is worth knowing.
  let touched = 9, wallT = 0, wallX = 0, wallZ = 0;
  let pinned = 0;                   // seconds spent getting nowhere against it
  let shunt = 0, shuntGone = 0;     // seconds left of backing off it, metres backed
  let gas = 0;                      // -1 reverse, 0 none, 1 forward: what the foot is doing
  let braking = 0;
  let saving = false;
  let scrapeT = 0;                  // seconds of sparks left from a touch
  let scrapeX = 0, scrapeZ = 0;
  let scanT = 0;
  let softMul = 1;
  let slowMul = 1;
  let onIce = false;
  let stats = { crashes: 0, scrapes: 0, saves: 0, drives: 0 };

  // ------------------------------------------------------------- the parking

  /** Off the map until you have gone over the falls: the city is a surprise. */
  function hidden() {
    const p = state.player.pos;
    return p.z > fallsLipZ(p.x) - 3 && !(ctx.falls && ctx.falls.used());
  }

  const keyOf = (n, row, k) => 1 + n * 65536 + row * 32768 + (k + 16384);

  function clearSolid(c) {
    if (!c.solid) return;
    c.solid = false;
    const list = ctx.world.extras;
    for (let i = 0; i < 3; i++) {
      const at = list.indexOf(c.boxes[i]);
      if (at >= 0) { list[at] = list[list.length - 1]; list.length--; }
    }
  }
  /**
   * Three boxes down its length, because one box round a car parked at an angle
   * is half a metre of wall you cannot see at every corner.
   */
  function fillBoxes(c) {
    const s = Math.sin(c.yaw), k = Math.cos(c.yaw);
    const hl = HALF_L / 3 - 0.02;
    const hx = Math.abs(s) * hl + Math.abs(k) * (HALF_W - 0.04);
    const hz = Math.abs(k) * hl + Math.abs(s) * (HALF_W - 0.04);
    for (let i = 0; i < 3; i++) {
      const t = (i - 1) * (HALF_L * 2 / 3);
      const b = c.boxes[i];
      b.min.set(c.x - s * t - hx, GY, c.z - k * t - hz);
      b.max.set(c.x - s * t + hx, c.y + 0.95, c.z - k * t + hz);
    }
  }
  function makeSolid(c) {
    if (c.solid) return true;
    fillBoxes(c);
    // Never round somebody. He or you would be thrown out of it sideways.
    const p = state.player.pos, m = state.monster.pos, mr = 0.8 * state.monster.scale + 0.05;
    for (let i = 0; i < 3; i++) {
      const b = c.boxes[i];
      if (p.x > b.min.x - 0.47 && p.x < b.max.x + 0.47 && p.z > b.min.z - 0.47 && p.z < b.max.z + 0.47) return false;
      if (m.x > b.min.x - mr && m.x < b.max.x + mr && m.z > b.min.z - mr && m.z < b.max.z + mr) return false;
    }
    for (let i = 0; i < 3; i++) ctx.world.extras.push(c.boxes[i]);
    c.solid = true;
    return true;
  }

  function empty(c) {
    clearSolid(c);
    c.key = 0;
  }

  function park(c, key, spot) {
    c.key = key; c.mode = 'parked';
    c.x = spot.x; c.z = spot.z; c.yaw = spot.yaw; c.paint = spot.paint;
    c.y = ctx.world.sampleGroundY(c.x, c.z); c.kerb[0] = c.kerb[1] = ctx.world.streets.heightAt(c.x, c.z);
    c.v = c.s = c.steer = c.omega = 0;
    c.gauge = 1; c.hold = false;
    c.dent[0] = c.dent[1] = c.dent[2] = c.dent[3] = 0;
    c.spin = c.lean = c.squat = c.slope = c.brake = c.bump = c.lamps = c.accel = c.lastV = c.puff = 0;
    makeSolid(c);
  }

  /** Puts out the cars round about, and takes in the ones left far behind. */
  function scan() {
    const p = state.player.pos;
    const off = hidden();
    for (let i = 0; i < POOL; i++) {
      const c = pool[i];
      if (!c.key || c === cur) continue;
      if (off || Math.hypot(c.x - p.x, c.z - p.z) > DROP) empty(c);
      // Somebody was standing in the space when it was put out, so it had to be
      // something to walk through. Ask again until he has gone.
      else if (c.mode === 'parked') makeSolid(c);
    }
    if (off || api.still) return;
    const n = cityIndex(p.z);
    if (n < 0) return;
    const at = Math.round((p.x - 6) / CAR_PITCH);
    for (let row = 0; row < 2; row++) {
      for (let k = at - 2; k <= at + 2; k++) {
        carSpot(n, row, k, _spot);
        if (Math.hypot(_spot.x - p.x, _spot.z - p.z) > SHOW) continue;
        if (shoreNear(_spot.x, _spot.z, 5, state.env)) continue;       // where the sea comes round to the first streets
        const key = keyOf(n, row, k);
        if (taken.has(key)) continue;
        let free = null;
        let here = false;
        for (let i = 0; i < POOL; i++) {
          if (pool[i].key === key) here = true;
          else if (!pool[i].key && !free) free = pool[i];
        }
        if (!here && free) park(free, key, _spot);
      }
    }
  }

  // ---------------------------------------------------------- getting in, out

  /** Metres from a point to the bodywork; 0 inside it. */
  function gapTo(c, x, z) {
    const dx = x - c.x, dz = z - c.z;
    const s = Math.sin(c.yaw), k = Math.cos(c.yaw);
    const ahead = Math.abs(-dx * s - dz * k) - HALF_L;
    const side = Math.abs(dx * k - dz * s) - HALF_W;
    return Math.hypot(Math.max(0, ahead), Math.max(0, side));
  }

  function board(c) {
    cur = c;
    clearSolid(c);
    c.mode = 'driven';
    taken.add(c.key);
    aboardT = 0;
    stun = 0;
    crashCool = 0;
    backing = false;
    gas = 0;
    touched = 9;
    wallT = pinned = shunt = 0;
    softMul = slowMul = 1;
    const p = state.player;
    p.car = 1;
    p.fuel = c.gauge;
    p.pos.x = c.x; p.pos.z = c.z;
    p.vel.set(0, 0, 0);
    p.yaw = c.yaw;
    tailX = c.x; tailZ = c.z; driven = pace = 0;
    stats.drives++;
    bus.emit('drive', { times: stats.drives });
    bus.emit('shake', { amount: 0.12 });
  }

  const PH = CONFIG.player.radius;
  /** Room for a hand to stand at (x, z): nothing solid, dry, nobody there. */
  function roomAt(x, z, c) {
    if (ctx.world.waterAt(x, z) > 0 || inFallsVoid(x, z, 0.5)) return false;
    if (gapTo(c, x, z) < PH + 0.12) return false;
    _lo.set(x - PH - 0.1, GY + 0.05, z - PH - 0.1);
    _hi.set(x + PH + 0.1, GY + CONFIG.player.height, z + PH + 0.1);
    if (ctx.world.queryAABB(_lo, _hi, _hits).length) return false;
    if (gateAt(x, z, PH)) return false;
    return !someoneNear(x, z, PH + 0.4);
  }

  /**
   * Where you are put down: at the driver's door if there is room, else the other
   * side, else the nearest open ground there is. `near` asks for the side facing
   * the Protector instead - he has just lifted you out.
   */
  function putDown(c, near) {
    const p = state.player, m = state.monster.pos;
    const s = Math.sin(c.yaw), k = Math.cos(c.yaw);
    let bx = c.x, bz = c.z, best = Infinity;
    for (let ring = 0; ring < 9; ring++) {
      const n = 16 + ring * 4;
      for (let i = 0; i < n; i++) {
        // Round the outline of the car rather than round a point in it.
        const a = (i / n) * TAU;
        const out = 0.75 + ring * 0.6;
        const side = -Math.cos(a) * (HALF_W + out);
        const ahead = Math.sin(a) * (HALF_L + out);
        const x = c.x + k * side - s * ahead;
        const z = c.z - s * side - k * ahead;
        if (!roomAt(x, z, c)) continue;
        const dm = Math.hypot(x - m.x, z - m.z);
        // From the driver's door, and not into his arms.
        const v = near ? Math.abs(dm - 1.5)
          : (side > 0 ? 0.7 : 0) + Math.abs(ahead - 0.2) + Math.max(0, 3 - dm) * 3 + (ahead * c.v > 1.5 ? 20 : 0);
        if (v < best) { best = v; bx = x; bz = z; }
      }
      if (best < Infinity) break;
    }
    p.pos.x = bx; p.pos.z = bz;
    p.pos.y = ctx.world.sampleGroundY(bx, bz);
    p.vel.set(0, 0, 0);
    p.grounded = true;
    p.groundY = p.pos.y;
    return best < Infinity;
  }

  /** Out of the car, for whatever reason. It rolls on without you and stops. */
  function leave(why) {
    if (!cur) return;
    const c = cur;
    cur = null;
    c.gauge = state.player.fuel;
    c.hold = true;
    c.mode = 'loose';
    // Lifted out of it, or the world has stopped: nothing will roll it any more.
    if (why === 'caught' || why === 'over') c.v = c.s = 0;
    state.player.car = 0;
    state.player.fuel = 0;
    state.player.carSpeed = 0;
    state.input.jumpPressed = false;
    // Falling off the edge of the map is somebody else's business: do not touch
    // the position then, only the car.
    if (state.phase !== 'falling') putDown(c, why === 'caught');
    bus.emit('undrive', { finished: c.gauge <= 0, why });
  }

  // ----------------------------------------------------------- hitting things

  const someoneNear = (x, z, r) => !!(ctx.friends && ctx.friends.near && ctx.friends.near(x, z, r));

  /**
   * An arch has no collider: pickups.js pushes a hand off its pillars by itself.
   * A car asks here instead. Fills _g with the box, if (x, z) is within r of one.
   */
  const _g = { x0: 0, x1: 0, z0: 0, z1: 0 };
  function gateAt(x, z, r) {
    const list = ctx.pickups && ctx.pickups.quests;
    if (!list) return false;
    const Q = CONFIG.pickups.quest;
    for (let i = 0; i < list.length; i++) {
      const q = list[i];
      if (q.kind !== 'gate' || Math.abs(q.z - z) > r + 0.5 || Math.abs(q.x - x) > Q.gateOuter + r) continue;
      for (let part = 0; part < 3; part++) {
        // Two pillars, and the leaves while they are shut.
        if (part === 2 && q.open >= 0.55) continue;
        _g.x0 = part === 0 ? q.x - Q.gateOuter : part === 1 ? q.x + Q.gateHalf + 0.05 : q.x - Q.gateHalf;
        _g.x1 = part === 0 ? q.x - Q.gateHalf - 0.05 : part === 1 ? q.x + Q.gateOuter : q.x + Q.gateHalf;
        const d = part === 2 ? 0.12 : 0.5;
        _g.z0 = q.z - d; _g.z1 = q.z + d;
        const nx = clamp(x, _g.x0, _g.x1) - x, nz = clamp(z, _g.z0, _g.z1) - z;
        if (nx * nx + nz * nz < r * r) return true;
      }
    }
    return false;
  }

  /** Keeps the deepest contact of one hull circle against one box in _hit. */
  function against(px, pz, r, ahead, x0, x1, z0, z1) {
    const qx = clamp(px, x0, x1), qz = clamp(pz, z0, z1);
    let nx = px - qx, nz = pz - qz;
    const d2 = nx * nx + nz * nz;
    if (d2 >= r * r) return;
    let depth;
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2);
      nx /= d; nz /= d;
      depth = r - d;
    } else {
      // The middle of the circle is inside the box: out by the nearest face.
      const l = px - x0, rr = x1 - px, t = pz - z0, b = z1 - pz;
      const m = Math.min(l, rr, t, b);
      nx = m === l ? -1 : m === rr ? 1 : 0;
      nz = nx ? 0 : m === t ? -1 : 1;
      depth = m + r;
    }
    if (depth > _hit.depth) { _hit.depth = depth; _hit.nx = nx; _hit.nz = nz; _hit.at = ahead; _hit.soft = false; }
  }

  /** How high a thing stands over what it stands on: the road, or a sidewalk a hand higher. */
  const tall = (b) => b.max.y - GY - (b.on || 0);

  /** Deepest thing this car is in, into _hit. False if it is in the clear. */
  function touching(c) {
    _hit.depth = 0; _hit.soft = false;
    const s = Math.sin(c.yaw), k = Math.cos(c.yaw);
    _lo.set(c.x - REACH, GY + C.bump, c.z - REACH);
    _hi.set(c.x + REACH, GY + C.height, c.z + REACH);
    ctx.world.queryAABB(_lo, _hi, _hits);
    const m = state.monster;
    // Knocked senseless he is just something large standing in the road.
    const him = (m.stunT > 0 || m.sitT > 0) && Math.hypot(m.pos.x - c.x, m.pos.z - c.z) < REACH + 0.7 * m.scale;
    for (let i = 0; i < HULL.length; i++) {
      const h = HULL[i];
      const px = c.x - s * h[0] + k * h[1];
      const pz = c.z - k * h[0] - s * h[1];
      for (let j = 0; j < _hits.length; j++) {
        const b = _hits[j];
        // Low enough for a hand to step over is low enough to drive over.
        if (tall(b) <= C.bump) continue;
        against(px, pz, h[2], h[0], b.min.x, b.max.x, b.min.z, b.max.z);
      }
      if (gateAt(px, pz, h[2])) against(px, pz, h[2], h[0], _g.x0, _g.x1, _g.z0, _g.z1);
      if (him) {
        const r = 0.6 * m.scale;
        against(px, pz, h[2] + r, h[0], m.pos.x, m.pos.x, m.pos.z, m.pos.z);
      }
      // Water, and the drop on the far side of the first city, are walls. Which
      // way is out is read off the field itself, a stride to either side. A frozen
      // lake is no wall: it runs out over the edge of the ice, slower and slower
      // (see ground()), and that is as far as anybody would drive.
      const iced = ctx.world.iceAt(px, pz);
      if (iced > 0 ? iced > 0.6 : waterAt(px, pz) > 0) {
        let gx = waterAt(px + 0.5, pz) - waterAt(px - 0.5, pz);
        let gz = waterAt(px, pz + 0.5) - waterAt(px, pz - 0.5);
        const l = Math.hypot(gx, gz);
        if (l > 1e-5) { gx /= -l; gz /= -l; } else { gx = 0; gz = pz > c.z ? -1 : 1; }
        if (_hit.depth < 0.06) { _hit.depth = 0.06; _hit.nx = gx; _hit.nz = gz; _hit.at = h[0]; _hit.soft = iced > 0; }
      } else if (inFallsVoid(px, pz, 0) && _hit.depth < 0.06) {
        _hit.depth = 0.06; _hit.nx = 0; _hit.nz = -1; _hit.at = h[0]; _hit.soft = false;
      }
    }
    return _hit.depth > 0;
  }

  /** Low things go under the wheels with a jolt. */
  function overBumps(c) {
    if (Math.abs(c.v) < 1.5) return;
    // The sea wall and the rail of the park: over it goes, and you feel it.
    const lead = c.v < 0 ? -1.6 : 1.6;
    // (What a kerb leaves of its soft jolt is no reason to take a wall or a log without one.)
    if (c.bump <= (c.soft ? 0.4 : 0) && onRoad(state.env) && riseAt(c.x - Math.sin(c.yaw) * lead, c.z - Math.cos(c.yaw) * lead) > 0.25) {
      c.bump = 1; c.soft = false; c.v *= 0.8;
      if (c === cur) bus.emit('shake', { amount: 0.3 });
    }
    // A kerb under the front wheels, and then under the back ones: soft, and it costs nothing. (Only a kerb: a dune is none.)
    for (let e = 0; e < 2; e++) {
      const a = e ? 1.25 : -1.25, y = ctx.world.streets.heightAt(c.x + Math.sin(c.yaw) * a, c.z + Math.cos(c.yaw) * a);
      if (Math.abs(y - c.kerb[e]) < 0.09) continue;
      c.kerb[e] = y;
      if (c.bump < 0.4) { c.bump = 0.4; c.soft = true; }
      if (c === cur) bus.emit('shake', { amount: 0.08 });
    }
    _lo.set(c.x - 0.8, GY + 0.04, c.z - 0.8);
    _hi.set(c.x + 0.8, GY + C.bump + 0.15, c.z + 0.8);
    ctx.world.queryAABB(_lo, _hi, _hits);
    for (let i = 0; i < _hits.length; i++) {
      if (tall(_hits[i]) > C.bump) continue;
      if (c.bump <= (c.soft ? 0.4 : 0)) { c.bump = 1; c.soft = false; if (c === cur) bus.emit('shake', { amount: 0.22 }); }
      c.v *= 0.995;
      return;
    }
  }

  /** Which quarter of the car a blow along (nx, nz) lands on: index into dent. */
  function quarter(c, nx, nz) {
    const s = Math.sin(c.yaw), k = Math.cos(c.yaw);
    const ahead = -nx * s - nz * k;          // the push comes FROM the thing hit
    const side = nx * k - nz * s;
    if (Math.abs(ahead) >= Math.abs(side)) return ahead < 0 ? 0 : 1;
    return side > 0 ? 2 : 3;
  }

  /**
   * THE CRASH. Dead stop, a little bounce, a third of the gauge, and three
   * quarters of a second in which nothing you do has any effect.
   */
  function crash(c, nx, nz, x, z, hard) {
    stats.crashes++;
    crashCool = 0.7;
    stun = C.crashStun;
    backing = false;
    shunt = pinned = 0;
    c.dent[quarter(c, nx, nz)] = Math.min(1, c.dent[quarter(c, nx, nz)] + 0.5);
    state.player.fuel = Math.max(0, state.player.fuel - C.crashCost);
    // 1/3 three times is 1 only on paper.
    if (state.player.fuel < 0.012) state.player.fuel = 0;
    c.gauge = state.player.fuel;
    art.crash(x, GY + 0.5, z, nx, nz, hard);
    c.squat = -0.09;
    bus.emit('shake', { amount: 0.75 + hard * 0.04 });
    bus.emit('crash', { x, z, speed: hard, left: c.gauge });
  }

  /** Pushes the car out of whatever it is in, and decides what that cost. */
  function collide(c, dt, driven) {
    let hard = 0;
    for (let turn = 0; turn < 4; turn++) {
      if (!touching(c)) break;
      const { nx, nz, at, soft } = _hit;
      c.x += nx * (_hit.depth + 0.002);
      c.z += nz * (_hit.depth + 0.002);
      const s = Math.sin(c.yaw), k = Math.cos(c.yaw);
      let vx = -s * c.v + k * c.s;
      let vz = -k * c.v - s * c.s;
      const into = -(vx * nx + vz * nz);
      // Shouldered off a wall the nose swings away from it.
      const side = nx * k - nz * s;
      if (into > 0.2) c.yaw = wrap(c.yaw - Math.sign(at) * side * clamp(into * 0.02, 0.002, 0.05));
      if (into <= 0) continue;
      if (driven) { touched = 0; wallT = Math.max(wallT, 0.35); wallX = nx; wallZ = nz; }
      const px = c.x - s * at - nx * 0.4, pz = c.z - k * at - nz * 0.4;
      if (into > hard) hard = into;
      if (soft) {
        vx += nx * into; vz += nz * into;
      } else if (driven && into > C.crashSpeed && crashCool <= 0) {
        const back = Math.min(2.6, 0.9 + into * 0.13);
        vx = nx * back; vz = nz * back;
        crash(c, nx, nz, px, pz, into);
      } else {
        // Give up what went into the wall, and some of what ran along it.
        const lost = Math.exp(-1.5 * dt) * (1 - clamp(into * 0.045, 0, 0.35));
        vx = (vx + nx * into * 1.08) * lost;
        vz = (vz + nz * into * 1.08) * lost;
        if (Math.hypot(vx, vz) + into > 2.2) {
          if (scrapeT <= 0 && driven) { stats.scrapes++; bus.emit('shake', { amount: 0.14 }); }
          scrapeT = 0.12;
          scrapeX = px; scrapeZ = pz;
          const q = quarter(c, nx, nz);
          if (c.dent[q] < 0.2) c.dent[q] = Math.min(0.2, c.dent[q] + dt * 0.3);   // scuffed, no worse
        }
      }
      const s2 = Math.sin(c.yaw), k2 = Math.cos(c.yaw);
      c.v = -vx * s2 - vz * k2;
      c.s = vx * k2 - vz * s2;
    }
    return hard;
  }

  // -------------------------------------------------------------- not people

  /**
   * NOBODY IS EVER RUN OVER. Looks down the road the car is really on - round the
   * bend it is in, not straight off its nose - and gives back the fastest it may
   * be going so that it still stops short of whoever is there. 99 means nobody.
   */
  const SAVE_BRAKE = 24;
  /** Room left at each side: the full margin at speed, a hand's breadth at a crawl. */
  const berth = (v) => HALF_W + 0.35 + 0.40 * clamp((v - 1) / 4, 0, 1);
  function peopleAhead(c, along) {
    if (!ctx.friends || !ctx.friends.near) return 99;
    const dir = along < 0 ? -1 : 1;
    const v = Math.abs(along);
    const stop = (v * v) / (2 * SAVE_BRAKE);
    const far = stop + 2.6;
    const wide = berth(v);
    let x = c.x, z = c.z, yaw = c.yaw;
    const bend = v > 1 ? c.omega / c.v : 0;     // radians per metre
    // To the bumper first, then on in steps no longer than the circle is wide.
    let gone = 0;
    let hop = HALF_L - 0.55;
    for (let i = 0; i < 9; i++) {
      yaw += bend * hop * dir;
      x -= Math.sin(yaw) * hop * dir;
      z -= Math.cos(yaw) * hop * dir;
      if (someoneNear(x, z, wide)) return Math.sqrt(2 * SAVE_BRAKE * Math.max(0, gone - 0.75));
      if (gone >= far) break;
      hop = 1.15;
      gone += hop;
    }
    return 99;
  }
  /** Is anybody inside the outline of the car? i: -1 the tail, 0 the middle, 1 the nose. */
  const onSomeone = (c, i) => someoneNear(c.x - Math.sin(c.yaw) * i * 1.25, c.z - Math.cos(c.yaw) * i * 1.25, 0.95);
  /**
   * Moves it, unless that would be onto somebody: the last word, whatever the
   * braking came to. Somebody who has walked up to the far end of it is no reason
   * to stand still, though: away from him is where it ought to be going.
   */
  function advanceClear(c, v, dt) {
    const lead = v < 0 ? -1 : 1;
    const was = onSomeone(c, -lead);
    advance(c, v, dt);
    if (!onSomeone(c, lead) && !onSomeone(c, 0) && (was || !onSomeone(c, -lead))) return;
    c.x = c.px; c.z = c.pz; c.yaw = c.pyaw; c.v = c.s = 0;
  }

  // ----------------------------------------------------------------- driving

  /** How much of the top speed the ground allows: all of it on a street. */
  function ground(c) {
    biomeMix(c.x, c.z, _mix);
    const street = (_mix.a === CITY ? 1 - _mix.w : 0) + (_mix.b === CITY ? _mix.w : 0);
    softMul = C.soft + (1 - C.soft) * street;
    // hazards.js has already looked at what is under you. A car has the weight to
    // plough on through what would hold a hand, so never less than a crawl.
    slowMul = Math.max(0.28, state.hazards.playerMul);
    // Its nose out on a frozen lake: no grip there, and nowhere to go.
    const fore = c.v < 0 ? -HALF_L : HALF_L;
    onIce = ctx.world.iceAt(c.x - Math.sin(c.yaw) * fore, c.z - Math.cos(c.yaw) * fore) > 0;
    if (onIce) slowMul = Math.min(slowMul, 0.2);
  }

  /**
   * OFF THE WALL AGAIN. A car turns by rolling, so with its nose against a wall
   * the wheel does nothing: push the stick along the wall and it sat there. Done
   * by hand that is pulling right back, waiting, and steering out, with him ten
   * metres behind you, and nobody thinks of it in time. So it does what a driver
   * would: a moment of getting nowhere, back off on the other lock, and away the
   * way you were pointing, as soon as there is room for the nose to come round.
   * True while it is backing off. `d` is how far round the nose still has to go.
   */
  function shunting(c, d, dt) {
    if (shunt > 0) {
      shunt -= dt;
      shuntGone += Math.max(0, -c.v) * dt;
      wallT = 1.5;                      // the wall is still there when it goes forward again
      // Something behind it as well: that is as far back as it goes.
      if (touched < 0.02 && -Math.sin(c.yaw) * wallX - Math.cos(c.yaw) * wallZ > 0.3) shunt = 0;
      // Room to come round in, and the half metre it takes to turn the wheel.
      if (C.turnRadius * (1 - Math.cos(d)) + 0.5 < shuntGone) shunt = 0;
      return shunt > 0;
    }
    pinned = touched < 0.12 && Math.abs(c.v) < 1.6 && Math.abs(d) > 0.5 ? pinned + dt : 0;
    if (pinned < 0.2) return false;
    pinned = 0; shunt = 2; shuntGone = 0;
    return true;
  }

  /** One 120th of a second at the wheel. */
  function drive(c, dt) {
    const p = state.player, inp = state.input;
    aboardT += dt;
    if (inp.jumpPressed) {
      // There is no jump in here. The same button lets you out, but not in the
      // first half second: people arrive tapping it.
      inp.jumpPressed = false;
      if (aboardT > C.settle) { leave('out'); return; }
    }

    p.fuel = Math.max(0, p.fuel - C.drain * dt);
    const dead = p.fuel <= 0;
    if (stun > 0) stun -= dt;
    if (crashCool > 0) crashCool -= dt;
    if (wallT > 0) wallT -= dt;
    touched += dt;
    ground(c);

    // --- the stick. The camera never turns, so it points a way across the
    // SCREEN and the car works out how to get its nose round to it.
    const ix = inp.x || 0, iz = inp.z || 0;
    const on = (ix !== 0 || iz !== 0) && stun <= 0 && !dead;
    let turn = 0;
    gas = 0;
    if (on) {
      let want = Math.atan2(-ix, iz);
      if (wallT > 0 && !backing) {
        // Pushed slantwise into a wall it runs along it, as a hand does on foot.
        // Square on is square on: then it stands there and pushes.
        const l = Math.hypot(ix, iz);
        const into = (ix * wallX - iz * wallZ) / l;
        if (into < 0 && into > -0.94) want = Math.atan2(into * wallX - ix / l, into * wallZ + iz / l);
      }
      let d = wrap(want - c.yaw);
      // Pulled back past square it is the brake, and then reverse. The gap
      // between the two angles keeps it from changing its mind on the line.
      if (backing ? Math.abs(d) < 1.75 : Math.abs(d) > 2.2) backing = !backing;
      gas = backing ? -1 : 1;
      if (backing) d = wrap(d + Math.PI);        // it is the TAIL that goes that way
      turn = clamp(d / 0.42, -1, 1) * gas;
      // It backs off on the other lock, which still brings the nose round.
      if (!backing && shunting(c, d, dt)) { gas = -1; turn = -turn; }
    } else {
      shunt = pinned = 0;
      if (stun <= 0) backing = false;
    }
    // Hands take a moment to turn a wheel, and longer to turn it all the way.
    const slew = (turn === 0 ? 7 : 5.5) * dt;
    c.steer += clamp(turn - c.steer, -slew, slew);

    // --- along
    const top = C.speed * Math.min(softMul, slowMul);
    let v = c.v;
    braking = 0;
    if (gas > 0) {
      if (v < -0.2) { v += C.brake * dt; braking = 1; }
      else if (v < top) v = Math.min(top, v + C.accel * (1 - 0.9 * (v / C.speed) ** 2) * dt);
    } else if (gas < 0) {
      if (v > 0.2) { v = Math.max(0, v - C.brake * dt); braking = 1; }
      else v = Math.max(-C.reverse * Math.min(softMul, slowMul), v - C.accel * 0.8 * dt);
    } else {
      const slow = (dead ? C.coast * 1.8 : state.phase === 'playing' ? C.coast : 7) * dt;
      v = Math.abs(v) <= slow ? 0 : v - Math.sign(v) * slow;
    }
    if (v > top) v = Math.max(top, v - (onIce ? 26 : 11) * dt);           // ran onto soft ground

    // --- round. Tight at a crawl; at speed the limit is what the tyres hold.
    const rate = Math.min(C.turnRate, Math.abs(v) / C.turnRadius) * Math.sign(v);
    c.omega = c.steer * rate;
    v *= Math.exp(-C.scrub * Math.abs(c.omega) * dt);

    // --- somebody in the road
    const may = peopleAhead(c, v);
    if (Math.abs(v) > may) {
      if (Math.abs(v) - may > 0.6 && !saving) { saving = true; stats.saves++; }
      v = Math.sign(v) * Math.max(may, Math.abs(v) - 60 * dt);
      braking = 2;
      if (may < 0.4) { v = 0; c.s = 0; c.omega = 0; }
    } else if (may > 98) saving = false;

    advanceClear(c, v, dt);
    overBumps(c);
    collide(c, dt, true);

    // --- hand the position to everything that asks where you are
    const s = Math.sin(c.yaw), k = Math.cos(c.yaw);
    p.distanceRun += Math.hypot(c.x - p.pos.x, c.z - p.pos.z);
    p.pos.set(c.x, ctx.world.sampleGroundY(c.x, c.z), c.z);
    p.vel.set(-s * c.v + k * c.s, 0, -k * c.v - s * c.s);
    p.groundY = p.pos.y;
    p.grounded = true;
    p.yaw = c.yaw;
    p.wet = 0;
    p.carSpeed = c.v;
    c.gauge = p.fuel;

    // Finished: it rolls as far as it rolls, and then you are on foot.
    if (dead && stun <= 0 && state.phase === 'playing' && Math.hypot(c.v, c.s) < 0.7) leave('finished');
  }

  /** Turns the car, lets the slide lag behind the nose, and moves it. */
  function advance(c, v, dt) {
    c.px = c.x; c.pz = c.z; c.pyaw = c.yaw;
    const d = c.omega * dt;
    c.yaw = wrap(c.yaw + d);
    // The same velocity, seen from a frame that has turned under it.
    const cd = Math.cos(d), sd = Math.sin(d);
    c.v = v * cd - c.s * sd;
    c.s = (c.s * cd + v * sd) * Math.exp(-C.grip * dt);
    const s = Math.sin(c.yaw), k = Math.cos(c.yaw);
    c.x += (-s * c.v + k * c.s) * dt;
    c.z += (-k * c.v - s * c.s) * dt;
  }

  /** Rolling on with nobody in it. */
  function roll(c, dt) {
    const slow = 9 * dt;
    c.omega *= Math.exp(-3 * dt);
    let v = Math.abs(c.v) <= slow ? 0 : c.v - Math.sign(c.v) * slow;
    if (Math.abs(v) > peopleAhead(c, v)) v = 0;
    // Nor onto the hand that has just got out of it.
    if (c.v !== 0 && gapTo(c, state.player.pos.x, state.player.pos.z) < 0.42) v = 0;
    advanceClear(c, v, dt);
    collide(c, dt, false);
    if (Math.hypot(c.v, c.s) < 0.05) { c.v = c.s = c.omega = 0; if (makeSolid(c)) c.mode = 'parked'; }
  }

  /**
   * You have won, or your time is up: main.js goes on stepping the hand for half
   * a second so that nobody freezes in mid-air, and a car needs that as much. It
   * brakes to a stop with you in it. Anything else that ends a run ends it now.
   */
  const winding = () => state.phase === 'won' || (state.phase === 'dead' && !!ctx.campaign && ctx.campaign.reason === 'time');

  const _was = { x: 0, z: 0 };

  /**
   * The fixed step, called first thing by player.fixedUpdate. True while the car
   * has the controls, and then there is no hand on the ground to step.
   */
  function step(dt) {
    const over = state.phase !== 'playing';
    if (cur && over && !winding()) leave('over');
    if (scrapeT > 0) scrapeT -= dt;
    for (let i = 0; i < POOL; i++) if (pool[i].key && pool[i].mode === 'loose') roll(pool[i], dt);
    if (over) { if (cur) drive(cur, dt); return !!cur; }
    // Set down somewhere else - the far side of the waterfall. The cars have to
    // be standing there before the sweets are, or the sweets go inside them.
    const at = state.player.pos;
    if (Math.abs(at.x - _was.x) + Math.abs(at.z - _was.z) > 6) scanT = 0;
    _was.x = at.x; _was.z = at.z;
    scanT -= dt;
    if (scanT <= 0) { scanT = 0.25; scan(); }
    if (!cur) {
      const p = state.player.pos;
      if (p.y > GY + 1.4 || state.player.boat) return false;
      for (let i = 0; i < POOL; i++) {
        const c = pool[i];
        if (!c.key || c.mode !== 'parked' || c.gauge <= 0) continue;
        const gap = gapTo(c, p.x, p.z);
        // Just got out of this one: it will not have you back until you have
        // stepped away from it.
        if (c.hold) { if (gap > 1.9) c.hold = false; continue; }
        if (gap < C.reach + PH) { board(c); break; }
      }
    }
    if (!cur) return false;
    drive(cur, dt);
    return !!cur;
  }

  // ----------------------------------------------------------- the Protector

  const _aim = { x: 0, z: 0, least: 0, extra: 0, ambush: false };
  let aimT = 0;
  /** Seconds you have been driving about under his nose. See chase(). */
  let nerve = 0;
  /** The pace you have been making lately, m/s. */
  let pace = 0;
  /** Where you were the last few seconds, and how many metres you have driven since: see leaving(). */
  let tailX = 0, tailZ = 0, driven = 0;
  const TAIL = 8;
  /**
   * How much of what you drove lately has taken you away from him. Measured: 1 down a
   * straight road with him behind you, 0.9 swinging from side to side on it, and 0.3
   * to 0.5 round and round him, however wide, because he comes along.
   */
  function leaving(m, p, gap, dt) {
    const k = Math.min(1, dt / TAIL);
    tailX += (p.x - tailX) * k; tailZ += (p.z - tailZ) * k;
    driven += Math.abs(cur.v) * dt - driven * k;
    if (driven < 0.5 || gap < 0.1) return 0;
    return ((p.x - tailX) * (p.x - m.pos.x) + (p.z - tailZ) * (p.z - m.pos.z)) / (gap * driven);
  }
  /**
   * WHERE HE GOES WHILE YOU DRIVE. monster.js asks every step; null on foot.
   *
   * Running at where you are now is no use against something twice his speed: he
   * would trail round the inside of your circle for ever, always half a lap
   * behind. So he looks down the road you are on, bend and all, and heads for
   * the first point on it he can get to before you do. Drive straight away from
   * him and there is no such point, and he follows. Turn back past him, or go
   * round him, and he is standing in the way.
   *
   * That beats a driver who drives. It does not beat one who watches him and
   * keeps a careful twenty metres off, round and round, for as long as the tank
   * lasts: nothing slower than a car can. So being teased makes him run. It takes
   * a few seconds to start and it is gone as soon as you really leave. Only speed
   * counts as teasing: stuck, backing out of an alley or wallowing over grass you
   * are slower than you would be on foot, and that is trouble enough. And leaving
   * is not teasing: whoever drives away from him is doing what a car is for, and
   * used to be run down for it after six seconds all the same.
   *
   * Far behind he goes by the pace you are REALLY making, not by what the car could
   * do. Against a wall or in the grass you lose what you have won at his own pace,
   * which you can see coming, and not at thirteen metres a second.
   */
  function chase(m, dt) {
    const p = state.player.pos;
    const gap = Math.hypot(p.x - m.pos.x, p.z - m.pos.z);
    if (!cur) { pace = driven = 0; tailX = p.x; tailZ = p.z; }
    const away = cur ? leaving(m, p, gap, dt) : 0;
    const round = clamp((C.leaving - away) / 0.15, 0, 1);
    nerve = cur && gap < C.tease && round > 0
      ? Math.min(20, nerve + dt * round * clamp((Math.abs(cur.v) - 6) / 4, 0, 1))
      : Math.max(0, nerve - dt * 2);
    if (!cur) return null;
    pace += (Math.abs(cur.v) - pace) * Math.min(1, dt * 2.5);
    const t = clamp((gap - C.leashFrom) / (C.leash - C.leashFrom), 0, 1);
    // The slowest he will go: his own pace while he is near you, and yours by the
    // end of the leash.
    _aim.least = Math.max(
      t * t * (3 - 2 * t) * pace * 1.02,
      Math.min(C.speed * 0.95, (state.level.speed || CONFIG.monster.baseSpeed) + (nerve - C.teaseAfter) * C.teaseRate),
    );
    _aim.extra = C.grabExtra;
    aimT -= dt;
    if (aimT <= 0) {
      aimT = 0.08;
      _aim.ambush = false;
      let x = cur.x, z = cur.z, yaw = cur.yaw;
      const h = 0.2;
      for (let at = h; at <= C.foresight; at += h) {
        yaw += cur.omega * h;
        x -= Math.sin(yaw) * cur.v * h;
        z -= Math.cos(yaw) * cur.v * h;
        if (Math.hypot(x - m.pos.x, z - m.pos.z) <= m.speed * at + 0.6) {
          _aim.x = x; _aim.z = z; _aim.ambush = true;
          break;
        }
      }
    }
    if (!_aim.ambush) { _aim.x = p.x; _aim.z = p.z; }
    return _aim;
  }

  // ------------------------------------------------------------ what hits it

  /** hazards.js: a rock came down here. True if it landed on the car. */
  function struck(x, z) {
    if (!cur || gapTo(cur, x, z) > 0.9) return false;
    const d = Math.hypot(cur.x - x, cur.z - z) || 1;
    if (crashCool <= 0) {
      cur.v *= 0.1; cur.s = 0;
      crash(cur, (cur.x - x) / d, (cur.z - z) / d, x, z, 9);
    }
    return true;
  }
  let steamT = 0;
  /** hazards.js: a vent went off under it. It is far too heavy to be thrown. */
  function steam() {
    if (!cur || steamT > 0) return;
    steamT = 0.9;
    cur.bump = 1.6;
    cur.s += (Math.random() < 0.5 ? -1 : 1) * 1.6;
    bus.emit('shake', { amount: 0.4 });
  }

  // ------------------------------------------------------------------ on view

  const seat = { on: false, position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), wheel: 0, speed: 0 };
  const _view = { near: false, mine: false, clock: 0, dark: 0, gas: 0, free: false, dist: 0 };
  let clock = 0;

  /**
   * Every frame, whatever the phase: springs, wheels, lamps, and the drawing.
   *
   * `late` is the time main.js has not stepped yet: less than one fixed step, and
   * a different part of one every frame. At thirteen metres a second a step is
   * eleven centimetres, so drawn where the last step left it the car shivers
   * against the road on any screen that does not run at exactly 60 or 120. It is
   * drawn where it is NOW instead, that much further down the road it is on.
   */
  function update(dt, late = 0) {
    // Somebody has ended the run since the last step: there may not be another.
    if (cur && state.phase !== 'playing' && !winding()) leave('over');
    const ahead = clamp(late, 0, 1 / 120);
    clock = (clock + dt) % 3600;
    if (steamT > 0) steamT -= dt;
    const cam = state.camera;
    const speed01 = cur ? clamp(Math.abs(cur.v) / C.speed, 0, 1) : 0;
    // Stands off as soon as you are in and further the faster you go.
    cam.pull = damp(cam.pull, cur ? 0.38 + 0.62 * speed01 : 0, cur ? 1.9 : 3.2, dt);
    if (cam.pull < 0.001) cam.pull = 0;

    const dark = NIGHT.value;
    seat.on = !!cur;
    art.begin(dt, clock, dark);
    const p = state.player.pos;
    const e = ctx.engine;
    const anywhere = !!(e && ((e.isDeathCamera && e.isDeathCamera()) || (e.isCinematic && e.isCinematic())));
    const camZ = ctx.camera ? ctx.camera.position.z : p.z;
    for (let i = 0; i < POOL; i++) {
      const c = pool[i];
      if (!c.key) continue;
      const mine = c === cur;
      const s = Math.sin(c.yaw), k = Math.cos(c.yaw);
      if (dt > 0) {
        c.accel = damp(c.accel, clamp((c.v - c.lastV) / dt, -18, 9), 10, dt);
        c.lastV = c.v;
        c.spin = (c.spin + (c.v / WHEEL_R) * dt) % TAU;
        // The body goes the way the tyres do not: out of a bend, back when you
        // put your foot down, forward onto its nose when you brake.
        c.lean = damp(c.lean, clamp(c.omega * c.v * 0.0052, -0.085, 0.085), 6, dt);
        c.squat = damp(c.squat, clamp(c.accel * 0.0042, -0.055, 0.032), 7, dt);
        c.bump = Math.max(0, c.bump - dt * 2.6);
        c.brake = damp(c.brake, mine && (braking || stun > 0) ? 1 : 0, 18, dt);
        c.lamps = damp(c.lamps, mine || c.mode === 'loose' ? 1 : 0, 5, dt);
        if (!mine) c.steer = damp(c.steer, 0, 2, dt);
        const nose = ctx.world.sampleGroundY(c.x - s * 1.2, c.z - k * 1.2);
        const tail = ctx.world.sampleGroundY(c.x + s * 1.2, c.z + k * 1.2);
        // What it drives over is narrower than it is long, so the highest thing under it holds it up.
        let rise = 0;
        if (onRoad(state.env)) for (let a = -2.2; a < 2.3; a += 1.1) rise = Math.max(rise, riseAt(c.x - s * a, c.z - k * a));
        const lie = Math.max((nose + tail) * 0.5, GY + rise);
        c.y = damp(c.y, lie, rise > 0 && lie > c.y ? 40 : lie > c.y ? 26 : 14, dt);
        c.slope = damp(c.slope, Math.atan2(nose - tail, 2.4), 10, dt);
      }
      c.sx = c.x + (-s * c.v + k * c.s) * ahead;
      c.sz = c.z + (-k * c.v - s * c.s) * ahead;
      c.syaw = c.yaw + c.omega * ahead;
      const dist = Math.hypot(c.x - p.x, c.z - p.z);
      // Behind the camera, and the camera never turns round in play.
      if (!anywhere && c.z > camZ + 3) continue;
      // Nor round the corner: with room for its shadow, which may come out from behind the house.
      if (!anywhere && !mine && dist > 14 && ctx.world.outOfSight(c.x, c.z, 4.5, 2.6)) continue;
      _view.near = dist < NEAR; _view.dist = dist;
      _view.mine = mine; _view.gas = mine ? gas : 0;
      _view.clock = clock; _view.dark = dark;
      _view.free = !mine && c.gauge > 0 && c.mode === 'parked' && state.phase !== 'falling';
      art.draw(c, _view, mine ? seat : null);
    }
    if (cur) {
      seat.wheel = cur.steer * HELM_TURN;
      seat.speed = cur.v;
      if (scrapeT > 0 && dt > 0) art.sparks(scrapeX, GY + 0.42, scrapeZ, cur.v, cur.yaw);
    }
    art.end(dt);
  }

  // ------------------------------------------------------------------- reset

  function reset() {
    const was = cur;
    cur = null;
    nerve = 0;
    aboardT = stun = crashCool = scrapeT = steamT = wallT = pinned = shunt = 0;
    backing = false;
    gas = braking = 0;
    for (const c of pool) empty(c);
    ctx.world.extras.length = 0;
    taken.clear();
    scanT = 0;
    nerve = aimT = 0;
    seat.on = false;
    state.player.car = 0;
    state.player.fuel = 0;
    state.player.carSpeed = 0;
    state.camera.pull = 0;
    art.reset();      // main.js calls scan() when it has stood you where the run starts
    // The button by your thumb still says GET OUT.
    if (was) bus.emit('undrive', { finished: false, why: 'over' });
  }

  // Before main.js builds the shot of him standing over you: he has lifted you
  // out, so there is a hand on the ground for the camera to look at.
  bus.on('caught', () => { if (cur) leave('caught'); });

  const api = {
    group, step, update, reset, chase, struck, steam, seat,
    /** Puts out the cars round the player now, not in a quarter of a second. */
    scan,
    /** Out of it, for anything outside that moves the player by hand. */
    leave: () => leave('over'),
    driving: () => !!cur,
    /** Everything the suite reads. */
    debug: () => ({
      driving: cur ? pool.indexOf(cur) : -1, stun, crashCool, gas, braking, backing, scrapeT, softMul, slowMul,
      ambush: _aim.ambush, nerve, stats: { ...stats }, triangles: art.triangles,
      cars: pool.filter((c) => c.key).map((c) => ({
        i: pool.indexOf(c), x: c.x, z: c.z, yaw: c.yaw, v: c.v, s: c.s, steer: c.steer, omega: c.omega, mode: c.mode,
        gauge: c.gauge, hold: c.hold, solid: c.solid, paint: c.paint, dent: c.dent.slice(), spin: c.spin,
      })),
    }),
    /** Test seams: stand car i, or the one you are in, somewhere else. */
    place(i, x, z, yaw = 0) {
      const c = i < 0 ? cur : pool[i];
      if (!c) return false;
      clearSolid(c);
      c.x = x; c.z = z; c.yaw = yaw; c.v = c.s = c.omega = c.steer = 0;
      if (c === cur) { state.player.pos.x = x; state.player.pos.z = z; } else makeSolid(c);
      return true;
    },
    setSpeed(v) { if (cur) cur.v = v; },
    pool,
    art,
    /** Set by the suite: no more cars are put out. */
    still: false,
  };
  return api;
}
