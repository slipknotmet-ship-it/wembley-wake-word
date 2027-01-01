import * as THREE from 'three';

/**
 * world/ripples.js - the two pictures the lake is finished with, worked out behind
 * the loading card. Nothing is downloaded for them.
 *
 *   ripples  A film of small waves, four metres square and four seconds long, that
 *            joins on to itself at every edge and at its end. A picture of ripples
 *            slid across the water always looks like a picture being slid: in real
 *            water the long ones overtake the short ones and no shape lasts. So
 *            this is a few hundred waves, each going at the speed its length gives
 *            it, added up frame by frame. Red and green are the slope along x and z.
 *            Blue and alpha are the same a frame later: what is shown lies between two
 *            frames, and this way one look at the picture finds them both.
 *
 *   foam     A raft of bubbles: thin walls between holes of every size, a few big ones
 *            and very many small ones in what those leave over. Red is how far a spot is
 *            from the rim of the nearest hole, levelled, so that the share of it above
 *            1 - k is exactly k: foam can be told HOW MUCH there is of it, and wears away
 *            from every rim inward. Green is the bubbles themselves. Blue and alpha are
 *            the slope of all that, because it is a thing with a top and sides, and the
 *            sun has to find them.
 */
export const RIPPLE_TILE = 4;       // metres
export const RIPPLE_TIME = 4;       // seconds

/** One step of the usual fast transform, in place, over `n` numbers `step` apart. */
function fft(re, im, at, step, n) {
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const a = at + i * step, b = at + j * step;
      let t = re[a]; re[a] = re[b]; re[b] = t;
      t = im[a]; im[a] = im[b]; im[b] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (2 * Math.PI) / len, half = len >> 1;
    for (let k = 0; k < half; k++) {
      const c = Math.cos(ang * k), s = Math.sin(ang * k);
      for (let i = k; i < n; i += len) {
        const a = at + i * step, b = a + half * step;
        const xr = re[b] * c - im[b] * s, xi = re[b] * s + im[b] * c;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
      }
    }
  }
}

export function makeRipples(N, FRAMES) {
  let seed = 90210;
  const rnd = () => { seed = (Math.imul(seed, 48271) >>> 0) % 2147483647; return seed / 2147483647; };
  const w0 = (2 * Math.PI) / RIPPLE_TIME;
  const amp = new Float32Array(N * N), turn = new Float32Array(N * N), rate = new Float32Array(N * N);
  const top = Math.min(40, N * 0.36);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const kx = i < N / 2 ? i : i - N, kz = j < N / 2 ? j : j - N;
    const k = Math.hypot(kx, kz), at = j * N + i;
    turn[at] = rnd() * Math.PI * 2;
    const g = Math.sqrt(-2 * Math.log(rnd() + 1e-6));
    if (k < 2.5 || k > top) continue;
    // They run mostly one way: toward the near shore, and a little with the wind.
    const c = (kx * 0.42 + kz * 0.907) / k;
    const way = c > 0 ? 0.10 + 0.90 * c * c * c : 0.05 * (1 + c);
    amp[at] = g * way * k ** -2.35 * (1 - (k / top) ** 4);
    const kk = (2 * Math.PI * k) / RIPPLE_TILE;
    rate[at] = Math.max(1, Math.round(Math.sqrt(9.81 * kk + 7.4e-5 * kk * kk * kk) / w0)) * w0;
  }
  const re = new Float32Array(N * N), im = new Float32Array(N * N);
  const all = new Float32Array(N * N * FRAMES * 2);
  let sum = 0;
  for (let n = 0; n < FRAMES; n++) {
    const t = (n / FRAMES) * RIPPLE_TIME;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const at = j * N + i, op = ((N - j) % N) * N + ((N - i) % N);
      const kx = i < N / 2 ? i : i - N, kz = j < N / 2 ? j : j - N;
      const p = turn[at] - rate[at] * t, q = turn[op] - rate[op] * t;
      const gr = amp[at] * Math.cos(p) + amp[op] * Math.cos(q), gi = amp[at] * Math.sin(p) - amp[op] * Math.sin(q);
      // slope = i k G, and the two slopes ride in the two halves of one number
      re[at] = -kx * gi - kz * gr;
      im[at] = kx * gr - kz * gi;
    }
    for (let j = 0; j < N; j++) fft(re, im, j * N, 1, N);
    for (let i = 0; i < N; i++) fft(re, im, i, N, N);
    const o = n * N * N * 2;
    for (let i = 0; i < N * N; i++) { all[o + i * 2] = re[i]; all[o + i * 2 + 1] = im[i]; sum += re[i] * re[i] + im[i] * im[i]; }
  }
  // One unit is the usual slope; four of them either way fit in a byte.
  const k = 127 / (4 * Math.sqrt(sum / all.length));
  const data = new Uint8Array(all.length * 2);
  for (let i = 0; i < all.length; i += 2) {
    const was = ((i + all.length - N * N * 2) % all.length) * 2;      // this spot, a frame ago
    data[i * 2] = data[was + 2] = Math.max(0, Math.min(255, Math.round(127.5 + all[i] * k)));
    data[i * 2 + 1] = data[was + 3] = Math.max(0, Math.min(255, Math.round(127.5 + all[i + 1] * k)));
  }
  return data;
}

