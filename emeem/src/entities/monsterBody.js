/**
 * entities/monsterBody.js  -  the Protector's flesh, before it has a face.
 *
 * ONE SOLID, NOT A PILE OF CAPSULES. The old rig was a trunk with sausages
 * pushed into it, and every joint was a visible seam. A body reads as alive
 * because the shoulder IS the chest and the thigh IS the hip, so the whole
 * animal is written here as a single signed distance field - lofted trunk,
 * lofted limbs, a dozen muscle and fat masses - blended with a smooth minimum,
 * and the skin is polygonised off its zero surface with surface nets.
 *
 * Everything that has to line up later is a FUNCTION OF BIND-POSE POSITION:
 * the surface, its normal, the ambient occlusion and the skin weights. That is
 * what lets the body be cut into pieces of different density (a fine face, fine
 * hands and feet, a coarse back) and still close perfectly: two meshes that
 * overlap by one cell sit on the same surface, carry the same normal and move
 * with the same bones, so there is no seam to see.
 *
 * Metres at scale 1, feet on y = 0, facing -Z. The body is mirror-symmetric in
 * x and is sampled on one half only; asymmetry is painted on afterwards.
 *
 * This file knows no three.js. It returns plain typed arrays.
 */

export const HIP_Y = 1.40;
export const KNEE_Y = 0.70;
export const ANKLE_Y = 0.13;
export const HIP_X = 0.285;
export const SHOULDER_X = 0.700;
export const SHOULDER_Y = 2.955;
export const UPPER_ARM = 0.72;
export const FOREARM = 0.60;
/** Bind-pose abduction. Arms are MODELLED held off the ribs so that the armpit
 *  is real geometry; the animation then lowers them. */
export const ARM_BIND = 0.50;
const ARM_DX = Math.sin(ARM_BIND);
const ARM_DY = -Math.cos(ARM_BIND);

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
function smoothstep(e0, e1, x) {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}
/** A soft bump. Past three widths it is a hundredth of a millimetre of anything
 *  in here, and most calls are past three widths, so most cost a comparison. */
const gauss = (d, s) => { const q = (d * d) / (s * s); return q > 10 ? 0 : Math.exp(-q); };

/** Polynomial smooth minimum: exact outside the blend band, rounds inside it. */
function smin(a, b, k) {
  const h = k - Math.abs(a - b);
  const m = a < b ? a : b;
  return h > 0 ? m - (h * h) / (4 * k) : m;
}
function smax(a, b, k) {
  const h = k - Math.abs(a - b);
  const m = a > b ? a : b;
  return h > 0 ? m + (h * h) / (4 * k) : m;
}

/** Ellipsoid distance, the usual two-norm approximation: exact on the surface. */
function ellipsoid(x, y, z, cx, cy, cz, rx, ry, rz) {
  const px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz;
  const k0 = Math.sqrt(px * px + py * py + pz * pz);
  const qx = px / rx, qy = py / ry, qz = pz / rz;
  const k1 = Math.sqrt(qx * qx + qy * qy + qz * qz);
  return k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -Math.min(rx, ry, rz);
}

/** Capsule whose radius changes linearly from ra to rb. */
function cone(x, y, z, ax, ay, az, bx, by, bz, ra, rb) {
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const pax = x - ax, pay = y - ay, paz = z - az;
  const t = clamp01((pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz));
  const dx = pax - bax * t, dy = pay - bay * t, dz = paz - baz * t;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - (ra + (rb - ra) * t);
}

// ---------------------------------------------------------------- profiles ---
/**
 * Cross-sections, keyed along a bone. The keys are Catmull-Rom interpolated
 * once into a flat table so that a lookup in the field is two loads and a lerp;
 * the field is evaluated a couple of hundred thousand times at load.
 */
function makeProfile(keys, cols) {
  const N = 96;
  const n = keys.length;
  const lo = keys[0][0];
  const hi = keys[n - 1][0];
  const tab = new Float64Array((N + 1) * cols);
  let i = 0;
  for (let s = 0; s <= N; s++) {
    const t = lo + ((hi - lo) * s) / N;
    while (i < n - 2 && t > keys[i + 1][0]) i++;
    const k1 = keys[i], k2 = keys[i + 1];
    const k0 = keys[i > 0 ? i - 1 : 0], k3 = keys[i + 2 < n ? i + 2 : n - 1];
    const span = k2[0] - k1[0];
    const f = (t - k1[0]) / span;
    // Non-uniform keys: scale the end tangents to this span or a short segment
    // next to a long one overshoots, which on a limb is a visible bulge.
    const s1 = k2[0] - k0[0] > 1e-6 ? span / (k2[0] - k0[0]) : 0;
    const s2 = k3[0] - k1[0] > 1e-6 ? span / (k3[0] - k1[0]) : 0;
    const f2 = f * f, f3 = f2 * f;
    for (let c = 0; c < cols; c++) {
      const a = k1[c + 1], b = k2[c + 1];
      const m1 = (b - k0[c + 1]) * s1, m2 = (k3[c + 1] - a) * s2;
      tab[s * cols + c] = (2 * f3 - 3 * f2 + 1) * a + (f3 - 2 * f2 + f) * m1
        + (3 * f2 - 2 * f3) * b + (f3 - f2) * m2;
    }
  }
  return { tab, cols, lo, hi, inv: N / (hi - lo), N };
}
/** Loft lookup into module scratch; t outside the keys clamps to the ends. */
const _p = new Float64Array(6);
function look(pr, t) {
  let u = (t - pr.lo) * pr.inv;
  if (u < 0) u = 0; else if (u > pr.N) u = pr.N;
  let i = u | 0;
  if (i >= pr.N) i = pr.N - 1;
  const f = u - i;
  const c = pr.cols, T = pr.tab;
  const a = i * c, b = a + c;
  for (let k = 0; k < c; k++) _p[k] = T[a + k] + (T[b + k] - T[a + k]) * f;
}

/**
 * The trunk. y, half-width, front depth, back depth, superellipse power.
 * A power of 2 is an ellipse; a real chest is nearer 2.5, a rounded box.
 *
 * The weight is carried LOW and in FRONT, the way it sits on a big man of
 * sixty: narrow at the collar, slab chest, and a belly that hangs past the
 * waistband. That overhang is also the creature's chin.
 */
