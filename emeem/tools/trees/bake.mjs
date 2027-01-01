/**
 * tools/trees/bake.mjs - makes public/assets/tree from scans of real trees.
 *
 *     node --max-old-space-size=2200 tools/trees/bake.mjs --scans <dir> [--out public/assets/tree] [--work <dir>] [--only far]
 *
 * <dir> holds one folder for each Poly Haven model, as its glTF comes (1k):
 * fir_tree_01, pine_tree_01, fir_sapling_medium, pine_sapling_medium,
 * island_tree_01, island_tree_02 and island_tree_03; with the twigs' alpha masks beside their
 * colours and the two trunks' colours at 2k. All CC0. It needs python3 with
 * Pillow for the pictures, about six minutes and a gigabyte and a half.
 *
 * What comes out:
 *   leaves_d / leaves_n   boughs, photographed: colour and cover; slope and how much light comes through
 *   far_d / far_n         whole trees from eight sides, the same way
 *   bark_d / bark_n       two trunks, unrolled: colour; slope, roughness and cracks
 *   trees.bin, trees.json the shapes: trunks, crowns near and not so near
 * The pictures come in two sizes. Small phones load the small ones.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openScan } from './scan.mjs';
import { canvas, draw, shrink, srgb } from './draw.mjs';
import { axisOf, straighten, unroll, soft, branches, sticks } from './wood.mjs';
import { thicket, part, share, bough, line } from './crown.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const SCANS = arg('scans');
const OUT = arg('out', join(HERE, '../../public/assets/tree'));
const WORK = arg('work', join(SCANS, '../work'));
mkdirSync(WORK, { recursive: true });
mkdirSync(OUT, { recursive: true });
const t0 = Date.now();
const say = (...a) => console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s`, ...a, `(${(process.memoryUsage().rss / 1e6).toFixed(0)} MB)`);
let seed = 4711;
const rnd = () => { seed = (Math.imul(seed, 48271) >>> 0) % 2147483647; return seed / 2147483647; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/* --------------------------------------------------------------- the list */

/**
 * key: the name in the game. kin: whose boughs it wears. px: dots to a metre in the far pictures.
 * boughs: how many of its own branches are photographed for everybody.
 */
const LIST = [
  { key: 'fir_a', scan: 'fir_tree_01', node: 'fir_tree_01_a_LOD0', kin: 'fir', boughs: 3, px: 21 },
  { key: 'fir_b', scan: 'fir_tree_01', node: 'fir_tree_01_b_LOD0', kin: 'fir', boughs: 2, px: 22 },
  { key: 'fir_c', scan: 'fir_tree_01', node: 'fir_tree_01_c_LOD0', kin: 'fir', boughs: 1, px: 21 },
  { key: 'pine_a', scan: 'pine_tree_01', node: 'pine_tree_01_a_LOD0', kin: 'pine', boughs: 2, px: 20 },
  { key: 'pine_b', scan: 'pine_tree_01', node: 'pine_tree_01_b_LOD0', kin: 'pine', boughs: 2, px: 21 },
  { key: 'pine_c', scan: 'pine_tree_01', node: 'pine_tree_01_c_LOD0', kin: 'pine', boughs: 1, px: 20 },
  { key: 'fir_y', scan: 'fir_sapling_medium', node: 'fir_sapling_medium_a_LOD0', kin: 'fir', boughs: 2, px: 27, young: true },
  { key: 'fir_z', scan: 'fir_sapling_medium', node: 'fir_sapling_medium_b_LOD0', kin: 'fir', boughs: 0, px: 27, young: true },
  { key: 'pine_y', scan: 'pine_sapling_medium', node: 'pine_sapling_medium_a_LOD0', kin: 'pine', boughs: 1, px: 25, young: true },
];
/** What the camera saw is not what a wood in the mist looks like: a little darker, a little less yellow. */
const TONE = { fir: [0.74, 0.78, 0.80], pine: [0.86, 0.94, 0.92], wood: [0.9, 0.86, 0.82] };
const LEAF_PX = 160;

/* ------------------------------------------------------------- pictures */

