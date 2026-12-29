/**
 * entities/handSkinMaps.js
 *
 * What the hand's skin looks like: the textures, and the light in them.
 *
 * Nothing here is a photograph. The model ships with a flat grey material, so
 * every texel is painted once at load by walking the mesh's own triangles
 * through UV space and asking, at each point, what part of a hand this is - how
 * far from which knuckle, back or palm, over a vein or over a tendon. Painting
 * from the 3D position rather than in UV space is what lets a crease run
 * straight across the seam where the two halves of the unwrap meet.
 *
 * Three maps come out: colour (with "how thin is the flesh here" in alpha),
 * a surface map (occlusion / roughness / unused / nail mask) and the normal map
 * derived from a height field in real metres. A fourth, small and tiling, carries
 * the pores; at chase distance it mips away to nothing and costs nothing.
 */

const SIZE = 1024;
const PORE_SIZE = 256;
/** Pore tile repeats across the unwrap; one repeat is about 15mm of hand. */
const PORE_REPEAT = 22;

const MM = 0.001;

/** Where the five nails live in the unwrap. The old wrist cap's empty corner. */
export const NAIL_UV = { u: 0.02, v: 0.02, w: 0.26, h: 0.25 };

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
function smooth(a, b, x) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
/** A bump of width w: 1 at zero, about nothing by 2w. */
function bell(x, w) { const t = x / w; return Math.exp(-t * t); }
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
/** Linear to an sRGB byte, by table: three powers a texel is most of a bake. */
const SRGB = new Uint8Array(4097);
for (let i = 0; i <= 4096; i++) {
  const x = i / 4096;
  SRGB[i] = Math.round(255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055));
}
const toByte = (c) => SRGB[c <= 0 ? 0 : c >= 1 ? 4096 : (c * 4096 + 0.5) | 0];

/** Hashed value noise in 3D, about [-1, 1]. */
function hash(x, y, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1;
}
function noise3(x, y, z) {
  const xi = Math.floor(x); const yi = Math.floor(y); const zi = Math.floor(z);
  let fx = x - xi; let fy = y - yi; let fz = z - zi;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
  const a = hash(xi, yi, zi) * (1 - fx) + hash(xi + 1, yi, zi) * fx;
  const b = hash(xi, yi + 1, zi) * (1 - fx) + hash(xi + 1, yi + 1, zi) * fx;
  const c = hash(xi, yi, zi + 1) * (1 - fx) + hash(xi + 1, yi, zi + 1) * fx;
  const d = hash(xi, yi + 1, zi + 1) * (1 - fx) + hash(xi + 1, yi + 1, zi + 1) * fx;
  return (a * (1 - fy) + b * fy) * (1 - fz) + (c * (1 - fy) + d * fy) * fz;
}

