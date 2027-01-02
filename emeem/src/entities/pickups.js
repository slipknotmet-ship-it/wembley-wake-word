import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CONFIG } from '../core/config.js';
import {
  mulberry32, hash2, vnoise, paint, fuse, loft, turned, put,
  createSurface, createGlass, createBatch, createBillboards, syncEnv, track,
  warmUp, loadModel, loadTexture, GLOW, PUFF, PUFF2, SPARK, BEACON,
} from './propkit.js';

/**
 * EMEEM - power-ups and quest items.
 *
 * POWER-UPS. Five things worth breaking your line for, one about every 45
 * seconds. Each is a plain number on `state.power` and nothing else; whoever
 * the effect belongs to reads that number:
 *
 *   shield     state.power.shield   entities/monster.js, at the catch
 *   boots      state.power.boostT   entities/player.js, in the pace
 *   magnet     state.power.magnetT  entities/emeem.js, in the magnet (see below)
 *   decoy      state.power.decoyT   entities/monster.js, in what it steers at
 *   hourglass  state.power.hourT    entities/monster.js, beside the golden slow
 *
 * A second one of a kind RESTARTS its clock and never adds to it, the rule the
 * golden emeem already has.
 *
 * THE MAGNET NEEDS ONE HOOK IN entities/emeem.js, which owns the collectibles
 * and their positions. In its update(), before the pool loop:
 *
 *     const magT = s.power ? s.power.magnetT : 0;
 *     const PM = CONFIG.pickups.magnet;
 *     const magR = magT > 0 ? PM.radius : MAGNET_R;
 *     const magR2 = magR * magR;
 *     const magK = magT > 0 ? PM.strength : E.magnetStrength;
 *
 * then in the magnet block use `d2 < magR2` for `d2 < MAGNET_R2`,
 *
 *     const ease = magT > 0 ? 0.35 + 0.65 * (1 - d / magR) : 1 - d / MAGNET_R;
 *     const kk = 1 - Math.exp(-magK * ease * dt);
 *
 * The 0.35 floor is what makes them FLY in from the rim: the ordinary ease is
 * zero there, so a prize nine metres out would never set off.
 *
 * QUEST ITEMS. Lanterns to gather, keys to find, gates to run through, placed
 * by the campaign through placeQuest() and announced on the bus as 'quest'.
 *
 * Everything drawn here is an instance in a batch or a quad in one billboard
 * buffer, so a level with six lanterns costs the same draw calls as one with
 * one, and a level with none costs none.
 */

const TAU = Math.PI * 2;
const C = CONFIG.pickups;
const GY = CONFIG.world.groundY;

export const POWER_KINDS = ['shield', 'boots', 'magnet', 'decoy', 'hourglass'];

/** How high the middle of an item floats. */
const FLOAT_Y = 0.98;

/* =================================================================== models */

const LEATHER = 0x5b2f17, RUBBER = 0x17130f, BRASS = 0xb98a3c, STEEL = 0xb9bec4;
const IRON = 0x34302c, PAINT_RED = 0xa81712, WOOD = 0x4a2712;

const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** One horizontal slice of a boot: longer in front of the ankle than behind. */
function bootRing(y, front, back, w, n = 22, square = 0.86) {
  const ring = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const c = Math.cos(a), s = Math.sin(a);
    const z = Math.sign(c) * Math.abs(c) ** square * (c > 0 ? front : back);
    // A foot is widest across the ball, not the middle.
    const ball = c > 0 ? 1 + 0.10 * Math.sin(c * Math.PI) : 1 - 0.10 * -c;
    ring.push([Math.sign(s) * Math.abs(s) ** square * w * ball, y, z]);
  }
  // Counter-clockwise from above, so loft() faces the skin outward.
  return ring;
}

/** A pair of ankle boots with a bronze wing on each: speed, at a glance. */
function buildBoots() {
  const parts = [];
  const feather = (len, w) => {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.quadraticCurveTo(len * 0.5, w * 1.1, len, w * 0.25);
    s.quadraticCurveTo(len * 0.55, -w * 0.45, 0, -w * 0.55);
    return new THREE.ExtrudeGeometry(s, {
      depth: 0.012, bevelEnabled: true, bevelThickness: 0.009, bevelSize: 0.009, bevelSegments: 2, curveSegments: 7,
    });
  };
  for (const side of [-1, 1]) {
    const own = [];
    // Upper: toe box, instep, ankle, shaft, and a rolled cuff turned inward.
    const up = loft([
      bootRing(0.045, 0.292, 0.128, 0.104), bootRing(0.085, 0.302, 0.134, 0.112),
      bootRing(0.125, 0.292, 0.132, 0.112), bootRing(0.162, 0.255, 0.126, 0.105),
      bootRing(0.196, 0.192, 0.120, 0.096), bootRing(0.236, 0.136, 0.113, 0.090),
      bootRing(0.290, 0.106, 0.108, 0.086), bootRing(0.370, 0.098, 0.110, 0.087),
      bootRing(0.450, 0.104, 0.118, 0.094), bootRing(0.505, 0.112, 0.126, 0.101),
      bootRing(0.528, 0.122, 0.136, 0.111), bootRing(0.546, 0.118, 0.132, 0.107),
      bootRing(0.542, 0.102, 0.116, 0.091), bootRing(0.46, 0.090, 0.104, 0.080),
    ], false, true);
    paint(up, LEATHER, 0.52, 0, (x, y, z, nx, ny, nz, o) => {
      // Creases across the instep and scuffed toes: worn, not new.
      const crease = Math.max(0, Math.sin(y * 92 + z * 30)) * smooth(0.13, 0.2, y) * smooth(0.34, 0.22, y);
      const scuff = smooth(0.2, 0.3, z) * vnoise(x * 34, y * 34, z * 34);
      const m = 1 - crease * 0.35 + scuff * 0.55;
      o.r *= m; o.g *= m; o.b *= m * (1 + scuff * 0.3);
      o.rough = 0.46 + scuff * 0.3 + crease * 0.1;
      if (y > 0.5) { o.r *= 0.55; o.g *= 0.55; o.b *= 0.55; }
    });
    own.push(up);
    // Welt and sole, then a stacked heel.
    own.push(paint(loft([
      bootRing(0.012, 0.300, 0.140, 0.112), bootRing(0.020, 0.312, 0.148, 0.121),
      bootRing(0.050, 0.312, 0.148, 0.121), bootRing(0.056, 0.300, 0.138, 0.112),
    ], true, true), RUBBER, 0.82, 0));
    own.push(paint(put(new RoundedBoxGeometry(0.19, 0.055, 0.135, 2, 0.014), 0, -0.012, -0.072), RUBBER, 0.8, 0));
    // Two straps and their buckles.
    for (const [y, f, b, w] of [[0.262, 0.128, 0.116, 0.094], [0.400, 0.106, 0.118, 0.094]]) {
      own.push(paint(loft([
        bootRing(y - 0.022, f - 0.006, b - 0.006, w - 0.006), bootRing(y - 0.018, f + 0.006, b + 0.006, w + 0.007),
        bootRing(y + 0.018, f + 0.004, b + 0.006, w + 0.007), bootRing(y + 0.022, f - 0.008, b - 0.006, w - 0.006),
      ], false, false), 0x2c150a, 0.45, 0));
      own.push(paint(put(new THREE.TorusGeometry(0.026, 0.0065, 6, 4), side * (w + 0.012), y, 0.018, 0, Math.PI / 2, 0), BRASS, 0.28, 1));
    }
    // Laces up the front.
    for (let i = 0; i < 5; i++) {
      const y = 0.185 + i * 0.022;
      own.push(paint(put(new THREE.CylinderGeometry(0.006, 0.006, 0.085, 5), 0, y, 0.236 - i * 0.026, 0, 0, Math.PI / 2 + (i % 2 ? 0.25 : -0.25)), 0xd8c8a4, 0.9, 0));
    }
    // The wing, on the outside of the ankle, swept back.
    for (let i = 0; i < 4; i++) {
      const g = feather(0.30 - i * 0.045, 0.058 - i * 0.004);
      put(g, 0, 0, 0, 0, Math.PI / 2, 0);                 // length now runs toward -Z
      put(g, 0, 0, 0, 0.30 + (3 - i) * 0.26, 0, 0);       // fanned upward
      put(g, side * (0.112 + i * 0.004) - 0.006, 0.335 - i * 0.020, -0.012);
      own.push(paint(g, 0xd6b06a, 0.24, 1, (x, y, z, nx, ny, nz, o) => {
        const t = 0.65 + 0.35 * Math.abs(nx); o.r *= t; o.g *= t; o.b *= t;
      }));
    }
    for (const g of own) put(g, side * 0.155, 0, side * 0.055, 0, side * 0.12, 0);
    parts.push(...own);
  }
  for (const g of parts) put(g, 0, -0.27, -0.06, 0, 0, 0, 1.75);
  return fuse(parts);
}

