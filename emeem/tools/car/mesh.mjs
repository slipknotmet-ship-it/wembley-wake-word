/**
 * The workbench the car is made on: dense meshes with exact normals, a cutter, a
 * ray caster for the shade that collects in corners, and a simplifier that makes
 * the light models out of the heavy one. Node only; nothing here ships.
 *
 * A mesh is { p, n, m, a, w, tri }: position, normal, surface number (see
 * PALETTE in parts.mjs), shade 0..1, and how much a mistake in it matters, per
 * vertex. Two vertices in the same place with different normals are an edge, and
 * every tool here keeps it one.
 */

export const mesh = () => ({ p: [], n: [], m: [], a: [], w: [], tri: [] });

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const TAU = Math.PI * 2;

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
export const vec = { cross, unit, sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add: (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] };

/* ------------------------------------------------------------------ making */

export function vertex(M, p, n, m = 0, w = 1) {
  M.p.push(p[0], p[1], p[2]); M.n.push(n[0], n[1], n[2]); M.m.push(m); M.a.push(1); M.w.push(w);
  return M.m.length - 1;
}

/**
 * A sheet fn(u, v) -> [x, y, z], u and v 0..1, with normals from its own slope
 * and not from its triangles. `out` is a point or a function saying which way is
 * outside; without it the winding of u x v decides.
 */
export function sheet(fn, nu, nv, { m = 0, w = 1, closeU = false, closeV = false, flip = false, su, sv, eps = 1e-4 } = {}) {
  const M = mesh();
  const U = [], V = [];
  for (let i = 0; i <= nu; i++) U.push(su ? su(i / nu) : i / nu);
  for (let j = 0; j <= nv; j++) V.push(sv ? sv(j / nv) : j / nv);
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const u = U[i], v = V[j];
    const wrap = (x, c) => (c ? x - Math.floor(x) : clamp(x, 0, 1));
    const at = (du, dv) => fn(wrap(u + du, closeU), wrap(v + dv, closeV));
    const q = fn(u, v);
    let n = null;
    // At a pole one direction has no length: look a little further along.
    for (const e of [eps, eps * 30, eps * 300]) {
      const du = vec.sub(at(e, 0), at(-e, 0)), dv = vec.sub(at(0, e), at(0, -e));
      n = cross(du, dv);
      const l = Math.hypot(...n);
      if (l > 1e-16 * (e / eps) ** 2 && l > 1e-5 * Math.hypot(...du) * Math.hypot(...dv) && Math.hypot(...du) > 1e-9 && Math.hypot(...dv) > 1e-9) break;
      const u2 = clamp(u, e * 3, 1 - e * 3), v2 = clamp(v, e * 3, 1 - e * 3);
      const d2 = vec.sub(fn(u2 + e, v2), fn(u2 - e, v2)), e2 = vec.sub(fn(u2, v2 + e), fn(u2, v2 - e));
      n = cross(d2, e2);
      if (Math.hypot(...n) > 1e-14) break;
    }
    n = unit(n);
    if (flip) n = [-n[0], -n[1], -n[2]];
    vertex(M, q, n, typeof m === 'function' ? m(u, v, q) : m, w);
  }
  const row = nv + 1;
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const a = i * row + j, b = a + 1, c = a + row, d = c + 1;
    if (flip) M.tri.push(a, b, c, b, d, c); else M.tri.push(a, c, b, b, c, d);
  }
  return tidy(M);
}

/** Drops triangles with no area. */
export function tidy(M) {
  const t = [];
  for (let i = 0; i < M.tri.length; i += 3) {
    const [a, b, c] = [M.tri[i], M.tri[i + 1], M.tri[i + 2]];
    const A = at(M, a), B = at(M, b), C = at(M, c);
    if (Math.hypot(...cross(vec.sub(B, A), vec.sub(C, A))) > 1e-12) t.push(a, b, c);
  }
  M.tri = t;
  return M;
}
/** Winds every triangle the way its own normals face. */
export function settle(M) {
  for (let i = 0; i < M.tri.length; i += 3) {
    const [a, b, c] = [M.tri[i], M.tri[i + 1], M.tri[i + 2]];
    const A = at(M, a), g = cross(vec.sub(at(M, b), A), vec.sub(at(M, c), A));
    const n = vec.add(vec.add(nat(M, a), nat(M, b)), nat(M, c));
    if (vec.dot(g, n) < 0) { M.tri[i + 1] = c; M.tri[i + 2] = b; }
  }
  return M;
}
export const at = (M, i) => [M.p[i * 3], M.p[i * 3 + 1], M.p[i * 3 + 2]];
export const nat = (M, i) => [M.n[i * 3], M.n[i * 3 + 1], M.n[i * 3 + 2]];