/** Distance from (y, z) to a polyline [y0, z0, y1, z1, ...]. */
function distToLine(y, z, l) {
  let best = 1e9;
  for (let i = 0; i + 3 < l.length; i += 2) {
    const dy = l[i + 2] - l[i];
    const dz = l[i + 3] - l[i + 1];
    let t = ((y - l[i]) * dy + (z - l[i + 1]) * dz) / (dy * dy + dz * dz);
    t = clamp01(t);
    const ey = y - l[i] - dy * t;
    const ez = z - l[i + 1] - dz * t;
    const d = ey * ey + ez * ez;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

/**
 * The veins on the back of the hand, in the model's own (y, z) millimetres:
 * y runs from the fingers (-) to the wrist (+), z from thumb (-) to pinky (+).
 * They rise between the knuckles, join in pairs and run for the wrist, which is
 * the pattern everybody has some version of.
 */
const VEINS = [
  [-22, 36, -4, 30, 12, 27, 30, 19, 52, 15, 78, 13],
  [-24, 17, -8, 19, 6, 23, 14, 26],
  [-20, -4, -4, 1, 14, 0, 32, -5, 56, -6, 78, -4],
  [-4, 1, 8, 10, 14, 26],
  [8, -22, 22, -16, 36, -7],
].map((l) => l.map((v) => v * MM));

/** Palm creases, same plane, seen from below: heart, head and life lines. */
const PALM_LINES = [
  [-16, 49, -21, 38, -24, 24, -27, 10, -33, 2],
  [-2, 46, -8, 30, -11, 14, -14, 0, -15, -15],
  [-15, -15, -6, 0, 8, 9, 24, 12, 38, 9, 46, 6],
].map((l) => l.map((v) => v * MM));

/** Per-texel answer, reused: linear rgb, height (m), roughness, thinness, ao. */
const out = { r: 0, g: 0, b: 0, h: 0, rough: 0, thin: 0, ao: 1, nail: 0 };

/**
 * What the skin is like at a point.
 * @param px,py,pz  bind-space position, metres
 * @param nx,ny,nz  its normal
 * @param f         the finger this triangle hangs off (see `anatomy`)
 */
function paintSkin(px, py, pz, nx, ny, nz, f, A, base) {
  // Back of the hand +1, palm -1. The thumb is turned a quarter round, so each
  // finger judges it against its own dorsal direction once past the knuckle.
  let back = nx;
  let red = 0;
  let h = 0;
  let rough = 0.50;
  let thin = 0.12;
  let ao = 1;
  let pale = 0;
  let blue = 0;

  const ax = px - f.a.x; const ay = py - f.a.y; const az = pz - f.a.z;
  const along = ax * f.dir.x + ay * f.dir.y + az * f.dir.z;
  const onFinger = smooth(-2 * MM, 8 * MM, along);
  const fingerBack = nx * f.dorsal.x + ny * f.dorsal.y + nz * f.dorsal.z;
  back += (fingerBack - back) * onFinger;
  const dorsal = smooth(-0.05, 0.45, back);
  const palmar = smooth(0.05, -0.45, back);

  const n1 = noise3(px * 210, py * 210, pz * 210);
  const n2 = noise3(px * 620 + 7, py * 620, pz * 620);

  // ---- joints: wrinkles over the back, flexion creases on the front, colour
  for (let k = 0; k < f.joints.length; k++) {
    const j = f.joints[k];
    const jx = px - j.p.x; const jy = py - j.p.y; const jz = pz - j.p.z;
    const d = jx * j.d.x + jy * j.d.y + jz * j.d.z;
    if (d > 0.016 || d < -0.016) continue;
    const lat = jx * f.hinge.x + jy * f.hinge.y + jz * f.hinge.z;
    if (dorsal > 0 && j.wrinkle > 0) {
      // Loose skin over the joint, gathered in arcs that bow away from it.
      const bow = d * (1 + (lat * lat) / (0.011 * 0.011) * 0.5) + n1 * 0.7 * MM;
      const s = 0.5 + 0.5 * Math.cos((bow / j.pitch) * Math.PI * 2);
      const mask = bell(d, j.wide) * bell(lat, 0.0085) * dorsal * j.wrinkle;
      const line = Math.pow(s, 4);
      h -= line * mask * 0.30 * MM;
      h += bell(d, j.wide * 0.9) * bell(lat, 0.007) * dorsal * j.wrinkle * 0.45 * MM;
      ao -= line * mask * 0.24;
      red += mask * (0.34 + line * 0.26);
      rough += mask * 0.06;
    }
    if (palmar > 0) {
      const c1 = bell(d - j.off, 0.55 * MM);
      const c2 = j.pair ? bell(d - j.off - 2.6 * MM, 0.5 * MM) * 0.7 : 0;
      const c = (c1 + c2) * palmar;
      h -= c * 0.36 * MM;
      ao -= c * 0.18;
      red += c * 0.42;
      // the flesh either side of a crease stands up a little
      h += bell(Math.abs(d - j.off) - 5 * MM, 3.4 * MM) * palmar * 0.25 * MM;
    }
  }

  // ---- fingertips: full of blood, thin enough to glow, and tight
  const toTip = f.len - along;
  const tip = smooth(17 * MM, 1 * MM, toTip) * onFinger;
  red += tip * (0.42 + 0.38 * palmar);
  thin += onFinger * 0.42 + tip * 0.40;
  rough -= tip * 0.06;
  if (tip > 0 && palmar > 0) {
    // Fingerprint ridges: whorls about the middle of the pad.
    const wx = ax * f.hinge.x + ay * f.hinge.y + az * f.hinge.z;
    const wy = toTip - 9 * MM;
    const rr = Math.sqrt(wx * wx * 1.5 + wy * wy);
    h += Math.sin((rr + n1 * 0.4 * MM) / (0.85 * MM) * Math.PI * 2) * 0.035 * MM * tip * palmar;
  }
  // The soft roll of skin round a nail, and the dark line it makes against it.
  if (dorsal > 0 && toTip < 20 * MM) {
    const w = ax * f.hinge.x + ay * f.hinge.y + az * f.hinge.z;
    const s = w / f.nailHalf;
    const t = (toTip - 6.5 * MM) / (6.8 * MM);
    const edge = Math.pow(Math.pow(Math.abs(s), 3) + Math.pow(Math.abs(t), 3), 1 / 3);
    const fold = toTip > 2 * MM ? 1 : 0;
    h += bell(edge - 1.32, 0.20) * dorsal * fold * 0.34 * MM;
    ao -= bell(edge - 1.04, 0.10) * dorsal * fold * 0.42;
    red += bell(edge - 1.18, 0.24) * dorsal * fold * 0.4;
  }

  // ---- the body of the hand
  const body = 1 - onFinger;
  if (body > 0.01) {
    if (dorsal > 0) {
      const wob = n1 * 1.6 * MM;
      let v = 1e9;
      for (let i = 0; i < VEINS.length; i++) v = Math.min(v, distToLine(py + wob, pz - wob, VEINS[i]));
      const vein = bell(v, 1.7 * MM) * dorsal * body * (0.75 + 0.25 * n1);
      h += vein * 0.62 * MM;
      blue += vein * 0.62;
      // Extensor tendons fan from the wrist to the knuckles.
      let t = 1e9;
      for (let i = 0; i < 4; i++) t = Math.min(t, distToLine(py, pz, A.tendons[i]));
      const cord = bell(t, 2.2 * MM) * dorsal * body * smooth(0.034, -0.020, py);
      h += cord * 0.95 * MM;
      ao -= bell(t - 5.5 * MM, 2.6 * MM) * dorsal * body * smooth(0.022, -0.026, py) * 0.16;
    }
    if (palmar > 0) {
      let l = 1e9;
      for (let i = 0; i < 3; i++) l = Math.min(l, distToLine(py + n1 * MM, pz + n2 * 0.4 * MM, PALM_LINES[i]));
      const c = bell(l, 0.75 * MM) * palmar * body;
      h -= c * 0.4 * MM;
      ao -= c * 0.16;
      red += c * 0.30 + palmar * body * 0.30;
      pale += palmar * body * 0.10 * bell(l - 9 * MM, 8 * MM);
      rough += palmar * body * 0.05;
    }
    // Wrist: bracelet lines on the palm side.
    if (palmar > 0 && py > 0.046) {
      const c = (bell(py - 0.052 + n1 * 0.0006, 0.0006) + bell(py - 0.058 - n1 * 0.0006, 0.0006)) * palmar;
      h -= c * 0.3 * MM;
      ao -= c * 0.2;
    }
  }

  // Knuckle heads: four domes, flushed, with a hollow between each pair. Asked
  // of every texel near the row, whichever finger it belongs to: they straddle
  // the line where hand becomes finger, and must not stop dead at it.
  if (nx > 0 && py < 0.004 && py > -0.062) {
    const up = smooth(-0.05, 0.45, nx);
    for (let i = 0; i < 4; i++) {
      const k = A.knuckles[i];
      const ky = py - k.y - 1.5 * MM;
      const kz = pz - k.z;
      const d = Math.sqrt(ky * ky + kz * kz);
      if (d > 30 * MM) continue;
      const dome = bell(d, 7.5 * MM) * up;
      h += dome * 1.25 * MM;
      red += dome * 0.42;
      if (i < 3) {
        const m = A.knuckles[i + 1];
        const gy = py - (k.y + m.y) * 0.5 + 3 * MM;
        const gz = pz - (k.z + m.z) * 0.5;
        const g = Math.sqrt(gy * gy + gz * gz);
        ao -= bell(g, 6 * MM) * up * 0.22;
      }
    }
  }

  // ---- overall unevenness: nobody's hand is one colour
  red += n1 * 0.13 + 0.10;
  pale += noise3(px * 95 + 31, py * 95, pz * 95) * 0.09;
  h += n2 * 0.05 * MM;
  rough += n1 * 0.035;
  red = clamp01(red);
  blue = clamp01(blue);
  ao = ao < 0.35 ? 0.35 : ao > 1 ? 1 : ao;

  // Blood absorbs green and blue; a vein absorbs red. Multiplicative, so the
  // palette's one skin colour still decides whose hand this is.
  const tone = 1 + pale;
  const cav = 0.62 + 0.38 * ao;
  out.r = base[0] * tone * (1 - red * 0.10) * (1 - blue * 0.26) * cav;
  out.g = base[1] * tone * (1 - red * 0.42) * (1 - blue * 0.10) * cav * cav;
  out.b = base[2] * tone * (1 - red * 0.46) * (1 + blue * 0.04) * cav * cav;
  out.h = h;
  out.rough = rough;
  out.thin = clamp01(thin);
  out.ao = ao;
  out.nail = 0;
}

/** A nail: s runs -1..1 across it, t 0..1 from the cuticle to the free edge. */
function paintNail(s, t, base) {
  const n = noise3(s * 9, 3.1, 0.5) * 0.6 + noise3(s * 21, 8.7, t * 1.5) * 0.4;
  const moon = smooth(1.10, 0.75, Math.hypot(s / 0.60, (t + 0.02) / 0.20));
  const white = smooth(0.885, 0.925, t + s * s * 0.03);
  const side = smooth(0.80, 1.0, Math.abs(s));
  const cuticle = smooth(0.07, 0.0, t);
  const r = base[0] * 1.08; const g = base[1] * 0.93; const b = base[2] * 0.97;
  const w = Math.max(moon * 0.26, white * 0.55);
  const k = (1 - side * 0.35) * (1 - cuticle * 0.35);
  out.r = (r + (0.72 - r) * w) * k;
  out.g = (g + (0.57 - g) * w) * k;
  out.b = (b + (0.43 - b) * w) * k;
  if (t > 1.0001) { out.r *= 0.55; out.g *= 0.42; out.b *= 0.36; }   // the edge, seen from in front
  out.h = n * 0.035 * MM;
  out.rough = 0.17 + white * 0.12 + side * 0.15 + n * 0.02;
  out.thin = 0.5;
  out.ao = 1 - side * 0.3 - cuticle * 0.3;
  out.nail = 1;
}

/** Reduces the solver's fingers to the few vectors the painter asks about. */
function anatomy(fingers, rest, jointIx) {
  const fs = fingers.map((f, i) => {
    const [a, b, c] = f.joints.map((j) => rest[j]);
    const dir = f.end.clone().sub(i === 0 ? b : a).normalize();
    const root = i === 0 ? b : a;
    const mk = (p, from, to, o) => ({ p, d: to.clone().sub(from).normalize(), ...o });
    const thumb = i === 0;
    return {
      a: root,
      dir,
      dorsal: f.dorsal,
      hinge: f.hinge,
      len: f.tipJoint.clone().addScaledVector(f.axis, f.far).sub(root).dot(dir),
      nailHalf: thumb ? 7.4 * MM : (i === 4 ? 4.6 : 5.6) * MM,
      joints: thumb
        ? [mk(b, a, f.end, { wrinkle: 0.35, wide: 5 * MM, pitch: 2.4 * MM, off: 0, pair: false }),
          mk(c, b, f.end, { wrinkle: 0.9, wide: 5 * MM, pitch: 2.0 * MM, off: -0.5 * MM, pair: true })]
        : [mk(a, a, b, { wrinkle: 0, wide: 1, pitch: 1, off: 17 * MM, pair: false }),
          mk(b, a, c, { wrinkle: 1.0, wide: 5.4 * MM, pitch: 2.1 * MM, off: -0.6 * MM, pair: true }),
          mk(c, b, f.end, { wrinkle: 0.62, wide: 3.2 * MM, pitch: 1.7 * MM, off: -0.4 * MM, pair: false })],
    };
  });
  const w = rest[jointIx.wrist];
  const knuckles = [1, 2, 3, 4].map((i) => rest[fingers[i].joints[0]]);
  return {
    fingers: fs,
    knuckles,
    tendons: knuckles.map((k, i) => [k.y, k.z, w.y, w.z + (i - 1.5) * 3.2 * MM]),
  };
}

/**
 * @param {object} T    the THREE namespace
 * @param {object} geo  the subdivided hand, with a `region` array: per triangle,
 *                      0..4 the finger it belongs to, 5 a nail
 * @returns {{ map, normalMap, surfaceMap, poreMap }}
 */
export function bakeSkinMaps(T, geo, { fingers, rest, jointIx, palette, region }) {
  const N = SIZE;
  const color = new Uint8Array(N * N * 4);
  const surf = new Uint8Array(N * N * 4);
  const height = new Float32Array(N * N);
  const owner = new Uint8Array(N * N);        // 0 empty, 1 skin, 2 nail

  const A = anatomy(fingers, rest, jointIx);
  // The palette's hand is a stylised, almost white peach, picked for flat
  // capsules. Real skin reflects about half of that; the hue is kept.
  const hex = palette.hand;
  const base = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((c) => toLinear(c / 255) * 0.66);

  const P = geo.attributes.position.array;
  const Q = geo.attributes.normal.array;
  const UV = geo.attributes.uv.array;
  const IX = geo.index.array;
  let area3 = 0;
  let areaT = 0;

  for (let t = 0; t < IX.length; t += 3) {
    const a = IX[t]; const b = IX[t + 1]; const c = IX[t + 2];
    const x0 = UV[a * 2] * N; const y0 = UV[a * 2 + 1] * N;
    const x1 = UV[b * 2] * N; const y1 = UV[b * 2 + 1] * N;
    const x2 = UV[c * 2] * N; const y2 = UV[c * 2 + 1] * N;
    const det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(det) < 1e-9) continue;
    const reg = region[t / 3];
    if (reg < 5) {
      const ux = P[b * 3] - P[a * 3]; const uy = P[b * 3 + 1] - P[a * 3 + 1]; const uz = P[b * 3 + 2] - P[a * 3 + 2];
      const vx = P[c * 3] - P[a * 3]; const vy = P[c * 3 + 1] - P[a * 3 + 1]; const vz = P[c * 3 + 2] - P[a * 3 + 2];
      area3 += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      areaT += Math.abs(det);
    }
    const inv = 1 / det;
    // Slightly fat triangles: a texel whose centre is just outside still wants
    // a colour, or bilinear filtering pulls black in along the seam.
    const fat = 1.2 / Math.sqrt(Math.abs(det));
    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2) - 1));
    const maxX = Math.min(N - 1, Math.ceil(Math.max(x0, x1, x2) + 1));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2) - 1));
    const maxY = Math.min(N - 1, Math.ceil(Math.max(y0, y1, y2) + 1));
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5 - x0;
        const py = y + 0.5 - y0;
        const w1 = (px * (y2 - y0) - (x2 - x0) * py) * inv;
        const w2 = ((x1 - x0) * py - px * (y1 - y0)) * inv;
        const w0 = 1 - w1 - w2;
        const low = Math.min(w0, w1, w2);
        if (low < -fat) continue;
        const o = y * N + x;
        if (low < 0 && owner[o]) continue;    // never let a fringe beat a real texel
        if (reg === 5) {
          paintNail(((x + 0.5) / N - NAIL_UV.u) / NAIL_UV.w * 2 - 1, ((y + 0.5) / N - NAIL_UV.v) / NAIL_UV.h, base);
        } else {
          let nx = Q[a * 3] * w0 + Q[b * 3] * w1 + Q[c * 3] * w2;
          let ny = Q[a * 3 + 1] * w0 + Q[b * 3 + 1] * w1 + Q[c * 3 + 1] * w2;
          let nz = Q[a * 3 + 2] * w0 + Q[b * 3 + 2] * w1 + Q[c * 3 + 2] * w2;
          const l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
          nx *= l; ny *= l; nz *= l;
          paintSkin(
            P[a * 3] * w0 + P[b * 3] * w1 + P[c * 3] * w2,
            P[a * 3 + 1] * w0 + P[b * 3 + 1] * w1 + P[c * 3 + 1] * w2,
            P[a * 3 + 2] * w0 + P[b * 3 + 2] * w1 + P[c * 3 + 2] * w2,
            nx, ny, nz, A.fingers[reg], A, base,
          );
        }
        color[o * 4] = toByte(out.r);
        color[o * 4 + 1] = toByte(out.g);
        color[o * 4 + 2] = toByte(out.b);
        color[o * 4 + 3] = Math.round(out.thin * 255);
        surf[o * 4] = Math.round(out.ao * 255);
        surf[o * 4 + 1] = Math.round(clamp01(out.rough) * 255);
        surf[o * 4 + 2] = 0;
        surf[o * 4 + 3] = out.nail ? 255 : 0;
        height[o] = out.h;
        owner[o] = reg === 5 ? 2 : 1;
      }
    }
  }

  // Height to normals. The unwrap is close to true size, so one metres-per-texel
  // figure serves the whole hand.
  const mpt = Math.sqrt(area3 / (areaT || 1));
  const normal = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const o = y * N + x;
      let dx = 0;
      let dy = 0;
      if (owner[o]) {
        const l = x > 0 && owner[o - 1] ? o - 1 : o;
        const r = x < N - 1 && owner[o + 1] ? o + 1 : o;
        const d = y > 0 && owner[o - N] ? o - N : o;
        const u = y < N - 1 && owner[o + N] ? o + N : o;
        if (r > l) dx = (height[r] - height[l]) / ((r - l) * mpt);
        if (u > d) dy = (height[u] - height[d]) / (((u - d) / N) * mpt);
      }
      const k = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      normal[o * 4] = Math.round((-dx * k * 0.5 + 0.5) * 255);
      normal[o * 4 + 1] = Math.round((-dy * k * 0.5 + 0.5) * 255);
      normal[o * 4 + 2] = Math.round((k * 0.5 + 0.5) * 255);
      normal[o * 4 + 3] = 255;
    }
  }

  bleed(owner, [color, surf, normal], N, 6);

  const tex = (data, size, srgb) => {
    const t = new T.DataTexture(data, size, size, T.RGBAFormat, T.UnsignedByteType);
    if (srgb) t.colorSpace = T.SRGBColorSpace;
    t.magFilter = T.LinearFilter;
    t.minFilter = T.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  };
  const poreMap = tex(pores(), PORE_SIZE, false);
  poreMap.wrapS = T.RepeatWrapping;
  poreMap.wrapT = T.RepeatWrapping;
  return {
    map: tex(color, N, true), normalMap: tex(normal, N, false), surfaceMap: tex(surf, N, false), poreMap,
  };
}