const TRUNK = makeProfile([
  [1.06, 0.440, 0.300, 0.340, 2.2],
  [1.24, 0.555, 0.400, 0.430, 2.3],
  [1.42, 0.610, 0.505, 0.430, 2.3],
  [1.56, 0.645, 0.625, 0.395, 2.3],
  [1.74, 0.672, 0.700, 0.375, 2.3],
  [1.94, 0.680, 0.702, 0.365, 2.3],
  [2.14, 0.668, 0.655, 0.370, 2.35],
  [2.36, 0.652, 0.585, 0.395, 2.4],
  [2.58, 0.662, 0.530, 0.430, 2.5],
  [2.78, 0.678, 0.492, 0.450, 2.5],
  [2.94, 0.650, 0.452, 0.445, 2.45],
  [3.07, 0.555, 0.400, 0.415, 2.3],
  [3.17, 0.410, 0.310, 0.350, 2.2],
  [3.24, 0.270, 0.200, 0.260, 2.1],
  // Carried on to a point inside the hump. Stopped short, the edge of its flat
  // top shows through as a ring, and he looks like he is wearing a cap.
  [3.31, 0.130, 0.095, 0.125, 2.1],
  [3.35, 0.030, 0.025, 0.030, 2.0],
], 4);

/** Arm, along the bone from the shoulder: lateral and front-back radii, and
 *  how far the section's centre sits off the bone in each. */
const ARM = makeProfile([
  [-0.06, 0.130, 0.150, -0.020, 0.000],
  [0.04, 0.176, 0.186, -0.004, 0.000],
  [0.16, 0.190, 0.192, 0.012, 0.004],   // deltoid
  [0.30, 0.164, 0.174, 0.006, 0.002],
  [0.44, 0.146, 0.166, 0.000, -0.006],  // biceps in front, triceps behind
  [0.58, 0.130, 0.144, -0.004, -0.002],
  [0.70, 0.116, 0.120, 0.000, 0.006],   // elbow
  [0.80, 0.126, 0.132, 0.006, -0.004],
  [0.90, 0.126, 0.136, 0.008, -0.008],  // forearm belly
  [1.04, 0.106, 0.116, 0.004, -0.004],
  [1.18, 0.080, 0.092, 0.000, 0.000],
  [1.29, 0.062, 0.082, 0.000, 0.000],   // wrist: flat, palm to the thigh
  [1.38, 0.056, 0.090, 0.000, 0.000],
], 4);

/** Leg, keyed by height. */
const LEG = makeProfile([
  [0.06, 0.082, 0.104, 0.000, 0.016],
  [0.14, 0.086, 0.098, 0.000, 0.016],   // ankle
  [0.24, 0.098, 0.110, 0.000, 0.020],
  [0.36, 0.132, 0.148, 0.004, 0.030],
  [0.48, 0.154, 0.176, 0.006, 0.034],   // calf
  [0.60, 0.148, 0.160, 0.002, 0.014],
  [0.71, 0.160, 0.170, 0.000, -0.012],  // knee
  [0.84, 0.188, 0.200, 0.000, -0.008],
  [1.00, 0.226, 0.244, 0.000, 0.000],
  [1.18, 0.258, 0.284, -0.004, 0.008],
  [1.40, 0.262, 0.288, -0.010, 0.012],
], 4);

// ------------------------------------------------------------------- parts ---
/** The trunk alone, x >= 0. Radial distance in the slice, softened over the
 *  dome of the shoulders where the slices shrink fast. */
function trunkDist(x, y, z) {
  const yc = y < TRUNK.lo ? TRUNK.lo : y > TRUNK.hi ? TRUNK.hi : y;
  look(TRUNK, yc);
  const dep = z < 0 ? _p[1] : _p[2];
  const p = _p[3];
  const nx = x / _p[0], nz = Math.abs(z) / dep;
  const rn = Math.pow(Math.pow(nx, p) + Math.pow(nz, p), 1 / p);
  const dy = y - yc;
  const q = Math.sqrt(x * x + z * z);
  let d = rn > 1e-6 ? q * (1 - 1 / rn) : -Math.min(_p[0], dep);
  // Above the collar the slice radius collapses, so horizontal distance runs
  // several times longer than true distance. Rescale or every blend up here
  // balloons.
  if (y > 2.9) d *= 1 - 0.55 * smoothstep(2.9, 3.3, y);
  if (dy !== 0) d = Math.sqrt(Math.max(d, 0) * Math.max(d, 0) + dy * dy) + Math.min(d, 0);
  return d;
}

/** Trunk plus everything that hangs on it. */
function torsoDist(x, y, z) {
  let d = trunkDist(x, y, z);
  // Trapezius: a round cable from the hump of the neck to the point of the
  // shoulder. This slope is most of what says "body" in silhouette.
  d = smin(d, cone(x, y, z, 0.06, 3.17, 0.08, 0.60, 3.02, 0.03, 0.160, 0.105), 0.18);
  // Where a neck ought to start: a low hump, healed over.
  d = smin(d, ellipsoid(x, y, z, 0.000, 3.170, 0.080, 0.330, 0.200, 0.270), 0.22);
  if (y > 1.85) {
    if (z < 0.25) {
      // Pectoral: a flat slab rolling over at its lower edge. Fat and age, and
      // it doubles as the creature's cheek.
      d = smin(d, ellipsoid(x, y, z, 0.300, 2.690, -0.330, 0.290, 0.185, 0.175), 0.11);
    }
    if (z > -0.1) {
      d = smin(d, ellipsoid(x, y, z, 0.330, 2.780, 0.330, 0.240, 0.260, 0.130), 0.12); // scapula
      d = smin(d, ellipsoid(x, y, z, 0.440, 2.420, 0.200, 0.215, 0.360, 0.200), 0.12); // lat
    }
  }
  if (y < 2.3) {
    d = smin(d, ellipsoid(x, y, z, 0.455, 1.660, 0.060, 0.245, 0.170, 0.320), 0.13);   // love handle
    if (z < 0) d = smin(d, ellipsoid(x, y, z, 0.000, 1.690, -0.360, 0.500, 0.190, 0.345), 0.10); // apron
    if (z > 0) d = smin(d, ellipsoid(x, y, z, 0.240, 1.220, 0.260, 0.270, 0.260, 0.240), 0.10);  // seat
  }
  if (z > 0) {
    // The furrow of the spine, and the two erector columns either side of it.
    const band = smoothstep(1.50, 1.75, y) * (1 - smoothstep(2.95, 3.12, y));
    d += band * (0.050 * gauss(x, 0.060) - 0.016 * gauss(x - 0.135, 0.075));
    // Two rolls where the back folds above the hips.
    d += 0.024 * gauss(y - 1.87 - 0.12 * x, 0.052) * smoothstep(0.10, 0.36, x)
      + 0.017 * gauss(y - 2.15 - 0.20 * x, 0.052) * smoothstep(0.18, 0.44, x);
  }
  return d;
}