const PY = join(HERE, 'pictures.py');
function open(path, cut) {
  const o = join(WORK, `${path.split('/').pop()}.raw`);
  if (!existsSync(o)) execFileSync('python3', ['-I', PY, 'open', path, ...(cut ? [cut] : []), o]);
  const b = readFileSync(o);
  return { w: b.readUInt32LE(0), h: b.readUInt32LE(4), px: new Uint8Array(b.buffer, b.byteOffset + 8) };
}
function pack(name, w, h, px, q, aq) {
  const b = Buffer.alloc(8 + w * h * 4); b.writeUInt32LE(w, 0); b.writeUInt32LE(h, 4); b.set(px, 8);
  const raw = join(WORK, `${name}.raw`);
  writeFileSync(raw, b);
  execFileSync('python3', ['-I', PY, 'pack', raw, join(OUT, `${name}.webp`), String(q), String(aq), join(OUT, `${name}_s.webp`)]);
  say(name, `${w}x${h}`, `${(statSync(join(OUT, `${name}.webp`)).size / 1024).toFixed(0)} kB`, `small ${(statSync(join(OUT, `${name}_s.webp`)).size / 1024).toFixed(0)} kB`);
}
/** Leaves colour in the gaps between the leaves too, or the gaps show as dark rims when the picture is made smaller. */
function bleed(px, w, h, rounds = 24) {
  let on = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) on[i] = px[i * 4 + 3] > 24 ? 1 : 0;
  const seen = on.slice();
  for (let r = 0; r < rounds; r++) {
    const next = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (on[i]) continue;
      let n = 0; const s = [0, 0, 0];
      for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { const u = x + k; const v = y + j; if (u < 0 || v < 0 || u >= w || v >= h) continue; const q = v * w + u; if (!on[q]) continue; n++; s[0] += px[q * 4]; s[1] += px[q * 4 + 1]; s[2] += px[q * 4 + 2]; }
      if (n) next.push(i, s[0] / n, s[1] / n, s[2] / n);
    }
    if (!next.length) break;
    on = on.slice();
    for (let k = 0; k < next.length; k += 4) { const i = next[k]; on[i] = 1; for (let c = 0; c < 3; c++) px[i * 4 + c] = next[k + 1 + c]; }
  }
  const m = [0, 0, 0]; let n = 0;
  for (let i = 0; i < w * h; i++) if (seen[i]) { n++; for (let c = 0; c < 3; c++) m[c] += px[i * 4 + c]; }
  for (let i = 0; i < w * h; i++) if (!on[i]) for (let c = 0; c < 3; c++) px[i * 4 + c] = m[c] / n;
}
/** Shelves: the tallest first. @returns the height used */
function shelve(list, W, gap) {
  let x = gap; let y = gap; let row = 0;
  for (const r of [...list].sort((a, b) => b.h - a.h)) {
    if (x + r.w + gap > W) { x = gap; y += row + gap; row = 0; }
    r.x = x; r.y = y; x += r.w + gap; row = Math.max(row, r.h);
  }
  return y + row + gap;
}

/* --------------------------------------------------------------- shapes */

const bin = [];
let binAt = 0;
function put(a) { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength); const at = binAt; bin.push(b); binAt += b.length; const pad = (4 - (binAt % 4)) % 4; if (pad) { bin.push(Buffer.alloc(pad)); binAt += pad; } return at; }
/** Points: place and shade, direction and how freely it moves, and where in the picture. */
class Mesh {
  constructor() { this.v = []; this.i = []; }
  add(p, n, u, v, shade, loose = 0) { this.v.push([p, n, u, v, shade, loose]); return this.v.length - 1; }
  tri(a, b, c) { this.i.push(a, b, c); }
  save() {
    const n = this.v.length;
    let ext = 0;
    for (const [p] of this.v) for (const c of p) ext = Math.max(ext, Math.abs(c));
    const P = new Int16Array(n * 4); const N = new Int8Array(n * 4); const U = new Uint16Array(n * 2);
    this.v.forEach(([p, m, u, v, s, l], i) => {
      for (let c = 0; c < 3; c++) { P[i * 4 + c] = Math.round((p[c] / ext) * 32767); N[i * 4 + c] = Math.round(clamp(m[c], -1, 1) * 127); }
      P[i * 4 + 3] = Math.round(clamp(s, 0, 1) * 32767); N[i * 4 + 3] = Math.round(clamp(l, 0, 1) * 127);
      U[i * 2] = Math.round(clamp(u, 0, 1) * 65535); U[i * 2 + 1] = Math.round(clamp(v, 0, 1) * 65535);
    });
    return { v: n, i: this.i.length, ext: +ext.toFixed(5), p: put(P), n: put(N), u: put(U), x: put(new Uint16Array(this.i)) };
  }
}

/* ---------------------------------------------------------------- go */

const META = { leaf: {}, trees: {}, trunks: {} };
const SHADE = (sky, over) => clamp((0.09 + 1.06 * sky ** 0.9) * (0.40 + 0.66 * over), 0, 1);