/** Grows every island outward so mipmaps never average skin with emptiness. */
function bleed(owner, layers, N, rounds) {
  let edge = [];
  for (let o = 0; o < N * N; o++) {
    if (owner[o]) continue;
    const x = o % N;
    if ((x > 0 && owner[o - 1]) || (x < N - 1 && owner[o + 1]) || (o >= N && owner[o - N]) || (o < N * N - N && owner[o + N])) edge.push(o);
  }
  for (let r = 0; r < rounds; r++) {
    const from = [];
    for (const o of edge) {
      const x = o % N;
      const s = x > 0 && owner[o - 1] ? o - 1
        : x < N - 1 && owner[o + 1] ? o + 1
          : o >= N && owner[o - N] ? o - N
            : o < N * N - N && owner[o + N] ? o + N : -1;
      from.push(s);
    }
    const next = [];
    for (let i = 0; i < edge.length; i++) {
      const o = edge[i];
      const s = from[i];
      if (s < 0 || owner[o]) continue;
      for (const l of layers) for (let k = 0; k < 4; k++) l[o * 4 + k] = l[s * 4 + k];
    }
    for (let i = 0; i < edge.length; i++) if (from[i] >= 0) owner[edge[i]] = 1;
    for (const o of edge) {
      const x = o % N;
      if (x > 0 && !owner[o - 1]) next.push(o - 1);
      if (x < N - 1 && !owner[o + 1]) next.push(o + 1);
      if (o >= N && !owner[o - N]) next.push(o - N);
      if (o < N * N - N && !owner[o + N]) next.push(o + N);
    }
    edge = next;
  }
}