const NX = -ARM_DY;            // outward normal of the arm, in the x-y plane
const NY = ARM_DX;
/** The arm in its own frame; also leaves t (metres down the bone) in armT[0] -
 *  an array, because a module variable holding a fraction is boxed afresh on
 *  every write and this one is written a million times. */
const armT = new Float64Array(1);
export function armDist(x, y, z) {
  const rx = x - SHOULDER_X, ry = y - SHOULDER_Y;
  const t = rx * ARM_DX + ry * ARM_DY;
  armT[0] = t;
  const u = rx * NX + ry * NY;
  const tc = t < ARM.lo ? ARM.lo : t > ARM.hi ? ARM.hi : t;
  look(ARM, tc);
  const qu = u - _p[2], qv = z - _p[3], qt = t - tc;
  const eu = qu / _p[0], ev = qv / _p[1], et = qt / (0.5 * (_p[0] + _p[1]));
  const rn = Math.sqrt(eu * eu + ev * ev + et * et);
  const q = Math.sqrt(qu * qu + qv * qv + qt * qt);
  let d = rn > 1e-6 ? q * (1 - 1 / rn) : -_p[0];
  // The point of the elbow, behind.
  d = smin(d, ellipsoid(t, u, z, 0.725, 0.004, 0.090, 0.055, 0.045, 0.045), 0.05);
  return d;
}
export const armParam = () => armT[0];

function legDist(x, y, z) {
  const yc = y < LEG.lo ? LEG.lo : y > LEG.hi ? LEG.hi : y;
  look(LEG, yc);
  const qx = x - HIP_X - _p[2], qz = z - _p[3], qy = y - yc;
  const ex = qx / _p[0], ez = qz / _p[1], ey = qy / (0.5 * (_p[0] + _p[1]));
  const rn = Math.sqrt(ex * ex + ez * ez + ey * ey);
  const q = Math.sqrt(qx * qx + qz * qz + qy * qy);
  let d = rn > 1e-6 ? q * (1 - 1 / rn) : -_p[0];
  if (y < 1.0) {
    d = smin(d, ellipsoid(x, y, z, HIP_X, 0.735, -0.155, 0.078, 0.092, 0.046), 0.055); // kneecap
    if (z > 0) d += 0.012 * gauss(y - 0.72, 0.035);                                   // back of the knee
    d += 0.010 * gauss(y - 0.625, 0.028) * smoothstep(0.02, -0.12, z);                 // under the cap
  }
  return d;
}

/**
 * A foot, in its own frame: ankle over the origin, toes toward -Z, `m` the
 * medial direction (toward the other foot is -x here because the frame is the
 * +x leg's).
 */
function footDist(lx, y, z) {
  let d = ellipsoid(lx, y, z, 0.000, 0.080, 0.085, 0.088, 0.088, 0.100);                 // heel
  d = smin(d, cone(lx, y, z, 0.000, 0.135, 0.020, -0.018, 0.068, -0.250, 0.092, 0.066), 0.06);
  d = smin(d, ellipsoid(lx, y, z, 0.050, 0.045, -0.110, 0.070, 0.045, 0.190), 0.05);      // outer edge
  d = smin(d, ellipsoid(lx, y, z, -0.012, 0.052, -0.285, 0.132, 0.054, 0.085), 0.045);    // ball
  if (y < 0.24) {
    d = smin(d, ellipsoid(lx, y, z, -0.086, 0.150, 0.010, 0.030, 0.036, 0.034), 0.035);   // ankle bones
    d = smin(d, ellipsoid(lx, y, z, 0.086, 0.132, 0.026, 0.028, 0.034, 0.032), 0.035);
  }
  if (z < -0.24) {
    // Five toes, big one inside, each knuckled up and turned down at the tip.
    let toe = 1;
    for (let k = 0; k < 5; k++) {
      const tx = TOES[k * 5], tz = TOES[k * 5 + 1], ex = TOES[k * 5 + 2], ez = TOES[k * 5 + 3], r = TOES[k * 5 + 4];
      const a = cone(lx, y, z, tx, r + 0.026, tz, (tx + ex) * 0.5, r + 0.030, (tz + ez) * 0.5, r, r * 0.92);
      const b = cone(lx, y, z, (tx + ex) * 0.5, r + 0.030, (tz + ez) * 0.5, ex, r + 0.004, ez, r * 0.92, r * 0.96);
      const c = smin(a, b, 0.012);
      toe = toe < c ? toe : c;
    }
    d = smin(d, toe, 0.022);
  }
  return d;
}
//             root x, root z, tip x, tip z, radius
const TOES = [
  -0.086, -0.315, -0.092, -0.430, 0.038,
  -0.022, -0.325, -0.024, -0.436, 0.027,
  0.032, -0.320, 0.034, -0.420, 0.025,
  0.078, -0.305, 0.083, -0.394, 0.023,
  0.116, -0.280, 0.124, -0.356, 0.022,
];

/**
 * A hand in ITS frame: t metres down from the wrist, w across the knuckles
 * (negative toward the thumb, which is the front), n out through the back of
 * the hand. Fingers are thick, a little curled and never quite parallel.
 */