const trees = [];
const boughs = [];
const tips = [];
const TIP = 2.2;
for (const T of LIST) {
  const S = openScan(join(SCANS, T.scan, `${T.scan}_1k.gltf`));
  const all = S.tree(T.node);
  const pic = (n, cut) => { const d = join(SCANS, T.scan, 'textures', `${T.scan}_${n}`); return open(`${d}_diff_1k.jpg`, cut ? `${d}_alpha_1k.png` : null); };
  const is = (re) => all.find((p) => re.test(p.mat));
  const twig = is(/_twigs?$/); const bark = is(/(_bark|_branches)$/); const dead = is(/dead/); const trunk = is(/_trunk_/);
  const wood = pic(/_branches$/.test(bark.mat) ? 'branches' : 'bark');
  const leafs = pic(/_twigs$/.test(twig.mat) ? 'twigs' : 'twig', true);
  let top = -1e9; for (let i = 1; i < twig.pos.length; i += 3) top = Math.max(top, twig.pos[i]);
  const first = branches(bark);
  // A young tree's stem is one of its branches: what that bends, everything bends by.
  const stemPos = trunk ? trunk.pos : Float32Array.from(first.list.filter((b) => b.stem).flatMap((b) => b.c.flatMap((c, k) => [[1, 0], [-1, 0], [0, 1], [0, -1]].flatMap(([x, z]) => [0, 0.06, 0.12].flatMap((d) => [c[0] + x * b.r[k], c[1] + d, c[2] + z * b.r[k]])))));
  const ax = axisOf(stemPos, top);
  for (const p of all) straighten(p.pos, ax);
  const W = branches(bark);
  const who = share(twig, W);
  const count = new Map();
  for (const w of who) count.set(w, (count.get(w) || 0) + 1);
  const air = thicket([twig], 0.42);
  let base = 1e9; const ys = []; for (let i = 1; i < twig.pos.length; i += 300) ys.push(twig.pos[i]); ys.sort((a, b) => a - b); base = ys[Math.floor(ys.length * 0.0015)];
  let R = 0; for (let i = 0; i < twig.pos.length; i += 300) R = Math.max(R, Math.hypot(twig.pos[i], twig.pos[i + 2]));
  const mine = W.list.map((b, i) => ({ b, i, n: count.get(i) || 0 })).filter((e) => e.b.root === e.i && !e.b.stem && e.n > 60);
  say(T.key, `${mine.length} branches, crown from ${base.toFixed(1)} to ${top.toFixed(1)} m, ${R.toFixed(1)} m wide at most`);

  // Its own share of the photographs: long ones, middling ones, each the fullest of its length.
  if (T.boughs && arg('only') !== 'far') {
    const long = mine.filter((e) => e.b.len > 0.8).sort((a, b) => b.b.len - a.b.len);
    for (let k = 0; k < T.boughs; k++) {
      const some = long.slice(Math.floor((k / T.boughs) * long.length * 0.8), Math.floor(((k + 1) / T.boughs) * long.length * 0.8));
      const e = some.reduce((a, b) => (b.n / b.b.len > a.n / a.b.len ? b : a));
      const bits = [{ p: part(twig, (t) => who[t] === e.i), img: leafs, cut: true, wood: 0, tone: TONE[T.kin] }];
      const own = new Set(W.list.filter((b) => b.root === e.i).map((b) => b.piece));
      bits.push({ p: part(bark, (t) => own.has(W.id[bark.idx[t * 3]])), img: wood, cut: false, wood: 1, tone: TONE.wood });
      boughs.push({ kin: T.kin, young: !!T.young, ...bough(bits, e.b, LEAF_PX) });
      say('  bough', e.b.len.toFixed(2), 'm', `${e.n} triangles`);
    }
  }

  // The last two metres, from two sides: no branch carries them, they are the tip of the trunk itself.
  if (T.boughs > 1 && arg('only') !== 'far') {
    const from = top - TIP; const g = LEAF_PX * 4; const w = Math.ceil(TIP * 0.84 * LEAF_PX); const h = Math.ceil(TIP * LEAF_PX);
    const bits = [[twig, leafs, true, 0, TONE[T.kin]], [bark, wood, false, 1, TONE.wood]].map(([p, img, cut, wd, tone]) => ({ p: part(p, (t) => p.pos[p.idx[t * 3] * 3 + 1] > from && Math.hypot(p.pos[p.idx[t * 3] * 3], p.pos[p.idx[t * 3] * 3 + 2]) < TIP * 0.4), img, cut, wd, tone }));
    const shots = [0, 1].map((v) => {
      const C = canvas(w * 4, h * 4);
      for (const q of bits) draw(C, q.p, v ? [0, 0, -g, w * 2, 0, -g, 0, top * g, 1, 0, 0, 0] : [g, 0, 0, w * 2, 0, -g, 0, top * g, 0, 0, 1, 0], { img: q.img, cut: q.cut, uvAt: q.p.uvAt, wood: q.wd, tone: q.tone });
      const r = shrink(C, 4); r.tip = v + 1; return r;
    });
    tips.push({ kin: T.kin, young: !!T.young, shots });
  }

  // Eight pictures of the crown. The trunk is no part of them: it stays a real thing at any distance,
  // because the game's trunks are as thick as what you can run into, and no scan is.
  const px = T.px; const k = 3; const half = R + 0.15; const tall = top + 0.15; const low = base - 0.1;
  const w = Math.ceil(half * 2 * px); const h = Math.ceil((tall - low) * px);
  const views = [];
  const s = px * k;
  for (let v = 0; v < 8; v++) {
    const a = (v * Math.PI) / 4; const c = Math.cos(a); const d = Math.sin(a);
    const M = [c * s, 0, -d * s, (w * k) / 2, 0, -s, 0, tall * s, d, 0, c, 0];
    const C = canvas(w * k, h * k);
    draw(C, twig, M, { img: leafs, cut: true, tone: TONE[T.kin] });
    draw(C, bark, M, { img: wood, uvAt: bark.uvAt, wood: 1, tone: TONE.wood });
    const q = shrink(C, k);
    const nn = [0, 0, 0];
    q.shade = new Float32Array(w * h); q.thin = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (!q.a[i]) continue;
      const rx = (x + 0.5 - w / 2) / px; const ry = tall - (y + 0.5) / px; const z = q.z[i];
      const X = rx * c + z * d; const Z = -rx * d + z * c;
      const sky = air.sky(X, ry, Z);
      air.faces(X, ry, Z, nn);
      const wd = q.wood[i];
      // Into the picture's own right, up and toward you.
      const fx = nn[0] * c - nn[2] * d; const fz = nn[0] * d + nn[2] * c;
      const lx = q.nor[i * 3] * c - q.nor[i * 3 + 2] * d; const ly = q.nor[i * 3 + 1]; const lz = q.nor[i * 3] * d + q.nor[i * 3 + 2] * c;
      const m = 0.35 + wd * 0.9;
      let ox = fx + lx * m; let oy = nn[1] + ly * m; let oz = fz + lz * m; const l = Math.hypot(ox, oy, oz) || 1; ox /= l; oy /= l; oz /= l;
      q.nor[i * 3] = ox; q.nor[i * 3 + 1] = oy; q.nor[i * 3 + 2] = oz;
      q.shade[i] = SHADE(sky, air.over(X, ry, Z)); q.thin[i] = (1 - wd) * Math.exp(-0.16 * Math.max(0, q.deep[i] - 1)) * smooth(0.1, 0.7, sky);
    }
    views.push(q);
  }
  say('  far pictures', w, h);
  trees.push({ T, w, h, views, half, tall, low, top, base, R, mine: mine.map((e) => e.b), air, dead: dead && sticks(dead) });
}

