import {
  sheet, lathe, rod, block, plate, join, place, bend, cut, chains, curve, mirror, vertex, mesh, settle, tidy, vec, at, nat,
  clamp, lerp, smooth, TAU,
} from './mesh.mjs';
import {
  skin, topAt, sideAt, tailAt, tailRound, roundTo, AXLE_F, AXLE_R, ARCH_F, ARCH_R, WHEEL_R, LAMP,
} from './skin.mjs';

/**
 * Everything that makes up the car, piece by piece, as dense as it likes: the
 * simplifier in bake.mjs decides afterwards what each level of detail can carry.
 *
 * `to` on a piece says how far down it goes: 0 only the model a desktop computer
 * sees, 1 the phone's near model as well, 2 the middle one, 3 all of them.
 * A piece made for the lesser models alone stands where a finer one does. `clear` is
 * how far out its shade starts looking for things, so that it does not find that one:
 * three centimetres if it does not say.
 * `sym` pieces are modelled on the right and mirrored when the file is read.
 */

/** Surfaces: colour, roughness, metalness. The numbers are what a vertex carries. */
export const PALETTE = {
  PAINT: [0xffffff, 0.35, 0.0],
  BLACK: [0x0d0d0e, 0.48, 0.0],      // satin black trim: screen frame, handles, wipers
  RUBBER: [0x141415, 0.72, 0.0],     // bumper strips, bellows, seals
  TYRE: [0x161617, 0.86, 0.0],
  CHROME: [0xe9ecef, 0.07, 1.0],
  POLISH: [0xced1d5, 0.20, 1.0],     // the wheel's rim: bare metal, so dark where it faces the road
  PETAL: [0x27282b, 0.27, 0.0],      // and its black centre
  LEATHER: [0x664836, 0.50, 0.0],
  LEATHER2: [0x553a2b, 0.55, 0.0],
  VINYL: [0x1b1b1d, 0.58, 0.0],      // dash, door tops
  CARPET: [0x211b15, 0.97, 0.0],
  DIAL: [0x060607, 0.30, 0.0],
  MARK: [0xd8dcd4, 0.55, 0.0],
  NEEDLE: [0xe0380c, 0.45, 0.0],
  MIRROR: [0xdde4ea, 0.03, 1.0],
  CANVAS: [0x15151a, 0.94, 0.0],     // the folded roof
  DISC: [0x9a9da1, 0.34, 1.0],
  UNDER: [0x0a0a0b, 0.95, 0.0],
  PLATE: [0xb3b4ad, 0.50, 0.0],
  STEEL: [0x8f9296, 0.30, 1.0],
  THREAD: [0xb08c66, 0.80, 0.0],
  SLAT: [0x46484c, 0.36, 0.55],      // the grille: black, but every bar of it has the sky along its top
  BARS: [0x323438, 0.33, 0.60],      // all of them on one sheet: carLook.js knows it by that last number
  // Lenses: the third number is the switch each lamp is on.
  L_HEAD: [0xf3f6fa, 0.0, 0],
  L_TAIL: [0xa30606, 0.0, 1],
  L_BLINK: [0xff7408, 0.0, 2],
  L_BACK: [0xe8ecef, 0.0, 3],
  L_RED: [0x8e0505, 0.0, 4],         // the plain reflector between the tail lamps
  L_FOG: [0xf2ecd2, 0.0, 5],
};
const ID = {};
Object.keys(PALETTE).forEach((k, i) => { ID[k] = i; });
export const NAMES = Object.keys(PALETTE);

export const SEAT = { x: -0.335, y: 0.305, z: 0.39 };
export const HELM = { x: -0.335, y: 0.80, z: -0.08, rake: 0.42, r: 0.185 };

const list = [];
const add = (layer, M, { to = 3, sym = true, w = 1, as = false, only = null, name = '', clear } = {}) => {
  for (let i = 0; i < M.w.length; i++) M.w[i] = w;
  list.push({ layer, M: tidy(M), to, sym, as, only, clear, name: name || new Error().stack.split('\n')[2].match(/(\w+) .*:(\d+):\d+/)?.slice(1).join(':') });
  return M;
};
const colour = (M, m) => { for (let i = 0; i < M.m.length; i++) M.m[i] = m; return M; };
/** A curve through points that starts level on the middle of the car. */
function halfCurve(pts, n) {
  const L = pts.length - 1;
  const all = curve([[-pts[1][0], ...pts[1].slice(1)], ...pts], n * (L + 1));
  return all.slice(n);
}
/** Even spacing along a polyline: u in 0..1 -> the point. */
function even(line) {
  const d = [0];
  for (let i = 1; i < line.length; i++) d.push(d[i - 1] + Math.hypot(...line[i].map((v, k) => v - line[i - 1][k])));
  const T = d[d.length - 1];
  const f = (u) => {
    const t = clamp(u, 0, 1) * T;
    let lo = 0, hi = d.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (d[m] <= t) lo = m; else hi = m; }
    const k = (t - d[lo]) / (d[hi] - d[lo] || 1);
    return line[lo].map((v, i) => lerp(v, line[hi][i], k));
  };
  f.length3 = T;
  return f;
}
/** A point on the skin and its normal, from above, the side or behind, pushed `o` out. */
const off = (f, o) => f.p.map((v, i) => v + f.n[i] * o);

/* ------------------------------------------------------------- the shell */

export const LID = { z0: 1.205, top: 0.425, end: 0.395 };          // engine lid: see the shut lines in carLook.js
const GRILLE = { x: 0.300, z0: 1.245, z1: 1.500, r: 0.035 };
const screenBase = (x) => -0.600 + 0.190 * (x / 0.655) ** 2;
const box2 = (x, y, hx, hy, r) => { const a = Math.abs(x) - hx + r, b = Math.abs(y) - hy + r; return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - r; };
const grilleAt = (x, z) => box2(x, z - (GRILLE.z0 + GRILLE.z1) / 2, GRILLE.x, (GRILLE.z1 - GRILLE.z0) / 2, GRILLE.r);

function shell() {
  let M = sheet(skin, 470, 190);
  const arch = (a, r) => (x, y, z) => (y < WHEEL_R + 0.01 ? Math.abs(z - a) - r : Math.hypot(z - a, y - WHEEL_R - 0.01) - r);
  const lips = [];
  for (const [a, r] of [[AXLE_F, ARCH_F], [AXLE_R, ARCH_R]]) { M = cut(M, arch(a, r)); lips.push([a, r, M.edge.map((e) => e.map((i) => [at(M, i), nat(M, i)]))]); }
  // Its lower edge: the sill between the wheels, and beyond them no lower than the
  // bumpers, or a tongue of it hangs down behind each.
  M = cut(M, (x, y, z) => y - lerp(0.262, z < 0 ? 0.348 : 0.376, smooth(1.30, 1.36, Math.abs(z + 0.02))));
  // The cockpit, square in front where the screen stands and under the hood behind.
  M = cut(M, (x, y, z) => -Math.min(0.713 - 0.13 * smooth(0.68, 0.88, z) - x, z - screenBase(x) - 0.012, 0.88 - z));
  // And the hole in the engine lid that its grille sits in.
  M = cut(M, (x, y, z) => (z > 1.1 && y > 0.6 ? grilleAt(x, z) : 1));
  add('paint', M, { w: 1.6 });

  // The edge of each arch, rolled in and back.
  for (const [a, r, edges] of lips) {
    const L = mesh();
    for (const [[p0, n0], [p1, n1]] of edges) {
      const row = [];
      for (const [p, n] of [[p0, n0], [p1, n1]]) {
        const hub = p[1] < WHEEL_R + 0.01 ? [0, 0, Math.sign(a - p[2])] : vec.unit([0, WHEEL_R + 0.01 - p[1], a - p[2]]);
        const in1 = [p[0] - 0.0035, p[1] + hub[1] * 0.004, p[2] + hub[2] * 0.004];
        row.push([p, n], [in1, hub], [[in1[0] - 0.030, in1[1], in1[2]], hub]);
      }
      const q = row.map(([p, n]) => vertex(L, p, n, 0));
      // The flange behind the edge has road dirt on it and not paint.
      const [f0, f1, b0, b1] = [1, 4, 2, 5].map((i) => vertex(L, ...row[i], ID.UNDER));
      L.tri.push(q[0], q[1], q[4], q[0], q[4], q[3], f0, b0, b1, f0, b1, f1);
    }
    add('paint', weld(settle(L)), { to: 2 });
    // The dark inside it.
    // Down to the sill on one side, and on the other no lower than the bumper.
    const from = a < 0 ? 0.06 : -0.18, to = Math.PI - (a < 0 ? -0.18 : 0.14);
    const liner = (n) => { const M = sheet((u, v) => {
      const t = lerp(from, to, v), R = r + 0.020;
      const y = WHEEL_R + 0.01 + Math.sin(t) * R, z = a - Math.cos(t) * R;
      return [lerp(0.44, 0.785, u), y, z];
    }, 1, n, { m: ID.UNDER });
    for (let i = 0; i < M.m.length; i++) { const p = at(M, i), h = vec.unit([0, WHEEL_R - p[1], a - p[2]]); M.n.splice(i * 3, 3, ...h); }
    return settle(M); };
    add('trim', liner(14), { only: [0, 1, 2], as: true }); add('trim', liner(7), { only: [3], as: true });
    add('trim', settle(place(colour(plate([[-0.37, 0.24], [-0.30, 0.05], [0.30, 0.05], [0.37, 0.24], [0.37, 0.40], [0.22, 0.57], [-0.22, 0.57], [-0.37, 0.40]].map(([z, y]) => [-z, y])), ID.UNDER), 0.445, 0.13, a, 0, Math.PI / 2, 0)), { to: 3, w: 0.3 });
  }
}
/** Welds points that share a place and very nearly a normal. */
function weld(M) {
  const o = mesh(), map = new Map();
  for (const i of M.tri) {
    const k = [...at(M, i).map((v) => Math.round(v * 1e5)), ...nat(M, i).map((v) => Math.round(v * 40)), M.m[i]].join();
    let q = map.get(k);
    if (q === undefined) { q = vertex(o, at(M, i), nat(M, i), M.m[i], M.w[i]); map.set(k, q); }
    o.tri.push(q);
  }
  return tidy(o);
}

/* ------------------------------------------------- bumpers and what is on them */

