import * as THREE from 'three';
import {
  fuse, loft, paint, put, turned, createSurface, createBillboards, grainTexture, track, warmUp, GLOW, PUFF, PUFF2, SPARK,
} from './propkit.js';
import { patchOf } from '../engine/atmosphere.js';
import { TIERS } from '../engine/quality.js';

/**
 * EMEEM - what a car looks like.
 *
 * A small open two-seater of no particular make, built from curves: every
 * station down its length asks the same handful of functions how wide it is, how
 * high the bonnet stands and where the sill runs, and the skin, the lamps, the
 * bumpers and the grille are all laid on the answer. Nothing is placed by eye on
 * a surface that might move.
 *
 * Every car in sight is the same few instanced draws: paint, trim, glass, lenses,
 * steering wheels, road wheels, and one cheap all-in-one for the far ones. What
 * differs from car to car - colour, dents, lamps - rides along per instance.
 *
 * SHUT LINES ARE DRAWN, NOT MODELLED. A panel gap is four millimetres wide, a
 * pixel or less in play and a crisp line up close; as geometry it would cost
 * thousands of triangles to shimmer. The paint shader knows where the doors, the
 * bonnet and the boot lid end and draws the gap at the width the eye needs.
 *
 * Car space: x right, y up, forward is -Z, metres, ground at y = 0.
 */

const TAU = Math.PI * 2;
const HL = 1.95;                    // half the length
const W0 = 0.81;                    // half the width at the arches
export const WHEEL_R = 0.315;
const WHEEL_X = 0.695;
const AXLE_F = -1.22;
const AXLE_R = 1.20;
const ARCH = 0.347;

/** Where the driver sits: the origin of the hand, in car space. */
export const SEAT = { x: -0.335, y: 0.27, z: 0.44 };
/** The middle of the steering wheel, how far it leans back, and its radius. */
export const HELM_TURN = 1.35;      // radians of steering wheel, lock from the middle
export const HELM = { x: -0.335, y: 0.765, z: -0.03, rake: 0.42, r: 0.185 };

/** Clean, bright, and none of them the colour of a wreck under a tarpaulin. */
const PAINTS = [
  { hex: 0xa80b0c, metal: 0.0 },    // signal red
  { hex: 0x0c4fa8, metal: 0.35 },   // metallic blue
  { hex: 0xe09a00, metal: 0.0 },    // sunflower
  { hex: 0x0a745e, metal: 0.35 },   // sea green
];

/* ------------------------------------------------------------------ curves */

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** A smooth line through [z, value] pairs. */
function through(pts) {
  return (z) => {
    if (z <= pts[0][0]) return pts[0][1];
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
      if (z > x2) continue;
      const [x0, y0] = pts[Math.max(0, i - 1)], [x3, y3] = pts[Math.min(pts.length - 1, i + 2)];
      const h = x2 - x1, t = (z - x1) / h;
      const m1 = i === 0 ? (y2 - y1) / h : (y2 - y0) / (x2 - x0);
      const m2 = i === pts.length - 2 ? (y2 - y1) / h : (y3 - y1) / (x3 - x1);
      const t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * y1 + (t3 - 2 * t2 + t) * h * m1 + (3 * t2 - 2 * t3) * y2 + (t3 - t2) * h * m2;
    }
    return pts[pts.length - 1][1];
  };
}

/** Half width at the widest, seen from above: a blunt nose and a fuller tail. */
function wide(z) {
  const u = clamp(z / HL, -1, 1);
  const a = Math.abs(u);
  return u < 0 ? W0 * Math.pow(1 - Math.pow(a, 5.2), 1 / 2.5) : W0 * Math.pow(1 - Math.pow(a, 7.5), 1 / 2.9);
}
/** Height of the skin down the middle. */
const spine = through([
  [-1.95, 0.455], [-1.935, 0.500], [-1.90, 0.542], [-1.82, 0.590], [-1.62, 0.648], [-1.20, 0.712], [-0.75, 0.768], [-0.40, 0.802],
  [0.00, 0.80], [0.90, 0.806], [1.15, 0.812], [1.50, 0.790], [1.78, 0.752], [1.90, 0.712], [1.935, 0.668], [1.95, 0.61],
]);
/** Height of the shoulder, where the top turns over into the side. */
const shoulder = through([
  [-1.95, 0.430], [-1.90, 0.505], [-1.75, 0.590], [-1.50, 0.665], [-1.22, 0.708], [-0.85, 0.700], [-0.40, 0.682], [0.20, 0.672],
  [0.70, 0.702], [1.20, 0.758], [1.55, 0.742], [1.80, 0.690], [1.90, 0.640], [1.95, 0.575],
]);
/** Height of the bottom edge, not counting the wheel arches. */
const hem = through([
  [-1.95, 0.300], [-1.93, 0.262], [-1.88, 0.228], [-1.75, 0.200], [-1.50, 0.190], [1.45, 0.190], [1.75, 0.215], [1.88, 0.252], [1.93, 0.285], [1.95, 0.32],
]);
function sill(z) {
  let y = hem(z);
  for (const a of [AXLE_F, AXLE_R]) {
    const d = z - a;
    if (Math.abs(d) < ARCH) y = Math.max(y, WHEEL_R + 0.004 + Math.sqrt(ARCH * ARCH - d * d));
  }
  return y;
}

/** The cockpit: half width of the hole in the top at z, 0 outside it. */
const HOLE_A = -0.40, HOLE_B = 0.93, HOLE_X = 0.635;
function hole(z) {
  const u = (z - (HOLE_A + HOLE_B) / 2) / ((HOLE_B - HOLE_A) / 2);
  if (Math.abs(u) >= 1) return 0;
  // Square at the front, where the screen crosses it; rounder behind the seats.
  const p = u < 0 ? 16 : 6;
  return HOLE_X * Math.pow(1 - Math.pow(Math.abs(u), p), 1 / (u < 0 ? 6 : 2.6));
}

/** How far the shoulder edge stands in from the widest point. */
const inset = (w) => 0.062 * Math.min(1, w / 0.4);
/** Height of the top at a distance x from the middle. */
function topAt(x, z) {
  const xs = Math.max(1e-4, wide(z) - inset(wide(z)));
  const k = Math.min(1, Math.abs(x) / xs);
  const c = spine(z), s = shoulder(z);
  // The wings stand up over the wheels and leave a valley beside the bonnet.
  const wing = 0.040 * Math.exp(-(((z - AXLE_F) / 0.52) ** 2)) + 0.034 * Math.exp(-(((z - AXLE_R) / 0.46) ** 2));
  return c + (s - c) * Math.pow(k, 2.3) + wing * Math.exp(-(((k - 0.80) / 0.17) ** 2));
}
/** The side, from the shoulder (t = 1) to the bottom edge (t = 0): inset at t. */
const SIDE = [
  [1.00, 0.062], [0.965, 0.034], [0.90, 0.014], [0.78, 0.003], [0.64, 0.000], [0.555, 0.004], [0.50, 0.016],
  [0.34, 0.017], [0.17, 0.022], [0.06, 0.034], [0.00, 0.058],
];
const sideIn = through(SIDE.slice().reverse());

/** Half width of the body at height y: what the lamps and bumpers are laid on. */
function widthAt(z, y) {
  const w = wide(z), s = shoulder(z), b = hem(z);
  if (y <= b) return 0;
  if (y <= s) return Math.max(0, w - sideIn((y - b) / (s - b)) * Math.min(1, w / 0.4));
  const c = spine(z);
  return y >= c ? 0 : (w - inset(w)) * Math.pow((c - y) / Math.max(1e-4, c - s), 1 / 2.3);
}
/** Where the skin of the nose (end -1) or the tail (1) is at (x, y). */
function endAt(x, y, end) {
  let lo = 0.9, hi = HL;
  for (let i = 0; i < 26; i++) {
    const m = (lo + hi) / 2;
    if (widthAt(m * end, y) >= Math.abs(x)) lo = m; else hi = m;
  }
  return lo * end;
}