/* ------------------------------------------------------- far pictures */
{
  const blocks = trees.map((t) => ({ t, w: t.w * 4 + 12, h: t.h * 2 + 6 }));
  const A = 2048;
  const H = Math.ceil(shelve(blocks, A, 2) / 4) * 4;
  const D = new Uint8Array(A * H * 4); const N = new Uint8Array(A * H * 4).fill(128);
  for (const b of blocks) {
    const { t } = b;
    t.views.forEach((q, v) => {
      const x0 = b.x + (v % 4) * (t.w + 4); const y0 = b.y + (v >> 2) * (t.h + 4);
      for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) {
        const i = y * t.w + x; const o = ((y0 + y) * A + x0 + x) * 4; if (!q.a[i]) continue;
        const sh = q.shade[i];
        for (let c = 0; c < 3; c++) D[o + c] = srgb(q.rgb[i * 3 + c] * sh);
        D[o + 3] = Math.round(q.a[i] * 255);
        N[o] = Math.round(127.5 + q.nor[i * 3] * 127); N[o + 1] = Math.round(127.5 + q.nor[i * 3 + 1] * 127); N[o + 2] = Math.round(q.thin[i] * 255); N[o + 3] = D[o + 3];
      }
    });
    // How wide it is at five heights, whichever side you see: the far card is cut to that.
    const wide = [0, 0, 0, 0, 0];
    for (const q of t.views) for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) if (q.a[y * t.w + x] > 0.1) { const r = Math.abs(x + 0.5 - t.w / 2) / (t.w / 2); const f = (1 - (y + 0.5) / t.h); const at = Math.min(3.999, f * 4); const j = Math.floor(at); wide[j] = Math.max(wide[j], r); wide[j + 1] = Math.max(wide[j + 1], r); }
    t.far = { x: b.x / A, y: b.y / H, w: t.w / A, h: t.h / H, dx: (t.w + 4) / A, dy: (t.h + 4) / H, wide: wide.map((v) => +Math.min(1, v + 0.02).toFixed(3)) };
  }
  bleed(D, A, H);
  for (let i = 3; i < N.length; i += 4) N[i] = D[i] > 24 ? 255 : 0;
  bleed(N, A, H, 6); for (let i = 3; i < N.length; i += 4) N[i] = 255;
  pack('far_d', A, H, D, 78, 85); pack('far_n', A, H, N, 72, 100);
}
if (arg('only') === 'far') process.exit(0);

