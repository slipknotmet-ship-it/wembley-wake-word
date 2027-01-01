import { rng, FACE_UV, MOUTH_Y, EYE_X, EYE_Y, EYE_R } from './monsterHead.js';
import { BUILD } from '../engine/matter.js';

/**
 * entities/monsterSkin.js  -  what the Protector is made of.
 *
 * Five small textures, all painted into typed arrays once at load (no canvas,
 * so it is the same creature in every browser), and seven materials.
 *
 * WHY THE DETAIL IS PROJECTED, NOT UNWRAPPED. The body is polygonised from a
 * field and has no UVs worth the name. Pores, blotches, veins and body hair are
 * instead projected along the three axes OF THE BIND POSE and blended by the
 * bind-pose normal, so there is no seam anywhere and the texture is nailed to
 * the flesh: it stretches and folds with the skin as the bones move. The face
 * alone has real coordinates, because it has things that belong in particular
 * places - stubble, crow's feet, a scar.
 *
 * WHY THE NORMALS ARE GRADIENTS. Adding height gradients is commutative, so
 * pores, wrinkles, weave and water can simply be summed and applied once, and
 * no tangent frame is needed: the sum lives in bind space, and the vertex
 * shader hands over the matrix that carries bind space to the eye.
 */

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ss = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- painting ---
/** Tiling value noise, summed over octaves given as [cells, amplitude]. 0..1. */
function noiseTile(size, octaves, seed) {
  const out = new Float32Array(size * size);
  const R = rng(seed);
  let total = 0;
  const x0 = new Int32Array(size), x1 = new Int32Array(size), fx = new Float32Array(size);
  for (const [cells, amp] of octaves) {
    total += amp;
    const g = new Float32Array(cells * cells);
    for (let i = 0; i < g.length; i++) g[i] = R();
    for (let i = 0; i < size; i++) {
      const u = (i * cells) / size, k = u | 0, f = u - k;
      x0[i] = k; x1[i] = (k + 1) % cells; fx[i] = f * f * (3 - 2 * f);
    }
    for (let y = 0; y < size; y++) {
      const a = x0[y] * cells, b = x1[y] * cells, fy = fx[y];
      const o = y * size;
      for (let x = 0; x < size; x++) {
        const l = g[a + x0[x]] + (g[b + x0[x]] - g[a + x0[x]]) * fy;
        const r = g[a + x1[x]] + (g[b + x1[x]] - g[a + x1[x]]) * fy;
        out[o + x] += (l + (r - l) * fx[x]) * amp;
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/** Soft line into a float layer: a run of round dabs. `wrap` tiles it. */
function dab(layer, w, h, x, y, r, a, wrap) {
  const i0 = Math.floor(x - r - 0.5), i1 = Math.ceil(x + r + 0.5), j0 = Math.floor(y - r - 0.5), j1 = Math.ceil(y + r + 0.5);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const d = Math.sqrt((i - x) * (i - x) + (j - y) * (j - y));
    const k = clamp01(r + 0.5 - d) * a;
    if (k <= 0) continue;
    let ii = i, jj = j;
    if (wrap) { ii = ((i % w) + w) % w; jj = ((j % h) + h) % h; } else if (i < 0 || j < 0 || i >= w || j >= h) continue;
    const o = jj * w + ii;
    if (a > 0 ? layer[o] < k : layer[o] > k) layer[o] = k;
  }
}
function stroke(layer, w, h, x, y, ang, len, r0, r1, a, curl, wrap) {
  const n = Math.max(2, Math.ceil(len / Math.max(0.8, r0)));
  const st = len / n;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    dab(layer, w, h, x, y, r0 + (r1 - r0) * t, a * (1 - 0.35 * t), wrap);
    x += Math.cos(ang) * st; y += Math.sin(ang) * st;
    ang += curl * st;
  }
}

/** Height layer -> gradient bytes, 128 = flat. */
function gradientBytes(H, w, h, k, out, wrap) {
  for (let y = 0; y < h; y++) {
    const yu = wrap ? ((y + 1) % h) * w : Math.min(h - 1, y + 1) * w;
    const yd = wrap ? ((y + h - 1) % h) * w : Math.max(0, y - 1) * w;
    const o = y * w;
    for (let x = 0; x < w; x++) {
      const xr = wrap ? (x + 1) % w : Math.min(w - 1, x + 1), xl = wrap ? (x + w - 1) % w : Math.max(0, x - 1);
      const gx = (H[o + xr] - H[o + xl]) * k, gy = (H[yu + x] - H[yd + x]) * k;
      out[(o + x) * 4] = 128 + (gx < -1 ? -127 : gx > 1 ? 127 : gx * 127);
      out[(o + x) * 4 + 1] = 128 + (gy < -1 ? -127 : gy > 1 ? 127 : gy * 127);
    }
  }
}

/** RG relief gradient, B cavity, A slow tone. One tile is about 30 cm of him. */
function paintPores(S) {
  const G = 54;
  const R = rng(31);
  const px = new Float32Array(G * G), py = new Float32Array(G * G), pore = new Float32Array(G * G);
  for (let i = 0; i < G * G; i++) { px[i] = 0.12 + 0.76 * R(); py[i] = 0.12 + 0.76 * R(); pore[i] = R() < 0.24 ? 0.5 + 0.5 * R() : 0; }
  const H = new Float32Array(S * S);
  const slow = noiseTile(S, [[5, 1], [11, 0.7], [23, 0.4]], 7);
  const fine = noiseTile(S, [[64, 1], [128, 0.8]], 8);
  const cav = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    const v = (y * G) / S, cy = v | 0;
    for (let x = 0; x < S; x++) {
      const u = (x * G) / S, cx = u | 0;
      // Nearest two cell centres: skin is a crazed pavement of little plates.
      let f1 = 9, f2 = 9, id = 0;
      for (let j = -1; j <= 1; j++) {
        const gy = ((cy + j + G) % G) * G;
        for (let i = -1; i <= 1; i++) {
          const c = gy + ((cx + i + G) % G);
          const dx = cx + i + px[c] - u, dy = (cy + j + py[c] - v) * 1.25;
          const d = dx * dx + dy * dy;
          if (d < f1) { f2 = f1; f1 = d; id = c; } else if (d < f2) f2 = d;
        }
      }
      f1 = Math.sqrt(f1); f2 = Math.sqrt(f2);
      const o = y * S + x;
      const plate = ss(0.0, 0.34, f2 - f1);
      const pit = pore[id] * (1 - ss(0.10, 0.30, f1));
      H[o] = plate * 0.55 - pit * 1.15 + (fine[o] - 0.5) * 0.55 + slow[o] * 1.6;
      cav[o] = clamp01((1 - plate) * 0.42 + pit * 0.85);
    }
  }
  const out = new Uint8Array(S * S * 4);
  gradientBytes(H, S, S, 1.05, out, true);
  for (let i = 0; i < S * S; i++) { out[i * 4 + 2] = cav[i] * 255; out[i * 4 + 3] = clamp01((slow[i] - 0.5) * 1.7 + 0.5) * 255; }
  return out;
}

/** R blotch, G veins, B moles and freckles, A body hair. A tile is 1.5 m. */
function paintMacro(S) {
  const out = new Uint8Array(S * S * 4);
  const blot = noiseTile(S, [[4, 1], [9, 0.8], [19, 0.55], [41, 0.35]], 21);
  const h = S >> 1;              // the slow layers need no more than half the pixels
  const wx = noiseTile(h, [[5, 1], [13, 0.5]], 22);
  const wy = noiseTile(h, [[5, 1], [13, 0.5]], 23);
  const ridge = noiseTile(S, [[6, 1], [12, 0.35]], 24);
  const gate = noiseTile(h, [[5, 1], [9, 0.5]], 25);
  const spots = new Float32Array(S * S), hair = new Float32Array(S * S);
  const R = rng(404);
  for (let i = 0; i < 150; i++) dab(spots, S, S, R() * S, R() * S, 0.5 + R() * R() * 2.2, 0.35 + 0.5 * R(), true);
  // Hair lies down the limb, which is -v in both upright projections.
  for (let i = 0; i < 1300; i++) {
    stroke(hair, S, S, R() * S, R() * S, -Math.PI / 2 + (R() - 0.5) * 1.3, 14 + 26 * R(), 0.62, 0.20, 0.45 + 0.5 * R(), (R() - 0.5) * 0.09, true);
  }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const o = y * S + x, q = (y >> 1) * h + (x >> 1);
    // Veins: the zero line of a warped noise. It wanders, forks and fades.
    const ux = (x + Math.round((wx[q] - 0.5) * S * 0.16) + S) % S, uy = (y + Math.round((wy[q] - 0.5) * S * 0.16) + S) % S;
    const v = Math.abs(ridge[uy * S + ux] - 0.5);
    const vein = (1 - ss(0.0, 0.055, v)) * ss(0.42, 0.60, gate[q]);
    out[o * 4] = clamp01((blot[o] - 0.5) * 2.1 + 0.5) * 255;
    out[o * 4 + 1] = vein * 255;
    out[o * 4 + 2] = spots[o] * 255;
    out[o * 4 + 3] = hair[o] * 255;
  }
  return out;
}