/** A horseshoe magnet: chipped red enamel over steel, bare bright poles. */
function buildMagnet() {
  const R = 0.30, W = 0.085, D = 0.105, B = 0.026;   // bend radius, half width, half depth, bevel
  const leg = 0.40;
  // Cross-section in (radial, depth), bevelled, wound for loft().
  const sec = [];
  for (const [sx, sy, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) {
    for (let k = 0; k <= 2; k++) {
      const a = (a0 + k / 2) * Math.PI / 2;
      sec.push([sx * (W - B) + Math.cos(a) * B, sy * (D - B) + Math.sin(a) * B]);
    }
  }
  const at = (cx, cy, dx, dy, grow) => sec.map(([r, d]) => [cx + dx * r * grow, cy + dy * r * grow, d * grow]);
  const rings = [];
  const legRings = 7;
  rings.push(at(-R, leg, -1, 0, 0.86));
  for (let i = 0; i <= legRings; i++) rings.push(at(-R, leg - 0.012 - (i / legRings) * (leg - 0.012), -1, 0, 1));
  const bend = 18;
  for (let i = 1; i < bend; i++) {
    const a = Math.PI + (i / bend) * Math.PI;
    rings.push(at(Math.cos(a) * R, Math.sin(a) * R, Math.cos(a), Math.sin(a), 1));
  }
  for (let i = 0; i <= legRings; i++) rings.push(at(R, (i / legRings) * (leg - 0.012), 1, 0, 1));
  rings.push(at(R, leg, 1, 0, 0.86));
  // The path runs down one leg and up the other, which turns the section inside
  // out against loft()'s winding.
  const u = loft(rings.map((q) => q.reverse()), true, true);
  paint(u, PAINT_RED, 0.36, 0.0, (x, y, z, nx, ny, nz, o) => {
    if (y > leg - 0.155) {
      // The poles. Ground bright, with a hard paint line that has chipped.
      _steel(o, 0.24 + 0.1 * vnoise(x * 20, y * 60, z * 20));
      return;
    }
    // Enamel goes first where it gets knocked: on the corners.
    const corner = Math.min(Math.abs(nx) + Math.abs(ny), Math.abs(nz)) > 0.35 ? 1 : 0;
    const wear = vnoise(x * 17, y * 17, z * 17) * 0.7 + corner * 0.42;
    if (wear > 0.78) { _steel(o, 0.42); return; }
    const d = 0.72 + 0.4 * vnoise(x * 5 + 3, y * 5, z * 5);
    o.r *= d; o.g *= d; o.b *= d;
  });
  const band = (sx) => paint(loft([
    at(sx * R, leg - 0.160, sx, 0, 1.02), at(sx * R, leg - 0.158, sx, 0, 1.07),
    at(sx * R, leg - 0.146, sx, 0, 1.07), at(sx * R, leg - 0.144, sx, 0, 1.02),
  ].map((r) => (sx > 0 ? r.reverse() : r)), false, false), 0x26221e, 0.6, 0.6);
  const g = fuse([u, band(1), band(-1)]);
  return put(g, 0, -0.05, 0, 0, 0, 0.42, 1.12);
}
const _k = new THREE.Color();
function _steel(o, rough) {
  _k.setHex(STEEL);
  o.r = _k.r; o.g = _k.g; o.b = _k.b; o.rough = rough; o.metal = 1;
}

/** Turned wood and brass, three posts, sand. The glass is a separate part. */
function buildHourglass() {
  const parts = [];
  for (const s of [-1, 1]) {
    // The caps: a wooden disc between two brass rims.
    const cap = turned([[0, 0.055], [0.20, 0.055], [0.245, 0.046], [0.262, 0.030], [0.262, 0.004], [0.248, -0.012], [0.21, -0.022], [0, -0.022]].reverse(), 28);
    if (s < 0) put(cap, 0, 0, 0, Math.PI, 0, 0);
    paint(cap, WOOD, 0.38, 0, (x, y, z, nx, ny, nz, o) => {
      const r = Math.hypot(x, z);
      const ring = 0.7 + 0.5 * vnoise(r * 60, y * 9, 2) ;
      o.r *= ring; o.g *= ring; o.b *= ring;
    });
    parts.push(put(cap, 0, s * 0.47, 0));
    parts.push(paint(put(new THREE.TorusGeometry(0.256, 0.014, 8, 32), 0, s * 0.487, 0, Math.PI / 2, 0, 0), BRASS, 0.26, 1));
    parts.push(paint(put(new THREE.TorusGeometry(0.135, 0.017, 8, 24), 0, s * 0.437, 0, Math.PI / 2, 0, 0), BRASS, 0.26, 1));
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + 0.5;
    const post = turned([
      [0.018, -0.45], [0.026, -0.43], [0.017, -0.40], [0.015, -0.30], [0.022, -0.20], [0.015, -0.12],
      [0.029, 0], [0.015, 0.12], [0.022, 0.20], [0.015, 0.30], [0.017, 0.40], [0.026, 0.43], [0.018, 0.45],
    ], 10);
    parts.push(paint(put(post, Math.cos(a) * 0.212, 0, Math.sin(a) * 0.212), BRASS, 0.3, 1));
  }
  const sand = (prof) => paint(turned(prof, 18), 0xd9b36a, 0.95, 0, (x, y, z, nx, ny, nz, o) => {
    const g = 0.8 + 0.4 * vnoise(x * 60, y * 60, z * 60); o.r *= g; o.g *= g; o.b *= g;
  });
  parts.push(sand([[0.002, -0.405], [0.150, -0.405], [0.163, -0.36], [0.158, -0.31], [0.09, -0.245], [0.002, -0.19]]));
  parts.push(sand([[0.006, 0.03], [0.05, 0.10], [0.105, 0.17], [0.132, 0.215], [0.002, 0.185]]));
  parts.push(sand([[0.006, -0.21], [0.006, 0.05]]));
  return put(fuse(parts), 0, 0, 0, 0, 0, 0, 1.08);
}
function buildHourglassGlass() {
  const prof = [];
  for (let i = 0; i <= 26; i++) {
    const t = i / 26;               // bottom to top
    const y = -0.425 + t * 0.85;
    const k = Math.abs(y) / 0.425;  // 0 at the neck
    prof.push([0.016 + 0.166 * Math.sin(Math.min(1, k * 1.12) * Math.PI * 0.5) ** 1.5 * (k > 0.86 ? 1 - (k - 0.86) * 1.5 : 1), y]);
  }
  const g = turned(prof, 24);
  g.computeVertexNormals();
  return put(g, 0, 0, 0, 0, 0, 0, 1.08);
}

/** An old iron-and-brass door key as long as your arm. */
function buildKey() {
  const parts = [];
  const brassy = (x, y, z, nx, ny, nz, o) => {
    // Tarnish settles where fingers never reach.
    const t = 0.45 + 0.75 * vnoise(x * 11, y * 11, z * 11);
    o.r *= t; o.g *= t * 0.97; o.b *= t * 0.9;
    o.rough = 0.24 + 0.4 * (1 - Math.min(1, t));
  };
  const B = 0xc9963e;
  // Bow: three rings and the plate they grow out of.
  for (let i = 0; i < 3; i++) {
    const a = Math.PI / 2 + (i - 1) * 1.62;
    parts.push(paint(put(new THREE.TorusGeometry(0.108, 0.027, 10, 26), Math.cos(a) * 0.132, 0.40 + Math.sin(a) * 0.132, 0), B, 0.3, 1, brassy));
  }
  parts.push(paint(put(new THREE.SphereGeometry(0.062, 14, 10), 0, 0.40, 0), B, 0.3, 1, brassy));
  // Collar and shaft in one turning.
  parts.push(paint(turned([
    [0.001, 0.275], [0.036, 0.272], [0.052, 0.255], [0.036, 0.236], [0.058, 0.214], [0.062, 0.196], [0.044, 0.178],
    [0.034, 0.16], [0.031, 0.05], [0.029, -0.36], [0.040, -0.372], [0.040, -0.392], [0.029, -0.404],
    [0.027, -0.545], [0.018, -0.562], [0.001, -0.566],
  ].reverse(), 16), B, 0.3, 1, brassy));
  // Bit: a plate with wards cut in it, built from what is left standing.
  const tooth = (x, y, w, h) => parts.push(paint(put(new RoundedBoxGeometry(w, h, 0.040, 2, 0.009), x, y, 0), B, 0.34, 1, brassy));
  tooth(0.070, -0.47, 0.10, 0.150);
  tooth(0.148, -0.414, 0.075, 0.040);
  tooth(0.158, -0.474, 0.095, 0.032);
  tooth(0.142, -0.530, 0.062, 0.030);
  tooth(0.196, -0.442, 0.028, 0.095);
  return put(fuse(parts), 0, 0.02, 0, 0, 0, 0, 1.12);
}

/** Drawn only if kite_shield.glb is missing. */
function fallbackShield() {
  const s = new THREE.Shape();
  s.moveTo(0, -0.66); s.quadraticCurveTo(0.36, -0.2, 0.36, 0.28); s.quadraticCurveTo(0.2, 0.5, 0, 0.5);
  s.quadraticCurveTo(-0.2, 0.5, -0.36, 0.28); s.quadraticCurveTo(-0.36, -0.2, 0, -0.66);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.025, bevelSegments: 2 });
  const boss = put(new THREE.SphereGeometry(0.12, 16, 10, 0, TAU, 0, Math.PI / 2), 0, 0, 0.05, Math.PI / 2, 0, 0);
  return fuse([paint(g, 0x7a4a26, 0.6, 0.1), paint(boss, STEEL, 0.35, 1)]);
}
/** Drawn only if lantern.glb is missing. Body and glass, like the scan. */
function fallbackLantern() {
  const parts = [
    paint(turned([[0.001, -0.48], [0.22, -0.48], [0.24, -0.45], [0.24, -0.33], [0.17, -0.29], [0.17, -0.27]], 20), BRASS, 0.35, 1),
    paint(turned([[0.17, 0.12], [0.18, 0.14], [0.12, 0.25], [0.09, 0.32], [0.001, 0.33]], 20), BRASS, 0.35, 1),
    paint(put(new THREE.TorusGeometry(0.21, 0.013, 6, 24, Math.PI), 0, 0.2, 0), IRON, 0.5, 1),
  ];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU;
    parts.push(paint(put(new THREE.CylinderGeometry(0.012, 0.012, 0.44, 6), Math.cos(a) * 0.19, -0.07, Math.sin(a) * 0.19), IRON, 0.5, 1));
  }
  return fuse(parts);
}
const fallbackLanternGlass = () => turned([[0.13, -0.28], [0.165, -0.15], [0.165, 0], [0.12, 0.13]], 18);

