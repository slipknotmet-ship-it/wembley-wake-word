import { fairing, clamp, lerp } from './mesh.mjs';

/**
 * The bodywork, as one continuous surface from the front lid to the tail and
 * from the middle of the car to the sill.
 *
 * It is drawn the way a body draughtsman does it: cross-sections down the
 * length, each through the same eleven lines - middle of the lid, its edge, the
 * valley beside the wing, the crest of the wing, the shoulder, the widest line,
 * the sill. The sections are then faired: the surface that passes within a few
 * millimetres of them with its curvature changing as slowly as it can. That is
 * what makes a highlight run down a wing in one line and not in steps.
 *
 * Near the lamps and round the tail the sections lean, so every point may carry
 * its own z. Half a car; the other half is this one in a mirror.
 *
 * Car space: x right, y up, forward is -Z, metres, road at y = 0.
 */

export const AXLE_F = -1.225, AXLE_R = 1.047, WHEEL_R = 0.316;
export const ARCH_F = 0.350, ARCH_R = 0.354;
/** The headlamp: its middle, the radius of the hole for it, and how far it leans back. */
export const LAMP = { x: 0.565, y: 0.642, z: -1.890, r: 0.101, lean: 0.36 };

const ring = (deg, out = 0) => {
  const a = (deg * Math.PI) / 180, r = LAMP.r + out;
  return [LAMP.x + r * Math.cos(a), LAMP.y + r * Math.sin(a) * Math.cos(LAMP.lean), LAMP.z + r * Math.sin(a) * Math.sin(LAMP.lean)];
};

