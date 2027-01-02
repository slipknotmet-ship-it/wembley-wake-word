import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import { BIOME_LEAD, BIOME_BAND, BIOME_COUNT, BEACH, CITY, MOUNTAIN, FOREST, bandWarp, carKeep } from './biome.js';
import { onRoad, shoreNear } from './coast.js';
import {
  FRONT, GATES, GATE_HALF, OPENINGS, OPEN_HALF, PARK_AT, RAIL_AT, RAIL_H, WALL_H, WALL_DEEP, POST_AT,
  lapOf, roadD, placeAt, roomFor, tallAt, wayAt, pathX,
} from './way.js';

/**
 * world/seams.js - WHAT STANDS ON THE BORDERS.
 *
 * way.js says where the lines run; this puts the things on them: the sea wall with its
 * openings, the lamps and benches of the promenade, the rail, the gates and the old trees of
 * the park, and the last rocks going under in the sand. And it tells world.js, block by block,
 * which places a block has in it and what may stand where: see plan().
 *
 * A SEVEN-YEAR-OLD RUNS STRAIGHT ON. So nothing here is ever wider than what you can pass,
 * nothing long is a collider (the wall and the rail are humps in the floor: riseAt() in
 * way.js), there is a way through every fourteen metres, and one of them is always dead ahead.
 */

const CS = CONFIG.world.chunkSize;
const GY = CONFIG.world.groundY;
const LAP = BIOME_BAND * BIOME_COUNT;

/* --------------------------------------------------------------- shapes */

/** Boxes with their edges taken off, as one shape: [cx, cy, cz, half x, half y, half z, bevel] each. */
function boxes(list) {
  const P = []; const N = []; const I = [];
  const v = new THREE.Vector3(); const a = new THREE.Vector3(); const b = new THREE.Vector3(); const c = new THREE.Vector3();
  const face = (pts) => {
    a.fromArray(pts[0]); b.fromArray(pts[1]).sub(a); c.fromArray(pts[2]).sub(a); v.crossVectors(b, c).normalize();
    const o = P.length / 3;
    for (const p of pts) { P.push(...p); N.push(v.x, v.y, v.z); }
    for (let i = 2; i < pts.length; i++) I.push(o, o + i - 1, o + i);
  };
  for (const [cx, cy, cz, hx, hy, hz, e = 0] of list) {
    const x = [cx - hx, cx + hx]; const z = [cz - hz, cz + hz]; const y0 = cy - hy; const y1 = cy + hy; const ym = y1 - e;
    const ring = (y, i) => [[x[0] + i, y, z[1] - i], [x[1] - i, y, z[1] - i], [x[1] - i, y, z[0] + i], [x[0] + i, y, z[0] + i]];
    const lo = ring(y0, 0); const hi = ring(ym, 0); const top = ring(y1, e);
    for (let k = 0; k < 4; k++) {
      const n = (k + 1) % 4;
      face([lo[k], lo[n], hi[n], hi[k]]);
      if (e) face([hi[k], hi[n], top[n], top[k]]);
    }
    face(top);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setIndex(I);
  return g;
}

/** Two courses of split granite, three stones long: a metre each way from the middle, one high. */
const wallShape = () => boxes([
  [-0.62, 0.27, 0.02, 0.375, 0.27, 0.98, 0.03], [0.02, 0.27, -0.02, 0.255, 0.27, 1.0, 0.03], [0.64, 0.27, 0.01, 0.355, 0.27, 0.97, 0.03],
  [-0.40, 0.77, 0, 0.595, 0.23, 1.04, 0.05], [0.60, 0.77, 0, 0.395, 0.23, 1.02, 0.05],
]);
const wallFar = () => boxes([[0, 0.5, 0, 1, 0.5, 1]]);
/** A post with a cap. Half a metre each way is the cap. */
const postShape = () => boxes([[0, 0.05, 0, 0.5, 0.05, 0.5, 0.02], [0, 0.47, 0, 0.40, 0.38, 0.40, 0], [0, 0.89, 0, 0.5, 0.045, 0.5, 0.03], [0, 0.965, 0, 0.27, 0.035, 0.27, 0.03]]);
/** Two metres of iron: two bars and the uprights between them. One metre high. */
function railShape(n) {
  const b = [[0, 0.93, 0, 1, 0.024, 0.024], [0, 0.20, 0, 1, 0.018, 0.018]];
  for (let i = 0; i < n; i++) b.push([-1 + (2 * (i + 0.5)) / n, 0.5, 0, i === 0 || i === n - 1 ? 0.026 : 0.012, 0.5, i === 0 || i === n - 1 ? 0.026 : 0.012]);
  return boxes(b);
}

/* ------------------------------------------------------------- the lines */

/**
 * The z where the wall of lap `r` crosses a given x: on the border, or further on, where the
 * bay has come round. Walked back from the town to the sea, so that it is the LAST shore.
 */
const _w = { r: 0, on: 0, town: 0, park: 0 };
function wallZ(x, r) {
  const z0 = bandWarp(x) - (BIOME_LEAD + 3 * BIOME_BAND + LAP * r);
  const at = (on) => wayAt(x, z0 - on, _w).town;
  let hi = PARK_AT - 4;
  if (at(hi) <= 0) return NaN;                     // all sea, out here
  while (hi > 0 && at(hi - 2) > 0) hi -= 2;
  if (hi <= 0) return z0;
  let lo = hi - 2;
  for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; if (at(m) > 0) hi = m; else lo = m; }
  return z0 - hi;
}