/** A turned shape about +Y from [r, y] points; a repeated point is a hard edge. */
export function lathe(points, seg, { m = 0, w = 1, from = 0, to = TAU } = {}) {
  const runs = [[points[0]]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9) runs.push([b]); else runs[runs.length - 1].push(b);
  }
  const M = mesh();
  for (const r of runs) {
    if (r.length < 2) continue;
    const N = r.map((_, i) => {
      const a = r[Math.max(0, i - 1)], b = r[Math.min(r.length - 1, i + 1)];
      return unit([b[1] - a[1], -(b[0] - a[0]), 0]);
    });
    const base = M.m.length;
    for (let s = 0; s <= seg; s++) {
      const t = from + (to - from) * (s / seg), c = Math.cos(t), d = Math.sin(t);
      r.forEach((q, i) => vertex(M, [q[0] * c, q[1], q[0] * d], [N[i][0] * c, N[i][1], N[i][0] * d], typeof m === 'function' ? m(q[0], q[1]) : q[2] ?? m, w));
    }
    for (let s = 0; s < seg; s++) for (let i = 0; i < r.length - 1; i++) {
      const a = base + s * r.length + i, b = a + 1, c = a + r.length, d = c + 1;
      M.tri.push(a, b, c, b, d, c);
    }
  }
  return settle(tidy(M));
}

/** A rod along points, `r` a number or a function of 0..1, `flat` squashing it along its own up. */
export function rod(pts, r, seg = 10, { m = 0, w = 1, closed = false, caps = true, up = [0, 1, 0], flat = 1, per = 1 } = {}) {
  const P = per > 1 ? curve(pts, (pts.length - 1) * per, closed) : pts;
  const N = P.length, M = mesh();
  let last = null;
  const frames = P.map((p, i) => {
    const a = P[closed ? (i - 1 + N) % N : Math.max(0, i - 1)], b = P[closed ? (i + 1) % N : Math.min(N - 1, i + 1)];
    const t = unit(vec.sub(b, a));
    let s = last || (Math.abs(vec.dot(t, unit(up))) > 0.97 ? [1, 0, 0] : up);
    s = unit(vec.add(s, t, -vec.dot(s, t)));
    last = s;
    return { p, t, s, b: cross(t, s) };
  });
  const rows = closed ? N + 1 : N;
  for (let i = 0; i < rows; i++) {
    const f = frames[i % N], R = typeof r === 'function' ? r(i / (rows - 1)) : r;
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * TAU, c = Math.cos(a), d = Math.sin(a);
      const q = [0, 1, 2].map((j) => f.p[j] + f.s[j] * c * R * flat + f.b[j] * d * R);
      vertex(M, q, unit([0, 1, 2].map((j) => f.s[j] * c / flat + f.b[j] * d)), m, w);
    }
  }
  for (let i = 0; i < rows - 1; i++) for (let k = 0; k < seg; k++) {
    const a = i * (seg + 1) + k, b = a + 1, c = a + seg + 1, d = c + 1;
    M.tri.push(a, b, c, b, d, c);
  }
  if (caps && !closed) {
    for (const [i, s] of [[0, -1], [N - 1, 1]]) {
      const f = frames[i], n = [f.t[0] * s, f.t[1] * s, f.t[2] * s];
      const mid = vertex(M, f.p, n, m, w);
      const ring = [];
      for (let k = 0; k <= seg; k++) ring.push(vertex(M, at(M, i * (seg + 1) + k), n, m, w));
      for (let k = 0; k < seg; k++) if (s > 0) M.tri.push(mid, ring[k], ring[k + 1]); else M.tri.push(mid, ring[k + 1], ring[k]);
    }
  }
  return tidy(M);
}