/* ------------------------------------------------------------- boughs */
const LW = 2048;
{
  const rects = [];
  for (const b of boughs) for (const n of ['top', 'side', 'tip']) rects.push(Object.assign(b[n], { b, n }));
  for (const t of tips) for (const r of t.shots) rects.push(r);
  const H = Math.ceil(shelve(rects, LW, 4) / 4) * 4;
  const D = new Uint8Array(LW * H * 4); const N = new Uint8Array(LW * H * 4);
  for (const r of rects) {
    // What lies under other twigs is in their shade: how far below the highest thing near it.
    const hi = soft(r.z.map((z, i) => (r.a[i] ? z : 0)), r.w, r.h, 8, 8); const on = soft(r.a.map((a) => (a > 0 ? 1 : 0)), r.w, r.h, 8, 8);
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
      const i = y * r.w + x; const o = ((r.y + y) * LW + r.x + x) * 4; if (!r.a[i]) continue;
      const up = r.z[i] - hi[i] / Math.max(1e-3, on[i]);
      const sh = clamp(0.86 + up * 8, 0.34, 1.3) * (0.72 + 0.4 * clamp(r.n === 'top' ? r.nor[i * 3 + 2] : 0.7, 0, 1));
      for (let c = 0; c < 3; c++) D[o + c] = srgb(r.rgb[i * 3 + c] * sh);
      D[o + 3] = Math.round(r.a[i] * 255);
      const a = r.nor[i * 3]; const b = r.nor[i * 3 + 1]; const c = r.nor[i * 3 + 2];
      const [u, v] = r.tip ? [r.tip === 2 ? -c : a, -b] : r.n === 'top' ? [a, b] : r.n === 'side' ? [a, -c] : [b, -c];
      N[o] = Math.round(127.5 + u * 127); N[o + 1] = Math.round(127.5 + v * 127); N[o + 2] = Math.round((1 - r.wood[i]) * Math.exp(-0.22 * Math.max(0, r.deep[i] - 1)) * 255); N[o + 3] = 255;
    }
    r.H = H;
  }
  bleed(D, LW, H);
  for (let i = 0; i < N.length; i += 4) if (!N[i + 3]) { N[i] = N[i + 1] = 128; N[i + 2] = 90; N[i + 3] = 255; }
  pack('leaves_d', LW, H, D, 80, 90); pack('leaves_n', LW, H, N, 72, 100);
}

/** How far the leaves reach to either side of the middle at each of these places along the picture, so that nothing is cut. */
function reach(r, px, from, rows, mid) {
  const lo = new Float32Array(r.w).fill(1e9); const hi = new Float32Array(r.w).fill(-1e9);
  for (let x = 0; x < r.w; x++) for (let y = 0; y < r.h; y++) if (r.a[y * r.w + x] > 0.22) { const v = (y + 0.5) / px + mid; lo[x] = Math.min(lo[x], v - 0.5 / px); hi[x] = Math.max(hi[x], v + 0.5 / px); }
  const X = rows.map((s) => clamp((s - from) * px, 0, r.w - 1));
  const A = X.map(() => 0); const B = X.map(() => 0);
  X.forEach((x, i) => { const q = Math.max(1, r.w * 0.03); let a = 1e9; let b = -1e9; for (let k = Math.floor(x - q); k <= x + q; k++) { if (k < 0 || k >= r.w || lo[k] > hi[k]) continue; a = Math.min(a, lo[k]); b = Math.max(b, hi[k]); } if (a > b) { a = -0.02; b = 0.02; } A[i] = a; B[i] = b; });
  for (let pass = 0; pass < 3; pass++) for (let i = 0; i + 1 < X.length; i++) for (let x = Math.ceil(X[i]); x <= X[i + 1]; x++) {
    if (lo[x] > hi[x]) continue;
    const f = (x - X[i]) / (X[i + 1] - X[i] || 1);
    const a = A[i] + (A[i + 1] - A[i]) * f - lo[x]; if (a > 0) { A[i] -= a; A[i + 1] -= a; }
    const b = hi[x] - (B[i] + (B[i + 1] - B[i]) * f); if (b > 0) { B[i] += b; B[i + 1] += b; }
  }
  return X.map((_, i) => [A[i], B[i]]);
}
/** How high the leaves lie, on average, round a place in the picture from above. */
function lie(r, x, y, q) {
  let s = 0; let n = 0;
  for (let j = Math.max(0, Math.floor(y - q)); j < Math.min(r.h, y + q); j += 2) for (let i = Math.max(0, Math.floor(x - q)); i < Math.min(r.w, x + q); i += 2) { const a = r.a[j * r.w + i]; if (a > 0) { s += r.z[j * r.w + i] * a; n += a; } }
  return n > 0.5 ? s / n : 0;
}

