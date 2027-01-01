/**
 * tools/trees/crown.mjs - what grows on it.
 *
 * LIGHT. A crown is not a surface, it is a cloud of needles. So the needles are
 * counted into small boxes, and from any place the sky is looked for through
 * them: that gives the dark inside and the light tips. The same boxes say which
 * way the crown thins out fastest, and that is the way a bough faces, for the
 * sun, whatever its single needles do. Cards and far pictures both ask here,
 * which is why a tree does not change its light when one turns into the other.
 *
 * BOUGHS. One real branch with all its twigs is laid out straight along its own
 * wood and photographed from above, from the side and from its tip. Every branch
 * of every tree is then covered with the photograph of one that is like it, bent
 * along the wood that is really there.
 */
import { canvas, draw, shrink } from './draw.mjs';

const CELL = 0.2;

/** Twig triangles counted by area into boxes. `share` is how much of a triangle is needle and not air. */
export function thicket(list, share) {
  const lo = [1e9, 1e9, 1e9]; const hi = [-1e9, -1e9, -1e9];
  for (const p of list) for (let i = 0; i < p.pos.length; i += 3) for (let c = 0; c < 3; c++) { const v = p.pos[i + c]; if (v < lo[c]) lo[c] = v; if (v > hi[c]) hi[c] = v; }
  for (let c = 0; c < 3; c++) { lo[c] -= 1; hi[c] += 1; }
  const n = [0, 1, 2].map((c) => Math.ceil((hi[c] - lo[c]) / CELL));
  let D = new Float32Array(n[0] * n[1] * n[2]);
  for (const p of list) {
    const P = p.pos; const I = p.idx;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3; const b = I[t + 1] * 3; const c = I[t + 2] * 3;
      const ux = P[b] - P[a]; const uy = P[b + 1] - P[a + 1]; const uz = P[b + 2] - P[a + 2]; const vx = P[c] - P[a]; const vy = P[c + 1] - P[a + 1]; const vz = P[c + 2] - P[a + 2];
      const ar = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) * share;
      const x = Math.floor((P[a] - lo[0]) / CELL); const y = Math.floor((P[a + 1] - lo[1]) / CELL); const z = Math.floor((P[a + 2] - lo[2]) / CELL);
      D[(y * n[2] + z) * n[0] + x] += ar / (CELL * CELL * CELL);
    }
  }
  const at = (A, x, y, z) => A[(Math.max(0, Math.min(n[1] - 1, y)) * n[2] + Math.max(0, Math.min(n[2] - 1, z))) * n[0] + Math.max(0, Math.min(n[0] - 1, x))];
  const smear = (A) => {
    for (const [dx, dy, dz] of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) { const B = new Float32Array(A.length); for (let y = 0, i = 0; y < n[1]; y++) for (let z = 0; z < n[2]; z++) for (let x = 0; x < n[0]; x++, i++) B[i] = A[i] * 0.5 + (at(A, x - dx, y - dy, z - dz) + at(A, x + dx, y + dy, z + dz)) * 0.25; A = B; }
    return A;
  };
  const close = D;
  D = smear(D);
  const broad = smear(smear(smear(smear(D))));
  // How much sky each box sees: 42 ways to look, most of them up.
  const ways = [];
  for (let i = 0; i < 42; i++) { const y = 1 - (i + 0.5) / 42 * 1.55; const r = Math.sqrt(1 - y * y); const a = i * 2.399963; ways.push([Math.cos(a) * r, y, Math.sin(a) * r, 0.35 + 0.65 * Math.max(0, y)]); }
  const W = ways.reduce((s, w) => s + w[3], 0);
  const sky = new Float32Array(D.length);
  const step = 0.3 / CELL;
  for (let y = 0, i = 0; y < n[1]; y++) for (let z = 0; z < n[2]; z++) for (let x = 0; x < n[0]; x++, i++) {
    if (broad[i] < 0.02) { sky[i] = 1; continue; }
    let sum = 0;
    for (const w of ways) {
      let tau = 0; let px = x; let py = y; let pz = z;
      for (let k = 0; k < 26; k++) {
        px += w[0] * step; py += w[1] * step; pz += w[2] * step;
        const ix = Math.round(px); const iy = Math.round(py); const iz = Math.round(pz);
        if (ix < 0 || iy < 0 || iz < 0 || ix >= n[0] || iy >= n[1] || iz >= n[2]) break;
        tau += D[(iy * n[2] + iz) * n[0] + ix];
        if (tau > 30) break;
      }
      sum += Math.exp(-tau * 0.5 * 0.3) * w[3];
    }
    sky[i] = sum / W;
  }
  const read = (A, x, y, z) => {
    const fx = (x - lo[0]) / CELL - 0.5; const fy = (y - lo[1]) / CELL - 0.5; const fz = (z - lo[2]) / CELL - 0.5;
    const ix = Math.floor(fx); const iy = Math.floor(fy); const iz = Math.floor(fz);
    const a = fx - ix; const b = fy - iy; const c = fz - iz;
    let s = 0;
    for (let k = 0; k < 8; k++) s += at(A, ix + (k & 1), iy + ((k >> 1) & 1), iz + (k >> 2)) * ((k & 1) ? a : 1 - a) * (((k >> 1) & 1) ? b : 1 - b) * ((k >> 2) ? c : 1 - c);
    return s;
  };
  const broadest = smear(smear(smear(smear(broad))));
  return {
    sky: (x, y, z) => read(sky, x, y, z),
    /** And what is straight above it, close by: the next bough up. That is what makes layers of a crown. */
    over(x, y, z) { let t = 0; for (let k = 1; k <= 4; k++) t += read(close, x, y + 0.08 + k * 0.17, z); return Math.exp(-t * 0.17 * 0.55); },
    /** Which way the crown faces here: where it thins out, and away from the trunk, and a little up. */
    faces(x, y, z, out = [0, 0, 0]) {
      const e = CELL;
      let gx = 0; let gy = 0; let gz = 0;
      for (const [A, k] of [[broad, 1], [broadest, 1.3]]) { gx -= (read(A, x + e, y, z) - read(A, x - e, y, z)) * k; gy -= (read(A, x, y + e, z) - read(A, x, y - e, z)) * k; gz -= (read(A, x, y, z + e) - read(A, x, y, z - e)) * k; }
      const g = Math.hypot(gx, gy, gz) + 0.06;
      const r = Math.hypot(x, z) + 0.25;
      const ox = gx / g + 0.75 * x / r; const oy = gy / g * 0.9 + 0.22; const oz = gz / g + 0.75 * z / r;
      const l = Math.hypot(ox, oy, oz) || 1;
      out[0] = ox / l; out[1] = oy / l; out[2] = oz / l;
      return out;
    },
  };
}

