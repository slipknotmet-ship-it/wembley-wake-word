import * as THREE from 'three';
import { createBillboards, warmUp, GLOW, PUFF, PUFF2, SPARK } from './propkit.js';
import { TIERS } from '../engine/quality.js';
import { carDetail, carModel, AXLE_F, AXLE_R, HELM, WHEEL_R, WHEEL_XF, WHEEL_XR, WIDER } from './carAsset.js';
import { createLens, createPaint, createScreen, createShade, createTrim } from './carLook.js';

/**
 * EMEEM - what a car looks like.
 *
 * An open two-and-two of the late eighties with its engine in the tail, and no
 * maker's name on it anywhere: where there would be one the panel is plain. The
 * body is worked out by tools/car and arrives as a file (carAsset.js); what it is
 * made of is in carLook.js; this is what puts it on the road.
 *
 * Every car in sight is the same few instanced draws: paint, trim, glass, lenses,
 * steering wheels and road wheels close to, and one mesh with everything in it
 * for the others. What differs from car to car - colour, dents, lamps - rides
 * along per instance.
 *
 * Car space: x right, y up, forward is -Z, metres, ground at y = 0.
 */

const TAU = Math.PI * 2;
export { WHEEL_R, HELM };

/** Where the driver sits: the origin of the hand, in car space. */
export const SEAT = { x: -0.335, y: 0.305, z: 0.39 };
export const HELM_TURN = 1.35;      // radians of steering wheel, lock from the middle

/** Within this many metres the separate layers are drawn, within the next the
 *  middle model, and past that the far one. A computer swaps at twice that, and
 *  the weakest phones at a little over half: it is how they pay for the better
 *  model of the one you drive. */
const CLOSE = 14;
const MIDDLE = 30;

/** Four colours of the time. `metal` is how much flake there is under the lacquer. */
const PAINTS = [
  { hex: 0x900b0c, metal: 0 },      // red
  { hex: 0xa9adb1, metal: 1 },      // silver
  { hex: 0x3f5670, metal: 0.9 },    // slate blue
  { hex: 0xd6caa6, metal: 0 },      // cream white
];

/**
 * Where the lamps are, for the glow in front of each. `id` is the switch: 0 head,
 * 1 brake and tail, 2 indicator, 3 reversing. `end` says which way it points.
 */