//              w root, t root, w mid, t mid, n mid, w tip, t tip, n tip, radius root, radius tip
const FINGERS = [
  -0.092, 0.200, -0.104, 0.310, -0.004, -0.106, 0.402, -0.044, 0.0310, 0.0225,
  -0.032, 0.212, -0.036, 0.334, -0.004, -0.036, 0.440, -0.050, 0.0325, 0.0235,
  0.029, 0.206, 0.034, 0.322, -0.006, 0.036, 0.420, -0.054, 0.0310, 0.0225,
  0.084, 0.190, 0.096, 0.286, -0.008, 0.102, 0.366, -0.050, 0.0270, 0.0200,
];
let handPart = 0; // 0 palm, 1..4 finger, 5 thumb: whichever is nearest
/** Everything past the wrist is this much bigger than it should be. */
export const HAND_S = 1.18;
function handDist(w0, t0, n0) {
  const w = w0 / HAND_S, t = t0 / HAND_S, n = n0 / HAND_S;
  // Carpals and palm: wedge that widens to the knuckles, hollow on the inside.
  let d = ellipsoid(w, t, n, 0.000, 0.020, 0.000, 0.088, 0.085, 0.056);
  d = smin(d, cone(w, t, n, -0.034, 0.060, -0.004, -0.066, 0.190, 0.000, 0.052, 0.042), 0.05);
  d = smin(d, cone(w, t, n, 0.034, 0.060, -0.004, 0.060, 0.178, -0.002, 0.052, 0.038), 0.05);
  d = smin(d, ellipsoid(w, t, n, -0.066, 0.086, -0.028, 0.044, 0.074, 0.038), 0.035);     // thumb pad
  d = smin(d, ellipsoid(w, t, n, 0.062, 0.100, -0.024, 0.036, 0.080, 0.032), 0.035);      // heel of the hand
  let f = 1; let part = 0;
  if (t > 0.13) {
    for (let k = 0; k < 4; k++) {
      const o = k * 10;
      const a = cone(w, t, n, FINGERS[o], FINGERS[o + 1], 0.006, FINGERS[o + 2], FINGERS[o + 3], FINGERS[o + 4], FINGERS[o + 8], FINGERS[o + 8] * 0.86);
      const b = cone(w, t, n, FINGERS[o + 2], FINGERS[o + 3], FINGERS[o + 4], FINGERS[o + 5], FINGERS[o + 6], FINGERS[o + 7], FINGERS[o + 8] * 0.90, FINGERS[o + 9]);
      let c = smin(a, b, 0.012);
      // Knuckle and middle joint stand proud of the shaft.
      c = smin(c, ellipsoid(w, t, n, FINGERS[o], FINGERS[o + 1] - 0.004, 0.020, 0.028, 0.032, 0.024), 0.022);
      c = smin(c, ellipsoid(w, t, n, FINGERS[o + 2], FINGERS[o + 3], FINGERS[o + 4] + 0.008, FINGERS[o + 8] * 0.96, 0.022, FINGERS[o + 8] * 0.86), 0.012);
      if (c < f) { f = c; part = k + 1; }
    }
  }
  const th1 = cone(w, t, n, -0.070, 0.070, -0.020, -0.146, 0.160, -0.040, 0.042, 0.032);
  const th2 = cone(w, t, n, -0.146, 0.160, -0.040, -0.166, 0.262, -0.058, 0.031, 0.024);
  const th = smin(th1, th2, 0.016);
  if (th < f) { f = th; part = 5; }
  handPart = f < d + 0.004 ? part : 0;
  return smin(d, f, 0.018) * HAND_S;
}

// -------------------------------------------------------------- the animal ---
/** Metres inside the skin that the shorts sit proud of it. */
const WAIST_TILT = 0.16;     // the band dips in front, under the belly
const waistY = (z) => 1.475 + WAIST_TILT * z;
const HEM_Y = 0.870;

/** Everything but hands and feet detail; x may be either sign. */
export function bodyDist(xs, y, z) {
  const x = xs < 0 ? -xs : xs;
  let d = 9;
  if (y > 1.0) d = torsoDist(x, y, z);
  else d = Math.max(0, 1.06 - y) + 0.2;
  if (y < 1.55) {
    const l = legDist(x, y, z);
    d = smin(d, l, 0.10);
  }
  // The arm hangs away from the body, so below the shoulder most of the trunk is
  // too far from it to feel it.
  if (y > 1.35 && x > (y > 2.72 ? 0.30 : 0.46 + (2.72 - y) * 0.45)) {
    const a = armDist(x, y, z);
    // A tight blend under the arm so there is a real armpit, a loose one over
    // the top so the deltoid flows into the collar.
    const k = 0.07 + 0.13 * smoothstep(2.72, 3.04, y);
    d = smin(d, a, k);
    // Crease between deltoid and chest, front and back.
    d += 0.011 * gauss(x - 0.60 + (3.0 - y) * 0.10, 0.040) * smoothstep(2.62, 2.80, y) * (1 - smoothstep(2.96, 3.08, y));
  }
  return d;
}

/** The full skin: body, with the hand and foot grown on. */
function skinDist(xs, y, z) {
  const x = xs < 0 ? -xs : xs;
  let d = bodyDist(x, y, z);
  if (y < 0.36) {
    d = smin(d, footDist(x - HIP_X, y, z), 0.045);
    // The sole is cut across the leg and the foot together: cut from the foot
    // alone, the round end of the shin hangs three centimetres out of the heel.
    d = smax(d, 0.004 - y, 0.016);
  }
  if (x > 1.1 && y < 2.05) {
    const rx = x - SHOULDER_X, ry = y - SHOULDER_Y;
    const t = rx * ARM_DX + ry * ARM_DY - (UPPER_ARM + FOREARM);
    if (t > -0.12) d = smin(d, handDist(z, t, rx * NX + ry * NY), 0.030);
  }
  return d;
}

/** Cloth: the hips and thighs, let out a little and cut at the waist and hem. */
function shortsDist(xs, y, z) {
  const x = xs < 0 ? -xs : xs;
  let d = torsoDist(x, y, z);
  // Loose round the thigh and looser toward the hem.
  const l = legDist(x, y, z) - 0.020 - 0.026 * smoothstep(1.15, HEM_Y, y);
  d = smin(d - 0.016, l, 0.09);
  // Cloth hangs in folds: gathers under the elastic, drag lines out from the
  // crotch, a few long verticals. Millimetres, but they catch the light.
  const a = Math.atan2(z, x - 0.12);
  const gather = Math.sin(a * 21 + 2.1 * Math.sin(a * 5 + y * 3)) * smoothstep(1.18, 1.38, y) * 0.0055;
  const drag = Math.sin((y - 1.06 + x * 0.55) * 44 + a * 2) * gauss(y - 1.04, 0.13) * (1 - smoothstep(0.10, 0.42, x)) * 0.007;
  const hang = Math.sin(a * 9 + y * 6) * smoothstep(1.24, 0.95, y) * 0.007;
  d -= gather + drag + hang;
  // Elastic: pulled in tight just below the band.
  d += 0.010 * gauss(y - waistY(z) + 0.075, 0.018) + 0.017 * smoothstep(-0.11, -0.03, y - waistY(z));
  // Runs on a little above the band; the shader trims it to a clean edge, which
  // two coarse meshes crossing could never give.
  d = smax(d, y - waistY(z) - 0.055, 0.030);
  return smax(d, HEM_Y - y + 0.02 * (x - HIP_X), 0.030);
}