/** RG relief gradient, B stubble, A blood (above 128) or bruise (below). */
function paintFace(W, H) {
  const n = W * H;
  const relief = new Float32Array(n), stub = new Float32Array(n), blood = new Float32Array(n);
  const R = rng(1999);
  const X = (x) => ((x - FACE_UV.x0) / FACE_UV.w) * W;
  const Y = (y) => ((y - FACE_UV.y0) / FACE_UV.h) * H;
  const M = W / FACE_UV.w;                       // pixels per metre
  const line = (layer, x, y, ang, len, r0, r1, a, curl) => stroke(layer, W, H, X(x), Y(y), ang, len * M, r0 * M, r1 * M, a, curl / M, false);

  // Stubble: beard, moustache and up the jaw, thinning toward the cheeks. Each
  // hair is a dark fleck and a little bump beside a shadow.
  for (let i = 0; i < 17000; i++) {
    const x = (R() * 2 - 1) * 0.58, y = 1.56 + R() * 0.86;
    const ax = Math.abs(x);
    let p = 1 - ss(0.0, 0.34, y - MOUTH_Y - 0.02 + 0.10 * ss(0.25, 0.5, ax));     // up the lip
    p *= 1 - 0.55 * ss(0.36, 0.56, ax);
    if (Math.abs(y - MOUTH_Y) < 0.066 && ax < 0.40) p = 0;                        // not on the lips
    if (R() > p) continue;
    const a = -Math.PI / 2 + (x > 0 ? 0.55 : -0.55) * ax * 2 + (R() - 0.5) * 0.9;
    const len = 0.004 + 0.008 * R();
    line(stub, x, y, a, len, 0.0009, 0.0006, 0.45 + 0.50 * R(), 0);
  }
  // The undergrowth of the brows and the moustache, that the real hairs stand
  // up out of.
  for (let i = 0; i < 2600; i++) {
    const s = R() < 0.5 ? -1 : 1, t = R();
    if (i & 1) {
      const ax = 0.080 + 0.440 * t, yb = 3.050 + 0.030 * Math.sin((ax - 0.08) * 6.2) - 0.03 * ss(0.40, 0.55, ax);
      const a = 1.15 - 1.35 * t + (R() - 0.5) * 0.8;
      line(stub, s * ax, yb + (R() + R() - 1) * 0.045 * (1 - 0.5 * t), s > 0 ? a : Math.PI - a, 0.028, 0.0013, 0.0007, 0.6 + 0.4 * R(), 0);
    } else {
      const ax = 0.015 + 0.345 * t, a = -1.45 + 1.0 * (ax / 0.33) + (R() - 0.5) * 0.6;
      line(stub, s * ax, MOUTH_Y + 0.080 + 0.165 * R() * (1 - ax * 1.6), s > 0 ? a : Math.PI - a, 0.026, 0.0012, 0.0007, 0.55 + 0.4 * R(), 0);
    }
  }
  // Chest hair above the brow and down the breastbone, longer and finer.
  for (let i = 0; i < 320; i++) {
    const x = (R() + R() - 1) * 0.46, y = 3.06 + 0.13 * R();
    line(stub, x, y, -1.5 + x * 3 + (R() - 0.5) * 2.2, 0.02 + 0.035 * R(), 0.0012, 0.0006, 0.35 + 0.4 * R(), (R() - 0.5) * 40);
  }

  const crease = (x, y, ang, len, w, a, curl) => {
    for (let s = -1; s <= 1; s += 2) line(relief, s * x, y, s > 0 ? ang : Math.PI - ang, len, w, w * 0.3, -a, s * (curl || 0));
  };
  // Crow's feet and the creased, crepey skin under the eyes.
  for (let i = 0; i < 9; i++) {
    const a = -0.75 + i * 0.19 + (R() - 0.5) * 0.08;
    crease(EYE_X + Math.cos(a) * EYE_R * 1.25, EYE_Y + Math.sin(a) * EYE_R * 1.05, a * 0.8, 0.05 + 0.05 * R(), 0.0036, 0.9, (R() - 0.5) * 4);
  }
  for (let i = 0; i < 16; i++) {
    const t = -1 + (2 * i) / 15;
    crease(EYE_X + t * 0.14, EYE_Y - EYE_R * (1.12 + 0.10 * R()) + 0.05 * t * t, -0.5 * t - 1.1 * Math.sign(t || 1) * 0.3, 0.030 + 0.030 * R(), 0.0026, 0.6, 0);
    crease(EYE_X - 0.13 + 0.26 * R(), EYE_Y - EYE_R * (1.35 + 0.45 * R()), 0.15 * (R() - 0.5) - 0.12, 0.05 + 0.05 * R(), 0.0026, 0.5, -3);
  }
  // Frown lines between the brows, and across the top of the chest.
  for (let i = 0; i < 5; i++) crease(0.014 + 0.016 * i, 2.955 + 0.006 * i, 1.52 - 0.05 * i, 0.10 + 0.03 * R(), 0.0036, 0.9, 0);
  for (let i = 0; i < 3; i++) for (let k = 0; k < 5; k++) {
    line(relief, -0.34 + k * 0.13 + 0.05 * R(), 3.112 + i * 0.026 + 0.012 * R(), (R() - 0.5) * 0.30, 0.10 + 0.10 * R(), 0.0036, 0.0016, -(0.30 + 0.30 * R()), (R() - 0.5) * 4);
  }
  // Lips: vertical splits, some of them down to blood.
  for (let i = 0; i < 120; i++) {
    const x = (R() * 2 - 1) * 0.40, up = R() < 0.5;
    const len = 0.022 + 0.030 * R();
    line(relief, x, MOUTH_Y + (up ? 0.004 : -0.004), (up ? 1 : -1) * Math.PI / 2 + (R() - 0.5) * 0.35, len, 0.0026, 0.0012, -0.9, 0);
    if (R() < 0.13) line(blood, x, MOUTH_Y + (up ? 0.006 : -0.006), (up ? 1 : -1) * Math.PI / 2, len * 0.8, 0.0034, 0.0012, 0.95, 0);
  }
  for (let i = 0; i < 90; i++) {        // the pleated skin round a mouth
    const x = (R() * 2 - 1) * 0.42, up = R() < 0.55;
    line(relief, x, MOUTH_Y + (up ? 0.078 : -0.080), (up ? 1 : -1) * (Math.PI / 2 - x * 0.9 * (up ? 1 : 1)), 0.03 + 0.04 * R(), 0.0026, 0.0012, -0.45, 0);
  }
  // Broken capillaries on the wings and tip of the nose and over the cheeks.
  const thread = (x, y, r, k, sign) => {
    for (let i = 0; i < k; i++) {
      let a = R() * Math.PI * 2, px = x + (R() - 0.5) * r, py = y + (R() - 0.5) * r;
      for (let s = 0; s < 3; s++) {
        const len = 0.012 + 0.022 * R();
        line(blood, px, py, a, len, 0.0015, 0.0010, sign * (0.35 + 0.35 * R()), (R() - 0.5) * 60);
        px += Math.cos(a) * len; py += Math.sin(a) * len; a += (R() - 0.5) * 1.6;
      }
    }
  };
  for (let s = -1; s <= 1; s += 2) { thread(s * 0.09, 2.455, 0.10, 26, 1); thread(s * 0.38, 2.57, 0.20, 46, 1); thread(s * EYE_X, EYE_Y - 0.19, 0.18, 26, -1); }
  thread(0, 2.50, 0.08, 14, 1);
  // Stretch marks low on the flanks of the belly.
  for (let i = 0; i < 70; i++) {
    const s = R() < 0.5 ? -1 : 1, x = s * (0.30 + 0.28 * R()), y = 1.60 + 0.22 * R();
    const a = Math.PI / 2 + s * (0.35 + 0.3 * R()), len = 0.05 + 0.08 * R();
    line(relief, x, y, a, len, 0.0050, 0.0020, -0.55, s * 2);
    line(blood, x, y, a, len, 0.0045, 0.0018, 0.45, s * 2);
  }
  // One long badly stitched scar, cheek to chin, on his right.
  {
    let x = -0.455, y = 2.640, a = -1.30;
    for (let i = 0; i < 15; i++) {
      const len = 0.034;
      line(relief, x, y, a, len, 0.0050 + 0.0025 * R(), 0.0050, 0.6 + 0.3 * R(), 0);
      line(relief, x, y, a, len, 0.0022, 0.0022, -0.7, 0);
      line(blood, x, y, a, len, 0.0060, 0.0060, 0.22 + 0.12 * R(), 0);
      if (i % 2 === 0) {
        const c = a + Math.PI / 2 + (R() - 0.5) * 0.4;
        line(relief, x - Math.cos(c) * 0.022, y - Math.sin(c) * 0.022, c, 0.044, 0.0026, 0.0026, -0.8, 0);
        line(stub, x - Math.cos(c) * 0.022, y - Math.sin(c) * 0.022, c, 0.004, 0.0030, 0.0030, 0.6, 0);
        line(stub, x + Math.cos(c) * 0.020, y + Math.sin(c) * 0.020, c, 0.004, 0.0030, 0.0030, 0.6, 0);
      }
      x += Math.cos(a) * len; y += Math.sin(a) * len; a += (R() - 0.42) * 0.22;
    }
  }
  // Sores and old blemishes, raised.
  for (let i = 0; i < 26; i++) {
    const x = (R() * 2 - 1) * 0.55, y = 1.62 + 1.5 * R(), r = 0.003 + 0.006 * R();
    dab(relief, W, H, X(x), Y(y), r * M, 0.9, false);
    dab(blood, W, H, X(x), Y(y), r * M * 1.6, 0.6, false);
  }

  // Coarse open pores, biggest on the nose.
  for (let i = 0; i < 1500; i++) {
    const nose = R() < 0.45;
    const x = nose ? (R() + R() - 1) * 0.15 : (R() * 2 - 1) * 0.5, y = nose ? 2.41 + 0.22 * R() : 2.34 + 0.42 * R();
    const o = Math.round(Y(y)) * W + Math.round(X(x));
    relief[o] -= 0.9; relief[o + 1] -= 0.5; relief[o + W] -= 0.5;
  }

  const out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) relief[i] += stub[i] * 0.45;
  gradientBytes(relief, W, H, 1.0, out, false);
  for (let i = 0; i < n; i++) { out[i * 4 + 2] = clamp01(stub[i]) * 255; out[i * 4 + 3] = 128 + clamp01(Math.abs(blood[i])) * 127 * Math.sign(blood[i]); }
  return out;
}

