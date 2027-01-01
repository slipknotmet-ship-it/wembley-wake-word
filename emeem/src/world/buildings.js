import * as THREE from 'three';
import { pickTier } from '../engine/quality.js';
import { KINDS, raise } from './buildingStyles.js';
import { buildLooks, createSkin } from './buildingSkin.js';

/**
 * world/buildings.js - the houses of the city, and how to put one somewhere.
 *
 * FOR WHOEVER LAYS THE STREETS
 *
 *   const H = props.buildings;
 *   const p = H.plan(seed, { width: 13, floors: 6, kind: 'tenement' });
 *   H.put(items, x, z, yaw, p);                  // items: the chunk's own list
 *   for (const c of H.colliders(p, x, z, yaw)) pushCollider(bucket, c.x, c.z, c.hx, c.hz, c.top);
 *
 * plan() decides, put() places, and neither draws anything: a house becomes an item
 * in the chunk's list like a tree does, and props.fill() picks how finely to draw it.
 * Everything in the wish list is optional. Ask for a width and you get a house that
 * can be made exactly that wide without looking stretched (at most a tenth); ask for
 * a kind and the nearest width it has. What comes back:
 *
 *   kind, seed, row, cut     what it is; the same seed and wishes give the same house
 *   w, d, h, floors          metres across its front, metres deep, to the eaves, storeys
 *   doors                    [{ x, z, w, step }] in the house's own frame: step is how far
 *                            the door lies back from the front, w how wide the way in is
 *   over                     how far awnings, balconies and cornices hang over the pavement
 *   r                        how far it reaches from its middle
 *
 * The frame of a house: x along its front, z out of the front toward the street, the
 * middle of the GROUND it stands on at 0, 0. yaw 0 looks toward +z, which is at the
 * camera; yaw PI/2 toward +x, the front of a house on the left side of the street;
 * -PI/2 toward -x. Turn a house by quarter turns only: colliders are square to the world.
 * place(p, x, z, yaw, lx, lz) turns a point of the house into a point of the world.
 *
 * A whole side of a street at once: row(seed, length, wishes) returns plans that fill
 * `length` to the centimetre (from 12 m up; 6.3 to 8.1 m is a width no house has, and
 * leaves a gap), each with `at`, the middle of its front along the row.
 * Neighbours never share a kind, and no roofline runs on for more than one house.
 * For a row on the left of the street (fronts toward +x) going away from the camera:
 *   for (const p of H.row(seed, 48)) H.put(items, frontX - p.d / 2, z0 - p.at, Math.PI / 2, p);
 * It is the front that stands on the line, whatever the depth behind it.
 *
 * A chunk owns the houses whose middle lies in it, and nothing may be solid more than
 * about 4.9 m outside the chunk that owns it (world.js, queryAABB). colliders() returns
 * pieces no bigger than that; give each piece to the chunk its own middle is in.
 *
 * Leave at least five metres between blocks. The Protector does not plan his way.
 *
 * WHAT IT COSTS. Every kind is one shape per distance, drawn by instancing with one
 * material: three draws at most for a kind however many stand about. `near` has real
 * frames, sills, railings and lamps and throws shadows; `mid` has depth but draws its
 * frames on the glass; `far` is a box with windows that line up with the real ones to
 * the centimetre. detail (0..1) sets how fine and how far: 1 is a computer.
 */

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

const computer = () => typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;

/** One number for how much a house may cost. Picked once: shapes cannot change in mid-run without a hitch. */
export function cityDetail() {
  try { const d = new URLSearchParams(location.search).get('detail'); if (d !== null) return Math.max(0, Math.min(1, +d)); } catch { /* no address bar */ }
  const { level } = pickTier();
  if (level === 0) return 0;
  return level < 2 ? 0.3 : level < 3 ? 0.5 : computer() ? 1 : 0.6;
}

function geometry(M) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(M.P), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(M.N), 4, true));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(M.U), 2));
  g.setAttribute('aKind', new THREE.BufferAttribute(new Uint8Array(M.K), 4));
  g.setAttribute('aDirt', new THREE.BufferAttribute(new Uint8Array(M.D), 4, true));
  g.setAttribute('aWin', new THREE.BufferAttribute(new Uint8Array(M.W), 4));
  g.setIndex(new THREE.BufferAttribute(M.count > 65535 ? new Uint32Array(M.I) : new Uint16Array(M.I), 1));
  return g;
}

const hash = (a, b) => {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x7f4a7c15, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
};