/* ---------------------------------------------------------------- the gate */

const GATE = { half: C.quest.gateHalf, spring: 3.0, ring: 0.62, pillar: 0.95, depth: 0.95 };

/** Weathers a block: rounds it off and pushes its faces about. */
function weather(geo, amount, seed) {
  const p = geo.attributes.position, n = geo.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const d = (vnoise(x * 2.7 + seed, y * 2.7, z * 2.7) - 0.6) * amount;
    p.setXYZ(i, x + n.getX(i) * d, y + n.getY(i) * d, z + n.getZ(i) * d);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Stone: two pillars of rubble masonry between dressed plinths and caps, and an
 * arch of voussoirs with a proud keystone. `surf.y` picks the texture - 0 for
 * masonry, 1 for dressed block - and colour carries damp, moss and the dark
 * joints.
 */
function buildGateStone() {
  const parts = [];
  let seed = 1;
  const age = (dressed) => (x, y, z, nx, ny, nz, o) => {
    const n = vnoise(x * 1.7 + 5, y * 1.7, z * 1.7);
    const wet = smooth(1.0, 0.0, y) * 0.42 + smooth(0.55, 0.9, n) * 0.18;
    o.r *= 1 - wet; o.g *= 1 - wet * 0.86; o.b *= 1 - wet * 1.05;
    // Moss on the ledges and up out of the ground.
    const moss = Math.max(smooth(0.35, 0.9, ny) * smooth(0.42, 0.66, n), smooth(0.7, 0.0, y) * smooth(0.45, 0.7, n)) * 0.75;
    o.r = o.r * (1 - moss) + 0.10 * moss; o.g = o.g * (1 - moss) + 0.17 * moss; o.b = o.b * (1 - moss) + 0.045 * moss;
    o.rough = 0.92; o.metal = dressed;
  };
  const block = (w, h, d, x, y, z, rz, dressed, amt = 0.05) => {
    const g = put(new RoundedBoxGeometry(w, h, d, 2, Math.min(0.05, h * 0.2)), x, y, z, 0, 0, rz);
    parts.push(paint(weather(g, amt, seed++ * 3.7), 0xffffff, 0.92, dressed, age(dressed)));
  };
  const px = GATE.half + GATE.pillar / 2;
  for (const s of [-1, 1]) {
    block(GATE.pillar + 0.24, 0.42, GATE.depth + 0.24, s * px, 0.19, 0, 0, 1);
    block(GATE.pillar + 0.08, 0.12, GATE.depth + 0.08, s * px, 0.45, 0, 0, 1, 0.02);
    // The shaft in three courses so its outline is not one straight line.
    for (let i = 0; i < 3; i++) {
      block(GATE.pillar - 0.02 + (i % 2) * 0.03, 0.80, GATE.depth - 0.02, s * (px + (i % 2 ? 0.012 : -0.01)), 0.90 + i * 0.78, 0, 0, 0, 0.07);
    }
    block(GATE.pillar + 0.18, 0.17, GATE.depth + 0.18, s * px, GATE.spring - 0.09, 0, 0, 1, 0.03);
  }
  // The mortar. Set back from every face of the ring, so the joints between the
  // blocks are dark lines and not slots with sky in them.
  {
    const r0 = GATE.half + 0.055, r1 = GATE.half + GATE.ring - 0.045, d = (GATE.depth - 0.10) / 2 - 0.05;
    const bed = [];
    for (let i = 0; i <= 28; i++) {
      const a = (i / 28) * Math.PI, c = Math.cos(a), s = Math.sin(a), y = GATE.spring - 0.01;
      bed.push([[c * r0, y + s * r0, -d], [c * r1, y + s * r1, -d], [c * r1, y + s * r1, d], [c * r0, y + s * r0, d]]);
    }
    // Four sides that must not share a normal, so four strips, not one tube.
    for (let k = 0; k < 4; k++) {
      const strip = new THREE.BufferGeometry();
      const pos = [], idx = [];
      for (const q of bed) pos.push(...q[k], ...q[(k + 1) % 4]);
      for (let i = 0; i < bed.length - 1; i++) { const j = i * 2; idx.push(j, j + 2, j + 1, j + 1, j + 2, j + 3); }
      strip.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      strip.setIndex(idx);
      strip.computeVertexNormals();
      parts.push(paint(strip, 0x6f675a, 1, 1));
    }
  }
  // Voussoirs.
  const N = 11, r = GATE.half + GATE.ring / 2 + 0.01;
  for (let i = 0; i < N; i++) {
    const a = ((i + 0.5) / N) * Math.PI;
    const key = i === (N - 1) / 2;
    const w = (Math.PI * (r + 0.02)) / N - 0.022;
    const h = GATE.ring + (key ? 0.24 : (i % 2 ? 0.03 : 0));
    const rr = r + (key ? 0.07 : 0);
    // A wedge: narrower at the inside of the ring than the outside.
    const g = new RoundedBoxGeometry(w, h, GATE.depth - 0.10 + (key ? 0.16 : 0), 2, 0.035);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) p.setX(k, p.getX(k) * (1 + (p.getY(k) / rr)));
    put(g, Math.cos(a) * rr, GATE.spring + Math.sin(a) * rr, 0, 0, 0, a - Math.PI / 2);
    parts.push(paint(weather(g, 0.045, seed++ * 3.7), 0xffffff, 0.92, 1, age(1)));
  }
  return fuse(parts);
}

/**
 * One leaf of the iron gate, hinged at x = 0 and reaching +x to the middle of
 * the opening, its top following the arch. The other leaf is this one turned
 * half round, which is why it is the same from both sides.
 */
function buildGateIron() {
  const parts = [];
  const w = GATE.half - 0.03;
  const rust = (x, y, z, nx, ny, nz, o) => {
    const n = vnoise(x * 6, y * 6, z * 6 + 4) * 0.65 + vnoise(x * 19, y * 19, z * 19) * 0.35;
    const k = smooth(0.48, 0.70, n) * 0.85;
    o.r = o.r * (1 - k) + 0.17 * k; o.g = o.g * (1 - k) + 0.058 * k; o.b = o.b * (1 - k) + 0.022 * k;
    o.metal = 0.85 * (1 - k); o.rough = 0.48 + 0.42 * k;
  };
  const top = (x) => GATE.spring - 0.05 + Math.sqrt(Math.max(0, w * w - (x - w) * (x - w))) * 0.93;
  const rod = (x, y0, y1, r) => parts.push(paint(put(new THREE.CylinderGeometry(r, r, y1 - y0, 8), x, (y0 + y1) / 2, 0), IRON, 0.5, 0.85, rust));
  const rail = (y, h) => parts.push(paint(put(new RoundedBoxGeometry(w, h, 0.075, 1, 0.012), w / 2, y, 0), IRON, 0.5, 0.85, rust));
  rod(0.045, 0.12, 3.15, 0.042);                         // hinge stile
  rod(w - 0.035, 0.12, top(w) - 0.02, 0.036);            // meeting stile
  const bars = 6;
  for (let i = 1; i < bars; i++) {
    const x = (i / bars) * w;
    const y1 = top(x) - 0.17;
    rod(x, 0.12, y1, 0.021);
    // Spear point.
    parts.push(paint(put(new THREE.ConeGeometry(0.044, 0.17, 6), x, y1 + 0.075, 0), IRON, 0.45, 0.9, rust));
    parts.push(paint(put(new THREE.SphereGeometry(0.034, 8, 6), x, y1 - 0.01, 0), IRON, 0.45, 0.9, rust));
  }
  rail(0.24, 0.075); rail(1.32, 0.085); rail(1.72, 0.06); rail(2.88, 0.06);
  // Rings between the middle rails.
  for (let i = 0; i < bars; i++) {
    parts.push(paint(put(new THREE.TorusGeometry(0.115, 0.016, 6, 16), ((i + 0.5) / bars) * w, 1.52, 0), IRON, 0.5, 0.85, rust));
  }
  return fuse(parts);
}
/** The lock: a brass plate and a hanging padlock, on both faces of the join. */
function buildGateLock() {
  const parts = [];
  for (const s of [-1, 1]) {
    parts.push(paint(put(new THREE.CylinderGeometry(0.23, 0.245, 0.05, 28), 0, 1.52, s * 0.075, Math.PI / 2, 0, 0), BRASS, 0.32, 1, (x, y, z, nx, ny, nz, o) => {
      const t = 0.5 + 0.7 * vnoise(x * 13, y * 13, z * 13); o.r *= t; o.g *= t; o.b *= t;
    }));
    parts.push(paint(put(new THREE.TorusGeometry(0.205, 0.018, 8, 28), 0, 1.52, s * 0.105), IRON, 0.4, 0.9));
    // Keyhole.
    parts.push(paint(put(new THREE.CylinderGeometry(0.042, 0.042, 0.012, 14), 0, 1.555, s * 0.104, Math.PI / 2, 0, 0), 0x050404, 1, 0));
    parts.push(paint(put(new RoundedBoxGeometry(0.036, 0.12, 0.012, 1, 0.004), 0, 1.485, s * 0.104), 0x050404, 1, 0));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      parts.push(paint(put(new THREE.SphereGeometry(0.017, 8, 6), Math.cos(a) * 0.155, 1.52 + Math.sin(a) * 0.155, s * 0.103), IRON, 0.4, 0.9));
    }
  }
  return fuse(parts);
}
/** The opening itself, for the light that stands in it. */
function buildVeil() {
  const w = GATE.half - 0.02;
  const s = new THREE.Shape();
  s.moveTo(-w, 0.02); s.lineTo(w, 0.02); s.lineTo(w, GATE.spring);
  s.absarc(0, GATE.spring, w, 0, Math.PI, false);
  s.lineTo(-w, 0.02);
  return new THREE.ShapeGeometry(s, 24);
}