/* ------------------------------------------------------------ the builder */

/**
 * @param {object} props  world/props.js
 * @param {object} tools  what world.js lends: see furnish()
 */
export function createSeams(ctx, props, tools) {
  const M = props.materials;
  props.kind('wall', wallShape(), wallFar(), M.granite, { cap: 190, nearCap: 90, lod: 1.5 });
  props.kind('post', postShape(), wallFar(), M.granite, { cap: 48, nearCap: 32, lod: 1.6 });
  props.kind('rail', railShape(9), railShape(3), M.iron, { cap: 190, nearCap: 70, lod: 0.9, max: 74 });

  const env = () => ctx.state.env;

  /**
   * What places a block has in it, and how much of it is each: [{ place, share }], or null
   * where there is only one and nothing special about it. Filling it is world.js's business.
   */
  function plan(cx, cz) {
    if (!onRoad(env())) return null;
    const near = roadD(cx * CS + CS / 2, cz * CS + CS / 2);
    if (near < 6 * BIOME_BAND - CS) return null;
    const n = [0, 0, 0, 0];
    for (let i = 0; i < 25; i++) n[placeAt(cx * CS + ((i % 5) + 0.5) * CS / 5, cz * CS + (Math.floor(i / 5) + 0.5) * CS / 5)]++;
    const list = [];
    for (let p = 0; p < 4; p++) if (n[p]) list.push({ place: p, share: n[p] / 25 });
    list.sort((a, b) => b.share - a.share);
    return list;
  }
  /** May a thing of this kind, this wide, stand here? 1 yes; 0 no, and it is not to be squeezed in elsewhere; -1 not in this country, try again. */
  const allows = (place, kind, x, z, r, rng) => { const k = roomFor(place, kind, x, z, r); return k < 0 ? -1 : rng() < k ? 1 : 0; };

  /** Everything whose middle lies in this block. Called before the block is filled, so that the rest keeps clear of it. */
  function furnish(cx, cz, rng) {
    const x0 = cx * CS; const z0 = cz * CS;
    const d0 = roadD(x0 + CS / 2, z0 + CS / 2);
    const r = lapOf(d0 + CS);
    if (r < 1) return;
    const on = d0 - 3 * BIOME_BAND - LAP * r;
    const mine = (x, z) => x >= x0 && x < x0 + CS && z >= z0 && z < z0 + CS;
    if (on > -40 && on < PARK_AT + 24) { wall(r, x0, mine, rng); front(r, x0, mine, rng); }
    if (on > PARK_AT - 30 && on < PARK_AT + 70) park(r, x0, mine, rng);
    const d1 = roadD(x0 + CS / 2, z0 + CS / 2) - 2 * BIOME_BAND;
    const t = d1 - LAP * Math.round(d1 / LAP);
    if (t > -26 && t < 44 && d1 > LAP / 2) lastRocks(x0, z0, rng);
  }

  /** Granite, along the edge of the sand. */
  function wall(r, x0, mine, rng) {
    let px = x0; let pz = wallZ(x0, r);
    let sand = 0;
    for (let x = x0 + 1; x <= x0 + CS; x++) {
      const z = wallZ(x, r);
      if (Number.isNaN(z) || Number.isNaN(pz)) { px = x; pz = z; continue; }
      const long = Math.hypot(x - px, z - pz);
      const mx = (px + x) / 2;
      // One piece is about two metres long; on a slant they come closer together in x.
      if (long < 1.55 && x < x0 + CS) continue;
      const open = Math.abs(mx - Math.round(mx / OPENINGS) * OPENINGS);
      const parts = Math.max(1, Math.round(long / 2.05));
      const yaw = Math.atan2(-(z - pz), x - px);
      const nx = -Math.sin(yaw); const nz = -Math.cos(yaw);              // inland: the front of the town is that way
      for (let i = 0; i < parts; i++) {
        const k = (i + 0.5) / parts;
        const wx = px + (x - px) * k + nx * WALL_DEEP / 2; const wz = pz + (z - pz) * k + nz * WALL_DEEP / 2;
        if (open < OPEN_HALF + 0.55 || !mine(wx, wz)) continue;
        const tone = 0.92 + rng() * 0.16;
        props.put(tools.items(), 'wall', wx, GY - 0.03, wz, (long / parts) * 0.5, WALL_H + 0.03, WALL_DEEP / 2, yaw + (rng() < 0.5 ? Math.PI : 0), 1.2, { tint: [tone, tone, tone * 0.99] });
        // The wind has banked the sand against it, here more and there less.
        if (--sand < 0) {
          sand = 1 + Math.floor(rng() * 3);
          const deep = 1.35 + rng() * 0.5;
          tools.dune(wx - nx * (WALL_DEEP / 2 + deep * 0.62), wz - nz * (WALL_DEEP / 2 + deep * 0.62), yaw, 2.0 + rng() * 1.8, 0.34 + rng() * 0.30, deep);
        }
      }
      px = x; pz = z;
    }
    // A post either side of every way through.
    for (let n = Math.ceil((x0 - 3) / OPENINGS); n * OPENINGS < x0 + CS + 3; n++) {
      for (const side of [-1, 1]) {
        const x = n * OPENINGS + side * POST_AT; const z = wallZ(x, r);
        if (Number.isNaN(z) || !mine(x, z - 0.36)) continue;
        const yaw = Math.atan2(-(wallZ(x + 0.6, r) - wallZ(x - 0.6, r)) || 0, 1.2);
        props.put(tools.items(), 'post', x, GY - 0.03, z - 0.36, 0.84, 0.98, 0.84, yaw, 0.6, { tint: [1, 1, 0.99] });
        tools.contact(x, z - 0.36, 0.75, 0.75, 0);
      }
    }
  }

  /** The promenade: lamps along the kerb, benches with their backs to the town. */
  function front(r, x0, mine, rng) {
    for (let n = Math.floor((x0 - 4) / OPENINGS); n * OPENINGS < x0 + CS + 4; n++) {
      const mid = (n + 0.5) * OPENINGS;
      const line = wallZ(mid, r);
      if (Number.isNaN(line)) continue;
      const slope = (wallZ(mid + 1, r) - wallZ(mid - 1, r)) / 2;
      if (!Number.isFinite(slope) || Math.abs(slope) > 2.5) continue;
      const k = 1 / Math.hypot(1, slope); const nx = slope * k; const nz = -k;       // inland
      const yaw = Math.atan2(-slope, 1);
      const spot = (deep, off) => [mid + nx * deep + off * k, line + nz * deep + off * slope * k];
      if (n % 2 === 0) {
        const [x, z] = spot(FRONT - 0.95, 0);
        if (mine(x, z) && !carKeep(x, z, 0.4)) tools.lamp(x, z, yaw + Math.PI / 2, rng);
      }
      if (n % 3 !== 1) {
        const [x, z] = spot(2.7, n % 2 ? 1.1 : -0.8);
        if (mine(x, z) && !carKeep(x, z, 0.9)) {
          const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
          props.put(tools.items(), 'bench', x, GY, z, 1.05, 1.05, 1.05, yaw, 0.9); tools.contact(x, z, 1.1, 0.6, yaw);
          tools.solid(x, z, 0.61 * c + 0.26 * s, 0.61 * s + 0.26 * c, 0.93);
        }
      }
    }
  }

  /** A low iron rail with gates that stand open, lamps by the paths, and the old trees. */
  function park(r, x0, mine, rng) {
    const edge = (x, deep) => bandWarp(x) - (BIOME_LEAD + 3 * BIOME_BAND + LAP * r + PARK_AT + deep);
    for (let i = 0; i < CS / 2; i++) {
      const x = x0 + i * 2 + 1;
      const gate = Math.abs(x - Math.round(x / GATES) * GATES);
      if (gate < GATE_HALF + 0.9) continue;
      const z = edge(x, RAIL_AT);
      if (mine(x, z)) props.put(tools.items(), 'rail', x, GY - 0.02, z, 1.008, RAIL_H + 0.02, 1, Math.atan2(-(edge(x + 1, 0) - edge(x - 1, 0)) / 2, 1), 1.1);
    }
    for (let n = Math.ceil((x0 - 4) / GATES); n * GATES < x0 + CS + 4; n++) {
      for (const side of [-1, 1]) {
        const x = n * GATES + side * (GATE_HALF + 0.35); const z = edge(x, RAIL_AT);
        if (mine(x, z)) {
          props.put(tools.items(), 'post', x, GY - 0.03, z, 1.0, 1.72, 1.0, 0, 0.9, { tint: [0.96, 0.96, 0.95] });
          tools.contact(x, z, 0.85, 0.85, 0);
          tools.solid(x, z, 0.42, 0.42, 1.7);
          // The leaf of the gate, folded back out of the way for so long that it has rusted there.
          props.put(tools.items(), 'rail', x + side * 0.12, GY + 0.06, z - 1.45, 1.0, 1.28, 1, Math.PI / 2 - side * 0.13, 1.2);
          tools.solid(x + side * 0.12, z - 1.45, 0.13, 1.0, 1.3);
        }
      }
      // One lamp each side of the path, not opposite each other. The first stands well behind the
      // gate: nearer, a car that came in crooked was caught between the two.
      for (const [deep, side] of [[12.5, -1], [26, 1]]) {
        const z = edge(n * GATES, deep); const x = pathX(n * GATES, deep) + side * 2.6;
        if (mine(x, z)) tools.lamp(x, z, Math.PI / 2, rng);
      }
      const z = edge(n * GATES, 17); const x = pathX(n * GATES, 17) + 2.6;
      if (mine(x, z)) { props.put(tools.items(), 'bench', x, GY, z, 1.05, 1.05, 1.05, -Math.PI / 2, 0.9); tools.contact(x, z, 0.6, 1.1, 0); tools.solid(x, z, 0.26, 0.61, 0.93); }
    }
    // Trees somebody planted: each has room to be a whole tree. Further in they stand closer.
    for (let row = 0; row < 3; row++) {
      const gap = [14, 15, 15][row];
      for (let n = Math.floor((x0 - 8) / gap); n * gap < x0 + CS + 8; n++) {
        const h = hash(n, row * 7 + r * 31); const h2 = hash(n + 77, row * 5 + r * 17);
        const deep = [8, 20, 31][row] + (h - 0.5) * 5;
        const x = (n + 0.5 + (row % 2) * 0.5) * gap + (h2 - 0.5) * gap * 0.34; const z = edge(x, deep);
        if (!mine(x, z) || Math.abs(x - pathX(x, deep)) < 4.2 || hash(n, row + 90) < 0.12) continue;
        tools.tree(x, z, 12 + h * 5, 0.62 + h2 * 0.20, rng);
      }
    }
  }

  /** The last rocks of the mountain, going under in the sand. */
  function lastRocks(x0, z0, rng) {
    for (let i = 0; i < 3; i++) {
      const x = x0 + (0.1 + 0.8 * rng()) * CS; const z = z0 + (0.1 + 0.8 * rng()) * CS;
      const d = roadD(x, z) - 2 * BIOME_BAND;
      const t = d - LAP * Math.round(d / LAP);
      const big = 0.75 + rng() * 1.0; const go = rng();
      if (t < -4 || t > 27 || go > 1 - t / 34 || shoreNear(x, z, big + 0.5, env())) continue;
      tools.stone(x, z, big, 0.55 + rng() * 0.55, rng);
    }
  }

  return { plan, allows, furnish, tall: tallAt };
}

const hash = (a, b) => {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

export const SEAM_PLACES = { BEACH, CITY, MOUNTAIN, FOREST };
