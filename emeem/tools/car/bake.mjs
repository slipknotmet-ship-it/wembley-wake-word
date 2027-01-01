#!/usr/bin/env node
/**
 * Builds the car and writes it to public/assets/car/.
 *
 *   nice node tools/car/bake.mjs [--keep dir]
 *
 * --keep names a directory for half-done work (every piece thinned once and its
 * shade baked), so that changing only the sizes below takes seconds.
 *
 * Out come two files. car.bin holds the three models a phone uses; car-hi.bin
 * the one a desktop computer draws up close, which nothing else ever fetches.
 */
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join as path } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { parts, wheel, helm, PALETTE, NAMES, HELM } from './parts.mjs';
import { join, mirror, place, mesh } from './mesh.mjs';
import { simplify } from './simplify.mjs';
import { build, shade } from './shade.mjs';
import { AXLE_F, AXLE_R, WHEEL_R } from './skin.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const out = path(here, '../../public/assets/car');
const keep = process.argv.includes('--keep') ? process.argv[process.argv.indexOf('--keep') + 1] : null;

/** Triangles, counted as drawn: both halves of a mirrored piece, all four wheels. */
const SIZES = {
  hi: { paint: 12400, trim: 14900, lens: 2000, glass: 340, wheel: 3450, helm: 1200, longest: 0.16 },
  near: { paint: 4000, trim: 5090, lens: 560, glass: 120, wheel: 920, helm: 460, longest: 0.26 },
  mid: { paint: 1400, trim: 1010, lens: 200, glass: 50, wheel: 180, helm: 60, longest: 0.55, crumb: 0.055 },
  far: { paint: 430, trim: 260, lens: 48, glass: 16, wheel: 66, helm: 0, longest: 1.2, crumb: 0.12 },
};
const MIRROR = NAMES.indexOf('MIRROR');
const STRICT = 3e-7;
const LEVELS = Object.keys(SIZES);

