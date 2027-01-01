/**
 * tools/gorge/stones.mjs - what has come down, and what has got a hold.
 *
 * Fallen blocks are cut here with flat planes, the way rock breaks; the ones water has
 * rolled are scans. Where each of them lies, how deep it has sunk and which trees,
 * ferns and logs are on which ledge is settled here too, because their shadows
 * have to be in the light that is worked out after this.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openScan } from '../trees/scan.mjs';
import { DROP, ROCK, SUN, clamp, smooth, mix, dice, hash, noise, fbm, longShot, shortShot } from './lib.mjs';
import { sunAt, skyAt, solid as solidAt } from './light.mjs';
import { thinShape, fewer, pack3 } from './mesh.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROPS = join(HERE, '../../public/assets/prop');

/* --------------------------------------------------------------- shapes */
const n3 = (x, y, z, k) => { const i = Math.floor(z); let f = z - i; f = f * f * (3 - 2 * f); return mix(noise(x + i * 17.3, y - i * 9.1, k), noise(x + (i + 1) * 17.3, y - (i + 1) * 9.1, k), f); };
/** A ball of points, as six sides of a cube blown up. */
function ball(n) {
  const P = []; const I = [];
  for (let s = 0; s < 6; s++) {
    const o = P.length / 3;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const u = Math.tan((i / n - 0.5) * Math.PI / 2); const v = Math.tan((j / n - 0.5) * Math.PI / 2); const p = [[1, v, -u], [-1, v, u], [u, 1, -v], [u, -1, v], [u, v, 1], [-u, v, -1]][s]; const l = Math.hypot(...p); P.push(p[0] / l, p[1] / l, p[2] / l); }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = o + j * (n + 1) + i; I.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); }
  }
  return { P: new Float32Array(P), I: new Uint32Array(I) };
}
/** A block broken out of a cliff: six rough cuts, a few corners knocked off, a ledge where a piece has split away. */
function block(seed, long, n = 44, rough = 1) {
  const r = dice(seed * 7919 + 13); const B = ball(n); const cuts = [];
  const tilt = () => (r() - 0.5) * (rough > 1 ? 0.74 : 0.9);
  for (const [ax, h] of [[0, 1], [1, 0.52 + r() * 0.25], [2, 0.62 + r() * 0.22]]) for (const s of [1, -1]) { const d = [tilt(), tilt(), tilt()]; d[ax] = s; const l = Math.hypot(...d); cuts.push([d[0] / l, d[1] / l, d[2] / l, h * (0.84 + r() * 0.3) * (ax === 0 ? long : 1)]); }
  for (let i = 0; i < (rough > 1 ? 5 : 8) + (r() * 3 | 0); i++) { const d = [r() - 0.5, r() * 0.8 - 0.3, r() - 0.5]; const l = Math.hypot(...d); cuts.push([d[0] / l, d[1] / l, d[2] / l, (rough > 1 ? 0.60 : 0.50) + r() * 0.34]); }
  const sp = [r() - 0.5, (r() - 0.5) * 0.5, r() - 0.5]; { const l = Math.hypot(...sp); for (let q = 0; q < 3; q++) sp[q] /= l; } const sAt = 0.12 + r() * 0.3; const sBy = 0.10 + r() * 0.10;
  const P = B.P;
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i]; const y = P[i + 1]; const z = P[i + 2]; let t = 9; let t2 = 9;
    for (const c of cuts) { const k = x * c[0] + y * c[1] + z * c[2]; if (k > 0.02) { const h = c[3] / k; if (h < t) { t2 = t; t = h; } else if (h < t2) t2 = h; } }
    if (x * sp[0] + y * sp[1] + z * sp[2] > sAt) t -= sBy * smooth(0, 0.05, x * sp[0] + y * sp[1] + z * sp[2] - sAt);
    const worn = smooth(0.10, 0, t2 - t) * (0.02 + 0.06 * n3(x * 5 + seed, y * 5, z * 5, 800));       // edges lose a little, not evenly
    if (rough > 1) {
      // It split off along a bed: skins of it have come away since, each with a torn edge, and two joints run right through.
      const face = Math.abs(y * t) > 0.36 ? 1 : 0.35; const u = x * t; const v = z * t;
      const depth = fbm(u * 1.5 + 3, v * 1.5 + 9, 841) * 5 + noise(u * 7, v * 7, 842) * 0.55; const step = Math.floor(depth); t -= ((4 - step) * 0.085 + smooth(0.16, 0, depth - step) * 0.02) * face;
      const row = Math.floor(y * 6.5 + noise(u * 2, v * 2, 843)); t -= (hash(row, 3, 831) - 0.2) * 0.06 * (1 - face * 0.8);
      for (const [nx, nz, at] of [[0.95, 0.3, 0.31], [0.35, -0.94, 0.12], [0.99, -0.12, -0.42]]) { const q = Math.abs(u * nx + v * nz - at + (noise(u * 4, v * 4, 844) - 0.5) * 0.09); t -= smooth(0.055, 0, q) * 0.11; } }
    t *= 1 - worn; const f = (n3(x * 2.6 + seed * 3, y * 2.6, z * 2.6, 810) - 0.5) * 0.10 + (n3(x * 8 + seed * 3, y * 8, z * 8, 820) - 0.5) * 0.035; t *= 1 + f;
    P[i] = x * t; P[i + 1] = y * t; P[i + 2] = z * t;
  }
  return B;
}
function scan(dir, name, node) {
  const p = openScan(join(dir, name, `${name}.gltf`)).tree(node)[0]; const P = new Float32Array(p.pos); return { P, I: new Uint32Array(p.idx) };
}
/** In the middle of itself, and a metre from there to its furthest side. */
function settle(M) {
  const lo = [9e9, 9e9, 9e9]; const hi = [-9e9, -9e9, -9e9]; for (let i = 0; i < M.P.length; i++) { lo[i % 3] = Math.min(lo[i % 3], M.P[i]); hi[i % 3] = Math.max(hi[i % 3], M.P[i]); }
  const k = 2 / Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]); for (let i = 0; i < M.P.length; i++) M.P[i] = (M.P[i] - (lo[i % 3] + hi[i % 3]) / 2) * k; return M;
}
/** The game's own scanned stones, which cost nothing more to fetch. */
function fromProps() {
  const meta = JSON.parse(readFileSync(join(PROPS, 'props.json'), 'utf8')); const b = readFileSync(join(PROPS, 'props.bin')); const bin = b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
  return (name, lod) => { const l = meta[name].lods[lod]; const q = new Int16Array(bin, l.p, l.v * 4); const nn = new Int8Array(bin, l.n, l.v * 4); const P = new Float32Array(l.v * 3); const N = new Float32Array(l.v * 3); for (let i = 0; i < l.v; i++) for (let c = 0; c < 3; c++) { P[i * 3 + c] = q[i * 4 + c] * l.ext / 32767; N[i * 3 + c] = nn[i * 4 + c] / 127; } return { P, N, I: new Uint16Array(bin, l.x, l.i) }; };
}