/* --------------------------------------------------------------- the shell */

/** Stations down the length: crowded where something turns. */
function stations(fine) {
  const out = [];
  const add = (...z) => out.push(...z);
  const ends = fine ? [0, 0.002, 0.009, 0.024, 0.052, 0.10, 0.19] : [0, 0.006, 0.03, 0.09, 0.2];
  for (const e of ends) add(-HL + e, HL - e);
  const n = fine ? 8 : 4;
  for (const a of [AXLE_F, AXLE_R]) {
    for (let i = 0; i <= n; i++) add(a - Math.cos((i / n) * Math.PI) * (ARCH - 1e-4));
    add(a - ARCH - 1e-4, a + ARCH + 1e-4);
  }
  const lid = fine ? [0, 0.012, 0.045, 0.11] : [0, 0.03];
  for (const e of lid) { add(HOLE_A + e + 1e-4, HOLE_B - e * 1.8 - 1e-4); }
  add(HOLE_A - 1e-4, HOLE_B + 1e-4);
  if (fine) add(-0.62, -0.15, 0.12, 0.42, 0.66);
  else add(-0.6, 0.3);
  out.sort((a, b) => a - b);
  return out.filter((z, i) => i === 0 || z - out[i - 1] > 5e-5);
}

/** One smooth sheet from sill to sill over the top, with the cockpit left out. */
function shell(fine) {
  const Z = stations(fine);
  const tops = fine ? [0, 0.30, 0.58, 0.80, 0.93] : [0, 0.5, 0.85];
  const sides = fine ? [1, 0.955, 0.86, 0.70, 0.555, 0.47, 0.12, 0] : [1, 0.78, 0.5, 0];
  const pos = [];
  const idx = [];
  const row = tops.length + sides.length;
  const half = (z) => {
    const w = wide(z), xs = w - inset(w), x0 = Math.min(hole(z), xs * 0.93);
    const pts = [];
    for (const t of tops) { const x = x0 + (xs - x0) * t; pts.push([x, topAt(x, z)]); }
    const s = topAt(xs, z), b = sill(z);
    const scale = Math.min(1, w / 0.4);
    // Over a wheel the side is only what is left above the arch, so its curve is
    // read by height above the REAL bottom edge, or the arch would pinch it in.
    const b0 = hem(z);
    for (const t of sides) {
      const y = b + (s - b) * t;
      pts.push([w - sideIn(clamp((y - b0) / (s - b0), 0, 1)) * scale, y]);
    }
    return pts;
  };
  for (const z of Z) for (const p of half(z)) pos.push(p[0], p[1], z);
  const n = Z.length;
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < row - 1; j++) {
      const a = i * row + j, b = a + 1, c = a + row, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  // The other half is the same one seen in a mirror, wound the other way.
  const m = pos.length / 3;
  const all = pos.slice();
  for (let i = 0; i < m; i++) all.push(-pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
  const tri = idx.slice();
  for (let i = 0; i < idx.length; i += 3) tri.push(idx[i] + m, idx[i + 2] + m, idx[i + 1] + m);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(all, 3));
  g.setIndex(tri);
  return skinNormals(weldSmooth(g));
}

/**
 * Which way the shell faces, asked of the curves and not of the triangles. Round
 * a wheel arch the triangles are long and thin, normals averaged from them lean
 * all ways, and gloss paint shows every one of them as a crease in the wing.
 */
function skinNormals(g) {
  const p = g.attributes.position, n = g.attributes.normal;
  const H = 0.005;
  const inside = (z) => clamp(z, 1e-4 - HL, HL - 1e-4);
  const over = (x, z) => topAt(Math.max(0, x), inside(z));
  const beside = (y, z) => {
    const q = inside(z), w = wide(q), b = hem(q), s = topAt(w - inset(w), q);
    return w - sideIn(clamp((y - b) / (s - b), 0, 1)) * Math.min(1, w / 0.4);
  };
  const top = new THREE.Vector3(), side = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const x = Math.abs(p.getX(i)), y = p.getY(i), z = p.getZ(i), sign = p.getX(i) < 0 ? -1 : 1;
    const w = wide(z), edge = w - inset(w);
    if (w < 0.02) { n.setXYZ(i, 0, 0, Math.sign(z)); continue; }
    top.set((over(x - H, z) - over(x + H, z)) * sign, 2 * H, over(x, z - H) - over(x, z + H)).normalize();
    side.set(2 * H * sign, beside(y - H, z) - beside(y + H, z), beside(y, z - H) - beside(y, z + H)).normalize();
    if (x < edge - 1e-4) side.copy(top);
    else if (x < edge + 1e-4) side.add(top).normalize();
    n.setXYZ(i, side.x, side.y, side.z);
  }
  return g;
}

/** Welds a sheet whose halves only touch, so the light runs across the join. */
function weldSmooth(g) {
  const p = g.attributes.position, ix = g.index.array;
  const map = new Map();
  const pos = [];
  const to = [];
  for (let i = 0; i < p.count; i++) {
    const k = `${Math.round(p.getX(i) * 4e3)},${Math.round(p.getY(i) * 4e3)},${Math.round(p.getZ(i) * 2e4)}`;
    let at = map.get(k);
    if (at === undefined) { at = pos.length / 3; map.set(k, at); pos.push(p.getX(i), p.getY(i), p.getZ(i)); }
    to.push(at);
  }
  const tri = [];
  for (let i = 0; i < ix.length; i += 3) {
    const a = to[ix[i]], b = to[ix[i + 1]], c = to[ix[i + 2]];
    if (a !== b && b !== c && c !== a) tri.push(a, b, c);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setIndex(tri);
  out.computeVertexNormals();
  return out;
}

/* ------------------------------------------------------------------- parts */

/** A tube along points, `n` sides. `flat` squashes it in y. */
function pipe(pts, r, n = 6, closed = false) {
  const P = pts.map((p) => new THREE.Vector3(...p));
  const N = P.length;
  const rings = [];
  const up = new THREE.Vector3(0, 1, 0), t = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  let last = null;
  for (let i = 0; i < N; i++) {
    const p0 = P[closed ? (i - 1 + N) % N : Math.max(0, i - 1)], p1 = P[closed ? (i + 1) % N : Math.min(N - 1, i + 1)];
    t.copy(p1).sub(p0).normalize();
    a.copy(last || (Math.abs(t.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : up));
    a.addScaledVector(t, -a.dot(t)).normalize();
    last = a.clone();
    b.crossVectors(t, a);
    const ring = [];
    for (let k = 0; k < n; k++) {
      const c = Math.cos((k / n) * TAU) * r, s = Math.sin((k / n) * TAU) * r;
      ring.push([P[i].x + a.x * c + b.x * s, P[i].y + a.y * c + b.y * s, P[i].z + a.z * c + b.z * s]);
    }
    rings.push(ring);
  }
  if (closed) rings.push(rings[0]);
  return loft(rings, !closed, !closed);
}

/** A cushion: a box whose corners have been sat on. */
function cushion(w, h, d, nx, ny, nz, power = 4, swell) {
  const g = new THREE.BoxGeometry(2, 2, 2, nx, ny, nz);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const l = Math.pow(Math.abs(x) ** power + Math.abs(y) ** power + Math.abs(z) ** power, 1 / power);
    x /= l; y /= l; z /= l;
    const k = swell ? swell(x, y, z) : 0;
    p.setXYZ(i, x * w * 0.5, y * h * 0.5 + (h > d ? 0 : k), z * d * 0.5 + (h > d ? -k : 0));
  }
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  return weldSmooth(g);
}

/** Turns a closed shape right side out if its rings went round the other way. */
function solid(g) {
  const p = g.attributes.position, ix = g.index.array;
  let vol = 0;
  for (let i = 0; i < ix.length; i += 3) {
    const a = ix[i], b = ix[i + 1], c = ix[i + 2];
    vol += p.getX(a) * (p.getY(b) * p.getZ(c) - p.getZ(b) * p.getY(c))
      + p.getY(a) * (p.getZ(b) * p.getX(c) - p.getX(b) * p.getZ(c))
      + p.getZ(a) * (p.getX(b) * p.getY(c) - p.getY(b) * p.getX(c));
  }
  if (vol < 0) {
    for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; }
    g.computeVertexNormals();
  }
  return g;
}