// ------------------------------------------------------------ surface nets ---
/**
 * Naive surface nets on a rectilinear grid. One vertex per sign-changing cell,
 * one quad per sign-changing edge: near-square quads, no slivers, and nothing
 * like marching cubes' case table. `mirror` samples x >= 0 only and reflects.
 *
 * Returns quads as cell-vertex indices; positions are then pulled onto the true
 * surface by the caller, which is what makes neighbouring meshes agree.
 */
function surfaceNets(field, min, dims, h, mirror) {
  const [nx, ny, nz] = dims;
  const sx = min[0], sy = min[1], sz = min[2];
  const NYZ = ny * nz;
  const val = new Float32Array(nx * NYZ);
  // Coarse blocks first: a block whose centre is further from the surface than
  // the block is big cannot contain any of it, and that is most of them.
  const B = 5;
  const rad = h * B * 0.5 * 1.75;
  for (let bi = 0; bi < nx; bi += B) {
    const i1 = Math.min(nx, bi + B);
    for (let bj = 0; bj < ny; bj += B) {
      const j1 = Math.min(ny, bj + B);
      for (let bk = 0; bk < nz; bk += B) {
        const k1 = Math.min(nz, bk + B);
        const c = field(sx + (bi + (B - 1) / 2) * h, sy + (bj + (B - 1) / 2) * h, sz + (bk + (B - 1) / 2) * h);
        if (c > rad * 1.5 || c < -rad * 1.5) {
          for (let i = bi; i < i1; i++) for (let j = bj; j < j1; j++) {
            const o = i * NYZ + j * nz;
            for (let k = bk; k < k1; k++) val[o + k] = c;
          }
          continue;
        }
        for (let i = bi; i < i1; i++) for (let j = bj; j < j1; j++) {
          const o = i * NYZ + j * nz;
          for (let k = bk; k < k1; k++) val[o + k] = field(sx + i * h, sy + j * h, sz + k * h);
        }
      }
    }
  }

  const cell = new Int32Array(nx * NYZ).fill(-1);
  const pos = [];
  let count = 0;
  // Cell (i,j,k) spans nodes i..i+1. In mirror mode node 0 is x = 0 exactly.
  for (let i = 0; i < nx - 1; i++) for (let j = 0; j < ny - 1; j++) {
    let o = i * NYZ + j * nz;
    for (let k = 0; k < nz - 1; k++, o++) {
      const v0 = val[o], v1 = val[o + 1], v2 = val[o + nz], v3 = val[o + nz + 1];
      const v4 = val[o + NYZ], v5 = val[o + NYZ + 1], v6 = val[o + NYZ + nz], v7 = val[o + NYZ + nz + 1];
      const neg = (v0 < 0) + (v1 < 0) + (v2 < 0) + (v3 < 0) + (v4 < 0) + (v5 < 0) + (v6 < 0) + (v7 < 0);
      if (neg === 0 || neg === 8) continue;
      let ax = 0, ay = 0, az = 0, n = 0, t;
      // z edges
      if ((v0 < 0) !== (v1 < 0)) { t = v0 / (v0 - v1); az += t; n++; }
      if ((v2 < 0) !== (v3 < 0)) { t = v2 / (v2 - v3); az += t; ay += 1; n++; }
      if ((v4 < 0) !== (v5 < 0)) { t = v4 / (v4 - v5); az += t; ax += 1; n++; }
      if ((v6 < 0) !== (v7 < 0)) { t = v6 / (v6 - v7); az += t; ax += 1; ay += 1; n++; }
      // y edges
      if ((v0 < 0) !== (v2 < 0)) { t = v0 / (v0 - v2); ay += t; n++; }
      if ((v1 < 0) !== (v3 < 0)) { t = v1 / (v1 - v3); ay += t; az += 1; n++; }
      if ((v4 < 0) !== (v6 < 0)) { t = v4 / (v4 - v6); ay += t; ax += 1; n++; }
      if ((v5 < 0) !== (v7 < 0)) { t = v5 / (v5 - v7); ay += t; ax += 1; az += 1; n++; }
      // x edges
      if ((v0 < 0) !== (v4 < 0)) { t = v0 / (v0 - v4); ax += t; n++; }
      if ((v1 < 0) !== (v5 < 0)) { t = v1 / (v1 - v5); ax += t; az += 1; n++; }
      if ((v2 < 0) !== (v6 < 0)) { t = v2 / (v2 - v6); ax += t; ay += 1; n++; }
      if ((v3 < 0) !== (v7 < 0)) { t = v3 / (v3 - v7); ax += t; ay += 1; az += 1; n++; }
      cell[o] = count++;
      pos.push(sx + (i + ax / n) * h, sy + (j + ay / n) * h, sz + (k + az / n) * h);
    }
  }

  // Quads. Winding is chosen from the sign so the outside is counter-clockwise.
  const quads = [];
  const q = (a, b, c, d, flip) => { if (flip) quads.push(a, d, c, b); else quads.push(a, b, c, d); };
  for (let i = 0; i < nx - 1; i++) for (let j = 0; j < ny - 1; j++) {
    let o = i * NYZ + j * nz;
    for (let k = 0; k < nz - 1; k++, o++) {
      const s = val[o] < 0;
      if (i > 0 && j > 0 && s !== (val[o + 1] < 0)) {        // edge along z
        q(cell[o - NYZ - nz], cell[o - nz], cell[o], cell[o - NYZ], !s);
      }
      if (i > 0 && k > 0 && s !== (val[o + nz] < 0)) {       // edge along y
        q(cell[o - NYZ - 1], cell[o - NYZ], cell[o], cell[o - 1], !s);
      }
      if (j > 0 && k > 0 && s !== (val[o + NYZ] < 0)) {      // edge along x
        q(cell[o - nz - 1], cell[o - 1], cell[o], cell[o - nz], !s);
      }
      if (mirror && i === 0) {
        // Edges lying IN the mirror plane join a cell to its own reflection,
        // marked here by ~index and resolved when the halves are assembled.
        if (j > 0 && s !== (val[o + 1] < 0)) q(~cell[o - nz], cell[o - nz], cell[o], ~cell[o], !s);
        if (k > 0 && s !== (val[o + nz] < 0)) q(~cell[o - 1], ~cell[o], cell[o], cell[o - 1], !s);
      }
    }
  }
  return { pos: new Float32Array(pos), quads, count };
}

/** Gradient of a field, unit length, into `out`: four samples at the corners of
 *  a tetrahedron, which is all a gradient needs. */