/** Runs a profile of [out, y] along a plan line of [x, z]. */
function bar(path, profile, nu, { m = 0, bulge = null, from = 0, to = 1, stations = null } = {}) {
  const P = even(path), e = 2e-3;
  const N = (u) => {
    const a = P(Math.max(0, u - e)), b = P(Math.min(1, u + e));
    if (u <= e) return [0, a[1] < 0 ? -1 : 1];
    const t = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(...t) || 1;
    const s = a[1] < 0 || b[1] < 0 ? 1 : -1;
    return [(t[1] / l) * s, (-t[0] / l) * s];
  };
  const Q = even(profile);
  const fn = (u, v) => {
    const k = lerp(from, to, u), p = P(k), n = N(k), q = Q(v);
    const o = q[0] + (bulge ? bulge(u, v) : 0);
    return [Math.max(0, p[0] + n[0] * o), q[1], p[1] + n[1] * o];
  };
  fn.N = N; fn.P = P;
  // Given stations, it is cut exactly there and exactly at the profile's points.
  const len = [0];
  for (let i = 1; i < profile.length; i++) len.push(len[i - 1] + Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]));
  const M = stations
    ? sheet(fn, stations.length - 1, profile.length - 1, { m, su: (t) => stations[Math.round(t * (stations.length - 1))], sv: (t) => len[Math.round(t * (profile.length - 1))] / len[profile.length - 1] })
    : sheet(fn, nu, Math.max(6, (profile.length - 1) | 0), { m });
  // Outward is away from the middle of the car whichever end this is.
  let d = 0;
  for (let i = 0; i < M.m.length; i++) { const p = at(M, i), n = nat(M, i); d += n[0] * p[0] + n[2] * p[2]; }
  if (d < 0) for (let i = 0; i < M.n.length; i++) M.n[i] *= -1;
  return settle(M);
}
const prof = (pts, n = 5) => curve(pts, (pts.length - 1) * n);

const FRONT = halfCurve([[0, -2.130], [0.26, -2.122], [0.46, -2.086], [0.60, -2.012], [0.695, -1.905], [0.750, -1.790], [0.779, -1.690], [0.789, -1.625], [0.7935, -1.577]], 24);
const BACK = halfCurve([[0, 2.128], [0.26, 2.120], [0.46, 2.088], [0.60, 2.028], [0.700, 1.940], [0.760, 1.835], [0.796, 1.720], [0.816, 1.610], [0.824, 1.540]], 24);

function bumpers() {
  const long = (path) => even(path).length3;
  // ---- front: a shelf, a face with a rubber strip, and a valance under it
  {
    const L = long(FRONT), soft = 1 - 0.086 / L, last = 1 - 0.020 / L;
    const face = prof([[-0.150, 0.531], [-0.070, 0.530], [-0.026, 0.525], [-0.006, 0.510], [0, 0.488], [0.001, 0.440], [0, 0.395], [-0.004, 0.365], [-0.014, 0.345], [-0.034, 0.334], [-0.060, 0.331]]);
    strip(FRONT, face, 0.424, 0.380, 0, soft);
    add('trim', bar(FRONT, face.map(([o, y]) => [o - 0.004, y]), 48, { m: ID.RUBBER, from: soft, to: last, bulge: (u, v) => 0.006 * Math.cos(u * TAU * 4) * smooth(0, 0.12, v) }), { to: 2 });
    const V = prof([[-0.058, 0.338], [-0.052, 0.322], [-0.056, 0.290], [-0.070, 0.245], [-0.095, 0.205], [-0.135, 0.182], [-0.20, 0.172]]);
    add('paint', bar(FRONT, V, 70), { w: 1.0 });
    // The line of shade between the two.
    add('trim', bar(FRONT, [[-0.064, 0.345], [-0.064, 0.325]], 40, { m: ID.UNDER, to: soft }), { to: 1, w: 0.3 });
    // Indicators, let into the face under the headlamps.
    const P = even(FRONT);
    const uAt = (x) => { let lo = 0, hi = 0.9; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (P(m)[0] < x) lo = m; else hi = m; } return lo; };
    lampOn(bar.point(FRONT, face), uAt(0.468), uAt(0.662), 0.436, 0.500, ID.L_BLINK, { to: 3 });
    lampOn(bar.point(FRONT, V), uAt(0.335), uAt(0.500), 0.232, 0.306, ID.L_FOG, { to: 1, proud: 0.010 });
    // The long slot in the middle that feeds the oil cooler.
    const slot = bar.point(FRONT, V);
    add('trim', laid((a, b) => slot(a * uAt(0.235), lerp(0.226, 0.262, b), 0.006), 20, 4, ID.UNDER), { to: 2, w: 1.4, name: 'slot' });
  }
  // ---- back
  {
    const L = long(BACK), soft = 1 - 0.070 / L;
    const face = prof([[-0.190, 0.607], [-0.090, 0.604], [-0.030, 0.599], [-0.007, 0.586], [0, 0.562], [0.001, 0.500], [0, 0.440], [-0.005, 0.405], [-0.018, 0.384], [-0.042, 0.374], [-0.075, 0.372]]);
    strip(BACK, face, 0.484, 0.438, 0.375, soft);
    add('trim', bar(BACK, face.map(([o, y]) => [o - 0.004, y]), 48, { m: ID.RUBBER, from: soft, bulge: (u, v) => 0.006 * Math.cos(u * TAU * 4) * smooth(0, 0.12, v) }), { to: 2 });
    // The gap it leaves to the body, so that it may be pushed in.
    const round = roundTo(0.604, (p) => p[2] > 1.74);
    add('trim', laid((u, v) => tailRound(lerp(0.598, 0.611, v), round * u, 0.0028), 20, 1, ID.UNDER), { to: 2, w: 0.8 });
    const P = even(BACK);
    const uAt = (x) => { let lo = 0, hi = 0.9; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (P(m)[0] < x) lo = m; else hi = m; } return lo; };
    // Two rubber blocks either side of the plate, with its lamps in them.
    add('trim', place(block(0.072, 0.150, 0.072, 0.014, { m: ID.RUBBER, seg: 3 }), 0.335, 0.498, 2.128), { to: 2 });
    add('lens', place(block(0.006, 0.030, 0.034, 0.002, { m: ID.L_BACK, seg: 1 }), 0.298, 0.545, 2.136), { to: 0 });
    // The plate: nothing is written on it.
    add('trim', place(block(0.520, 0.112, 0.006, 0.003, { m: ID.PLATE, seg: 1 }), 0, 0.492, 2.1365), { to: 2, sym: false });
    add('trim', place(box(0.520, 0.112, 0.008, ID.PLATE), 0, 0.492, 2.1365), { only: [3], as: true, sym: false });
    add('trim', place(box(1.20, 0.13, 0.50, ID.UNDER), 0, 0.33, 1.84), { only: [3], as: true, sym: false });
    add('trim', place(block(0.536, 0.128, 0.006, 0.004, { m: ID.BLACK, seg: 1 }), 0, 0.492, 2.1335), { to: 1, sym: false });
    // Under it the dark tail of the engine bay, and the pipe.
    add('trim', bar(BACK, prof([[-0.075, 0.376], [-0.085, 0.345], [-0.13, 0.305], [-0.22, 0.285], [-0.40, 0.280]]), 40, { m: ID.UNDER, to: 0.97 }), { w: 0.5 });
    const pipe = (pts, n) => { const M = lathe(pts, n, { m: (r, y) => (y < -0.011 && r < 0.0268 ? ID.UNDER : ID.STEEL) }); for (let i = 0; i < M.m.length; i++) M.p[i * 3] *= 1.35; return place(M, -0.495, 0.272, 2.020, Math.PI / 2, 0, 0); };
    // The silencer, lying across behind the engine.
    add('trim', place(lathe([[0, -0.36], [0.070, -0.355], [0.088, -0.335], [0.088, 0.335], [0.070, 0.355], [0, 0.36]].map(([r, y]) => [r, y]), 20, { m: ID.STEEL }), -0.10, 0.285, 1.845, 0, 0, Math.PI / 2), { to: 1, sym: false, w: 0.7 });
    add('trim', pipe([[0.031, -0.17], [0.031, 0.0], [0.0295, 0.0025], [0.027, 0.0], [0.0265, -0.012], [0.026, -0.12], [0, -0.12]], 24), { only: [0], as: true, sym: false });
    add('trim', pipe([[0.031, -0.17], [0.031, 0.0], [0.0265, 0.0], [0.026, -0.012], [0, -0.06]], 10), { only: [1], as: true, sym: false });
    add('trim', place(box(0.075, 0.055, 0.20, ID.BLACK), -0.495, 0.268, 1.960), { only: [2], as: true, sym: false });
  }
}
/**
 * A bumper with its rubber strip let in between heights y1 and y0, from x0 out.
 * Paint and rubber are one skin that shares its edges, so that however few
 * triangles are left the one cannot sink into the other.
 */
function strip(path, face, y1, y0, x0, to) {
  const lo = face.findIndex(([, y], i) => i > 0 && y < y1), P = even(path);
  const at = (y) => { for (let i = lo - 1; i < face.length - 1; i++) { const [a, b] = [face[i], face[i + 1]]; if (a[1] >= y && b[1] <= y) return [lerp(a[0], b[0], (a[1] - y) / (a[1] - b[1] || 1)), y]; } return face[face.length - 1]; };
  const A = at(y1), B = at(y0);
  const top = [...face.filter(([, y], i) => i < lo || y > y1 + 1e-4).filter(([, y]) => y > y1 + 1e-4), A], low = [B, ...face.filter(([, y], i) => i > lo && y < y0 - 1e-4)];
  let u0 = 0;
  if (x0) { let a = 0, b = 0.9; for (let i = 0; i < 30; i++) { const m = (a + b) / 2; if (P(m)[0] < x0) a = m; else b = m; } u0 = a; }
  const mid = [A, [A[0] + 0.0085, y1 - 0.0025], [A[0] + 0.0115, y1 - 0.0090], [B[0] + 0.0115, y0 + 0.0090], [B[0] + 0.0085, y0 + 0.0025], B];
  const pieces = [[top, 0, to, 0], [low, 0, to, 0]];
  if (x0) pieces.push([face.filter(([, y]) => y < y1 - 1e-4 && y > y0 + 1e-4).length ? [A, ...face.filter(([, y]) => y < y1 - 1e-4 && y > y0 + 1e-4), B] : [A, B], 0, u0, 0]);
  pieces.push([mid, u0, to, ID.RUBBER]);
  // Every piece is cut at the same stations, or their edges would not meet.
  const N = 90, n0 = Math.max(1, Math.round((N * u0) / to));
  const stations = [...Array(n0 + 1)].map((_, i) => (u0 * i) / n0).concat([...Array(N - n0)].map((_, i) => lerp(u0, to, (i + 1) / (N - n0))));
  const M = join(pieces.map(([p, a, b, m]) => bar(path, p, 0, { m, stations: stations.filter((u) => u >= a - 1e-9 && u <= b + 1e-9) })));
  add('paint', M, { w: 1.4, name: 'bumper' });
}
/** A point on a bar by how far along, what height, and how far out. */
bar.point = (path, profile) => {
  const P = even(path), e = 3e-3;
  return (u, y, out = 0) => {
    const a = P(Math.max(0, u - e)), b = P(Math.min(1, u + e)), p = P(u);
    const t = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(...t) || 1, s = p[1] < 0 ? 1 : -1;
    const n = u < e ? [0, -s] : [(t[1] / l) * s, (-t[0] / l) * s];
    let o = 0;
    for (let i = 1; i < profile.length; i++) {
      const [o0, y0] = profile[i - 1], [o1, y1] = profile[i];
      if ((y0 - y) * (y1 - y) <= 0 && y0 !== y1) { o = lerp(o0, o1, (y - y0) / (y1 - y0)); }
    }
    return [Math.max(0, p[0] + n[0] * (o + out)), y, p[1] + n[1] * (o + out)];
  };
};
/** A sheet whose outside is away from the middle of the car. */
function box(w, h, d, m) {
  const M = mesh();
  for (const [n, a, b] of [[[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]]]) {
    const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) => vertex(M, [0, 1, 2].map((c) => (n[c] + a[c] * s + b[c] * t) * [w, h, d][c] / 2), n, m));
    M.tri.push(q[0], q[1], q[2], q[0], q[2], q[3]);
  }
  return settle(M);
}
function laid(fn, nu, nv, m, o = {}) {
  const M = sheet(fn, nu, nv, { m, ...o });
  let d = 0;
  for (let i = 0; i < M.m.length; i++) { const p = at(M, i), n = nat(M, i); d += n[0] * p[0] + n[1] * (p[1] - 0.4) + n[2] * p[2]; }
  if (d < 0) for (let i = 0; i < M.n.length; i++) M.n[i] *= -1;
  return settle(M);
}
/**
 * A rectangular lamp on a surface point(u, y, out): a lens with rounded edges,
 * clear of the surface everywhere or the bumper comes through it, and a rubber
 * frame round it, which is made with the sides it should have: thinned, a frame
 * six millimetres wide turns into teeth.
 */