const box = (w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => put(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);

const LEATHER = 0x6b3719, LEATHER_DK = 0x4e2612, BLACK = 0x0c0c0e, CARPET = 0x17120f, CHROME = 0xe4e8ec, RUBBER = 0x29292b;
const chrome = (g) => paint(g, CHROME, 0.10, 1);

/** Everything that is not paint, glass or a lamp. */
function trimParts(fine) {
  const parts = [];
  const seg = fine ? 1 : 0;

  // ---- the tub: the lining from the edge of the cockpit down to the floor
  {
    const Z = stations(fine).filter((z) => hole(z) > 0.02);
    // Both ends come to the middle, or you could see out through the bulkhead.
    Z.unshift(Z[0] - 1e-3);
    Z.push(Z[Z.length - 1] + 1e-3);
    const pos = [], idx = [];
    const rows = 3;
    const floorY = 0.235;
    for (let i = 0; i < Z.length; i++) {
      const z = Z[i];
      const x0 = i === 0 || i === Z.length - 1 ? 0 : hole(z), y0 = topAt(x0, z);
      for (let j = 0; j < rows; j++) {
        const t = j / (rows - 1);
        const x = x0 * (1 - 0.02 * t) + 0.012 * Math.sin(t * Math.PI);
        pos.push(x, y0 + (floorY - y0) * t, z);
      }
      pos.push(0, floorY, z);
    }
    const row = rows + 1;
    for (let i = 0; i < Z.length - 1; i++) {
      for (let j = 0; j < row - 1; j++) {
        const a = i * row + j, b = a + 1, c = a + row, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    }
    const m = pos.length / 3, all = pos.slice(), tri = idx.slice();
    for (let i = 0; i < m; i++) all.push(-pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    for (let i = 0; i < idx.length; i += 3) tri.push(idx[i] + m, idx[i + 2] + m, idx[i + 1] + m);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(all, 3));
    g.setIndex(tri);
    parts.push(paint(weldSmooth(g), LEATHER, 0.62, 0, (x, y, z, nx, ny, nz, o) => {
      // Carpet on the floor and the lowest hand's breadth of the doors.
      if (y < 0.36) { o.r = 0.0085; o.g = 0.0062; o.b = 0.005; o.rough = 0.95; }
      const k = 0.42 + 0.58 * smooth(0.22, 0.70, y);
      o.r *= k; o.g *= k; o.b *= k;
    }));
  }

  // ---- the padded roll round the cockpit
  {
    const edge = [];
    const Z = stations(fine).filter((z) => hole(z) > 0);
    const step = fine ? 1 : 3;
    for (let i = 0; i < Z.length; i += step) edge.push([hole(Z[i]), topAt(hole(Z[i]), Z[i]) + 0.004, Z[i]]);
    for (let i = Z.length - 1; i >= 0; i -= step) edge.push([-hole(Z[i]), topAt(hole(Z[i]), Z[i]) + 0.004, Z[i]]);
    parts.push(paint(pipe(edge, 0.018, 4, true), BLACK, 0.55, 0));
  }

  // ---- seats: pleated in the middle, bolstered at the sides
  for (const side of [-1, 1]) {
    const x = side * 0.335;
    const pleat = (u) => (Math.abs(u) < 0.62 ? 0.012 * Math.abs(Math.sin(u * 7.854)) : 0.030 * smooth(0.55, 0.86, Math.abs(u)));
    const seat = cushion(0.50, 0.15, 0.50, fine ? 10 : 2, 1, fine ? 3 : 2, 4.5, (a, b) => (b > 0.4 ? pleat(a) : 0));
    parts.push(paint(put(seat, x, 0.335, 0.33, 0.07), LEATHER, 0.46, 0, (px, py, pz, nx, ny, nz, o) => {
      const u = (px - x) / 0.25;
      const k = Math.abs(u) < 0.62 ? 0.62 + 0.50 * Math.abs(Math.sin(u * 7.854)) : 1.12;
      o.r *= k; o.g *= k; o.b *= k;
    }));
    const back = cushion(0.48, 0.54, 0.14, fine ? 10 : 2, fine ? 4 : 2, 1, 4.2, (a, b, c) => (c < -0.4 ? pleat(a) : 0));
    parts.push(paint(put(back, x, 0.63, 0.655, 0.23), LEATHER, 0.46, 0, (px, py, pz, nx, ny, nz, o) => {
      const u = (px - x) / 0.24;
      const k = Math.abs(u) < 0.62 && nz < 0.3 ? 0.62 + 0.50 * Math.abs(Math.sin(u * 7.854)) : 1.10;
      o.r *= k; o.g *= k; o.b *= k;
    }));
    // A hoop behind each head, in chrome.
    const hoop = [], bends = fine ? 8 : 4;
    for (let i = 0; i <= bends; i++) {
      const a = Math.PI * (i / bends);
      hoop.push([x - Math.cos(a) * 0.165, 0.80 + Math.pow(Math.sin(a), 0.62) * 0.215, 0.905 - Math.sin(a) * 0.035]);
    }
    parts.push(chrome(pipe(hoop, 0.017, fine ? 5 : 3)));
  }

  // ---- windscreen frame: down one side, across the top, down the other
  {
    const pts = [];
    const n = fine ? 7 : 3;
    for (let i = 0; i <= 3; i++) { const t = i / 3; pts.push(screenAt(-1, t)); }
    for (let i = 1; i < n; i++) pts.push(screenAt(-1 + (2 * i) / n, 1));
    for (let i = 3; i >= 0; i--) { const t = i / 3; pts.push(screenAt(1, t)); }
    parts.push(chrome(pipe(pts, 0.016, fine ? 6 : 4)));
    if (fine) {
      const foot = [];
      for (let i = 0; i <= 6; i++) { const p = screenAt(-1 + i / 3, 0); foot.push([p[0], p[1] - 0.004, p[2]]); }
      parts.push(paint(pipe(foot, 0.017, 4), BLACK, 0.6, 0));
    }
  }

  // ---- dashboard
  {
    // Its top edge follows the body, which falls away toward the doors. Level,
    // the two ends of it stood up through the bonnet like a pair of boxes.
    const X = 0.600;
    const ring = (x) => {
      const t = topAt(x, -0.33);
      return [
        [x, topAt(x, -0.41) - 0.006, -0.41], [x, t + 0.014, -0.33], [x, t + 0.006, -0.258], [x, t - 0.030, -0.250],
        [x, 0.655, -0.232], [x, 0.60, -0.262], [x, 0.58, -0.40],
      ];
    };
    const rings = [];
    const n = fine ? 8 : 2;
    for (let i = 0; i < n; i++) {
      const x = -X + (2 * X * i) / (n - 1);
      // A cowl over the dials.
      const c = Math.exp(-(((x - HELM.x) / 0.19) ** 4)) * (fine ? 1 : 0);
      rings.push(ring(x).map((p, j) => (j === 1 || j === 2 ? [p[0], p[1] + c * 0.030, p[2] + (j === 2 ? c * 0.040 : 0)] : j === 3 ? [p[0], p[1] + c * 0.012, p[2]] : p)));
    }
    parts.push(paint(solid(loft(rings, true, true)), 0x141416, 0.72, 0));
    if (fine) {
      // Two dials behind the wheel and two small ones in the middle: a black
      // face, a scale that stops short at the bottom, and a needle.
      for (const [x, y, r, at] of [[HELM.x - 0.085, 0.712, 0.054, 2.5], [HELM.x + 0.085, 0.712, 0.054, 3.9], [0.03, 0.702, 0.038, 2.2], [0.14, 0.702, 0.038, 0.9]]) {
        const face = (g, lift) => put(g, x, y, -0.2380 + lift, -0.155);
        parts.push(paint(face(new THREE.CircleGeometry(r, 12), 0), 0x08090a, 0.30, 0));
        parts.push(paint(face(new THREE.RingGeometry(r * 0.66, r * 0.84, 20, 1, -0.7, 4.54), 0.0012), 0xe9e4d4, 0.5, 0, (px, py, pz, nx, ny, nz, o) => {
          // Lit and dark by turns round the ring, which reads as the marks.
          const k = Math.round(((Math.atan2(py - y, px - x) + 0.7 + TAU) % TAU) / (4.54 / 20));
          if (k % 2) o.r = o.g = o.b = 0.004;
        }));
        const s = Math.sin(at), c = Math.cos(at), tip = new THREE.BufferGeometry();
        tip.setAttribute('position', new THREE.Float32BufferAttribute([c * r * 0.80, s * r * 0.80, 0, -s * r * 0.07 - c * r * 0.2, c * r * 0.07 - s * r * 0.2, 0, s * r * 0.07 - c * r * 0.2, -c * r * 0.07 - s * r * 0.2, 0], 3));
        tip.setIndex([0, 1, 2]);
        tip.computeVertexNormals();
        parts.push(paint(face(tip, 0.0022), 0xff5a1e, 0.5, 0));
        parts.push(chrome(face(new THREE.RingGeometry(r * 0.94, r * 1.13, 14), 0.0016)));
      }
      // Column, gear lever, handbrake.
      parts.push(paint(pipe([[HELM.x, 0.67, -0.30], [HELM.x, HELM.y - 0.012, HELM.z - 0.028]], 0.026, 7), BLACK, 0.5, 0));
      parts.push(paint(cushion(0.17, 0.16, 0.86, 2, 2, 3, 5), LEATHER_DK, 0.6, 0));
      put(parts[parts.length - 1], 0, 0.30, 0.18);
      parts.push(chrome(pipe([[0.0, 0.36, -0.02], [0.012, 0.50, 0.02]], 0.0085, 5)));
      parts.push(paint(put(new THREE.SphereGeometry(0.026, 7, 5), 0.013, 0.515, 0.024), BLACK, 0.25, 0));
      parts.push(chrome(pipe([[0.05, 0.37, 0.34], [0.05, 0.43, 0.16]], 0.011, 5)));
    }
  }

  // ---- under the skin: a floor pan and the dark inside the arches
  parts.push(paint(box(1.18, 0.05, 2.9, 0, 0.215, 0), 0x09090a, 0.9, 0));
  for (const z of [AXLE_F, AXLE_R]) for (const s of [-1, 1]) parts.push(paint(well(z, s, fine ? 8 : 5), 0x060607, 0.95, 0));
  if (!fine) { parts.push(...brightwork()); return parts; }

  // ---- chrome: bumpers laid along the nose and the tail
  for (const end of [-1, 1]) {
    const y = end < 0 ? 0.365 : 0.405;
    const bar = [];
    for (let i = 0; i <= 12; i++) {
      const x = -0.735 * Math.cos((Math.PI * i) / 12);
      bar.push([x, y, endAt(x, y, end) + end * 0.045]);
    }
    parts.push(chrome(squash(pipe(bar, 0.030, 5), y, 1.25)));
    for (const s of [-1, 1]) {
      const z = endAt(s * 0.36, y, end);
      parts.push(chrome(put(cushion(0.045, 0.155, 0.06, 2, 2, 2, 3), s * 0.36, y + 0.005, z + end * 0.060)));
    }
  }

  // ---- the mouth: a dark oval with bars, following the curve of the nose
  {
    const cy = 0.475, rx = 0.30, ry = 0.060;
    const pos = [], idx = [];
    const rows = 3, cols = 9;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      const v = -1 + (2 * j) / rows, u = -1 + (2 * i) / cols;
      const x = u * rx * Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(v), 3) * 0.45)), y = cy - 0.045 + v * ry;
      pos.push(x, y, endAt(x, y, -1) - 0.0035);
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    parts.push(paint(g, 0x040405, 0.7, 0));
    const lip = [];
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * TAU;
      const x = Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), 0.7) * rx, y = cy - 0.045 + Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), 0.8) * ry;
      lip.push([x, y, endAt(x, y, -1) - 0.008]);
    }
    parts.push(chrome(pipe(lip, 0.0100, 3, true)));
    for (let j = 1; j < 4; j++) {
      const y = cy - 0.045 - ry + (2 * ry * j) / 4;
      const bar = [];
      for (let i = 0; i <= 6; i++) { const x = -0.285 + (0.57 * i) / 6; bar.push([x, y, endAt(x, y, -1) - 0.008]); }
      parts.push(chrome(pipe(bar, 0.0048, 3)));
    }
  }

  // ---- lamp bodies: a chrome rim, and a dish behind the glass
  for (const l of LAMPS) {
    const r = l.r;
    if (l.kind === 'head') {
      parts.push(paint(aim(turned([[r, 0.0], [r * 0.80, -0.022], [r * 0.10, -0.050]], 16), l), 0xf2f4f6, 0.16, 1));
      parts.push(chrome(aim(turned([[r + 0.022, -0.014], [r + 0.012, 0.010], [r - 0.004, -0.001]], 18), l)));
    } else {
      parts.push(chrome(aim(turned([[r + 0.012, -0.016], [r + 0.008, 0.005], [r - 0.002, 0.004]], l.id === 1 ? 12 : 8), l)));
    }
  }

  // ---- mirrors, handles, filler cap, exhausts
  for (const s of [-1, 1]) {
    const x = s * (wide(-0.24) + 0.045);
    parts.push(chrome(pipe([[s * (wide(-0.24) - 0.06), shoulder(-0.24) + 0.01, -0.25], [x, 0.775, -0.245]], 0.009, 5)));
    const pod = new THREE.SphereGeometry(1, 9, 5);
    pod.scale(0.062, 0.048, 0.042);
    parts.push(chrome(put(pod, x + s * 0.018, 0.798, -0.25)));
    parts.push(paint(put(new THREE.CircleGeometry(1, 10).scale(0.052, 0.039, 1), x + s * 0.018, 0.798, -0.2125), 0xdfe8f0, 0.03, 1));
    const h = wide(0.50) - 0.001;
    parts.push(chrome(pipe([[s * (h - 0.006), 0.615, 0.40], [s * (h + 0.020), 0.618, 0.425], [s * (h + 0.020), 0.622, 0.525], [s * (h - 0.006), 0.625, 0.55]], 0.0085, 4)));
    // A bright strip along the sill, under the doors.
    const strip = [];
    for (let i = 0; i <= 4; i++) { const z = -0.80 + (1.58 * i) / 4; strip.push([s * (wide(z) - 0.028), 0.226, z]); }
    parts.push(chrome(pipe(strip, 0.0105, 4)));
    const ex = pipe([[s * 0.44, 0.205, 1.55], [s * 0.44, 0.205, 1.945]], 0.030, 7);
    parts.push(chrome(ex));
    parts.push(paint(put(new THREE.CircleGeometry(0.023, 9), s * 0.44, 0.205, 1.9465), 0x020202, 1, 0));
  }
  parts.push(chrome(put(turned([[0.043, -0.004], [0.036, 0.013], [0.0001, 0.016]], 9), 0.60, topAt(0.60, 1.02) + 0.002, 1.02, 0, 0, -0.20)));

  // ---- a mirror hung from the top of the screen
  {
    const t = screenAt(0, 0.93);
    parts.push(paint(put(cushion(0.21, 0.062, 0.026, 2, 1, 1, 6), t[0], t[1] - 0.012, t[2] + 0.052, 0.12), BLACK, 0.4, 0));
    parts.push(paint(put(new THREE.PlaneGeometry(0.185, 0.044), t[0], t[1] - 0.010, t[2] + 0.0665, -0.02), 0xdfe8f0, 0.03, 1));
  }
  return parts;
}

