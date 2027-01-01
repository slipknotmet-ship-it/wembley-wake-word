/**
 * tools/trees/wood.mjs - what holds a scanned tree up: its trunk, and its branches.
 *
 * TRUNK. Eighty thousand triangles of real bark are unrolled like wallpaper: one
 * picture of colour and one of how far out the bark stands, by angle and height.
 * The game's own trunk is a dozen sides with the same outline, and the picture
 * puts the rest back.
 *
 * BRANCHES. In these scans every branch is a tube of rings, five points a ring,
 * thickest first. Those that begin at the trunk are the ones that matter; every
 * other belongs to the one it grew out of.
 */
import { pieces } from './scan.mjs';
import { canvas, draw, lin, srgb } from './draw.mjs';

/** Where the middle of the trunk is, by height; and a tree made straight about it. */
export function axisOf(pos, top) {
  const step = 0.25;
  const n = Math.ceil(top / step) + 2;
  const X = new Float64Array(n); const Z = new Float64Array(n); const R = new Float64Array(n); const C = new Float64Array(n);
  // The middle of the outline, not of the points: there are more of those where there is more to see.
  const lo = Array.from({ length: n }, () => [1e9, -1e9, 1e9, -1e9]);
  for (let i = 0; i < pos.length; i += 3) {
    const y = pos[i + 1];
    if (y < 0.5) continue;
    const k = Math.round(y / step);
    if (k >= n) continue;
    const b = lo[k];
    b[0] = Math.min(b[0], pos[i]); b[1] = Math.max(b[1], pos[i]); b[2] = Math.min(b[2], pos[i + 2]); b[3] = Math.max(b[3], pos[i + 2]); C[k]++;
  }
  for (let k = 0; k < n; k++) if (C[k] > 8) { X[k] = (lo[k][0] + lo[k][1]) / 2; Z[k] = (lo[k][2] + lo[k][3]) / 2; R[k] = (lo[k][1] - lo[k][0] + lo[k][3] - lo[k][2]) / 4; }
  const first = C.findIndex((c) => c > 8);
  for (let k = 0; k < first; k++) { X[k] = X[first]; Z[k] = Z[first]; R[k] = R[first]; }
  for (let k = first + 1; k < n; k++) if (C[k] <= 8) { X[k] = X[k - 1]; Z[k] = Z[k - 1]; R[k] = R[k - 1] * 0.9; }
  for (let pass = 0; pass < 2; pass++) for (let k = 1; k < n - 1; k++) { X[k] = (X[k - 1] + X[k] * 2 + X[k + 1]) / 4; Z[k] = (Z[k - 1] + Z[k] * 2 + Z[k + 1]) / 4; }
  const at = (A, y) => { const f = Math.max(0, Math.min(n - 1.001, y / step)); const k = Math.floor(f); return A[k] + (A[k + 1] - A[k]) * (f - k); };
  return { x: (y) => at(X, y), z: (y) => at(Z, y), r: (y) => at(R, y) };
}
export function straighten(pos, ax) {
  for (let i = 0; i < pos.length; i += 3) { const y = pos[i + 1]; pos[i] -= ax.x(y); pos[i + 2] -= ax.z(y); }
}

/**
 * The bark, unrolled. @returns colour, radius in metres, and roughness, w by h dots over `tall` metres
 */