/** Plain weave: RG gradient, B gap between threads, A wear. */
function paintWeave(S) {
  const H = new Float32Array(S * S), gap = new Float32Array(S * S);
  const wear = noiseTile(S, [[4, 1], [9, 0.7], [33, 0.5]], 61);
  const T = 16;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = (x / S) * T, v = (y / S) * T;
    const cu = u | 0, cv = v | 0, fu = u - cu - 0.5, fv = v - cv - 0.5;
    const over = (cu + cv) & 1;
    // Whichever thread is on top is a little barrel; the other dives under it.
    const a = over ? Math.cos(fu * 2.7) * (0.72 + 0.28 * Math.cos(fv * 3.14)) : Math.cos(fv * 2.7) * (0.72 + 0.28 * Math.cos(fu * 3.14));
    const o = y * S + x;
    H[o] = a + (wear[o] - 0.5) * 0.4;
    gap[o] = 1 - ss(0.12, 0.60, a);
  }
  const out = new Uint8Array(S * S * 4);
  gradientBytes(H, S, S, 1.6, out, true);
  for (let i = 0; i < S * S; i++) { out[i * 4 + 2] = gap[i] * 255; out[i * 4 + 3] = wear[i] * 255; }
  return out;
}

/** Left half: the white of the eye seen from the front. Right half: two irises
 *  unrolled, angle across and radius up. RGB colour, A height for the relief. */
