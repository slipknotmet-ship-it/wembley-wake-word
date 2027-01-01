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
 *
 *   foam     Lace: thin walls round holes of every size. Levelled, so that the
 *            share of it above 1 - k is exactly k, and foam can be told HOW MUCH
 *            there is of it and wear away from the middle of every hole outward.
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
  const data = new Uint8Array(all.length);
  for (let i = 0; i < all.length; i++) data[i] = Math.max(0, Math.min(255, Math.round(127.5 + all[i] * k)));
  return data;
}

export function makeFoam(N) {
  let seed = 777;
  const rnd = () => { seed = (Math.imul(seed, 48271) >>> 0) % 2147483647; return seed / 2147483647; };
  const TAU = Math.PI * 2;
  /** Holes: how far from the middle of the nearest one, and how near to the wall between two. */
  const layer = (cells, bend) => {
    const px = new Float32Array(cells * cells), py = new Float32Array(cells * cells), pr = new Float32Array(cells * cells);
    for (let i = 0; i < px.length; i++) { px[i] = rnd(); py[i] = rnd(); pr[i] = 0.45 + 1.1 * rnd() * rnd(); }
    const t = [0, 1, 2, 3].map(() => rnd() * TAU);
    const far = new Float32Array(N * N), wall = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      // Bent first: nothing in foam is straight, and nothing is round for long.
      const X = (x / N) * TAU, Y = (y / N) * TAU;
      const u = (x / N) * cells + bend * (Math.sin(Y * 3 + t[0]) + 0.6 * Math.sin(Y * 7 + X * 4 + t[1]));
      const v = (y / N) * cells + bend * (Math.sin(X * 4 + t[2]) + 0.6 * Math.sin(X * 6 - Y * 5 + t[3]));
      const cx = Math.floor(u), cy = Math.floor(v);
      let a = 9, b = 9;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const c = ((cy + j + cells * 4) % cells) * cells + ((cx + i + cells * 4) % cells);
        const d = Math.hypot(cx + i + px[c] - u, cy + j + py[c] - v) / (0.55 + 0.45 * pr[c]);
        if (d < a) { b = a; a = d; } else if (d < b) b = d;
      }
      far[y * N + x] = a; wall[y * N + x] = b - a;
    }
    return { far, wall };
  };
  const level = (f) => {
    const order = Array.from(f.keys()).sort((p, q) => f[p] - f[q]);
    const r = new Float32Array(f.length);
    for (let i = 0; i < order.length; i++) r[order[i]] = i / (order.length - 1);
    return r;
  };
  const big = layer(8, 0.16), mid = layer(19, 0.2), small = layer(43, 0.2);
  const lace = new Float32Array(N * N), fine = new Float32Array(N * N);
  for (let i = 0; i < lace.length; i++) {
    // Thick where three holes meet, thin between two, and the walls are full of smaller holes.
    const B = big.far[i] * 1.0 - big.wall[i] * 0.55, M = mid.far[i] * 1.0 - mid.wall[i] * 0.55;
    lace[i] = B * 0.60 + M * 0.34 + (small.far[i] - small.wall[i] * 0.5) * 0.13;
    fine[i] = small.far[i] - small.wall[i] * 0.4 + M * 0.35;
  }
  const a = level(lace), b = level(fine);
  const data = new Uint8Array(N * N * 2);
  for (let i = 0; i < N * N; i++) { data[i * 2] = Math.round(a[i] * 255); data[i * 2 + 1] = Math.round(b[i] * 255); }
  return data;
}

/** @param {boolean} lean  the smallest phones get a quarter of it */
export function createRipples(lean) {
  const n = lean ? 64 : 128, frames = lean ? 40 : 64;
  const film = new THREE.DataArrayTexture(makeRipples(n, frames), n, n, frames);
  film.format = THREE.RGFormat;
  film.type = THREE.UnsignedByteType;
  film.wrapS = film.wrapT = THREE.RepeatWrapping;
  film.minFilter = THREE.LinearMipmapLinearFilter;
  film.magFilter = THREE.LinearFilter;
  film.generateMipmaps = true;
  film.anisotropy = lean ? 1 : 4;
  film.unpackAlignment = 1;
  film.needsUpdate = true;
  const m = lean ? 128 : 256;
  const foam = new THREE.DataTexture(makeFoam(m), m, m, THREE.RGFormat, THREE.UnsignedByteType);
  foam.wrapS = foam.wrapT = THREE.RepeatWrapping;
  foam.minFilter = THREE.LinearMipmapLinearFilter;
  foam.magFilter = THREE.LinearFilter;
  foam.generateMipmaps = true;
  foam.anisotropy = lean ? 1 : 4;
  foam.unpackAlignment = 1;
  foam.needsUpdate = true;
  return { film, foam, frames };
}