/**
 * The dark inside one wheel arch: a tunnel from the skin inwards and a wall at
 * the end of it. It is cut to the curve of the body, which draws in toward the
 * nose and the tail; a straight tunnel comes out through the wing there.
 */
function well(z0, side, n) {
  const pos = [], idx = [];
  const r = ARCH + 0.004, x1 = 0.43, y0 = WHEEL_R + 0.004;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI, z = z0 - Math.cos(a) * r, y = y0 + Math.sin(a) * r;
    pos.push(side * (widthAt(z, Math.min(y, shoulder(z) - 0.03)) - 0.006), y, z, side * x1, y, z, side * x1, y, z);
  }
  const mid = pos.length / 3;
  pos.push(side * x1, y0, z0);
  for (let i = 0; i < n; i++) {
    const a = i * 3, t = [a, a + 1, a + 3, a + 1, a + 4, a + 3, mid, a + 5, a + 2];
    for (let k = 0; k < 9; k += 3) { if (side < 0) idx.push(t[k], t[k + 1], t[k + 2]); else idx.push(t[k], t[k + 2], t[k + 1]); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** What is left of the bumpers and the lamps at the far end of the street. */
function brightwork() {
  const parts = [];
  for (const end of [-1, 1]) {
    const y = end < 0 ? 0.365 : 0.405, bar = [];
    for (let i = 0; i <= 4; i++) { const x = -0.735 * Math.cos((Math.PI * i) / 4); bar.push([x, y, endAt(x, y, end) + end * 0.045]); }
    parts.push(chrome(pipe(bar, 0.034, 3)));
  }
  for (const l of LAMPS) {
    if (l.id === 3) continue;
    parts.push(paint(aim(new THREE.CircleGeometry(l.r + 0.012, 6).rotateX(-Math.PI / 2).translate(0, 0.006, 0), l), l.hex, 0.2, 0));
  }
  return parts;
}

/** Stretches a bar in height about its own middle. */
function squash(g, y, k) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, y + (p.getY(i) - y) * k);
  g.computeVertexNormals();
  return g;
}