function paintEye(W, H) {
  const out = new Uint8Array(W * H * 4);
  const R = rng(808);
  const S = H;                                    // the sclera is S x S
  const red = new Float32Array(S * S);
  const mott = noiseTile(S, [[4, 1], [9, 0.8], [21, 0.5]], 81);
  // Vessels crawl in from the corners toward the iris and fork as they go.
  const vessel = (x, y, a, len, r, dep) => {
    let px = x, py = y;
    const n = Math.ceil(len / 3);
    for (let i = 0; i < n; i++) {
      const cx = px / S - 0.5, cy = py / S - 0.5, d = Math.hypot(cx, cy);
      if (d < 0.235) return;
      dab(red, S, S, px, py, r * (1 - (0.6 * i) / n), 0.95 - 0.35 * dep * 0.4 - (0.45 * i) / n, false);
      a += (R() - 0.5) * 0.75;
      const home = Math.atan2(-cy, -cx);
      a += Math.sin(home - a) * 0.10;
      px += Math.cos(a) * 3; py += Math.sin(a) * 3;
      if (dep < 2 && R() < 0.13) vessel(px, py, a + (R() < 0.5 ? 0.7 : -0.7), len * (0.35 + 0.3 * R()), r * 0.65, dep + 1);
    }
  };
  for (let i = 0; i < 46; i++) {
    const s = R() < 0.5 ? 0 : Math.PI, a = s + (R() - 0.5) * 1.9;
    vessel(S / 2 + Math.cos(a) * S * 0.485, S / 2 + Math.sin(a) * S * 0.485, a + Math.PI + (R() - 0.5) * 0.5, S * (0.10 + 0.22 * R()), 1.0 + 0.7 * R(), 0);
  }
  const put = (o, r, g, b, a) => { out[o] = clamp01(r) * 255; out[o + 1] = clamp01(g) * 255; out[o + 2] = clamp01(b) * 255; out[o + 3] = clamp01(a) * 255; };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const cx = x / S - 0.5, cy = y / S - 0.5, d = Math.hypot(cx, cy) * 2;
    const v = red[y * S + x], m = mott[y * S + x];
    // Old ivory, yellower and pinker toward the corners.
    const c = ss(0.45, 1.0, d);
    let r = 0.80 + 0.04 * m, g = 0.745 - 0.16 * c + 0.05 * m, b = 0.66 - 0.22 * c + 0.03 * m;
    r = r + (0.62 - r) * v; g = g + (0.10 - g) * v; b = b + (0.08 - b) * v;
    put((y * W + x) * 4, r, g, b, 0.5);
  }
  // Two irises, because it has odd eyes: one washed-out grey-green, one amber.
  const iw = W - S, ih = H / 2;
  const TONES = [[[0.30, 0.36, 0.30], [0.52, 0.55, 0.42], [0.36, 0.26, 0.12]], [[0.34, 0.17, 0.05], [0.62, 0.38, 0.12], [0.24, 0.09, 0.03]]];
  for (let e = 0; e < 2; e++) {
    const fib = noiseTile(256, [[128, 1], [64, 0.7], [32, 0.5]], 90 + e);
    const big = noiseTile(256, [[16, 1], [8, 0.8]], 95 + e);
    const [lo, hi, ring] = TONES[e];
    for (let y = 0; y < ih; y++) for (let x = 0; x < iw; x++) {
      const t = y / (ih - 1);                                     // 0 pupil, 1 edge
      const u = Math.floor((x / iw) * 256) & 255;
      const wob = Math.floor(4 * Math.sin(t * 9 + u * 0.2));
      const f = fib[(2 * 256) * 3 + ((u + wob + 256) & 255)] * 0.65 + fib[(Math.floor(t * 40) * 256) + u] * 0.35;
      const cr = big[(Math.floor(t * 50) * 256) + u];
      const coll = Math.exp(-(((t - 0.30 - 0.07 * (big[u] - 0.5)) / 0.12) ** 2));   // the frill round the pupil
      const k = clamp01((f - 0.32) * 1.9) * (0.55 + 0.45 * cr) + coll * 0.35;
      const edge = ss(0.72, 1.0, t), inn = 1 - ss(0.0, 0.10, t);
      const o = (((y + e * ih) * W) + S + x) * 4;
      const mixr = (c) => {
        let v = lo[c] + (hi[c] - lo[c]) * k;
        v = v + (ring[c] - v) * coll * 0.55;
        v *= 1 - 0.80 * edge; v *= 1 - 0.55 * inn;
        return v;
      };
      put(o, mixr(0), mixr(1), mixr(2), k);
    }
  }
  return out;
}

// --------------------------------------------------------------- materials ---
const VERT_DECL = /* glsl */`
attribute vec4 aMask;
attribute vec2 aSpec;
varying vec4 vA; varying vec4 vB; varying vec4 vC0; varying vec4 vC1; varying vec4 vC2; varying vec4 vMask;
`;
/** Runs between the morph and the skinning, which is the only moment the
 *  bind-pose normal of a morphed vertex exists. */