const LAMPS = [];
for (const s of [-1, 1]) {
  LAMPS.push({ id: 0, x: s * 0.565, y: 0.642, z: -1.915, end: -1 });
  LAMPS.push({ id: 2, x: s * 0.565, y: 0.468, z: -2.045, end: -1 });
  LAMPS.push({ id: 1, x: s * 0.598, y: 0.664, z: 1.856, end: 1 });
  LAMPS.push({ id: 2, x: s * 0.692, y: 0.660, z: 1.765, end: 1 });
  LAMPS.push({ id: 3, x: s * 0.522, y: 0.664, z: 1.886, end: 1 });
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/* ----------------------------------------------------------------- drawing */

const _root = new THREE.Matrix4(), _part = new THREE.Matrix4(), _out = new THREE.Matrix4();
const _pos = new THREE.Vector3(), _scl = new THREE.Vector3(1, 1, 1), _wide = new THREE.Vector3(WIDER, 1, 1), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _e = new THREE.Euler(), _v = new THREE.Vector3(), _nothing = new THREE.Matrix4().makeScale(0, 0, 0);

export function createCarArt(ctx, group) {
  const CAP = 9;
  const level = Math.max(0, TIERS.indexOf(ctx.engine && ctx.engine.tier));
  const model = carModel();
  // The best model there is a file for, and only while the picture is at its best.
  const fine = carDetail(level) > 0.5 && !!model.hi;
  const top = ctx.engine && ctx.engine.tier;

  const colors = PAINTS.map((p) => new THREE.Color().setHex(p.hex));
  const layers = [];

  /** One instanced draw, with the per-car numbers it wants alongside. */
  function layer(name, geometry, material, cap, { dent, lamp, glow, tint, cast, order } = {}) {
    const mesh = new THREE.InstancedMesh(geometry, material, cap);
    mesh.name = name;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = !!cast;
    mesh.receiveShadow = true;
    mesh.renderOrder = order || 0;
    mesh.count = 0;
    mesh.visible = false;
    const attr = (key, size) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(key, a);
      return a;
    };
    const L = { mesh, n: 0, dent: dent ? attr('aDent', 4) : null, lamp: lamp ? attr('aLamp', 4) : null, tint: tint ? attr('aTint', 4) : null, glow: glow ? attr('aGlow', 1) : null };
    group.add(mesh);
    layers.push(L);
    return L;
  }

  const paintMat = createPaint(level), trimMat = createTrim(false, level, { scale: 3.1, bump: 0.004, grime: 0.12 }), lensMat = createLens(level);
  const glassMat = createScreen(), wheelMat = createTrim(true, level, { scale: 5, bump: 0.003, grime: 0.18 });

  /**
   * The separate layers of one close model. The trim and the wheels take shadow
   * but throw none: a tube a finger thick shadowing itself from a map this coarse
   * comes out striped like a barber's pole.
   */
  const close = (name, g, cap) => ({
    body: layer(`${name}-paint`, g.paint, paintMat, cap, { dent: true, tint: true, cast: true }),
    trim: layer(`${name}-trim`, g.trim, trimMat, cap, { dent: true }),
    lens: layer(`${name}-lens`, g.lens, lensMat, cap, { dent: true, lamp: true }),
    helm: layer(`${name}-helm`, g.helm, wheelMat, cap),
    wheels: layer(`${name}-wheels`, g.wheel, wheelMat, cap * 4),
    glass: layer(`${name}-glass`, g.glass, glassMat, cap, { dent: true, order: 3 }),
  });
  const near = close('car', model.near, CAP);
  const best = fine ? close('car-hi', model.hi, CAP) : near;
  for (const m of new Set([near, best])) for (const k of ['body', 'trim', 'lens', 'helm', 'wheels']) m[k].mesh.userData.followed = Array.from({ length: k === 'wheels' ? 4 : 1 }, () => new THREE.Object3D());
  const mid = layer('car-mid', model.mid.all, paintMat, CAP, { dent: true, tint: true, cast: true });
  const pane = model.mid.glass ? layer('car-mid-glass', model.mid.glass, glassMat, CAP, { dent: true, order: 3 }) : null;
  const far = layer('car-far', model.far.all, paintMat, CAP, { dent: true, tint: true, cast: true });

  // The dark under a car. The round patch the rocks stand on is the wrong shape:
  // this one is as black as it gets between the wheels and gone a hand's breadth
  // past the sills, which is what sets a ton of metal down ON a road.
  const under = layer('car-contact', new THREE.PlaneGeometry(3.7, 6.2).rotateX(-Math.PI / 2), createShade(), CAP, { order: 0.7, glow: true });
  under.mesh.receiveShadow = false;

  const soft = createBillboards(group, 240, 'car-soft');

  const tris = (g) => g.index.count / 3;
  const sum = (g) => Object.entries(g).reduce((n, [k, v]) => n + tris(v) * (k === 'wheel' ? 4 : 1), 0);
  const triangles = { near: sum(model.near), mid: sum(model.mid), far: sum(model.far), hi: fine ? sum(model.hi) : 0 };

  // ------------------------------------------------------------- dust, sparks
  const motes = [];
  for (let i = 0; i < 130; i++) motes.push({ life: 0, span: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0, grow: 0, r: 1, g: 1, b: 1, a: 1, spark: false, rot: 0, sprite: PUFF });
  let next = 0;
  function mote(x, y, z, vx, vy, vz, span, size, grow, r, g, b, a, spark, sprite) {
    const m = motes[next];
    next = (next + 1) % motes.length;
    m.life = m.span = span;
    m.x = x; m.y = y; m.z = z; m.vx = vx; m.vy = vy; m.vz = vz;
    m.size = size; m.grow = grow; m.r = r; m.g = g; m.b = b; m.a = a;
    m.spark = spark; m.rot = Math.random() * TAU; m.sprite = sprite ?? (spark ? SPARK : Math.random() < 0.5 ? PUFF : PUFF2);
  }
  const rnd = (k) => (Math.random() * 2 - 1) * k;

  /**
   * Dust off the ground and sparks off the metal, thrown back along (nx, nz).
   *
   * You see a crash from behind, with the whole car between you and what it hit.
   * So the dust goes out sideways along the wall, where it shows past both wings,
   * and the sparks go up over the bonnet. Straight back they would be hidden.
   */
  function crash(x, y, z, nx, nz, hard) {
    const k = clamp(hard / 13, 0.45, 1);
    const day = 1 - 0.55 * dark;      // dust has no light of its own
    for (let i = 0; i < 26; i++) {
      const side = (i & 1 ? 1 : -1) * (0.6 + Math.random() * 3.4), back = 0.4 + Math.random() * 2;
      mote(x + rnd(0.5), y - 0.3 + Math.random() * 0.5, z + rnd(0.5), nx * back - nz * side, 0.5 + Math.random() * 1.9, nz * back + nx * side,
        0.9 + Math.random() * 0.9, 0.4 + Math.random() * 0.3, 1.5, 0.50 * day, 0.46 * day, 0.41 * day, 0.80 * k, false);
    }
    for (let i = 0; i < 46; i++) {
      const side = rnd(6);
      mote(x + rnd(0.3), y + 0.2 + rnd(0.2), z + rnd(0.3), nx * (1 + Math.random() * 5) - nz * side, 2.4 + Math.random() * 4.6, nz * (1 + Math.random() * 5) + nx * side,
        0.45 + Math.random() * 0.55, 0.075 + Math.random() * 0.075, 0, 1.3, 0.46, 0.06, 1, true);
    }
    // The flash of it, gone in a tenth of a second.
    mote(x + nx * 0.3, y + 0.5, z + nz * 0.3, 0, 0, 0, 0.16, 1.1 * k, 1.6, 1.6, 0.95, 0.45, 0.5, false, GLOW);
  }
  function sparks(x, y, z, v, yaw) {
    for (let i = 0; i < 2; i++) {
      mote(x + rnd(0.1), y + rnd(0.2), z + rnd(0.1), Math.sin(yaw) * v * 0.3 + rnd(1.8), 0.8 + Math.random() * 2.4, Math.cos(yaw) * v * 0.3 + rnd(1.8), 0.25 + Math.random() * 0.3, 0.045 + Math.random() * 0.03, 0, 1.3, 0.46, 0.06, 1, true);
    }
  }
  /** Out through the slats at the back, which is where the engine is. */
  function smoke(c, amount) {
    const s = Math.sin(c.yaw), k = Math.cos(c.yaw);
    const d = 1.38;
    const g = 0.10 + 0.08 * Math.random();
    mote(c.x + s * d + rnd(0.28), c.y + 0.88, c.z + k * d + rnd(0.10), rnd(0.25), 0.9 + Math.random() * 0.7, rnd(0.25), 1.5 + Math.random(), 0.14, 0.55, g, g, g * 1.05, 0.28 * amount, false);
  }

  // -------------------------------------------------------------- per frame
  let dtNow = 0, dark = 0, shown = false;
  function begin(dt, clock, night) {
    dtNow = dt;
    dark = night;
    for (const L of layers) { L.n = 0; for (const g of L.mesh.userData.followed || []) g.visible = false; }
    soft.begin();
  }

  let mine = false;
  const at = (L, m) => {
    if (L.n < L.mesh.instanceMatrix.count) L.mesh.setMatrixAt(L.n, m);
    // Yours never stands still on the road, so the upscaler follows it: see motion.js.
    const f = mine && L.mesh.userData.followed;
    if (f) for (const g of f) if (!g.visible) { g.visible = true; g.matrixWorld.copy(m); break; }
  };
  /** Its colour and its dents, into the next free place of a layer. */
  function dress(L, c) {
    const d = L.dent.array, i = L.n * 4;
    for (let j = 0; j < 4; j++) d[i + j] = c.dent[j];
    if (!L.tint) return;
    colors[c.paint].toArray(L.tint.array, i);
    L.tint.array[i + 3] = PAINTS[c.paint].metal;
  }
  /** Hazard lights, 0..1: a bulb takes a moment to come up and to go out. */
  const winking = (c, clock) => clamp(Math.sin(clock * 7.6 + c.x) * 5 - 0.4, 0, 1);
  /** A point in car space, out in the world, into _v. */
  const out = (x, y, z) => _v.set(x, y, z).applyMatrix4(_root);

  /**
   * One car.
   * @param {object} c    a pool entry from car.js
   * @param {object} view { mine, clock, dark, gas, free, dist }
   * @param {object} seat filled with where the driver sits, if it is yours
   */
  function draw(c, view, seat) {
    mine = !!view.mine;
    // The body on its springs. The wheels stay on the road under it.
    const jolt = Math.sin(c.bump * 13) * c.bump * 0.045;
    const hum = view.mine && Math.abs(c.v) < 1 ? Math.sin(view.clock * 61) * 0.0012 : 0;
    _q.setFromEuler(_e.set(c.slope + c.squat + jolt * 0.35, c.syaw, c.lean, 'YXZ'));
    _root.compose(_pos.set(c.sx, c.y + jolt + hum, c.sz), _q, _scl);

    if (seat) {
      seat.position.set(SEAT.x, SEAT.y, SEAT.z).applyMatrix4(_root);
      seat.quaternion.copy(_q);
    }

    _part.makeRotationY(c.syaw).setPosition(c.sx, c.y + 0.009, c.sz);
    // The mark of a car you may have is that somebody left its hazard lights on.
    // Gone the moment you are in it.
    const wink = view.free ? winking(c, view.clock) : 0;
    // (On white snow by day there is no light in it: it would lie there like something spilt.)
    under.glow.array[under.n] = wink * (0.20 * (1 - 0.85 * (ctx.engine.look.snow || 0)) + 0.45 * dark);
    at(under, _part); under.n++;

    const tier = ctx.engine.tier, sharp = fine && tier === top ? 2 : tier === TIERS[0] ? 0.6 : 1;
    if (view.dist > CLOSE * sharp && !view.mine) {
      const L = view.dist > MIDDLE * sharp ? far : mid;
      at(L, _root); dress(L, c); L.n++;
      if (L === mid && pane) { at(pane, _root); dress(pane, c); pane.n++; }
    } else {
      const m = sharp > 1 && (view.mine || view.dist < CLOSE) ? best : near;
      const i = m.lens.n;
      for (const L of [m.body, m.trim, m.lens]) { at(L, _root); dress(L, c); L.n++; }
      at(m.glass, _root); dress(m.glass, c); m.glass.n++;

      const broken = c.dent[0] > 0.7 ? 0.25 : 1;
      const A = m.lens.lamp.array;
      A[i * 4] = Math.max(view.free ? 0.10 : 0, c.lamps * (dark > 0.05 ? 1.6 : 0.42)) * broken;
      A[i * 4 + 1] = Math.max(c.brake * 1.5, c.lamps * (dark > 0.05 ? 0.40 : 0.10));
      A[i * 4 + 2] = wink * 0.8;
      A[i * 4 + 3] = view.gas < 0 && c.v < 0.3 ? 1.3 : 0;

      _part.makeRotationFromEuler(_e.set(-HELM.rake, 0, 0)).setPosition(HELM.x, HELM.y, HELM.z);
      _out.makeRotationZ(c.steer * HELM_TURN);
      _part.multiply(_out);
      at(m.helm, _out.multiplyMatrices(_root, _part)); m.helm.n++;

      // Wheels: flat on the road whatever the body does, the front pair turned.
      const s = Math.sin(c.syaw), k = Math.cos(c.syaw);
      for (let w = 0; w < 4; w++) {
        const side = w & 1 ? 1 : -1;
        const front = w < 2;
        const x = side * (front ? WHEEL_XF : WHEEL_XR), z = front ? AXLE_F : AXLE_R;
        _q2.setFromEuler(_e.set(-c.spin * side, c.syaw + (front ? c.steer * 0.52 : 0) + (side < 0 ? Math.PI : 0), 0, 'YXZ'));
        _part.compose(_pos.set(c.sx + k * x + s * z, c.y + WHEEL_R - 0.004 - z * Math.sin(c.slope), c.sz - s * x + k * z), _q2, front ? _scl : _wide);
        at(m.wheels, _part); m.wheels.n++;
      }
    }

    light(c, view);
    if (dtNow > 0) wear(c, view);
  }

  /** Everything soft and bright about it. */
  function light(c, view) {
    const night = dark;
    const broken = c.dent[0] > 0.7 ? 0.3 : 1;
    if (view.free) {
      // The winking amber of a car somebody has left ready for you.
      const on = winking(c, view.clock);
      if (on > 0) {
        for (const l of LAMPS) {
          if (l.id !== 2) continue;
          out(l.x, l.y, l.z + l.end * 0.03);
          soft.push(_v.x, _v.y, _v.z, 0.19, 1.0, 0.34, 0.03, on * (0.30 + 0.35 * night), GLOW, 1, 0, false);
        }
      }
    }
    if (c.lamps > 0.02) {
      const h = c.lamps * broken * (night > 0.05 ? 1 : 0.22);
      for (const l of LAMPS) {
        out(l.x, l.y, l.z + l.end * 0.05);
        if (l.id === 0) soft.push(_v.x, _v.y, _v.z, 0.42, 1.4, 1.3, 1.05, 0.55 * h, GLOW, 1, 0, false);
        else if (l.id === 1) soft.push(_v.x, _v.y, _v.z, 0.20 + 0.22 * c.brake, 1.8, 0.10, 0.06, Math.min(0.9, (night > 0.05 ? 0.35 : 0.06) * c.lamps + 0.65 * c.brake), GLOW, 1, 0, false);
      }
      if (night > 0.05) {
        // Two beams on the road, each a string of pools growing with distance and
        // spreading, because from behind the car hides whatever is dead ahead.
        const s = Math.sin(c.syaw + c.steer * 0.12), k = Math.cos(c.syaw + c.steer * 0.12);
        const lit = 0.46 * night * h;
        for (let i = 0; i < 18; i++) {
          const far = i >> 1, d = 3.4 + far * 1.7;
          const x = (i & 1 ? 1 : -1) * (0.6 + d * 0.12);
          soft.push(c.sx + k * x - s * d, c.y + 0.05, c.sz - s * x - k * d, 1.6 + far * 0.36, 1.30, 1.02, 0.60, lit * (1 - far * 0.09), GLOW, 1, 0, true);
        }
      }
    }
    if (view.gas < 0 && c.v < 0.3 && view.mine) {
      for (const l of LAMPS) if (l.id === 3) { out(l.x, l.y, l.z + 0.04); soft.push(_v.x, _v.y, _v.z, 0.22, 1.2, 1.2, 1.2, 0.6, GLOW, 1, 0, false); }
    }
  }

  /** What comes off it: tyre dust in a slide, a wisp from a hurt engine. */
  function wear(c, view) {
    const hurt = Math.max(c.dent[0] >= 0.5 ? (1 - c.gauge) : 0, c.gauge <= 0 ? 1 : 0);
    c.puff -= dtNow * (1 + Math.abs(c.s) * 1.5);
    if (c.puff > 0 || view.dist > 40) return;
    if (c.gauge <= 0) { c.puff = 0.07; smoke(c, 1.5); } else if (hurt > 0.5) { c.puff = 0.20; smoke(c, 0.7); } else c.puff = 0.06;
    if (Math.abs(c.s) > 1.1 || (c.brake > 0.6 && Math.abs(c.v) > 4)) {
      const s = Math.sin(c.syaw), k = Math.cos(c.syaw);
      for (const side of [-1, 1]) {
        const x = side * 0.72, z = AXLE_R + 0.2;
        mote(c.sx + k * x + s * z, c.y + 0.12, c.sz - s * x + k * z, rnd(0.4), 0.35 + Math.random() * 0.4, rnd(0.4), 0.7 + Math.random() * 0.4, 0.22, 0.9, 0.42, 0.40, 0.37, 0.22, false);
      }
    }
  }

  function end(dt) {
    for (const m of motes) {
      if (m.life <= 0) continue;
      m.life -= dt;
      if (m.life <= 0) continue;
      const u = m.life / m.span;
      m.x += m.vx * dt; m.y += m.vy * dt; m.z += m.vz * dt;
      if (m.spark) {
        m.vy -= 11 * dt;
        if (m.y < 0.03) { m.y = 0.03; m.vy *= -0.35; }
        soft.push(m.x, m.y, m.z, m.size, m.r, m.g * (0.4 + 0.6 * u), m.b * u, u, SPARK, 1, 0, false);
      } else {
        const drag = Math.exp(-2.2 * dt);
        m.vx *= drag; m.vz *= drag; m.vy *= Math.exp(-0.9 * dt);
        soft.push(m.x, m.y, m.z, m.size + m.grow * (1 - u), m.r, m.g, m.b, m.a * u * Math.min(1, (1 - u) * 9), m.sprite, m.sprite === GLOW ? 1 : 0, m.rot, false);
      }
    }
    soft.end();
    // The first picture of all is the menu's, behind the loading card. Every model
    // is drawn in it once, shrunk to nothing: what the card has to be sent and the
    // programs it has to build are then over with, and not in the way the moment
    // the first car comes round a corner.
    if (!shown) for (const L of layers) if (!L.n) L.mesh.setMatrixAt(L.n++, _nothing);
    shown = true;
    for (const L of layers) {
      const { mesh, n } = L;
      if (n === 0 && mesh.count === 0) { mesh.visible = false; continue; }
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (L.dent) L.dent.needsUpdate = true;
      if (L.lamp) L.lamp.needsUpdate = true;
      if (L.tint) L.tint.needsUpdate = true;
      if (L.glow) L.glow.needsUpdate = true;
    }
  }

  function reset() {
    for (const m of motes) m.life = 0;
  }

  return { begin, draw, end, crash, sparks, reset, triangles, warm: () => warmUp(ctx, group) };
}