export function unroll(p, img, arm, w, h, tall) {
  const k = 2;
  const W = w * k; const H = h * k;
  const pad = W >> 2;
  const C = canvas(W + pad * 2, H); const A = canvas(W + pad * 2, H);
  // Every corner gets a place of its own, so that a triangle that lies across the seam can be drawn on both sides of it.
  const n = p.idx.length / 3;
  const P = []; const N = []; const U = []; const I = [];
  const TAU = Math.PI * 2;
  for (let t = 0; t < n; t++) {
    const v = [p.idx[t * 3], p.idx[t * 3 + 1], p.idx[t * 3 + 2]];
    const th = []; const r = []; const y = []; let flat = 0;
    for (const i of v) { const x = p.pos[i * 3]; const z = p.pos[i * 3 + 2]; th.push(Math.atan2(x, z)); r.push(Math.hypot(x, z)); y.push(p.pos[i * 3 + 1]); flat += p.nor[i * 3 + 1] / 3; }
    if (Math.min(...y) > tall + 0.1) continue;
    // A piece of the floor came with the scan. The game has a floor.
    const ym = (y[0] + y[1] + y[2]) / 3; const rm = (r[0] + r[1] + r[2]) / 3;
    if (ym < 0.22 && flat > 0.62 && rm > 0.30) continue;
    if (ym < -0.05) continue;
    for (let q = 1; q < 3; q++) { while (th[q] - th[0] > Math.PI) th[q] -= TAU; while (th[0] - th[q] > Math.PI) th[q] += TAU; }
    for (const s of [-1, 0, 1]) {
      const x = th.map((a) => ((a / TAU + 0.5 + s) * W) + pad);
      if (Math.max(...x) < 0 || Math.min(...x) > W + pad * 2) continue;
      for (let q = 0; q < 3; q++) { I.push(P.length / 3); P.push(x[q], (1 - y[q] / tall) * H, r[q]); const i = v[q]; N.push(p.nor[i * 3], p.nor[i * 3 + 1], p.nor[i * 3 + 2]); U.push(p.uv ? p.uv[i * 2] : th[q], p.uv ? p.uv[i * 2 + 1] : y[q]); }
    }
  }
  const soup = { pos: new Float32Array(P), nor: new Float32Array(N), uv: new Float32Array(U), idx: new Uint32Array(I) };
  const M = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  draw(C, soup, M, { img, uvAt: p.uvAt }); draw(A, soup, M, { img: arm, uvAt: p.uvAt });
  // Holes at the foot, where the floor was: what stands above them is mirrored into them.
  const at = (x, y) => y * C.w + x;
  const copy = (a, b) => { C.on[a] = A.on[a] = 1; C.z[a] = C.z[b]; for (let c = 0; c < 3; c++) { C.rgb[a * 3 + c] = C.rgb[b * 3 + c]; A.rgb[a * 3 + c] = A.rgb[b * 3 + c]; } };
  // A crack between two triangles is filled from above, and the top from below.
  for (let x = 0; x < C.w; x++) { let y = 0; while (y < H && !C.on[at(x, y)]) y++; if (y === H) continue; for (let q = 0; q < y; q++) copy(at(x, q), at(x, y)); let last = H - 1; while (!C.on[at(x, last)]) last--; for (let q = y + 1; q < last; q++) if (!C.on[at(x, q)]) copy(at(x, q), at(x, q - 1)); }
  for (let x = 0; x < C.w; x++) { let y0 = H - 1; while (y0 > 0 && !C.on[at(x, y0)]) y0--; y0 -= 6; for (let y = y0 + 1; y < H; y++) { const a = at(x, y); let yb = Math.max(0, y0 - (y - y0)); while (yb > 0 && !C.on[at(x, yb)]) yb--; const b = at(x, yb); C.on[a] = A.on[a] = 1; C.z[a] = C.z[at(x, y0)]; for (let c = 0; c < 3; c++) { C.rgb[a * 3 + c] = C.rgb[b * 3 + c]; A.rgb[a * 3 + c] = A.rgb[b * 3 + c]; } } }
  const out = { w, h, tall, rgb: new Float32Array(w * h * 3), r: new Float32Array(w * h), rough: new Float32Array(w * h), occ: new Float32Array(w * h) };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = y * w + x; let m = 0;
    for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) { const s = at(x * k + i + pad, y * k + j); if (!C.on[s]) continue; m++; out.r[o] += C.z[s]; out.occ[o] += A.rgb[s * 3] / 255; out.rough[o] += A.rgb[s * 3 + 1] / 255; for (let c = 0; c < 3; c++) out.rgb[o * 3 + c] += lin(C.rgb[s * 3 + c]); }
    if (!m) { if (y) { out.r[o] = out.r[o - w]; out.occ[o] = out.occ[o - w]; out.rough[o] = out.rough[o - w]; for (let c = 0; c < 3; c++) out.rgb[o * 3 + c] = out.rgb[(o - w) * 3 + c]; } continue; }
    out.r[o] /= m; out.occ[o] /= m; out.rough[o] /= m; for (let c = 0; c < 3; c++) out.rgb[o * 3 + c] /= m;
  }
  return out;
}