const VERT_BIND = /* glsl */`
vec3 bindN = objectNormal;
#include <skinbase_vertex>
#include <skinnormal_vertex>
#ifdef USE_SKINNING
  mat3 b2v = normalMatrix * mat3( skinMatrix );
#else
  mat3 b2v = normalMatrix;
#endif
vA = vec4( position, uv.x ); vB = vec4( bindN, uv.y );
vC0 = vec4( b2v[0], aSpec.x ); vC1 = vec4( b2v[1], aSpec.y ); vC2 = vec4( b2v[2], 0.0 );
#ifdef USE_SKINNING
  // How thin he is here, from whose bones these are: fingers let the sun
  // through, hands and toes some of it, a forearm only at its edges.
  vec4 lean = step( vec4( 12.5 ), skinIndex ) * step( skinIndex, vec4( 18.5 ) )
    + 0.62 * step( vec4( 10.5 ), skinIndex ) * step( skinIndex, vec4( 12.5 ) )
    + 0.55 * step( vec4( 24.5 ), skinIndex ) * step( skinIndex, vec4( 26.5 ) )
    + 0.30 * step( vec4( 8.5 ), skinIndex ) * step( skinIndex, vec4( 10.5 ) );
  vC2.w = dot( lean, skinWeight );
#endif
vMask = aMask;
`;
const FRAG_COMMON = /* glsl */`
varying vec4 vA; varying vec4 vB; varying vec4 vC0; varying vec4 vC1; varying vec4 vC2; varying vec4 vMask;
vec3 gGrad = vec3( 0.0 );
float gRough = 0.5;
float gAO = 1.0;
float gGloss = 0.0;
/** Projection along the three bind axes; a plane that contributes nothing is
 *  not sampled. Gradients are taken outside the branches, where they are legal. */
vec4 project3( sampler2D t, vec3 p, vec3 n, float s, out vec3 g ) {
  p *= s;
  vec3 dx = dFdx( p ), dy = dFdy( p );
  vec3 w = n * n; w = max( w * w - 0.012, 0.0 ); w /= ( w.x + w.y + w.z );
  vec4 r = vec4( 0.0 ); g = vec3( 0.0 );
  if ( w.x > 0.0 ) { vec4 c = textureGrad( t, p.zy, dx.zy, dy.zy ); r += c * w.x; g.zy += ( c.xy - 0.502 ) * w.x; }
  if ( w.y > 0.0 ) { vec4 c = textureGrad( t, p.xz, dx.xz, dy.xz ); r += c * w.y; g.xz += ( c.xy - 0.502 ) * w.y; }
  if ( w.z > 0.0 ) { vec4 c = textureGrad( t, p.xy, dx.xy, dy.xy ); r += c * w.z; g.xy += ( c.xy - 0.502 ) * w.z; }
  return r;
}
`;
/** Replaces three's normal: bind-space normal, minus the summed gradient, taken
 *  to view space by the matrix the vertex shader worked out. */
const FRAG_NORMAL = /* glsl */`
float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;
vec3 bn = normalize( vB.xyz );
vec3 bp = normalize( bn - ( gGrad - bn * dot( gGrad, bn ) ) );
mat3 toView = mat3( vC0.xyz, vC1.xyz, vC2.xyz );
vec3 normal = normalize( toView * bp );
vec3 nonPerturbedNormal = normalize( toView * bn );
`;
const FRAG_AO = /* glsl */`
{
  // Light that has been inside a crease comes out of it redder.
  vec3 ao3 = pow( vec3( max( gAO, 0.02 ) ), AO_TINT );
  reflectedLight.indirectDiffuse *= ao3;
  reflectedLight.directDiffuse *= mix( vec3( 1.0 ), ao3, 0.55 );
  float so = computeSpecularOcclusion( saturate( dot( geometryNormal, geometryViewDir ) ), gAO, material.roughness );
  reflectedLight.indirectSpecular *= so;
  reflectedLight.directSpecular *= mix( 1.0, so, 0.6 );
}
`;
/**
 * Skin lets light in and out again a little way off, and the blue and green of
 * it get lost on the way. Two consequences are worth having and both are here:
 * the shadow edge is soft, and it is soft in RED first. A third shows only where
 * there is little of him to get through: with the sun at his back his fingers
 * light up like a hand held over a torch.
 */
const SKIN_LIGHT = /* glsl */`
uniform float uSweat;
float gThinness = 0.0;
float gOwn = 0.0;
void RE_Direct_Skin( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  float ndl = dot( geometryNormal, directLight.direction );
  vec3 wrap = vec3( 0.50, 0.17, 0.09 );
  vec3 soft = pow( saturate( ( vec3( ndl ) + wrap ) / ( 1.0 + wrap ) ), 1.0 + wrap );
  vec3 irr = saturate( ndl ) * directLight.color;
  reflectedLight.directDiffuse += soft * directLight.color * BRDF_Lambert( material.diffuseContribution );
  #ifdef EMEEM_LIGHT
  if ( MATTER_ON ) {
    // His own body in the way does not count: that is where the light has been.
    vec3 sun = mix( directLight.color, max( gSunOpen, directLight.color ), gOwn );
    float seam = exp( - ndl * ndl * 22.0 ) * 0.17;
    float back = pow( saturate( dot( geometryViewDir, - normalize( directLight.direction + geometryNormal * 0.35 ) ) ), 2.5 ) * 1.15;
    float seep = saturate( 0.28 - ndl ) * 0.40;
    vec3 glow = vec3( 1.0, 0.24, 0.10 ) * ( seam + ( back + seep ) * gThinness * gThinness );
    reflectedLight.directDiffuse += glow * sun * ( 0.35 + material.diffuseContribution ) * RECIPROCAL_PI;
  }
  #endif
  vec3 spec = BRDF_GGX_Multiscatter( directLight.direction, geometryViewDir, geometryNormal, material );
  // Oil and sweat lie on top as a second, much tighter lobe.
  PhysicalMaterial film = material; film.roughness = max( 0.09, material.roughness * 0.42 );
  spec += BRDF_GGX_Multiscatter( directLight.direction, geometryViewDir, geometryNormal, film ) * gGloss;
  reflectedLight.directSpecular += irr * spec;
}
#undef RE_Direct
#define RE_Direct RE_Direct_Skin
`;