export function gradient(field, x, y, z, e, out) {
  const a = field(x + e, y - e, z - e), b = field(x - e, y - e, z + e);
  const c = field(x - e, y + e, z - e), d = field(x + e, y + e, z + e);
  const gx = a - b - c + d, gy = -a - b + c + d, gz = -a + b - c + d;
  const l = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
  out[0] = gx / l; out[1] = gy / l; out[2] = gz / l;
  // Metres of field per metre of travel: the field is not a perfect distance.
  return l / (4 * e);
}

/** Slides points onto the zero surface and writes their normals. */
const _g = [0, 0, 0];
function snapToSurface(field, pos, nrm, count, steps, e) {
  for (let i = 0; i < count; i++) {
    const o = i * 3;
    let x = pos[o], y = pos[o + 1], z = pos[o + 2];
    for (let s = 0; s < steps; s++) {
      const slope = gradient(field, x, y, z, e, _g);
      let d = field(x, y, z) / Math.max(0.35, slope);
      if (d > 0.03) d = 0.03; else if (d < -0.03) d = -0.03;
      x -= _g[0] * d; y -= _g[1] * d; z -= _g[2] * d;
    }
    pos[o] = x; pos[o + 1] = y; pos[o + 2] = z;
    nrm[o] = _g[0]; nrm[o + 1] = _g[1]; nrm[o + 2] = _g[2];
  }
}

/** Ambient occlusion from the field: how much nearer the body is than it
 *  should be, a few steps out along the normal. */
export function occlusion(field, x, y, z, nx, ny, nz) {
  let occ = 0, w = 1, tot = 0;
  for (let s = 1; s <= 4; s++) {
    const h = 0.035 * s * s * 0.75;
    occ += Math.max(0, h - field(x + nx * h, y + ny * h, z + nz * h)) / h * w;
    tot += w; w *= 0.78;
  }
  return 1 - clamp01((occ / tot) * 1.15);
}

// ------------------------------------------------------------ skin weights ---
/** Bone order. The rig in monsterFace.js is built from this list. */
export const BONES = [
  'hips', 'spine', 'belly', 'chest', 'ribs',
  'clavL', 'clavR', 'armL', 'armR', 'foreL', 'foreR', 'handL', 'handR',
  'fingL', 'fingR', 'tipL', 'tipR', 'thumbL', 'thumbR',
  'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR', 'toeL', 'toeR',
  'eyeL', 'eyeR', 'lidUL', 'lidUR', 'lidDL', 'lidDR',
  'glassL', 'glassR', 'jawU', 'jawD', 'tongue',
];
export const BONE = Object.fromEntries(BONES.map((n, i) => [n, i]));

/** The same bone on the other side. */
const OTHER = BONES.map((n) => {
  const s = n.slice(-1), o = BONE[n.slice(0, -1) + (s === 'L' ? 'R' : 'L')];
  return (s === 'L' || s === 'R') && o !== undefined ? o : BONE[n];
});

const _w = new Float64Array(BONES.length);
/**
 * Four bones and four weights for a bind-pose point. Everything is a smooth
 * function of position - no nearest-bone tests - so meshes that share a surface
 * share its motion.
 */
export function weightsAt(xs, y, z, idx, wgt, at) {
  _w.fill(0);
  const x = xs < 0 ? -xs : xs;
  const R = xs < 0 ? 0 : 1;             // bone names end L, R in that order

  let arm = 0;
  if (x > 0.34 && y > 1.2) {
    const dT = trunkDist(x, y, z);
    const dA = armDist(x, y, z);
    arm = smoothstep(-0.105, 0.125, dT - dA);
  }
  const t = armT[0];
  let leg = 0;
  if (y < 1.55) {
    leg = smoothstep(1.50, 1.12, y - 0.10 * z);
    // The two legs share the seat; nothing at the midline follows one of them.
    leg *= smoothstep(-0.03, 0.14, x);
  }
  const body = (1 - arm) * (1 - leg);

  if (body > 0) {
    const chest = smoothstep(2.18, 2.62, y);
    const hips = 1 - smoothstep(1.40, 1.74, y - 0.12 * z);
    const spine = Math.max(0, 1 - chest - hips);
    // The gut rides its own loose bone, so it can lag the skeleton.
    const gut = gauss(x, 0.62) * gauss(y - 1.86, 0.42) * smoothstep(0.10, -0.42, z);
    const clav = 0.75 * smoothstep(0.26, 0.62, x) * smoothstep(2.62, 2.98, y);
    _w[BONE.hips] += body * hips * (1 - 0.6 * gut);
    _w[BONE.spine] += body * spine * (1 - gut);
    _w[BONE.belly] += body * (spine * gut + hips * 0.6 * gut);
    _w[BONE.ribs] += body * chest * (1 - clav);
    _w[BONE.clavL + R] += body * chest * clav;
  }
  if (arm > 0) {
    const el = smoothstep(UPPER_ARM - 0.10, UPPER_ARM + 0.09, t);
    const wr = smoothstep(UPPER_ARM + FOREARM - 0.06, UPPER_ARM + FOREARM + 0.05, t);
    _w[BONE.armL + R] += arm * (1 - el);
    _w[BONE.foreL + R] += arm * el * (1 - wr);
    let hand = arm * el * wr;
    if (hand > 0) {
      const ht = t - UPPER_ARM - FOREARM;
      const n = (x - SHOULDER_X) * NX + (y - SHOULDER_Y) * NY;
      handDist(z, ht, n);
      const part = handPart;
      if (part === 5) {
        const th = smoothstep(0.07 * HAND_S, 0.15 * HAND_S, ht);
        _w[BONE.thumbL + R] += hand * th; hand *= 1 - th;
      } else {
        const f1 = smoothstep(0.17 * HAND_S, 0.235 * HAND_S, ht);
        const f2 = smoothstep(0.285 * HAND_S, 0.345 * HAND_S, ht);
        _w[BONE.fingL + R] += hand * f1 * (1 - f2);
        _w[BONE.tipL + R] += hand * f1 * f2;
        hand *= 1 - f1;
      }
      _w[BONE.handL + R] += hand;
    }
  }
  if (leg > 0) {
    const l = (1 - arm) * leg;
    const kn = smoothstep(KNEE_Y + 0.10, KNEE_Y - 0.10, y);
    const an = smoothstep(ANKLE_Y + 0.085, ANKLE_Y - 0.005, y) ;
    const to = smoothstep(-0.275, -0.345, z) * an;
    _w[BONE.thighL + R] += l * (1 - kn);
    _w[BONE.shinL + R] += l * kn * (1 - an);
    _w[BONE.footL + R] += l * kn * an * (1 - to);
    _w[BONE.toeL + R] += l * kn * an * to;
  }

  // Best four, renormalised.
  let sum = 0;
  for (let k = 0; k < 4; k++) {
    let b = 0, bw = -1;
    for (let i = 0; i < _w.length; i++) if (_w[i] > bw) { bw = _w[i]; b = i; }
    idx[at + k] = b;
    wgt[at + k] = bw;
    sum += bw;
    _w[b] = -2;
  }
  for (let k = 0; k < 4; k++) wgt[at + k] = sum > 0 ? Math.max(0, wgt[at + k]) / sum : (k === 0 ? 1 : 0);
}