/** A box with its edges rounded off, `seg` facets round each. */
export function block(w, h, d, r, { m = 0, seg = 3, weight = 1, div = 1 } = {}) {
  const M = mesh();
  const X = w / 2, Y = h / 2, Z = d / 2;
  r = Math.min(r, X, Y, Z) * 0.999;
  // Each face is a grid whose outer lines are bent round the corner.
  const line = (H) => {
    const o = [];
    for (let i = 0; i <= seg; i++) o.push([-H + r, -(1 - i / seg) * (Math.PI / 4)]);
    for (let i = 1; i < div; i++) o.push([(-H + r) + (2 * (H - r) * i) / div, 0]);
    for (let i = 0; i <= seg; i++) o.push([H - r, (i / seg) * (Math.PI / 4)]);
    return o;
  };
  const faces = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
  ];
  const H = [X, Y, Z];
  const half = (v) => Math.abs(v[0]) * H[0] + Math.abs(v[1]) * H[1] + Math.abs(v[2]) * H[2];
  for (const [n, a, b] of faces) {
    const A = line(half(a)), B = line(half(b)), base = M.m.length;
    for (const [pa, ta] of A) for (const [pb, tb] of B) {
      const dir = unit([0, 1, 2].map((k) => n[k] + a[k] * Math.tan(ta) + b[k] * Math.tan(tb)));
      const core = [0, 1, 2].map((k) => n[k] * (half(n) - r) + a[k] * pa + b[k] * pb);
      vertex(M, [0, 1, 2].map((k) => core[k] + dir[k] * r), dir, m, weight);
    }
    const row = B.length;
    for (let i = 0; i < A.length - 1; i++) for (let j = 0; j < row - 1; j++) {
      const p = base + i * row + j, q = p + 1, s = p + row, t = s + 1;
      M.tri.push(p, s, q, q, s, t);
    }
  }
  return tidy(M);
}

/** A flat shape: fan over a closed outline in the xy plane, facing +z. */
export function plate(pts, { m = 0, w = 1 } = {}) {
  const M = mesh();
  let cx = 0, cy = 0;
  for (const p of pts) { cx += p[0] / pts.length; cy += p[1] / pts.length; }
  const c = vertex(M, [cx, cy, 0], [0, 0, 1], m, w);
  const ring = pts.map((p) => vertex(M, [p[0], p[1], 0], [0, 0, 1], m, w));
  for (let i = 0; i < ring.length; i++) M.tri.push(c, ring[i], ring[(i + 1) % ring.length]);
  return M;
}

/* ------------------------------------------------------------------ moving */

export function join(...list) {
  const M = mesh();
  for (const q of list.flat(Infinity)) {
    if (!q) continue;
    const base = M.m.length;
    for (const k of ['p', 'n', 'm', 'a', 'w']) for (let i = 0; i < q[k].length; i++) M[k].push(q[k][i]);
    for (let i = 0; i < q.tri.length; i++) M.tri.push(q.tri[i] + base);
  }
  return M;
}

/** Turns about x, then y, then z, then moves. Only ever turns and moves. */
export function place(M, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const turn = (v) => {
    let [a, b, c] = v;
    let s = Math.sin(rx), k = Math.cos(rx); [b, c] = [b * k - c * s, b * s + c * k];
    s = Math.sin(ry); k = Math.cos(ry); [a, c] = [a * k + c * s, -a * s + c * k];
    s = Math.sin(rz); k = Math.cos(rz); [a, b] = [a * k - b * s, a * s + b * k];
    return [a, b, c];
  };
  for (let i = 0; i < M.m.length; i++) {
    const p = turn(at(M, i)), n = turn(nat(M, i));
    M.p[i * 3] = p[0] + x; M.p[i * 3 + 1] = p[1] + y; M.p[i * 3 + 2] = p[2] + z;
    M.n[i * 3] = n[0]; M.n[i * 3 + 1] = n[1]; M.n[i * 3 + 2] = n[2];
  }
  return M;
}
/** Bends a mesh by fn(p) -> p, carrying its normals along. */
export function bend(M, fn, e = 1e-4) {
  for (let i = 0; i < M.m.length; i++) {
    const p = at(M, i), n = nat(M, i);
    const a = unit(Math.abs(n[1]) < 0.9 ? cross(n, [0, 1, 0]) : cross(n, [1, 0, 0])), b = cross(n, a);
    const q = fn(p), qa = vec.sub(fn(vec.add(p, a, e)), fn(vec.add(p, a, -e))), qb = vec.sub(fn(vec.add(p, b, e)), fn(vec.add(p, b, -e)));
    const r = unit(cross(qa, qb));
    M.p[i * 3] = q[0]; M.p[i * 3 + 1] = q[1]; M.p[i * 3 + 2] = q[2];
    M.n[i * 3] = r[0]; M.n[i * 3 + 1] = r[1]; M.n[i * 3 + 2] = r[2];
  }
  return M;
}
export function mirror(M) {
  const o = join(M);
  for (let i = 0; i < o.m.length; i++) { o.p[i * 3] *= -1; o.n[i * 3] *= -1; }
  for (let i = 0; i < o.tri.length; i += 3) { const t = o.tri[i + 1]; o.tri[i + 1] = o.tri[i + 2]; o.tri[i + 2] = t; }
  return o;
}
export function flip(M) {
  for (let i = 0; i < M.n.length; i++) M.n[i] *= -1;
  for (let i = 0; i < M.tri.length; i += 3) { const t = M.tri[i + 1]; M.tri[i + 1] = M.tri[i + 2]; M.tri[i + 2] = t; }
  return M;
}