const SKIN_PARS = /* glsl */`
uniform sampler2D tPores; uniform sampler2D tMacro; uniform sampler2D tFace;
uniform float uWet; uniform float uFlush; uniform float uVein;
`;
const SKIN_BODY = /* glsl */`
{
  vec3 P = vA.xyz, Nb = normalize( vB.xyz );
  float moist = vC1.w, face = vMask.z, oil = vMask.y;
  vec3 gp, gm;
  vec4 pores = project3( tPores, P, Nb, 3.25, gp );
  vec4 macro = project3( tMacro, P, Nb, 0.667, gm );
  vec4 fm = texture2D( tFace, vec2( vA.w, vB.w ) );
  // The face map is thrown on from the front, so where the skin turns away -
  // over the top of the chest, round the flanks - it would smear into dashes.
  float flat_ = smoothstep( 0.20, 0.55, - Nb.z ) * face;

  vec3 col = diffuseColor.rgb * vColor.rgb;
  // Uneven circulation: sallow here, mottled red-violet there.
  float blot = macro.r - 0.5;
  col *= mix( vec3( 0.97, 0.80, 0.82 ), vec3( 1.02, 1.06, 0.98 ), smoothstep( -0.42, 0.34, blot + ( pores.a - 0.5 ) * 0.35 ) );
  // Veins sit under the skin, so they are a tint, not a line; and they rise.
  float vein = macro.g * uVein * ( 1.0 - face * 0.55 );
  col *= mix( vec3( 1.0 ), vec3( 0.74, 0.86, 0.94 ), vein );
  col *= 1.0 - 0.42 * macro.b;
  // Body hair is the same tile laid three times finer, and only where there is any.
  if ( vMask.w > 0.12 ) { vec3 gh; col = mix( col, vec3( 0.060, 0.044, 0.034 ), project3( tMacro, P + 0.31, Nb, 2.3, gh ).a * vMask.w ); }
  col *= 1.0 - 0.30 * pores.b;
  float tint = ( fm.a - 0.502 ) * 2.0 * flat_;
  col *= tint > 0.0 ? mix( vec3( 1.0 ), vec3( 1.02, 0.42, 0.38 ), tint ) : mix( vec3( 1.0 ), vec3( 0.62, 0.62, 0.78 ), - tint );
  col = mix( col, vec3( 0.045, 0.036, 0.032 ), fm.b * flat_ * 0.82 );
  // Rage goes to the face first, and unevenly.
  float hot = uFlush * ( 0.22 + 0.78 * face ) * ( 0.80 + 0.75 * blot );
  col *= mix( vec3( 1.0 ), vec3( 0.98, 0.60, 0.57 ), clamp( hot, 0.0, 1.0 ) );

  // Sweat gathers on the forehead, the nose and the shoulders and runs in
  // tracks; water simply covers everything.
  float track = smoothstep( 0.62 - 0.50 * uSweat, 0.98 - 0.42 * uSweat, macro.r * 0.45 + pores.a * 0.35 + oil * 0.42 ) * uSweat;
  float film = max( max( track, moist ), uWet );
  col *= mix( 1.0, 0.74, uWet ) * ( 1.0 - 0.10 * track );
  diffuseColor.rgb = col;

  gRough = 0.635 - 0.15 * oil + 0.12 * ( pores.a - 0.5 ) + 0.12 * pores.b;
  gRough = mix( gRough, 0.30, track );
  gRough = mix( gRough, 0.20, uWet * 0.9 );
  gRough = mix( gRough, 0.24, moist );
  gGloss = 0.06 * oil + 0.55 * track + 0.7 * uWet + 0.5 * moist;
  gAO = vMask.x;
  gThinness = vC2.w * ( 1.0 - 0.5 * moist );

  float grain = ( 1.0 - 0.70 * moist ) * ( 1.0 - 0.45 * uWet );
  gGrad = gp * 0.80 * grain * ( 0.85 + 0.5 * oil );
  gGrad += vec3( fm.xy - 0.502, 0.0 ) * 1.15 * flat_ * grain;
}
`;

const WAIST = /* glsl */`
{
  vec3 P = vA.xyz, Nb = normalize( vB.xyz );
  vec3 gp, gm;
  vec4 w = project3( tWeave, P, Nb, 9.0, gp );
  vec4 m = project3( tMacro, P, Nb, 0.9, gm );
  // The elastic: a hard edge the mesh is far too coarse to carry, so it is cut
  // here from the same plane the cloth was cut with.
  float wy = P.y - 1.475 - 0.16 * P.z;
  float px = max( fwidth( wy ), 0.0008 );
  // Handed over as coverage, so that the edge is as smooth as any other.
  diffuseColor.a = saturate( 0.5 - wy / px );
  if ( diffuseColor.a <= 0.0 ) discard;
  float band = smoothstep( - 0.071 - px, - 0.071 + px, wy );
  float lip = 1.0 - smoothstep( 0.0, 0.0045 + px, abs( wy + 0.071 ) );
  float hem = 1.0 - smoothstep( 0.0, 0.0028 + px, abs( P.y - 0.915 + 0.02 * ( abs( P.x ) - 0.285 ) ) );
  float stitch = hem * smoothstep( - 0.2, 0.2, sin( ( P.x + P.z ) * 260.0 ) );
  vec3 col = mix( diffuseColor.rgb, uBand, band ) * vColor.rgb;
  col *= 0.62 + 0.62 * m.r;                              // washed, and not lately
  col *= 1.0 - 0.45 * w.b;
  col = mix( col, col * vec3( 1.9, 1.7, 1.5 ) + 0.012, smoothstep( 0.55, 0.85, w.a ) * 0.35 );  // worn pile
  col = mix( col, col * 0.45, lip * 0.7 );
  col = mix( col, vec3( 0.17, 0.12, 0.11 ), stitch * 0.55 );
  float damp = max( uWet, uSweat * smoothstep( 0.45, 0.75, m.r + 0.25 * band ) * 0.6 );
  col *= mix( 1.0, 0.55, damp );
  float rim = 1.0 - saturate( dot( normalize( vViewPosition ), normalize( mat3( vC0.xyz, vC1.xyz, vC2.xyz ) * Nb ) ) );
  col *= 1.0 + 1.1 * rim * rim * rim * ( 1.0 - damp );   // fuzz catches light edge-on
  diffuseColor.rgb = col;
  gRough = mix( 0.93, 0.42, damp );
  gAO = vMask.x * ( 1.0 - 0.35 * w.b );
  gGrad = gp * mix( 0.85, 0.25, band );
  gGrad.y += band * 0.50 * sin( wy * 560.0 ) * ( 1.0 - smoothstep( 0.002, 0.008, px ) );
  gGrad.y -= lip * 0.7;
}
`;

/** A tuft: `vHair` is across it, along it, which one it is, and how many hairs.
 *  Close to, every hair is drawn; once they are thinner than a pixel the tuft
 *  turns into the average of itself, so at a distance it is a soft dark mass
 *  and not a scatter of dots. */
