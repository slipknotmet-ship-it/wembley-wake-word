import { TAU } from './mesh.mjs';

/**
 * How much of the sky each vertex can see: rays over its half of the sky against
 * the whole car standing on the road. Cosine weighted, and forgiving of
 * anything closer than the thickness of a seal.
 */
export function build(tris) {
  const n = tris.length / 9, order = new Int32Array(n), C = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { order[i] = i; for (let c = 0; c < 3; c++) C[i * 3 + c] = (tris[i * 9 + c] + tris[i * 9 + 3 + c] + tris[i * 9 + 6 + c]) / 3; }
  const box = [], kid = [];
  const make = (a, b) => {
    const id = kid.length / 2, B = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    for (let i = a; i < b; i++) for (let k = 0; k < 9; k++) { const v = tris[order[i] * 9 + k], c = k % 3; if (v < B[c]) B[c] = v; if (v > B[c + 3]) B[c + 3] = v; }
    box.push(...B); kid.push(0, 0);
    if (b - a <= 4) { kid[id * 2] = -1 - a; kid[id * 2 + 1] = b - a; return id; }
    let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = a; i < b; i++) for (let c = 0; c < 3; c++) { const v = C[order[i] * 3 + c]; lo[c] = Math.min(lo[c], v); hi[c] = Math.max(hi[c], v); }
    const d = hi.map((v, c) => v - lo[c]), ax = d[0] > d[1] && d[0] > d[2] ? 0 : d[1] > d[2] ? 1 : 2;
    const sub = order.subarray(a, b).slice().sort((x, y) => C[x * 3 + ax] - C[y * 3 + ax]);
    order.set(sub, a);
    const m = (a + b) >> 1;
    const l = make(a, m), r = make(m, b);
    kid[id * 2] = l; kid[id * 2 + 1] = r;
    return id;
  };
  make(0, n);
  return { tris, order, box: Float32Array.from(box), kid: Int32Array.from(kid), stack: new Int32Array(128) };
}
/** Distance to the first thing along a ray, or `far`. */
export function cast(T, ox, oy, oz, dx, dy, dz, near, far) {
  const { tris, order, box, kid, stack } = T;
  const ix = 1 / (dx || 1e-12), iy = 1 / (dy || 1e-12), iz = 1 / (dz || 1e-12);
  let top = 0, best = far;
  stack[top++] = 0;
  while (top) {
    const id = stack[--top], b = id * 6;
    let t0 = (box[b] - ox) * ix, t1 = (box[b + 3] - ox) * ix, lo = Math.min(t0, t1), hi = Math.max(t0, t1);
    t0 = (box[b + 1] - oy) * iy; t1 = (box[b + 4] - oy) * iy; lo = Math.max(lo, Math.min(t0, t1)); hi = Math.min(hi, Math.max(t0, t1));
    t0 = (box[b + 2] - oz) * iz; t1 = (box[b + 5] - oz) * iz; lo = Math.max(lo, Math.min(t0, t1)); hi = Math.min(hi, Math.max(t0, t1));
    if (hi < Math.max(lo, 0) || lo > best) continue;
    const k = kid[id * 2];
    if (k >= 0) { stack[top++] = k; stack[top++] = kid[id * 2 + 1]; continue; }
    for (let i = -1 - k, e = i + kid[id * 2 + 1]; i < e; i++) {
      const o = order[i] * 9;
      const ax = tris[o], ay = tris[o + 1], az = tris[o + 2];
      const e1x = tris[o + 3] - ax, e1y = tris[o + 4] - ay, e1z = tris[o + 5] - az, e2x = tris[o + 6] - ax, e2y = tris[o + 7] - ay, e2z = tris[o + 8] - az;
      const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz;
      if (det > -1e-12 && det < 1e-12) continue;
      const inv = 1 / det, tx = ox - ax, ty = oy - ay, tz = oz - az, u = (tx * px + ty * py + tz * pz) * inv;
      if (u < 0 || u > 1) continue;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, v = (dx * qx + dy * qy + dz * qz) * inv;
      if (v < 0 || u + v > 1) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (t > near && t < best) best = t;
    }
  }
  return best;
}

const RAYS = 48;
const dirs = [];
for (let i = 0; i < RAYS; i++) { const r = Math.sqrt((i + 0.5) / RAYS), a = i * 2.399963; dirs.push([Math.cos(a) * r, Math.sin(a) * r, Math.sqrt(1 - r * r)]); }

/** Writes M.a. `reach` is how far off a thing can be and still keep the sky away,
 * `near` how close one is overlooked: paint has few points, and a seal a
 * centimetre away would throw its shade over half a wing. */
export function shade(M, T, { reach = 1.6, ground = true, near = 0.0008 } = {}) {
  for (let i = 0; i < M.m.length; i++) {
    const [nx, ny, nz] = [M.n[i * 3], M.n[i * 3 + 1], M.n[i * 3 + 2]];
    const s = nz < 0 ? -1 : 1, a = -1 / (s + nz), b = nx * ny * a;
    const t = [1 + s * nx * nx * a, s * b, -s * nx], u = [b, s + ny * ny * a, -ny];
    const o = [0, 1, 2].map((c) => M.p[i * 3 + c] + M.n[i * 3 + c] * 0.0012);
    // Each vertex turns its fan of rays, or the same gaps would show everywhere.
    const turn = (((i * 7919) % 1000) / 1000) * TAU * 0 + 0.3, ct = Math.cos(turn), st = Math.sin(turn);
    let open = 0;
    for (const [p, q, r] of dirs) {
      const x = p * ct - q * st, y = p * st + q * ct;
      const d = [0, 1, 2].map((c) => t[c] * x + u[c] * y + [nx, ny, nz][c] * r);
      let far = reach, floor = 1;
      if (ground && d[1] < -1e-3) { const g = -o[1] / d[1]; if (g < far) { far = g; floor = 0.34 + 0.5 * Math.min(1, g / 1.6); } else floor = 0.8; }
      const h = cast(T, ...o, ...d, near, far);
      if (h >= far) open += floor; else open += 0.55 * Math.max(0, h / reach) ** 1.5;
    }
    M.a[i] = open / RAYS;
  }
}
