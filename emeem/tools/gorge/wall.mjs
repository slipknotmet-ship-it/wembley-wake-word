/**
 * tools/gorge/wall.mjs - the shape and the colours of the gorge's wall.
 *
 * Big forms are written down by hand, because they are what the picture is made of:
 * which buttress stands beside the fall, where it is hollow, where a slab has come
 * away. Everything from four metres down comes out of scans of real cliffs pressed
 * into that, turned, stretched and overlapped, each in one place only; where two of
 * them meet, whichever stands out further wins, so the join runs along a crack.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DROP, LINE, S0, S1, clamp, smooth, mix, hash, noise, fbm } from './lib.mjs';

export const BOTTOM = -DROP - 3;

/** How high the edge stands, `s` metres along. Never a line you could draw with a ruler. */
export function rim(s, x) {
  const lip = smooth(12.0, 7.6, Math.abs(x));
  let y = mix(6.5, 2.2, smooth(24, 45, s));
  y = mix(y, 2.8, smooth(68, 77, s)); y = mix(y, 7.0, smooth(88, 100, s));
  y -= 7.5 * smooth(4.5, 0.6, Math.abs(s - 85 - 0.6 * Math.sin(s * 2)));                // where the gully starts
  y -= 3.0 * smooth(2.2, 0.5, Math.abs(s - 31)) + 2.2 * smooth(1.6, 0.4, Math.abs(s - 104));
  const b = s * 0.42 + fbm(s * 0.3, 2.2, 5) * 2; const k = Math.floor(b);
  y += (hash(k, 3, 11) - 0.45) * 2.6 + (hash(Math.floor(s * 1.3 + 3 * noise(s * 0.7, 1, 8)), 7, 12) - 0.5) * 0.9 + (fbm(s * 0.9, 4.4, 9) - 0.5) * 1.0;
  return mix(y, -0.30 + (noise(s * 0.8, 3, 4) - 0.5) * 0.16, lip);
}

/** A ridge with flat sides: 1 on its back, 0 beside it. */
const prow = (d, w, flat) => clamp((1 - Math.abs(d) / w) / (1 - flat));

const BEDS = [[-4.2, 0.030, 1.5], [-9.5, -0.045, 1.9], [-15.5, 0.05, 1.3], [-21.5, 0.018, 1.5], [-27.0, -0.03, 1.6], [-32.8, 0.04, 2.1], [-38.6, -0.02, 1.5]];