const HAIR_BODY = /* glsl */`
{
  float seed = floor( vHair.z + 0.5 ), n = floor( vHair.w + 0.5 ), v = vHair.y;
  float x = ( vHair.x * 0.5 + 0.5 ) * n;
  float id = min( floor( x ), n - 1.0 ), px = max( fwidth( vHair.x ) * 0.5 * n, 1e-4 );
  vec3 h = fract( sin( vec3( 12.9898, 78.233, 39.425 ) * ( id + 1.0 ) + seed * vec3( 4.1414, 2.6563, 7.1713 ) ) * 4375.85 );
  // Longest in the middle, so a tuft comes to a point.
  float side = ( id + 0.5 ) / n * 2.0 - 1.0;
  float t = v / ( ( 0.60 + 0.40 * h.x ) * ( 1.0 - 0.38 * side * side ) );
  float w = 0.24 * ( 1.0 - 0.80 * t * t ) * smoothstep( - 0.02, 0.10, v );
  float off = ( h.y - 0.5 ) * 0.42 + ( h.z - 0.5 ) * 0.34 * t * t;
  float fine = clamp( ( w - abs( x - id - 0.5 - off ) ) / px + 0.5, 0.0, 1.0 );
  float mean = 0.78 * smoothstep( - 0.05, 0.15, v ) * ( 1.0 - smoothstep( 0.45, 1.0, v ) ) * ( 1.0 - vHair.x * vHair.x * vHair.x * vHair.x );
  float a = mix( fine * ( 1.0 - smoothstep( 0.86, 1.0, t ) ), mean, smoothstep( 0.35, 1.1, px ) );
  if ( a < 0.01 ) discard;
  // One in ten has gone grey, and none of them is quite the same brown.
  vec3 col = mix( vec3( 0.024, 0.017, 0.013 ) * ( 0.7 + 0.9 * h.z ), vec3( 0.20, 0.185, 0.165 ), step( 0.90, fract( h.x * 7.3 + h.y ) ) );
  col = mix( col, vec3( 0.028, 0.022, 0.018 ), smoothstep( 0.35, 1.1, px ) );
  diffuseColor = vec4( col * mix( 0.55, 1.0, v ) * ( 1.0 - 0.45 * uWet ), a );
}
`;

const EYE_VERT = /* glsl */`
attribute vec4 aEye; varying vec4 vEye;
`;
const EYE_FRAG = /* glsl */`
{
  vec3 e = normalize( vEye.xyz );
  float right = step( 0.5, vEye.w );
  float th = acos( clamp( - e.z, - 1.0, 1.0 ) );
  const float IR = 0.445;
  vec4 white = texture2D( tEye, vec2( ( e.x * 0.5 + 0.5 ) * 0.5, e.y * 0.5 + 0.5 ) );
  // Unrolled iris, dilated by sliding the inner edge of the strip outward.
  float ang = atan( e.y, e.x ) / 6.2831853 + 0.5;
  float t = clamp( ( th - uPupil ) / ( IR - uPupil ), 0.0, 1.0 );
  vec4 iris = textureLod( tEye, vec2( 0.5 + ( 0.004 + 0.992 * ang ) * 0.5, ( 0.02 + 0.96 * t ) * 0.5 + 0.5 * right ), 0.0 );
  float px = max( fwidth( th ), 0.004 );
  float inIris = 1.0 - smoothstep( IR - px - 0.022, IR + px + 0.010, th );
  float inPupil = 1.0 - smoothstep( uPupil - px, uPupil + px, th );
  vec3 col = white.rgb;
  // Bloodshot: the texture is the worst it gets, and this lets it through.
  float veins = saturate( ( col.r - col.g ) * 2.2 - 0.08 );
  col = mix( vec3( 0.80, 0.745, 0.66 ), col, 0.45 + 0.55 * uBlood );
  col *= mix( vec3( 1.0 ), vec3( 1.0, 0.70, 0.64 ), uBlood * 0.55 * smoothstep( 0.55, 1.35, th ) + veins * uBlood * 0.25 );
  col = mix( col, iris.rgb * iris.rgb * 1.55, inIris );
  col = mix( col, vec3( 0.006 ), inPupil );
  // The lid shades the top of the ball. Without this it is a ping-pong ball.
  float elev = asin( clamp( e.y * cos( uGaze ) - e.z * sin( uGaze ), - 1.0, 1.0 ) );
  float lid = smoothstep( 0.0, 0.42, uLids.x - elev ) * smoothstep( 0.0, 0.26, elev + uLids.y );
  gAO = 0.22 + 0.78 * lid;
  gAO *= mix( 1.0, 0.55, smoothstep( 0.75, 1.15, abs( asin( clamp( e.x, - 1.0, 1.0 ) ) ) ) );
  diffuseColor.rgb = col * mix( vec3( 1.0, 0.80, 0.76 ), vec3( 1.0 ), smoothstep( 0.1, 0.8, gAO ) );
  gRough = mix( 0.34, 0.55, inIris );
  // The iris is a shallow dish behind the cornea, lit from the far side.
  gGrad = vec3( e.xy, 0.0 ) * inIris * 0.9 + vec3( normalize( e.xy + 1e-4 ) * ( iris.a - 0.5 ) * 0.25 * inIris, 0.0 );
  // What little light comes back out of a pupil comes back red.
  totalEmissiveRadiance += vec3( 0.95, 0.10, 0.035 ) * uShine * ( inPupil + inIris * 0.10 * iris.a );
}
`;

/**
 * @param {object} T three.js namespace
 * @param {object} PAL CONFIG.palette
 * @param {number} aniso anisotropy to ask for
 */