/** How often each kind turns up when nobody asks for one. */
const SHARE = { tenement: 15, boulevard: 13, plaster: 12, warehouse: 9, deco: 8, slab: 7, office: 7, narrow: 8, cinema: 3, terrace: 10, infill: 9, workshop: 4 };
/** Where the ways in are: [middle of the door from the left corner of the front, width, set back]. */
const DOORS = {
  tenement: [[6.13, 1.45, 0.62], [4.1, 1.5, 1.0], [7.5, 1.5, 1.0]],
  boulevard: [[6.75, 1.8, 0.62], [1.05, 1.5, 1.0], [12.5, 1.5, 1.0]],
  plaster: [[1.3, 2.1, 4.5], [9.3, 1.5, 1.0]],
  warehouse: [[5.7, 1.15, 0.4]],
  deco: [[6.6, 1.9, 0.62]],
  slab: [[7.75, 1.7, 0.62]],
  office: [[9.0, 2.1, 1.4]],
  narrow: [[0.98, 1.15, 0.62]],
  cinema: [[8.0, 9.6, 1.6]],
  terrace: [[7.63, 1.15, 0.62]],
  infill: [[1.65, 1.6, 0.62], [8.3, 1.5, 1.0]],
  workshop: [[5.25, 1.1, 0.35]],
};

/** Where light falls out of it: middle from the left corner, width of the window. */
const GLOW = {
  tenement: [[2.45, 4.9], [9.8, 4.9]], boulevard: [[2.7, 5.4], [10.8, 5.4]], plaster: [[7.8, 5.2]], warehouse: [[5.7, 1.6]], deco: [[2.6, 5.0], [10.6, 5.0]],
  slab: [[7.75, 2.4]], office: [[4.5, 7.5], [13.5, 7.5]], narrow: [[3.9, 3.9]], cinema: [[5.2, 8.0], [10.8, 8.0]], terrace: [[7.63, 1.8]], infill: [[8.3, 9.9]], workshop: [[5.25, 1.6]],
};

/**
 * @param {{batch:Function, kinds:object, tex:object, night:object}} o  batch() and kinds are props.js's own
 */