/** @param {number} room  how far out the water behind which it stands lets it come */
function forms(s, y, x, room) {
  let o = (-20 - y) * 0.05;
  const a = s - 58;
  for (let k = 0; k < BEDS.length; k++) {
    const [y0, dip, much] = BEDS[k];
    const at = y0 + dip * a + (fbm(s * 0.07, k * 3.7, 20 + k) - 0.5) * 5 + (noise(s * 0.35 + k * 0.7, k, 40) - 0.5) * 1.3;
    const d = (fbm(s * 0.045 + k * 7.3, 1.9, 30 + k) - 0.40) * 2.4 * much + (noise(s * 0.22 + k * 0.37, k, 41) - 0.5) * 1.1;
    o += d * smooth(at + 0.15 + Math.max(0, d) * 0.25, at - 0.15 - Math.max(0, d) * 0.35, y);
  }
  // Long waves of it, so that no stretch stands in one plane.
  o += (fbm(s * 0.075, y * 0.045, 50) - 0.5) * 4.6;
  // Right: the prow on the near side, and the one that stands next to the water.
  o += 1.9 * prow(s - 17 - y * 0.05, 5.5, 0.35) * smooth(7, 6, y) * smooth(-38, -30, y);
  o += 3.9 * prow(s - 36.5 + (y + 20) * 0.06, 4.2, 0.30) * (0.72 + 0.28 * smooth(-10.0, -11.2, y));
  o += 2.2 * prow(s - 46.6, 2.4, 0.25) * smooth(-34.5, -30.0, y) * smooth(-0.6, -2.4, y);
  // A slab has let go here and stands on its foot in front (stones.mjs has it): this is the scar.
  o -= 1.5 * smooth(4.0, 2.6, Math.abs(s - 28.2 - (y + 34) * 0.06)) * smooth(-22.5, -24.0, y + (s - 28) * 0.3);
  // Where the tree stands.
  o += 3.0 * smooth(3.0, 5.0, s) * smooth(20, 17, s) * smooth(-20.6 + 0.05 * s, -21.0 + 0.05 * s, y) * smooth(-37, -30, y);
  // Behind the water it is hollow, and more so the further down. At the top it comes out to where the water leaves it.
  { const k = smooth(8.6, 6.4, Math.abs(x)); o += k * (smooth(-3.6, -0.5, y) * (4.9 - Math.abs(x) * 0.34) - 1.0 * smooth(-3, -8, y) - 1.6 * smooth(-24, -40, y) * (0.6 + 0.8 * noise(s * 0.3, 2, 70))); }
  // Left: the other shoulder, the gully, the great overhang and what is under it.
  o += 3.1 * prow(s - 72.5 - (y + 20) * 0.05, 3.8, 0.28) * smooth(5, 3, y) * (0.6 + 0.4 * smooth(-16.6, -18.6, y));
  o -= 5.6 * smooth(3.6 + y * 0.02, 0.5, Math.abs(s - 85 - 1.2 * Math.sin(y * 0.16) - (y + 20) * 0.05)) * smooth(-46, -34, y);
  o += 3.6 * prow(s - 97, 9.5, 0.55) * smooth(-17.6 + (s - 97) * 0.11, -17.2 + (s - 97) * 0.11, y);
  o -= 3.4 * prow(s - 97.5, 10.5, 0.6) * smooth(-17.2 + (s - 97) * 0.11, -17.7 + (s - 97) * 0.11, y) * smooth(-29, -21, y);
  o += 2.7 * smooth(89, 92, s) * smooth(113, 110, s) * smooth(-30.0, -31.6, y);
  // Nothing of it stands in the way of the water, except where the water leaves it.
  const lim = room - 1.7 * smooth(-0.5, -3.5, y); const d = clamp(0.5 + (lim - o) * 0.5); return mix(lim, o, d) - d * (1 - d) * 0.5;
}
/** Fallen stone against the foot: steep below the gully, next to nothing behind the water. */
function scree(s, y, x) {
  const fall = smooth(8.5, 6.5, Math.abs(x));
  const fan = smooth(9, 0, Math.abs(s - 85));
  const top = -42.0 + 4.6 * fan + 2.2 * smooth(12, 4, s) + 1.6 * (fbm(s * 0.22, 3, 80) - 0.5) + 2.0 * smooth(33, 38, s) * smooth(47, 43, s);
  return Math.max(0, top - y) * mix(0.9, 1.15, fan) * (1 - fall * 0.92);
}