/** Lays one photographed bough along one real branch. */
function wear(mesh, t, b, e, rich) {
  const L = line(b);
  const k = b.len / e.len; const side = clamp(k ** 0.8, 0.55, 1.6) * (0.92 + rnd() * 0.2); const mir = rnd() < 0.5 ? -1 : 1;
  const [S, U, V] = e.box;
  const H = e.top.H;
  const roll = (rnd() - 0.5) * 0.24;
  const place = (s, u, v) => { const f = L.frame(s * k); const c = Math.cos(roll); const d = Math.sin(roll); const a = (u * c - v * d) * side * mir; const g = (u * d + v * c) * side; return [0, 1, 2].map((i) => f.p[i] + f.side[i] * a + f.up[i] * g); };
  const light = (p) => { const r = Math.hypot(p[0], p[2]); const o = 0.10; const x = p[0] * (1 + o / (r + 0.1)); const z = p[2] * (1 + o / (r + 0.1)); return SHADE(t.air.sky(x, p[1] + 0.08, z), t.air.over(x, p[1] + 0.05, z)); };
  // A bough is light at its tip and along its back, and dark at the root and underneath.
  const point = (p, r, x, y, s, k = 0.66 + 0.5 * clamp(s / e.len, 0, 1)) => mesh.add(p, t.air.faces(p[0], p[1], p[2]), (r.x + clamp(x, 0, r.w)) / LW, (r.y + clamp(y, 0, r.h)) / H, light(p) * k, clamp(s / e.len, 0, 1));
  // From above: bent along the wood, and hanging to either side as its own twigs do.
  {
    const rows = (rich > 1 ? [0.02, 0.3, 0.56, 0.8, 1] : rich ? [0.02, 0.5, 1] : [0.1, 1]).map((f) => S[0] + (S[1] - S[0]) * f);
    const r = e.top; const E = reach(r, LEAF_PX, S[0], rows, U[0]);
    const ids = rows.map((s, i) => { const x = (s - S[0]) * LEAF_PX; const [a, z] = E[i]; const m = clamp(0, a * 0.6, z * 0.6); return [a, m, z].map((u, c) => { const y = (u - U[0]) * LEAF_PX; const v = lie(r, clamp(x, 6, r.w - 6), y + (c === 0 ? 12 : c === 2 ? -12 : 0), 16); return point(place(s, u, v), r, x, y, s); }); });
    for (let i = 0; i + 1 < ids.length; i++) for (let c = 0; c < 2; c++) { const [p, q, m, n] = [ids[i][c], ids[i][c + 1], ids[i + 1][c], ids[i + 1][c + 1]]; mesh.tri(p, q, m); mesh.tri(m, q, n); }
  }
  if (!rich) return;
  // From the side, standing on edge in the middle of it.
  {
    const rows = (rich > 1 ? [0.04, 0.5, 1] : [0.1, 1]).map((f) => S[0] + (S[1] - S[0]) * f);
    const r = e.side; const E = reach(r, LEAF_PX, S[0], rows, 0);
    const ids = rows.map((s, i) => E[i].map((y, c) => point(place(s, 0, V[1] - y), r, (s - S[0]) * LEAF_PX, y * LEAF_PX, s, c ? 0.55 : 1.12)));
    for (let i = 0; i + 1 < ids.length; i++) { mesh.tri(ids[i][0], ids[i][1], ids[i + 1][0]); mesh.tri(ids[i + 1][0], ids[i][1], ids[i + 1][1]); }
  }
  // And from its tip, for whoever it points at.
  if (b.len > 1.1 || rich > 1) {
    const r = e.tip; const s = e.len * (0.66 + rnd() * 0.12);
    const E = reach(r, LEAF_PX, U[0], [U[0], U[0] + (U[1] - U[0]) * 0.5, U[1]], 0);
    const ids = [U[0], U[0] + (U[1] - U[0]) * 0.5, U[1]].map((u, i) => E[i].map((y, c) => point(place(s, u, V[1] - y), r, (u - U[0]) * LEAF_PX, y * LEAF_PX, s, c ? 0.58 : 1.15)));
    for (let i = 0; i < 2; i++) { mesh.tri(ids[i][0], ids[i][1], ids[i + 1][0]); mesh.tri(ids[i + 1][0], ids[i][1], ids[i + 1][1]); }
  }
}