/* ----------------------------------------------------------------- cutting */

/**
 * Keeps the part of a mesh where f(x, y, z) >= 0, cutting the triangles on the
 * line. Returns the cut edges too, each as the pair of its vertex numbers, so a
 * lip can be folded along them.
 */
export function cut(M, f) {
  const o = mesh(), map = new Map(), split = new Map(), edge = [];
  const F = [];
  for (let i = 0; i < M.m.length; i++) { const v = f(M.p[i * 3], M.p[i * 3 + 1], M.p[i * 3 + 2]); F.push(Math.abs(v) < 1e-9 ? 1e-9 : v); }
  const keep = (i) => { let k = map.get(i); if (k === undefined) { k = vertex(o, at(M, i), nat(M, i), M.m[i], M.w[i]); map.set(i, k); } return k; };
  const mid = (i, j) => {
    const key = i < j ? i * 4194304 + j : j * 4194304 + i;
    let k = split.get(key);
    if (k === undefined) {
      const A = at(M, i), B = at(M, j);
      // The line is curved and the edge is not: step back onto it.
      let lo = 0, hi = 1;
      for (let s = 0; s < 18; s++) { const t = (lo + hi) / 2, q = [0, 1, 2].map((c) => lerp(A[c], B[c], t)); if (f(...q) * F[i] > 0) lo = t; else hi = t; }
      const t = (lo + hi) / 2, na = nat(M, i), nb = nat(M, j);
      k = vertex(o, [0, 1, 2].map((c) => lerp(A[c], B[c], t)), unit([0, 1, 2].map((c) => lerp(na[c], nb[c], t))), M.m[i], M.w[i]);
      split.set(key, k);
    }
    return k;
  };
  for (let t = 0; t < M.tri.length; t += 3) {
    const T = [M.tri[t], M.tri[t + 1], M.tri[t + 2]], s = T.map((i) => F[i] > 0);
    const n = s.filter(Boolean).length;
    if (n === 0) continue;
    if (n === 3) { o.tri.push(...T.map(keep)); continue; }
    const k = n === 1 ? s.indexOf(true) : s.indexOf(false);
    const a = T[k], b = T[(k + 1) % 3], c = T[(k + 2) % 3];
    const ab = mid(a, b), ca = mid(c, a);
    if (n === 1) { o.tri.push(keep(a), ab, ca); edge.push([ab, ca]); } else { o.tri.push(ab, keep(b), keep(c), ab, keep(c), ca); edge.push([ca, ab]); }
  }
  tidy(o);
  o.edge = edge;
  return o;
}

/** Strings loose edges into lines of positions. */
export function chains(M, edges) {
  const key = (i) => at(M, i).map((v) => Math.round(v * 1e6)).join();
  const next = new Map(), pos = new Map(), into = new Map();
  for (const [a, b] of edges) { const A = key(a), B = key(b); if (A === B) continue; next.set(A, B); into.set(B, A); pos.set(A, a); pos.set(B, b); }
  const out = [], used = new Set();
  const walk = (s) => { const c = [pos.get(s)]; used.add(s); let k = next.get(s); while (k !== undefined && !used.has(k)) { used.add(k); c.push(pos.get(k)); k = next.get(k); } return { c, loop: k === s }; };
  for (const s of next.keys()) if (!into.has(s) && !used.has(s)) out.push(walk(s));
  for (const s of next.keys()) if (!used.has(s)) out.push(walk(s));
  return out;
}