/** Masonry and dressed block from two scanned textures, no UVs. */
function createStone() {
  const grey = new THREE.DataTexture(new Uint8Array([150, 146, 138, 255]), 1, 1);
  grey.colorSpace = THREE.SRGBColorSpace;
  grey.needsUpdate = true;
  const flat = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  flat.needsUpdate = true;
  const u = { uRubble: { value: grey }, uRubbleN: { value: flat }, uDress: { value: grey } };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 surf;\nvarying vec2 vSurf;\nvarying vec3 vObj;\nvarying vec3 vObjN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = surf;\nvObj = position;\nvObjN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vSurf;
varying vec3 vObj;
varying vec3 vObjN;
uniform sampler2D uRubble;
uniform sampler2D uRubbleN;
uniform sampler2D uDress;
mat3 stoneFrame( vec3 eye, vec3 N, vec2 uv ) {
  vec3 q0 = dFdx( eye ), q1 = dFdy( eye );
  vec2 s0 = dFdx( uv ), s1 = dFdy( uv );
  vec3 a = cross( q1, N ), b = cross( N, q0 );
  vec3 T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y;
  float d = max( dot( T, T ), dot( B, B ) );
  float k = d == 0.0 ? 0.0 : inversesqrt( d );
  return mat3( T * k, B * k, N );
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
// Blocks are boxes, so one projection per face beats blending three.
vec3 an = abs( vObjN );
vec2 q = an.x > an.y && an.x > an.z ? vObj.zy : ( an.y > an.z ? vObj.xz : vObj.xy );
float dressed = vSurf.y;
vec2 qr = q * 0.36;
vec3 rubble = texture2D( uRubble, qr ).rgb;
float grit = dot( texture2D( uDress, q * 0.7 ).rgb, vec3( 0.34 ) );
float broad = dot( texture2D( uDress, q * 0.13 + 0.37 ).rgb, vec3( 0.34 ) );
vec3 block = vec3( 0.44, 0.41, 0.355 ) * ( 0.25 + 1.7 * grit + 1.9 * broad );
vec3 wall = rubble * vec3( 0.74, 0.70, 0.62 );
diffuseColor.rgb *= mix( wall, block, dressed );
// Four centuries of rain: soot run down the faces in streaks, and moss
// wherever water sits - on ledges, in joints and up from the ground.
float run = dot( texture2D( uDress, vec2( q.x * 0.85, q.y * 0.07 ) ).rgb, vec3( 0.34 ) );
float side = 1.0 - smoothstep( 0.3, 0.8, an.y );
diffuseColor.rgb *= 1.0 - side * 0.62 * smoothstep( 0.40, 0.22, run );
float patchy = dot( texture2D( uRubble, q * 0.11 + 0.21 ).rgb, vec3( 0.34 ) ) + ( grit - 0.3 ) * 0.7;
float moss = smoothstep( 0.62, 0.34, patchy ) * max( smoothstep( 0.25, 0.8, vObjN.y ), 0.85 * smoothstep( 1.7, 0.1, vObj.y ) );
diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.085, 0.115, 0.030 ) * ( 0.6 + 1.6 * grit ), clamp( moss, 0.0, 0.88 ) );`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurf.x;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec3 t = texture2D( uRubbleN, qr ).xyz * 2.0 - 1.0;
  t.xy *= mix( 1.6, 0.42, dressed );
  normal = normalize( stoneFrame( - vViewPosition, normal, qr ) * t );
}`);
  };
  mat.customProgramCacheKey = () => 'emeem-stone';
  mat.userData.maps = u;
  return track(mat);
}

/* =================================================================== assets */

let _assets = null;
/**
 * Loads the scanned models and the stone textures, once. Always resolves: a
 * file that is missing simply leaves its entry null, and what is already on
 * screen - the procedural version - stays.
 *
 * createPickups() calls this itself and swaps the models in when they land, so
 * nothing has to wait for it. Await it (or `pickups.ready`) to start a level
 * with everything in place.
 */
export function loadPickupAssets() {
  if (_assets) return _assets;
  const model = (file, size, opts) => loadModel(file, size, opts).catch(() => null);
  _assets = Promise.all([
    model('kite_shield.glb', 1.18),
    model('lantern.glb', 1.16),
    loadTexture('stone_diff.webp', { srgb: true }),
    loadTexture('stone_nor.webp'),
    loadTexture('sand_diff.webp', { srgb: true }),
  ]).then(([shield, lantern, stoneDiff, stoneNor, dress]) => ({ shield, lantern, stoneDiff, stoneNor, dress }));
  return _assets;
}

/* ================================================================== factory */

const _mat = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _eul = new THREE.Euler();
const _pos = new THREE.Vector3();
const _scl = new THREE.Vector3();
const _min = new THREE.Vector3();
const _max = new THREE.Vector3();
const _hits = [];

/** What each kind gives off: linear RGB, and how strongly. Quiet on purpose. */
const LIGHT = {
  shield: [0.75, 0.85, 1.0, 0.30],
  boots: [1.0, 0.72, 0.38, 0.32],
  magnet: [1.0, 0.45, 0.36, 0.30],
  decoy: [1.0, 0.58, 0.20, 0.55],
  hourglass: [1.0, 0.86, 0.55, 0.32],
  lantern: [1.0, 0.56, 0.18, 0.75],
  key: [1.0, 0.82, 0.42, 0.45],
};

/**
 * @param {object} ctx game context. ctx.world may still be null here.
 * @returns {{group:THREE.Group, update:Function, reset:Function,
 *            placeQuest:Function, clearQuest:Function, spawnPower:Function}}
 */