for (const t of trees) {
  const near = new Mesh(); const mid = new Mesh(); const cast = new Mesh();
  const kin = boughs.filter((e) => e.kin === t.T.kin);
  const order = [...t.mine].sort((a, b) => b.len - a.len);
  const pick = (b) => kin.reduce((a, e) => { const s = Math.abs(Math.log(b.len / e.len)) + (e.young === !!t.T.young ? 0 : 0.35) + rnd() * 0.5; return s < a[0] ? [s, e] : a; }, [1e9, null])[1];
  // Somebody who stands near enough to count twigs is under the tree, and sees only the lower half of the crown.
  const half = t.base + (t.top - t.base) * 0.5;
  let n = 0; let up = 0;
  for (const b of order) {
    const e = pick(b); const low = b.c[0][1] < half;
    // The same throw of the dice for every level: a bough may lose corners with distance, but it may not turn round.
    const s = seed; const same = (...a) => { seed = s; wear(...a); };
    if (low || up++ < 44) same(near, t, b, e, low ? 2 : 1);
    if (n < 44) same(mid, t, b, e, 1);
    if (n++ < 40) same(cast, t, b, e, 0);
    seed = s; rnd(); rnd(); rnd(); rnd();
  }
  const cap = tips.find((e) => e.kin === t.T.kin && e.young === !!t.T.young) || tips.find((e) => e.kin === t.T.kin);
  for (const m of [near, mid]) cap.shots.forEach((r, v) => {
    const k = 1.06; const hw = (TIP * 0.84 * k) / 2; const id = [];
    for (const [x, y] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) { const a = x * hw; const p = [v ? 0 : a, t.top - TIP * k * y + 0.05, v ? -a : 0]; id.push(m.add(p, t.air.faces(p[0] * 0.5, p[1], p[2] * 0.5), (r.x + (x * 0.5 + 0.5) * r.w) / LW, (r.y + y * r.h) / r.H, 0.62 + 0.38 * (1 - y), 0.35)); }
    m.tri(id[0], id[2], id[1]); m.tri(id[1], id[2], id[3]);
  });
  META.trees[t.T.key] = { kin: t.T.kin, young: !!t.T.young, top: +t.top.toFixed(3), base: +t.base.toFixed(3), R: +t.R.toFixed(3), half: +t.half.toFixed(3), tall: +t.tall.toFixed(3), low: +t.low.toFixed(3), far: t.far, lods: [near.save(), mid.save()], cast: cast.save() };
  say(t.T.key, `${order.length} boughs: ${near.i.length / 3}, ${mid.i.length / 3} and ${cast.i.length / 3} triangles`);
}