/** A point on the windscreen: u across (-1..1), v up (0..1). */
function screenAt(u, v) {
  const x0 = 0.655, x1 = 0.560;
  const x = u * (x0 + (x1 - x0) * v);
  const z0 = -0.335 - 0.115 * (1 - u * u), z1 = -0.075 - 0.075 * (1 - u * u);
  const y0 = topAt(u * x0, z0) + 0.006, y1 = 1.225 - 0.018 * u * u;
  return [x, y0 + (y1 - y0) * v, z0 + (z1 - z0) * v];
}

function screenGlass(fine) {
  const nu = fine ? 10 : 3, nv = fine ? 2 : 1;
  const pos = [], idx = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) pos.push(...screenAt(-1 + (2 * i) / nu, j / nv));
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * The lamps. `kind` says which switch each is on: 0 head, 1 brake and tail,
 * 2 indicator, 3 reversing. The lens is a dome with its own colour in it.
 */
const LAMPS = [];
for (const s of [-1, 1]) {
  LAMPS.push({ kind: 'head', id: 0, x: s * 0.545, y: 0.568, r: 0.082, hex: 0xf4f6fa });
  LAMPS.push({ kind: 'blink', id: 2, x: s * 0.665, y: 0.440, r: 0.028, hex: 0xff7a08 });
  LAMPS.push({ kind: 'tail', id: 1, x: s * 0.555, y: 0.555, r: 0.055, hex: 0xb40808, end: 1 });
  LAMPS.push({ kind: 'blink', id: 2, x: s * 0.690, y: 0.555, r: 0.040, hex: 0xff7a08, end: 1 });
  LAMPS.push({ kind: 'back', id: 3, x: s * 0.430, y: 0.555, r: 0.032, hex: 0xe9ecef, end: 1 });
}
for (const l of LAMPS) {
  const end = l.end || -1;
  l.end = end;
  if (l.kind === 'head') {
    // Straight ahead, level with the foremost edge of the wing it is let into.
    l.z = endAt(Math.abs(l.x) - l.r, l.y - 0.02, end) - 0.004;
    l.rx = -Math.PI / 2; l.ry = 0;
    continue;
  }
  // The rest lie flat on the skin, wherever that happens to face.
  const e = 0.03;
  const fx = (endAt(l.x + e, l.y, end) - endAt(l.x - e, l.y, end)) / (2 * e);
  const fy = (endAt(l.x, l.y + e, end) - endAt(l.x, l.y - e, end)) / (2 * e);
  l.z = endAt(l.x, l.y, end) + end * 0.004;
  l.ry = Math.atan2(-fx * end, end);
  l.rx = Math.PI / 2 - Math.atan2(-fy * end, Math.hypot(fx, 1));
}
/** Stands a lathe shape, axis up, on lamp l with its top facing outward. */
function aim(g, l) {
  if (l.kind === 'head') return put(g, l.x, l.y, l.z, l.rx, 0, 0);
  put(g, 0, 0, 0, l.rx, 0, 0);
  return put(g, l.x, l.y, l.z, 0, l.ry, 0);
}

function lensParts() {
  const parts = [];
  for (const l of LAMPS) {
    const r = l.r;
    parts.push(paint(aim(turned([[r, 0], [r * 0.62, r * 0.28], [0.0001, r * 0.40]], l.id === 0 ? 16 : l.id === 1 ? 12 : 8), l), l.hex, l.id, r));
  }
  return parts;
}

/** Spokes go to the rim of the steering wheel from its middle; axis is +Z. */
function helmParts() {
  const parts = [];
  parts.push(paint(new THREE.TorusGeometry(HELM.r, 0.0145, 5, 20), 0x2a1408, 0.42, 0));
  for (let i = 0; i < 3; i++) {
    const a = -Math.PI / 2 + (i * TAU) / 3;
    const g = box(HELM.r - 0.03, 0.020, 0.0055, (HELM.r + 0.02) / 2, 0, -0.010);
    parts.push(chrome(put(g, 0, 0, 0, 0, 0, a)));
  }
  parts.push(paint(put(turned([[0.044, -0.03], [0.042, -0.008], [0.030, 0.008], [0.0001, 0.012]], 10), 0, 0, 0, Math.PI / 2), BLACK, 0.35, 0));
  return parts;
}