/* ----------------------------------------------------------- the scans */
function load(work, name) {
  const b = readFileSync(join(work, `stamp_${name}.raw`));
  const h = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + 16)); const n = h[0] * h[1];
  const at = b.byteOffset + 16;
  const z = new Float32Array(b.buffer.slice(at, at + n * 4));
  return { w: h[0], h: h[1], dots: h[2], z, rgb: new Uint8Array(b.buffer.slice(at + n * 4, at + n * 7)), on: new Uint8Array(b.buffer.slice(at + n * 7, at + n * 8)) };
}
/** A running mean over what is there, r points each way. */
function blur(w, h, src, on, r) {
  const T = new Float32Array(w * h); const N = new Float32Array(w * h); const A = new Float32Array(w * h); const B = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let s = 0; let n = 0; const q = y * w;
    for (let x = -r; x < w; x++) { const a = x + r; if (a < w && on[q + a]) { s += src[q + a]; n++; } const c = x - r - 1; if (c >= 0 && on[q + c]) { s -= src[q + c]; n--; } if (x >= 0) { T[q + x] = s; N[q + x] = n; } }
  }
  for (let x = 0; x < w; x++) {
    let s = 0; let n = 0;
    for (let y = -r; y < h; y++) { const a = y + r; if (a < h) { s += T[a * w + x]; n += N[a * w + x]; } const c = y - r - 1; if (c >= 0) { s -= T[c * w + x]; n -= N[c * w + x]; } if (y >= 0) { A[y * w + x] = s; B[y * w + x] = n; } }
  }
  for (let i = 0; i < A.length; i++) A[i] = B[i] > 0.5 ? A[i] / B[i] : 0;
  return A;
}
/** Its relief without its own curve, how far each point is from the edge of it, and its colour against its own average. */
function ready(S, reach) {
  const { w, h, z, rgb, on, dots } = S; const n = w * h;
  const low = blur(w, h, z, on, Math.round(reach * dots));
  const r = new Float32Array(n); for (let i = 0; i < n; i++) r[i] = on[i] ? z[i] - low[i] * 0.9 : 0;
  let m = 0; let c = 0; for (let i = 0; i < n; i++) if (on[i]) { m += r[i]; c++; } m /= c;
  // What stood metres in front of the rest would be a tongue of stone in mid air.
  for (let i = 0; i < n; i++) { const v = (r[i] - m) / 1.15; r[i] = 1.15 * Math.tanh(v); }
  const d = new Float32Array(n).fill(1e6);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!on[i] || x === 0 || y === 0) { d[i] = 0; continue; } d[i] = Math.min(d[i - 1], d[i - w]) + 1; }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (x === w - 1 || y === h - 1) d[i] = 0; else d[i] = Math.min(d[i], d[i + 1] + 1, d[i + w] + 1); }
  const avg = [0, 0, 0]; for (let i = 0; i < n; i++) if (on[i]) for (let q = 0; q < 3; q++) avg[q] += (rgb[i * 3 + q] / 255) ** 2.2;
  const lin = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) lin[i] = (rgb[i] / 255) ** 2.2;
  return { ...S, r, d, lin, avg: avg.map((v) => v / c) };
}

/**
 * Where each piece of real rock went. scan, the part of it in metres (x0, x1, y0, y1 from its upper left),
 * where its middle is on the wall (s, y), how much larger, turned by, mirrored, how deep, how much it insists.
 */
const PLACES = [
  // the top course
  ['coastal_cliff_02', 0.4, 21.5, 1.0, 10.0, 15, 0.5, 1.50, 0.03, false, 1.0, 0.0],
  ['coastal_cliff_02', 21.0, 40.6, 1.0, 10.0, 96, -1.0, 1.62, -0.05, false, 1.1, 0.0],
  ['coastal_cliff_04', 1.0, 24.0, 1.4, 11.5, 43, -5.5, 1.45, 0.06, true, 1.15, -0.1],
  ['namaqualand_cliff_02', 0.5, 19.5, 0.8, 8.0, 78, -6.0, 1.75, 0.02, false, 0.95, 0.3],
  // the second
  ['coastal_cliff_01', 2.0, 30.0, 0.8, 9.6, 14, -14.5, 1.50, -0.05, true, 1.0, 0.1],
  ['mountainside', 0.6, 9.8, 0.8, 9.8, 36, -18.5, 1.95, 0.35, false, 1.1, 0.5],
  ['coastal_cliff_04', 27.0, 46.0, 1.6, 11.0, 63.5, -17.5, 1.40, -0.08, false, 1.0, 0.0],
  ['rock_face_01', 0.2, 4.6, 0.2, 4.0, 96.5, -12.2, 4.60, -0.04, false, 0.8, 0.5],
  ['coastal_cliff_01', 31.0, 55.0, 0.8, 9.8, 90, -24.0, 1.55, 0.10, false, 1.0, 0.1],
  // the third
  ['coastal_cliff_04', 47.0, 67.0, 1.6, 10.5, 12, -29.5, 1.60, 0.04, false, 1.05, 0.1],
  ['namaqualand_cliff_02', 0.5, 19.0, 0.6, 7.6, 47.5, -33.0, 1.55, 3.05, true, 1.1, 0.3],
  ['coastal_cliff_02', 3.0, 25.0, 1.6, 9.8, 74, -34.0, 1.35, 0.9, true, 1.0, 0.0],
  ['mountainside', 0.6, 9.8, 0.8, 9.8, 106, -37.0, 1.80, -0.5, true, 1.0, 0.2],
  // the foot
  ['rock_face_02', 0.1, 2.5, 0.1, 2.4, 24, -38.5, 6.2, 0.05, false, 0.75, 0.3],
  ['rock_face_01', 0.2, 4.6, 0.2, 4.2, 39.5, -41.0, 3.6, 0.12, true, 0.9, 0.6],
  ['coastal_cliff_01', 58.0, 88.0, 0.8, 9.6, 61.5, -42.5, 1.25, 0.0, false, 1.0, 0.0],
  ['coastal_cliff_04', 66.0, 84.0, 1.8, 11.0, 94, -42.5, 1.30, 0.06, true, 1.0, 0.0],
  ['coastal_cliff_01', 60.0, 80.0, 1.2, 9.0, 8, -42.5, 1.45, 3.1, false, 1.0, 0.0],
  ['coastal_cliff_02', 20.0, 38.0, 1.6, 9.8, 110, -18.0, 1.30, 1.4, false, 1.0, 0.0],
];