function lampOn(point, u0, u1, y0, y1, id, { to = 3, proud = 0.009 } = {}) {
  const edge = (a) => { const t = clamp(Math.min(a, 1 - a) / 0.09, 0, 1); return Math.sqrt(1 - (1 - t) * (1 - t)); };
  add('lens', laid((a, b) => point(lerp(u0, u1, a), lerp(y0, y1, b), 0.0035 + (proud - 0.0035) * edge(a) * edge(b)), 22, 12, id), { to });
  const k = (u1 - u0) * 0.030, h = 0.0055;
  const frame = (n, rows) => {
    const at2 = (t) => { const q = t * (2 * n + 2); return q < n ? [q / n, 0] : q < n + 1 ? [1, q - n] : q < 2 * n + 1 ? [1 - (q - n - 1) / n, 1] : [0, 1 - (q - 2 * n - 1)]; };
    const M = sheet((t, v) => { const [a, b] = at2(t % 1), [w, o] = rows[Math.round(v * (rows.length - 1))]; return point(lerp(u0, u1, a) + (a * 2 - 1) * k * w, lerp(y0, y1, b) + (b * 2 - 1) * h * w, o); }, 2 * n + 2, rows.length - 1, { m: ID.RUBBER });
    let d = 0;
    for (let i = 0; i < M.m.length; i++) { const p = at(M, i), q = nat(M, i); d += q[0] * p[0] + q[2] * p[2]; }
    if (d < 0) for (let i = 0; i < M.n.length; i++) M.n[i] *= -1;
    return settle(M);
  };
  add('trim', frame(10, [[1, -0.002], [1, 0.0042], [0.4, 0.0056], [-0.35, 0.0048], [-0.5, 0.001]]), { only: [0], as: true, w: 0.7 });
  add('trim', frame(4, [[1.1, -0.003], [0.9, 0.0060], [-0.4, 0.0050]]), { only: [1], as: true, w: 0.7 });
}

/* ------------------------------------------------------------- lamps, grille */

function lamps() {
  const tilt = (M) => place(M, LAMP.x, LAMP.y, LAMP.z, -Math.PI / 2 + LAMP.lean * 0.55, 0, 0);
  // The ring, the glass in it, and the painted nacelle they are set in.
  const ring = [[0.1060, -0.030], [0.1075, -0.004], [0.1068, 0.007], [0.1030, 0.0135], [0.0970, 0.0150], [0.0915, 0.0110], [0.0885, 0.0020]];
  const dome = (seg, n, only) => {
    const M = sheet((u, v) => { const r = 0.0900 * v, a = u * TAU; return [Math.cos(a) * r, 0.005 + 0.020 * (1 - v * v), Math.sin(a) * r]; }, seg, n, { m: ID.L_HEAD, closeU: true });
    for (let i = 0; i < M.m.length; i++) if (M.n[i * 3 + 1] < 0) for (let k = 0; k < 3; k++) M.n[i * 3 + k] *= -1;
    add('lens', tilt(settle(M)), { only, as: true, name: 'headlamp' });
  };
  add('trim', tilt(lathe(ring, 48, { m: ID.CHROME })), { only: [0], as: true, name: 'ring' });
  add('trim', tilt(lathe([[0.1070, -0.022], [0.1065, 0.009], [0.0970, 0.0155], [0.0885, 0.0030]], 24, { m: ID.CHROME })), { only: [1], as: true, name: 'ring' });
  add('trim', tilt(lathe([[0.1075, -0.010], [0.0990, 0.0155], [0.0885, 0.0030]], 12, { m: ID.CHROME })), { only: [2], as: true, name: 'ring' });
  dome(48, 6, [0]); dome(24, 2, [1]); dome(12, 1, [2]); dome(8, 1, [3]);
  const pod = tilt(lathe([[0.1035, -0.090], [0.1040, -0.030], [0.1030, -0.008]], 48));
  // Its far end goes under the wing: left standing, it is a spike behind the lamp.
  for (let i = 0; i < pod.m.length; i++) { const p = at(pod, i), f = p[2] > LAMP.z + 0.045 && topAt(p[0], p[2]); if (f) pod.p[i * 3 + 1] = Math.min(p[1], f.p[1] - 0.010); }
  add('paint', settle(pod), { to: 2 });

  // Under the lamp: the front of the wing, going down behind the bumper.
  const hole = (a) => [LAMP.x + 0.1015 * Math.cos(a), LAMP.y + 0.1015 * Math.sin(a) * Math.cos(LAMP.lean), LAMP.z + 0.1015 * Math.sin(a) * Math.sin(LAMP.lean)];
  const rim = even([...Array(24)].map((_, i) => skin(0, lerp(0.36, 0.28, i / 23))).concat([[0.455, 0.47, -1.99], [0.56, 0.455, -2.0], [0.655, 0.45, -1.975]], [...Array(24)].map((_, i) => skin(0, lerp(0.94, 0.70, i / 23)))));
  add('paint', laid((u, v) => { const a = lerp(Math.PI * 0.94, TAU + 0.02, u), A = hole(a), B = rim(u); return A.map((c, k) => lerp(c, B[k], v)); }, 40, 5, 0), { to: 3 });

  // ---- the strip across the back
  const Y0 = 0.616, Y1 = 0.712;
  const Y = (v, k = 0) => lerp(Y0, lerp(Y1, Y1 - 0.016, k), v);           // it narrows a little round the corner
  const xy = (x) => (y) => roundTo(y, (p) => p[0] < x);
  const last = (d) => (y) => roundTo(y, (p) => p[2] > 1.742 + d + (0.66 - y) * 0.45);
  const memo = (f) => { const m = new Map(); return (y) => { const k = Math.round(y * 1e5); if (!m.has(k)) m.set(k, f(y)); return m.get(k); }; };
  const piece = (from, to2, W, id, { to = 3, n = 16, k0 = 0, k1 = 0 } = {}) => {
    const A = from ? memo(from) : () => 0, E = memo(to2);
    const lip = (t, size) => { const q = clamp(Math.min(t, 1 - t) * size / 0.010, 0, 1); return Math.sqrt(1 - (1 - q) * (1 - q)); };
    add('lens', laid((u, v) => { const y = Y(v, lerp(k0, k1, u)); return tailRound(y, lerp(A(y), E(y), u), 0.004 + 0.011 * Math.min(from ? lip(u, W) : lip(0.5 + u * 0.5, W * 2), lip(v, Y1 - Y0))); }, n, 12, id), { to });
  };
  piece(null, xy(0.488), 0.488, ID.L_RED, { n: 26 });
  piece(xy(0.4905), xy(0.5525), 0.060, ID.L_BACK);
  piece(xy(0.555), xy(0.640), 0.085, ID.L_TAIL, { n: 14, k1: 0.3 });
  piece(xy(0.6425), last(0), 0.110, ID.L_BLINK, { n: 20, k0: 0.3, k1: 1 });
  const end = memo(last(-0.006));
  const seal = (nu, nv, proud, o) => add('trim', laid((u, v) => { const y = lerp(Y0 - 0.0055, Y1 + 0.0055 - 0.016 * smooth(0.75, 1, u), v); return tailRound(y, end(y) * u, proud * clamp(Math.min((1 - u) * 2, v, 1 - v) * 12, 0, 1) - 0.001); }, nu, nv, ID.RUBBER), o);
  seal(50, 14, 0.0065, { only: [0], w: 0.8 });
  // The fewer triangles the skin has, the further out a thing must stand to be clear of it.
  seal(14, 4, 0.0095, { only: [1], as: true });

  // ---- the grille in the engine lid: a pit, and bars across it
  add('trim', laid((u, v) => off(topAt(u * (GRILLE.x + 0.004), lerp(GRILLE.z0 - 0.004, GRILLE.z1 + 0.004, v)), -0.030), 10, 8, ID.UNDER), { to: 3, w: 0.5 });
  const wall = [];
  for (let i = 0; i <= 60; i++) {
    const t = i / 60;
    // Round the opening from its front middle to its back middle.
    const pts = [[0, GRILLE.z0], [GRILLE.x - GRILLE.r, GRILLE.z0], ...[1, 2, 3, 4, 5].map((k) => { const a = (k / 5) * Math.PI / 2; return [GRILLE.x - GRILLE.r + Math.sin(a) * GRILLE.r, GRILLE.z0 + GRILLE.r - Math.cos(a) * GRILLE.r]; }), ...[0, 1, 2, 3, 4, 5].map((k) => { const a = (k / 5) * Math.PI / 2; return [GRILLE.x - GRILLE.r + Math.cos(a) * GRILLE.r, GRILLE.z1 - GRILLE.r + Math.sin(a) * GRILLE.r]; }), [0, GRILLE.z1]];
    wall.push(even(pts)(t));
  }
  const W = even(wall), lip = even([[0.0005, 0.0075], [0.0040, 0.0050], [0.0042, 0.0], [0.002, -0.004], [-0.032, -0.004]]);
  add('trim', settle(sheet((u, v) => { const [x, z] = W(u), f = topAt(x, z); const [k, s] = lip(v); const q = off(f, k); const c = [0, (GRILLE.z0 + GRILLE.z1) / 2], l = Math.hypot(x - c[0], z - c[1]) || 1; return [Math.max(0, q[0] + ((x - c[0]) / l) * s), q[1], q[2] + ((z - c[1]) / l) * s]; }, 60, 10, { m: ID.BLACK })), { only: [0], w: 0.8 });
  add('trim', settle(sheet((u, v) => { const [x, z] = W(u), q = off(topAt(x, z), lerp(0.004, -0.030, v)); return [Math.max(0, q[0] - (x > 0.02 ? 0.002 * v : 0)), q[1], q[2]]; }, 16, 1, { m: ID.BLACK })), { only: [1], as: true });
  const bars = 13, slat = even([[-0.0085, -0.012], [-0.0060, -0.0005], [-0.0040, 0.0010], [0.0035, -0.0015], [0.0055, -0.0035], [0.0020, -0.0125]]);
  for (let j = 0; j < bars; j++) {
    const z = lerp(GRILLE.z0 + 0.012, GRILLE.z1 - 0.012, j / (bars - 1));
    const half = GRILLE.x - 0.002 - Math.max(0, GRILLE.r - Math.min(z - GRILLE.z0, GRILLE.z1 - z)) * 0.55;
    // Each is a slat leaning back, its front edge the higher.
    add('trim', laid((u, v) => { const q = slat(v); return off(topAt(half * u, z + q[0]), q[1]); }, 10, 10, ID.SLAT), { only: [0], w: 0.9 });
  }
  // Bars a centimetre apart shimmer on a phone: there they are drawn on one sheet,
  // by the shader, which knows when they have become too small to tell apart.
  add('trim', laid((u, v) => off(topAt(u * GRILLE.x, lerp(GRILLE.z0, GRILLE.z1, v)), 0.0012), 4, 3, ID.BARS), { only: [1], as: true });
  add('trim', laid((u, v) => off(topAt(u * GRILLE.x, lerp(GRILLE.z0, GRILLE.z1, v)), -0.006), 8, 6, ID.VINYL), { to: -2, w: 0.5 });
}