/** A road wheel, axle along x, the outside facing +x. */
function wheelParts() {
  const parts = [];
  const R = WHEEL_R, r = 0.212, w = 0.095;
  // The tyre: a flat tread with rounded shoulders and a sidewall that bulges.
  const tyre = turned([
    [r - 0.004, w * 0.86], [r + 0.034, w * 1.06], [R - 0.024, w * 1.00], [R, w * 0.62], [R - 0.004, -w * 0.9],
  ].reverse(), 24);
  parts.push(paint(put(tyre, 0, 0, 0, 0, 0, -Math.PI / 2), RUBBER, 0.86, 0, (x, y, z, nx, ny, nz, o) => {
    // A worn band where it meets the road, and a dusty one round the sidewall.
    const d = Math.hypot(y, z);
    if (d > R - 0.006) { o.r = 0.030; o.g = 0.029; o.b = 0.028; o.rough = 0.95; } else if (d < r + 0.004) o.r = o.g = o.b = 0.004;
  }));
  const rim = turned([[r - 0.024, -0.03], [r - 0.010, w * 0.78], [r + 0.010, w * 0.92]].reverse(), 24);
  parts.push(paint(put(rim, 0, 0, 0, 0, 0, -Math.PI / 2), 0xc9ced3, 0.20, 1));
  // Dark behind the spokes, with a disc brake in it.
  parts.push(paint(put(new THREE.CircleGeometry(r - 0.012, 12), -0.02, 0, 0, 0, Math.PI / 2), 0x050506, 0.9, 0));
  parts.push(paint(put(new THREE.RingGeometry(0.05, 0.150, 12), 0.004, 0, 0, 0, Math.PI / 2), 0x6b6e72, 0.45, 0.35));
  // Five broad spokes. Ten thin ones were a pixel each from the driver's camera,
  // and a pixel of chrome going round is a shimmer and not a wheel.
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU;
    const ring = (d, h, x) => [[x - 0.026, d, -h], [x, d, -h * 0.62], [x, d, h * 0.62], [x - 0.026, d, h]];
    const g = solid(loft([ring(0.026, 0.034, 0.066), ring(0.11, 0.027, 0.062), ring(r - 0.008, 0.044, 0.074)], false, false));
    parts.push(paint(put(g, 0, 0, 0, a), 0xd6dade, 0.18, 1));
  }
  parts.push(paint(put(turned([[0.046, 0.054], [0.034, 0.072], [0.0001, 0.080]], 9), 0, 0, 0, 0, 0, -Math.PI / 2), CHROME, 0.10, 1));
  return parts;
}

/** The whole car at a glance, for the far end of the street. */
function farGeometry() {
  const parts = [paint(shell(false), 0xffffff, 0.25, 0)];
  parts.push(...trimParts(false));
  for (const z of [AXLE_F, AXLE_R]) for (const s of [-1, 1]) {
    const g = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.19, 12).rotateZ(Math.PI / 2);
    parts.push(paint(put(g, s * WHEEL_X, WHEEL_R, z), RUBBER, 0.8, 0, (x, y, zz, nx, ny, nz, o) => { if (Math.abs(nx) > 0.9) o.rough = 0.5; }));
    parts.push(paint(put(new THREE.CircleGeometry(0.19, 10), s * (WHEEL_X + 0.096), WHEEL_R, z, 0, (s * Math.PI) / 2), 0xcfd3d8, 0.3, 0.6));
  }
  return fuse(parts);
}

/* --------------------------------------------------------------- materials */

/**
 * Crumpling, shared by everything bolted to the shell so that a bumper goes in
 * with the wing behind it. aDent is front, back, left, right, 0..1 each.
 */
const DENT_VERT = /* glsl */`
attribute vec4 aDent;
varying float vDent;
vec3 crumple( vec3 p ) {
  float n = sin( p.x * 9.0 + p.y * 7.0 ) * 0.5 + sin( p.x * 19.0 - p.y * 13.0 + p.z * 5.0 ) * 0.35;
  float front = aDent.x * smoothstep( -1.25, -1.95, p.z );
  float back = aDent.y * smoothstep( 1.25, 1.95, p.z );
  p.z += front * ( 0.20 + 0.07 * n ) - back * ( 0.17 + 0.06 * n );
  p.y += ( front + back ) * ( 0.035 * n - 0.02 );
  // The bonnet folds up in the middle, as they do.
  float fold = aDent.x * smoothstep( -0.50, -0.95, p.z ) * smoothstep( -1.75, -1.35, p.z ) * smoothstep( 0.60, 0.68, p.y ) * smoothstep( 0.62, 0.35, abs( p.x ) );
  p.y += fold * ( 0.10 * ( 1.0 - abs( p.z + 1.12 ) * 2.2 ) + 0.018 * n );
  float side = p.x < 0.0 ? aDent.z : aDent.w;
  float flank = side * smoothstep( 0.55, 0.80, abs( p.x ) ) * exp( - ( p.z - 0.15 ) * ( p.z - 0.15 ) * 2.4 );
  p.x -= sign( p.x ) * flank * ( 0.085 + 0.035 * n );
  vDent = max( max( front, back ), max( flank, fold ) );
  return p;
}`;

const FACET = /* glsl */`
if ( vDent > 0.02 ) {
  // Creased metal: the light has to follow the folds, not the shape it was.
  vec3 fN = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );
  if ( dot( fN, normal ) < 0.0 ) fN = - fN;
  normal = normalize( mix( normal, fN, min( 0.85, vDent * 1.3 ) ) );
}`;

function addDent(sh) {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>\n${DENT_VERT}`)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = crumple( transformed );');
  if (!/varying float vDent/.test(sh.fragmentShader)) {
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vDent;');
  }
}

/** Clear-coated paint, with the shut lines of the panels drawn into it. */
function createPaint(level) {
  // One coat of plain gloss on the weakest phones: the second specular layer is
  // a whole extra look-up of the sky per pixel.
  const rich = level > 0;
  const params = { color: 0xffffff, roughness: rich ? 0.42 : 0.20, metalness: 0, envMapIntensity: rich ? 1.05 : 1.2 };
  const mat = rich
    ? new THREE.MeshPhysicalMaterial({ ...params, clearcoat: 1, clearcoatRoughness: 0.035 })
    : new THREE.MeshStandardMaterial(params);
  const u = { uGrain: { value: grainTexture() } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    addDent(sh);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aMetal;\nvarying vec3 vCar;\nvarying vec3 vCarN;\nvarying float vMetal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCar = position;\nvCarN = normal;\nvMetal = aMetal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
varying vec3 vCar;
varying vec3 vCarN;
varying float vMetal;
uniform sampler2D uGrain;
float gGap;
float gScuff;
/** 1 on a line d metres away, 4 mm wide and never thinner than the screen shows. */
float cut( float d ) {
  float px = fwidth( d );
  float w = 0.0023;
  return ( 1.0 - smoothstep( w, w + px * 1.2, abs( d ) ) ) * min( 1.0, 2.2 * w / max( px, 1e-5 ) + 0.18 );
}`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
{
  float ax = abs( vCar.x );
  float flank = smoothstep( 0.45, 0.62, abs( vCarN.x ) );
  // Doors: two uprights with a lean to them, joined along the bottom.
  float zF = -0.335 + 0.05 * ( vCar.y - 0.5 );
  float zR = 0.715 + 0.12 * ( vCar.y - 0.5 );
  float low = 0.265;
  float up = step( low - 0.002, vCar.y );
  float door = max( cut( vCar.z - zF ), cut( vCar.z - zR ) ) * up;
  door = max( door, cut( vCar.y - low ) * step( zF, vCar.z ) * step( vCar.z, zR ) );
  door *= smoothstep( 0.60, 0.66, ax );
  // Bonnet: across behind the lamps, back along the wings to the screen.
  float top = 1.0 - flank;
  float hx = 0.500 + 0.055 * ( vCar.z + 1.0 );
  float hz = -1.655 + 0.32 * vCar.x * vCar.x;
  float hood = max( cut( ax - hx ) * step( hz, vCar.z ) * step( vCar.z, -0.46 ), cut( vCar.z - hz ) * step( ax, hx ) );
  // Boot lid.
  float bx = 0.475 - 0.03 * ( vCar.z - 1.2 );
  float bz = 1.115;
  float lid = max( cut( ax - bx ) * step( bz, vCar.z ), cut( vCar.z - bz ) * step( ax, bx ) ) * step( 0.60, vCar.y );
  lid = max( lid, cut( vCar.y - 0.602 ) * step( ax, bx ) * step( 1.4, vCar.z ) );
  gGap = max( door, max( hood * step( 0.56, vCar.y ), lid ) );
  diffuseColor.rgb *= 1.0 - 0.90 * gGap;
  // Road dust, only along the very bottom: this is somebody's pride and joy.
  vec4 g1 = texture2D( uGrain, vCar.zy * 1.7 );
  float dust = smoothstep( 0.40, 0.19, vCar.y + ( g1.r - 0.5 ) * 0.16 ) * 0.34;
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.20, 0.17, 0.13 ), dust );
  // Where it has been hit the paint is gone: grey primer, scratched.
  float hurt = smoothstep( 0.30, 0.75, vDent * 1.25 + ( g1.r - 0.5 ) * 0.9 );
  float lines = texture2D( uGrain, vec2( vCar.z * 0.7, vCar.y * 5.0 ) ).g;
  hurt = max( hurt, step( 0.03, vDent ) * smoothstep( 0.60, 0.72, lines ) * smoothstep( 0.0, 0.16, vDent ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.16, 0.16, 0.17 ) * ( 0.6 + 0.8 * g1.g ), hurt * 0.85 );
  gScuff = max( hurt, dust );
  // The road is dark and close, so the sills and the turn-under see little light.
  diffuseColor.rgb *= 0.58 + 0.42 * smoothstep( 0.17, 0.60, vCar.y + 0.25 * max( vCarN.y, 0.0 ) );
}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, 0.75, max( gGap, gScuff ) );')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vMetal * ( 1.0 - gScuff );')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FACET}`)
      .replace('#include <clearcoat_normal_fragment_begin>', `#include <clearcoat_normal_fragment_begin>