// ------------------------------------------------------------------ pieces ---
/**
 * Polygonise one region and dress every vertex: position on the surface, its
 * normal, occlusion, and bones.
 *
 * @param {object} o
 *   field   f(a,b,c) sampled by the grid, in the grid's own frame
 *   min/dims/h  the grid
 *   mirror  the grid starts at x = 0 and the piece is both halves of one skin
 *   twin    the piece is a hand or a foot: emit it, and its reflection
 *   place   grid frame -> body frame, writes out[at..at+2]; identity if absent
 *   snap    body-frame field to settle on (defaults to `field`)
 *   keep    (x, y, z) => false to discard; a quad goes when all four corners do
 */
function buildPiece(o) {
  const net = surfaceNets(o.field, o.min, o.dims, o.h, !!o.mirror);
  const snap = o.snap || o.field;
  const n = net.count;
  const pos = net.pos;
  if (o.place) for (let i = 0; i < n; i++) o.place(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], pos, i * 3);

  // Throw quads away before paying for their vertices.
  const src = net.quads;
  const vert = (q) => (q < 0 ? ~q : q);
  let live = null;
  let quads = src;
  if (o.keep) {
    const ok = new Uint8Array(n);
    for (let i = 0; i < n; i++) ok[i] = o.keep(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]) ? 1 : 0;
    quads = [];
    for (let i = 0; i < src.length; i += 4) {
      if (ok[vert(src[i])] | ok[vert(src[i + 1])] | ok[vert(src[i + 2])] | ok[vert(src[i + 3])]) {
        quads.push(src[i], src[i + 1], src[i + 2], src[i + 3]);
      }
    }
  }
  live = new Int32Array(n).fill(-1);
  let m = 0;
  for (let i = 0; i < quads.length; i++) { const v = vert(quads[i]); if (live[v] < 0) live[v] = m++; }

  const both = m * 2;
  const P = new Float32Array(both * 3), N = new Float32Array(both * 3);
  for (let i = 0; i < n; i++) {
    const v = live[i];
    if (v < 0) continue;
    P[v * 3] = pos[i * 3]; P[v * 3 + 1] = pos[i * 3 + 1]; P[v * 3 + 2] = pos[i * 3 + 2];
  }
  snapToSurface(snap, P, N, m, o.steps || 2, 0.0045);
  const A = new Float32Array(both), I = new Uint8Array(both * 4), W = new Float32Array(both * 4);
  for (let v = 0; v < m; v++) {
    const a = v * 3, b = (v + m) * 3;
    A[v] = A[v + m] = occlusion(snap, P[a], P[a + 1], P[a + 2], N[a], N[a + 1], N[a + 2]);
    P[b] = -P[a]; P[b + 1] = P[a + 1]; P[b + 2] = P[a + 2];
    N[b] = -N[a]; N[b + 1] = N[a + 1]; N[b + 2] = N[a + 2];
    weightsAt(Math.max(P[a], 1e-6), P[a + 1], P[a + 2], I, W, v * 4);
    for (let k = 0; k < 4; k++) { W[(v + m) * 4 + k] = W[v * 4 + k]; I[(v + m) * 4 + k] = OTHER[I[v * 4 + k]]; }
  }

  const seam = quads.some((q) => q < 0);
  const idx = [];
  const id = (q) => (q < 0 ? live[~q] + m : live[q]);
  // Split each quad along its shorter diagonal; the long way round leaves a
  // ridge across every saddle, and a body is mostly saddles.
  const tri = (a, b, c, d) => {
    const dd = (p, q) => (P[p * 3] - P[q * 3]) ** 2 + (P[p * 3 + 1] - P[q * 3 + 1]) ** 2 + (P[p * 3 + 2] - P[q * 3 + 2]) ** 2;
    if (dd(a, c) <= dd(b, d)) idx.push(a, b, c, a, c, d); else idx.push(b, c, d, b, d, a);
  };
  for (let i = 0; i < quads.length; i += 4) {
    const a = id(quads[i]), b = id(quads[i + 1]), c = id(quads[i + 2]), d = id(quads[i + 3]);
    tri(a, b, c, d);
    if (!seam || (quads[i] >= 0 && quads[i + 1] >= 0 && quads[i + 2] >= 0 && quads[i + 3] >= 0)) {
      const f = (v) => v + m;
      tri(f(a), f(d), f(c), f(b));
    }
  }
  return { pos: P, nrm: N, ao: A, idx: I, wgt: W, index: idx, count: both };
}

/** How many grid points it takes to span a box, both ends counted. One short, and
 *  the far shell - the one with the big cells - loses the back of the hand. */
const points = (h, x, y, z) => [Math.ceil(x / h) + 1, Math.ceil(y / h) + 1, Math.ceil(z / h) + 1];

