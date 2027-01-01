import * as THREE from 'three';
import { TIERS } from '../engine/quality.js';
import { fresh } from '../engine/fresh.js';

/**
 * EMEEM - the car's geometry, as tools/car/bake.mjs left it.
 *
 * car.bin holds three models: `near` for the car you are in or beside, `mid`
 * from a few lengths off, `far` for the other end of the street. car-hi.bin is
 * the one a desktop computer draws up close, and nothing else ever fetches it.
 *
 * A point is twelve bytes: where it is, which way it faces, which of the
 * materials in the palette it is made of, and how much sky it can see. That last
 * number was worked out against the whole car, so the dark under an arch or
 * behind a bumper costs nothing here.
 */

const HOME = './assets/car/';
/** Hubs, and how much wider the rear tyres are. The same numbers as tools/car. */
export const AXLE_F = -1.225, AXLE_R = 1.047, WHEEL_R = 0.316;
export const WHEEL_XF = 0.70, WHEEL_XR = 0.712, WIDER = 1.10;
export const HELM = { x: -0.335, y: 0.80, z: -0.08, rake: 0.42, r: 0.185 };

let _model = null;

/**
 * How much of a car to draw, 0 to 1. 1 is a computer with a mouse and the top
 * tier: everything else makes do with what fits a phone.
 */
export function carDetail(level) {
  try {
    const d = new URLSearchParams(location.search).get('detail');
    if (d !== null && d !== '') return Math.max(0, Math.min(1, +d || 0));
  } catch { /* no address bar */ }
  const computer = typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;
  return computer && level === TIERS.length - 1 ? 1 : 0;
}

/**
 * Fetches the car. Never rejects: a dropped connection is tried once more, and
 * after that the street gets plain cars instead of none.
 */
export async function loadCarModel(level = 0) {
  const get = async (file) => {
    for (let i = 0; i < 2; i++) {
      try {
        const r = await fetch(fresh(HOME + file));
        if (!r.ok) throw new Error(`${r.status}`);
        return read(await r.arrayBuffer());
      } catch (err) {
        if (i) console.warn(`[car] ${file} not loaded:`, err && err.message);
      }
    }
    return null;
  };
  const [all, hi] = await Promise.all([get('car.bin'), carDetail(level) > 0.5 ? get('car-hi.bin') : null]);
  _model = all ? { ...all, ...(hi || {}) } : null;
  return _model;
}

/** What was loaded, or the stand-in: { near, mid, far, hi? } of named geometries. */
export function carModel() {
  return _model || (_model = standIn());
}

/* ----------------------------------------------------------------- reading */

/** One loose mesh: plain arrays, before it becomes a geometry. */
const loose = () => ({ p: [], n: [], c: [], s: [], b: [], i: [] });

function read(buf) {
  const size = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, size)));
  const colour = head.palette.map(([hex]) => new THREE.Color().setHex(hex));
  const pad = (x) => (x + 3) & ~3;
  const bits = {};
  for (const c of head.chunks) {
    let at = 4 + size + c.at;
    const P = new Int16Array(buf, at, c.n * 3); at += pad(c.n * 6);
    const Q = new Int16Array(buf, at, c.n * 2); at += pad(c.n * 4);
    const D = new Uint8Array(buf, at, c.n * 2); at += pad(c.n * 2);
    const I = new Uint16Array(buf, at, c.t);
    const M = ((bits[c.level] ||= {})[c.layer] ||= loose());
    for (const side of c.sym ? [1, -1] : [1]) {
      const base = M.p.length / 3;
      for (let i = 0; i < c.n; i++) {
        for (let k = 0; k < 3; k++) M.p.push((P[i * 3 + k] / 32767) * head.reach * (k ? 1 : side));
        // Octahedral: two numbers for a direction.
        let x = Q[i * 2] / 32767, y = Q[i * 2 + 1] / 32767;
        const z = 1 - Math.abs(x) - Math.abs(y);
        if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)];
        const l = Math.hypot(x, y, z) || 1;
        M.n.push((x / l) * side, y / l, z / l);
        const id = D[i * 2], [, rough, metal] = head.palette[id], lens = id >= head.palette.length - 6;
        M.c.push(colour[id].r, colour[id].g, colour[id].b);
        // A lens keeps the number of the switch it is on where others have roughness.
        M.s.push(lens ? metal : rough, lens ? 0 : metal);
        M.b.push(D[i * 2 + 1], id === 0 ? 255 : 0, 0, 0);
      }
      for (let i = 0; i < c.t; i += 3) M.i.push(base + I[i], base + I[i + (side > 0 ? 1 : 2)], base + I[i + (side > 0 ? 2 : 1)]);
    }
  }
  const out = {};
  for (const [level, m] of Object.entries(bits)) {
    // Close to, every layer is its own material. Further off it is all one piece.
    out[level] = level === 'mid' || level === 'far'
      ? { all: geometry(together(m)), ...(level === 'mid' && m.glass ? { glass: geometry(m.glass) } : {}) }
      : Object.fromEntries(Object.entries(m).map(([k, v]) => [k, geometry(v)]));
  }
  return out;
}