#ifdef USE_CLEARCOAT
  // Orange peel: no sprayed panel is optically flat, and the sky shows it.
  clearcoatNormal = normalize( mix( clearcoatNormal, normal, step( 0.02, vDent ) ) );
#endif`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
  material.clearcoat *= 1.0 - max( gGap, gScuff * 0.9 );
#endif`);
  };
  mat.customProgramCacheKey = () => `emeem-car-paint-${rich ? 1 : 0}`;
  return track(mat);
}

/**
 * The shared workshop surface, with its bright work polished: the grain that
 * makes leather leather turns a chrome tube a finger thick into a rope. `dents`
 * teaches it to crumple as well; wheels do not.
 */
function createTrim(dents, o) {
  const mat = createSurface({ params: { envMapIntensity: 1.15 }, ...o });
  const inner = patchOf(mat);
  mat.onBeforeCompile = (sh, r) => {
    inner(sh, r);
    sh.fragmentShader = sh.fragmentShader
      .replace('mix( 0.14, 1.0,', 'mix( 0.0, 1.0,')
      .replace('vec4 grain = grainAt( vObj * uGrainScale );', 'vec4 grain = mix( grainAt( vObj * uGrainScale ), vec4( 0.62, 0.5, 0.0, 0.5 ), vSurf.y * 0.85 );\ngrain.b *= 0.12;');
    // At the far end of the street one mesh is the whole car, and the colour of
    // the instance is the colour of its paint. Only the paint is pure white.
    sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
#ifdef USE_INSTANCING_COLOR
vColor.rgb = color.rgb * mix( vec3( 1.0 ), instanceColor.rgb, step( 0.999, min( color.r, color.b ) ) );
#endif`);
    if (!dents) return;
    addDent(sh);
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>\n${FACET}`);
  };
  mat.customProgramCacheKey = () => `emeem-car-trim-${dents ? 1 : 0}`;
  return mat;
}

/** Coloured glass with a lamp behind it. surf.x is which switch it is on. */
function createLens() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.10, metalness: 0, envMapIntensity: 1.3 });
  mat.onBeforeCompile = (sh) => {
    addDent(sh);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 surf;\nattribute vec4 aLamp;\nvarying float vLit;\nvarying float vHead;\nvarying vec3 vLensN;\nvarying vec3 vLensP;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vLit = surf.x < 0.5 ? aLamp.x : surf.x < 1.5 ? aLamp.y : surf.x < 2.5 ? aLamp.z : aLamp.w;
vLensN = normal;
vLensP = position;
vHead = step( surf.x, 0.5 );`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vLit;\nvarying float vHead;\nvarying vec3 vLensN;\nvarying vec3 vLensP;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  // Unlit it is a deep colour with a reflector somewhere inside; lit, the middle
  // burns out toward white and the edge keeps the colour.
  float facing = abs( vLensN.z );
  float deep = 0.45 + 0.55 * facing;
  // A headlamp is clear glass over a mirror: dark at the edge, a bright bulb in
  // the middle, and the upright flutes that spread the beam.
  float flute = 0.78 + 0.22 * sin( vLensP.x * 420.0 );
  float dish = mix( 0.10, 0.62, smoothstep( 0.80, 1.0, facing ) ) * flute + 0.35 * smoothstep( 0.985, 1.0, facing );
  diffuseColor.rgb *= mix( deep, dish, vHead );
  totalEmissiveRadiance = vColor.rgb * vLit * ( 1.2 + 4.0 * facing * facing * facing ) + vec3( vLit * 0.55 * pow( facing, 10.0 ) );
}`);
  };
  mat.customProgramCacheKey = () => 'emeem-car-lens';
  return track(mat);
}

/** The screen: clear face on, sky at a slant. */
function createScreen() {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xbfd4d8, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.4,
  });
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `
float rim = pow( 1.0 - abs( dot( normalize( vViewPosition ), normal ) ), 3.0 );
diffuseColor.a = clamp( diffuseColor.a + rim * 0.55 + dot( totalSpecular, vec3( 0.42 ) ), 0.0, 0.85 );
#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'emeem-car-screen';
  return track(mat);
}