/** Coarse skin of trunk, arms and legs. `faceHole` says where the face goes. */
export function buildTrunk(h, faceHole) {
  const wrist = UPPER_ARM + FOREARM + Math.max(0, h - 0.05);      // overlap by a cell, whatever a cell is
  const piece = buildPiece({
    field: bodyDist, snap: skinDist, min: [0, 0.22, -0.84], dims: points(h, 1.46, 3.26, 1.40), h, mirror: true,
    keep: (x, y, z) => {
      if (y < 0.27) return false;
      if (x > 1.0 && (x - SHOULDER_X) * ARM_DX + (y - SHOULDER_Y) * ARM_DY > wrist - 0.02) return false;
      if (y < 1.52 && y > 0.80 && shortsDist(x, y, z) < -0.024) return false;
      return !(faceHole && faceHole(x, y, z));
    },
  });
  // Two surfaces a centimetre apart, each drawn with five-centimetre triangles,
  // will cross. The elastic bites: under it the flesh is pressed in.
  const P = piece.pos, N = piece.nrm;
  for (let i = 0; i < piece.count; i++) {
    const o = i * 3, y = P[o + 1], x = P[o] < 0 ? -P[o] : P[o];
    if (y < 1.0 || y > 1.62 || x > 0.86) continue;
    const bite = 0.026 * smoothstep(0.012, -0.030, y - waistY(P[o + 2]));
    for (let k = 0; k < 3; k++) P[o + k] -= N[o + k] * bite;
  }
  return piece;
}
export function buildHands(h) {
  return buildPiece({
    field: (w, t, n) => {
      const tt = t + UPPER_ARM + FOREARM;
      return smin(bodyDist(SHOULDER_X + ARM_DX * tt + NX * n, SHOULDER_Y + ARM_DY * tt + NY * n, w), handDist(w, t, n), 0.03);
    },
    snap: skinDist, place: handToBody,
    min: [-0.25, -0.075, -0.125], dims: points(h, 0.42, 0.65, 0.215), h,
    keep: (x, y) => (x - SHOULDER_X) * ARM_DX + (y - SHOULDER_Y) * ARM_DY > UPPER_ARM + FOREARM - 0.055,
  });
}
/** The foot at one size of cell and the toes at another: five toes in the
 *  width of a hand need it, and a heel does not. */
export function buildFeet(h) {
  return buildPiece({
    field: skinDist, min: [HIP_X - 0.17, -0.03, -0.30], dims: points(h, 0.34, 0.36, 0.53), h,
    keep: (x, y, z) => y < 0.29 && z > -0.262,
  });
}
export function buildToes(h) {
  return buildPiece({
    field: skinDist, min: [HIP_X - 0.17, -0.03, -0.49], dims: points(h, 0.34, 0.18, 0.27), h,
    keep: (x, y, z) => z < -0.25,
  });
}

/**
 * Twenty nails. Each is a curved plate laid over the end of its digit: rooted
 * under the skin, straight where the fingertip falls away, so it overhangs.
 */
export function buildNails() {
  const pos = [], nrm = [], tone = [], index = [];
  let shade = 1;
  const COL = 5, ROW = 4;
  const V = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const nail = (mid, tip, r, dorsal, spread, len) => {
    const a = unit(V(tip, mid));
    const dn = dorsal[0] * a[0] + dorsal[1] * a[1] + dorsal[2] * a[2];
    const u = unit([dorsal[0] - a[0] * dn, dorsal[1] - a[1] * dn, dorsal[2] - a[2] * dn]);
    const s = cross(a, u);
    const first = pos.length / 3;
    for (let j = 0; j < ROW; j++) for (let i = 0; i < COL; i++) {
      const f = -1 + (2 * i) / (COL - 1);
      const th = f * spread;
      // Rounded at the root, worn square at the free edge.
      const along = r * ([-0.80, -0.52, 0.20, 0.92][j] * len + (j < 2 ? 0.30 * f * f : -0.10 * f * f));
      const rad = r * [0.88, 1.06, 1.09, 1.02][j];
      const nx = u[0] * Math.cos(th) + s[0] * Math.sin(th), ny = u[1] * Math.cos(th) + s[1] * Math.sin(th), nz = u[2] * Math.cos(th) + s[2] * Math.sin(th);
      pos.push(tip[0] + a[0] * along + nx * rad, tip[1] + a[1] * along + ny * rad, tip[2] + a[2] * along + nz * rad);
      nrm.push(nx, ny, nz);
      tone.push(shade * [0.70, 1.0, 0.92, 0.30][j]);
    }
    for (let j = 0; j < ROW - 1; j++) for (let i = 0; i < COL - 1; i++) {
      const p = first + j * COL + i;
      index.push(p, p + 1, p + COL, p + 1, p + COL + 1, p + COL);
    }
  };
  const body = [0, 0, 0];
  const H = (w, t, n) => { handToBody(w * HAND_S, t * HAND_S, n * HAND_S, body, 0); return [body[0], body[1], body[2]]; };
  const back = [NX, NY, 0];                                   // out through the back of the hand
  for (let k = 0; k < 4; k++) {
    const o = k * 10, F = FINGERS;
    nail(H(F[o + 2], F[o + 3], F[o + 4]), H(F[o + 5], F[o + 6], F[o + 7]), F[o + 9] * HAND_S, back, 0.98, 1.0);
  }
  nail(H(-0.146, 0.160, -0.040), H(-0.166, 0.262, -0.058), 0.0245 * HAND_S, [NX * 0.75, NY * 0.75, -0.66], 1.0, 1.05);
  for (let k = 0; k < 5; k++) {
    const o = k * 5, r = TOES[o + 4];
    shade = 0.62;                                             // feet are filthy
    nail([HIP_X + (TOES[o] + TOES[o + 2]) * 0.5, r + 0.016, (TOES[o + 1] + TOES[o + 3]) * 0.5],
      [HIP_X + TOES[o + 2], r + 0.004, TOES[o + 3]], r * 0.96, [0, 1, 0], 0.92, 0.9);
  }
  // And the other half of him.
  const n = pos.length / 3, tris = index.length;
  for (let v = 0; v < n; v++) {
    pos.push(-pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); nrm.push(-nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2]); tone.push(tone[v]);
  }
  for (let i = 0; i < tris; i += 3) index.push(index[i] + n, index[i + 2] + n, index[i + 1] + n);
  const count = n * 2;
  const idx = new Uint8Array(count * 4), wgt = new Float32Array(count * 4);
  for (let v = 0; v < count; v++) weightsAt(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2], idx, wgt, v * 4);
  return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), ao: new Float32Array(count).fill(0.95), idx, wgt, index, count, nail: tone };
}
export function buildShorts(h) {
  return buildPiece({
    field: shortsDist, min: [0, HEM_Y - 0.05, -0.72], dims: [Math.ceil(0.76 / h), Math.ceil(0.76 / h), Math.ceil(1.32 / h)], h, mirror: true,
    // The lids of the bag, where the body and the legs come out, are inside
    // flesh and never seen.
    keep: (x, y, z) => bodyDist(x, y, z) > -0.045,
  });
}

/** Maps the hand frame (w, t, n) back into the bind pose of the +x arm. */
function handToBody(w, t, n, out, at) {
  const tt = t + UPPER_ARM + FOREARM;
  out[at] = SHOULDER_X + ARM_DX * tt + NX * n;
  out[at + 1] = SHOULDER_Y + ARM_DY * tt + NY * n;
  out[at + 2] = w;
}
export { smoothstep, gauss, clamp01, smin, FINGERS, TOES, NX as ARM_NX, NY as ARM_NY };
