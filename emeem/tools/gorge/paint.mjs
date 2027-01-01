/**
 * tools/gorge/paint.mjs - what ten thousand years of water have done to it.
 *
 * Water comes over the edge and out of the beds at some places and not at others, and runs down from
 * there: dark where it runs all year, rust where there is iron in it, white where it dries. Moss
 * and ferns follow it. This works all of that out from the shape and lays it over the scans' own colours.
 */
import { soften } from './wall.mjs';
import { DROP, clamp, smooth, mix, noise, fbm, hash } from './lib.mjs';

/** Light reflected by dry stone of this gorge, on average. Linear. */
const STONE = [0.170, 0.150, 0.124];

/** @returns {{rgb:Float32Array, wet:Float32Array, moss:Float32Array, hollow:Float32Array}} */
export function paint(G, F, light) {
  const { W, H, O, Y, C, line, ds, loose, CAP } = G; const n = W * H;
  /* how far a point lies behind what is round it, near and not so near */
  const a1 = soften(W, H, G.D, Math.round(0.28 / ds)); const a2 = soften(W, H, G.D, Math.round(1.4 / ds)); const hollow = new Float32Array(n);
  for (let i = 0; i < n; i++) hollow[i] = clamp(1 - Math.max(0, a1[i] - G.D[i]) * 3.2, 0.25, 1) * clamp(1 - Math.max(0, a2[i] - G.D[i]) * 0.50, 0.3, 1);
  /* water */
  const wet = new Float32Array(n); const rust = new Float32Array(n); const lime = new Float32Array(n);
  let run = new Float32Array(W); let iron = new Float32Array(W); let chalk = new Float32Array(W); let next = new Float32Array(W);
  for (let i = 0; i < W; i++) { const s = i * ds; run[i] = smooth(0.60, 0.78, fbm(s * 0.55, 1.5, 600)) * 0.8; }
  const shift = (src) => { next.fill(0); for (let i = 0; i < W; i++) next[i] = src[i]; return next.slice(); };
  for (let j = CAP; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const a = j * W + i; const s = G.At[a]; const y = Y[a]; const ny = F.N[a * 3 + 1];
      // A bed that lets water through, here and there: from under a ledge, where it drips.
      const under = j > CAP + 4 ? clamp(O[a - W * 3] - O[a] - 0.10, 0, 1) : 0;
      run[i] = Math.min(1, run[i] * 0.9968 + under * 0.9 * smooth(0.55, 0.72, fbm(s * 0.45, y * 0.12, 610)));
      iron[i] = Math.min(1, iron[i] * 0.9955 + under * 1.1 * smooth(0.60, 0.74, fbm(s * 0.38 + 30, y * 0.10, 620)));
      chalk[i] = Math.min(1, chalk[i] * 0.9945 + under * 1.1 * smooth(0.62, 0.76, fbm(s * 0.6 + 70, y * 0.14, 630)));
      // On a shelf it spreads and is lost.
      if (ny > 0.75) { run[i] *= 0.985; iron[i] *= 0.97; chalk[i] *= 0.95; }
      const th = noise(s * 5.5, y * 0.22, 640) * 0.55 + noise(s * 13, y * 0.5, 641) * 0.45;      // threads
      wet[a] = smooth(0.15, 0.75, run[i] * (0.35 + 1.1 * th)); rust[a] = iron[i] * smooth(0.25, 0.85, th + 0.15); lime[a] = chalk[i] * smooth(0.4, 0.8, th);
    }
    // It wanders, and now and then two of them meet.
    if (j % 3 === 0) {
      const push = (src) => { const r = shift(src); r.fill(0); for (let i = 0; i < W; i++) { const d = (noise(G.At[j * W + i] * 0.9, Y[j * W + i] * 0.35, 650) - 0.5) * 2.2; const q = i - d; const k = clamp(Math.floor(q), 0, W - 2); r[i] = mix(src[k], src[k + 1], clamp(q - k)); } return r; };
      run = push(run); iron = push(iron); chalk = push(chalk);
    }
  }
  const rgb = new Float32Array(n * 3); const moss = new Float32Array(n); const kind = new Float32Array(n);
  /* three kinds of stone. A sill of black rock pushed in between the beds long ago, which stands in blocks; and above it and
     here and there a bed with iron in it. They end where they like. */
  const sill = (s, y) => { const at = -11.5 + (s - 58) * 0.055 + (fbm(s * 0.06, 1.3, 720) - 0.5) * 9; const half = 2.4 + (fbm(s * 0.09, 7.1, 721) - 0.35) * 5; const rag = (fbm(s * 0.9, y * 0.9, 722) - 0.5) * 1.6; return smooth(-0.25, 0.25, half - Math.abs(y - at) + rag) * smooth(0.36, 0.44, fbm(s * 0.035, 5.5, 723)); };
  const sill2 = (s, y) => { const at = -33 - (s - 58) * 0.05 + (fbm(s * 0.07, 3.3, 730) - 0.5) * 8; return smooth(-0.25, 0.25, 2.2 + (fbm(s * 0.1, 2.1, 731) - 0.4) * 6 - Math.abs(y - at) + (fbm(s * 0.9, y * 0.9, 732) - 0.5) * 1.6) * smooth(0.40, 0.48, fbm(s * 0.04, 9.5, 733)); };
  const redbed = (s, y) => { const at = -5.0 - (s - 58) * 0.03 + (fbm(s * 0.05, 8.3, 740) - 0.5) * 8; return smooth(-0.3, 0.3, 1.0 + (fbm(s * 0.12, 4.1, 741) - 0.4) * 3 - Math.abs(y - at) + (fbm(s * 0.8, y * 0.8, 742) - 0.5) * 1.4); };
  const Lw = light.w; const lit = (i, j, c) => light.L[((j >> 1) * Lw + (i >> 1)) * 3 + c];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const a = j * W + i; const s = G.At[a]; const y = Y[a]; const x = F.X[a]; const z = F.Z[a]; const ny = F.N[a * 3 + 1]; const hl = hollow[a];
    const fall = Math.exp(-Math.max(0, Math.hypot(Math.max(0, Math.abs(x) - 6.5), Math.max(0, -z - 1.5) * 0.8)) / 3.6) * smooth(1, -3, y);
    const low = smooth(-DROP + 2.6 + (fbm(s * 0.5, 2, 660) - 0.5) * 2.4, -DROP + 0.6, y);
    const damp = clamp(wet[a] * 0.9 + fall * 1.15 + low + 0.28 * smooth(-10, -40, y) + 0.25 * (1 - hl));
    const w = clamp(Math.max(wet[a], smooth(0.35, 0.8, fall + (fbm(s * 0.8, y * 0.35, 661) - 0.5) * 0.55), low)); wet[a] = w;
    /* the stone's own colour */
    const c0 = [C[a * 3], C[a * 3 + 1], C[a * 3 + 2]]; const l = c0[0] * 0.3 + c0[1] * 0.6 + c0[2] * 0.1;
    const bed = (y - s * 0.02 + (fbm(s * 0.08, y * 0.05, 670) - 0.5) * 6) * 0.36; const bi = Math.floor(bed); const bt = smooth(0.42, 0.5, Math.abs(bed - bi - 0.5)) ; const tone = mix(hash(bi, 1, 680), 0.5, bt) - 0.5; const warm = mix(hash(bi, 2, 681), 0.5, bt) - 0.5;
    const age = fbm(s * 0.16, y * 0.13, 690);
    const col = [0, 1, 2].map((q) => STONE[q] * mix(l, c0[q], 0.80) ** 0.92 * (1 + tone * 0.40) * mix(0.86, 1.22, age));
    col[0] *= 1 + warm * 0.16; col[2] *= 1 - warm * 0.20;
    const bk = Math.max(sill(s, y), sill2(s, y)); const rd = redbed(s, y) * (1 - bk); kind[a] = bk;
    col[0] = mix(mix(col[0], col[0] * 1.22, rd), 0.075 * (0.35 + 0.75 * l), bk * 0.88); col[1] = mix(mix(col[1], col[1] * 0.84, rd), 0.073 * (0.35 + 0.75 * l), bk * 0.88); col[2] = mix(mix(col[2], col[2] * 0.62, rd), 0.070 * (0.35 + 0.75 * l), bk * 0.88);
    /* rust and lime, before whatever grows */
    const ru = rust[a] * 0.75 * (1 - 0.4 * w); col[0] = mix(col[0], 0.235 * (0.5 + 0.5 * l), ru); col[1] = mix(col[1], 0.108 * (0.5 + 0.5 * l), ru); col[2] = mix(col[2], 0.042 * (0.5 + 0.5 * l), ru);
    const li = lime[a] * 0.55 * (1 - low); for (let q = 0; q < 3; q++) col[q] = mix(col[q], [0.42, 0.40, 0.35][q], li);
    /* black where it is never dry: not the water, which the game adds, but what lives in it */
    const al = w * 0.62; col[0] *= 1 - al * 0.62; col[1] *= 1 - al * 0.52; col[2] *= 1 - al * 0.58;
    /* lichen on dry stone that sees the sky */
    const sky = lit(i, j, 1); const sun = lit(i, j, 0);
    const lc = smooth(0.60, 0.70, fbm(s * 1.6, y * 1.6, 700)) * smooth(0.50, 0.62, fbm(s * 0.3, y * 0.3, 701)) * smooth(0.12, 0.35, sky) * (1 - damp) * 0.6; const lk = noise(s * 0.7, y * 0.7, 703) > 0.62 ? [0.34, 0.27, 0.07] : [0.30, 0.31, 0.26]; for (let q = 0; q < 3; q++) col[q] = mix(col[q], lk[q], lc);
    /* moss: where it is damp, where it can sit, and less where the sun burns it */
    const sit = smooth(-0.15, 0.75, ny) * 0.75 + (1 - hl) * 0.55 + 0.12;
    const big = fbm(s * 0.35, y * 0.28, 710); const fine = fbm(s * 3.1, y * 3.1, 711);
    let m = smooth(0.55, 0.74, sit * 0.62 + damp * 0.42 + (big - 0.5) * 0.95 + (fine - 0.5) * 0.45 - sun * 0.34) * smooth(0.03, 0.10, sky + 0.03) * (1 - smooth(0.75, 1.0, fall) * 0.8) * (1 - smooth(-DROP + 0.5, -DROP + 0.1, y));
    if (j < CAP) m = Math.max(m, smooth(0.35, 0.6, big + 0.15)); m = Math.max(m, loose[a] * smooth(0.55, 0.75, fbm(s * 0.5, y * 0.5, 712)) * 0.6);
    moss[a] = m; const old = fbm(s * 0.9, y * 0.9, 715); const mc = [mix(0.050, 0.115, old), mix(0.078, 0.128, old), mix(0.016, 0.024, old)];
    for (let q = 0; q < 3; q++) col[q] = mix(col[q], mc[q] * (0.55 + 0.75 * fine), m * 0.92);
    /* soil on the plateau and gravel at the foot */
    const g = loose[a] * (1 - m) * (j < CAP ? 0.9 : 0.5); const gc = j < CAP ? [0.085, 0.062, 0.038] : [0.155, 0.142, 0.122]; for (let q = 0; q < 3; q++) col[q] = mix(col[q], gc[q], g);
    const k = mix(0.50, 1.06, hl); for (let q = 0; q < 3; q++) rgb[a * 3 + q] = col[q] * k;
  }
  return { rgb, wet, moss, hollow, kind };
}