/** Ambient shade on the road, the shape of the car. */
function createShade() {
  const mat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGlow;\nvarying float vGlow;\nvarying vec2 vC;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvC = position.xz;\nvGlow = aGlow;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vC;')
      .replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
vec2 q = abs( vC ) - vec2( 0.50, 1.55 );
float d = length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 );
float dk = 1.0 - smoothstep( -0.25, 0.80, d );
float a = dk * dk * 0.90;
// Light spills out from under the sills and dies within a stride.
float g = vGlow * smoothstep( 0.02, 0.30, d ) * ( 1.0 - smoothstep( 0.30, 0.95, d ) );
g = g * 0.62;
gl_FragColor.rgb = vec3( 1.0, 0.80, 0.42 ) * g / max( g + a * ( 1.0 - g ), 1e-4 );
gl_FragColor.a = g + a * ( 1.0 - g );`)
      .replace('#include <fog_fragment>', '#ifdef USE_FOG\ngl_FragColor.a *= 1.0 - smoothstep( fogNear, fogFar, length( vFogDir ) );\n#endif');
  };
  mat.customProgramCacheKey = () => 'emeem-car-shade';
  return track(mat);
}

/* ----------------------------------------------------------------- drawing */

const _root = new THREE.Matrix4(), _part = new THREE.Matrix4(), _out = new THREE.Matrix4();
const _pos = new THREE.Vector3(), _scl = new THREE.Vector3(1, 1, 1), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _e = new THREE.Euler(), _v = new THREE.Vector3();

export function createCarArt(ctx, group) {
  const CAP = 9;
  const level = Math.max(0, TIERS.indexOf(ctx.engine && ctx.engine.tier));
  const paintMat = createPaint(level);
  const trimMat = createTrim(true, { scale: 3.1, bump: 0.004, grime: 0.12 });
  const lensMat = createLens();
  const glassMat = createScreen();
  const wheelMat = createTrim(false, { scale: 5, bump: 0.003, grime: 0.18 });

  const colors = PAINTS.map((p) => new THREE.Color().setHex(p.hex));

  /** One instanced draw, with the per-car numbers it wants alongside. */
  function layer(name, geometry, material, cap, { dent, lamp, metal, glow, tint, cast, order } = {}) {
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
    const L = { mesh, n: 0, dent: dent ? attr('aDent', 4) : null, lamp: lamp ? attr('aLamp', 4) : null, metal: metal ? attr('aMetal', 1) : null, glow: glow ? attr('aGlow', 1) : null };
    if (tint) {
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
    group.add(mesh);
    return L;
  }

  // The housings behind the headlamps are bodywork, so they go in the paint.
  const bodyParts = [shell(true)];
  for (const l of LAMPS) {
    if (l.kind === 'head') bodyParts.push(aim(turned([[l.r + 0.058, -0.46], [l.r + 0.046, -0.28], [l.r + 0.034, -0.11], [l.r + 0.021, -0.012]], 14), l));
  }
  const bodyGeo = fuse(bodyParts.map((g) => { g.deleteAttribute('uv'); return g; }));
  const trimGeo = fuse(trimParts(true));
  const lensGeo = fuse(lensParts());
  const helmGeo = fuse(helmParts());
  const wheelGeo = fuse(wheelParts());
  const glassGeo = screenGlass(true);
  const farGeo = farGeometry();
  const tris = (g) => g.index.count / 3;

  const body = layer('car-paint', bodyGeo, paintMat, CAP, { dent: true, metal: true, tint: true, cast: true });
  // The trim and the wheels take shadow but throw none: a tube a finger thick shadowing itself
  // from a map this coarse comes out striped like a barber's pole.
  const trim = layer('car-trim', trimGeo, trimMat, CAP, { dent: true });
  const lens = layer('car-lens', lensGeo, lensMat, CAP, { dent: true, lamp: true });
  const helm = layer('car-helm', helmGeo, wheelMat, CAP, {});
  const wheels = layer('car-wheels', wheelGeo, wheelMat, CAP * 4, {});
  const glass = layer('car-glass', glassGeo, glassMat, CAP, { order: 3 });
  const far = layer('car-far', farGeo, wheelMat, CAP, { tint: true, cast: true });
  const layers = [body, trim, lens, helm, wheels, glass, far];
  for (const L of [body, trim, lens, helm, wheels]) L.mesh.userData.followed = Array.from({ length: L === wheels ? 4 : 1 }, () => new THREE.Object3D());
  const dented = [body, trim, lens];

  // The dark under a car. The round patch the rocks stand on is the wrong shape:
  // this one is as black as it gets between the wheels and gone a hand's breadth
  // past the sills, which is what sets a ton of metal down ON a road.
  const under = layer('car-contact', new THREE.PlaneGeometry(3.6, 5.9).rotateX(-Math.PI / 2), createShade(), CAP, { order: 0.7, glow: true });
  under.mesh.receiveShadow = false;
  layers.push(under);

  const soft = createBillboards(group, 240, 'car-soft');

  const triangles = {
    paint: tris(bodyGeo), trim: tris(trimGeo), lens: tris(lensGeo), helm: tris(helmGeo), wheels: tris(wheelGeo) * 4, glass: tris(glassGeo), far: tris(farGeo),
  };
  triangles.near = triangles.paint + triangles.trim + triangles.lens + triangles.helm + triangles.wheels + triangles.glass;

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
  function smoke(c, amount) {
    const s = Math.sin(c.yaw), k = Math.cos(c.yaw);
    const d = 1.25;
    const g = 0.10 + 0.08 * Math.random();
    mote(c.x - s * d + rnd(0.25), c.y + 0.74, c.z - k * d + rnd(0.25), rnd(0.25), 0.9 + Math.random() * 0.7, rnd(0.25), 1.5 + Math.random(), 0.16, 0.62, g, g, g * 1.05, 0.34 * amount, false);
  }

  // -------------------------------------------------------------- per frame
  let dtNow = 0, dark = 0;
  function begin(dt, clock, night) {
    dtNow = dt;
    dark = night;
    for (const L of layers) { L.n = 0; for (const g of L.mesh.userData.followed || []) g.visible = false; }
    soft.begin();
  }

  const at = (L, m) => {
    if (L.n < L.mesh.instanceMatrix.count) L.mesh.setMatrixAt(L.n, m);
    // Yours never stands still on the road, so the upscaler follows it: see motion.js.
    const f = mine && L.mesh.userData.followed;
    if (f) for (const g of f) if (!g.visible) { g.visible = true; g.matrixWorld.copy(m); break; }
  };
  let mine = false;
  /** A point in car space, out in the world, into _v. */
  const out = (x, y, z) => _v.set(x, y, z).applyMatrix4(_root);

  /**
   * One car.
   * @param {object} c    a pool entry from car.js
   * @param {object} view { near, mine, clock, dark, gas, free, dist }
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
    // The marker of a car you may have: a rim of warm light on the road round it,
    // breathing slowly. Gone the moment somebody is in it.
    under.glow.array[under.n] = view.free ? 0.55 + 0.35 * Math.sin(view.clock * 2.1 + c.sz) : 0;
    at(under, _part); under.n++;

    const col = colors[c.paint];
    if (!view.near) {
      const i = far.n;
      at(far, _root);
      col.toArray(far.mesh.instanceColor.array, i * 3);
      far.n++;
    } else {
      const i = body.n;
      for (const L of dented) { at(L, _root); for (let j = 0; j < 4; j++) L.dent.array[L.n * 4 + j] = c.dent[j]; L.n++; }
      col.toArray(body.mesh.instanceColor.array, i * 3);
      body.metal.array[i] = PAINTS[c.paint].metal;
      at(glass, _root); glass.n++;

      // Parked and yours for the taking: its indicators are winking at you.
      const wink = view.free ? (Math.sin(view.clock * 4.4 + c.sx) > 0.1 ? 1 : 0) : 0;
      const broken = c.dent[0] > 0.7 ? 0.25 : 1;
      const A = lens.lamp.array;
      A[i * 4] = Math.max(view.free ? 0.10 : 0, c.lamps * (dark > 0.05 ? 1.6 : 0.42)) * broken;
      A[i * 4 + 1] = Math.max(c.brake * 1.5, c.lamps * (dark > 0.05 ? 0.40 : 0.10));
      A[i * 4 + 2] = wink * 1.1;
      A[i * 4 + 3] = view.gas < 0 && c.v < 0.3 ? 1.3 : 0;

      _part.makeRotationFromEuler(_e.set(-HELM.rake, 0, 0)).setPosition(HELM.x, HELM.y, HELM.z);
      _out.makeRotationZ(c.steer * HELM_TURN);
      _part.multiply(_out);
      at(helm, _out.multiplyMatrices(_root, _part)); helm.n++;

      // Wheels: flat on the road whatever the body does, the front pair turned.
      const s = Math.sin(c.syaw), k = Math.cos(c.syaw);
      for (let w = 0; w < 4; w++) {
        const side = w & 1 ? 1 : -1;
        const front = w < 2;
        const x = side * WHEEL_X, z = front ? AXLE_F : AXLE_R;
        _q2.setFromEuler(_e.set(-c.spin * side, c.syaw + (front ? c.steer * 0.52 : 0) + (side < 0 ? Math.PI : 0), 0, 'YXZ'));
        _part.compose(_pos.set(c.sx + k * x + s * z, c.y + WHEEL_R - 0.004 - z * Math.sin(c.slope), c.sz - s * x + k * z), _q2, _scl);
        at(wheels, _part); wheels.n++;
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
      if (Math.sin(view.clock * 4.4 + c.sx) > 0.1) {
        for (const l of LAMPS) {
          if (l.id !== 2) continue;
          out(l.x, l.y, l.z + l.end * 0.03);
          soft.push(_v.x, _v.y, _v.z, 0.19, 1.0, 0.34, 0.03, 0.55, GLOW, 1, 0, false);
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
    for (const L of layers) {
      const { mesh, n } = L;
      if (n === 0 && mesh.count === 0) { mesh.visible = false; continue; }
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      if (L.dent) L.dent.needsUpdate = true;
      if (L.lamp) L.lamp.needsUpdate = true;
      if (L.metal) L.metal.needsUpdate = true;
      if (L.glow) L.glow.needsUpdate = true;
    }
  }

  function reset() {
    for (const m of motes) m.life = 0;
  }

  return { begin, draw, end, crash, sparks, reset, triangles, warm: () => warmUp(ctx, group) };
}