/**
 * The fine grain of skin: little polygons fenced by furrows, with a pore where
 * the furrows meet. Two nearest jittered points give the fence (F2 - F1).
 */
function pores() {
  const N = PORE_SIZE;
  const G = 26;
  const H = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const gx = (x / N) * G;
      const gy = (y / N) * G;
      const ix = Math.floor(gx);
      const iy = Math.floor(gy);
      let f1 = 9;
      let f2 = 9;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const cx = (ix + i + G) % G;
          const cy = (iy + j + G) % G;
          const dx = ix + i + 0.5 + hash(cx, cy, 1) * 0.42 - gx;
          const dy = iy + j + 0.5 + hash(cx, cy, 2) * 0.42 - gy;
          const d = Math.sqrt(dx * dx * 1.3 + dy * dy);
          if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
        }
      }
      H[y * N + x] = smooth(0.0, 0.30, f2 - f1) + 0.25 * (1 - f1);
    }
  }
  const out4 = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const dx = (H[y * N + ((x + 1) % N)] - H[y * N + ((x + N - 1) % N)]) * 0.9;
      const dy = (H[((y + 1) % N) * N + x] - H[((y + N - 1) % N) * N + x]) * 0.9;
      const k = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const o = (y * N + x) * 4;
      out4[o] = Math.round((-dx * k * 0.5 + 0.5) * 255);
      out4[o + 1] = Math.round((-dy * k * 0.5 + 0.5) * 255);
      out4[o + 2] = Math.round((k * 0.5 + 0.5) * 255);
      out4[o + 3] = Math.round(clamp01(H[y * N + x]) * 255);
    }
  }
  return out4;
}