export function makeFoam(N) {
  let seed = 777;
  const rnd = () => { seed = (Math.imul(seed, 48271) >>> 0) % 2147483647; return seed / 2147483647; };
  const TAU = Math.PI * 2;
  // Holes, the big ones first and the small ones in what those leave over.
  const X = [], Y = [], R = [];
  const G = 24, grid = Array.from({ length: G * G }, () => []);
  const wrap = (d) => d - Math.round(d);
  let r = 0.095;
  const MIN = 0.009;
  let miss = 0;
  while (r > MIN && X.length < 1600) {
    const x = rnd(), y = rnd();
    // never nearer to another than a wall, and now and then right into it
    const gap = 0.004 + 0.010 * rnd() * rnd();
    let good = true;
    const reach = Math.ceil((r + 0.095 + gap) * G), cx = Math.floor(x * G), cy = Math.floor(y * G);
    for (let j = -reach; j <= reach && good; j++) for (let i = -reach; i <= reach && good; i++) {
      for (const k of grid[((cy + j + G * 4) % G) * G + ((cx + i + G * 4) % G)]) {
        const d = Math.hypot(wrap(X[k] - x), wrap(Y[k] - y));
        if (d < R[k] + r * 0.92 + gap) { good = false; break; }
      }
    }
    if (good) { grid[cy * G + cx].push(X.length); X.push(x); Y.push(y); R.push(r); r *= r > 0.045 ? 0.968 : 0.995; miss = 0; }
    else if (++miss > 34) { r *= 0.982; miss = 0; }
  }
  const M = 0.05;
  const far = new Float32Array(N * N).fill(M), fine = new Float32Array(N * N);
  const t = [0, 1, 2, 3, 4, 5].map(() => rnd() * TAU);
  // where every spot is looked up: bent, so that no hole is round
  const U = new Float32Array(N * N), V = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const a = (x / N) * TAU, b = (y / N) * TAU, i = y * N + x;
    U[i] = x / N + 0.016 * Math.sin(b * 3 + t[0] + 1.5 * Math.sin(a * 2 + t[4])) + 0.009 * Math.sin(b * 7 + a * 4 + t[1]) + 0.004 * Math.sin(b * 17 - a * 9 + t[5]);
    V[i] = y / N + 0.016 * Math.sin(a * 4 + t[2] + 1.5 * Math.sin(b * 2 + t[5])) + 0.009 * Math.sin(a * 6 - b * 5 + t[3]) + 0.004 * Math.sin(a * 15 + b * 11 + t[4]);
  }
  // how far from the rim of the nearest hole, negative inside it
  const flat = new Float32Array(N * N).fill(M);
  for (let k = 0; k < X.length; k++) {
    const w = Math.ceil((R[k] + M) * N), cx = Math.round(X[k] * N), cy = Math.round(Y[k] * N);
    for (let j = -w; j <= w; j++) for (let i = -w; i <= w; i++) {
      const d = Math.hypot((cx + i) / N - X[k], (cy + j) / N - Y[k]) - R[k];
      const at = ((cy + j + N * 2) % N) * N + ((cx + i + N * 2) % N);
      if (d < flat[at]) flat[at] = d;
    }
  }
  for (let i = 0; i < N * N; i++) {
    const u = (U[i] + 1) * N, v = (V[i] + 1) * N, x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
    const a = x0 % N, b = (x0 + 1) % N, c = (y0 % N) * N, d = ((y0 + 1) % N) * N;
    far[i] = (flat[c + a] * (1 - fx) + flat[c + b] * fx) * (1 - fy) + (flat[d + a] * (1 - fx) + flat[d + b] * fx) * fy;
  }
  // bubbles: small heaps, for the light to catch
  const c2 = 46, px = new Float32Array(c2 * c2), py = new Float32Array(c2 * c2);
  for (let i = 0; i < px.length; i++) { px[i] = rnd(); py[i] = rnd(); }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x / N) * c2, v = (y / N) * c2, cx = Math.floor(u), cy = Math.floor(v);
    let m = 9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const c = ((cy + j + c2) % c2) * c2 + ((cx + i + c2) % c2);
      m = Math.min(m, Math.hypot(cx + i + px[c] - u, cy + j + py[c] - v));
    }
    fine[y * N + x] = 1 - m * m;
  }
  const level = (f) => {
    const order = Array.from(f.keys()).sort((p, q) => f[p] - f[q]);
    const r = new Float32Array(f.length);
    for (let i = 0; i < order.length; i++) r[order[i]] = i / (order.length - 1);
    return r;
  };
  const a = level(far), b = level(fine);
  // the relief of all of it, as a slope
  const H = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) H[i] = Math.sqrt(a[i]) * 0.8 + b[i] * 0.22 + a[i] * 0.3;
  const data = new Uint8Array(N * N * 4), byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    const dx = H[y * N + ((x + 1) % N)] - H[y * N + ((x + N - 1) % N)], dy = H[((y + 1) % N) * N + x] - H[((y + N - 1) % N) * N + x];
    data[i * 4] = byte(a[i]); data[i * 4 + 1] = byte(b[i]); data[i * 4 + 2] = byte(0.5 + dx * 0.9 * N / 256); data[i * 4 + 3] = byte(0.5 + dy * 0.9 * N / 256);
  }
  return data;
}

