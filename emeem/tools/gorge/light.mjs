/**
 * tools/gorge/light.mjs - what the sun and the sky do down there.
 *
 * The sun does not move while the shot runs and stands in the same place at every hour
 * (engine/renderer.js), so what it reaches is worked out here, with an edge that gets softer the
 * further off whatever throws the shadow is, which no shadow map on a phone could do over ninety
 * metres. With it: how much of the sky each place sees, and how much light comes to it from
 * sunlit rock across the way.
 */
import { DROP, LINE, S0, S1, SUN, clamp, mix, hash, dice } from './lib.mjs';
import { BOTTOM } from './wall.mjs';

const CELL = 0.2;
const BOX = { x: -46, y: -50, z: -62, nx: 460, ny: 400, nz: 440 };       // to y = 30, z = 26

/** A block of space: 255 is rock, less is leaves, 0 is air. The rock is a shell half a metre thick; nobody looks from inside it. */
export function fill(G, F, trees, more = []) {
  const { nx, ny, nz } = BOX; const V = new Uint8Array(nx * ny * nz);
  const { W, H, X, Y, Z } = G; const N = F.N;
  for (let a = 0; a < W * H; a++) for (let d = 0; d < 3; d++) put(V, X[a] - N[a * 3] * d * 0.19, Y[a] - N[a * 3 + 1] * d * 0.19, Z[a] - N[a * 3 + 2] * d * 0.19, 255);
  // Downstream of what is made in earnest: more of the same, without the detail.
  for (let q = 0; q < LINE.len; q += 0.15) { if (q > S0 + 1 && q < S1 - 1) continue; const k = Math.min(LINE.n - 1, Math.round(q / LINE.step)); for (let y = BOTTOM; y < 5.5; y += 0.15) { const o = (-20 - y) * 0.05 + 2 * hash(Math.floor(q * 0.4), Math.floor(y * 0.2), 300); for (let d = 0; d < 3; d++) put(V, LINE.x[k] + LINE.nx[k] * (o - d * 0.19), y, LINE.z[k] + LINE.nz[k] * (o - d * 0.19), 255); } }
  for (const m of more) for (let i = 0; i < m.P.length; i += 3) for (let d = 0; d < 3; d++) put(V, m.P[i] - m.N[i] * (0.1 + d * 0.19), m.P[i + 1] - m.N[i + 1] * (0.1 + d * 0.19), m.P[i + 2] - m.N[i + 2] * (0.1 + d * 0.19), 255);
  const rnd = dice(3313);
  for (const t of trees) {
    for (let y = 0; y < t.H * 0.95; y += CELL) for (let k = 0; k < 2; k++) put(V, t.x + k * CELL, t.y + y, t.z, 230);
    const n = Math.round(t.H * 22);
    for (let b = 0; b < n; b++) {
      const h = t.base + (t.H - t.base) * rnd() ** 1.15; const k = 1 - (h - t.base) / (t.H - t.base); const r = (t.R || 2.6) * (0.25 + 0.75 * k ** 0.8) * Math.sqrt(rnd()); const a = rnd() * 6.283; const big = 0.25 + 0.5 * rnd() * (0.4 + k);
      const cx = t.x + Math.cos(a) * r; const cy = t.y + h; const cz = t.z + Math.sin(a) * r;
      for (let x = -big; x <= big; x += CELL) for (let y = -big * 0.5; y <= big * 0.5; y += CELL) for (let z = -big; z <= big; z += CELL) if (x * x + 4 * y * y + z * z < big * big) put(V, cx + x, cy + y, cz + z, 120);
    }
  }
  return V;
}
function put(V, x, y, z, v) {
  const ix = Math.floor((x - BOX.x) / CELL); const iy = Math.floor((y - BOX.y) / CELL); const iz = Math.floor((z - BOX.z) / CELL);
  if (ix < 0 || iy < 0 || iz < 0 || ix >= BOX.nx || iy >= BOX.ny || iz >= BOX.nz) return;
  const a = (iy * BOX.nz + iz) * BOX.nx + ix; if (V[a] < v) V[a] = v;
}
export const solid = (V, x, y, z) => { const ix = Math.floor((x - BOX.x) / CELL); const iy = Math.floor((y - BOX.y) / CELL); const iz = Math.floor((z - BOX.z) / CELL); return ix < 0 || iy < 0 || iz < 0 || ix >= BOX.nx || iy >= BOX.ny || iz >= BOX.nz ? 0 : V[(iy * BOX.nz + iz) * BOX.nx + ix]; };
/** What gets through from here in a direction; where it ended is left in `end`. */
const end = { at: -1 };
function see(V, x, y, z, dx, dy, dz, far) {
  let t = 1; let d = 0; let step = CELL * 0.9; const i = 1 / CELL;
  end.at = -1;
  while (d < far) {
    const ix = ((x - BOX.x) * i) | 0; const iy = ((y - BOX.y) * i) | 0; const iz = ((z - BOX.z) * i) | 0;
    if (iy >= BOX.ny || ix < 0 || iz < 0 || ix >= BOX.nx || iz >= BOX.nz || x < BOX.x || z < BOX.z) return t;
    if (iy < 0 || y < BOX.y) return 0;
    const a = (iy * BOX.nz + iz) * BOX.nx + ix; const v = V[a];
    if (v === 255) { end.at = a; return 0; }
    if (v) { t *= 1 - v / 255 * 0.75; if (t < 0.03) return 0; }
    x += dx * step; y += dy * step; z += dz * step; d += step; if (d > 12) step = CELL * 1.6;
  }
  return t;
}

