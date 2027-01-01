/**
 * tools/gorge/lib.mjs - what every part of the gorge's baker needs: dice, noise, the
 * line the wall follows on a map, and where the camera stands during the shot.
 *
 * Axes as in entities/fallsSet.js: the lip is at z = 0, +Z is upstream, y = 0 is the lake
 * and y = -DROP the pool. `s` runs along the wall in metres, from downstream on the right
 * (x > 0) round behind the fall and down the other side. `out` is metres from that line
 * into the gorge.
 */
export const DROP = 46;
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;
export const dice = (seed) => () => { seed = (Math.imul(seed, 48271) >>> 0) % 2147483647; return seed / 2147483647; };

const TAB = new Float32Array(65536);
{ const r = dice(90210); for (let i = 0; i < TAB.length; i++) TAB[i] = r(); }
export const hash = (i, j, k = 0) => TAB[(Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(k, 83492791)) >>> 7 & 65535];
/** Smooth noise, 0 to 1. */
export function noise(x, y, k = 0) {
  const i = Math.floor(x); const j = Math.floor(y);
  let f = x - i; let g = y - j;
  f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g);
  const a = hash(i, j, k); const b = hash(i + 1, j, k); const c = hash(i, j + 1, k); const d = hash(i + 1, j + 1, k);
  return a + (b - a) * f + (c - a + (a - b - c + d) * f) * g;
}
export const fbm = (x, y, k = 0) => noise(x, y, k) * 0.5 + noise(x * 2.07 + 9.1, y * 2.07 + 5.3, k + 1) * 0.28 + noise(x * 4.3 + 3.7, y * 4.3 + 7.9, k + 2) * 0.22;

/* ------------------------------------------------------------- the line */
// It is narrower than it was where the camera is not, and no two stretches of it are alike.
const WAY = [[23, -60], [19.5, -48], [19, -40], [21.5, -32], [20, -24], [21.5, -16], [22, -9.5], [20.2, -3.6], [16, 0.6], [10.6, 3.6], [5.0, 5.8], [0, 6.4], [-5.0, 5.7], [-10.4, 3.2], [-15.6, -0.4], [-20.2, -5.4], [-22.8, -12], [-22, -19.5], [-19.5, -27], [-21, -35], [-23, -44], [-22, -60]];
function spline() {
  const P = [];
  for (let i = 0; i < WAY.length - 1; i++) {
    const a = WAY[Math.max(0, i - 1)]; const b = WAY[i]; const c = WAY[i + 1]; const d = WAY[Math.min(WAY.length - 1, i + 2)];
    for (let k = 0; k < 40; k++) {
      const t = k / 40; const t2 = t * t; const t3 = t2 * t;
      P.push([0, 1].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t2 + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t3)));
    }
  }
  return P;
}
/** x, z and the way in (nx, nz), every five centimetres along it. */
export const LINE = (() => {
  const P = spline(); const at = [0];
  for (let i = 1; i < P.length; i++) at.push(at[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const len = at[at.length - 1]; const step = 0.05; const n = Math.floor(len / step) + 1;
  const x = new Float32Array(n); const z = new Float32Array(n); const nx = new Float32Array(n); const nz = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++) {
    const s = i * step; while (j < P.length - 2 && at[j + 1] < s) j++;
    const t = (s - at[j]) / (at[j + 1] - at[j]);
    x[i] = mix(P[j][0], P[j + 1][0], t); z[i] = mix(P[j][1], P[j + 1][1], t);
  }
  // The way in turns more slowly than the line does, so that what sticks out never runs into itself.
  const R = 110;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - R); const b = Math.min(n - 1, i + R); const dx = x[b] - x[a]; const dz = z[b] - z[a]; const l = Math.hypot(dx, dz);
    nx[i] = -dz / l; nz[i] = dx / l;
  }
  return { n, step, len, x, z, nx, nz };
})();
export const onLine = (x, z) => { let b = 0; let m = 1e9; for (let i = 0; i < LINE.n; i++) { const d = (LINE.x[i] - x) ** 2 + (LINE.z[i] - z) ** 2; if (d < m) { m = d; b = i; } } return b * LINE.step; };
/** The stretch that the camera ever sees, and that is therefore made. */
export const S0 = onLine(20, -37.5); export const S1 = onLine(-21.5, -37.5);

/* ----------------------------------------------------------- the camera */
/** As entities/falls.js moves it: u from 0 to 0.93 is the long shot; k >= 0 is seconds into the short one. */
export function longShot(u) {
  const e = u * u * (3 - 2 * u); const py = -DROP * (u * u * u * 0.30 + u * u * 0.56 + u * 0.14);
  return { at: [14 * Math.cos(e * Math.PI * 0.5), py - 6 + e * 24, -14 - e * 30], to: [0, py * (1 - 0.55 * e) - 4 - e * 9.2, -1.5], fov: 62 + e * 20 };
}
export const ROCK = [2.1, 0.9, -7.7];
export function shortShot(k) {
  const after = Math.max(0, k - 0.62); const hit = k >= 0.62;
  return { at: [ROCK[0] - 6.4 + after * 0.4, -DROP + 1.9 + after * 0.5, ROCK[2] - 4.6 - after * 0.7], to: [ROCK[0] * 0.9, -DROP + (hit ? 1.7 + Math.min(1.2, after * 1.4) : Math.max(1.7, 5 * (1 - k))), ROCK[2]], fov: 54 };
}
/** Toward the sun, in the gorge: engine/renderer.js turns it round for this shot. */
export const SUN = (() => { const v = [-0.56, 0.68, -0.47]; const l = Math.hypot(...v); return v.map((c) => c / l); })();