/** Blurs a wallpaper: round and round sideways, and not past the ends. */
export function soft(a, w, h, rx, ry) {
  const t = new Float32Array(w * h); const o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { let s = 0; for (let i = -rx; i <= rx; i++) s += a[y * w + ((i + w) % w)]; for (let x = 0; x < w; x++) { t[y * w + x] = s / (2 * rx + 1); s += a[y * w + ((x + rx + 1) % w)] - a[y * w + ((x - rx + w) % w)]; } }
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) { let s = 0; let n = 0; for (let i = -ry; i <= ry; i += Math.max(1, ry >> 3)) { const q = y + i; if (q < 0 || q >= h) continue; s += t[q * w + x]; n++; } o[y * w + x] = s / n; }
  return o;
}

/** The branches: a line of points and a thickness each, and which of them starts at the trunk. */
export function branches(p) {
  const { id, count } = pieces(p.pos, p.idx);
  const V = Array.from({ length: count }, () => []);
  for (let i = 0; i < id.length; i++) V[id[i]].push(i);
  const list = [];
  V.forEach((v, piece) => {
    const rings = Math.floor(v.length / 5);
    if (rings < 2) return;
    const c = []; const r = [];
    for (let k = 0; k < rings; k++) {
      const m = [0, 0, 0];
      for (let q = 0; q < 5; q++) for (let a = 0; a < 3; a++) m[a] += p.pos[v[k * 5 + q] * 3 + a] / 5;
      let d = 0;
      for (let q = 0; q < 5; q++) d += Math.hypot(p.pos[v[k * 5 + q] * 3] - m[0], p.pos[v[k * 5 + q] * 3 + 1] - m[1], p.pos[v[k * 5 + q] * 3 + 2] - m[2]) / 5;
      c.push(m); r.push(d);
    }
    let len = 0; const s = [0];
    for (let k = 1; k < rings; k++) { len += Math.hypot(c[k][0] - c[k - 1][0], c[k][1] - c[k - 1][1], c[k][2] - c[k - 1][2]); s.push(len); }
    const rise = c[rings - 1][1] - c[0][1];
    list.push({ piece, c, r, s, len, rise, out: Math.hypot(c[0][0], c[0][2]), root: -1 });
  });
  // The stem of a young tree is in the same mesh. It goes up, and it is the tallest thing there.
  const stem = list.reduce((a, b) => (b.rise > (a ? a.rise : 3.5) && Math.hypot(b.c[0][0], b.c[0][2]) < 0.3 ? b : a), null);
  list.forEach((b, i) => { b.stem = b === stem; if (!b.stem && b.out < 0.36) b.root = i; });
  // Everybody else: whoever passes closest to where it starts, and then whoever that one belongs to.
  const owner = list.map((b, i) => {
    if (b.root >= 0 || b.stem) return i;
    let best = 1e9; let who = -1;
    list.forEach((o, j) => { if (j === i || o.stem) return; for (const q of o.c) { const d = Math.hypot(q[0] - b.c[0][0], q[1] - b.c[0][1], q[2] - b.c[0][2]); if (d < best) { best = d; who = j; } } });
    return who;
  });
  list.forEach((b, i) => { let k = i; for (let n = 0; n < 12 && k >= 0 && list[k].root < 0 && owner[k] !== k; n++) k = owner[k]; b.root = k >= 0 && list[k].root >= 0 ? list[k].root : -1; });
  return { list, id, stem };
}
export { srgb };

/** Dead twigs, each as three points: where it leaves the trunk, its middle and its end. */
export function sticks(p) {
  const { id, count } = pieces(p.pos, p.idx);
  const V = Array.from({ length: count }, () => []);
  for (let i = 0; i < id.length; i++) V[id[i]].push([p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]]);
  const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  return V.filter((v) => v.length > 8).map((v) => {
    const from = v.reduce((a, b) => (Math.hypot(b[0], b[2]) < Math.hypot(a[0], a[2]) ? b : a));
    const to = v.reduce((a, b) => (far(b, from) > far(a, from) ? b : a));
    const len = far(from, to);
    const mid = v.filter((q) => Math.abs(far(q, from) / len - 0.5) < 0.16);
    const m = mid.length ? [0, 1, 2].map((c) => mid.reduce((s, q) => s + q[c] / mid.length, 0)) : [0, 1, 2].map((c) => (from[c] + to[c]) / 2);
    return { len, p: [from, m, to] };
  });
}