/* -------------------------------------------------------------- bark */
{
  const w = 1024; const h = 1024; const tall = 1.72;
  const D = new Uint8Array(w * 2 * h * 4).fill(255); const N = new Uint8Array(w * 2 * h * 4);
  ['a', 'b'].forEach((v, n) => {
    const S = openScan(join(SCANS, 'fir_tree_01', 'fir_tree_01_1k.gltf'));
    const p = S.tree(`fir_tree_01_${v}_LOD0`).find((q) => /_trunk_/.test(q.mat));
    straighten(p.pos, axisOf(p.pos, 17));
    const f = (m) => open(join(SCANS, 'fir_tree_01/textures', `fir_tree_01_trunk_${v}_${m}_2k.jpg`));
    const R = unroll(p, f('diff'), f('arm'), w, h, tall);
    const lum = new Float32Array(w * h); for (let i = 0; i < w * h; i++) lum[i] = Math.sqrt(0.3 * R.rgb[i * 3] + 0.6 * R.rgb[i * 3 + 1] + 0.1 * R.rgb[i * 3 + 2]);
    const wide = soft(lum, w, h, 24, 14); const broad = soft(lum, w, h, 180, 120);
    const rs = soft(R.r, w, h, 40, 20);
    let mean = 0; for (let i = 0; i < w * h; i++) mean += lum[i] / (w * h);
    const H = new Float32Array(w * h); for (let i = 0; i < w * h; i++) H[i] = (lum[i] - wide[i]) * 0.085 + (R.r[i] - rs[i]) * 1.6;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; const o = ((n * h + y) * w + x) * 4;
      // Half of the slow light and dark of the photograph is weather on the day it was taken.
      // And what lies deep between two flakes is darker than a camera with a flash ever saw it.
      const even = clamp((mean / broad[i]) ** 0.5, 0.75, 1.5) * clamp((lum[i] / wide[i]) ** 0.55, 0.6, 1.3);
      for (let c = 0; c < 3; c++) D[o + c] = srgb(R.rgb[i * 3 + c] * even * even);
      const dx = (H[y * w + ((x + 1) % w)] - H[y * w + ((x + w - 1) % w)]) * (w / 0.8) * 0.5; const dy = (H[Math.max(0, y - 1) * w + x] - H[Math.min(h - 1, y + 1) * w + x]) * (h / tall) * 0.5;
      const l = Math.hypot(dx, dy, 1);
      N[o] = Math.round(127.5 - (dx / l) * 127); N[o + 1] = Math.round(127.5 + (dy / l) * 127); N[o + 2] = Math.round(clamp(R.rough[i], 0.3, 1) * 255); N[o + 3] = Math.round(clamp(0.35 + R.occ[i] * 0.65 + (lum[i] - wide[i]) * 2.2, 0.25, 1) * 255);
    }
    // The outline. What is far out at the very foot is root, and the game's foot is wider already.
    const ring = (y, sides) => { const q = clamp(Math.round((1 - y / tall) * (h - 1)), 0, h - 1); const out = []; for (let s = 0; s <= sides; s++) out.push(rs[q * w + (Math.round((s / sides) * w) % w)]); return out; };
    const one = ring(0.45, 64).reduce((s, r) => s + r / 65, 0);
    const shape = (sides, rows, broken, twigs) => {
      const m = new Mesh();
      // Up to 1 this is the real foot, as the scan has it. From 1 to 2 it is the rest of the tree, however tall
      // that is, and the shader lets a length of plain bark go up and down there.
      const ids = rows.map((y) => {
        const scan = Math.min(1.6, y * tall);
        const r = ring(scan, sides); const taper = y <= 1 ? 1 - 0.10 * smooth(0.15, 1, y) : 0.035 + 0.865 * (2 - y) ** 0.92;
        return r.map((a, s) => {
          const th = (s / sides - 0.5) * Math.PI * 2; let q = a / one; q = q > 1 ? 1 + (q - 1) * 0.62 : q; q = y >= 1 ? 1 : q * (1 - smooth(0.5, 1, y)) + smooth(0.5, 1, y);
          const rr = q * (broken ? Math.max(0.5, taper) : taper); const yy = broken && y === 2 ? y - 0.10 * (0.5 + 0.5 * Math.sin(th * 4 + 0.7)) - 0.06 * Math.sin(th * 7) : y;
          const up = smooth(0, 0.1, y);
          return m.add([Math.sin(th) * rr, yy, Math.cos(th) * rr], [Math.sin(th), 0.35 * (1 - up), Math.cos(th)], s / sides, n, 1, 0);
        });
      });
      for (let j = 0; j + 1 < rows.length; j++) for (let s = 0; s < sides; s++) { const a = ids[j][s]; const b2 = ids[j][s + 1]; const c = ids[j + 1][s]; const d = ids[j + 1][s + 1]; m.tri(a, b2, c); m.tri(c, b2, d); }
      if (broken) { const c = m.add([0, 1.86, 0], [0, 1, 0], 0.5, n, 0.7); const last = ids[ids.length - 1]; for (let s = 0; s < sides; s++) m.tri(last[s], last[s + 1], c); }
      // Dead branches: the scan's own, each a thin three-sided thing with a bend in it.
      const t = trees[n]; const dead = t.dead.filter((b) => b.len > 0.3).filter((_, i, a) => i % Math.max(1, Math.round(a.length / Math.max(1, twigs))) === 0).slice(0, twigs);
      for (const b of dead) {
        const pts = b.p;
        const y = (q) => 0.60 + (q[1] / t.top) * (broken ? 1.9 : 1.7);
        if (y(pts[0]) > (broken ? 1.8 : 1.75)) continue;
        const grow = 3.2; const thick = [0.085, 0.055, 0.018]; let was = null;
        pts.forEach((q, i) => {
          const c = [q[0] * grow, y(q), q[2] * grow]; const turn = Math.atan2(c[0], c[2]);
          const now = [0, 1, 2].map((s) => { const a = (s / 3) * Math.PI * 2; const d = [Math.cos(turn) * Math.cos(a), Math.sin(a), -Math.sin(turn) * Math.cos(a)]; return m.add([c[0] + d[0] * thick[i], c[1] + d[1] * thick[i] * 0.02, c[2] + d[2] * thick[i]], d, 0.3 + s * 0.02, n, 0.75, 0); });
          if (was) for (let s = 0; s < 3; s++) { const s2 = (s + 1) % 3; m.tri(was[s], was[s2], now[s]); m.tri(now[s], was[s2], now[s2]); }
          was = now;
        });
      }
      return m;
    };
    const foot = [0, 0.02, 0.05, 0.095, 0.16, 0.26, 0.42, 0.65, 1];
    const near = shape(14, [...foot, 1.15, 1.35, 1.6, 2], false, 34); const mid = shape(8, [0, 0.035, 0.1, 0.25, 1, 1.3, 2], false, 10);
    const snag = shape(14, [...foot, 1.3, 1.6, 1.85, 2], true, 44); const snagMid = shape(8, [0, 0.035, 0.1, 0.25, 1, 2], true, 14);
    const far = shape(6, [0, 0.06, 0.25, 1, 2], false, 0); const snagFar = shape(6, [0, 0.06, 0.25, 1, 2], true, 5);
    META.trunks[v] = { lods: [near.save(), mid.save(), far.save()], snag: [snag.save(), snagMid.save(), snagFar.save()] };
    say('trunk', v, `${near.i.length / 3}, ${mid.i.length / 3}; broken ${snag.i.length / 3}, ${snagMid.i.length / 3} triangles`);
  });
  pack('bark_d', w, h * 2, D, 80, 100); pack('bark_n', w, h * 2, N, 58, 50);
}

writeFileSync(join(OUT, 'trees.bin'), Buffer.concat(bin));
writeFileSync(join(OUT, 'trees.json'), JSON.stringify(META));
say('trees.bin', `${(binAt / 1024).toFixed(0)} kB`);