/* ------------------------------------------------------- glass and its frame */

/** A point on the windscreen: u across -1..1, v up 0..1, `o` out of it. */
export function screen(u, v, o = 0) {
  const P = (a, b) => {
    const x0 = a * 0.655, z0 = screenBase(x0);
    const x1 = a * 0.535, z1 = -0.130 + 0.080 * a * a;
    const y0 = topAt(Math.abs(x0), z0).p[1] + 0.004, y1 = 1.258 - 0.022 * a * a;
    const belly = 0.014 * (1 - (2 * b - 1) ** 2);
    return [lerp(x0, x1, b), lerp(y0, y1, b) + belly * 0.7, lerp(z0, z1, b) - belly * 0.7];
  };
  const p = P(u, v);
  if (!o) return p;
  const e = 1e-3, a = vec.sub(P(u + e, v), P(u - e, v)), b = vec.sub(P(u, v + e), P(u, v - e));
  const n = vec.unit(vec.cross(b, a));
  return vec.add(p, n, o);
}

function glass() {
  // `a` carries how near the edge a point is: that is where glass is green.
  const pane = sheet((u, v) => screen(u * 2 - 1, v), 30, 14, {});
  for (let i = 0; i < pane.m.length; i++) { const u = Math.floor(i / 15) / 30, v = (i % 15) / 14; pane.a[i] = clamp(Math.min(u, 1 - u) * 1.25, 0, 1) < 0.045 || Math.min(v, 1 - v) < 0.08 ? 0 : 1; }
  add('glass', settle(pane), { sym: false });
  // Frame: the two pillars and the rail across the top, one slim black hoop.
  const hoop = [];
  for (let i = 0; i <= 10; i++) hoop.push(screen(1.018, lerp(-0.02, 0.93, i / 10)));
  for (let i = 0; i <= 3; i++) { const a = (i / 3) * Math.PI / 2; hoop.push(screen(1.018 - 0.060 * (1 - Math.cos(a)) * 1.0, 0.95 + 0.055 * Math.sin(a))); }
  for (let i = 1; i <= 9; i++) hoop.push(screen(0.958 * (1 - i / 9), 1.005));
  // Deep fore and aft, narrow across: seen from in front it is a line.
  const H = rod(curve(hoop, 120), 0.0155, 14, { m: ID.BLACK, up: [0, 0, 1], caps: false });
  for (let i = 0; i < H.m.length; i++) if (H.p[i * 3] < 0) H.p[i * 3] = 0;
  add('trim', H, { only: [0, 1], w: 1.1 });
  // From further off a hoop folds up into nothing before it gets cheap, so it is made cheap.
  const thin = (steps, sides, r2) => { const M = rod([...[0, 0.45, 0.93].slice(steps > 2 ? 0 : 1).map((v) => screen(1.018, steps > 2 ? v : v === 0.45 ? 0 : v)), screen(0.965, 1.0), ...(steps > 2 ? [screen(0.5, 1.005)] : []), screen(0, 1.005)], r2, sides, { m: ID.BLACK, up: [0, 0, 1], caps: false }); for (let i = 0; i < M.m.length; i++) if (M.p[i * 3] < 0) M.p[i * 3] = 0; return M; };
  add('trim', thin(3, 5, 0.0165), { only: [2], as: true }); add('trim', thin(2, 3, 0.021), { only: [3], as: true });
  add('trim', rod([...Array(18)].map((_, i) => screen(lerp(0, 1.0, i / 17), -0.012, 0.002)), 0.0125, 8, { m: ID.RUBBER, caps: false }), { to: 2, w: 0.7 });
  // The inner rail the hood clips to.
  add('trim', rod([...Array(12)].map((_, i) => { const p = screen(lerp(0, 0.93, i / 11), 0.985); return [p[0], p[1] - 0.006, p[2] + 0.018]; }), 0.011, 8, { m: ID.VINYL, caps: false }), { to: 1, w: 0.6 });
  // Quarter-light: a small fixed pane and the post behind it.
  const foot = [0.690, 0.904, -0.120], head = screen(1.02, 0.80, 0);
  const front = [screen(1.03, 0.03), head];
  const q = mesh();
  const n = vec.unit(vec.cross(vec.sub(foot, front[0]), vec.sub(head, front[0])));
  const N = n[0] < 0 ? n.map((c) => -c) : n;
  for (const p of [front[0], foot, head]) { const i = vertex(q, p, N, 0); q.a[i] = 0.35; }
  q.tri.push(0, 1, 2);
  add('glass', settle(q), {});
  add('trim', rod([foot, vec.add(foot, vec.sub(head, foot), 0.5), head], 0.0075, 8, { m: ID.BLACK, per: 2 }), { to: 2 });
  add('trim', rod([front[0], [0.683, 0.902, -0.25], foot], 0.0075, 6, { m: ID.RUBBER, per: 3 }), { to: 1 });

  // ---- wipers, parked along the foot of the glass
  for (const [u0, u1, pu] of [[-0.90, -0.16, -0.30], [-0.06, 0.66, 0.42]]) {
    add('trim', rod([...Array(9)].map((_, i) => screen(lerp(u0, u1, i / 8), 0.062, 0.010)), 0.0042, 5, { m: ID.BLACK, flat: 1.7 }), { to: 1, sym: false });
    const um = (u0 + u1) / 2;
    add('trim', rod([screen(pu, -0.055, 0.004), screen(pu - 0.02, -0.02, 0.020), screen(lerp(pu, um, 0.5), 0.025, 0.022), screen(um, 0.064, 0.016)], (t) => 0.0062 - 0.003 * t, 6, { m: ID.BLACK, per: 4 }), { to: 1, sym: false });
    add('trim', rod([screen(pu, -0.070, -0.006), screen(pu, -0.050, 0.012)], 0.010, 10, { m: ID.BLACK }), { to: 0, sym: false });
  }
  // ---- the cowl: the dark slatted intake between lid and glass
  const cz = (x) => screenBase(x) - 0.100;
  add('trim', laid((u, v) => off(topAt(u * 0.215, cz(u * 0.215) + lerp(-0.026, 0.026, v)), 0.0015), 14, 6, ID.UNDER), { to: 2, w: 0.7 });
  for (let j = 0; j < 5; j++) add('trim', laid((u, v) => off(topAt(u * 0.212, cz(u * 0.212) + lerp(-0.022, 0.018, j / 4) + v * 0.0055), 0.0015 + 0.0035 * v), 10, 2, ID.BLACK), { to: 0 });

  // ---- the mirror inside, and the sun visors
  const t = screen(0, 0.90);
  add('trim', place(block(0.215, 0.055, 0.022, 0.010, { m: ID.BLACK, seg: 2 }), 0.0, t[1] - 0.020, t[2] + 0.068, 0.10), { to: 1, sym: false });
  add('trim', place(colour(plate(roundRect(0.200, 0.043, 0.010)), ID.MIRROR), 0.0, t[1] - 0.019, t[2] + 0.0797, 0.10), { to: 1, sym: false });
  add('trim', rod([[0, t[1] - 0.012, t[2] + 0.060], screen(0, 0.97, -0.008)], 0.006, 6, { m: ID.BLACK }), { to: 0, sym: false });

  // ---- door mirrors: a flag on a small foot
  const mx = 0.832, my = 0.995, mz = -0.285;
  const pod = block(0.158, 0.098, 0.068, 0.030, { seg: 4, div: 8 });
  bend(pod, ([x, y, z]) => { const k = z < 0 ? 1 - 0.24 * (z / 0.035) ** 2 : 1; return [x * k * (1 - 0.05 * y / 0.05), y * k, z]; });
  add('paint', place(pod, mx, my, mz, 0, -0.16, 0), { to: 3 });
  add('trim', place(colour(plate(roundRect(0.136, 0.076, 0.020)), ID.MIRROR), mx - 0.0056, my, mz + 0.0362, 0, -0.16, 0), { to: 1 });
  add('trim', bend(place(block(0.050, 0.090, 0.085, 0.010, { m: ID.BLACK, seg: 2, div: 4 }), 0.735, 0.932, -0.290), ([x, y, z]) => [x + (y - 0.90) * 0.55, y, z + (y - 0.90) * 0.1]), { to: 2 });
}
function roundRect(w, h, r, n = 5) {
  const o = [];
  for (const [cx, cy, a0] of [[w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, 1], [-w / 2 + r, -h / 2 + r, 2], [w / 2 - r, -h / 2 + r, 3]]) for (let i = 0; i <= n; i++) { const a = (a0 + i / n) * Math.PI / 2; o.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
  return o;
}

/* -------------------------------------------------------- trim on the flanks */

function flanks() {
  // Sills: black, tucked under the doors.
  const S = prof([[0.002, 0.270], [0.005, 0.258], [0.004, 0.215], [-0.006, 0.182], [-0.030, 0.166], [-0.080, 0.160], [-0.160, 0.160]]);
  const zs = [AXLE_F + ARCH_F + 0.004, AXLE_R - ARCH_R - 0.004];
  const Q = even(S);
  const xs = [...Array(41)].map((_, i) => { const z = lerp(zs[0], zs[1], i / 40); return [z, sideAt(0.264, z).p[0]]; });
  const X = even(xs);
  add('trim', laid((u, v) => { const [z, x] = X(u), q = Q(v); return [x + q[0], q[1], z]; }, 24, 30, ID.BLACK), { only: [0, 1, 2], w: 0.9 });
  add('trim', laid((u, v) => { const [z, x] = X(u); return [x + [0.004, 0.0, -0.10][Math.round(v * 2)], [0.270, 0.190, 0.160][Math.round(v * 2)], z]; }, 2, 2, ID.BLACK), { only: [3], as: true });
  // Its two ends, where it meets the arches.
  // Door handle: a lifted bar with its button.
  const hy = 0.795;
  const Hx = (z, o) => { const f = sideAt(hy, z); return [f.p[0] + o, hy, z]; };
  add('trim', rod([Hx(0.185, -0.004), Hx(0.196, 0.016), Hx(0.225, 0.026), Hx(0.285, 0.027), Hx(0.325, 0.020), Hx(0.340, -0.004)], 0.0095, 10, { m: ID.BLACK, per: 5, up: [0, 1, 0], flat: 1.25 }), { to: 2 });
  add('trim', place(block(0.010, 0.030, 0.185, 0.0045, { m: ID.BLACK, seg: 2 }), Hx(0.262, 0.0)[0] + 0.0005, hy, 0.262, 0, 0.0, -0.18), { to: 1 });
  // The rubber along the top of the door that the window goes down into.
  const edge = [...Array(60)].map((_, i) => { const z = lerp(-0.405, 0.70, i / 59); return [z, topAt(0.713, z).p[1]]; });
  const E = even(edge);
  const pr = prof([[0.716, -0.002], [0.709, 0.0045], [0.700, 0.005], [0.692, 0.0035], [0.680, -0.002], [0.668, -0.018], [0.662, -0.045], [0.661, -0.100]]);
  const R = even(pr);
  add('trim', settleUp(sheet((u, v) => { const [z, y] = E(u), q = R(v); return [q[0], y + q[1], z]; }, 30, 24, { m: (u, v) => (v < 0.22 ? ID.RUBBER : ID.VINYL) })), { to: 2 });
  add('trim', settle(rod([...Array(14)].map((_, i) => { const z = lerp(-0.10, 0.62, i / 13); return [0.706, topAt(0.713, z).p[1] + 0.006, z]; }), 0.0028, 4, { m: ID.BLACK })), { to: 0 });
  // Tow eye cover, wing-top aerial: too small to miss, so left off.
}
const settleUp = (M) => { let d = 0; for (let i = 0; i < M.m.length; i++) d += M.n[i * 3 + 1]; if (d < 0) for (let i = 0; i < M.n.length; i++) M.n[i] *= -1; return settle(M); };

/* ------------------------------------------------------------- the folded roof */

function hood() {
  // A padded stack in a U: across behind the back seats and forward along the
  // quarters, thinning to nothing at the doors.
  const spine = halfCurve([[0, 0.985], [0.28, 0.975], [0.50, 0.930], [0.625, 0.835], [0.672, 0.720], [0.688, 0.615]], 20);
  const P = even(spine);
  const W = (u) => lerp(0.168, 0.026, smooth(0.30, 1.0, u)), H = (u) => lerp(0.108, 0.018, smooth(0.25, 1.0, u) ** 1.2);
  const f = (u, v) => {
    const p = P(u), e = 4e-3, a = P(Math.max(0, u - e)), b = P(Math.min(1, u + e));
    const t = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(...t) || 1, n = u < e ? [0, 1] : [-t[1] / l * -1, t[0] / l * -1].map((c) => -c);
    // Across it: a low loaf, flat underneath, steeper toward the driver.
    const g = lerp(-0.5, Math.PI + 0.5, v), c = Math.cos(g), s = Math.sin(g);
    const pw = (q, k) => Math.sign(q) * Math.abs(q) ** k;
    let w = pw(c, 0.72) * W(u), h = s > 0 ? pw(s, 0.62) * H(u) : s * 0.05;
    // Folds: the cloth hangs between the hoops under the cover.
    const fold = Math.sin(w / W(u) * 7.0 + Math.sin(u * 9) * 0.5) * 0.0042 * smooth(0, 0.3, s) * (1 - u * 0.7);
    h += fold + 0.003 * Math.sin(u * 31) * smooth(0.2, 0.6, s) * (1 - u);
    const x = p[0] + n[0] * w, z = p[1] + n[1] * w;
    const base = (topAt(clamp(Math.abs(x), 0, 0.70), clamp(z, 0.72, 1.3)) || { p: [0, 0.9, 0] }).p[1];
    return [Math.max(0, x), base - 0.004 + h, z];
  };
  add('trim', settleUp(sheet(f, 44, 40, { m: ID.CANVAS })), { to: 2, w: 2.2 });
  add('trim', settleUp(sheet((u, v) => f(u, lerp(0.10, 0.90, v)), 3, 3, { m: ID.CANVAS })), { only: [3], as: true });
  // The piping round the outside of its cover, and the studs that hold it down.
  const rim = (u, o) => { const q = f(u, 0.155), p = f(u, 0.09); return [q[0] + (p[0] - q[0]) * 0.5, Math.min(q[1], p[1]) + 0.004 + o, q[2] + (p[2] - q[2]) * 0.5]; };
  add('trim', rod([...Array(30)].map((_, i) => rim(i / 29 * 0.97, 0)), 0.0042, 5, { m: ID.VINYL, caps: false }), { to: 1, w: 0.7 });
  for (let i = 0; i < 6; i++) { const p = rim(0.08 + i * 0.15, 0.004); add('trim', place(lathe([[0.0065, -0.004], [0.0060, 0.002], [0.0035, 0.0038], [0, 0.0042]], 10, { m: ID.CHROME }), p[0], p[1] + 0.012, p[2], 0.2, 0, 0), { to: 0 }); }
}

/* ---------------------------------------------------------------- the cabin */

/** Short stitches along a line, each a sliver lying on the leather. */
function stitches(line, normal, n, { len = 0.0055, wide = 0.0011, lift = 0.0009 } = {}) {
  const P = even(line), M = mesh();
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n, a = P(u - 0.5 * len / P.length3), b = P(u + 0.5 * len / P.length3), c = P(u), nn = vec.unit(normal(c, u));
    const t = vec.unit(vec.sub(b, a)), s = vec.cross(t, nn);
    const q = [[a, 1], [a, -1], [b, -1], [b, 1]].map(([p, k]) => vertex(M, vec.add(vec.add(p, s, k * wide), nn, lift), nn, ID.THREAD));
    M.tri.push(q[0], q[1], q[2], q[0], q[2], q[3]);
  }
  return settle(M);
}