/* --------------------------------------------------------------- places */
const turn = (yaw, tip, roll) => { // as THREE.Euler(tip, yaw, roll, 'YXZ')
  const cy = Math.cos(yaw); const sy = Math.sin(yaw); const cx = Math.cos(tip); const sx = Math.sin(tip); const cz = Math.cos(roll); const sz = Math.sin(roll);
  return [cy * cz + sy * sx * sz, sy * sx * cz - cy * sz, sy * cx, cx * sz, cx * cz, -sx, cy * sx * sz - sy * cz, sy * sz + cy * sx * cz, cy * cx];
};
const put = (M, t) => {
  const R = turn(t.yaw, t.tip, t.roll); const n = M.P.length / 3; const P = new Float32Array(n * 3); const N = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const x = M.P[i * 3] * t.sx; const y = M.P[i * 3 + 1] * t.sy; const z = M.P[i * 3 + 2] * t.sz; const a = M.N[i * 3] / t.sx; const b = M.N[i * 3 + 1] / t.sy; const c = M.N[i * 3 + 2] / t.sz; const l = Math.hypot(a, b, c) || 1;
    for (let q = 0; q < 3; q++) { P[i * 3 + q] = R[q * 3] * x + R[q * 3 + 1] * y + R[q * 3 + 2] * z + [t.x, t.y, t.z][q]; N[i * 3 + q] = (R[q * 3] * a + R[q * 3 + 1] * b + R[q * 3 + 2] * c) / l; }
  }
  return { P, N, I: M.I };
};