/** The part of a piece that is wanted, with only the points it needs. */
export function part(p, want) {
  const n = p.idx.length / 3;
  const to = new Int32Array(p.pos.length / 3).fill(-1);
  const I = []; let m = 0; const from = [];
  for (let t = 0; t < n; t++) { if (!want(t)) continue; for (let c = 0; c < 3; c++) { const v = p.idx[t * 3 + c]; if (to[v] < 0) { to[v] = m++; from.push(v); } I.push(to[v]); } }
  const pos = new Float32Array(m * 3); const nor = new Float32Array(m * 3); const uv = p.uv ? new Float32Array(m * 2) : null;
  from.forEach((v, i) => { for (let c = 0; c < 3; c++) { pos[i * 3 + c] = p.pos[v * 3 + c]; nor[i * 3 + c] = p.nor[v * 3 + c]; } if (uv) { uv[i * 2] = p.uv[v * 2]; uv[i * 2 + 1] = p.uv[v * 2 + 1]; } });
  return { ...p, pos, nor, uv, idx: new Uint32Array(I) };
}

/** For every twig triangle, the branch that starts at the trunk and carries it. */
export function share(twig, wood) {
  const S = 0.3;
  const grid = new Map();
  const key = (x, y, z) => ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512);
  wood.list.forEach((b) => {
    if (b.root < 0) return;
    for (let k = 0; k < b.c.length; k++) { const q = b.c[k]; const g = key(Math.floor(q[0] / S), Math.floor(q[1] / S), Math.floor(q[2] / S)); if (!grid.has(g)) grid.set(g, []); grid.get(g).push([q[0], q[1], q[2], b.root]); }
  });
  const memo = new Map();
  const near = (x, y, z) => {
    const g = key(Math.round(x * 16), Math.round(y * 16), Math.round(z * 16));
    let r = memo.get(g);
    if (r !== undefined) return r;
    let best = 1e9; r = -1;
    const cx = Math.floor(x / S); const cy = Math.floor(y / S); const cz = Math.floor(z / S);
    for (let R = 1; R <= 3 && r < 0; R++) for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) for (let k = -R; k <= R; k++) { const L = grid.get(key(cx + i, cy + j, cz + k)); if (L) for (const q of L) { const d = (q[0] - x) ** 2 + (q[1] - y) ** 2 + (q[2] - z) ** 2; if (d < best) { best = d; r = q[3]; } } }
    memo.set(g, r);
    return r;
  };
  const n = twig.idx.length / 3;
  const who = new Int16Array(n);
  for (let t = 0; t < n; t++) { const v = twig.idx[t * 3] * 3; who[t] = near(twig.pos[v], twig.pos[v + 1], twig.pos[v + 2]); }
  return who;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** A line to measure along: where it is, which way it runs, and which way its right hand and its top lie. */