/** Bakes the wheels, the steering wheel and the lamps into one mesh with the body. */
function together(m) {
  const o = loose();
  const add = (M, f) => {
    const base = o.p.length / 3;
    for (let i = 0; i < M.p.length; i += 3) {
      const [p, n] = f ? f(M.p[i], M.p[i + 1], M.p[i + 2], M.n[i], M.n[i + 1], M.n[i + 2]) : [[M.p[i], M.p[i + 1], M.p[i + 2]], [M.n[i], M.n[i + 1], M.n[i + 2]]];
      o.p.push(...p); o.n.push(...n);
    }
    for (const k of ['c', 's', 'b']) for (const v of M[k]) o[k].push(v);
    for (const i of M.i) o.i.push(base + i);
  };
  add(m.paint); if (m.trim) add(m.trim);
  // There is nothing behind these lenses, so a headlamp is given the grey that its
  // bowl comes to from far off: left the colour of the glass it is a white button.
  if (m.lens) {
    const head = (i) => m.lens.s[i * 2] === 0;
    add({ ...m.lens, s: m.lens.s.map((v, i) => (i & 1 ? (head(i >> 1) ? 0.6 : 0) : 0.14)), c: m.lens.c.map((v, i) => (head((i / 3) | 0) ? v * 0.55 : v)) });
  }
  if (m.wheel) for (const side of [1, -1]) for (const [x, z, k] of [[WHEEL_XF, AXLE_F, 1], [WHEEL_XR, AXLE_R, WIDER]]) {
    // The left pair is turned about, not mirrored, so that its faces still face out.
    add(m.wheel, (a, b, c, d, e, f) => [[side * (x + a * k), WHEEL_R + b, z + side * c], [side * d, e, side * f]]);
  }
  if (m.helm) {
    const s = Math.sin(-HELM.rake), k = Math.cos(-HELM.rake);
    add(m.helm, (a, b, c, d, e, f) => [[HELM.x + a, HELM.y + b * k - c * s, HELM.z + b * s + c * k], [d, e * k - f * s, e * s + f * k]]);
  }
  return o;
}

function geometry(M) {
  const g = new THREE.BufferGeometry(), n = M.p.length / 3;
  g.setAttribute('position', new THREE.Float32BufferAttribute(M.p, 3));
  const N = new Int16Array(n * 4);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) N[i * 4 + k] = Math.round(M.n[i * 3 + k] * 32767);
  g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true));
  g.setAttribute('color', new THREE.Float32BufferAttribute(M.c, 3));
  g.setAttribute('surf', new THREE.Float32BufferAttribute(M.s, 2));
  g.setAttribute('aBake', new THREE.BufferAttribute(Uint8Array.from(M.b), 4, true));
  g.setIndex(new THREE.BufferAttribute(n > 65535 ? Uint32Array.from(M.i) : Uint16Array.from(M.i), 1));
  return g;
}

/* ---------------------------------------------------------------- stand-in */

/**
 * The same car in a hundred-odd triangles and no file, for when the real one
 * could not be had. Plain, and the right size in the right place.
 */