// Each section: z, then eleven [x, y] or [x, y, z] from the middle outward.
const SECTIONS = [
  [-1.96, [0, 0.475, -2.035], [0.19, 0.475, -2.025], [0.355, 0.485, -1.985], [0.452, 0.545, -1.935], ring(158), ring(92), ring(45), ring(0), [0.668, 0.575, -1.912], [0.668, 0.51, -1.93], [0.662, 0.43, -1.945]],
  [-1.90, [0, 0.545, -1.985], [0.19, 0.545, -1.975], [0.360, 0.548, -1.935], [0.458, 0.592, -1.880], [0.482, 0.700, -1.832], [0.566, 0.760, -1.815], [0.641, 0.731, -1.822], [0.682, 0.652, -1.838], [0.690, 0.580, -1.85], [0.690, 0.51, -1.862], [0.684, 0.42, -1.872]],
  [-1.79, [0, 0.602, -1.865], [0.195, 0.600, -1.858], [0.366, 0.595, -1.835], [0.455, 0.622, -1.795], [0.490, 0.728, -1.762], [0.570, 0.789, -1.750], [0.650, 0.759, -1.753], [0.700, 0.677, -1.762], [0.714, 0.592, -1.77], [0.714, 0.50, -1.777], [0.706, 0.40, -1.783]],
  [-1.68, [0, 0.655, -1.72], [0.200, 0.652, -1.715], [0.375, 0.642, -1.70], [0.458, 0.660, -1.68], [0.497, 0.750, -1.665], [0.575, 0.813, -1.66], [0.660, 0.784, -1.66], [0.720, 0.703, -1.663], [0.740, 0.605, -1.665], [0.740, 0.50, -1.668], [0.728, 0.38, -1.67]],
  [-1.53, [0, 0.710], [0.208, 0.705], [0.387, 0.692], [0.464, 0.706], [0.505, 0.779], [0.583, 0.838], [0.673, 0.811], [0.745, 0.729], [0.771, 0.617], [0.771, 0.49], [0.757, 0.35]],
  [-1.38, [0, 0.745], [0.215, 0.740], [0.397, 0.727], [0.472, 0.739], [0.516, 0.801], [0.591, 0.855], [0.689, 0.830], [0.769, 0.752], [0.798, 0.637], [0.798, 0.48], [0.782, 0.31]],
  [-1.20, [0, 0.782], [0.222, 0.777], [0.412, 0.764], [0.488, 0.773], [0.532, 0.824], [0.604, 0.868], [0.704, 0.847], [0.787, 0.769], [0.816, 0.651], [0.816, 0.47], [0.798, 0.27]],
  [-1.00, [0, 0.816], [0.232, 0.811], [0.432, 0.799], [0.510, 0.806], [0.556, 0.844], [0.624, 0.878], [0.715, 0.858], [0.790, 0.783], [0.816, 0.660], [0.815, 0.46], [0.795, 0.25]],
  [-0.80, [0, 0.845], [0.242, 0.841], [0.452, 0.831], [0.532, 0.837], [0.582, 0.861], [0.646, 0.885], [0.725, 0.867], [0.787, 0.793], [0.810, 0.665], [0.808, 0.45], [0.786, 0.24]],
  [-0.60, [0, 0.868], [0.250, 0.866], [0.472, 0.861], [0.562, 0.866], [0.616, 0.879], [0.670, 0.893], [0.733, 0.877], [0.782, 0.803], [0.802, 0.670], [0.800, 0.45], [0.776, 0.235]],
  [-0.30, [0, 0.895], [0.250, 0.894], [0.480, 0.893], [0.580, 0.895], [0.642, 0.898], [0.692, 0.901], [0.741, 0.883], [0.780, 0.811], [0.796, 0.676], [0.794, 0.45], [0.769, 0.235]],
  [0.10, [0, 0.908], [0.250, 0.907], [0.480, 0.906], [0.580, 0.905], [0.645, 0.905], [0.697, 0.904], [0.744, 0.886], [0.781, 0.814], [0.797, 0.680], [0.794, 0.45], [0.769, 0.235]],
  [0.45, [0, 0.925], [0.250, 0.923], [0.480, 0.918], [0.580, 0.912], [0.645, 0.908], [0.698, 0.904], [0.747, 0.887], [0.787, 0.815], [0.805, 0.682], [0.803, 0.45], [0.778, 0.24]],
  [0.72, [0, 0.948], [0.250, 0.944], [0.470, 0.932], [0.573, 0.920], [0.640, 0.911], [0.697, 0.902], [0.757, 0.883], [0.808, 0.810], [0.830, 0.682], [0.828, 0.46], [0.803, 0.255]],
  [0.90, [0, 0.957], [0.250, 0.952], [0.460, 0.933], [0.565, 0.915], [0.633, 0.903], [0.694, 0.890], [0.766, 0.865], [0.828, 0.792], [0.850, 0.668], [0.849, 0.47], [0.824, 0.27]],
  [1.047, [0, 0.947], [0.248, 0.941], [0.450, 0.919], [0.555, 0.899], [0.625, 0.884], [0.690, 0.867], [0.770, 0.837], [0.836, 0.766], [0.860, 0.650], [0.860, 0.48], [0.835, 0.29]],
  [1.25, [0, 0.911], [0.243, 0.905], [0.440, 0.882], [0.543, 0.862], [0.614, 0.846], [0.679, 0.827], [0.762, 0.792], [0.829, 0.724], [0.855, 0.620], [0.855, 0.48], [0.832, 0.30]],
  [1.44, [0, 0.869], [0.240, 0.863], [0.430, 0.841], [0.530, 0.822], [0.600, 0.806], [0.664, 0.786], [0.746, 0.748], [0.811, 0.684], [0.838, 0.590], [0.838, 0.47], [0.817, 0.32]],
  [1.600, [0, 0.822, 1.62], [0.235, 0.816, 1.618], [0.42, 0.796, 1.613], [0.515, 0.779, 1.607], [0.585, 0.763, 1.602], [0.647, 0.743, 1.596], [0.725, 0.705, 1.585], [0.784, 0.645, 1.573], [0.808, 0.57, 1.562], [0.809, 0.47, 1.555], [0.794, 0.35, 1.548]],
  [1.720, [0, 0.781, 1.758], [0.234, 0.776, 1.755], [0.416, 0.762, 1.748], [0.511, 0.749, 1.742], [0.58, 0.735, 1.735], [0.64, 0.718, 1.72], [0.708, 0.678, 1.7], [0.763, 0.617, 1.672], [0.786, 0.55, 1.65], [0.788, 0.47, 1.64], [0.778, 0.37, 1.63]],
  [1.800, [0, 0.734, 1.858], [0.232, 0.731, 1.855], [0.412, 0.723, 1.845], [0.506, 0.714, 1.835], [0.573, 0.704, 1.82], [0.632, 0.69, 1.8], [0.694, 0.647, 1.772], [0.744, 0.585, 1.735], [0.765, 0.53, 1.705], [0.768, 0.47, 1.69], [0.76, 0.4, 1.68]],
  [1.845, [0, 0.675, 1.913], [0.231, 0.673, 1.909], [0.407, 0.669, 1.897], [0.498, 0.662, 1.884], [0.565, 0.654, 1.868], [0.622, 0.645, 1.845], [0.68, 0.604, 1.812], [0.727, 0.55, 1.768], [0.748, 0.508, 1.735], [0.752, 0.468, 1.72], [0.748, 0.42, 1.71]],
  [1.870, [0, 0.607, 1.942], [0.23, 0.606, 1.937], [0.402, 0.603, 1.924], [0.49, 0.6, 1.911], [0.556, 0.595, 1.895], [0.612, 0.59, 1.872], [0.669, 0.556, 1.836], [0.715, 0.515, 1.789], [0.735, 0.488, 1.755], [0.741, 0.46, 1.74], [0.738, 0.43, 1.73]],
  [1.890, [0, 0.53, 1.957], [0.229, 0.53, 1.952], [0.398, 0.527, 1.94], [0.485, 0.525, 1.926], [0.55, 0.522, 1.91], [0.605, 0.52, 1.888], [0.661, 0.5, 1.85], [0.706, 0.48, 1.8], [0.726, 0.465, 1.765], [0.732, 0.45, 1.75], [0.729, 0.43, 1.74]],
];