/** A heap of broken stone: every cell of it a flat of its own, and a gap between. */
function rubble(u, v, size, k) {
  const x = u / size; const y = v / size; const i = Math.floor(x); const j = Math.floor(y); let a = 9; let b = 9; let ci = 0; let cj = 0; let dx = 0; let dy = 0;
  for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) { const fx = i + p + 0.15 + 0.7 * hash(i + p, j + q, k) - x; const fy = j + q + 0.15 + 0.7 * hash(i + p, j + q, k + 1) - y; const d = Math.max(Math.abs(fx) * 1.1, Math.abs(fy), (Math.abs(fx) + Math.abs(fy)) * 0.72); if (d < a) { b = a; a = d; ci = i + p; cj = j + q; dx = fx; dy = fy; } else if (d < b) b = d; }
  return size * (hash(ci, cj, k + 2) * 0.5 + dx * (hash(ci, cj, k + 3) - 0.5) * 1.1 + dy * (hash(ci, cj, k + 4) - 0.7) * 1.0 - smooth(0.16, 0, b - a) * 0.34);
}

/**
 * First the big forms, as a curve for every column of the picture; its rows are then shared out along that
 * curve, so that a shelf three metres deep gets as many as three metres of wall. Then the scans,
 * looked at from the front, from above and from the side, pushed out along the way the big form faces.
 * @param {string} work  where stamps.mjs left its pictures
 * @param {number} W  points along
 * @param {number} H  points down, the plateau included
 */