export function buildMaterials(T, PAL, aniso) {
  const textures = [];
  const tex = (data, w, h, wrap) => {
    const t = new T.DataTexture(data, w, h, T.RGBAFormat, T.UnsignedByteType);
    t.wrapS = t.wrapT = wrap ? T.RepeatWrapping : T.ClampToEdgeWrapping;
    t.magFilter = T.LinearFilter; t.minFilter = T.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = aniso; t.colorSpace = T.NoColorSpace;
    t.needsUpdate = true;
    textures.push(t);
    return t;
  };
  const tPores = tex(paintPores(400), 400, 400, true);
  const tMacro = tex(paintMacro(512), 512, 512, true);
  const tFace = tex(paintFace(768, 1024), 768, 1024, false);
  const tWeave = tex(paintWeave(256), 256, 256, true);
  const tEye = tex(paintEye(512, 256), 512, 256, false);

  /** Shared by every material, so one write a frame moves the whole animal. */
  const U = {
    uSweat: { value: 0 }, uWet: { value: 0 }, uFlush: { value: 0 }, uVein: { value: 0.45 },
    uPupil: { value: 0.17 }, uBlood: { value: 0 }, uGaze: { value: 0 }, uLids: { value: new T.Vector2(0.3, 0.3) },
    uShine: { value: 0 }, uGape: { value: 0 },
  };

  const patch = (mat, key, extra, pars, body, light, aoTint) => {
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U, extra);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + VERT_DECL + (key === 'eye' ? EYE_VERT : ''))
        .replace(/#include <skinbase_vertex>\s*#include <skinnormal_vertex>/, VERT_BIND + (key === 'eye' ? 'vEye = aEye;\n' : ''));
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\n#define AO_TINT ' + aoTint + '\n' + FRAG_COMMON + pars)
        .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + (light || ''))
        .replace('#include <color_fragment>', body)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( gRough, 0.05, 1.0 );')
        .replace('#include <normal_fragment_begin>', FRAG_NORMAL)
        .replace('#include <aomap_fragment>', FRAG_AO);
      if (light) {
        sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>', `#if defined( USE_SHADOWMAP ) && defined( EMEEM_LIGHT ) && NUM_DIR_LIGHT_SHADOWS > 0
          gOwn = ownShade( vDirectionalShadowCoord[ 0 ].xyz );
        #endif
        #include <lights_fragment_begin>`);
      }
    };
    mat.customProgramCacheKey = () => 'protector-' + key;
    return mat;
  };

  const skin = patch(new T.MeshPhysicalMaterial({
    // sRGB 0.70, 0.53, 0.45: a pale man who has been indoors.
    color: new T.Color().setRGB(0.695, 0.530, 0.450, T.SRGBColorSpace), vertexColors: true,
    roughness: 0.55, metalness: 0, ior: 1.40, specularIntensity: 1,
  }), 'skin', { tPores: { value: tPores }, tMacro: { value: tMacro }, tFace: { value: tFace } },
  SKIN_PARS, BUILD.text ? SKIN_BODY + BUILD.text.SKIN_CLOSE : SKIN_BODY, SKIN_LIGHT, 'vec3( 0.78, 1.10, 1.22 )');

  // The palette colour was chosen for a surface that lit itself. As cloth it
  // would be blacker than coal, so it is let out to the darkest a dye gets.
  const cloth = new T.Color(PAL.monster !== undefined ? PAL.monster : 0x2b1220).multiplyScalar(1.6).lerp(new T.Color(0x1d1712), 0.35);
  const shorts = patch(new T.MeshStandardMaterial({ color: cloth.clone(), vertexColors: true, roughness: 0.95, metalness: 0, alphaToCoverage: true }),
    'cloth', { tWeave: { value: tWeave }, tMacro: { value: tMacro }, uBand: { value: cloth.clone().multiplyScalar(1.7) } },
    'uniform sampler2D tWeave; uniform sampler2D tMacro; uniform vec3 uBand; uniform float uWet; uniform float uSweat;\n', WAIST, '', 'vec3( 1.0 )');

  const mouth = patch(new T.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.25, metalness: 0, ior: 1.5 }),
    'mouth', {}, 'uniform float uGape;\n', /* glsl */`
{
  diffuseColor.rgb *= vColor.rgb;
  // Daylight gets as far in as the lips let it.
  float in_ = saturate( ( vA.z + 0.66 ) * 3.0 );
  gAO = clamp( mix( 0.34, 0.95, uGape ) - in_ * mix( 0.9, 0.55, uGape ), 0.06, 1.0 );
  gRough = 0.24;
}`, '', 'vec3( 0.75, 1.1, 1.15 )');

  const eye = patch(new T.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.35, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.045,
  }), 'eye', { tEye: { value: tEye } }, 'varying vec4 vEye; uniform sampler2D tEye; uniform float uPupil; uniform float uBlood; uniform float uGaze; uniform vec2 uLids; uniform float uShine;\n',
  EYE_FRAG, '', 'vec3( 0.85, 1.05, 1.1 )');

  // Blended, not cut out: it has to be soft on a phone with no antialiasing, and
  // it is all one colour, so it does not matter which hair is drawn first.
  const hair = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0, transparent: true, depthWrite: false });
  hair.onBeforeCompile = (sh) => {
    sh.uniforms.uWet = U.uWet;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aHair; varying vec4 vHair;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHair = aHair;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vHair; uniform float uWet;')
      .replace('#include <color_fragment>', HAIR_BODY)
      // A tuft is mostly gaps. Give it the shine of a solid sheet and the shine is
      // all there is: black hair goes grey under an open sky.
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        material.specularColor *= 0.3; material.specularColorBlended *= 0.3; material.specularF90 *= 0.3;`);
  };
  hair.customProgramCacheKey = () => 'protector-hair';

  const frame = new T.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.30, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.12 });
  frame.onBeforeCompile = (sh) => {
    // The only pale thing in this mesh is the tape, and tape does not shine.
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <roughnessmap_fragment>', 'float tape = smoothstep( 0.10, 0.25, vColor.r ); float roughnessFactor = mix( roughness, 0.92, tape );')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= 1.0 - tape;');
  };
  frame.customProgramCacheKey = () => 'protector-frame';

  /**
   * Smoked glass. The tint and the reflection are composited separately: the
   * tint covers what is behind it, the reflection ADDS to it, so a bright sky
   * can slide across the lens without ever painting the eye out - and it is held
   * off the middle of the lens, where the eye is.
   */
  const lens = new T.MeshPhysicalMaterial({
    color: 0x0b0a0d, roughness: 0.06, metalness: 0, ior: 1.75, transparent: true, opacity: 0.30, depthWrite: false, premultipliedAlpha: true,
  });
  lens.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vLens;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLens = uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vLens;')
      .replace('#include <opaque_fragment>', /* glsl */`
        float mid = exp( - dot( vLens * vec2( 1.0, 1.15 ), vLens * vec2( 1.0, 1.15 ) ) * 9.0 );
        vec3 glint = totalSpecular * mix( 1.0, 0.30, mid );
        float tintA = opacity * ( 0.80 + 0.75 * smoothstep( - 0.25, 0.5, vLens.y ) );
        gl_FragColor = vec4( glint + totalDiffuse * tintA, tintA );`)
      .replace('#include <premultiplied_alpha_fragment>', '');
  };
  lens.customProgramCacheKey = () => 'protector-lens';

  const materials = { skin, shorts, mouth, eye, hair, frame, lens };
  return {
    ...materials, uniforms: U,
    dispose() { for (const t of textures) t.dispose(); for (const k in materials) materials[k].dispose(); },
  };
}