/** Ways to look over a hemisphere, as much of each as a matt surface takes. */
const DIRS = (() => { const n = 48; const D = []; for (let i = 0; i < n; i++) { const r = Math.sqrt((i + 0.5) / n); const a = i * 2.399963; D.push([r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)]); } return D; })();
const DISC = (() => { const n = 12; const D = []; for (let i = 0; i < n; i++) { const r = Math.sqrt((i + 0.5) / n) * 0.0135; const a = i * 2.399963; D.push([r * Math.cos(a), r * Math.sin(a)]); } return D; })();
const SX = (() => { const a = [SUN[2], 0, -SUN[0]]; const l = Math.hypot(...a); return a.map((v) => v / l); })();
const SY = [SUN[1] * SX[2] - SUN[2] * SX[1], SUN[2] * SX[0] - SUN[0] * SX[2], SUN[0] * SX[1] - SUN[1] * SX[0]];

export function sunAt(V, x, y, z, turn = 0) {
  let t = 0; let n = 0; const c = Math.cos(turn * 6.283); const s = Math.sin(turn * 6.283);
  for (const [a, b] of DISC) {
    const u = a * c - b * s; const v = a * s + b * c;
    t += see(V, x, y, z, SUN[0] + SX[0] * u + SY[0] * v, SUN[1] + SX[1] * u + SY[1] * v, SUN[2] + SX[2] * u + SY[2] * v, 110); n++;
    if (n === 4 && (t === 0 || t === 4)) break;        // all of it or none: no need to ask the rest
  }
  return t / n;
}
/** How much of the sky it faces it can see, and how much sunlit rock. `lit` has the sun for every block that is rock. */
export function skyAt(V, lit, x, y, z, nx, ny, nz, turn, out, few) {
  let ax = Math.abs(nx) > 0.9 ? 0 : 1; let ay = 0; if (!ax) ay = 1;
  let tx = ay * nz; let ty = -ax * nz; let tz = ax * ny - ay * nx; const l = Math.hypot(tx, ty, tz); tx /= l; ty /= l; tz /= l;
  const bx = ny * tz - nz * ty; const by = nz * tx - nx * tz; const bz = nx * ty - ny * tx;
  const c = Math.cos(turn * 6.283); const s = Math.sin(turn * 6.283); let sky = 0; let bounce = 0; let n = 0; let open = 0;
  for (let i = 0; i < DIRS.length; i += few ? 3 : 1) {
    const [p, q, w] = DIRS[i]; const u = p * c - q * s; const v = p * s + q * c;
    const dx = tx * u + bx * v + nx * w; const dy = ty * u + by * v + ny * w; const dz = tz * u + bz * v + nz * w; n++;
    const t = see(V, x, y, z, dx, dy, dz, 60);
    if (dy > -0.05) { const k = 0.55 + 0.45 * Math.max(0, dy); sky += t * k; open += k; }
    if (end.at >= 0 && lit) bounce += lit[end.at] / 255;
  }
  out[0] = sky / Math.max(open, n * 0.12); out[1] = bounce / n; return out;
}