export function makeWall(work, W = 2048, H = 1024, even = null) {
  const LEN = S1 - S0; const ds = LEN / (W - 1); const n = W * H; const CAP = Math.round(H / 16);
  // Where along the wall every point is. `even` has it from a first go, so that the side of a buttress gets its share of columns too.
  const At = new Float32Array(n); for (let a = 0; a < n; a++) At[a] = even ? even[a] : (a % W) * ds;
  const along = (src, s) => { const q = clamp(s / ds, 0, W - 1.001); const k = Math.floor(q); return mix(src[k], src[k + 1], q - k); };
  const line = { x: new Float32Array(W), z: new Float32Array(W), nx: new Float32Array(W), nz: new Float32Array(W), top: new Float32Array(W) };
  for (let i = 0; i < W; i++) {
    const q = Math.min(LINE.n - 2, (S0 + i * ds) / LINE.step); const k = Math.floor(q); const t = q - k;
    line.x[i] = mix(LINE.x[k], LINE.x[k + 1], t); line.z[i] = mix(LINE.z[k], LINE.z[k + 1], t);
    const nx = mix(LINE.nx[k], LINE.nx[k + 1], t); const nz = mix(LINE.nz[k], LINE.nz[k + 1], t); const l = Math.hypot(nx, nz); line.nx[i] = nx / l; line.nz[i] = nz / l;
    line.top[i] = rim(i * ds, line.x[i]);
  }
  /* the forms, every eight centimetres down */
  const K = 720; const fo = new Float32Array(W * K); const fd = new Float32Array(W * K); const fs = new Float32Array(W * K);
  for (let i = 0; i < W; i++) { const ax = Math.abs(line.x[i]); const room = ax > 15 ? 99 : (line.z[i] - 0.5) / Math.max(0.3, -line.nz[i]) + Math.max(0, ax - 8.2) * 2.2; for (let k = 0; k < K; k++) { const y = mix(line.top[i], BOTTOM, k / (K - 1)); const sc = scree(i * ds, y, line.x[i]); fo[k * W + i] = forms(i * ds, y, line.x[i], room) + sc; fs[k * W + i] = sc; } }
  for (let i = 0; i < W; i++) { const dy = (line.top[i] - BOTTOM) / (K - 1); for (let k = 0; k < K; k++) { const a = k * W + i; fd[a] = Math.hypot(dy, fo[Math.min(K - 1, k + 1) * W + i] - fo[a]); } }
  // Neighbours share their rows out alike, or a shelf would begin with everything below it sliding sideways.
  const sm = soften(W, K, fd, Math.round(1.1 / ds), 3);
  const Yu = new Float32Array(n); const Y = new Float32Array(n); const Ob = new Float32Array(n); const loose = new Float32Array(n);
  for (let i = 0; i < W; i++) {
    let sum = 0; for (let k = 0; k < K - 1; k++) sum += sm[k * W + i];
    let k = 0; let got = 0;
    for (let j = CAP; j < H; j++) {
      const want = sum * (j - CAP) / (H - 1 - CAP); while (k < K - 2 && got + sm[k * W + i] < want) { got += sm[k * W + i]; k++; }
      Yu[j * W + i] = (k + clamp((want - got) / sm[k * W + i])) / (K - 1);
    }
  }
  for (let j = CAP; j < H; j++) for (let i = 0; i < W; i++) {
    const a = j * W + i; const c = clamp(At[a] / ds, 0, W - 1.001); const ci = Math.floor(c); const ct = c - ci; const v = mix(Yu[j * W + ci], Yu[j * W + ci + 1], ct);
    const k = Math.min(K - 2, Math.floor(v * (K - 1))); const t = v * (K - 1) - k; const q = k * W + ci; const g = (F) => mix(mix(F[q], F[q + 1], ct), mix(F[q + W], F[q + W + 1], ct), t);
    Y[a] = mix(mix(line.top[ci], line.top[ci + 1], ct), BOTTOM, v); Ob[a] = g(fo); loose[a] = g(fs);
  }
  /* which way the forms face: along the wall, out of it, up */
  const ns = new Float32Array(n); const no = new Float32Array(n); const ny = new Float32Array(n);
  for (let j = CAP; j < H; j++) for (let i = 0; i < W; i++) {
    const a = j * W + i; const l = i ? a - 1 : a; const r = i < W - 1 ? a + 1 : a; const u = j > CAP ? a - W : a; const d = j < H - 1 ? a + W : a;
    const s1 = At[r] - At[l]; const o1 = Ob[r] - Ob[l]; const y1 = Y[r] - Y[l]; const s2 = At[u] - At[d]; const o2 = Ob[u] - Ob[d]; const y2 = Y[u] - Y[d];
    const a1 = y1 * o2 - o1 * y2; const a2 = s1 * y2 - y1 * s2; const a3 = o1 * s2 - s1 * o2; const m = Math.hypot(a1, a2, a3) || 1; ns[a] = a1 / m; no[a] = a2 / m; ny[a] = a3 / m;
  }
  const r1 = Math.round(0.8 / ds); const Ns = soften(W, H, ns, r1); const No = soften(W, H, no, r1); const Ny = soften(W, H, ny, r1);
  for (let a = CAP * W; a < n; a++) { Ns[a] *= 0.6; No[a] = No[a] * 0.9 + 0.25; const m = Math.hypot(Ns[a], No[a], Ny[a]) || 1; Ns[a] /= m; No[a] /= m; Ny[a] /= m; }
  /* the scans */
  const num = new Float32Array(n); const den = new Float32Array(n); const C = new Float32Array(n * 3);
  const got = {};
  for (const [name, x0, x1, y0, y1, sAt, yAt, big, turn, flip, deep, push] of PLACES) {
    const S = got[name] || (got[name] = ready(load(work, name), name.startsWith('rock_face') ? 1.5 : 4.0));
    const hw = (x1 - x0) / 2; const hh = (y1 - y0) / 2; const c = Math.cos(turn); const sn = Math.sin(turn);
    const R = Math.hypot(hw, hh); const reachS = R * big + 3;
    let oRef = 0; { const i = clamp(Math.round(sAt / ds), 0, W - 1); let m = 1e9; for (let j = CAP; j < H; j++) if (Math.abs(Y[j * W + i] - yAt) < m) { m = Math.abs(Y[j * W + i] - yAt); oRef = Ob[j * W + i]; } }
    for (let j = CAP; j < H; j++) for (let i = 0; i < W; i++) {
      const a = j * W + i; const dx = At[a] - sAt; if (Math.abs(dx) > reachS) continue; const dy = yAt - Y[a]; const dz = Ob[a] - oRef;
      if (Math.abs(dy) > R * big + 3) continue;
      const f = Math.max(0, No[a]) ** 3; const t = Math.abs(Ny[a]) ** 3; const e = Math.abs(Ns[a]) ** 3; const all = f + t + e;
      for (let way = 0; way < 3; way++) {
        const share = (way === 0 ? f : way === 1 ? t : e) / all; if (share < 0.03) continue;
        const px = (way === 2 ? dx * 0.3 + dz : dx) / big; const py = (way === 1 ? dy * 0.3 + dz : dy) / big;
        let qx = px * c + py * sn; const qy = py * c - px * sn; if (flip) qx = -qx;
        if (Math.abs(qx) > hw || Math.abs(qy) > hh) continue;
        const fx = (qx + x0 + hw) * S.dots - 0.5; const fy = (qy + y0 + hh) * S.dots - 0.5;
        const ix = Math.floor(fx); const iy = Math.floor(fy); if (ix < 0 || iy < 0 || ix >= S.w - 1 || iy >= S.h - 1) continue;
        const k = iy * S.w + ix; const edge = Math.min(S.d[k] / S.dots, hw - Math.abs(qx), hh - Math.abs(qy)) * big; if (edge <= 0.02) continue;
        const tx = fx - ix; const ty = fy - iy; const g = (P, m, z, q) => mix(mix(P[k * m + q], P[(k + 1) * m + q], tx), mix(P[(k + S.w) * m + q], P[(k + S.w + 1) * m + q], tx), ty) * z;
        const r = g(S.r, 1, big * deep, 0);
        // Whichever is further out, near enough; and nobody insists at his own edge.
        const w = share * share * smooth(0, 2.6, edge) * Math.exp(1.5 * (r * 0.6 + push + (noise(At[a] * 0.5, Y[a] * 0.5, 90) - 0.5) * 1.6));
        num[a] += w * r; den[a] += w; for (let q = 0; q < 3; q++) C[a * 3 + q] += w * g(S.lin, 3, 1 / S.avg[q], q);
      }
    }
  }
  /* what the scans do not reach, and what every rock has: it breaks along planes. And the heap at the foot. */
  const D = new Float32Array(n);
  for (let j = CAP; j < H; j++) for (let i = 0; i < W; i++) {
    const a = j * W + i; const top = Math.abs(Ny[a]) > 0.72 ? 1 : 0; const side = !top && Math.abs(Ns[a]) > 0.75 ? 1 : 0;
    const s = side ? At[a] * 0.3 + Ob[a] : At[a]; const y = top ? Y[a] * 0.3 - Ob[a] : Y[a];
    const cover = smooth(0.0, 0.25, den[a]); let o = den[a] > 0 ? num[a] / den[a] * cover : 0;
    if (den[a] > 1e-6) for (let q = 0; q < 3; q++) C[a * 3 + q] = mix(1, C[a * 3 + q] / den[a], cover); else C[a * 3] = C[a * 3 + 1] = C[a * 3 + 2] = 1;
    let cut = 0;
    for (const [w, h, much, k] of [[4.6, 3.1, 1.5, 200], [1.7, 1.15, 0.62, 210]]) {
      const wx = (fbm(s * 0.35 / w * 2, y * 0.35 / w * 2, k) - 0.5) * 1.1; const wy = (fbm(s * 0.35 / w * 2 + 9, y * 0.35 / w * 2, k + 3) - 0.5) * 1.1;
      const v = (y + s * 0.10) / h + wy; const row = Math.floor(v); const u = (s + y * 0.18) / (w * (0.7 + 0.7 * hash(row, 1, k))) + wx + hash(row, 2, k); const col = Math.floor(u);
      const fu = u - col - 0.5; const fv = v - row - 0.5; const id = hash(col, row, k + 5);
      const e = Math.min(0.5 - Math.abs(fu), (0.5 - Math.abs(fv)) * h / w) * w;
      const face = (id - 0.5) * much + fu * (hash(col, row, k + 6) - 0.5) * much * 1.5 + fv * (hash(col, row, k + 7) - 0.5) * much * 1.5;
      const share = mix(1.1, 0.32, cover) * (1 - 0.5 * top);
      o += face * share; const crack = smooth(0.16, 0.0, e) * (0.4 + 0.6 * hash(col, row, k + 8)); o -= crack * 0.22 * share; cut = Math.max(cut, crack * share * 0.5);
    }
    const buried = smooth(0.25, 1.6, loose[a] + (noise(At[a] * 0.8, Y[a] * 0.8, 98) - 0.5) * 0.9);
    if (buried > 0) { const u = At[a]; const v = Y[a] * 1.1; const h = rubble(u, v, 1.5, 500) * 0.8 + rubble(u, v, 0.55, 510) * 0.8; o = mix(o, h, buried); const t = 0.8 + 0.35 * noise(u * 1.3, v * 1.3, 520); for (let q = 0; q < 3; q++) C[a * 3 + q] = mix(C[a * 3 + q], t, buried); }
    D[a] = o; loose[a] = buried; const dark = 1 - cut * 0.45; for (let q = 0; q < 3; q++) C[a * 3 + q] *= dark;
  }
  /* out it goes. What sticks out of the edge is held level with it, so that no piece flies. */
  const X = new Float32Array(n); const Z = new Float32Array(n); const O = new Float32Array(n);
  for (let j = CAP; j < H; j++) for (let i = 0; i < W; i++) {
    const a = j * W + i; const lx = along(line.x, At[a]); const lz = along(line.z, At[a]); const nx = along(line.nx, At[a]); const nz = along(line.nz, At[a]);
    const near = mix(0.34, 1, smooth(7.4, 10.5, Math.abs(lx))); const top = smooth(0, 1.2, along(line.top, At[a]) - Y[a]); const k = D[a] * near * mix(1, 0.55, smooth(0.45, 0.85, Math.abs(Ny[a])));
    O[a] = Ob[a] + No[a] * k + (1 - Math.abs(No[a])) * 0; Y[a] += Ny[a] * k * top; const al = Ns[a] * k;
    X[a] = lx + nx * O[a] + nz * al; Z[a] = lz + nz * O[a] - nx * al;
  }
  /* the plateau: back from the edge and up, with soil on it */
  for (let j = 0; j < CAP; j++) {
    const b = Math.pow((CAP - j) / CAP, 1.5) * 13;
    for (let i = 0; i < W; i++) {
      const a = j * W + i; const e = CAP * W + i; const s = At[e]; At[a] = s; const nx = along(line.nx, s); const nz = along(line.nz, s); const river = smooth(11.5, 7.8, Math.abs(along(line.x, s)));
      const back = b + (fbm(s * 0.5, b * 0.5, 120) - 0.5) * 1.1 * smooth(0, 1.5, b);
      O[a] = O[e] - back; X[a] = X[e] - nx * back; Z[a] = Z[e] - nz * back;
      Y[a] = Y[e] + (1 - river) * (b * 0.30 + (fbm(s * 0.45 + 40, b * 0.45, 130) - 0.5) * 1.9 * smooth(0, 2, b) - 0.35 * smooth(0, 0.6, b)) - river * b * 0.02;
      C[a * 3] = C[a * 3 + 1] = C[a * 3 + 2] = 1; loose[a] = 1;
    }
  }
  return { W, H, LEN, ds, line, At, X, Y, Z, O, D, C, loose, CAP };
}
/** From a first go: where along the wall every point should be, so that all of them lie about as far apart. */
export function evenOut(G, W, H) {
  const w = G.W; const h = G.H; const E = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w - 1; i++) { const a = j * w + i; E[a] = clamp(Math.hypot(G.X[a + 1] - G.X[a], G.Y[a + 1] - G.Y[a], G.Z[a + 1] - G.Z[a]) / G.ds, 0.6, 3.2); }
  const S = soften(w, h, E, Math.round(0.4 / G.ds), Math.round(3.0 / 0.055 * h / 1024)); const U = new Float32Array(w * h);
  for (let j = 0; j < h; j++) { const q = j * w; let sum = 0; for (let i = 0; i < w - 1; i++) sum += S[q + i]; let k = 0; let got = 0; for (let i = 0; i < w; i++) { const want = sum * i / (w - 1); while (k < w - 2 && got + S[q + k] < want) { got += S[q + k]; k++; } U[q + i] = (k + clamp((want - got) / S[q + k])) * G.ds; } }
  const V = soften(w, h, U, 4, 12); const out = new Float32Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = Math.min(w - 1.001, i / (W - 1) * (w - 1)); const y = Math.min(h - 1.001, j / (H - 1) * (h - 1)); const a = Math.floor(y) * w + Math.floor(x); const fx = x % 1; const fy = y % 1; out[j * W + i] = mix(mix(V[a], V[a + 1], fx), mix(V[a + w], V[a + w + 1], fx), fy); }
  return out;
}