function seats() {
  const x0 = 0.335;
  const pitch = 0.300 / 6;
  /** What the upholsterer did to a flat cushion: pleats in the middle, a roll each side. */
  const work = (x, edge) => {
    const a = Math.abs(x);
    const chan = a < 0.150 ? 0.0085 * (1 - Math.abs(2 * (((x + 0.150) / pitch) % 1) - 1) ** 5) : 0;
    const roll = 0.040 * smooth(0.150, 0.205, a) * (1 - 0.55 * smooth(0.215, 0.250, a));
    const seam = -0.010 * Math.exp(-(((a - 0.156) / 0.0065) ** 2));
    return (chan + seam) * edge + roll;
  };
  const tone = (x) => (Math.abs(x) < 0.156 ? ID.LEATHER : ID.LEATHER2);
  // ---- the cushion
  const C = ([x, y, z]) => {
    const top = smooth(0.0, 0.05, y), e = smooth(0.245, 0.17, Math.abs(z));
    const nose = -0.030 * smooth(-0.12, -0.26, z) * top;
    return [x * (1 - 0.05 * smooth(0, -0.26, z)), y + work(x, e) * top + nose, z];
  };
  const toCar = (M) => place(M, x0, 0.425, 0.330, 0.13, 0, 0);
  const c = bend(block(0.500, 0.135, 0.520, 0.050, { seg: 6, div: 60, m: 0 }), C);
  for (let i = 0; i < c.m.length; i++) c.m[i] = tone(c.p[i * 3]);
  add('trim', toCar(split(c)), { only: [0, 1, 2], w: 0.8 });
  // ---- the back, one piece with its head rest
  const width = (y) => lerp(1, 0.56, smooth(0.11, 0.31, y)) * lerp(0.92, 1, smooth(-0.38, -0.12, y));
  const B = ([x, y, z]) => {
    const front = smooth(0.0, -0.045, z), e = smooth(0.235, 0.16, y) * smooth(-0.39, -0.33, y);
    const k = width(y);
    const head = smooth(0.20, 0.30, y);
    const curve2 = 0.030 * smooth(-0.15, -0.38, y) - 0.020 * Math.exp(-(((y + 0.18) / 0.13) ** 2));
    // Nothing an upholsterer makes has a flat back or a square top.
    const round = (x / 0.245) ** 2, crown = 0.042 * smooth(0.10, 0.385, y) * round, back = 0.040 * (z / 0.112 + 0.5) * round;
    return [x * k, y - crown, z - back - work(x, e) * front * (1 - head) + curve2 - 0.012 * head * front * (1 - (x / 0.25) ** 2) - 0.045 * smooth(0.10, 0.39, y)];
  };
  const toBack = (M) => place(M, x0, 0.770, 0.660, 0.300, 0, 0);
  const b = bend(block(0.490, 0.770, 0.112, 0.036, { seg: 6, div: 64, m: 0 }), B);
  for (let i = 0; i < b.m.length; i++) { const k = width(b.p[i * 3 + 1]); b.m[i] = b.p[i * 3 + 2] > 0.036 && Math.abs(b.p[i * 3]) < 0.185 && b.p[i * 3 + 1] < 0.10 ? ID.VINYL : b.p[i * 3 + 1] < 0.215 ? tone(b.p[i * 3] / k) : ID.LEATHER2; }
  add('trim', toBack(split(b)), { only: [0, 2], w: 2.2 });
  // Thinned to a phone's few hundred triangles it comes out chipped like flint, and
  // from behind it is half of what you see of the cabin. So there it is drawn
  // afresh, ring over ring, with the true normals of the real thing.
  const rows = [0, 0.10, 0.28, 0.46, 0.60, 0.70, 0.78, 0.86, 0.92, 0.965, 1], rp = (q, k) => Math.sign(q) * Math.abs(q) ** k;
  const turned = sheet((u, v) => {
    const a = u * TAU, t = clamp((v - 0.80) / 0.20, 0, 1), inward = (1 - t ** 3) ** 0.45 * lerp(0.55, 1, smooth(0, 0.06, v));
    return B([rp(Math.cos(a), 0.45) * 0.243 * inward, lerp(-0.385, 0.385, v), rp(Math.sin(a), 0.75) * 0.056 * inward]);
  }, 20, rows.length - 1, { closeU: true, sv: (t) => rows[Math.round(t * (rows.length - 1))], m: (u, v) => { const a = u * TAU, z = Math.sin(a), x = Math.abs(rp(Math.cos(a), 0.45)); return v > 0.10 && v < 0.62 && x < 0.70 ? (z > 0 ? ID.VINYL : v < 0.5 ? ID.LEATHER : ID.LEATHER2) : ID.LEATHER2; } });
  let outward = 0;
  for (let i = 0; i < turned.m.length; i++) outward += turned.n[i * 3] * turned.p[i * 3];
  if (outward < 0) for (let i = 0; i < turned.n.length; i++) turned.n[i] *= -1;
  add('trim', toBack(split(settle(turned))), { only: [1], as: true, clear: 0.05 });
  // A seat thirty metres off: a slab that narrows at the head, and the one you sit on.
add('trim', toBack(settle(bend(box(0.47, 0.77, 0.10, ID.LEATHER2), ([x, y, z]) => [x * (y > 0 ? 0.62 : 1), y, z - (y > 0 ? 0.045 : 0)]))), { only: [3], as: true });
  // And the dark of the cockpit under it, and the lid of the folded roof.
  add('trim', place(box(1.24, 0.02, 1.30, ID.BLACK), 0, 0.74, 0.18), { only: [3], as: true, sym: false });
  // ---- stitching either side of every seam
  const surfC = (x, z) => C([x, 0.0675, z]), surfB = (x, y) => B([x, y, -0.056]);
  for (const s of [-0.1635, 0.1635]) {
    add('trim', toCar(stitches([...Array(40)].map((_, i) => surfC(s, lerp(-0.215, 0.20, i / 39))), () => [0, 1, 0], 42)), { to: 0, w: 0.5 });
    add('trim', toBack(stitches([...Array(40)].map((_, i) => surfB(s, lerp(-0.33, 0.20, i / 39))), () => [0, 0, -1], 54)), { to: 0, w: 0.5 });
  }
  // Runners and the hinge at the side.
  add('trim', place(block(0.36, 0.05, 0.42, 0.008, { m: ID.UNDER, seg: 1 }), x0, 0.315, 0.33), { to: 1, w: 0.4 });
  for (const s of [-1, 1]) add('trim', place(lathe([[0.030, -0.010], [0.030, 0.006], [0.024, 0.011], [0, 0.012]], 16, { m: ID.BLACK }), x0 + s * 0.246, 0.440, 0.585, 0, 0, -s * Math.PI / 2), { to: 0, w: 0.5 });

  // ---- two tiny ones behind
  const rc = bend(block(0.330, 0.090, 0.300, 0.036, { seg: 4, div: 18 }), ([x, y, z]) => [x, y - 0.022 * (1 - (x / 0.165) ** 2) * smooth(0, 0.04, y) * smooth(0.15, 0.08, Math.abs(z)), z]);
  add('trim', place(colour(rc, ID.LEATHER), 0.245, 0.470, 0.855, 0.12, 0, 0), { to: 2, w: 0.5 });
  const rb = bend(block(0.330, 0.330, 0.070, 0.030, { seg: 4, div: 18 }), ([x, y, z]) => [x, y, z + 0.018 * (1 - (x / 0.165) ** 2) * smooth(0, -0.03, z)]);
  add('trim', place(colour(rb, ID.LEATHER), 0.245, 0.655, 0.985, 0.30, 0, 0), { to: 2, w: 0.5 });
}
/** Splits vertices along a change of surface number, so each keeps its own colour. */
function split(M) {
  const o = mesh(), map = new Map();
  for (let t = 0; t < M.tri.length; t += 3) {
    const T = [M.tri[t], M.tri[t + 1], M.tri[t + 2]], c = T.map((i) => M.m[i]);
    const m = c[0] === c[1] || c[0] === c[2] ? c[0] : c[1];
    o.tri.push(...T.map((i) => { const k = i * 64 + m; let q = map.get(k); if (q === undefined) { q = vertex(o, at(M, i), nat(M, i), m, M.w[i]); map.set(k, q); } return q; }));
  }
  return o;
}