/* ------------------------------------------------------------------ curves */

/** A smooth line through points (centripetal), sampled `n` times. */
export function curve(pts, n, closed = false) {
  const P = pts, L = P.length, out = [];
  const g = (i) => (closed ? P[((i % L) + L) % L] : i < 0 ? P[0].map((v, k) => 2 * v - P[1][k]) : i >= L ? P[L - 1].map((v, k) => 2 * v - P[L - 2][k]) : P[i]);
  const segs = closed ? L : L - 1;
  const count = closed ? n : n + 1;
  for (let s = 0; s < count; s++) {
    const x = (s / n) * segs, i = Math.min(segs - 1, Math.floor(x)), t = x - i;
    const [a, b, c, d] = [g(i - 1), g(i), g(i + 1), g(i + 2)];
    const dt = (p, q) => Math.max(1e-6, Math.sqrt(Math.hypot(...p.map((v, k) => v - q[k]))));
    const t0 = dt(a, b), t1 = dt(b, c), t2 = dt(c, d);
    out.push(b.map((_, k) => {
      let m1 = (b[k] - a[k]) / t0 - (c[k] - a[k]) / (t0 + t1) + (c[k] - b[k]) / t1;
      let m2 = (c[k] - b[k]) / t1 - (d[k] - b[k]) / (t1 + t2) + (d[k] - c[k]) / t2;
      m1 *= t1; m2 *= t1;
      const u = t * t, v = u * t;
      return (2 * v - 3 * u + 1) * b[k] + (v - 2 * u + t) * m1 + (3 * u - 2 * v) * c[k] + (v - u) * m2;
    }));
  }
  return out;
}

/**
 * The fairest line near some points: as close to them as it can be while its
 * curvature changes as slowly as possible (order 3) or is as small as possible
 * (order 2, which never overshoots a tight bend). Waves shorter than `wave`
 * metres go.
 * Returns a function from values at the knots to n values evenly spaced.
 */
export function fairing(knots, n, wave, { order = 3, weight = () => 1 } = {}) {
  const a = knots[0], h = (knots[knots.length - 1] - a) / (n - 1);
  const A = Array.from({ length: n }, () => new Float64Array(n));
  const B = knots.map((t) => { const x = clamp((t - a) / h, 0, n - 1 - 1e-9), i = Math.floor(x); return [i, 1 - (x - i), x - i]; });
  knots.forEach((_, q) => { const [i, u, v] = B[q], g = weight(q); A[i][i] += g * u * u; A[i][i + 1] += g * u * v; A[i + 1][i] += g * u * v; A[i + 1][i + 1] += g * v * v; });
  const rho = knots.length / (knots[knots.length - 1] - a);
  const lam = (rho / (TAU / wave) ** (2 * order)) * h / h ** (2 * order);
  const d = order === 3 ? [-1, 3, -3, 1] : [1, -2, 1];
  for (let i = 0; i < n - order; i++) for (let r = 0; r <= order; r++) for (let c = 0; c <= order; c++) A[i + r][i + c] += lam * d[r] * d[c];
  // Cholesky, keeping to the band.
  const W = 4;
  for (let j = 0; j < n; j++) {
    for (let k = Math.max(0, j - W); k < j; k++) A[j][j] -= A[j][k] * A[j][k];
    A[j][j] = Math.sqrt(A[j][j]);
    for (let i = j + 1; i < Math.min(n, j + W + 1); i++) {
      let s = A[i][j];
      for (let k = Math.max(0, i - W); k < j; k++) s -= A[i][k] * A[j][k];
      A[i][j] = s / A[j][j];
    }
  }
  return (y) => {
    const x = new Float64Array(n);
    y.forEach((v, q) => { const [i, u, t] = B[q], g = weight(q); x[i] += g * u * v; x[i + 1] += g * t * v; });
    for (let i = 0; i < n; i++) { for (let k = Math.max(0, i - W); k < i; k++) x[i] -= A[i][k] * x[k]; x[i] /= A[i][i]; }
    for (let i = n - 1; i >= 0; i--) { for (let k = i + 1; k < Math.min(n, i + W + 1); k++) x[i] -= A[k][i] * x[k]; x[i] /= A[i][i]; }
    return x;
  };
}