/** A box average, over the edge of the picture as at the edge. */
export function soften(w, h, src, rx, ry = rx) {
  const T = new Float32Array(w * h); const R = new Float32Array(w * h); const kx = 1 / (2 * rx + 1); const ky = 1 / (2 * ry + 1);
  for (let y = 0; y < h; y++) { let s = 0; const q = y * w; for (let x = -rx; x <= rx; x++) s += src[q + clamp(x, 0, w - 1)]; for (let x = 0; x < w; x++) { T[q + x] = s * kx; s += src[q + Math.min(w - 1, x + rx + 1)] - src[q + Math.max(0, x - rx)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -ry; y <= ry; y++) s += T[clamp(y, 0, h - 1) * w + x]; for (let y = 0; y < h; y++) { R[y * w + x] = s * ky; s += T[Math.min(h - 1, y + ry + 1) * w + x] - T[Math.max(0, y - ry) * w + x]; } }
  return R;
}
/** Which way every point faces, in the gorge's own space. */
export function facing(G) {
  const { W, H, X, Y, Z } = G; const N = new Float32Array(W * H * 3);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const a = j * W + i; const l = i ? a - 1 : a; const r = i < W - 1 ? a + 1 : a; const u = j ? a - W : a; const d = j < H - 1 ? a + W : a;
    const ax = X[r] - X[l]; const ay = Y[r] - Y[l]; const az = Z[r] - Z[l]; const bx = X[u] - X[d]; const by = Y[u] - Y[d]; const bz = Z[u] - Z[d];
    const nx = ay * bz - az * by; const ny = az * bx - ax * bz; const nz = ax * by - ay * bx; const m = Math.hypot(nx, ny, nz) || 1;
    N[a * 3] = nx / m; N[a * 3 + 1] = ny / m; N[a * 3 + 2] = nz / m;
  }
  return { N, X, Z };
}
