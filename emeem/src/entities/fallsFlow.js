/**
 * entities/fallsFlow.js - what the water at the foot of the falls is DOING.
 *
 * fallsWater.js says what it looks like. This is the part that has to be true
 * before any of that helps: seven metres of river come down here from forty-six
 * metres up, and the pool has to put up with it. Three small simulations, seen from
 * straight above, run on the processor while the shot is on:
 *
 *   the current  It wells up under the fall, runs outward, goes round the stones
 *                and off down the gorge. A real flow on a coarse grid, so there are
 *                eddies behind every stone and jets between them, and they wander.
 *   the waves    The surface heaves where it is hit, and what it throws up runs
 *                away as waves, meets the rock, and comes back.
 *   the foam     is made where it is hit, where a wave is too steep and where the
 *                current runs against a stone; it is CARRIED by the current, and dies.
 *
 * Nobody tells it where the stones are. It cuts whatever rock it is given at the
 * height of the water and takes what it finds, so the gorge may be rebuilt without
 * a word to this file.
 *
 * On the processor and not the graphics chip, because then the same numbers float
 * a broken canoe, and because it can be got ready a little at a time in the forest.
 */

/** What of the pool is worked out: metres from the lip. The camera never sees more. */
export const POOL = { x0: -23, x1: 23, z0: -27, z1: 4 };
const G = 9.81;
/** Cubic metres a second for each metre of depth: about two metres a second just outside the boil. */
const WELL = 74;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/**
 * @param {{dx:number, half:number, reach:number, seed?:number}} o
 *   dx: metres a square. half: half the width of the fall. reach: where it lands, metres out from the lip.
 */