function cabin() {
  const F = 0.232;
  // ---- the tub: floor, tunnel, kick panels, the wall behind
  const wall = (pts, z0, z1, m, n = 12, o = {}) => { const Q = even(pts); const M = sheet((u, v) => { const q = Q(v); return [q[0], q[1], lerp(z0, z1, u)]; }, n, 20, { m, ...o }); return M; };
  /** Nothing inside may come out through the bodywork. */
  const under = (M) => { for (let i = 0; i < M.m.length; i++) { const f = topAt(M.p[i * 3], M.p[i * 3 + 2]); if (f) M.p[i * 3 + 1] = Math.min(M.p[i * 3 + 1], f.p[1] - 0.016); } return M; };
  const inward = (M, c) => { for (let i = 0; i < M.m.length; i++) { const p = at(M, i), n = nat(M, i); if (vec.dot(n, vec.sub(c, p)) < 0) M.n.splice(i * 3, 3, -n[0], -n[1], -n[2]); } return settle(M); };
  const mid = [0.34, 0.62, 0.1];
  add('trim', inward(wall(prof([[0.085, 0.345], [0.112, 0.332], [0.124, 0.295], [0.130, 0.250], [0.155, F], [0.300, F], [0.480, F], [0.610, F], [0.648, 0.243], [0.664, 0.285], [0.666, 0.360]]), -0.86, 0.72, ID.CARPET, 16), mid), { to: 3, w: 0.5 });
  add('trim', settleUp(wall(prof([[0, 0.352], [0.050, 0.351], [0.085, 0.345]]), -0.60, 0.72, ID.CARPET)), { to: 2, w: 0.5 });
  // Toe board up to the dash, and the step up behind the seats.
  add('trim', inward(sheet((u, v) => { const q = even([[F, -0.66], [0.30, -0.78], [0.48, -0.84], [0.80, -0.80]])(v); return [lerp(0, 0.67, u), q[0], q[1]]; }, 4, 12, { m: ID.CARPET }), mid), { to: 2, w: 0.4 });
  add('trim', inward(under(sheet((u, v) => { const q = even([[F, 0.700], [0.420, 0.720], [0.432, 0.760], [0.440, 1.00], [0.60, 1.055], [0.90, 1.10]])(v); return [lerp(0, 0.70, u), q[0], q[1]]; }, 12, 30, { m: ID.CARPET })), [0.3, 0.8, 0.3]), { to: 3, w: 0.4 });
  // The quarters, and the boxes over the back wheels, which the small seats sit between.
  add('trim', inward(under(wall([[0.690, 0.900], [0.682, 0.80], [0.672, 0.60], [0.668, 0.25]], 0.52, 0.685, ID.VINYL, 4)), mid), { to: 3, w: 0.4 });
  add('trim', inward(under(wall(prof([[0.690, 0.900], [0.660, 0.800], [0.600, 0.745], [0.480, 0.735], [0.436, 0.690], [0.432, 0.480], [0.430, F]]), 0.680, 1.10, ID.VINYL, 8)), [0.2, 0.9, 0.6]), { to: 3, w: 0.4 });
  add('trim', inward(under(sheet((u, v) => [lerp(0.432, 0.690, u), lerp(F, lerp(0.74, 0.90, smooth(0.6, 1, u)), v), 0.683], 6, 6, { m: ID.VINYL })), mid), { to: 2, w: 0.4 });
  // And beside your feet, where the front wheel's box comes in.
  add('trim', inward(under(wall([[0.668, 0.895], [0.664, 0.60], [0.650, 0.25]], -0.88, -0.48, ID.CARPET, 8)), mid), { to: 3, w: 0.4 });

  // ---- door cards: leather, a pocket, an arm rest to pull it shut by
  const card = (y, z, o = 0) => [0.662 + 0.010 * Math.sin((y - 0.35) * 5.5) + o, y, z];
  add('trim', inward(sheet((u, v) => { const z = lerp(-0.50, 0.53, u), y = lerp(0.352, 0.868, v); const g = Math.exp(-(((y - 0.740) / 0.006) ** 2)) + Math.exp(-(((y - 0.560) / 0.006) ** 2)); return card(y, z, 0.005 * g); }, 20, 70, { m: (u, v, q) => (q[1] > 0.740 ? ID.VINYL : q[1] < 0.420 ? ID.CARPET : ID.LEATHER) }), mid), { to: 3, w: 0.6 });
  add('trim', place(bend(block(0.062, 0.060, 0.430, 0.022, { m: ID.LEATHER2, seg: 3, div: 8 }), ([x, y, z]) => [x * (1 - 0.35 * smooth(0.05, 0.215, Math.abs(z))), y + 0.012 * smooth(0, -0.2, z), z]), 0.632, 0.640, 0.180), { to: 2, w: 0.6 });
  add('trim', place(block(0.040, 0.150, 0.700, 0.016, { m: ID.LEATHER2, seg: 2, div: 4 }), 0.648, 0.430, 0.030), { to: 1, w: 0.5 });
  add('trim', rod([[0.652, 0.700, 0.020], [0.622, 0.702, 0.040], [0.620, 0.700, 0.120], [0.650, 0.698, 0.140]], 0.008, 8, { m: ID.BLACK, per: 4 }), { to: 0, w: 0.5 });
  add('trim', place(lathe([[0.062, 0], [0.060, 0.005], [0.052, 0.006]], 24, { m: ID.BLACK }), 0.655, 0.480, -0.395, 0, 0, Math.PI / 2), { to: 0, w: 0.4 });
  add('trim', stitches([...Array(30)].map((_, i) => { const p = card(0.729, lerp(-0.46, 0.50, i / 29)); return [p[0] - 0.0006, p[1], p[2]]; }), () => [-1, 0, 0], 100), { to: 0, w: 0.4 });

  // ---- dashboard: a shelf with a rolled lip, a hood over the dials
  const cowl = (x) => Math.exp(-(((x - HELM.x) / 0.262) ** 6));
  const dashZ = -0.318;
  const D = (x) => {
    const c = cowl(x), zb = screenBase(x) + 0.010, yb = 0.866 + 0.028 * (x / 0.655) ** 2;
    return prof([[yb, zb], [lerp(yb, 0.930, 0.62), lerp(zb, dashZ, 0.45)], [0.928 + c * 0.020, dashZ - 0.045], [0.930 + c * 0.024, dashZ - 0.008 + c * 0.022], [0.922 + c * 0.018, dashZ + 0.010 + c * 0.028], [0.907 + c * 0.014, dashZ + 0.006 + c * 0.024], [0.900 + c * 0.014, dashZ - 0.004], [0.862, dashZ - 0.005], [0.800, dashZ - 0.004], [0.782, dashZ + 0.004], [0.768, dashZ + 0.002], [0.700, dashZ - 0.025], [0.650, dashZ - 0.070], [0.630, dashZ - 0.130]], 4);
  };
  add('trim', orientZ(sheet((u, v) => { const x = lerp(-0.668, 0.668, u), q = even(D(x))(v); return [x, q[0], q[1]]; }, 46, 44, { m: ID.VINYL })), { to: 3, sym: false, w: 0.7 });
  // Five dials, each a little over its neighbour.
  const dial = (x, y, r, lift, from, sweep, ticks, needle, hands = 1) => {
    const z = dashZ + 0.002 + lift, turn = (M) => place(M, x, y, z, Math.PI / 2, 0, 0);
    const disc = (r1, n, m, up) => place(colour(plate([...Array(n)].map((_, i) => [Math.cos((i / n) * TAU) * r1, Math.sin((i / n) * TAU) * r1])), m), x, y, z + up);
    add('trim', join([
      turn(lathe([[r + 0.0060, -0.004], [r + 0.0055, 0.007], [r + 0.0026, 0.0090]], 28, { m: ID.BLACK })),
      turn(lathe([[r + 0.0026, 0.0090], [r + 0.0008, 0.0084], [r - 0.0005, 0.0015]], 28, { m: ID.CHROME })),
      disc(r, 28, ID.DIAL, 0.0016)]), { only: [0], as: true, sym: false, name: 'dial' });
    add('trim', join([disc(r + 0.0050, 12, ID.BLACK, 0.0030), disc(r + 0.0022, 12, ID.CHROME, 0.0045), disc(r, 12, ID.DIAL, 0.0060)]), { only: [1], as: true, sym: false, name: 'dial' });
    const q = [];
    for (let i = 0; i < ticks; i++) {
      const a = from + sweep * (i / (ticks - 1)), big = i % 2 === 0;
      const l = big ? 0.19 : 0.11, w = big ? 0.0011 : 0.0007;
      q.push(place(colour(plate([[r * (0.93 - l), -w], [r * 0.93, -w], [r * 0.93, w], [r * (0.93 - l), w]]), ID.MARK), x, y, z + 0.0021, 0, 0, a));
    }
    add('trim', join(q), { to: 0, sym: false, w: 0.6 });
    for (let h = 0; h < hands; h++) {
      add('trim', place(colour(plate([[-r * 0.12, -0.0016], [r * (h ? 0.5 : 0.74), -0.0006], [r * (h ? 0.5 : 0.74), 0.0006], [-r * 0.12, 0.0016]]), hands > 1 ? ID.MARK : ID.NEEDLE), x, y, z + 0.0034, 0, 0, needle + h * 2.1), { to: 0, sym: false, w: 1.2 });
      add('trim', place(lathe([[0.0062, 0], [0.0055, 0.003], [0, 0.0035]], 12, { m: ID.BLACK }), x, y, z + 0.0032, Math.PI / 2, 0, 0), { to: 0, sym: false, w: 0.6 });
    }
  };
  const hx = HELM.x, hy = 0.856;
  dial(hx, hy, 0.0590, 0.006, -0.9, 5.0, 17, 3.6);
  dial(hx - 0.110, hy, 0.0500, 0.003, 0.5, 2.2, 9, 1.9);
  dial(hx + 0.110, hy, 0.0530, 0.003, -0.9, 5.0, 15, 4.0);
  dial(hx - 0.203, hy - 0.001, 0.0430, 0.0, 0.5, 2.2, 7, 1.0);
  dial(hx + 0.204, hy - 0.001, 0.0430, 0.0, 0, TAU * 11 / 12, 12, 0.9, 2);
  // Vents, the lid of the glove box, a wireless with no name on it, and knobs.
  add('trim', place(block(0.200, 0.030, 0.006, 0.003, { m: ID.DIAL, seg: 1 }), 0.030, 0.884, dashZ + 0.0015), { to: 1, sym: false, w: 0.5 });
  for (let i = 0; i < 9; i++) add('trim', place(block(0.0022, 0.026, 0.008, 0.001, { m: ID.BLACK, seg: 1 }), -0.060 + i * 0.0225, 0.884, dashZ + 0.003), { to: 0, sym: false, w: 0.4 });
  add('trim', place(block(0.185, 0.052, 0.012, 0.004, { m: ID.BLACK, seg: 1 }), 0.030, 0.826, dashZ + 0.002), { to: 1, sym: false, w: 0.5 });
  add('trim', place(block(0.100, 0.018, 0.004, 0.002, { m: ID.DIAL, seg: 1 }), 0.030, 0.832, dashZ + 0.009), { to: 0, sym: false, w: 0.4 });
  for (const x of [-0.043, 0.103]) add('trim', place(lathe([[0.011, 0], [0.0105, 0.010], [0.008, 0.0125], [0, 0.0125]], 14, { m: ID.BLACK }), x, 0.826, dashZ + 0.008, Math.PI / 2, 0, 0), { to: 0, sym: false, w: 0.5 });
  add('trim', place(block(0.370, 0.118, 0.008, 0.004, { m: ID.VINYL, seg: 2 }), 0.405, 0.845, dashZ + 0.001), { to: 2, sym: false, w: 0.6 });
  add('trim', stitches([...Array(20)].map((_, i) => [lerp(-0.60, 0.60, i / 19), 0.779, dashZ + 0.0045]), () => [0, 0, 1], 110), { to: 0, sym: false, w: 0.4 });
  for (const [x, y] of [[hx - 0.255, 0.79], [hx + 0.235, 0.79], [hx + 0.275, 0.79]]) add('trim', place(lathe([[0.008, 0], [0.008, 0.016], [0.006, 0.019], [0, 0.019]], 12, { m: ID.BLACK }), x, y, dashZ - 0.002, Math.PI / 2, 0, 0), { to: 0, sym: false, w: 0.5 });

  // ---- column and its stalks
  const s = Math.sin(HELM.rake), k = Math.cos(HELM.rake);
  const down = (d, x = 0, y = 0) => [HELM.x + x, HELM.y - s * d * 1 + y, HELM.z - k * d];
  add('trim', rod([down(0.030), down(0.060), down(0.16), down(0.28)], (t) => 0.030 + 0.012 * smooth(0, 0.4, t), 14, { m: ID.BLACK, per: 3 }), { to: 2, sym: false, w: 0.7 });
  for (const q of [-1, 1]) add('trim', rod([down(0.070), down(0.064, q * 0.06, 0.005), down(0.050, q * 0.145, 0.020)], (t) => 0.0046 + 0.0025 * smooth(0.7, 1, t), 7, { m: ID.BLACK, per: 4 }), { to: 1, sym: false, w: 0.6 });

  // ---- pedals, hinged at the floor
  for (const [x, w, h] of [[-0.455, 0.058, 0.070], [-0.365, 0.058, 0.070], [-0.265, 0.044, 0.150]]) {
    add('trim', place(block(w, h, 0.012, 0.005, { m: ID.RUBBER, seg: 2 }), x, 0.355, -0.690, -0.55, 0, 0), { to: 1, sym: false, w: 0.5 });
    add('trim', rod([[x, 0.236, -0.640], [x, 0.300, -0.690], [x, 0.350, -0.700]], 0.008, 6, { m: ID.STEEL, per: 3 }), { to: 0, sym: false, w: 0.4 });
  }
  // ---- the gear lever in its boot, the handbrake, two heater levers
  add('trim', place(lathe([[0.052, 0], [0.050, 0.012], [0.040, 0.028], [0.030, 0.050], [0.020, 0.072], [0.013, 0.082]], 20, { m: ID.LEATHER2 }), 0, 0.350, -0.030), { to: 1, sym: false, w: 0.6 });
  add('trim', rod([[0, 0.41, -0.030], [0, 0.50, -0.016], [-0.004, 0.585, 0.010]], 0.0065, 8, { m: ID.STEEL, per: 4 }), { to: 1, sym: false, w: 0.7 });
  add('trim', place(lathe([[0.008, -0.012], [0.017, -0.004], [0.0225, 0.010], [0.0225, 0.022], [0.015, 0.034], [0, 0.037]], 18, { m: ID.BLACK }), -0.005, 0.592, 0.012, 0.25, 0, 0), { to: 1, sym: false, w: 0.8 });
  add('trim', rod([[0, 0.372, 0.300], [0, 0.400, 0.180], [0, 0.440, 0.085]], (t) => 0.010 + 0.005 * smooth(0.55, 0.7, t), 10, { m: ID.BLACK, per: 5 }), { to: 1, sym: false, w: 0.6 });
  for (const q of [-1, 1]) add('trim', rod([[q * 0.026, 0.358, 0.260], [q * 0.026, 0.395, 0.215]], 0.005, 6, { m: q < 0 ? ID.NEEDLE : ID.BLACK }), { to: 0, sym: false, w: 0.4 });

  // ---- the belly of it
  const slab = (w, h, d, y, z) => add('trim', place(box(w, h, d, ID.UNDER), 0, y, z), { to: 3, sym: false, w: 0.3, as: true, name: 'belly' });
  slab(1.30, 0.05, 1.66, 0.185, -0.085); slab(0.86, 0.06, 0.80, 0.215, -1.55); slab(0.90, 0.10, 0.90, 0.345, 1.48);
}
/** Turns a whole sheet so that it faces up and back, as what is in front of a driver does. */
const orientZ = (M) => { let d = 0; for (let i = 0; i < M.m.length; i++) d += M.n[i * 3 + 1] * 0.5 + M.n[i * 3 + 2]; if (d < 0) for (let i = 0; i < M.n.length; i++) M.n[i] *= -1; return settle(M); };