const ROWS = 11, NS = 440, NV = 170;

function build() {
  const P = SECTIONS.map(([z, ...pts]) => pts.map((p) => [p[0], p[1], p.length > 2 ? p[2] : z]));
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  // Knots: how far apart the sections, and the lines on them, really are.
  const S = [0];
  for (let i = 1; i < P.length; i++) {
    let d = 0;
    for (let r = 0; r < 9; r++) d += dist(P[i][r], P[i - 1][r]) / 9;
    S.push(S[i - 1] + d);
  }
  const V = [0];
  for (let r = 1; r < ROWS; r++) {
    let d = 0;
    for (let i = 0; i < P.length; i++) d += dist(P[i][r], P[i][r - 1]) / P.length;
    V.push(V[r - 1] + d);
  }
  // Across first, with the other half of the car there to hold the middle level.
  const back = 4;
  const kv = [];
  for (let r = back; r > 0; r--) kv.push(-V[r]);
  kv.push(...V);
  const nAll = Math.round((NV - 1) * (V[ROWS - 1] + V[back]) / V[ROWS - 1]) + 1;
  const fv = fairing(kv, nAll, 0.20, { order: 2 });
  const v0 = -V[back], hv = (V[ROWS - 1] + V[back]) / (nAll - 1);
  const rowAt = (arr, t) => { const x = clamp((t - v0) / hv, 0, nAll - 1.000001), i = Math.floor(x); return lerp(arr[i], arr[i + 1], x - i); };
  const across = P.map((sec) => [0, 1, 2].map((k) => {
    const y = [];
    for (let r = back; r > 0; r--) y.push(k === 0 ? -sec[r][k] : sec[r][k]);
    for (const q of sec) y.push(q[k]);
    const line = fv(y), out = new Float64Array(NV);
    for (let j = 0; j < NV; j++) out[j] = rowAt(line, (V[ROWS - 1] * j) / (NV - 1));
    if (k === 0) out[0] = 0;
    return out;
  }));
  // Then along.
  const fs = fairing(S, NS, 0.42);
  const G = [0, 1, 2].map(() => new Float64Array(NS * NV));
  for (let k = 0; k < 3; k++) for (let j = 0; j < NV; j++) {
    const line = fs(across.map((a) => a[k][j]));
    for (let i = 0; i < NS; i++) G[k][i * NV + j] = line[i];
  }
  // How far it had to leave what was drawn.
  let worst = 0, sum = 0, n = 0;
  P.forEach((sec, i) => sec.forEach((q, r) => {
    const a = (S[i] / S[S.length - 1]) * (NS - 1), b = (V[r] / V[ROWS - 1]) * (NV - 1);
    const p = [0, 1, 2].map((k) => sample(G[k], a, b));
    const d = dist(p, q); worst = Math.max(worst, d); sum += d; n++;
  }));
  return { G, S, V, worst, mean: sum / n };
}