/** @param {boolean} lean  the smallest phones get a quarter of it */
export function createRipples(lean) {
  const n = lean ? 64 : 128, frames = lean ? 40 : 64;
  const film = new THREE.DataArrayTexture(makeRipples(n, frames), n, n, frames);
  film.format = THREE.RGBAFormat;
  film.type = THREE.UnsignedByteType;
  film.wrapS = film.wrapT = THREE.RepeatWrapping;
  film.minFilter = THREE.LinearMipmapLinearFilter;
  film.magFilter = THREE.LinearFilter;
  film.generateMipmaps = true;
  film.anisotropy = lean ? 1 : 2;      // (every pixel of the lake looks here twice or more: four would cost more than it shows)
  film.unpackAlignment = 1;
  film.needsUpdate = true;
  const m = lean ? 128 : 256;
  const foam = new THREE.DataTexture(makeFoam(m), m, m, THREE.RGBAFormat, THREE.UnsignedByteType);
  foam.wrapS = foam.wrapT = THREE.RepeatWrapping;
  foam.minFilter = THREE.LinearMipmapLinearFilter;
  foam.magFilter = THREE.LinearFilter;
  foam.generateMipmaps = true;
  foam.anisotropy = lean ? 1 : 4;
  foam.unpackAlignment = 1;
  foam.needsUpdate = true;
  return { film, foam, frames };
}