/* ------------------------------------------------- wheels, and the one you hold */

/**
 * A road wheel, axle along x, its face toward +x. The width is a front one's.
 * How: 0 as good as it gets, 1 for the phone's near model, 2 and 3 for those further
 * off. Rings cannot be folded away one at a time, so each is made with its own number.
 */
export function wheel(how = 0) {
  const R = WHEEL_R, out = [], only = [how], far = how === 3;
  how = Math.min(how, 2);
  const seg = (n) => (far ? 9 : Math.round(n * [1, 0.75, 0.27][how]));
  const addW = (M, last = 2, w = 1, as = false) => { if (how > last) return; for (let i = 0; i < M.w.length; i++) M.w[i] = w; out.push({ layer: 'wheel', M: tidy(M), to: 3, only, sym: false, as }); };
  const onX = (M) => place(M, 0, 0, 0, 0, 0, -Math.PI / 2);
  // ---- tyre: low, round in the shoulder, with grooves in the tread
  const T = ID.TYRE, groove = (x) => [[R, x + 0.0042], [R - 0.008, x], [R, x - 0.0042]];
  const line = [
    [[0.2110, 0.0930], [0.2300, 0.1005], [0.2560, 0.1040], [0.2830, 0.1022], [0.3020, 0.0930], [0.3130, 0.0765], [R, 0.0560], ...groove(0.022), ...groove(-0.022), [R, -0.0660], [0.3000, -0.0950], [0.2200, -0.0950]],
    [[0.2110, 0.0940], [0.2600, 0.1040], [0.2960, 0.0965], [R, 0.0640], [R, -0.0640], [0.3000, -0.0950]],
    [[0.2110, 0.0950], [0.2850, 0.1010], [R, 0.0700], [R, -0.0850], [0.12, -0.0850]],
  ][how];
  addW(onX(lathe(line.reverse(), seg(48), { m: T })), 2, 1.1, true);
  // ---- rim: a polished lip, the barrel behind it
  addW(onX(lathe([
    // Deep: it goes down past the ends of the petals, so that the line where the
    // black begins is a true circle whatever becomes of them.
    [[0.2130, 0.0935], [0.2136, 0.0962], [0.2105, 0.0982], [0.2010, 0.0965], [0.1965, 0.0915], [0.1930, 0.0740], [0.1860, 0.0620], [0.1770, 0.0585]],
    [[0.2130, 0.0970], [0.2000, 0.0960], [0.1925, 0.0720], [0.1770, 0.0590]],
    [[0.2130, 0.0975], [0.1900, 0.0900]],
  ][how], seg(48), { m: ID.POLISH })), 2, 1.2, true);
  // Seen at a slant the barrel is a bright ring as wide as the lip, unless it is in its own shade.
  if (how) addW(onX(lathe([[[0.1775, 0.0588], [0.1770, 0.0300]], [[0.1900, 0.0900], [0.1860, 0.0480]]][how - 1], seg(48), { m: ID.UNDER })), 2, 1, true);
  addW(onX(lathe([[0.1850, 0.0150], [0.1880, -0.0500], [0.1950, -0.0900]], 24, { m: ID.UNDER })), 0, 0.4, true);
  // ---- five petals, pressed out of one dish
  const wrap = (a) => { const q = TAU / 5; a = ((a % q) + q) % q; return a > q / 2 ? a - q : a; };
  const half = (r) => lerp(0.640, 0.360, smooth(0.070, 0.150, r));          // radians either side of a petal's middle
  const face = (r, a) => {
    const d = Math.abs(wrap(a)), h = half(r);
    const edge = smooth(h + 0.020 / Math.max(r, 0.05), h - 0.030 / Math.max(r, 0.05), d);     // 1 on the petal
    const dome = 0.0705 - 0.0060 * ((r - 0.095) / 0.07) ** 2 - 0.0035 * (d * r / 0.05) ** 2;
    const hub = smooth(0.060, 0.046, r);
    const pit = 0.040 - 0.006 * smooth(0.07, 0.17, r);
    const join2 = smooth(0.172, 0.190, r);
    return lerp(lerp(lerp(pit, dome, Math.max(edge, smooth(0.088, 0.070, r))), 0.0665, hub), 0.0540, join2);
  };
  if (how === 2) {
    // From this far: black petals over darkness, which is five wedges on a disc.
    const M = mesh(), n = [1, 0, 0];
    for (let i = 0; i < 5; i++) {
      const a = (i * TAU) / 5, P = (r, d, x) => [x, Math.cos(a + d) * r, Math.sin(a + d) * r];
      const q = [P(0.03, 0, 0.070), P(0.085, -0.50, 0.066), P(0.195, -0.33, 0.058), P(0.195, 0.33, 0.058), P(0.085, 0.50, 0.066)].map((p) => vertex(M, p, n, ID.PETAL));
      M.tri.push(q[0], q[2], q[1], q[0], q[3], q[2], q[0], q[4], q[3]);
    }
    addW(settle(M), 2, 1, true);
    addW(place(colour(plate([...Array(10)].map((_, i) => [Math.cos((i / 10) * TAU) * 0.195, Math.sin((i / 10) * TAU) * 0.195])), ID.UNDER), 0.040, 0, 0, 0, Math.PI / 2, 0), 2, 1, true);
    return out;
  }
  let petals = sheet((u, v) => { const r = lerp(0.030, 0.1925, v), a = u * TAU; return [face(r, a), Math.cos(a) * r, Math.sin(a) * r]; }, how ? 100 : 180, how ? 26 : 54, { m: ID.PETAL, closeU: true });
  for (let i = 0; i < petals.m.length; i++) if (petals.n[i * 3] < 0) for (let k = 0; k < 3; k++) petals.n[i * 3 + k] *= -1;
  petals = settle(petals);
  const windowAt = (x, y, z) => {
    const r = Math.hypot(y, z), a = Math.atan2(z, y), side2 = (TAU / 10 - Math.abs(wrap(a))) * r;   // metres from the line between two petals
    const w = lerp(0.003, 0.0300, smooth(0.092, 0.150, r));
    return Math.max(side2 - w, 0.098 - r, r - 0.170 + 0.010 * (side2 / 0.03) ** 2);
  };
  petals = cut(petals, windowAt);
  addW(petals, 1, how ? 1 : 1.3);
  if (!how) {
    // The thickness of the casting, seen through its own windows.
    const rimEdge = mesh();
    for (const [a, b] of petals.edge) {
      const A = at(petals, a), B = at(petals, b), e = vec.sub(B, A), n = vec.unit(vec.cross(e, [1, 0, 0]));
      const q = [vertex(rimEdge, A, n, ID.PETAL), vertex(rimEdge, B, n, ID.PETAL), vertex(rimEdge, [A[0] - 0.022, A[1], A[2]], n, ID.PETAL), vertex(rimEdge, [B[0] - 0.022, B[1], B[2]], n, ID.PETAL)];
      rimEdge.tri.push(q[0], q[1], q[3], q[0], q[3], q[2]);
    }
    addW(smoothEdge(rimEdge), 0, 0.8);
  }
  // ---- the cap, the nuts, the disc behind
  addW(onX(lathe(how ? [[0.0330, 0.0640], [0.0300, 0.0750], [0, 0.0770]] : [[0.0330, 0.0600], [0.0330, 0.0725], [0.0290, 0.0755], [0, 0.0770]], how ? 10 : 24, { m: ID.BLACK })), 1, 1, true);
  addW(onX(lathe([[0.0348, 0.0660], [0.0345, 0.0705], [0.0328, 0.0712]], 24, { m: ID.POLISH })), 0, 1, true);
  for (let i = 0; i < 5; i++) { const a = (i + 0.5) * TAU / 5; addW(place(onX(lathe(how ? [[0.0095, 0], [0, 0.0165]] : [[0.0095, 0], [0.0088, 0.0135], [0, 0.0155]], how ? 4 : 6, { m: ID.STEEL })), 0.0600, Math.cos(a) * 0.056, Math.sin(a) * 0.056), 1, 1, true); }
  addW(onX(lathe(how ? [[0.1420, 0.0060], [0.0780, 0.0060]] : [[0.1420, -0.006], [0.1420, 0.0050], [0.1405, 0.0060], [0.0780, 0.0060]], how ? 14 : 32, { m: ID.DISC })), 1, 0.8, true);
  addW(onX(lathe([[0.0780, 0.0060], [0.0740, 0.0240], [0, 0.0240]], how ? 8 : 16, { m: ID.UNDER })), 0, 0.4, true);
  addW(onX(lathe([[0.2000, -0.012], [0.0300, -0.014]], how ? 10 : 20, { m: ID.UNDER })), 1, 0.3, true);
  // One lump on the rim, where the valve is.
  addW(rod([[0.060, 0.178, 0.0], [0.083, 0.176, 0.0]], 0.0042, 5, { m: ID.BLACK }), 0, 0.6, true);
  return out;
}
/** Softens the normals of a strip along its length. */
function smoothEdge(M) {
  const sum = new Map(), key = (i) => at(M, i).map((v) => Math.round(v * 1e6)).join();
  for (let i = 0; i < M.m.length; i++) { const k = key(i), s = sum.get(k) || [0, 0, 0]; nat(M, i).forEach((v, c) => { s[c] += v; }); sum.set(k, s); }
  for (let i = 0; i < M.m.length; i++) M.n.splice(i * 3, 3, ...vec.unit(sum.get(key(i))));
  // Facing the middle of the window it lines: decided by the winding of the cut.
  return settle(weld(M));
}