export function line(b) {
  const c = b.c;
  const n = c.length;
  const S = b.s;
  const along = [];
  for (let k = 0; k < n; k++) along.push(unit(sub(c[Math.min(n - 1, k + 1)], c[Math.max(0, k - 1)])));
  const at = (s) => {
    if (s <= 0) { const t = along[0]; return { p: [c[0][0] + t[0] * s, c[0][1] + t[1] * s, c[0][2] + t[2] * s], t }; }
    if (s >= b.len) { const t = along[n - 1]; const d = s - b.len; return { p: [c[n - 1][0] + t[0] * d, c[n - 1][1] + t[1] * d, c[n - 1][2] + t[2] * d], t }; }
    let k = 1; while (S[k] < s) k++;
    const f = (s - S[k - 1]) / (S[k] - S[k - 1]);
    return { p: [0, 1, 2].map((i) => c[k - 1][i] + (c[k][i] - c[k - 1][i]) * f), t: unit([0, 1, 2].map((i) => along[k - 1][i] + (along[k][i] - along[k - 1][i]) * f)) };
  };
  // One sideways for the whole branch: where it is going, seen from the trunk, turned a quarter.
  const go = unit([c[n - 1][0] - c[0][0], 0, c[n - 1][2] - c[0][2]]);
  const side = unit(cross(go, [0, 1, 0]));
  const frame = (s) => { const q = at(s); const up = unit(cross(side, q.t)); return { p: q.p, t: q.t, side: unit(cross(q.t, up)), up }; };
  /** Distance along, to the right and above, for any place. */
  const find = (x, y, z) => {
    let best = 1e9; let bs = 0;
    for (let k = 1; k < n; k++) {
      const a = c[k - 1]; const d = sub(c[k], a); const l2 = dot(d, d); const f0 = ((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / l2;
      const f = k === n - 1 ? Math.max(0, f0) : k === 1 ? Math.min(1, f0) : Math.max(0, Math.min(1, f0));
      const e = (a[0] + d[0] * f - x) ** 2 + (a[1] + d[1] * f - y) ** 2 + (a[2] + d[2] * f - z) ** 2;
      if (e < best) { best = e; bs = S[k - 1] + f * (S[k] - S[k - 1]); }
    }
    const q = frame(bs); const r = [x - q.p[0], y - q.p[1], z - q.p[2]];
    return [bs + (bs >= b.len || bs <= 0 ? dot(r, q.t) * 0 : 0), dot(r, q.side), dot(r, q.up)];
  };
  return { at, frame, find, len: b.len };
}

/**
 * One bough, laid out straight and photographed three times.
 * @param {Array<{p:object, img:object, cut:boolean, wood:number, tone:number[]}>} bits its twigs and its wood
 */
export function bough(bits, b, px, k = 4) {
  const L = line(b);
  const laid = bits.map((q) => {
    const P = q.p.pos; const N = q.p.nor; const W = new Float32Array(P.length); const M = new Float32Array(P.length);
    for (let i = 0; i < P.length; i += 3) {
      const r = L.find(P[i], P[i + 1], P[i + 2]); W[i] = r[0]; W[i + 1] = r[1]; W[i + 2] = r[2];
      const f = L.frame(r[0]); const nn = [N[i], N[i + 1], N[i + 2]];
      M[i] = dot(nn, f.t); M[i + 1] = dot(nn, f.side); M[i + 2] = dot(nn, f.up);
    }
    // Inside a bend two places along the wood are equally near, and a needle that lies across the line between
    // them would be pulled out into a stripe. Those few are left out.
    const I = q.p.idx; const whole = new Uint8Array(I.length / 3);
    const far = (A, a, b) => Math.hypot(A[a] - A[b], A[a + 1] - A[b + 1], A[a + 2] - A[b + 2]);
    for (let t = 0; t < whole.length; t++) { const a = I[t * 3] * 3; const b = I[t * 3 + 1] * 3; const c = I[t * 3 + 2] * 3; const was = Math.max(far(P, a, b), far(P, b, c), far(P, c, a)); whole[t] = Math.max(far(W, a, b), far(W, b, c), far(W, c, a)) < was * 1.5 + 0.004 ? 1 : 0; }
    return { ...q, W, M, whole };
  });
  // Where nearly all of it is. A single needle further out is not worth a strip of air.
  const all = [[], [], []];
  for (const q of laid) for (let i = 0; i < q.W.length; i += 3 * (q.wood ? 1 : 7)) for (let c = 0; c < 3; c++) all[c].push(q.W[i + c]);
  const box = all.map((a) => { a.sort((x, y) => x - y); return [a[Math.floor(a.length * 0.002)] - 0.03, a[Math.floor(a.length * 0.998)] + 0.03]; });
  const shot = (M, w, h, from) => {
    const W = Math.ceil(w * px); const H = Math.ceil(h * px);
    const C = canvas(W * k, H * k);
    for (const q of laid) {
      let tris = q.whole;
      if (from !== undefined) { const I = q.p.idx; tris = new Uint8Array(I.length / 3); for (let t = 0; t < tris.length; t++) tris[t] = q.whole[t] && q.W[I[t * 3] * 3] > from ? 1 : 0; }
      draw(C, q.p, M.map((v) => v), { img: q.img, cut: q.cut, uvAt: q.p.uvAt, warp: q.W, warpN: q.M, wood: q.wood, tone: q.tone, tris });
    }
    return shrink(C, k);
  };
  const g = px * k;
  const [s, u, v] = box;
  return {
    len: b.len, box,
    top: shot([g, 0, 0, -s[0] * g, 0, g, 0, -u[0] * g, 0, 0, 1, 0], s[1] - s[0], u[1] - u[0]),
    side: shot([g, 0, 0, -s[0] * g, 0, 0, -g, v[1] * g, 0, 1, 0, 0], s[1] - s[0], v[1] - v[0]),
    tip: shot([0, g, 0, -u[0] * g, 0, 0, -g, v[1] * g, 1, 0, 0, 0], u[1] - u[0], v[1] - v[0], b.len * 0.45),
  };
}