export function createBuildings({ batch, kinds, tex, night }) {
  const detail = cityDetail();
  const looks = buildLooks();
  const skin = createSkin(tex, looks.texture, night);
  const names = Object.keys(KINDS);
  const list = [];
  names.forEach((name, i) => {
    const K = KINDS[name];
    const shape = (lod, o) => geometry(raise(name, lod, o).M);
    const mid = shape(1);
    const far = shape(2);
    const near = detail > 0 ? shape(0, { fine: detail > 0.4, hi: detail > 0.8 ? 99 : 4 }) : mid;
    const k = {
      near: batch(near, skin.material, 12, true),
      mid: detail > 0 ? batch(mid, skin.material, 24, false) : null,
      far: batch(far, skin.material, 48, false),
      max: 160,
      // Measured from the wall and not from the middle of the house, in `near`s of the tier.
      lod: detail > 0.8 ? 2.6 : detail > 0 ? 1.15 : 0.8,
      midLod: detail > 0.8 ? 5 : 2.6,
      name,
      K,
      W: K.bay * K.nb,
      D: K.dbay * K.ds,
      rows: looks.rows[name],
    };
    k.near.mesh.customDepthMaterial = skin.depth;
    // The names are counted by tests and looked for by the mirror.
    k.near.mesh.name = `bld${i} near`;
    if (k.mid) k.mid.mesh.name = `bld${i} mid`;
    k.far.mesh.name = `bld${i} far`;
    kinds[`bld${i}`] = k;
    list.push(k);
  });
  const byName = Object.fromEntries(list.map((k) => [k.name, k]));
  const STRETCH = 0.1;
  const _g = {};

  function plan(seed, { width = 0, floors = 0, kind = '', not = '', row = -1 } = {}) {
    let k = byName[kind];
    if (!k) {
      // Those that can be made this wide; if none can, whichever is nearest.
      const can = list.filter((q) => q.name !== not && (!width || Math.abs(width / q.W - 1) <= STRETCH) && (!floors || (floors >= q.K.min && floors <= q.K.n)));
      if (can.length) {
        let t = 0;
        for (const q of can) t += SHARE[q.name];
        t *= hash(seed, 11);
        k = can[can.length - 1];
        for (const q of can) { t -= SHARE[q.name]; if (t <= 0) { k = q; break; } }
      } else k = list.filter((q) => q.name !== not).sort((a, b) => Math.abs(a.W - width) - Math.abs(b.W - width))[0];
    }
    const { K } = k;
    const sx = width ? Math.max(1 - STRETCH, Math.min(1 + STRETCH, width / k.W)) : 1;
    const n = floors ? Math.max(K.min, Math.min(K.n, floors)) : K.min + Math.floor(hash(seed, 23) * (K.n - K.min + 0.999));
    const w = k.W * sx;
    return {
      kind: k.name, k, seed, sx, w, d: k.D,
      floors: n,
      cut: K.n - n,
      h: K.g + (n - 1) * K.f,
      row: k.rows[row >= 0 ? row % k.rows.length : Math.floor(hash(seed, 37) * k.rows.length * 0.9999)],
      die: hash(seed, 53),
      doors: DOORS[k.name].map(([s, dw, step]) => ({ x: (s - k.W / 2) * sx, z: k.D / 2, w: dw * sx, step })),
      over: 1.8,
      r: Math.hypot(w, k.D) / 2 + 1,
    };
  }

  /** Kinds to stand side by side so that, each stretched alike, they come out at `length`. */
  function line(seed, left, not, among, i, sum, length) {
    // Close enough to share the rest out. Of two near misses the one that stretches less.
    if (sum && Math.abs(length / sum - 1) <= STRETCH * 0.8 && left < 5) return [];
    if (i > 24) return null;
    const pool = among.filter((k) => k.name !== not && (sum + k.W) * (1 - STRETCH * 0.8) <= length);
    while (pool.length) {
      let t = 0;
      for (const k of pool) t += SHARE[k.name];
      t *= hash(seed, i * 31 + pool.length);
      let n = pool.length - 1;
      for (let j = 0; j < pool.length; j++) { t -= SHARE[pool[j].name]; if (t <= 0) { n = j; break; } }
      const [k] = pool.splice(n, 1);
      const rest = line(seed, left - k.W, k.name, among, i + 1, sum + k.W, length);
      if (rest) return [k, ...rest];
    }
    return null;
  }

  function row(seed, length, o = {}) {
    const among = o.kinds ? list.filter((k) => o.kinds.includes(k.name)) : list;
    // No set of houses comes out at seven metres. Then as many as fit, and a gap.
    let ks = line(seed, length, '', among, 0, 0, length);
    if (!ks) { const k = among.filter((q) => q.W * (1 - STRETCH) <= length).sort((a, b) => b.W - a.W)[0]; ks = k ? [k] : []; }
    let sum = 0;
    for (const k of ks) sum += k.W;
    const f = sum ? Math.max(1 - STRETCH, Math.min(1 + STRETCH, length / sum)) : 1;
    let at = 0;
    return ks.map((k, i) => {
      const p = plan(Math.floor(hash(seed, i * 7 + 3) * 1e9), { ...o, kind: k.name, width: k.W * f });
      p.at = at + p.w / 2;
      at += p.w;
      return p;
    });
  }

  function put(items, x, z, yaw, p, y = 0) {
    _q.setFromAxisAngle(UP, yaw);
    _m.compose(_p.set(x, y - 0.02, z), _q, _s.set(p.sx, 1, 1));
    items.push({ k: p.k, m: new Float32Array(_m.elements), x, z, r: p.r, c: [p.row, p.die, p.cut] });
    // After dark the shops light the pavement in front of them (`pool` is props.js's own).
    if (kinds.pool) {
      for (const [s, w] of GLOW[p.kind]) {
        place(p, x, z, yaw, (s - p.k.W / 2) * p.sx, p.d / 2 + 0.9, _g);
        _m.compose(_p.set(_g.x, y + 0.045, _g.z), _q, _s.set(w * 0.72, 1, 2.9));
        items.push({ k: kinds.pool, m: new Float32Array(_m.elements), x: _g.x, z: _g.z, r: w, c: null });
      }
    }
  }

  function place(p, x, z, yaw, lx, lz, out = {}) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    out.x = x + lx * c + lz * s;
    out.z = z - lx * s + lz * c;
    return out;
  }

  /** What is solid about it: boxes square to the world, none wider than 9.8 m. */
  function colliders(p, x, z, yaw) {
    const turned = Math.abs(Math.sin(yaw)) > 0.5;
    const w = turned ? p.d : p.w;
    const d = turned ? p.w : p.d;
    const nx = Math.ceil(w / 9.8);
    const nz = Math.ceil(d / 9.8);
    const out = [];
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) out.push({ x: x + w * ((i + 0.5) / nx - 0.5), z: z + d * ((j + 0.5) / nz - 0.5), hx: w / nx / 2, hz: d / nz / 2, top: p.h });
    return out;
  }

  return { plan, row, put, place, colliders, detail, kinds: names, material: skin.material };
}