/** Sun, sky and borrowed light for every second point of the wall. */
export function lightWall(G, F, V, few = false) {
  const { W, H } = G; const w = W >> 1; const h = H >> 1; const L = new Float32Array(w * h * 3); const lit = new Uint8Array(V.length);
  const p = (i, j, k) => { const a = (j * 2 + 1) * W + i * 2 + 1; k[0] = G.X[a]; k[1] = G.Y[a]; k[2] = G.Z[a]; k[3] = F.N[a * 3]; k[4] = F.N[a * 3 + 1]; k[5] = F.N[a * 3 + 2]; return k; };
  const k = [0, 0, 0, 0, 0, 0]; const out = [0, 0];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    p(i, j, k); const nl = k[3] * SUN[0] + k[4] * SUN[1] + k[5] * SUN[2]; const o = 0.34;
    const s = nl < -0.25 ? 0 : sunAt(V, k[0] + k[3] * o + SUN[0] * 0.1, k[1] + k[4] * o + SUN[1] * 0.1, k[2] + k[5] * o + SUN[2] * 0.1, hash(i, j, 400)); L[(j * w + i) * 3] = s;
    const e = Math.round(255 * s * Math.max(0, nl));
    for (let d = 0; d < 3; d++) { const x = k[0] - k[3] * d * 0.15; const y = k[1] - k[4] * d * 0.15; const z = k[2] - k[5] * d * 0.15; const ix = ((x - BOX.x) / CELL) | 0; const iy = ((y - BOX.y) / CELL) | 0; const iz = ((z - BOX.z) / CELL) | 0; if (ix < 0 || iy < 0 || iz < 0 || ix >= BOX.nx || iy >= BOX.ny || iz >= BOX.nz) continue; const c = (iy * BOX.nz + iz) * BOX.nx + ix; if (lit[c] < e) lit[c] = e; }
  }
  const half = 2; const w2 = w / half; const h2 = h / half; const S = new Float32Array(w2 * h2 * 2);
  for (let j = 0; j < h2; j++) for (let i = 0; i < w2; i++) { p(i * half, j * half, k); skyAt(V, lit, k[0] + k[3] * 0.34, k[1] + k[4] * 0.34, k[2] + k[5] * 0.34, k[3], k[4], k[5], hash(i, j, 401), out, few); S[(j * w2 + i) * 2] = out[0]; S[(j * w2 + i) * 2 + 1] = out[1]; }
  // Smoothed over its neighbours, which were asked in other directions.
  const at = (x, y, c) => S[(clamp(y, 0, h2 - 1) * w2 + clamp(x, 0, w2 - 1)) * 2 + c];
  const T = new Float32Array(S.length);
  for (let j = 0; j < h2; j++) for (let i = 0; i < w2; i++) for (let c = 0; c < 2; c++) { let v = 0; for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) v += at(i + x, j + y, c) * (x ? 1 : 2) * (y ? 1 : 2); T[(j * w2 + i) * 2 + c] = v / 16; }
  const tt = (x, y, c) => T[(clamp(y, 0, h2 - 1) * w2 + clamp(x, 0, w2 - 1)) * 2 + c];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const fx = i / half - 0.25; const fy = j / half - 0.25; const x = Math.floor(fx); const y = Math.floor(fy); for (let c = 0; c < 2; c++) L[(j * w + i) * 3 + 1 + c] = mix(mix(tt(x, y, c), tt(x + 1, y, c), fx - x), mix(tt(x, y + 1, c), tt(x + 1, y + 1, c), fx - x), fy - y); }
  return { w, h, L, lit };
}
export { BOX, CELL };