/** Cubic through the grid, so nothing shows its squares. */
function sample(g, a, b) {
  a = clamp(a, 0, NS - 1); b = clamp(b, 0, NV - 1);
  const i = Math.min(NS - 2, Math.floor(a)), j = Math.min(NV - 2, Math.floor(b)), u = a - i, v = b - j;
  const w = (t) => [-0.5 * t + t * t - 0.5 * t * t * t, 1 - 2.5 * t * t + 1.5 * t * t * t, 0.5 * t + 2 * t * t - 1.5 * t * t * t, -0.5 * t * t + 0.5 * t * t * t];
  const A = w(u), B = w(v);
  let s = 0;
  const get = (q, r) => {
    if (q < 0) return 2 * get(0, r) - get(1, r);
    if (q > NS - 1) return 2 * get(NS - 1, r) - get(NS - 2, r);
    if (r < 0) return 2 * get(q, 0) - get(q, 1);
    if (r > NV - 1) return 2 * get(q, NV - 1) - get(q, NV - 2);
    return g[q * NV + r];
  };
  for (let p = 0; p < 4; p++) for (let q = 0; q < 4; q++) s += A[p] * B[q] * get(i + p - 1, j + q - 1);
  return s;
}

const B = build();
export const FIT = { worst: B.worst, mean: B.mean };

/** The swelling of the metal round a wheel arch, where the press has turned its edge out. */
function flare(x, y, z) {
  let d = 0;
  for (const [a, r, k] of [[AXLE_F, ARCH_F, 0.007], [AXLE_R, ARCH_R, 0.009]]) {
    const q = Math.hypot(z - a, Math.max(0, y - WHEEL_R - 0.01) + Math.min(0, y - WHEEL_R) * 0.15) - r;
    d += k * Math.exp(-((q / 0.040) ** 2));
  }
  return d * clamp((x - 0.55) / 0.15, 0, 1) * clamp((0.84 - y) / 0.10, 0, 1);
}

/** The surface. s runs 0..1 nose to tail, v 0..1 from the middle to the sill. */
export function skin(s, v) {
  const a = s * (NS - 1), b = v * (NV - 1);
  const x = sample(B.G[0], a, b), y = sample(B.G[1], a, b), z = sample(B.G[2], a, b);
  return [v <= 0 ? 0 : x + flare(x, y, z), y, z];
}