/** The steering wheel about its own middle, its axle along +z toward the driver. */
export function helm() {
  const out = [];
  const addH = (M, to = 1, w = 1) => { for (let i = 0; i < M.w.length; i++) M.w[i] = w; out.push({ layer: 'helm', M, to, sym: false }); };
  const r = HELM.r;
  addH(rod([...Array(64)].map((_, i) => [Math.cos((i / 64) * TAU) * r, Math.sin((i / 64) * TAU) * r, 0]), 0.0148, 14, { m: ID.BLACK, closed: true, up: [0, 0, 1] }), 1, 1.2);
  // Three spokes, each pressed thin and dished.
  for (const a of [-Math.PI / 2, 0.16, Math.PI - 0.16]) {
    const M = bend(block(r - 0.040, 0.040, 0.012, 0.005, { m: ID.BLACK, seg: 2, div: 8 }), ([x, y, z]) => { const t = x / (r - 0.04) + 0.5; return [x, y * lerp(1.25, 0.72, t), z - 0.026 * smooth(0.9, 0.2, t)]; });
    addH(place(M, Math.cos(a) * (r + 0.030) / 2, Math.sin(a) * (r + 0.030) / 2, 0, 0, 0, a), 1, 1);
  }
  // A plain padded boss.
  addH(bend(place(block(0.150, 0.110, 0.050, 0.022, { m: ID.VINYL, seg: 4, div: 6 }), 0, -0.006, -0.016), ([x, y, z]) => [x * (1 - 0.18 * smooth(0.02, -0.06, y)), y, z]), 1, 1);
  addH(stitches([...Array(40)].map((_, i) => { const a = (i / 39) * TAU; return [Math.cos(a) * (r - 0.0149), Math.sin(a) * (r - 0.0149), 0.0006]; }), (c) => [-c[0], -c[1], 0], 90, { len: 0.0045, wide: 0.0009 }), 0, 0.5);
  return out;
}

let made = null;
/** Every piece of the car. */
export function parts() {
  if (made) return made;
  shell(); bumpers(); lamps(); glass(); flanks(); hood(); seats(); cabin();
  made = list.slice();
  return made;
}
export { ID };