export async function dress({ G, F, S: see, scans, work }) {
  const PH = process.env.STONES || scans; const prop = fromProps(); const S = [];
  const add = async (name, M, tris, few) => { const t = await thinShape(settle(M), tris, few); S.push({ name, ...t }); };
  // Cut ones first, by size of what is made of them; then the scans the game did not have.
  for (let k = 0; k < 7; k++) await add(`cut${k}`, block(k + 1, [1, 1.25, 0.9, 1.5, 1.1, 1.0, 1.35][k]), 420, 90);
  await add('b2', scan(PH, 'namaqualand_boulder_02', 'boulder_02'), 900, 200);
  await add('b3', scan(PH, 'namaqualand_boulder_03', 'boulder_03_LOD0'), 620, 120);
  await add('b4', scan(PH, 'namaqualand_boulder_04', 'boulder_04'), 620, 120);
  await add('slab', block(23, 1.1, 120, 2), 3800, 500);
  await add('hero', scan(PH, 'boulder_01', 'boulder_01'), 9000, 2600);
  for (const k of ['rockA1', 'rockA4', 'rockA5', 'rockA6', 'rockB11', 'rockB13', 'rockB08', 'rockB10', 'rockC1', 'rockD1']) { const a = prop(k, 0); const b = prop(k, 1); let m = 0; for (const v of a.P) m = Math.max(m, Math.abs(v)); for (const M of [a, b]) { for (let i = 0; i < M.P.length; i++) M.P[i] /= m; } S.push({ name: k, prop: k, by: 1 / m, P: a.P, N: a.N, I: a.I, few: b }); }
  const idx = Object.fromEntries(S.map((s, i) => [s.name, i]));
  const rnd = dice(5501); const items = [];
  const SHARP = ['cut0', 'cut1', 'cut2', 'cut3', 'cut4', 'cut5', 'cut6', 'b2', 'b3', 'rockB11', 'rockB13']; const ROUND = ['b4', 'rockA4', 'rockA1', 'rockA5', 'rockA6', 'rockD1', 'rockB08', 'rockB10', 'rockC1'];
  const last = [];
  const pick = (list) => { let k; do k = list[rnd() * list.length | 0]; while (last.includes(k)); last.push(k); if (last.length > 5) last.shift(); return k; };
  const lay = (shape, x, y, z, r, o = {}) => items.push({ shape: idx[shape], x, y, z, sx: r * (o.sx || 0.9 + rnd() * 0.25), sy: r * (o.sy || 0.8 + rnd() * 0.3), sz: r * (o.sz || 0.9 + rnd() * 0.25), yaw: o.yaw ?? rnd() * 6.283, tip: o.tip ?? (rnd() - 0.5) * 0.7, roll: o.roll ?? (rnd() - 0.5) * 0.7, few: o.few || 0, tone: 0.86 + rnd() * 0.28 });
  /* the one the boat breaks on: as wide, as high and in the same place as the stone that was there */
  lay('hero', 4.7, -DROP + 0.72, -9.6, 3.55, { sx: 1.18, sy: 1.16, sz: 0.98, yaw: 2.15, tip: 0.05, roll: -0.06 });
  /* big ones, standing in the pool; the way the camera and the boat come is left free */
  for (const [k, x, z, r, up, yaw] of [['cut3', 10.6, -3.4, 2.6, 0.55, 0.5], ['b2', 11.6, -12.5, 3.4, 0.35, 2.7], ['cut1', -8.9, -4.0, 2.5, 0.50, 1.1], ['rockA1', -9.9, -12.8, 2.3, 0.15, 0.4], ['b3', 14.2, -19.5, 3.0, 0.25, 0.9], ['cut5', -12.5, -20.5, 3.1, 0.35, 2.2], ['rockA4', 7.3, -18.0, 1.5, 0.05, 1.9], ['cut0', 15.0, -28.5, 3.3, 0.3, 0.3], ['b4', -13.6, -30.0, 2.3, 0.1, 2.9], ['rockB11', 8.6, -6.6, 1.5, 0.15, 4.0], ['rockA5', 1.6, -12.9, 0.95, -0.05, 1.0], ['rockD1', 7.9, -13.3, 1.15, 0.0, 2.0], ['rockB13', -6.9, -7.4, 1.2, 0.05, 5.1], ['cut2', -14.0, -13.0, 2.7, 0.7, 4.2]]) lay(k, x, -DROP + r * up * 0.8, z, r, { yaw });
  /* the slab: eleven metres of wall that has come down and lies half over on where it came from */
  items.push({ shape: idx.slab, x: 18.0, y: -41.0, z: -9.8, sx: 5.4, sy: 2.4, sz: 3.6, yaw: -0.5, tip: 0, roll: 1.1, few: 0, tone: 0.72 });
  /* the slope: on whatever is loose, smaller higher up, and never two in one place */
  const cand = []; const { W, H } = G; for (let j = G.CAP; j < H; j += 3) for (let i = 0; i < W; i += 3) { const a = j * W + i; if (G.loose[a] > 0.45 && G.Y[a] > -DROP - 0.9 && G.Y[a] < -33) cand.push(a); }
  const free = (x, z, r, y) => { for (const t of items) { const d = Math.hypot(t.x - x, t.z - z, (t.y - y) * 0.8); if (d < (Math.max(t.sx, t.sz) + r) * 0.62) return false; } for (const s of [shortShot(0), shortShot(2.4), { at: [ROCK[0], -DROP, ROCK[2]] }, { at: [0, -DROP, -4] }]) if (Math.hypot(s.at[0] - x, s.at[2] - z) < r + 2.6) return false; return true; };
  let n = 0; for (let t = 0; t < 9000 && n < 150; t++) {
    const a = cand[rnd() * cand.length | 0]; const low = clamp((-34 - G.Y[a]) / 12); const big = rnd(); const r = n < 26 ? 1.1 + big * big * 1.5 : n < 80 ? 0.55 + big * 0.6 : 0.24 + big * 0.35; if (n < 26 && low < 0.45) continue;
    if (!free(G.X[a], G.Z[a], r, G.Y[a])) continue; const wash = G.Y[a] < -DROP + 1.0 && rnd() < 0.5; lay(pick(wash ? ROUND : SHARP), G.X[a], G.Y[a] + r * (0.10 + rnd() * 0.2), G.Z[a], r, { few: r < 1.25 ? 1 : 0 }); n++;
  }
  /* and along the water's edge, round ones */
  n = 0; for (let t = 0; t < 6000 && n < 70; t++) { const a = cand[rnd() * cand.length | 0]; if (Math.abs(G.Y[a] + DROP) > 0.5) continue; const r = 0.16 + rnd() * rnd() * 0.5; const x = G.X[a] + G.line.nx[Math.round(G.At[a] / G.ds)] * rnd() * 1.6; const z = G.Z[a] + G.line.nz[Math.round(G.At[a] / G.ds)] * rnd() * 1.6; if (!free(x, z, r, -DROP)) continue; lay(pick(ROUND), x, -DROP + r * 0.15, z, r, { few: 1 }); n++; }
  /* a few that stopped on the way */
  const ledges = []; for (let j = G.CAP + 4; j < H; j += 2) for (let i = 4; i < W - 4; i += 2) { const a = j * W + i; if (F.N[a * 3 + 1] > 0.72 && G.Y[a] < 0 && G.Y[a] > -36 && G.loose[a] < 0.2 && Math.abs(G.X[a]) > 8.5) ledges.push(a); }
  for (let t = 0, m = 0; t < 400 && m < 24; t++) { const a = ledges[rnd() * ledges.length | 0]; const r = 0.22 + rnd() * 0.5; if (!free(G.X[a], G.Z[a], r, G.Y[a])) continue; lay(pick(SHARP), G.X[a], G.Y[a] + r * 0.3, G.Z[a], r, { few: 1 }); m++; }
  /* a hollow in the right-hand wall with a pale lip under it was a mouth, and laughed: two that came down have shut it */
  for (const [k, x, y, z, r, yaw, roll] of [['cut3', -18.7, -19.3, -11.5, 1.75, 0.7, 0.35], ['cut1', -18.3, -20.3, -12.7, 1.05, 2.1, -0.3], ['b2', -18.5, -20.1, -10.2, 0.8, 1.2, 0.2]]) items.push({ shape: idx[k], x, y, z, sx: r, sy: r * 0.95, sz: r, yaw, tip: 0.2, roll, few: 0, tone: 1 });

  /* and along the top, where the edge is coming away: nowhere a clean line against the sky */
  for (let t = 0, m = 0; t < 3000 && m < 44; t++) {
    const beside = m < 10; const a = (G.CAP - 1 - (rnd() * 4 | 0)) * W + 4 + (rnd() * (W - 8) | 0); const x = G.X[a]; const z = G.Z[a]; const r = 0.22 + rnd() * rnd() * 0.85; if (beside ? !(x > 8.4 && x < 17 && z > -9) : Math.abs(x) < 8.4 + r && z > -5) continue;
    if (Math.hypot(...longShot(0).at.map((v, q) => v - [x, G.Y[a], z][q])) < 5 || !free(x, z, r * 0.7, G.Y[a])) continue; lay(pick(SHARP), x, G.Y[a] - r * 0.12, z, r, { few: 1, sy: 0.95 }); m++;
  }

  /* and nobody beside his own twin, facing the same way: the one that came later is turned */
  for (let round = 0, met = 1; met && round < 9; round++) {
    met = 0;
    for (let i = 0; i < items.length; i++) for (let j = 0; j < i; j++) {
      const a = items[i]; const b = items[j]; if (a.shape !== b.shape || Math.max(a.sx, b.sx) < 0.79 || Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > 12.1) continue;
      if (Math.abs(Math.atan2(Math.sin(a.yaw - b.yaw), Math.cos(a.yaw - b.yaw))) + Math.abs(a.tip - b.tip) + Math.abs(a.roll - b.roll) < 0.45) { a.yaw = (a.yaw + 1.9) % 6.283; met++; }
    }
  }

  // As they will be written down, so that nothing stands a hair from its own light.
  for (const t of items) for (const k of ['x', 'y', 'z', 'sx', 'sy', 'sz', 'yaw', 'tip', 'roll', 'tone']) t[k] = +t[k].toFixed(2);
  const made = items.map((t) => { const s = S[t.shape]; return put(t.few ? s.few : s, t); });

  /* ------------------------------------------------------------- trees */
  const trees = []; const tree = (x, y, z, hgt, kind, lean = 0) => trees.push({ x, y, z, H: hgt, base: hgt * (kind === 1 ? 0.42 : 0.16), R: hgt * (kind === 1 ? 0.15 : 0.17), kind, yaw: rnd() * 6.283, lean });
  for (let t = 0; t < 900 && trees.length < 58; t++) {
    const i = rnd() * W | 0; const b = t < 300 ? 0.9 + rnd() * 1.6 : 1.5 + rnd() * rnd() * 11; const c = Math.round(G.At[G.CAP * W + i] / G.ds); const x = G.X[G.CAP * W + i] - G.line.nx[c] * b; const z = G.Z[G.CAP * W + i] - G.line.nz[c] * b; if (Math.abs(x) < 9.6 && z > -4) continue;
    const j = clamp(Math.round(G.CAP * (1 - Math.pow(b / 13, 1 / 1.5))), 0, G.CAP - 1); const y = G.Y[j * W + i] - 0.15; if (trees.some((q) => Math.hypot(q.x - x, q.z - z) < 1.7)) continue;
    const near = b < 2.5; tree(x, y, z, near ? 6 + rnd() * 9 : 10 + rnd() * 11, rnd() < 0.3 ? 1 : 0);
  }
  const rimmed = trees.length;
  // Young ones, on shelves wide enough for a root.
  for (let t = 0; t < 2500 && trees.length < rimmed + 15; t++) { const a = ledges[rnd() * ledges.length | 0]; const x = G.X[a]; const y = G.Y[a]; const z = G.Z[a]; if (trees.some((q) => Math.hypot(q.x - x, q.z - z) < 2.6) || y < -33) continue; let flat = 0; for (let d = -6; d <= 6; d++) { const q = a + d; if (F.N[q * 3 + 1] > 0.5) flat++; } if (flat < 9) continue; if ([0, 0.2, 0.4, 0.6, 0.8].some((u) => Math.hypot(...longShot(u).at.map((v, q) => v - [x, y + 2, z][q])) < 6)) continue; tree(x, y - 0.1, z, 2.6 + rnd() * 4.2, rnd() < 0.25 ? 1 : 0, (rnd() - 0.3) * 0.2); }

  /* ------------------------------------------------- what grows low down */
  /* ferns, scrub and young green, each as big as it has to be to be seen from where the lens passes: a fern a foot high is not there at thirty metres */
  const KIND = ['fern_a', 'fern_b', 'fern_c', 'fern_d', 'shrub_a', 'shrub_b', 'shrub_c', 'bush_a']; const EXT = [0.31, 0.49, 0.44, 0.30, 1.69, 1.51, 1.31, 0.53]; const green = [];
  const shots = [0, 0.12, 0.25, 0.4, 0.55, 0.7, 0.85].map(longShot).concat([shortShot(0), shortShot(1.2)]);
  const largest = (p) => { let m = 0; let times = 0; for (const s of shots) { const f = s.to.map((v, q) => v - s.at[q]); const l = Math.hypot(...f); const d = p.map((v, q) => v - s.at[q]); const z = (d[0] * f[0] + d[1] * f[1] + d[2] * f[2]) / l; if (z < 1) continue; const g = Math.hypot(f[0], f[2]); const x = (d[2] * f[0] - d[0] * f[2]) / g; const y = (d[1] - f[1] / l * z) / (g / l); const k = 1 / (z * Math.tan(s.fov * Math.PI / 360)); if (Math.abs(x * k) < 2.1 && Math.abs(y * k) < 0.97) { m = Math.max(m, k); times++; } } return times > 3 ? m : 0; };
  let ferns = 0; let scrub = 0;
  for (let t = 0; t < 90000 && ferns + scrub < 196; t++) {
    const edge = t % 4 === 0; let a; if (edge) a = (G.CAP - 1 - (rnd() * 5 | 0)) * W + (rnd() * W | 0); else { const i = 2 + (rnd() * (W - 4) | 0); const j = G.CAP + (rnd() * (H - G.CAP) | 0); a = j * W + i; }
    const ny = F.N[a * 3 + 1]; const y = G.Y[a]; const x = G.X[a]; const z = G.Z[a]; if (y < -DROP + 1.2 || (Math.abs(x) < 9 && z > -5)) continue;
    if (!edge && !see.out[Math.min(see.h - 1, Math.round(((a / W) | 0) / see.k)) * see.w + Math.min(see.w - 1, Math.round((a % W) / see.k))]) continue;
    // On anything flat enough; and ferns in every crack that the spray reaches.
    const damp = Math.exp(-Math.max(0, Math.abs(x) - 9) / 7 - Math.max(0, -z - 4) / 9); const steep = ny < 0.42; if (steep && !(ny > -0.15 && G.D[a] < -0.2 && y < -3 && rnd() < 0.05 + damp * 0.9)) continue;
    if ([0, 0.15, 0.3, 0.45, 0.6, 0.75].some((u) => Math.hypot(...longShot(u).at.map((v, q) => v - [x, y, z][q])) < 6)) continue;
    const k1 = largest([x, y, z]); if (!k1 || (!edge && rnd() > 0.25 + damp * 1.5)) continue; const size = clamp(0.07 / k1, 0.35, 1.35); const big = !steep && (edge ? rnd() < 0.5 : size > 0.7 && rnd() < 0.42); if (big ? scrub > 46 : ferns > 146) continue;
    // Never one by itself: a big one and its young beside it, on the same crack.
    const many = big ? 1 + (rnd() * 2 | 0) : 4 + (rnd() * 5 | 0); for (let m = 0; m < many; m++) { const b = m ? a + Math.round((rnd() - 0.5) * 22 * (1 + size)) + Math.round((rnd() - 0.5) * 7) * W : a; if (b < 0 || b >= W * H || F.N[b * 3 + 1] < (steep ? -0.3 : 0.25) || Math.hypot(G.X[b] - x, G.Y[b] - y, G.Z[b] - z) > 1 + size * 1.5) continue;
      const k = big ? 4 + (rnd() * 4 | 0) : rnd() * 4 | 0; if (big) scrub++; else ferns++;
      green.push({ k, x: G.X[b], y: G.Y[b] - 0.06, z: G.Z[b], r: size * (big ? 1.4 : 1.15) * (m ? 0.5 + rnd() * 0.45 : 0.85 + rnd() * 0.45) / EXT[k], yaw: rnd() * 6.283, nx: F.N[b * 3] * (steep ? 1.1 : 0.5), nz: F.N[b * 3 + 2] * (steep ? 1.1 : 0.5) }); }
  }
  /* a dead tree that came over the edge and never reached the water */
  const logs = [{ k: 'log1', x: -17.6, y: -24.0, z: -8.6, r: 2.3, yaw: 2.45, tip: 0.42 }];

  const few = { trees: trees.length, stones: items.length, green: green.length, triangles: made.reduce((s, m) => s + m.I.length / 3, 0) }; console.log(JSON.stringify(few));
  return {
    trees, solids: made,
    meshes: () => made.map((m) => ({ P: m.P, I: m.I, shade(a, b, c, e0, e1, e2, out) { const ny = m.N[a * 3 + 1] * e0 + m.N[b * 3 + 1] * e1 + m.N[c * 3 + 1] * e2; const nx = m.N[a * 3] * e0 + m.N[b * 3] * e1 + m.N[c * 3] * e2; const v = 0.16 + 0.10 * ny - 0.05 * nx; out[0] = v; out[1] = v * 0.95; out[2] = v * 0.88; return true; } })),
    save(box, V, L, pic) {
      const o2 = [0, 0]; const tell = (x, y, z, nx, ny, nz, turn) => { const s = sunAt(V, x + nx * 0.3, y + ny * 0.3, z + nz * 0.3, turn); skyAt(V, L.lit, x + nx * 0.3, y + ny * 0.3, z + nz * 0.3, nx, ny, nz, turn, o2, true); return [s, o2[0], o2[1]]; };
      const four = (v) => Math.round(clamp(v) * 31) * 8;
      box.head.shapes = S.map((s, i) => { const less = box.index(fewer(s.P, s.I, s.name === 'slab' ? 0.7 : 0.36)); if (s.prop) return { prop: s.prop, by: +s.by.toFixed(5), less }; const one = (m) => { const c = m.P.length / 3; const q = new Int16Array(c * 4); const nn = new Int8Array(c * 4); for (let k = 0; k < c; k++) for (let d = 0; d < 3; d++) { q[k * 4 + d] = Math.round(m.P[k * 3 + d] * 4000); nn[k * 4 + d] = Math.round(m.N[k * 3 + d] * 127); } return { p: box.add(q, c, 8), n: box.add(nn, c, 4), i: box.index(new Uint32Array(m.I)) }; }; return { full: one(s), few: one(s.few), less }; });
      box.head.stones = items.map((t) => [t.shape, t.few, ...[t.x, t.y, t.z, t.sx, t.sy, t.sz, t.yaw, t.tip, t.roll, t.tone].map((v) => +v.toFixed(2))]);
      const all = made.reduce((s, m) => s + m.P.length / 3, 0); const lit = new Uint8Array(all * 4); let at = 0;
      for (const m of made) for (let i = 0; i < m.P.length; i += 3) { const r = tell(m.P[i], m.P[i + 1], m.P[i + 2], m.N[i], m.N[i + 1], m.N[i + 2], hash(at, 3, 900)); lit[at * 4] = four(r[0]); lit[at * 4 + 1] = four(Math.sqrt(r[1])); lit[at * 4 + 2] = four(Math.sqrt(r[2] * 2)); at++; }
      box.head.stoneLight = box.add(lit, all, 4);
      box.head.trees = trees.map((t) => { const r = tell(t.x, t.y + t.H * 0.5, t.z, 0, 1, 0, 0.3); return [...[t.x, t.y, t.z, t.H, t.yaw, t.lean].map((v) => +v.toFixed(2)), t.kind, +r[0].toFixed(2), +Math.sqrt(r[1]).toFixed(2)]; });
      box.head.kinds = KIND; box.head.green = green.map((t) => { const c = Math.hypot(t.nx, t.nz) || 1; const r = [0.25, 0.7, 1.3].map((d) => tell(t.x + t.nx / c * d, t.y + 0.25 + d * 0.3, t.z + t.nz / c * d, 0, 1, 0, 0.7)).reduce((a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1])]); return [t.k, ...[t.x, t.y, t.z, t.r].map((v) => +v.toFixed(2)), ...[t.yaw, t.nx, t.nz, r[0], Math.sqrt(r[1])].map((v) => +v.toFixed(1))]; });
      /* water that comes down beside the fall. It keeps to the rock, and where the rock falls back it falls free. */
      const wets = []; const r2 = dice(811); for (let t = 0; t < 6000 && wets.length < 9; t++) {
        const i = 30 + (r2() * (W - 60) | 0); let j = G.CAP + 2 + (r2() * r2() * (H - G.CAP) * 0.55 | 0); const a0 = j * W + i; if (pic.wet[a0] < 0.55 || Math.abs(G.X[a0]) < 9.3 || G.Y[a0] < -26) continue; if (wets.some((w) => Math.hypot(w.p[0] - G.X[a0], w.p[2] - G.Z[a0]) < 5.5)) continue;
        const p = []; let x = G.X[a0]; let z = G.Z[a0]; let y = G.Y[a0]; let c = i; let stop = false;
        const nx = G.line.nx[Math.round(G.At[a0] / G.ds)]; const nz = G.line.nz[Math.round(G.At[a0] / G.ds)]; let out = x * nx + z * nz; p.push(x + nx * 0.06, y, z + nz * 0.06);
        for (; j < H - 4; j += 4) { let bi = c; let b = -1e9; for (let d = -3; d <= 3; d++) { const q = (j + 4) * W + c + d; const v = -G.D[q] - Math.abs(d) * 0.02; if (v > b) { b = v; bi = c + d; } } c = clamp(bi, 2, W - 3); const q = (j + 4) * W + c; const o = G.X[q] * nx + G.Z[q] * nz; if (G.Y[q] > y - 0.02) continue;
          const on = o >= out - 0.05; if (on) { out = o; x = G.X[q]; z = G.Z[q]; } y = G.Y[q]; const ox = x + (on ? 0 : nx * (out - (x * nx + z * nz))); const oz = z + (on ? 0 : nz * (out - (x * nx + z * nz))); const m = p.length; if (Math.hypot(ox - p[m - 3], y - p[m - 2], oz - p[m - 1]) > 0.45) p.push(ox + nx * 0.06, y, oz + nz * 0.06); if (y < -DROP) { stop = true; break; } }
        if (stop && p.length > 60) wets.push({ w: 0.14 + r2() * 0.4, n: [nx, nz], p });
      }
      // And where it only drips: off the underside of whatever hangs over.
      const trickles = wets.length; for (let t = 0; t < 90000 && wets.length < trickles + 16; t++) { const i = 30 + (r2() * (W - 60) | 0); const j = G.CAP + 4 + (r2() * (H - G.CAP) * 0.7 | 0); const a = j * W + i; if (F.N[a * 3 + 1] > -0.45 || G.Y[a] > -4 || G.Y[a] < -34) continue;
        const x = G.X[a] + F.N[a * 3] * 0.1; const z = G.Z[a] + F.N[a * 3 + 2] * 0.1; if (solidAt(V, x, G.Y[a] - 1.2, z) || wets.some((w) => Math.hypot(w.p[0] - x, w.p[2] - z) < 1.1)) continue; const p = []; let y = G.Y[a] - 0.1; while (y > -DROP && solidAt(V, x, y - 0.6, z) < 255) { p.push(x, y, z); y -= 0.9; } if (p.length < 15) continue;
        const c = Math.round(G.At[a] / G.ds); wets.push({ w: 0.045, drip: 1, n: [G.line.nx[c], G.line.nz[c]], p }); }
      // And roots that have lost the ground they were in, over the edge: a bundle here and there, near a tree.
      for (let t = 0, m = 0; t < 4000 && m < 26; t++) { const i = 20 + (r2() * (W - 40) | 0); const a = (G.CAP + 1 + (r2() * 10 | 0)) * W + i; const nx = F.N[a * 3]; const nz = F.N[a * 3 + 2]; if (Math.abs(G.X[a]) < 9 && G.Z[a] > -4) continue; if (!trees.some((q) => Math.hypot(q.x - G.X[a], q.z - G.Z[a]) < 2.6) || Math.hypot(nx, nz) < 0.3) continue; if ([0, 0.1, 0.2].some((u) => Math.hypot(...longShot(u).at.map((v, q) => v - [G.X[a], G.Y[a], G.Z[a]][q])) < 5)) continue;
        const p = []; let x = G.X[a] - nx * 0.15; let z = G.Z[a] - nz * 0.15; let y = G.Y[a] + 0.05; const long = 1.0 + r2() * 2.4; p.push(x, y, z); x += nx * 0.35; z += nz * 0.35; for (let d = 0; d < long; d += 0.35) { p.push(x, y, z); y -= 0.35; x += nx * 0.02; z += nz * 0.02; if (solidAt(V, x + nx * 0.1, y, z + nz * 0.1) === 255) { x += nx * 0.15; z += nz * 0.15; } } const c = Math.round(G.At[a] / G.ds); wets.push({ w: 0.25 + r2() * 0.45, drip: 2, n: [G.line.nx[c], G.line.nz[c]], p }); m++; }
      { const all = wets.reduce((s, w) => s + w.p.length / 3, 0); const P = new Float32Array(all * 3); const q = new Uint16Array(all * 8); let m = 0;
        for (const w of wets) for (let k = 0; k < w.p.length; k += 3) { for (let d = 0; d < 3; d++) P[m * 3 + d] = w.p[k + d]; const r = tell(w.p[k] + w.n[0] * 0.3, w.p[k + 1], w.p[k + 2] + w.n[1] * 0.3, w.n[0], 0, w.n[1], 0.3); q[m * 8 + 4] = clamp(r[0]) * 65535; q[m * 8 + 5] = clamp(Math.sqrt(r[1])) * 65535; m++; }
        const g = pack3(P); for (let k = 0; k < all; k++) for (let d = 0; d < 3; d++) q[k * 8 + d] = g[k * 4 + d]; box.head.runs = { p: box.add(q, all, 16), list: wets.map((w) => [w.p.length / 3, +w.w.toFixed(2), +w.n[0].toFixed(3), +w.n[1].toFixed(3), w.drip || 0]) }; }
      /* where the sun comes between two trees: lines along which it is light, with shade beside them */
      const S0x = SUN; const side = (() => { const l = Math.hypot(S0x[2], S0x[0]); return [S0x[2] / l, 0, -S0x[0] / l]; })(); const up = [S0x[1] * side[2] - S0x[2] * side[1], S0x[2] * side[0] - S0x[0] * side[2], S0x[0] * side[1] - S0x[1] * side[0]];
      const shafts = []; const open = (x, y, z) => sunAt(V, x, y, z, 0.5); for (let t = 0; t < 9000 && shafts.length < 7; t++) {
        const c = [(r2() - 0.5) * 38, -12 - r2() * 24, -6 - r2() * 28]; if (open(...c) < 0.9) continue; let dark = 0; for (let k = 0; k < 8; k++) { const a = k * 0.785; const d = 2.6; dark += 1 - open(...c.map((v, q) => v + (side[q] * Math.cos(a) + up[q] * Math.sin(a)) * d)); } if (dark < 2.6) continue; if (shafts.some((h) => { const d = c.map((v, q) => v - h[q]); const l = d[0] * S0x[0] + d[1] * S0x[1] + d[2] * S0x[2]; return Math.hypot(...d.map((v, q) => v - S0x[q] * l)) < 3.4; })) continue;
        let e = 0; while (e < 60 && !(solidAt(V, c[0] - S0x[0] * e, c[1] - S0x[1] * e, c[2] - S0x[2] * e))) e += 0.4;
        // Never between the eye and the fall: drawn over white water a beam is a smear on the lens.
        if ([0.05, 0.2, 0.35, 0.5, 0.65, 0.8, 0.93].some((u) => { const { at } = longShot(u); for (let d = -e; d < 30; d += 1) { const p = c.map((v, q) => v + S0x[q] * d); const k = (-1.5 - at[2]) / (p[2] - at[2]); if (p[2] <= at[2] || k < 1) continue; const x = at[0] + (p[0] - at[0]) * k; const y = at[1] + (p[1] - at[1]) * k; if (Math.abs(x) < 8.5 && y > -DROP && y < 1) return true; } return false; })) continue;
        shafts.push([...c.map((v) => +v.toFixed(1)), +Math.min(e, (c[1] + DROP) / S0x[1]).toFixed(1), +(0.9 + dark * 0.12).toFixed(2)]);
      }
      box.head.shafts = shafts; console.log(JSON.stringify({ trickles, drips: wets.length - trickles, green: green.length, shafts }));
      box.head.logs = logs.map((t) => { const r = tell(t.x, t.y + 0.4, t.z, 0, 1, 0, 0.7); return { ...t, lit: [+r[0].toFixed(2), +Math.sqrt(r[1]).toFixed(2)] }; });
    },
  };
}