/** Where a straight line from `from` along `dir` meets the skin: for laying things on it. */
const cells = [];
{
  const N = 220, M = 84;
  for (let i = 0; i <= N; i++) { const r = []; for (let j = 0; j <= M; j++) r.push(skin(i / N, j / M)); cells.push(r); }
  cells.N = N; cells.M = M;
}
/** Which cells lie over which two-centimetre square, seen along axis k. */
const BIN = 0.02, _bins = [];
function bins(k, a, b) {
  if (_bins[k]) return _bins[k];
  const map = new Map();
  for (let i = 0; i < cells.N; i++) for (let j = 0; j < cells.M; j++) {
    const q = [cells[i][j], cells[i + 1][j], cells[i][j + 1], cells[i + 1][j + 1]];
    const lo = (c) => Math.floor(Math.min(...q.map((t) => t[c])) / BIN), hi = (c) => Math.floor(Math.max(...q.map((t) => t[c])) / BIN);
    for (let x = lo(a); x <= hi(a); x++) for (let y = lo(b); y <= hi(b); y++) {
      const key = x * 4096 + y;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(i, j);
    }
  }
  return (_bins[k] = map);
}
/** The skin's own (s, v) at the spot nearest to p, looking along axis `k` (0 x, 1 y, 2 z) only. */
export function find(p, k, side = 1) {
  const a = (k + 1) % 3, b = (k + 2) % 3;
  let best = null;
  const near = bins(k, a, b).get(Math.floor(p[a] / BIN) * 4096 + Math.floor(p[b] / BIN));
  if (!near) return null;
  for (let c = 0; c < near.length; c += 2) {
    const i = near[c], j = near[c + 1];
    for (const T of [[cells[i][j], cells[i + 1][j], cells[i][j + 1], 0], [cells[i + 1][j + 1], cells[i][j + 1], cells[i + 1][j], 1]]) {
      const [A, E, F] = T;
      const d = (E[a] - A[a]) * (F[b] - A[b]) - (F[a] - A[a]) * (E[b] - A[b]);
      if (Math.abs(d) < 1e-12) continue;
      const u = ((p[a] - A[a]) * (F[b] - A[b]) - (F[a] - A[a]) * (p[b] - A[b])) / d;
      const v = ((E[a] - A[a]) * (p[b] - A[b]) - (p[a] - A[a]) * (E[b] - A[b])) / d;
      if (u < -1e-4 || v < -1e-4 || u + v > 1.0002) continue;
      const q = A[k] + (E[k] - A[k]) * u + (F[k] - A[k]) * v;
      if (!best || q * side > best.q * side) best = { q, s: T[3] ? (i + 1 - u) / cells.N : (i + u) / cells.N, v: T[3] ? (j + 1 - v) / cells.M : (j + v) / cells.M };
    }
  }
  if (!best) return null;
  // Polish: two turns of Newton on the real surface.
  let { s, v } = best;
  for (let n = 0; n < 4; n++) {
    const q = skin(s, v), e = 1e-4, qs = skin(s + e, v), qv = skin(s, v + e);
    const f = q[a] - p[a], g = q[b] - p[b];
    const J = [(qs[a] - q[a]) / e, (qv[a] - q[a]) / e, (qs[b] - q[b]) / e, (qv[b] - q[b]) / e];
    const d = J[0] * J[3] - J[1] * J[2];
    if (Math.abs(d) < 1e-9) break;
    s = clamp(s - (f * J[3] - J[1] * g) / d, 0, 1); v = clamp(v - (J[0] * g - f * J[2]) / d, 0, 1);
  }
  const q = skin(s, v), e = 1e-4;
  const S1 = skin(Math.min(1, s + e), v), S0 = skin(Math.max(0, s - e), v), V1 = skin(s, Math.min(1, v + e)), V0 = skin(s, Math.max(0, v - e));
  const d1 = S1.map((c, i) => c - S0[i]), d2 = V1.map((c, i) => c - V0[i]);
  const n = [d1[1] * d2[2] - d1[2] * d2[1], d1[2] * d2[0] - d1[0] * d2[2], d1[0] * d2[1] - d1[1] * d2[0]];
  const l = Math.hypot(...n) || 1;
  return { p: q, n: n.map((c) => c / l), s, v };
}
/** Height of the top at (x, z); half width at (y, z); where the nose or tail is at (x, y). */
export const topAt = (x, z) => { const f = find([Math.abs(x), 0, z], 1, 1); return f; };
export const sideAt = (y, z) => find([0, y, z], 0, 1);
export const tailAt = (x, y) => find([Math.abs(x), y, 0], 2, 1);
export const noseAt = (x, y) => find([Math.abs(x), y, 0], 2, -1);

/** How far round the tail, at height y, `test` stops being true: a fraction v. */
export function roundTo(y, test) {
  let lo = 0, hi = 0.95;
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (test(tailRound(y, m))) lo = m; else hi = m; }
  return lo;
}
/** The tail at height y, a fraction v of the way round from the middle. */
export function tailRound(y, v, out = 0) {
  let lo = 0.72, hi = 1;
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (skin(m, v)[1] > y) lo = m; else hi = m; }
  const s = (lo + hi) / 2, q = skin(s, v), e = 1e-3;
  const S1 = skin(Math.min(1, s + e), v), S0 = skin(s - e, v), V1 = skin(s, v + e), V0 = v > e ? skin(s, v - e) : skin(s, 0);
  const a = S1.map((c, i) => c - S0[i]), b = V1.map((c, i) => c - V0[i]);
  const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = Math.hypot(...n) || 1;
  return q.map((c, i) => c + (n[i] / l) * out * (i === 0 && v <= 0 ? 0 : 1));
}