// ------------------------------------------------------------------ shading ---
/**
 * Skin light, on top of the stock standard material.
 *
 * Skin is lit partly from inside: light goes in, wanders, and comes out
 * somewhere else, redder the further it went. Three cheap consequences sell it:
 *   1. the terminator is soft and RED, because red travels furthest - so each
 *      colour channel wraps round the form by its own amount;
 *   2. small bumps are softened in the diffuse, more so in red - so the diffuse
 *      uses a normal part way back to the smooth one, per channel, while the
 *      highlight keeps every pore;
 *   3. thin parts with the sun behind them glow.
 *
 * Patched by string, against chunks this file does not own. If a future three.js
 * renames one of them the whole patch stands down, and the hand is lit as plain
 * skin-coloured plastic instead of failing to compile.
 */
const SCATTER_PARS = /* glsl */`
uniform sampler2D poreMap;
uniform float skinStone;
uniform float skinMean;
/* Red reaches 10mm or so, blue barely one. */
const vec3 SKIN_WRAP = vec3( 0.36, 0.16, 0.10 );
const vec3 SKIN_BLUR = vec3( 0.72, 0.40, 0.22 );
const vec3 SKIN_GLOW = vec3( 1.0, 0.34, 0.17 );

vec3 skinScatter( vec3 sun, vec3 L, vec3 N, vec3 smoothN, vec3 V, vec3 albedo, float thin, float nail, float shade ) {
	float sharp = max( dot( N, L ), 0.0 );
	vec3 nl = mix( vec3( dot( N, L ) ), vec3( dot( smoothN, L ) ), SKIN_BLUR * ( 1.0 - nail ) );
	vec3 soft = max( ( nl + SKIN_WRAP ) / ( 1.0 + SKIN_WRAP ), 0.0 );
	soft *= mix( vec3( 1.0 ), soft, 0.35 );
	/* what the scatter adds beyond the sharp Lambert already in the total */
	vec3 lit = soft * max( vec3( shade ), SKIN_WRAP * 0.7 ) - sharp * shade;
	/* light from behind, through whatever is thin. Squared, because it has to stay
	   in the fingers: a palm is an inch thick, and one that glows is a red glove. */
	float through = pow( saturate( dot( V, - normalize( L + smoothN * 0.35 ) ) ), 3.0 ) * thin * thin * 0.42;
	through += saturate( - dot( smoothN, L ) + 0.15 ) * thin * thin * 0.10;
	return sun * ( lit * albedo + through * SKIN_GLOW * albedo ) * RECIPROCAL_PI;
}
`;