const t0 = Date.now(), say = (...a) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s`, ...a);

/* ---- every piece, thinned to what could ever be seen */
const fine = { paint: 4e-11, trim: 4e-11, lens: 2e-12, glass: 1e-12, wheel: 1.5e-12, helm: 1.5e-12 };
function thin(list) {
  return list.map((p) => {
    const n = p.M.tri.length / 3;
    if (p.as) return p;
    const M = simplify(p.M, Math.min(n, 60), { longest: p.layer === 'paint' ? 0.06 : 0.12, stop: fine[p.layer] });
    return { ...p, M };
  });
}
const pack = (M) => [M.p, M.n, M.m, M.a, M.w, M.tri].map((a) => Array.from(a));
const open = ([p, n, m, a, w, tri]) => Object.assign(mesh(), { p, n, m, a, w, tri });
const hash = createHash('sha1');
for (const f of ['parts.mjs', 'skin.mjs', 'mesh.mjs', 'simplify.mjs', 'shade.mjs']) hash.update(readFileSync(path(here, f)));
const memo = keep ? path(keep, `thin-${hash.digest('hex').slice(0, 10)}.json`) : null;

let body;
if (memo && existsSync(memo)) {
  body = JSON.parse(readFileSync(memo)).map((p) => ({ ...p, M: open(p.M) }));
  say('took the thinned pieces from', memo);
} else {
  body = thin([...parts(), ...wheel(0), ...wheel(1), ...wheel(2), ...wheel(3), ...helm()]);
  say('thinned', body.reduce((s, p) => s + p.M.tri.length / 3, 0), 'triangles');
  // ---- shade: everything against everything, standing on the road
  const soup = (list) => { const o = []; for (const M of list) for (const i of M.tri) o.push(M.p[i * 3], M.p[i * 3 + 1], M.p[i * 3 + 2]); return Float32Array.from(o); };
  const solid = [];
  for (const p of body) {
    if (p.layer === 'wheel' || p.layer === 'helm' || p.layer === 'glass' || p.to === -2 || (p.only && !p.only.includes(0))) continue;
    solid.push(p.M); if (p.sym) solid.push(mirror(p.M));
  }
  const W = join(body.filter((p) => p.layer === 'wheel' && p.only.includes(0)).map((p) => p.M)), H = join(body.filter((p) => p.layer === 'helm').map((p) => p.M));
  const set = [];
  for (const [x, z, k] of [[0.70, AXLE_F, 1], [0.712, AXLE_R, 1.10]]) { const w = join([W]); for (let i = 0; i < w.m.length; i++) w.p[i * 3] *= k; place(w, x, WHEEL_R, z); set.push(w, mirror(w)); }
  const all = build(soup([...solid, ...set, place(join([H]), HELM.x, HELM.y, HELM.z, -HELM.rake, 0, 0)]));
  const own = build(soup([W])), ring = build(soup([H]));
  for (const p of body) {
    if (p.layer === 'glass') continue;
    if (p.layer === 'wheel') shade(p.M, own, { reach: 0.25, ground: false });       // it turns: only its own shade goes round with it
    else if (p.layer === 'helm') shade(p.M, ring, { reach: 0.10, ground: false });
    else {
      const near = p.clear || (p.only && !p.only.includes(0) ? 0.03 : p.layer === 'trim' ? 0.0008 : 0.02);
      shade(p.M, all, { reach: p.layer === 'trim' ? 0.9 : 1.6, near });
    }
    // What a looking glass shows is not in its own shade, and a chrome ring does
    // not go dark for lying against the thing it surrounds.
    for (let i = 0; i < p.M.m.length; i++) if (p.M.m[i] === MIRROR) p.M.a[i] = 1; else if (NAMES[p.M.m[i]] === 'CHROME' || NAMES[p.M.m[i]] === 'POLISH') p.M.a[i] = Math.sqrt(p.M.a[i]);
  }
  say('shaded');
  if (memo) { mkdirSync(keep, { recursive: true }); writeFileSync(memo, JSON.stringify(body.map((p) => ({ ...p, M: pack(p.M) })))); }
}

/* ---- the levels */
const chunks = {};
const total = {};
function keepChunk(level, layer, sym, M, list) {
  const t = M.tri.length / 3;
  total[level] += t * (sym ? 2 : 1) * (layer === 'wheel' ? 4 : 1);
  chunks[`${level}/${layer}/${sym}`] = { M, sym };
  say(level.padEnd(5), layer.padEnd(6), sym ? 'half ' : 'whole', String(t).padStart(6), 'of', list.reduce((s, p) => s + p.M.tri.length / 3, 0), 'points', M.m.length, 'off by', (M.worst || 0).toExponential(1));
}
for (const [level, size] of Object.entries(SIZES)) {
  const L = LEVELS.indexOf(level);
  total[level] = 0;
  for (const layer of ['paint', 'trim', 'lens', 'glass', 'wheel', 'helm']) {
    const mine = body.filter((p) => p.layer === layer && (p.only ? p.only.includes(L) : p.to === -2 ? L >= 2 : p.to >= (layer === 'helm' ? Math.min(L, 1) : L)));
    if (!mine.length || !size[layer]) continue;
    // Thinned down to a few hundred triangles the small black parts are shreds: at
    // thirty metres there is only what was made to be seen from there.
    if (L === 3 && layer === 'trim') mine.splice(0, mine.length, ...mine.filter((p) => p.as));
    const lists = [mine.filter((p) => p.sym), mine.filter((p) => !p.sym)], each = [2, 1];
    // What is marked `as` was made with the number of sides it should have.
    const as = lists.map((list) => join(list.filter((p) => p.as).map((p) => p.M)));
    const left = size[layer] - as.reduce((s, M, i) => s + (M.tri.length / 3) * each[i], 0);
    const rest = lists.map((list) => { const M = join(list.filter((p) => !p.as).map((p) => p.M)); return L >= 2 ? drop(M, size.crumb) : M; });
    const done = share(rest, each, left, { longest: layer === 'paint' ? size.longest : Infinity });
    done.forEach((M, i) => {
      if (!lists[i].length) return;
      if (process.argv.includes('--tell')) tell(M, lists[i]);
      keepChunk(level, layer, 1 - i, Object.assign(join([as[i], M]), { worst: M.worst }), lists[i]);
    });
  }
}
say('triangles as drawn', total);

/**
 * Thins several meshes to one budget, each until it has lost as much as the
 * others. Creases and loose bits only go so far: what is still over is then
 * squeezed out with the rules relaxed.
 */
function share(list, each, budget, how) {
  const at = (curve, e) => { let lo = 0, hi = curve.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (curve[m][1] <= e) lo = m; else hi = m - 1; } return curve[lo][0]; };
  for (const loose of [false, true]) {
    const curves = list.map((M) => (M.tri.length ? simplify(M, 0, { ...how, loose }).curve : [[0, 0]]));
    const total = (e) => curves.reduce((s, c, i) => s + at(c, e) * each[i], 0);
    let lo = -14, hi = 1;
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (total(10 ** m) > budget) lo = m; else hi = m; }
    const can = total(10 ** hi) <= budget;
    // Out of reach with the rules kept: keep them as long as they cost little.
    const stop = can || loose ? 10 ** hi : STRICT;
    list = list.map((M, i) => (M.tri.length ? simplify(M, 0, { ...how, loose, stop }) : M));
    if (can) break;
  }
  return list;
}
/** Says where the triangles went. */
function tell(M, list) {
  const k3 = (m, i) => [0, 1, 2].map((c) => Math.round(m.p[i * 3 + c] * 1e5)).join(), who = new Map(), sum = {};
  for (const p of list) for (let i = 0; i < p.M.m.length; i++) who.set(k3(p.M, i), p.name);
  for (let i = 0; i < M.tri.length; i += 3) { const n = who.get(k3(M, M.tri[i])); sum[n] = (sum[n] || 0) + 1; }
  say('   ', Object.entries(sum).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([n, c]) => `${n}=${c}`).join(' '));
}
/** Leaves out every separate bit smaller than `size` across. */
function drop(M, size) {
  const up = new Int32Array(M.m.length).map((_, i) => i), find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const at = new Map();
  for (let i = 0; i < M.m.length; i++) { const k = [0, 1, 2].map((c) => Math.round(M.p[i * 3 + c] * 1e4)).join(); if (at.has(k)) up[find(i)] = find(at.get(k)); else at.set(k, i); }
  for (let i = 0; i < M.tri.length; i += 3) { up[find(M.tri[i])] = find(M.tri[i + 1]); up[find(M.tri[i + 1])] = find(M.tri[i + 2]); }
  const box = new Map();
  for (let i = 0; i < M.m.length; i++) { const r = find(i), b = box.get(r) || [9, 9, 9, -9, -9, -9]; for (let c = 0; c < 3; c++) { b[c] = Math.min(b[c], M.p[i * 3 + c]); b[c + 3] = Math.max(b[c + 3], M.p[i * 3 + c]); } box.set(r, b); }
  const o = join([M]);
  o.tri = [];
  for (let i = 0; i < M.tri.length; i += 3) { const b = box.get(find(M.tri[i])); if (Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) >= size) o.tri.push(M.tri[i], M.tri[i + 1], M.tri[i + 2]); }
  return o;
}

/* ---- twelve bytes a point, two an index */
const REACH = 2.4;
function bytes(M) {
  const n = M.m.length, p = new Int16Array(n * 3), q = new Int16Array(n * 2), c = new Uint8Array(n * 2);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) p[i * 3 + k] = Math.round(Math.max(-1, Math.min(1, M.p[i * 3 + k] / REACH)) * 32767);
    let [x, y, z] = [M.n[i * 3], M.n[i * 3 + 1], M.n[i * 3 + 2]];
    const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; x /= s; y /= s; z /= s;
    if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)];
    q[i * 2] = Math.round(x * 32767); q[i * 2 + 1] = Math.round(y * 32767);
    c[i * 2] = M.m[i]; c[i * 2 + 1] = Math.round(Math.max(0, Math.min(1, M.a[i])) * 255);
  }
  if (n > 65535) throw new Error('too many points for two-byte indices');
  return [p, q, c, Uint16Array.from(M.tri)].map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength));
}
function write(name, levels) {
  const head = { reach: REACH, palette: NAMES.map((n) => PALETTE[n]), chunks: [] }, blobs = [];
  let at = 0;
  for (const [key, { M, sym }] of Object.entries(chunks)) {
    const [level, layer] = key.split('/');
    if (!levels.includes(level)) continue;
    head.chunks.push({ level, layer, sym, at, n: M.m.length, t: M.tri.length });
    for (const b of bytes(M)) { const pad = Buffer.alloc((4 - (b.length % 4)) % 4); blobs.push(b, pad); at += b.length + pad.length; }
  }
  let json = JSON.stringify(head); json += ' '.repeat((4 - ((json.length + 4) % 4)) % 4);
  const n = Buffer.alloc(4); n.writeUInt32LE(json.length);
  const all = Buffer.concat([n, Buffer.from(json), ...blobs]);
  writeFileSync(path(out, name), all);
  say(name, all.length, 'bytes');
}
mkdirSync(out, { recursive: true });
write('car.bin', ['near', 'mid', 'far']);
write('car-hi.bin', ['hi']);