export function createPickups(ctx) {
  const state = ctx.state;
  const bus = ctx.bus;
  const group = new THREE.Group();
  group.name = 'pickups';

  // -------------------------------------------------------------- materials
  const surface = createSurface();
  const glass = createGlass();
  /** A lit pane: the flame behind it, not a lamp shader. */
  const litGlass = track(new THREE.MeshStandardMaterial({
    color: 0x7a3a10, emissive: 0xff8a2a, emissiveIntensity: 1.7, roughness: 0.12, metalness: 0,
  }));
  const stone = createStone();
  const veil = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uT: { value: 0 }, uOpen: { value: 1 } }]),
    fog: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `varying vec2 vP;
#include <fog_pars_vertex>
void main(){
  vP = position.xy;
  vec4 p = vec4( position, 1.0 );
  #ifdef USE_INSTANCING
    p = instanceMatrix * p;
  #endif
  vec4 mvPosition = modelViewMatrix * p;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`,
    fragmentShader: `varying vec2 vP;
uniform float uT;
uniform float uOpen;
#include <common>
#include <fog_pars_fragment>
void main(){
  // Light standing in the arch like dust in a doorway: brightest low in the
  // middle, gone before it reaches the stone, never a flat sheet.
  float w = ${GATE.half.toFixed(2)};
  float edge = 1.0 - smoothstep( 0.15, 1.0, abs( vP.x ) / w );
  float r = length( vec2( vP.x, max( 0.0, vP.y - ${GATE.spring.toFixed(1)} ) ) ) / w;
  edge *= 1.0 - smoothstep( 0.55, 1.0, r );
  float low = exp( - vP.y * 0.42 );
  float drift = 0.5 + 0.25 * sin( vP.x * 5.0 + uT * 0.7 + sin( vP.y * 1.7 - uT * 0.5 ) * 1.4 )
              + 0.25 * sin( vP.x * 11.0 - uT * 0.9 + vP.y * 0.8 );
  float a = edge * ( 0.05 + low * 0.34 ) * ( 0.62 + 0.38 * drift ) * uOpen;
  // Rises out of the ground instead of starting at a line across it.
  a *= smoothstep( 0.0, 0.55, vP.y );
  gl_FragColor = vec4( vec3( 1.0, 0.80, 0.50 ) * a, 1.0 );
  #ifdef USE_FOG
    float ff = smoothstep( fogNear, fogFar, length( vFogDir ) );
    gl_FragColor.rgb *= 1.0 - 0.6 * ff;
  #endif
}`,
  });

  // ---------------------------------------------------------------- batches
  const MAX_ITEMS = 12;
  const batches = {
    shield: createBatch(group, MAX_ITEMS, 'pk-shield'),
    boots: createBatch(group, MAX_ITEMS, 'pk-boots'),
    magnet: createBatch(group, MAX_ITEMS, 'pk-magnet'),
    hourglass: createBatch(group, MAX_ITEMS, 'pk-hourglass'),
    lantern: createBatch(group, MAX_ITEMS * 2, 'pk-lantern'),
    key: createBatch(group, MAX_ITEMS, 'pk-key'),
    gate: createBatch(group, 6, 'pk-gate'),
    leaf: createBatch(group, 12, 'pk-leaf'),
    lock: createBatch(group, 6, 'pk-lock'),
    veil: createBatch(group, 6, 'pk-veil'),
  };
  const batchList = Object.values(batches);
  batches.shield.setParts([{ geometry: fallbackShield(), material: surface, cast: true }]);
  batches.boots.setParts([{ geometry: buildBoots(), material: surface, cast: true }]);
  batches.magnet.setParts([{ geometry: buildMagnet(), material: surface, cast: true }]);
  batches.hourglass.setParts([
    { geometry: buildHourglass(), material: surface, cast: true },
    { geometry: buildHourglassGlass(), material: glass, order: 3 },
  ]);
  batches.lantern.setParts([
    { geometry: fallbackLantern(), material: surface, cast: true },
    { geometry: fallbackLanternGlass(), material: litGlass },
  ]);
  batches.key.setParts([{ geometry: buildKey(), material: surface, cast: true }]);
  /** Which batch a power-up is drawn from. A decoy is the lantern. */
  const BATCH_OF = { shield: 'shield', boots: 'boots', magnet: 'magnet', decoy: 'lantern', hourglass: 'hourglass', lantern: 'lantern', key: 'key' };
  /** The gate is five hundred lines of stone; only a level that has one pays. */
  let gateBuilt = false;
  function buildGate() {
    if (gateBuilt) return;
    gateBuilt = true;
    batches.gate.setParts([{ geometry: buildGateStone(), material: stone, cast: true, receive: true }]);
    batches.leaf.setParts([{ geometry: buildGateIron(), material: surface, cast: true }]);
    batches.lock.setParts([{ geometry: buildGateLock(), material: surface }]);
    batches.veil.setParts([{ geometry: buildVeil(), material: veil, order: 4 }]);
    warmUp(ctx, group);
  }

  const lights = createBillboards(group, 160, 'pk-lights');

  const ready = loadPickupAssets().then((a) => {
    if (a.shield) {
      // The scanned one is a slim 0.46 by 1.17 m, and at thirty pixels tall a
      // slim shield is a blade. Broadened to the half-as-wide-as-tall of the
      // kite shields in the Bayeux tapestry, it is a shield at any size.
      for (const p of a.shield) p.geometry.scale(1.36, 1, 1.25);
      batches.shield.setParts(a.shield.map((p, i) => ({ ...p, cast: i === 0 })));   // the board throws the shadow for its trim
    }
    if (a.lantern) {
      batches.lantern.setParts(a.lantern.map((p) => (/glass/i.test(p.name)
        ? { geometry: p.geometry, material: litGlass }
        : { ...p, cast: true })));
    }
    const m = stone.userData.maps;
    if (a.stoneDiff) m.uRubble.value = a.stoneDiff;
    if (a.stoneNor) m.uRubbleN.value = a.stoneNor;
    if (a.dress) m.uDress.value = a.dress;
    return warmUp(ctx, group);
  });

  // ----------------------------------------------------------------- motes
  // Sparks off a pickup and dust off a pair of boots. Structure of arrays, so
  // a burst writes numbers and allocates nothing.
  const MOTES = 72;
  const mx = new Float32Array(MOTES), my = new Float32Array(MOTES), mz = new Float32Array(MOTES);
  const mvx = new Float32Array(MOTES), mvy = new Float32Array(MOTES), mvz = new Float32Array(MOTES);
  const mAge = new Float32Array(MOTES).fill(9), mLife = new Float32Array(MOTES).fill(1);
  const mSize = new Float32Array(MOTES), mR = new Float32Array(MOTES), mG = new Float32Array(MOTES), mB = new Float32Array(MOTES);
  const mDust = new Uint8Array(MOTES);
  let mNext = 0;
  function mote(x, y, z, vx, vy, vz, life, size, r, g, b, dust) {
    const i = mNext; mNext = (mNext + 1) % MOTES;
    mx[i] = x; my[i] = y; mz[i] = z; mvx[i] = vx; mvy[i] = vy; mvz[i] = vz;
    mAge[i] = 0; mLife[i] = life; mSize[i] = size; mR[i] = r; mG[i] = g; mB[i] = b; mDust[i] = dust ? 1 : 0;
  }
  function burst(x, y, z, light, n, speed) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, up = 0.2 + Math.random() * 0.9;
      const s = speed * (0.45 + Math.random() * 0.75);
      mote(x, y, z, Math.cos(a) * s, up * s, Math.sin(a) * s, 0.45 + Math.random() * 0.45,
        0.05 + Math.random() * 0.06, light[0] * 1.6, light[1] * 1.6, light[2] * 1.6, false);
    }
  }

  // -------------------------------------------------------------- placement

  /**
   * Is this spot open ground? Clear of every collider for `r` metres, dry with
   * a margin, and not on the strip dressed as the edge of the world.
   */
  function open(x, z, r, h) {
    const w = ctx.world;
    if (!w) return true;
    if (w.inFallsVoid && w.inFallsVoid(x, z, r + 0.6)) return false;
    if (w.waterAt) {
      const k = r + 1.0;
      if (w.waterAt(x, z) > 0 || w.waterAt(x + k, z) > 0 || w.waterAt(x - k, z) > 0
        || w.waterAt(x, z + k) > 0 || w.waterAt(x, z - k) > 0) return false;
    }
    const gy = w.sampleGroundY(x, z);
    _min.set(x - r, gy + 0.05, z - r);
    _max.set(x + r, gy + h, z + r);
    return w.queryAABB(_min, _max, _hits).length === 0;
  }

  /** ...and can you actually run up to it? At least two sides must be open. */
  function reachable(x, z) {
    if (!open(x, z, 0.95, 2.2)) return false;
    let sides = 0;
    if (open(x, z + 1.9, 0.6, 1.4)) sides++;
    if (open(x, z - 1.9, 0.6, 1.4)) sides++;
    if (open(x + 1.9, z, 0.6, 1.4)) sides++;
    if (open(x - 1.9, z, 0.6, 1.4)) sides++;
    return sides >= 2;
  }

  // --------------------------------------------------------------- power-ups
  /**
   * @type {Array<{kind:string,x:number,z:number,active:boolean,taken:boolean,
   *               phase:number,grow:number,take:number,check:number,auto:boolean}>}
   * `auto` marks the ones the spawner chose, which it may also take back.
   */
  const powers = [];
  for (let i = 0; i < 8; i++) {
    powers.push({ kind: 'shield', x: 0, z: 0, active: false, taken: false, phase: 0, grow: 0, take: 0, check: 0, auto: false });
  }
  let rng = Math.random;
  let nextAt = C.firstDelay;
  let lastKind = '';
  let retry = 0;

  /** True if any standing power-up or quest item is within r of a point. */
  function near(x, z, r) {
    const r2 = r * r;
    for (let i = 0; i < powers.length; i++) {
      const p = powers[i];
      if (p.active && !p.taken && (p.x - x) ** 2 + (p.z - z) ** 2 < r2) return true;
    }
    for (let i = 0; i < quests.length; i++) {
      const q = quests[i];
      // A gate stays standing after you have been through it, and is wide.
      if (q.kind === 'gate' ? (q.x - x) ** 2 + (q.z - z) ** 2 < (r + 1.4) ** 2
        : !q.taken && (q.x - x) ** 2 + (q.z - z) ** 2 < r2) return true;
    }
    return false;
  }

  function pickKind() {
    const allowed = state.pickups.enabled;
    let total = 0;
    for (let i = 0; i < POWER_KINDS.length; i++) {
      const k = POWER_KINDS[i];
      if (allowed && !allowed.has(k)) continue;
      // Half the chance of an immediate repeat, so a run shows you the set.
      total += (C.weights[k] || 0) * (k === lastKind ? 0.5 : 1);
    }
    if (total <= 0) return '';
    let roll = rng() * total;
    for (let i = 0; i < POWER_KINDS.length; i++) {
      const k = POWER_KINDS[i];
      if (allowed && !allowed.has(k)) continue;
      roll -= (C.weights[k] || 0) * (k === lastKind ? 0.5 : 1);
      if (roll <= 0) return k;
    }
    return '';
  }

  /**
   * Stands a power-up on the ground at (x, z), exactly there. The caller has
   * chosen the spot; the automatic spawner below is the one that checks it.
   */
  function spawnPower(kind, x, z) {
    if (!POWER_KINDS.includes(kind) || !Number.isFinite(x) || !Number.isFinite(z)) return null;
    let p = null;
    for (let i = 0; i < powers.length; i++) if (!powers[i].active) { p = powers[i]; break; }
    if (!p) return null;
    p.kind = kind; p.x = x; p.z = z; p.gy = floorAt(x, z);
    p.active = true; p.taken = false;
    p.phase = rng() * TAU; p.grow = 0; p.take = 0; p.check = 0;
    p.auto = false;
    return p;
  }

  function autoSpawn() {
    if (state.time < nextAt || state.time < retry) return;
    const pp = state.player.pos;
    let standing = 0;
    for (let i = 0; i < powers.length; i++) if (powers[i].active) standing++;
    if (standing >= C.max) { retry = state.time + 1; return; }
    const kind = pickKind();
    if (!kind) { nextAt = state.time + C.every; return; }
    for (let t = 0; t < 6; t++) {
      const x = pp.x + (rng() * 2 - 1) * C.side;
      const z = pp.z - (C.ahead[0] + rng() * (C.ahead[1] - C.ahead[0]));
      if (near(x, z, C.minGap) || !reachable(x, z)) continue;
      if (ctx.hazards && ctx.hazards.near && ctx.hazards.near(x, z, 2.2)) continue;
      spawnPower(kind, x, z).auto = true;
      lastKind = kind;
      nextAt = state.time + C.every * (1 + (rng() * 2 - 1) * C.jitter);
      return;
    }
    // Nowhere good this instant - out on a lake, say. Look again shortly.
    retry = state.time + 0.4;
  }

  /** The ground as it is drawn: a beach has dunes, and things stand on them. */
  const floorAt = (x, z) => (ctx.world && ctx.world.sampleGroundY ? ctx.world.sampleGroundY(x, z) : GY);
  let decoyGy = GY;

  function apply(kind) {
    const pw = state.power;
    const p = state.player.pos;
    if (kind === 'shield') pw.shield = 1;
    else if (kind === 'boots') pw.boostT = C.boots.time;
    else if (kind === 'magnet') pw.magnetT = C.magnet.time;
    else if (kind === 'hourglass') pw.hourT = C.hourglass.time;
    else if (kind === 'decoy') {
      pw.decoyT = C.decoy.time;
      pw.decoyX = p.x;
      pw.decoyZ = p.z;
      decoyGy = floorAt(p.x, p.z);
    }
  }

  // ------------------------------------------------------------ quest items
  /** @type {Array<object>} handles, in the order they were placed */
  const quests = [];
  const counts = { lantern: 0, key: 0, gate: 0 };
  let keys = 0;

  /**
   * Finds open ground near a requested spot, spiralling outward. A level names
   * a position without knowing where this world grew its trees, so an item may
   * settle a few metres away; the handle carries where it really is.
   */
  function settle(q) {
    const gate = q.kind === 'gate';
    search: for (let ring = 0; ring <= 9; ring++) {
      const steps = ring === 0 ? 1 : 8;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * TAU + ring * 0.6;
        // A gate wanders sideways more readily than along your path, so the
        // distance a level asked for stays the distance you get.
        const x = q.askX + Math.sin(a) * ring * (gate ? 1.5 : 1);
        const z = q.askZ + Math.cos(a) * ring * (gate ? 0.8 : 1);
        if (gate ? gateFits(x, z) : reachable(x, z)) { q.x = x; q.z = z; break search; }
      }
    }
    seat(q);
    // No hazard under it, whether or not it had to move.
    if (ctx.hazards && ctx.hazards.clear) ctx.hazards.clear(q.x, q.z, gate ? C.quest.gateOuter + 0.8 : 1.6);
  }
  /** On the ground there. An arch is as wide as a dune, so it takes the lowest foot. */
  function seat(q) {
    q.gy = floorAt(q.x, q.z);
    if (q.kind === 'gate') q.gy = Math.min(q.gy, floorAt(q.x - C.quest.gateOuter, q.z), floorAt(q.x + C.quest.gateOuter, q.z));
  }
  /** The whole arch, and a clear run at it from both sides. */
  function gateFits(x, z) {
    const w = ctx.world;
    if (!w) return true;
    const half = C.quest.gateOuter;
    if (!open(x - half * 0.6, z, half * 0.42, 5) || !open(x + half * 0.6, z, half * 0.42, 5)) return false;
    return open(x, z, 1.4, 4) && open(x, z + 2.6, 1.2, 1.5) && open(x, z - 2.6, 1.2, 1.5);
  }

  /**
   * @param {{kind:'lantern'|'key'|'gate', x:number, z:number, locked?:boolean}} o
   * @returns {object|null} { kind, index, x, z, taken, locked, open, unlock() },
   *   or null for a kind that does not exist or a position that is not a number
   */
  function placeQuest(o) {
    const kind = o && o.kind;
    if (kind !== 'lantern' && kind !== 'key' && kind !== 'gate') return null;
    if (!Number.isFinite(o.x) || !Number.isFinite(o.z)) return null;
    if (kind === 'gate') buildGate();
    const q = {
      kind,
      /** Order among the items of its own kind since clearQuest(), from 0. */
      index: counts[kind]++,
      x: o.x, z: o.z,
      taken: false,
      locked: kind === 'gate' && !!o.locked,
      /** Gate leaves: 0 shut, 1 open. */
      open: kind === 'gate' && !o.locked ? 1 : 0,
      unlock() { if (this.locked) { this.locked = false; bus.emit('unlock', { kind: 'gate', index: this.index }); } },
      // -- private
      askX: o.x, askZ: o.z,
      settled: false,
      phase: counts[kind] * 1.7,
      take: 0, grow: 0,
      side: 0,          // which side of a gate you were on last frame
    };
    seat(q);
    quests.push(q);
    // Near enough that the ground there exists already: settle it now, so the
    // handle is right before the caller has read it.
    const pp = state.player.pos;
    if (Math.hypot(q.x - pp.x, q.z - pp.z) < 60) { settle(q); q.settled = true; }
    return q;
  }
  function clearQuest() {
    quests.length = 0;
    counts.lantern = counts.key = counts.gate = 0;
    keys = 0;
  }

  /** Keeps the hand out of a box, by the shallowest way out. */
  function pushOut(x0, x1, z0, z1) {
    const p = state.player.pos, v = state.player.vel, r = CONFIG.player.radius;
    const a = p.x - (x0 - r), b = (x1 + r) - p.x, c = p.z - (z0 - r), d = (z1 + r) - p.z;
    if (a <= 0 || b <= 0 || c <= 0 || d <= 0) return;
    const m = Math.min(a, b, c, d);
    if (m === a) { p.x -= a; if (v.x > 0) v.x = 0; }
    else if (m === b) { p.x += b; if (v.x < 0) v.x = 0; }
    else if (m === c) { p.z -= c; if (v.z > 0) v.z = 0; }
    else { p.z += d; if (v.z < 0) v.z = 0; }
  }

  /**
   * The Protector goes round the stonework too. A gate has no collider in the
   * world, so nothing in its steering knows about one, and a creature that size
   * walking straight through a pillar is the end of the pillar. This eases it
   * sideways, clear of the stone, over the last few strides.
   *
   * ONLY while the gate stands between it and what it is after. Applied to both
   * sides, a pillar at your back would be a place it could never reach you.
   */
  function parry(q, dt) {
    const m = state.monster, pw = state.power;
    if (m.stunT > 0 || m.sitT > 0) return;
    const dz = m.pos.z - q.z;
    if (Math.abs(dz) > 3.4) return;
    const tz = pw.decoyT > 0 ? pw.decoyZ : state.player.pos.z;
    if ((tz - q.z) * dz > 0) return;
    const G = C.quest, dx = m.pos.x - q.x, side = dx < 0 ? -1 : 1, ax = Math.abs(dx);
    const R = 0.55 * m.scale;
    const hi = G.gateOuter + R;
    // Shut, the whole width is in the way. Open, it may take the middle.
    const lo = q.open < 0.55 ? -1 : Math.max(0.25, G.gateHalf - R);
    if (ax >= hi || ax <= lo) return;
    const out = lo < 0 || hi - ax < ax - lo;
    const gap = out ? hi - ax : ax - lo;
    m.pos.x += side * (out ? 1 : -1) * Math.min(gap, 10 * dt);
  }

  function stepQuest(dt) {
    const p = state.player.pos;
    const onFoot = !state.player.boat && !state.player.car;   // [cars] a car hits the pillars by itself
    for (let i = 0; i < quests.length; i++) {
      const q = quests[i];
      const dx = p.x - q.x, dz = p.z - q.z;
      const d2 = dx * dx + dz * dz;
      if (!q.settled && d2 < 55 * 55) { settle(q); q.settled = true; continue; }

      if (q.kind !== 'gate') {
        const r = q.kind === 'key' ? C.quest.keyRadius : C.quest.lanternRadius;
        if (!q.taken && d2 < r * r && p.y < q.gy + 2.2) {
          q.taken = true;
          q.take = 0.0001;
          if (q.kind === 'key') keys++;
          burst(q.x, q.gy + FLOAT_Y, q.z, LIGHT[q.kind], 14, 2.6);
          bus.emit('quest', { kind: q.kind, index: q.index, handle: q });
        }
        continue;
      }

      // --- a gate
      if (q.locked && keys > 0 && d2 < C.quest.unlockRadius * C.quest.unlockRadius) { keys--; q.unlock(); }
      if (!q.locked && q.open < 1) q.open = Math.min(1, q.open + dt * 0.9);
      parry(q, dt);
      const G = C.quest;
      if (onFoot && Math.abs(dz) < 3 && Math.abs(dx) < G.gateOuter + 1) {
        pushOut(q.x - G.gateOuter, q.x - G.gateHalf - 0.05, q.z - 0.5, q.z + 0.5);
        pushOut(q.x + G.gateHalf + 0.05, q.x + G.gateOuter, q.z - 0.5, q.z + 0.5);
        // Shut leaves are solid until they are most of the way open.
        if (q.open < 0.55) pushOut(q.x - G.gateHalf - 0.1, q.x + G.gateHalf + 0.1, q.z - 0.12, q.z + 0.12);
      }
      const side = p.z >= q.z ? 1 : -1;
      if (!q.taken && !q.locked && q.side !== 0 && side !== q.side
        && Math.abs(dx) < G.gateHalf + 0.2 && Math.abs(dz) < 3) {
        q.taken = true;
        burst(q.x, q.gy + 1.4, q.z, LIGHT.key, 18, 3.4);
        bus.emit('quest', { kind: 'gate', index: q.index, handle: q });
      }
      q.side = side;
    }
  }

  // ------------------------------------------------------------------ step

  let dustT = 0;
  /** Written this way round so that a NaN runs out instead of running for ever. */
  const ticked = (t, dt) => (t > dt ? t - dt : 0);
  function step(dt) {
    const pw = state.power;
    const p = state.player.pos;
    pw.boostT = ticked(pw.boostT, dt);
    pw.magnetT = ticked(pw.magnetT, dt);
    pw.decoyT = ticked(pw.decoyT, dt);
    pw.hourT = ticked(pw.hourT, dt);

    autoSpawn();

    const r2 = C.radius * C.radius;
    for (let i = 0; i < powers.length; i++) {
      const e = powers[i];
      if (!e.active || e.taken) continue;
      const dx = p.x - e.x, dz = p.z - e.z;
      const d2 = dx * dx + dz * dz;
      // Well behind you, or nowhere near you: gone. You do not go back for one.
      if (dz < -26 || (e.auto && d2 > 95 * 95)) { e.active = false; continue; }
      // The world can still be growing where it was put. If a tree has come up
      // through it, take it back and let the spawner try again.
      e.check -= dt;
      if (e.check <= 0 && e.auto && d2 > 18 * 18) {
        e.check = 0.5;
        if (!open(e.x, e.z, 0.8, 2.0)) { e.active = false; nextAt = Math.min(nextAt, state.time + 0.5); continue; }
      }
      if (d2 < r2 && p.y < e.gy + 2.3) {
        e.taken = true;
        e.take = 0.0001;
        apply(e.kind);
        burst(e.x, e.gy + FLOAT_Y, e.z, LIGHT[e.kind], 16, 2.8);
        bus.emit('powerup', { kind: e.kind, x: e.x, z: e.z });
      }
    }
    stepQuest(dt);

    // Boots kick up dust.
    if (pw.boostT > 0 && state.player.grounded && Math.hypot(state.player.vel.x, state.player.vel.z) > 3) {
      dustT -= dt;
      if (dustT <= 0) {
        dustT = 0.055;
        const v = state.player.vel;
        mote(p.x + (Math.random() - 0.5) * 0.5, p.y + 0.12, p.z + (Math.random() - 0.5) * 0.3 + 0.35,
          -v.x * 0.10 + (Math.random() - 0.5) * 0.9, 0.5 + Math.random() * 0.6, -v.z * 0.10 + (Math.random() - 0.5) * 0.5,
          0.55 + Math.random() * 0.25, 0.26, 0.42, 0.37, 0.30, true);
      }
    }
  }

  // ------------------------------------------------------------------ draw

  let clock = 0;
  let shieldShow = 0;     // 0..1, the carried shield easing in
  let shieldBreak = 0;    // seconds left of it flying apart
  let held = 0;           // 1 in play; eases out when the run ends
  const _brk = new THREE.Vector3();
  // The death camera looks back the other way, so there it is all in sight.
  const seen = (z) => (ctx.engine && ctx.engine.isDeathCamera && ctx.engine.isDeathCamera())
    || (z < ctx.camera.position.z + 4 && z > ctx.camera.position.z - 135);

  function pushItem(kind, x, y, z, yaw, tilt, scale) {
    _mat.compose(_pos.set(x, y, z), _quat.setFromEuler(_eul.set(tilt, yaw, 0, 'YXZ')), _scl.setScalar(scale));
    batches[BATCH_OF[kind]].push(_mat);
  }

  /** The light an item stands in: a pool on the ground and a breath of glow. */
  function pushLight(kind, x, y, z, k, gy) {
    const L = LIGHT[kind];
    const a = L[3] * k;
    lights.push(x, gy + 0.035, z, 1.5, L[0], L[1], L[2], a * 0.8, GLOW, 1, 0, true);
    lights.push(x, y, z, 1.0, L[0], L[1], L[2], a * 0.42, GLOW, 1, 0, false);
  }

  /** Flame light: a small hot core and a wide soft one, never quite steady. */
  function pushFlame(x, y, z, k, reach, gy) {
    const f = 0.86 + 0.10 * Math.sin(clock * 11.3 + x) + 0.06 * Math.sin(clock * 23.1 + z);
    lights.push(x, y - 0.06, z, 0.24, 1.7, 0.95, 0.36, 0.50 * k * f, GLOW, 1, 0, false);
    lights.push(x, y, z, reach, 1.0, 0.50, 0.14, 0.22 * k * f, GLOW, 1, 0, false);
    lights.push(x, gy + 0.035, z, 2.6, 1.0, 0.52, 0.18, 0.55 * k * f, GLOW, 1, 0, true);
  }

  function draw(dt) {
    const pw = state.power;
    const p = state.player;
    const gp = p.grabPoint;
    const camZ = ctx.camera.position.z;
    for (let i = 0; i < batchList.length; i++) batchList[i].begin();
    lights.begin();

    // --- power-ups waiting, and the ones just taken
    for (let i = 0; i < powers.length; i++) {
      const e = powers[i];
      if (!e.active) continue;
      e.grow = Math.min(1, e.grow + dt * 2.2);
      const g = e.grow * (2 - e.grow);
      let x = e.x, z = e.z;
      let y = e.gy + FLOAT_Y + Math.sin(clock * 1.7 + e.phase) * 0.09;
      let s = g, yaw = clock * 0.9 + e.phase;
      if (e.taken) {
        // Into the claw: it follows the hand and shrinks to nothing there.
        e.take += dt / 0.32;
        if (e.take >= 1) { e.active = false; continue; }
        const t = e.take * e.take;
        x += (gp.x - x) * t; y += (gp.y - y) * t; z += (gp.z - z) * t;
        s = 1 - t; yaw += e.take * 5;
      }
      if (!seen(z)) continue;
      // The shield and the magnet have a face; sway them instead of spinning
      // them edge-on, where a flat thing disappears.
      if (e.kind === 'shield' || e.kind === 'magnet') yaw = Math.sin(clock * 0.9 + e.phase) * 0.55 + (e.taken ? e.take * 5 : 0);
      pushItem(e.kind, x, y, z, yaw, e.kind === 'boots' ? 0.12 : 0, s);
      if (e.kind === 'decoy') pushFlame(x, y, z, s * 0.8, 0.9, e.gy);
      else pushLight(e.kind, x, y, z, s, e.gy);
    }

    // --- quest items
    let veilOpen = 1, veilD = 1e9;
    for (let i = 0; i < quests.length; i++) {
      const q = quests[i];
      if (!seen(q.z)) continue;
      if (q.kind === 'gate') {
        _mat.makeTranslation(q.x, q.gy, q.z);
        batches.gate.push(_mat);
        const o = q.open * q.open * (3 - 2 * q.open);
        const swing = o * 1.72;   // away from you, just past square
        for (let s = -1; s <= 1; s += 2) {
          _mat.compose(
            _pos.set(q.x + s * (GATE.half - 0.01), q.gy, q.z),
            _quat.setFromEuler(_eul.set(0, s < 0 ? swing : Math.PI - swing, 0)),
            _scl.setScalar(1),
          );
          batches.leaf.push(_mat);
        }
        if (q.locked) { _mat.makeTranslation(q.x, q.gy, q.z); batches.lock.push(_mat); }
        const done = q.taken ? 0.35 : 1;
        if (o > 0.02) {
          _mat.makeTranslation(q.x, q.gy, q.z);
          batches.veil.push(_mat);
        }
        const d = Math.abs(q.z - p.pos.z);
        if (d < veilD) { veilD = d; veilOpen = o * done; }
        lights.push(q.x, q.gy + 0.04, q.z + 0.7, 3.0, 1.0, 0.72, 0.36, 0.42 * (0.35 + 0.65 * o) * done, GLOW, 1, 0, true);
        // Through the bars of a shut one there is still a light to go to.
        lights.push(q.x, q.gy + 1.7, q.z - 0.3, 2.6, 1.0, 0.70, 0.36, 0.20 * (0.6 + 0.4 * o) * done, GLOW, 1, 0, false);
        continue;
      }
      let x = q.x, z = q.z, s = 1;
      let y = q.gy + FLOAT_Y + 0.08 + Math.sin(clock * 1.5 + q.phase) * 0.08;
      q.grow = Math.min(1, q.grow + dt * 2.2);
      s = q.grow * (2 - q.grow);
      let yaw = clock * (q.kind === 'key' ? 0.8 : 0.35) + q.phase;
      if (q.taken) {
        if (q.take <= 0) continue;
        q.take += dt / 0.36;
        if (q.take >= 1) { q.take = 0; continue; }
        const t = q.take * q.take;
        x += (gp.x - x) * t; y += (gp.y - y) * t; z += (gp.z - z) * t;
        s = 1 - t; yaw += q.take * 5;
      }
      pushItem(q.kind, x, y, z, yaw, 0, s);
      if (q.kind === 'lantern') {
        pushFlame(x, y, z, s, 1.25);
        // The beacon. Grows with distance just enough to stay a point of light
        // you can steer by at sixty metres instead of a dead pixel.
        const far = Math.max(0, Math.min(1, (camZ - z - 14) / 50));
        // Mostly paint, not light: pure light added to a noon sky comes out
        // white, and so does paint once the haze has had it. This one has to stay
        // the colour of a flame at sixty metres, or it is one more emeem.
        lights.push(x, y + 0.1, z, 1.1 + far * 2.1, 1.0, 0.36, 0.05, (0.12 + 0.66 * far) * s, GLOW, 1 - 0.92 * far, 0, BEACON);
        if (far > 0.02) lights.push(x, y, z, 0.3 + far * 0.75, 1.8, 0.95, 0.30, 0.85 * far * s, GLOW, 0.6, 0, BEACON);
      } else pushLight('key', x, y, z, s, q.gy);
    }
    veil.uniforms.uOpen.value = veilOpen;
    veil.uniforms.uT.value = clock;

    // --- the decoy, burning where you dropped it
    if (pw.decoyT > 0) {
      const out = Math.min(1, pw.decoyT / 0.5);
      const x = pw.decoyX, z = pw.decoyZ;
      const y = decoyGy + 0.50;
      if (seen(z)) {
        pushItem('decoy', x, y, z, 0.6, Math.sin(clock * 7) * 0.05, 1);
        pushFlame(x, y, z, 1.25 * out, 1.9, decoyGy);
      }
    }

    // --- what you are carrying
    // Gone within a third of a second of being caught: the death camera is for
    // the Protector's face, not for a magnet turning in front of it.
    held = state.phase === 'playing' ? 1 : Math.max(0, held - dt * 3);
    const alive = held > 0;
    shieldShow += ((pw.shield > 0 ? 1 : 0) - shieldShow) * (1 - Math.exp(-9 * dt));
    if (alive && pw.shield > 0) {
      // On the hand's left shoulder, angled so the camera sees its face.
      pushItem('shield', p.pos.x - 0.74, p.pos.y + 0.82 + Math.sin(clock * 2.3) * 0.04, p.pos.z + 0.10,
        0.22 + Math.sin(clock * 1.1) * 0.12, -0.10, 0.62 * shieldShow * held);
    }
    if (shieldBreak > 0) {
      // Thrown up and over the shoulder, spinning, as it takes the blow.
      shieldBreak = Math.max(0, shieldBreak - dt);
      const t = 1 - shieldBreak / 0.7;
      pushItem('shield', _brk.x - 0.74 - t * 1.5, _brk.y + 0.9 + 4.4 * t - 4.6 * t * t, _brk.z + t * 1.2,
        t * 9, t * 7, 0.62 * (1 - t * t * t));
    }
    if (alive && pw.magnetT > 0) {
      const k = held * Math.min(1, pw.magnetT / 0.4) * Math.min(1, (C.magnet.time - pw.magnetT) / 0.25);
      pushItem('magnet', p.pos.x + 0.62, p.pos.y + 1.36 + Math.sin(clock * 3) * 0.05, p.pos.z,
        Math.sin(clock * 2.2) * 0.4, -0.3, 0.55 * k);
      // A slow ring closing on the claw: this is where they are going.
      const t = (clock * 1.3) % 1;
      lights.push(p.pos.x, floorAt(p.pos.x, p.pos.z) + 0.04, p.pos.z, 1.0 + (1 - t) * 3.4, 1.0, 0.42, 0.32, 0.16 * t * (1 - t) * 4 * k, GLOW, 1, 0, true);
    }
    if (alive && pw.hourT > 0) {
      // Over the Protector's head, because it is the Protector it is happening to.
      const m = state.monster;
      const k = held * Math.min(1, pw.hourT / 0.4) * Math.min(1, (C.hourglass.time - pw.hourT) / 0.25);
      if (seen(m.pos.z)) {
        const y = m.pos.y + 4.05 * m.scale + Math.sin(clock * 2) * 0.06;
        pushItem('hourglass', m.pos.x, y, m.pos.z, clock * 1.2, 0, 1.15 * k);
        lights.push(m.pos.x, y, m.pos.z, 1.5, 1.0, 0.86, 0.55, 0.26 * k, GLOW, 1, 0, false);
      }
    }

    // --- motes
    for (let i = 0; i < MOTES; i++) {
      if (mAge[i] >= mLife[i]) continue;
      mAge[i] += dt;
      const t = mAge[i] / mLife[i];
      if (t >= 1) continue;
      mvy[i] -= (mDust[i] ? 0.4 : 5.5) * dt;
      const drag = Math.exp(-(mDust[i] ? 2.2 : 1.4) * dt);
      mvx[i] *= drag; mvz[i] *= drag;
      mx[i] += mvx[i] * dt; my[i] = Math.max(GY + 0.04, my[i] + mvy[i] * dt); mz[i] += mvz[i] * dt;
      if (mDust[i]) {
        lights.push(mx[i], my[i], mz[i], mSize[i] * (1 + t * 2.4), mR[i], mG[i], mB[i], 0.34 * (1 - t) * Math.min(1, t * 8),
          i & 1 ? PUFF : PUFF2, 0, i * 1.7 + t, false);
      } else {
        lights.push(mx[i], my[i], mz[i], mSize[i] * (1.2 - t * 0.6), mR[i], mG[i], mB[i], (1 - t) * 0.9, SPARK, 1, 0, false);
      }
    }

    for (let i = 0; i < batchList.length; i++) batchList[i].end();
    lights.end();
  }

  function update(dt, c) {
    void c;
    clock += dt;
    syncEnv(ctx.scene, ctx.renderer);
    if (state.phase === 'playing') step(dt);
    draw(dt);
  }

  function reset() {
    for (let i = 0; i < powers.length; i++) { powers[i].active = false; powers[i].taken = false; }
    clearQuest();
    mAge.fill(9);
    // A level plays the same power-ups in the same order every time you try it;
    // an endless run does not.
    const salt = state.mode === 'campaign' ? 1 : (Math.random() * 1e9) | 0;
    rng = mulberry32(hash2(Math.round(state.spawn.x), Math.round(state.spawn.z), salt));
    nextAt = C.firstDelay * (1 + (rng() * 2 - 1) * C.jitter);
    retry = 0;
    lastKind = '';
    dustT = 0;
    shieldShow = 0;
    shieldBreak = 0;
  }

  bus.on('shieldbreak', (e) => {
    shieldBreak = 0.7;
    _brk.set(e.x, state.player.pos.y, e.z);
    burst(e.x, 1.1, e.z, LIGHT.shield, 26, 5.2);
  });

  if (ctx.scene) ctx.scene.add(group);

  return {
    group, update, reset, placeQuest, clearQuest, spawnPower,
    /** Resolves when the scanned models are in and every shader is compiled.
     *  Nothing has to wait for it. */
    ready,
    /** Compile again, after changing the lights, the fog or the environment. */
    warm: () => warmUp(ctx, group),
    /** True if a power-up or quest item stands within r metres. */
    near,
    /** Keys picked up and not yet used on a gate. */
    get keys() { return keys; },
    get quests() { return quests; },
    /** For the suites. */
    debug: () => ({
      nextAt,
      powers: powers.filter((p) => p.active).map((p) => ({ kind: p.kind, x: p.x, z: p.z, taken: p.taken })),
      batches: Object.fromEntries(Object.entries(batches).map(([k, b]) => [k, b.count])),
      lights: lights.count,
    }),
    open, reachable,
  };
}