const HOOKS = [
  '#include <normalmap_pars_fragment>', '#include <map_fragment>', '#include <roughnessmap_fragment>',
  '#include <normal_fragment_maps>', '#include <lights_fragment_begin>',
];

/** The average brightness of a picture, in linear light. Sampled; it is a big one. */
function meanLight(tex) {
  const img = tex && tex.image;
  const d = img && img.data;
  if (!d) return 0.42;
  let sum = 0, n = 0;
  for (let i = 0; i + 2 < d.length; i += 4 * 61) {
    sum += 0.2126 * (d[i] / 255) ** 2.2 + 0.7152 * (d[i + 1] / 255) ** 2.2 + 0.0722 * (d[i + 2] / 255) ** 2.2;
    n++;
  }
  return Math.max(0.05, sum / Math.max(1, n));
}

export function patchSkinShader(T, mat, maps) {
  mat.aoMap = maps.surfaceMap;
  mat.aoMapIntensity = 0.9;
  // 0 is skin. Towards 1 the photograph gives up its colour and keeps only its
  // light and dark, measured against its own average, so that the material's
  // colour IS the colour of the hand: a marble one, a bronze one.
  const stone = { value: 0 };
  mat.userData.stone = stone;
  // The picture has empty corners that pull its average down, and the sun here is
  // strong: without the allowance white marble is a hole in the screen.
  const mean = { value: meanLight(maps.map) * 1.75 };
  mat.onBeforeCompile = (shader) => {
    if (!HOOKS.every((h) => shader.fragmentShader.includes(h))) return;
    shader.uniforms.poreMap = { value: maps.poreMap };
    shader.uniforms.skinStone = stone;
    shader.uniforms.skinMean = mean;
    let begin = T.ShaderChunk.lights_fragment_begin;
    // The sun as it would arrive if the hand cast no shadow on ITSELF: the same
    // lookup, biased past the thickness of a hand. A shadow map marks the whole
    // night side of a finger as shadowed, which would cut the soft red
    // terminator off dead - while a tree's shadow must still put it out.
    begin = begin.replace(
      'DirectionalLight directionalLight;',
      'DirectionalLight directionalLight;\n\tvec3 skinSun = vec3( 0.0 );\n\tfloat skinShade = 1.0;',
    );
    const at = begin.indexOf('getDirectionalLightInfo( directionalLight, directLight );');
    if (at > 0) {
      let tail = begin.slice(at);
      tail = tail.replace(
        'getDirectionalLightInfo( directionalLight, directLight );',
        'getDirectionalLightInfo( directionalLight, directLight );\n\t\tskinSun = directLight.color;\n\t\tskinShade = 1.0;',
      );
      tail = tail.replace(
        /directLight\.color \*= (\( directLight\.visible && receiveShadow \) \? getShadow\([^;]*?directionalLightShadow\.shadowBias)([^;]*);/,
        (m, head, rest) => `skinShade = ${head}${rest};\n\t\tskinSun *= ${head} - 0.012${rest};\n\t\tdirectLight.color *= skinShade;`,
      );
      tail = tail.replace(
        /RE_Direct\( directLight,[^;]*;/,
        (m) => `${m}\n\t\treflectedLight.directDiffuse += skinScatter( skinSun, directLight.direction, geometryNormal, nonPerturbedNormal, geometryViewDir, material.diffuseContribution, skinThin, skinNail, skinShade );`,
      );
      begin = begin.slice(0, at) + tail;
    }
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <normalmap_pars_fragment>', `#include <normalmap_pars_fragment>\n${SCATTER_PARS}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
	float skinThin = diffuseColor.a * ( 1.0 - skinStone );
	diffuseColor.a = 1.0;
	float skinLight = dot( sampledDiffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) / skinMean;
	diffuseColor.rgb = mix( diffuseColor.rgb, diffuse * skinLight, skinStone );`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
	totalEmissiveRadiance = mix( totalEmissiveRadiance, emissive * skinLight, skinStone );`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
	float skinNail = texelRoughness.a;
	vec4 pore = texture2D( poreMap, vNormalMapUv * ${PORE_REPEAT.toFixed(1)} );
	roughnessFactor += ( 0.55 - pore.a ) * 0.16 * ( 1.0 - skinNail );`)
      .replace('#include <normal_fragment_maps>', T.ShaderChunk.normal_fragment_maps.replace(
        'mapN.xy *= normalScale;',
        'mapN.xy *= normalScale;\n\tmapN.xy += ( pore.xy * 2.0 - 1.0 ) * 0.38 * ( 1.0 - skinNail );',
      ))
      .replace('#include <lights_fragment_begin>', begin);
  };
  mat.customProgramCacheKey = () => 'emeem-hand-skin';
}