export function createFlow({ dx, half, reach, seed = 1 }) {
  const nx = Math.round((POOL.x1 - POOL.x0) / dx / 2) * 2, nz = Math.round((POOL.z1 - POOL.z0) / dx / 2) * 2, n = nx * nz;
  const at = (i, j) => j * nx + i;
  const X = (i) => POOL.x0 + (i + 0.5) * dx, Z = (j) => POOL.z0 + (j + 0.5) * dx;
  let s = (Math.imul(seed, 48271) >>> 0) % 2147483647 || 77;
  const rnd = () => { s = (Math.imul(s, 48271) >>> 0) % 2147483647; return s / 2147483647; };

  /** Metres to the nearest rock, less than nothing inside it. */
  const sd = new Float32Array(n).fill(9);
  const h = new Float32Array(n), up = new Float32Array(n), rest = new Float32Array(n), c2 = new Float32Array(n), hold = new Float32Array(n);
  const foam = new Float32Array(n), air = new Float32Array(n), foam2 = new Float32Array(n), air2 = new Float32Array(n), source = new Float32Array(n);
  const vx = new Float32Array(n), vz = new Float32Array(n);
  // The current, on squares twice as wide: speed is kept on the sides of each.
  const mx = nx / 2, mz = nz / 2, D = dx * 2;
  const U = new Float32Array((mx + 1) * mz), W = new Float32Array(mx * (mz + 1)), U2 = new Float32Array(U.length), W2 = new Float32Array(W.length);
  const wet = new Uint8Array(mx * mz), well = new Float32Array(mx * mz), gush = new Float32Array(mx * mz), curl = new Float32Array(mx * mz);

  /* ------------------------------------------------------------ where the rock is */
  /**
   * @param {() => Generator} triangles  yields [ax,ay,az,bx,by,bz,cx,cy,cz] in the set's own space, any number of them
   * @param {number} level  height of the water there
   */
  function* find(triangles, level) {
    const cut = [];
    let count = 0;
    for (const t of triangles()) {
      if (t === null) { yield; continue; }
      count++;
      // Where a triangle passes through the surface it leaves a line.
      let k = 0, x0 = 0, z0 = 0, x1 = 0, z1 = 0;
      for (let e = 0; e < 3; e++) {
        const a = e * 3, b = ((e + 1) % 3) * 3, ya = t[a + 1] - level, yb = t[b + 1] - level;
        if ((ya < 0) === (yb < 0)) continue;
        const f = ya / (ya - yb), x = t[a] + (t[b] - t[a]) * f, z = t[a + 2] + (t[b + 2] - t[a + 2]) * f;
        if (k++) { x1 = x; z1 = z; } else { x0 = x; z0 = z; }
      }
      if (k === 2) cut.push(x0, z0, x1, z1);
    }
    yield;
    // How far off is the nearest of those lines? Near it exactly, and from there outward by steps.
    const NEAR = 1.3, far = new Float32Array(n).fill(99), wall = new Uint8Array(n);
    for (let c = 0; c < cut.length; c += 4) {
      const ax = cut[c], az = cut[c + 1], ex = cut[c + 2] - ax, ez = cut[c + 3] - az, l2 = ex * ex + ez * ez + 1e-9;
      const i0 = Math.max(0, Math.floor((Math.min(ax, ax + ex) - NEAR - POOL.x0) / dx)), i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, ax + ex) + NEAR - POOL.x0) / dx));
      const j0 = Math.max(0, Math.floor((Math.min(az, az + ez) - NEAR - POOL.z0) / dx)), j1 = Math.min(nz - 1, Math.ceil((Math.max(az, az + ez) + NEAR - POOL.z0) / dx));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const px = X(i) - ax, pz = Z(j) - az, f = clamp((px * ex + pz * ez) / l2, 0, 1), d = Math.hypot(px - ex * f, pz - ez * f);
        if (d < far[at(i, j)]) far[at(i, j)] = d;
      }
      if (c % 400 === 396) yield;
    }
    for (let k = 0; k < n; k++) if (far[k] < dx * 0.72) wall[k] = 1;
    // Water is what can be reached from the middle of the pool without crossing one. Everything else is stone.
    const seen = new Uint8Array(n), queue = new Int32Array(n);
    let head = 0, tail = 0;
    for (const [x, z] of [[0, -11], [-3, -13], [3, -13], [0, -16], [-5, -9], [0, -20], [0, -5]]) {
      const k = at(clamp(Math.round((x - POOL.x0) / dx), 0, nx - 1), clamp(Math.round((z - POOL.z0) / dx), 0, nz - 1));
      if (!wall[k] && !seen[k] && far[k] > 0.8) { seen[k] = 1; queue[tail++] = k; }
    }
    while (head < tail) {
      const k = queue[head++], i = k % nx, j = (k / nx) | 0;
      if (i > 0 && !seen[k - 1]) { seen[k - 1] = 1; if (!wall[k - 1]) queue[tail++] = k - 1; }
      if (i < nx - 1 && !seen[k + 1]) { seen[k + 1] = 1; if (!wall[k + 1]) queue[tail++] = k + 1; }
      if (j > 0 && !seen[k - nx]) { seen[k - nx] = 1; if (!wall[k - nx]) queue[tail++] = k - nx; }
      if (j < nz - 1 && !seen[k + nx]) { seen[k + nx] = 1; if (!wall[k + nx]) queue[tail++] = k + nx; }
    }
    yield;
    const q = Math.SQRT2 * dx;
    const pass = (k, i, j, a) => {
      let d = far[k];
      if (i > 0) d = Math.min(d, far[k - 1] + dx);
      if (i < nx - 1) d = Math.min(d, far[k + 1] + dx);
      const r = k + a * nx;
      if (j + a >= 0 && j + a < nz) { d = Math.min(d, far[r] + dx); if (i > 0) d = Math.min(d, far[r - 1] + q); if (i < nx - 1) d = Math.min(d, far[r + 1] + q); }
      far[k] = d;
    };
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) pass(at(i, j), i, j, -1);
    for (let j = nz - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) pass(at(i, j), i, j, 1);
    yield;
    // A line that only grazes a square leaves it open on one side: the distance knows which.
    const water = tail > 200;
    for (let k = 0; k < n; k++) sd[k] = !water ? 9 : seen[k] && !(wall[k] && stone(k, seen, wall)) ? far[k] : -far[k];
    settle();
    return { triangles: count, lines: cut.length / 4, water: tail };
  }
  /** Is this square on the line nearer to the stone than to the water? */
  function stone(k, seen, wall) {
    let a = 0, b = 0;
    const i = k % nx;
    for (const o of [i > 0 ? -1 : 0, i < nx - 1 ? 1 : 0, k >= nx ? -nx : 0, k < n - nx ? nx : 0]) { if (!o || wall[k + o]) continue; if (seen[k + o]) a++; else b++; }
    return b > a;
  }

  /** What follows from where the rock is. */
  function settle() {
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = at(i, j), x = X(i), z = Z(j), d = Math.max(sd[k], 0);
      // It shoals by the rock, and a wave slows down and stands up where it is shallow.
      c2[k] = sd[k] > 0 ? G * Math.min(1.25, 0.16 + 0.42 * d) : 0;
      const a = Math.max(0, Math.abs(x) - half + 0.6), b = z + reach, r = Math.hypot(a, b * 0.9);
      // Where the fall lands the surface is pushed down and boils up all round that.
      rest[k] = 0.34 * Math.exp(-((r - 2.6) ** 2) / 3.2) - 0.10 * Math.exp(-(r * r) / 1.6);
      source[k] = Math.exp(-(r * r) / 7.5);
      // Waves go out at the bottom end and do not come back.
      hold[k] = 0.16 + 2.6 * sm(-21, POOL.z0, z) + 0.5 * sm(0.8, 0, d);
    }
    for (let j = 0; j < mz; j++) for (let i = 0; i < mx; i++) {
      let open = 0, w = 0;
      for (const k of [at(i * 2, j * 2), at(i * 2 + 1, j * 2), at(i * 2, j * 2 + 1), at(i * 2 + 1, j * 2 + 1)]) { if (sd[k] > 0) open++; w += source[k]; }
      const c = j * mx + i;
      wet[c] = open >= 2 ? 1 : 0;
      well[c] = wet[c] ? w : 0;
    }
    let sum = 0;
    for (let c = 0; c < well.length; c++) sum += well[c];
    for (let c = 0; c < well.length; c++) well[c] *= WELL / Math.max(sum * D, 1e-6);
    U.fill(0); W.fill(0);
    for (let j = 0; j < mz; j++) for (let i = 0; i < mx; i++) if (wet[j * mx + i]) W[j * mx + i] = -0.8;
  }

  /* -------------------------------------------------------------- the current */
  const mix4 = (A, w, hh, x, y) => {
    const i = clamp(x | 0, 0, w - 2), j = clamp(y | 0, 0, hh - 2), a = clamp(x - i, 0, 1), b = clamp(y - j, 0, 1), k = j * w + i;
    return (A[k] * (1 - a) + A[k + 1] * a) * (1 - b) + (A[k + w] * (1 - a) + A[k + w + 1] * a) * b;
  };
  let clock = 0;
  const beat = Array.from({ length: 7 }, () => ({ x: rnd() * 2 - 1, r: 0.9 + rnd(), w: 1.1 + rnd() * 2.6, p: rnd() * 6.3, t: 0 }));
  function current(dt, turns) {
    clock += dt;
    // The river does not come down evenly. Where it is heavy the water wells up harder, now here, now there.
    for (let i = 0; i < mx; i++) {
      const x = (POOL.x0 + (i + 0.5) * D) / half;
      let g = 1;
      for (const b of beat) g += 0.55 * Math.sin(clock * b.w + b.p + x * 2.6 * b.r) * Math.exp(-((x - b.x) ** 2) * 2.2);
      for (let j = 0; j < mz; j++) gush[j * mx + i] = well[j * mx + i] * Math.max(0.1, g);
    }
    // Carried along by itself.
    const k = dt / D;
    for (let j = 0; j < mz; j++) for (let i = 0; i <= mx; i++) {
      const c = j * (mx + 1) + i;
      if (i === 0 || i === mx || !wet[j * mx + i] || !wet[j * mx + i - 1]) { U2[c] = 0; continue; }
      const u = U[c], w = 0.25 * (W[j * mx + i] + W[j * mx + i - 1] + W[(j + 1) * mx + i] + W[(j + 1) * mx + i - 1]);
      U2[c] = mix4(U, mx + 1, mz, i - u * k, j - w * k);
    }
    for (let j = 0; j <= mz; j++) for (let i = 0; i < mx; i++) {
      const c = j * mx + i;
      if (j === mz || (j > 0 && !wet[c - mx]) || !wet[c]) { W2[c] = 0; continue; }
      const w = W[c], a = j > 0 ? j - 1 : 0, u = 0.25 * (U[j * (mx + 1) + i] + U[j * (mx + 1) + i + 1] + U[a * (mx + 1) + i] + U[a * (mx + 1) + i + 1]);
      W2[c] = mix4(W, mx, mz + 1, i - u * k, j - w * k);
    }
    U.set(U2); W.set(W2);
    // The sides and the stones hold it back, which is where eddies come from; and what the grid smooths away of them is put back.
    for (let j = 1; j < mz - 1; j++) for (let i = 1; i < mx - 1; i++) {
      const c = j * mx + i;
      const a = (j + 1) * (mx + 1) + i, b = (j - 1) * (mx + 1) + i;
      curl[c] = wet[c] ? 0.25 * (W[c + 1] + W[c + mx + 1] - W[c - 1] - W[c + mx - 1] - U[a] - U[a + 1] + U[b] + U[b + 1]) : 0;
    }
    const push = 1.6 * dt;
    for (let j = 2; j < mz - 2; j++) for (let i = 2; i < mx - 2; i++) {
      const c = j * mx + i;
      if (!wet[c]) continue;
      const gx = Math.abs(curl[c + 1]) - Math.abs(curl[c - 1]), gz = Math.abs(curl[c + mx]) - Math.abs(curl[c - mx]), l = Math.hypot(gx, gz) + 1e-4, q = (curl[c] * push) / l;
      if (wet[c - 1]) U[j * (mx + 1) + i] += gz * q * 0.5;
      if (wet[c + 1]) U[j * (mx + 1) + i + 1] += gz * q * 0.5;
      if (wet[c - mx]) W[c] -= gx * q * 0.5;
      if (wet[c + mx]) W[c + mx] -= gx * q * 0.5;
    }
    const slow = Math.exp(-0.10 * dt);
    for (let c = 0; c < U.length; c++) U[c] *= slow;
    for (let c = 0; c < W.length; c++) W[c] *= slow;
    // And no more may run into a square than runs out of it, but for what wells up.
    for (let t = 0; t < turns; t++) for (let j = 0; j < mz; j++) for (let i = 0; i < mx; i++) {
      const c = j * mx + i;
      if (!wet[c]) continue;
      const l = i > 0 ? wet[c - 1] : 0, r = i < mx - 1 ? wet[c + 1] : 0, b = j > 0 ? wet[c - mx] : 1, f = j < mz - 1 ? wet[c + mx] : 0, sum = l + r + b + f;
      if (!sum) continue;
      const ul = j * (mx + 1) + i, e = ((gush[c] * D - (U[ul + 1] - U[ul] + W[c + mx] - W[c])) / sum) * 1.72;
      if (l) U[ul] -= e;
      if (r) U[ul + 1] += e;
      if (b) W[c] -= e;
      if (f) W[c + mx] += e;
    }
  }

  /* ------------------------------------------------------- the waves and the foam */
  const blows = Array.from({ length: Math.round(13) }, () => ({ x: 0, z: 0, r: 1, a: 0, t: 1, T: 0.01 }));
  function strike(b) {
    const c = rnd();
    b.x = (rnd() * 2 - 1) * (half + 0.4); b.z = -reach + (rnd() + rnd() - 1) * 2.1 - 0.5;
    b.r = 0.55 + rnd() * rnd() * 1.25; b.a = (c < 0.64 ? 1 : -0.8) * (9 + 13 * rnd()) / (0.75 + b.r * 0.5); b.t = 0; b.T = 0.16 + rnd() * 0.3;
  }
  function add(A, x, z, r, v) {
    const i0 = Math.max(1, Math.floor((x - 2 * r - POOL.x0) / dx)), i1 = Math.min(nx - 2, Math.ceil((x + 2 * r - POOL.x0) / dx));
    const j0 = Math.max(1, Math.floor((z - 2 * r - POOL.z0) / dx)), j1 = Math.min(nz - 2, Math.ceil((z + 2 * r - POOL.z0) / dx));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = at(i, j);
      if (sd[k] <= 0) continue;
      const q = ((X(i) - x) ** 2 + (Z(j) - z) ** 2) / (r * r);
      if (q < 4) A[k] += v * Math.exp(-q * 1.5);
    }
  }
  function waves(dt) {
    for (const b of blows) {
      b.t += dt;
      if (b.t >= b.T) { strike(b); continue; }
      add(up, b.x, b.z, b.r, b.a * Math.sin((Math.PI * b.t) / b.T) * dt);
    }
    const q = dt / (dx * dx);
    for (let j = 1; j < nz - 1; j++) for (let k = j * nx + 1, e = k + nx - 2; k < e; k++) {
      const c = c2[k];
      if (c === 0) continue;
      const y = h[k] - rest[k];
      // Nothing flows through rock: a wave finds its own height there and is thrown back.
      const l = c2[k - 1] ? h[k - 1] - rest[k - 1] : y, r = c2[k + 1] ? h[k + 1] - rest[k + 1] : y, a = c2[k - nx] ? h[k - nx] - rest[k - nx] : y, b = c2[k + nx] ? h[k + nx] - rest[k + nx] : y;
      up[k] += (c * (l + r + a + b - 4 * y)) * q - up[k] * hold[k] * dt - y * 0.5 * dt;
    }
    for (let k = 0; k < n; k++) h[k] = clamp(h[k] + up[k] * dt, -0.9, 1.7);
    // Inside the rock it stands as high as beside it, or the surface would dive at every stone.
    for (let j = 1; j < nz - 1; j++) for (let k = j * nx + 1, e = k + nx - 2; k < e; k++) if (c2[k] === 0) {
      let v = 0, w = 0;
      if (c2[k - 1]) { v += h[k - 1]; w++; } if (c2[k + 1]) { v += h[k + 1]; w++; } if (c2[k - nx]) { v += h[k - nx]; w++; } if (c2[k + nx]) { v += h[k + nx]; w++; }
      h[k] = w ? v / w : h[k] * 0.9;
    }
  }
  const U_ = (x, z) => mix4(U, mx + 1, mz, (x - POOL.x0) / D, (z - POOL.z0) / D - 0.5);
  const W_ = (x, z) => mix4(W, mx, mz + 1, (x - POOL.x0) / D - 0.5, (z - POOL.z0) / D);
  function froth(dt) {
    const fade = Math.exp(-dt / 6.5), fade2 = Math.exp(-dt / 11), k1 = dt / dx, i2 = 1 / (2 * dx);
    for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const k = at(i, j);
      if (c2[k] === 0) { foam2[k] = 0; air2[k] = 0; vx[k] = vz[k] = 0; continue; }
      const gx = (i + 0.5) * 0.5, gz = (j + 0.5) * 0.5;
      const u = mix4(U, mx + 1, mz, gx, gz - 0.5), w = mix4(W, mx, mz + 1, gx - 0.5, gz);
      vx[k] = u; vz[k] = w;
      const px = clamp(i - u * k1, 0, nx - 1.001), pz = clamp(j - w * k1, 0, nz - 1.001), a = px | 0, b = pz | 0, f = px - a, g = pz - b, c = b * nx + a;
      const q0 = (1 - f) * (1 - g), q1 = f * (1 - g), q2 = (1 - f) * g, q3 = f * g;
      let F = (foam[c] * q0 + foam[c + 1] * q1 + foam[c + nx] * q2 + foam[c + nx + 1] * q3) * fade;
      let A = (air[c] * q0 + air[c + 1] * q1 + air[c + nx] * q2 + air[c + nx + 1] * q3) * fade2;
      const s0 = source[k];
      const sx = (h[k + 1] - h[k - 1]) * i2, sz = (h[k + nx] - h[k - nx]) * i2, steep = sx * sx + sz * sz;
      // against a stone: as much as runs into it
      const d = sd[k];
      let against = 0;
      if (d < 0.9) { const ax = (sd[k + 1] - sd[k - 1]) * i2, az = (sd[k + nx] - sd[k - nx]) * i2; against = Math.max(0, -(u * ax + w * az)) * (1 - d / 0.9); }
      F += dt * (s0 * 5 + Math.max(0, steep - 0.20) * 2.2 + against * 2.3);
      A += dt * (s0 * 3.5 + Math.max(0, steep - 0.3) * 0.7);
      foam2[k] = F > 1 ? 1 : F; air2[k] = A > 1 ? 1 : A;
    }
    foam.set(foam2); air.set(air2);
  }

  /** All there is to know about it, as a copy, and back again: while it finds its way round other rock, what it was. */
  const all = [sd, h, up, rest, c2, hold, foam, air, source, vx, vz, U, W, wet, well, gush, curl];
  const keep = () => all.map((a) => a.slice()), put = (was) => { was.forEach((a, i) => all[i].set(a)); };

  let turn = 0, owed = 0;
  /** On by `dt` seconds of its own time. What is slow is done on every other call. */
  function step(dt) {
    dt = Math.min(dt, 1 / 24);
    waves(dt);
    owed += dt;
    if (turn++ & 1) { froth(owed); owed = 0; } else current(dt * 2, 9);
  }

  /** Something big goes in. */
  function hit(x, z, big) {
    add(up, x, z, 0.85 * big, -7 * big);
    for (let a = 0; a < 7; a++) { const t = a * 0.9 + rnd(), r = (1.5 + rnd() * 0.5) * big; add(up, x + Math.cos(t) * r, z + Math.sin(t) * r, 0.6 * big, (4.5 + 4 * rnd()) * big); }
    for (let a = 0; a < 9; a++) { const t = rnd() * 6.3, r = rnd() * 1.9 * big; add(foam, x + Math.cos(t) * r, z + Math.sin(t) * r, 0.9 * big, 0.8); add(air, x + Math.cos(t) * r, z + Math.sin(t) * r, 1.1 * big, 0.7); }
  }

  const pick = (A, x, z) => mix4(A, nx, nz, (x - POOL.x0) / dx - 0.5, (z - POOL.z0) / dx - 0.5);
  return {
    nx, nz, dx, sd, h, foam, air, vx, vz, find, settle, step, hit, keep, put,
    /** Height of the water over its level at a point, metres from the lip. */
    heightAt: (x, z) => (x < POOL.x0 || x > POOL.x1 || z < POOL.z0 || z > POOL.z1 ? 0 : pick(h, x, z)),
    /** And which way it is running, written into `o`. */
    runAt: (x, z, o) => { o.x = U_(x, z); o.z = W_(x, z); return o; },
    rockAt: (x, z) => pick(sd, x, z),
  };
}