function standIn() {
  // Down its length: where, how high the middle is, how high and wide the wings.
  const S = [
    [-2.12, 0.50, 0.50, 0.52], [-1.95, 0.56, 0.66, 0.70], [-1.60, 0.69, 0.80, 0.78], [-1.10, 0.79, 0.86, 0.80], [-0.62, 0.87, 0.89, 0.78],
    [-0.58, 0.50, 0.89, 0.78], [0.72, 0.50, 0.89, 0.79], [0.78, 0.98, 0.89, 0.82], [1.20, 0.92, 0.84, 0.85], [1.70, 0.79, 0.74, 0.80], [2.00, 0.62, 0.62, 0.66], [2.12, 0.50, 0.50, 0.55],
  ];
  const face = (M, pts, hex, rough, metal, mask = 0) => {
    const [a, b, c] = pts.map((p) => new THREE.Vector3(...p));
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
    const col = new THREE.Color().setHex(hex), base = M.p.length / 3;
    for (const p of pts) { M.p.push(...p); M.n.push(n.x, n.y, n.z); M.c.push(col.r, col.g, col.b); M.s.push(rough, metal); M.b.push(220, mask, 0, 0); }
    for (let i = 2; i < pts.length; i++) M.i.push(base, base + i - 1, base + i);
  };
  const paint = loose(), trim = loose(), lens = loose(), glass = loose(), wheel = loose(), helm = loose();
  const ring = ([z, c, h, w]) => [[-w * 0.96, 0.24, z], [-w, 0.52, z], [-w * 0.84, h, z], [0, c, z], [w * 0.84, h, z], [w, 0.52, z], [w * 0.96, 0.24, z]];
  for (let i = 1; i < S.length; i++) {
    const a = ring(S[i - 1]), b = ring(S[i]), cabin = i === 6;
    for (let j = 1; j < 7; j++) {
      const inside = cabin && (j === 3 || j === 4);
      face(inside ? trim : paint, [a[j - 1], b[j - 1], b[j], a[j]], inside ? 0x15110e : 0xffffff, 0.5, 0, inside ? 0 : 255);
    }
  }
  face(paint, ring(S[0]).reverse(), 0xffffff, 0.5, 0, 255);
  face(paint, ring(S[S.length - 1]), 0xffffff, 0.5, 0, 255);
  for (const x of [-0.335, 0.335]) face(trim, [[x - 0.2, 0.5, 0.62], [x + 0.2, 0.5, 0.62], [x + 0.14, 1.06, 0.72], [x - 0.14, 1.06, 0.72]].reverse(), 0x66412c, 0.55, 0);
  for (const s of [-1, 1]) {
    face(lens, [[s * 0.565 - 0.09, 0.55, -2.03], [s * 0.565 - 0.09, 0.72, -1.93], [s * 0.565 + 0.09, 0.72, -1.93], [s * 0.565 + 0.09, 0.55, -2.03]], 0xf3f6fa, 0, 0);
    face(lens, [[s * 0.6 - 0.08, 0.60, 2.06], [s * 0.6 + 0.08, 0.60, 2.06], [s * 0.6 + 0.08, 0.70, 1.98], [s * 0.6 - 0.08, 0.70, 1.98]], 0xa30606, 1, 0);
  }
  face(glass, [[-0.655, 0.89, -0.44], [0.655, 0.89, -0.44], [0.535, 1.25, -0.06], [-0.535, 1.25, -0.06]], 0xffffff, 0.1, 0);
  const round = (M, r, w, hex, rough) => {
    const P = (a, x) => [x, Math.cos(a) * r, Math.sin(a) * r], T = Math.PI * 2, n = 14;
    for (let i = 0; i < n; i++) face(M, [P((i / n) * T, -w), P((i / n) * T, w), P(((i + 1) / n) * T, w), P(((i + 1) / n) * T, -w)], hex, rough, 0);
    face(M, [...Array(n)].map((_, i) => P((i / n) * T, w)), hex, rough, 0);
  };
  round(wheel, WHEEL_R, 0.1, 0x161617, 0.85);
  round(wheel, 0.2, 0.104, 0x8f9296, 0.4);
  const t = new THREE.TorusGeometry(HELM.r, 0.015, 5, 18);
  helm.p = Array.from(t.attributes.position.array); helm.n = Array.from(t.attributes.normal.array); helm.i = Array.from(t.index.array);
  for (let i = 0; i < helm.p.length / 3; i++) { helm.c.push(0.01, 0.01, 0.01); helm.s.push(0.5, 0); helm.b.push(230, 0, 0, 0); }
  const near = { paint, trim, lens, glass, wheel, helm }, all = geometry(together(near));
  return { near: Object.fromEntries(Object.entries(near).map(([k, v]) => [k, geometry(v)])), mid: { all }, far: { all: all.clone() } };
}
