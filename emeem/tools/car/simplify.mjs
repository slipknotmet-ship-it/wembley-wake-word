import { mesh, at } from './mesh.mjs';

/**
 * Makes a mesh of n triangles out of a dense one, by folding away the vertex
 * that matters least, again and again (quadric error, Garland and Heckbert, with
 * the normals and the baked shade weighed in after Hoppe).
 *
 * A vertex is only ever folded onto a neighbour, never moved: what is left are
 * points of the real surface with the real surface's normals, so a wing made of
 * forty triangles still carries the highlight of one made of forty thousand.
 *
 * `loose` lets go of creases and of pieces standing on their own, for models
 * that are only ever a hand's breadth tall on the screen.
 *
 * `curve` on the answer is how large the error had grown at each count, so that
 * several meshes can be given one budget and lose the same from each.
 */
const NORMAL = 0.045, SHADE = 0.022;       // what a whole unit of error is worth, in metres

export function simplify(M, target, { longest = Infinity, stop = Infinity, loose = false } = {}) {
  const n = M.m.length;
  // ---- who is where: several vertices may share a place
  const place = new Int32Array(n), key = new Map();
  let np = 0;
  for (let i = 0; i < n; i++) {
    const k = at(M, i).map((v) => Math.round(v * 2e5)).join();
    let q = key.get(k);
    if (q === undefined) { q = np++; key.set(k, q); }
    place[i] = q;
  }
  const P = new Float64Array(np * 3);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) P[place[i] * 3 + c] = M.p[i * 3 + c];
  let tri = [];
  for (let i = 0; i < M.tri.length; i += 3) {
    const [a, b, c] = [M.tri[i], M.tri[i + 1], M.tri[i + 2]];
    if (place[a] !== place[b] && place[b] !== place[c] && place[c] !== place[a]) tri.push(a, b, c);
  }
  tri = Int32Array.from(tri);
  const nt = tri.length / 3, alive = new Uint8Array(nt).fill(1);
  const fans = Array.from({ length: np }, () => []);
  for (let t = 0; t < nt; t++) for (let c = 0; c < 3; c++) fans[place[tri[t * 3 + c]]].push(t);

  // ---- quadrics: ten numbers for the shape, and for each of four attributes
  const K = 4, Q = new Float64Array(np * 11), A = new Float64Array(n * (11 + K * 4));
  const attr = (i, k) => (k < 3 ? M.n[i * 3 + k] * NORMAL : M.a[i] * SHADE);
  const plane = (arr, o, a, b, c, d, w) => {
    arr[o] += w * a * a; arr[o + 1] += w * b * b; arr[o + 2] += w * c * c; arr[o + 3] += w * a * b; arr[o + 4] += w * a * c; arr[o + 5] += w * b * c;
    arr[o + 6] += w * a * d; arr[o + 7] += w * b * d; arr[o + 8] += w * c * d; arr[o + 9] += w * d * d;
  };
  const evalQ = (arr, o, x, y, z) => arr[o] * x * x + arr[o + 1] * y * y + arr[o + 2] * z * z + 2 * (arr[o + 3] * x * y + arr[o + 4] * x * z + arr[o + 5] * y * z + arr[o + 6] * x + arr[o + 7] * y + arr[o + 8] * z) + arr[o + 9];
  const V = (i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
  const edges = new Map();
  const ekey = (a, b) => (a < b ? a * 8388608 + b : b * 8388608 + a);
  for (let t = 0; t < nt; t++) {
    const w = [tri[t * 3], tri[t * 3 + 1], tri[t * 3 + 2]], q = w.map((i) => place[i]), [a, b, c] = q.map(V);
    const e1 = b.map((v, k) => v - a[k]), e2 = c.map((v, k) => v - a[k]);
    const N = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], l = Math.hypot(...N);
    if (l < 1e-16) continue;
    const g = N.map((v) => v / l), area = (l / 2) * M.w[w[0]] ** 2, d = -(g[0] * a[0] + g[1] * a[1] + g[2] * a[2]);
    for (const i of q) plane(Q, i * 11, ...g, d, area);
    const d00 = e1[0] ** 2 + e1[1] ** 2 + e1[2] ** 2, d11 = e2[0] ** 2 + e2[1] ** 2 + e2[2] ** 2, d01 = e1[0] * e2[0] + e1[1] * e2[1] + e1[2] * e2[2];
    const den = d00 * d11 - d01 * d01;
    if (den > 1e-20) {
      const G1 = e1.map((v, k) => (d11 * v - d01 * e2[k]) / den), G2 = e1.map((v, k) => (d00 * e2[k] - d01 * v) / den);
      for (let k = 0; k < K; k++) {
        const s0 = attr(w[0], k), s1 = attr(w[1], k) - s0, s2 = attr(w[2], k) - s0;
        const gx = G1[0] * s1 + G2[0] * s2, gy = G1[1] * s1 + G2[1] * s2, gz = G1[2] * s1 + G2[2] * s2, gw = s0 - (a[0] * gx + a[1] * gy + a[2] * gz);
        for (const i of w) {
          const o = i * (11 + K * 4);
          plane(A, o, gx, gy, gz, gw, area);
          const h = o + 11 + k * 4;
          A[h] += area * gx; A[h + 1] += area * gy; A[h + 2] += area * gz; A[h + 3] += area * gw;
        }
      }
    }
    for (const i of w) A[i * (11 + K * 4) + 10] += area;
    for (let k = 0; k < 3; k++) {
      const u = w[k], v = w[(k + 1) % 3], e = ekey(place[u], place[v]);
      let r = edges.get(e);
      if (!r) edges.set(e, (r = []));
      r.push([u, v, g, M.w[w[0]]]);
    }
  }
  // ---- which edges are more than a line between two triangles
  const BORDER = 1, SEAM = 2, BAD = 4;
  const kind = new Map(), rims = new Uint8Array(np), seams = new Uint8Array(np), bad = new Uint8Array(np);
  for (const [e, r] of edges) {
    const a = place[r[0][0]], b = place[r[0][1]];
    let k = 0;
    if (r.length === 1) k = BORDER;
    else if (r.length > 2) k = BAD;
    else {
      const [x, y] = r;
      const same = place[x[0]] === place[y[1]] ? x[0] === y[1] && x[1] === y[0] : false;
      if (!same) k = SEAM;
      if (place[x[0]] !== place[y[1]]) k = BAD;
    }
    if (!k) continue;
    kind.set(e, k);
    if (k === BORDER) { rims[a]++; rims[b]++; } else if (k === SEAM) { seams[a]++; seams[b]++; } else { bad[a] = bad[b] = 1; }
    // A wall standing on the edge keeps it from wandering.
    const A0 = V(a), B0 = V(b), d = B0.map((v, c) => v - A0[c]), L = Math.hypot(...d) || 1;
    for (const [, , g, w] of r) {
      const m = [d[1] * g[2] - d[2] * g[1], d[2] * g[0] - d[0] * g[2], d[0] * g[1] - d[1] * g[0]], ml = Math.hypot(...m) || 1;
      const q = m.map((v) => v / ml), dd = -(q[0] * A0[0] + q[1] * A0[1] + q[2] * A0[2]);
      const ww = L * L * (k === BORDER ? 6 : 1.5) * w * w;
      plane(Q, a * 11, ...q, dd, ww); plane(Q, b * 11, ...q, dd, ww);
    }
  }
  edges.clear();
  const free = (p) => loose || !bad[p] && ((rims[p] === 0 && seams[p] === 0) || (rims[p] === 2 && seams[p] === 0) || (rims[p] === 0 && seams[p] === 2));

  // ---- the price of folding place a onto place b
  const wedgesOf = (p) => { const s = new Set(); for (const t of fans[p]) for (let c = 0; c < 3; c++) if (place[tri[t * 3 + c]] === p) s.add(tri[t * 3 + c]); return s; };
  const S = 11 + K * 4;
  const map = new Map();
  /** Which vertex at b each vertex at a becomes, or false if one has nowhere to go. */
  function pairs(a, b) {
    map.clear();
    for (const t of fans[a]) {
      let u = -1, v = -1;
      for (let c = 0; c < 3; c++) { const i = tri[t * 3 + c]; if (place[i] === a) u = i; else if (place[i] === b) v = i; }
      if (v >= 0) map.set(u, v);
    }
    if (!map.size) return false;
    for (const w of wedgesOf(a)) if (!map.has(w)) {
      if (!loose) return false;
      // Nothing of its own over there: the one that faces most nearly the same way.
      let best = -9, to = -1;
      for (const v of wedgesOf(b)) { const d = M.n[w * 3] * M.n[v * 3] + M.n[w * 3 + 1] * M.n[v * 3 + 1] + M.n[w * 3 + 2] * M.n[v * 3 + 2] + (M.m[w] === M.m[v] ? 1 : 0); if (d > best) { best = d; to = v; } }
      map.set(w, to);
    }
    return true;
  }
  function price(a, b) {
    if (!free(a)) return Infinity;
    if (!loose && (rims[a] || seams[a])) { const k = kind.get(ekey(a, b)); if (k !== (rims[a] ? BORDER : SEAM)) return Infinity; }
    if (!pairs(a, b)) return Infinity;
    const x = P[b * 3], y = P[b * 3 + 1], z = P[b * 3 + 2];
    let e = Math.max(0, evalQ(Q, a * 11, x, y, z)) ;
    for (const [u, v] of map) {
      const o = u * S;
      let r = evalQ(A, o, x, y, z);
      for (let k = 0; k < K; k++) { const s = attr(v, k), h = o + 11 + k * 4; r += s * s * A[o + 10] - 2 * s * (A[h] * x + A[h + 1] * y + A[h + 2] * z + A[h + 3]); }
      e += Math.max(0, r);
      if (M.m[u] !== M.m[v]) e += 0.0025 * A[o + 10];       // and not into another colour for nothing
    }
    return e;
  }
  /** Would it turn a triangle over, or leave one longer than is allowed? */
  function spoils(a, b) {
    const pb = V(b), ring = new Set();
    for (const t of fans[b]) for (let c = 0; c < 3; c++) ring.add(place[tri[t * 3 + c]]);
    let shared = 0;
    const seen = new Set();
    for (const t of fans[a]) {
      const w = [0, 1, 2].map((c) => tri[t * 3 + c]), q = w.map((i) => place[i]);
      for (const p of q) if (p !== a && p !== b && !seen.has(p)) { seen.add(p); if (ring.has(p)) shared++; }
      if (q.includes(b)) continue;
      const o = q.map(V), m = q.map((p) => (p === a ? pb : V(p)));
      const nn = (T) => { const e1 = T[1].map((v, k) => v - T[0][k]), e2 = T[2].map((v, k) => v - T[0][k]); return [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; };
      const n0 = nn(o), n1 = nn(m), l0 = Math.hypot(...n0), l1 = Math.hypot(...n1);
      if (l1 < 1e-14) return true;
      if (n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2] < (loose ? 0.05 : 0.25) * l0 * l1) return true;
      for (let k = 0; k < 3; k++) {
        // Its face must still agree with the light that will fall on it.
        const i = q[k] === a ? map.get(w[k]) : w[k];
        if ((M.n[i * 3] * n1[0] + M.n[i * 3 + 1] * n1[1] + M.n[i * 3 + 2] * n1[2]) < (loose ? -0.35 : 0.15) * l1) return true;
      }
      if (longest < Infinity) for (let k = 0; k < 3; k++) { const d = Math.hypot(...m[k].map((v, c) => v - m[(k + 1) % 3][c])); if (d > longest && (q[k] === a || q[(k + 1) % 3] === a)) return true; }
    }
    return !loose && shared > (rims[a] ? 1 : 2);
  }

  // ---- a heap of folds, cheapest first
  const stamp = new Uint32Array(np);
  const H = [];
  const push = (x) => { let i = H.length; H.push(x); while (i > 0) { const p = (i - 1) >> 1; if (H[p][0] <= x[0]) break; H[i] = H[p]; i = p; } H[i] = x; };
  const pop = () => { const top = H[0], x = H.pop(); if (H.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= H.length) break; if (c + 1 < H.length && H[c + 1][0] < H[c][0]) c++; if (H[c][0] >= x[0]) break; H[i] = H[c]; i = c; } H[i] = x; } return top; };
  const offer = (a) => {
    if (!free(a)) return;
    const near = new Set();
    for (const t of fans[a]) for (let c = 0; c < 3; c++) { const q = place[tri[t * 3 + c]]; if (q !== a) near.add(q); }
    let best = Infinity, to = -1;
    for (const b of near) { const e = price(a, b); if (e < best && !(pairs(a, b), spoils(a, b))) { best = e; to = b; } }
    if (to >= 0) push([best, a, to, stamp[a]]);
  };
  for (let p = 0; p < np; p++) offer(p);
  let count = nt, worst = 0;
  const curve = [[nt, 0]];
  while (count > target && H.length) {
    const [e, a, b, s] = pop();
    if (s !== stamp[a] || fans[a].length === 0) continue;
    if (e > stop) break;
    if (!pairs(a, b) || spoils(a, b)) { stamp[a]++; offer(a); continue; }
    worst = Math.max(worst, e);
    for (let k = 0; k < 11; k++) Q[b * 11 + k] += Q[a * 11 + k];
    for (const [u, v] of map) for (let k = 0; k < S; k++) A[v * S + k] += A[u * S + k];
    const touched = new Set();
    const was = [];
    for (const t of fans[a]) {
      const q = [0, 1, 2].map((c) => place[tri[t * 3 + c]]);
      for (const p of q) if (p !== a) touched.add(p);
      if (q.includes(b)) { alive[t] = 0; count--; was.push(t); } else { for (let c = 0; c < 3; c++) { const i = tri[t * 3 + c]; if (place[i] === a) tri[t * 3 + c] = map.get(i); } fans[b].push(t); }
    }
    // Borders and seams that ran to a now run to b.
    for (const p of touched) {
      const k = kind.get(ekey(a, p));
      if (!k) continue;
      kind.delete(ekey(a, p));
      if (p === b) continue;
      const k2 = kind.get(ekey(b, p));
      if (k2 === undefined) kind.set(ekey(b, p), k); else { kind.set(ekey(b, p), BAD); bad[b] = bad[p] = 1; }
    }
    fans[a] = [];
    for (const p of touched) fans[p] = fans[p].filter((t) => alive[t]);
    for (const p of touched) { stamp[p]++; offer(p); }
    if (count < curve[curve.length - 1][0] - 1) curve.push([count, worst]);
  }
  // ---- what is left
  const o = mesh(), to = new Map();
  for (let t = 0; t < nt; t++) if (alive[t]) for (let c = 0; c < 3; c++) {
    const i = tri[t * 3 + c];
    let q = to.get(i);
    if (q === undefined) {
      q = o.m.length; to.set(i, q);
      for (let k = 0; k < 3; k++) { o.p.push(M.p[i * 3 + k]); o.n.push(M.n[i * 3 + k]); }
      o.m.push(M.m[i]); o.a.push(M.a[i]); o.w.push(M.w[i]);
    }
    o.tri.push(q);
  }
  o.worst = worst; o.curve = curve;
  return o;
}
