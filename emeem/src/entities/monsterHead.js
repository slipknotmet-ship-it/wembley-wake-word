import {
  bodyDist, gradient, occlusion, weightsAt, BONE,
  smoothstep, gauss, clamp01,
} from './monsterBody.js';

/**
 * entities/monsterHead.js  -  the face, which is a chest.
 *
 * The Protector has no head. Its collarbones are its brows, its breastbone is
 * the bridge of its nose, the slabs of its chest are its cheeks, and the fold
 * of its belly is its mouth. This file sculpts that face onto the front of the
 * body field from monsterBody.js, and builds what lives in it: eyes behind
 * lids, teeth in gums, a tongue, hair, and the glasses.
 *
 * ---------------------------------------------------------------------------
 * ONE SHEET, FOUR FACES
 * ---------------------------------------------------------------------------
 * The face is a single grid of vertices draped over the front of the trunk.
 * `sculpt()` moves a point of that grid according to a parameter set, and the
 * expressions are the SAME function run with different numbers:
 *
 *   neutral   heavy-lidded, mouth shut, corners down
 *   scowl     brow driven in and down, nose flared, cheeks bunched
 *   maw       the belly fold torn open to the throat
 *   snarl     lips peeled off clenched teeth
 *
 * The differences are stored as relative morph targets, so any blend of them
 * costs four floats a frame.
 *
 * The rows of the grid FOLLOW THE MOUTH: they bend with the frown, so the lip
 * line falls exactly on a row, and between the row above it and the row below
 * are six more that are folded away inside - gum, palate, throat, floor. Shut,
 * they are a pocket behind the lips. Open, they are the inside of a mouth. That
 * is why this one opens like a mouth instead of like a dent.
 *
 * Plain typed arrays only; no three.js in here.
 */

// ------------------------------------------------------------- landmarks -----
export const EYE_X = 0.330;
export const EYE_Y = 2.870;
export const EYE_R = 0.128;
export const MOUTH_Y = 2.035;
const MOUTH_W = 0.430;       // half width at rest, metres
const MOUTH_ARC = 0.120;     // how far the corners hang below the middle
const FACE_BOT = 1.560;
const FACE_TOP = 3.215;
export const FACE_UV = { x0: -0.64, w: 1.28, y0: 1.52, h: 1.72 };

/** Half width of the face sheet at a height: it narrows with the shoulders. */
const faceHalf = (y) => 0.600 - 0.165 * smoothstep(2.96, 3.20, y) - 0.03 * smoothstep(1.75, 1.56, y);

/** Is a bind-pose point under the face sheet? The body leaves this hole, one
 *  coarse cell smaller than the sheet so the two overlap. */
export function faceHole(xs, y, z) {
  if (z > -0.06 || y < FACE_BOT + 0.024 || y > FACE_TOP - 0.024) return false;
  const x = xs < 0 ? -xs : xs;
  return x < faceHalf(y) - 0.022;
}

// ------------------------------------------------------------ expressions ---
const NEUTRAL = {
  arc: MOUTH_ARC, lift: 0,
  gapeU: 0, gapeD: 0, narrow: 0, chinOut: 0,
  lipU: 0.022, lipD: 0.030, seam: 0.022, corner: 0.030,
  jowl: 0.024, ment: 0.024,
  naso: 0.024, cheek: 0.020, cheekUp: 0,
  brow: 0.046, browIn: 0, browOut: 0, furrow: 0.004, glabella: 0.006,
  flare: 0, wrinkle: 0, sneer: 0,
  hood: 0.022, bag: 0.026, openU: 0.50, openD: 0.47,
};
/** Rage: everything pulled toward the bridge of the nose. */
const SCOWL = {
  arc: 0.190, lift: 0.012,
  lipU: 0.018, lipD: 0.032, seam: 0.026, corner: 0.056,
  jowl: 0.046, ment: 0.040,
  naso: 0.044, cheek: 0.046, cheekUp: 0.030,
  brow: 0.082, browIn: 0.078, browOut: 0.026, furrow: 0.034, glabella: 0.040,
  flare: 0.013, wrinkle: 0.012, sneer: 0.012,
  hood: 0.036, bag: 0.034, openU: 0.76, openD: 0.60,
};
/** The throat. Stacks on either of the others. */
const MAW = {
  gapeU: 0.120, gapeD: 0.235, narrow: 0.055, chinOut: 0.050,
  arc: 0.105,
  lipU: 0.020, lipD: 0.026, seam: 0.004, corner: 0.012,
  naso: 0.044, cheek: 0.036, cheekUp: 0.022, flare: 0.009, ment: 0.008,
};
/** Teeth. Upper lip squared off and hauled up beside the nose. */
const SNARL = {
  gapeU: 0.062, gapeD: 0.050, narrow: -0.030,
  lipU: 0.027, lipD: 0.022, seam: 0.008,
  naso: 0.050, cheek: 0.044, cheekUp: 0.026, flare: 0.010, wrinkle: 0.010, sneer: 0.034,
};
const full = (o) => Object.assign({}, NEUTRAL, o);
const FACES = [NEUTRAL, full(SCOWL), full(MAW), full(SNARL)];
export const MORPHS = ['scowl', 'maw', 'snarl'];

// ------------------------------------------------------------- the sculpt ---
//                    y,     height, half width: the nose, from brow to lip
const NOSE = [
  [3.00, 0.000, 0.080], [2.93, 0.020, 0.062], [2.86, 0.040, 0.050], [2.78, 0.070, 0.054],
  [2.69, 0.104, 0.064], [2.60, 0.138, 0.076], [2.53, 0.166, 0.088], [2.475, 0.178, 0.094],
  [2.435, 0.158, 0.096], [2.405, 0.104, 0.092], [2.380, 0.040, 0.088], [2.350, 0.000, 0.086],
];
const _nose = [0, 0];
function noseAt(y) {
  const n = NOSE.length;
  if (y >= NOSE[0][0] || y <= NOSE[n - 1][0]) { _nose[0] = 0; _nose[1] = 0.08; return; }
  let i = 0;
  while (y < NOSE[i + 1][0]) i++;
  const a = NOSE[i], b = NOSE[i + 1], p = NOSE[i > 0 ? i - 1 : 0], q = NOSE[i + 2 < n ? i + 2 : n - 1];
  const t = (a[0] - y) / (a[0] - b[0]);
  const t2 = t * t, t3 = t2 * t;
  for (let c = 1; c < 3; c++) {
    // Monotone-ish: tangents clipped to the local slope, so the tip cannot ring.
    const m1 = 0.5 * (b[c] - p[c]), m2 = 0.5 * (q[c] - a[c]);
    _nose[c - 1] = Math.max(0, (2 * t3 - 3 * t2 + 1) * a[c] + (t3 - 2 * t2 + t) * m1 + (3 * t2 - 2 * t3) * b[c] + (t3 - t2) * m2);
  }
}

/** Nasolabial fold: signed distance in the plane, + on the cheek side. */
const NL = [0.150, 2.500, 0.262, 2.330, 0.400, 2.160, 0.505, 1.980];
const NLS = new Float64Array(2);          // [which side, how far along 0..1]
function nasolabial(x, y) {
  let best = 9; NLS[0] = 1; NLS[1] = 0;
  for (let i = 0; i < 3; i++) {
    const ax = NL[i * 2], ay = NL[i * 2 + 1], bx = NL[i * 2 + 2] - ax, by = NL[i * 2 + 3] - ay;
    const px = x - ax, py = y - ay;
    const t = clamp01((px * bx + py * by) / (bx * bx + by * by));
    const dx = px - bx * t, dy = py - by * t;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < best) { best = d; NLS[0] = bx * py - by * px > 0 ? 1 : -1; NLS[1] = (i + t) / 3; }
  }
  return best;
}

/**
 * Where one point of the sheet goes for one expression.
 *
 * (x, y) are CANONICAL face coordinates - the resting position on an undisplaced
 * chest, before the frown bends the rows - so a feature written at a coordinate
 * stays on the same piece of skin whatever the face is doing. `lip` is +1 for
 * the upper-lip copy of the mouth row, -1 for the lower, 0 elsewhere.
 */
const off = { n: 0.5, x: 0.5, y: 0.5, z: 0.5 };
function sculpt(P, x, y, lip) {
  const ax = x < 0 ? -x : x;
  const sg = x < 0 ? -1 : 1;
  let n = 0, dx = 0, dy = 0, dz = 0;

  // ---- mouth
  const d = y - MOUTH_Y;                       // metres above the lip line
  const u = ax / MOUTH_W;
  const near = gauss(d, 0.21);
  const wide = 1 - smoothstep(1.35, 1.65, u);
  dy += (P.lift - (P.arc - MOUTH_ARC) * Math.min(u * u, 1.3)) * near * wide;
  const up = lip > 0 || d > 0;
  const env = Math.pow(Math.max(0, 1 - Math.pow(u, 2.4)), 0.62);
  if (up) {
    dy += (P.gapeU + P.sneer * gauss(ax - 0.20, 0.13)) * env * gauss(d, 0.20);
  } else {
    const jaw = Math.max(0, 1 - Math.pow(u / 1.30, 2.4));
    // At the lip itself only what lies between the corners moves: past them the
    // two lips are one piece of skin and must travel together.
    const down = env + (jaw - env) * 0.5 * smoothstep(-0.01, -0.12, d);
    dy -= P.gapeD * down * (d > -0.02 ? 1 : gauss(d + 0.02, 0.235));
    n += P.chinOut * gauss(d + 0.20, 0.13) * jaw;
  }
  dx -= sg * P.narrow * gauss(u - 1, 0.55) * gauss(d, 0.20);

  const lat = 1 - smoothstep(0.80, 1.06, u);   // lips thin out into the corners
  const over = 1 - smoothstep(0.98, 1.16, u);  // the line runs on a little past them
  if (up) {
    n += P.lipU * gauss(d - 0.024, 0.024) * lat;
    n -= 0.006 * gauss(d - 0.058, 0.012) * lat;                               // vermilion edge
    n += 0.014 * gauss(d - 0.135, 0.060) * (1 - smoothstep(0.2, 0.9, u));     // the long upper lip
    n -= 0.012 * gauss(x, 0.024) * smoothstep(0.06, 0.09, d) * (1 - smoothstep(0.24, 0.30, d)); // philtrum
    n += 0.007 * gauss(ax - 0.044, 0.016) * smoothstep(0.06, 0.09, d) * (1 - smoothstep(0.22, 0.28, d));
  } else {
    n += P.lipD * gauss(d + 0.030, 0.028) * lat;
    n -= P.ment * gauss(d + 0.122, 0.034) * (1 - smoothstep(0.18, 0.40, ax)); // under the lip
    n += 0.034 * gauss(y - 1.805, 0.078) * gauss(ax, 0.20);                   // chin
    n -= 0.012 * gauss(x, 0.022) * gauss(y - 1.80, 0.060);
    n -= 0.026 * gauss(y - 1.660 - 0.12 * x * x, 0.026) * (1 - smoothstep(0.40, 0.56, ax)); // second chin
  }
  n -= P.seam * Math.exp(-(d * d) / (0.011 * 0.011)) * over;
  n -= P.corner * gauss(u - 1.03, 0.115) * gauss(d, 0.040);
  n += 0.010 * gauss(u - 1.24, 0.17) * gauss(d, 0.120);
  // Marionette lines, corner to jowl, and the jowl that hangs outside them.
  if (d < 0.02) {
    const xm = MOUTH_W * (1.05 + 0.10 * clamp01(-d / 0.30));
    // It comes in gradually from the corner. Started at full depth on the lip
    // line it leaves a square step there, and the jowl looks pegged on.
    n -= P.jowl * 0.70 * gauss(ax - xm, 0.034) * smoothstep(-0.34, -0.20, d) * smoothstep(0.02, -0.13, d);
    n += P.jowl * 0.40 * gauss(ax - xm - 0.060, 0.075) * gauss(d + 0.15, 0.14);
  }

  // ---- nose
  if (y > 2.34 && y < 3.02 && ax < 0.26) {
    noseAt(y);
    const w = _nose[1];
    const q = Math.pow(ax / w, 2.3);
    const flare = P.flare;
    let nn = _nose[0] * Math.exp(-q * 0.95);
    nn += 0.030 * Math.exp(-((x / 0.062) ** 2) - (((y - 2.488) / 0.050) ** 2));       // the ball of it
    const wing = Math.exp(-(((ax - 0.103 - flare * 0.6) / 0.036) ** 2) - (((y - 2.440) / 0.046) ** 2));
    nn += (0.076 + flare * 0.5) * wing;
    nn -= 0.018 * gauss(ax - 0.066, 0.014) * gauss(y - 2.478, 0.034);
    nn -= 0.020 * gauss(ax - 0.156 - flare, 0.017) * gauss(y - 2.450, 0.050);
    const nost = Math.exp(-(((ax - 0.054 - flare * 0.5) / 0.027) ** 2) - (((y - 2.402) / 0.019) ** 2));
    nn -= (0.085 + flare) * nost;
    n += nn;
    dx += sg * flare * wing;
    dy += flare * 0.5 * wing - 0.012 * gauss(ax, 0.05) * gauss(y - 2.47, 0.05);
    // Bunny lines up the bridge.
    n -= P.wrinkle * (0.5 + 0.5 * Math.cos((y - 2.80 + ax * 0.45) * 150)) * gauss(ax - 0.055, 0.060) * gauss(y - 2.80, 0.065);
  }

  // ---- cheeks
  const nl = nasolabial(ax, y), nlSide = NLS[0], nlT = NLS[1];
  const nt = smoothstep(0.0, 0.16, nlT) * (1 - smoothstep(0.80, 1.0, nlT));
  n -= P.naso * Math.exp(-(nl * nl) / (0.026 * 0.026)) * nt;
  // The cheek swells over the fold and dies away long before the nose.
  if (nlSide > 0) n += P.cheek * gauss(nl - 0.085, 0.060) * smoothstep(0.02, 0.50, nlT) * nt;
  n += P.cheek * 0.6 * gauss(ax - 0.385, 0.130) * gauss(y - 2.560, 0.110);
  dy += P.cheekUp * gauss(ax - 0.340, 0.170) * gauss(y - 2.520, 0.150);

  // ---- eye socket: the bags, the folds and the hollow. The opening itself is
  // cut afterwards, by socket(), in the eye's own coordinates.
  const ex = ax - EYE_X, ey = y - EYE_Y;
  if (ax > 0.05 && Math.abs(ey) < 0.42) {
    const tilt = ey + ex * 0.10;
    const r = Math.sqrt((ex / 1.10) ** 2 + (tilt / 0.95) ** 2) / EYE_R;
    if (r < 3.2) {
      const below = smoothstep(0.02, -0.07, tilt), above = smoothstep(0.0, 0.08, tilt);
      n -= (0.052 + P.hood * 0.5) * gauss(r - 0.95, 0.62);
      n += P.bag * gauss(r - 1.30, 0.20) * below;
      n -= 0.014 * gauss(r - 1.62, 0.085) * below;                // tear trough
      n += P.bag * 0.45 * gauss(r - 1.92, 0.18) * below;
      n -= 0.011 * gauss(r - 2.18, 0.080) * below;
      n += P.hood * gauss(r - 1.30, 0.16) * above;
      // Crow's feet.
      if (ex > 0.10) n -= 0.007 * Math.max(0, Math.sin(Math.atan2(tilt, ex) * 13)) * gauss(r - 1.60, 0.30);
      // Hooded fold follows the brow down; the lower rim comes up to meet it.
      dy -= P.browIn * 0.62 * gauss(r - 1.80, 0.34) * above * (1 - 0.5 * smoothstep(-0.02, 0.12, ex));
      dy += P.cheekUp * 0.45 * gauss(r - 1.75, 0.36) * below;
    }
  }

  // ---- brow, which is a collarbone
  const yb = 3.072 + 0.030 * Math.sin((ax - 0.08) * 6.2) - 0.02 * smoothstep(0.42, 0.58, ax);
  const bl = smoothstep(0.015, 0.09, ax) * (1 - smoothstep(0.46, 0.60, ax));
  n += P.brow * gauss(y - yb, 0.050) * bl;
  n -= 0.012 * gauss(y - yb - 0.085, 0.030) * bl;
  const inner = 1 - smoothstep(0.10, 0.36, ax);
  const bz = gauss(y - yb + 0.01, 0.115);
  dy -= P.browIn * inner * bz * smoothstep(0.0, 0.05, ax + 0.03);
  dy += P.browOut * smoothstep(0.28, 0.46, ax) * bz;
  dx -= sg * P.browIn * 0.38 * gauss(ax - 0.17, 0.11) * bz;
  n -= P.furrow * gauss(ax - 0.040, 0.016) * gauss(y - 3.015, 0.070);
  n += P.glabella * gauss(ax - 0.092, 0.040) * gauss(y - 3.020, 0.060);
  n += P.glabella * 0.6 * gauss(x, 0.018) * gauss(y - 3.010, 0.055);
  // Folds across the top of the chest, where a forehead would crease.
  n -= 0.006 * (gauss(y - 3.135 - 0.01 * Math.sin(ax * 9), 0.010) + gauss(y - 3.170, 0.010)) * (1 - smoothstep(0.20, 0.40, ax));

  // Nobody's face is symmetrical, and one that is reads as a model of a face.
  // The nose has been broken, the mouth pulls down on one side, one brow and one
  // cheek have slipped.
  dx += 0.016 * gauss(y - 2.56, 0.13) * gauss(x, 0.12) - 0.010 * gauss(y - 2.80, 0.09) * gauss(x, 0.10);
  dy -= 0.020 * gauss(x + 0.40, 0.20) * gauss(d, 0.24);
  dy -= 0.014 * gauss(x + 0.34, 0.20) * gauss(y - 3.04, 0.10);
  n += 0.012 * gauss(x - 0.40, 0.16) * gauss(y - 2.42, 0.16) - 0.010 * gauss(x + 0.40, 0.14) * gauss(y - 2.46, 0.14);

  // Everything dies at the edge of the sheet, which is where the body begins.
  const e = (1 - smoothstep(0.86, 0.99, ax / faceHalf(y)))
    * smoothstep(FACE_BOT, FACE_BOT + 0.075, y) * (1 - smoothstep(FACE_TOP - 0.065, FACE_TOP, y));
  off.n = n * e; off.x = dx * e; off.y = dy * e; off.z = dz * e;
}

/**
 * Drapes finished skin over the shell the lids turn on, so that no expression
 * can sink a brow or a cheek into an eyeball.
 */
let EC = null;
const SHELL = 1.135 * EYE_R;
function socket(T, o) {
  const sg = T[o] < 0 ? -1 : 1;
  const vx = T[o] * sg - EC[0], vy = T[o + 1] - EC[1], vz = T[o + 2] - EC[2];
  const r = Math.sqrt(vx * vx + vy * vy + vz * vz);
  if (r > EYE_R * 1.6 || vz > r * 0.35) return;
  const h = 0.034 - Math.abs(r - SHELL);
  const to = Math.max(r, SHELL) + (h > 0 ? (h * h) / 0.136 : 0);
  const k = 1 + (to / r - 1) * (1 - smoothstep(0.0, 0.35, vz / r));
  T[o] = sg * (EC[0] + vx * k); T[o + 1] = EC[1] + vy * k; T[o + 2] = EC[2] + vz * k;
}

/**
 * THE RIMS OF THE EYES are their own little polar grid, because nothing on a
 * face is looked at as hard and a square grid cannot follow a curve. Ring 0 is
 * under the lids, ring 1 lies on them, and from there it opens out into the
 * same sculpted surface as the sheet, which leaves a hole for it. The opening
 * is a different almond in each expression, and the rings travel with it.
 */
const RIM_SEG = 30;
const RIM_T = [0, 0.13, 0.30, 0.54, 0.80, 1];      // opening .. outer edge
const RIM_Q = [0.88, 1, 1.09, 1.20], RIM_R = [0.93, 1.118, 1.165, 1.23];   // of the first four: along, and out from the ball
const RIM_RINGS = RIM_T.length + 2;
const RIM_N = (RIM_SEG + 1) * RIM_RINGS;
const HOLE_W = 1.30 * EYE_R, HOLE_H = 1.20 * EYE_R;
/** Is a canonical point inside what the rims cover? */
const inHole = (x, y) => (((x < 0 ? -x : x) - EYE_X) / HOLE_W) ** 2 + ((y - EYE_Y) / HOLE_H) ** 2 < 1;

/** Metres in from the nearest edge of the sheet. */
const inset = (x, y) => Math.min(FACE_TOP - y, y - FACE_BOT, faceHalf(y) - Math.abs(x));
/**
 * Round the rim of the sheet the body is still there underneath, so whatever an
 * expression does the sheet has to stay on top of it; the last row alone tucks
 * under. `lap` is how far in the body reaches.
 */
let lap = 0.075;
function keepOnTop(T, o, rim, sg) {
  if (rim >= lap) return;
  const want = rim < 0.002 ? -0.003 : 0.0035 * Math.min(1, rim / 0.03);
  const d = bodyDist(T[o], T[o + 1], T[o + 2]);
  if (d >= want) return;
  const k = (want - d) * (1 - smoothstep(lap - 0.015, lap, rim));
  T[o] += sg * N3[0] * k; T[o + 1] += N3[1] * k; T[o + 2] += N3[2] * k;
}

/** 0 at the edge of the sheet, 1 well inside: what belongs to the face alone
 *  (its flush, its stubble) fades in with this so there is no line round it. */
export const faceEdge = (x, y) => smoothstep(0.02, 0.17, FACE_TOP - y) * smoothstep(0.01, 0.11, y - FACE_BOT)
  * smoothstep(0.01, 0.13, faceHalf(y) - Math.abs(x));

/** How far the resting frown bends the row at height y, at x. */
const rowBend = (x, y) => -MOUTH_ARC * Math.min((x / MOUTH_W) ** 2, 1.3)
  * gauss(y - MOUTH_Y, 0.21) * (1 - smoothstep(1.35, 1.65, Math.abs(x) / MOUTH_W));

/** Settles (x, y) onto the bare chest; leaves point in P3, normal in N3. */
const P3 = new Float32Array(3), N3 = new Float32Array(3);
function onChest(x, y, from) {
  P3[0] = x; P3[1] = y;
  // March in from the front, then settle along x-y-preserving steps: the sheet
  // is a graph over the front plane and must not drift sideways.
  let z = from === undefined ? -0.95 : from;       // a neighbour's depth, if there is one
  for (let i = 0; i < 9; i++) {
    const d = bodyDist(x, y, z);
    z += d * (i < 6 && from === undefined ? 0.98 : 1.12);
    if (d < 0.0006 && d > -0.0006) break;
  }
  P3[2] = z;
  gradient(bodyDist, x, y, z, 0.006, N3);
}

/** Eye centre in the body: sunk so the ball sits just inside the brow. */
export function eyeCentre() {
  onChest(EYE_X, EYE_Y);
  return [EYE_X, EYE_Y, P3[2] - 0.004 + EYE_R];
}

// --------------------------------------------------------------- the sheet ---
/** Inverse-CDF sampling of a density: n+1 stations between a and b. */
function stations(n, a, b, density) {
  const S = 400;
  const cdf = new Float64Array(S + 1);
  let acc = 0;
  for (let i = 1; i <= S; i++) { acc += density(a + ((b - a) * (i - 0.5)) / S); cdf[i] = acc; }
  const out = new Float64Array(n + 1);
  let k = 1;
  for (let i = 0; i <= n; i++) {
    const want = (acc * i) / n;
    while (k < S && cdf[k] < want) k++;
    out[i] = a + ((b - a) * (k - 1 + clamp01((want - cdf[k - 1]) / (cdf[k] - cdf[k - 1])))) / S;
  }
  out[0] = a; out[n] = b;
  return out;
}

/** Adds every triangle's area-weighted normal to its corners. */
function faceNormals(T, N, index) {
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3, b = index[i + 1] * 3, c = index[i + 2] * 3;
    const ux = T[b] - T[a], uy = T[b + 1] - T[a + 1], uz = T[b + 2] - T[a + 2];
    const vx = T[c] - T[a], vy = T[c + 1] - T[a + 1], vz = T[c + 2] - T[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    N[a] += nx; N[a + 1] += ny; N[a + 2] += nz;
    N[b] += nx; N[b + 1] += ny; N[b + 2] += nz;
    N[c] += nx; N[c + 1] += ny; N[c + 2] += nz;
  }
}

const POCKET = 6;
/** `kind` of the wet red flesh just inside the lids. */
const INNER = POCKET + 1;
/**
 * @param {{cols:number, low:number, high:number}} res columns (even), and rows
 *        below and above the mouth line
 */
export function buildSheet(res) {
  EC = eyeCentre();
  lap = res.lap || 0.075;
  const { cols, low, high } = res;
  const NC = cols + 1;
  const sCol = stations(cols, -1, 1, (s) => {
    const x = Math.abs(s) * 0.6;
    return 1 + 1.3 * gauss(x - 0.075, 0.085) + 0.75 * gauss(x - EYE_X, 0.15) - 0.25 * gauss(x - 0.60, 0.08);
  });
  // Exactly even, so that the left half can be read off the right.
  for (let c = 0; c < NC / 2; c++) sCol[c] = -sCol[cols - c];
  const dens = (y) => 1 + 3.4 * gauss(y - MOUTH_Y, 0.085) + 2.8 * gauss(y - 2.425, 0.055)
    + 1.1 * gauss(y - EYE_Y, 0.15) + 0.9 * gauss(y - 3.05, 0.07) + 0.4 * gauss(y - 1.9, 0.12);
  const yLow = stations(low, FACE_BOT, MOUTH_Y, dens);
  const yHigh = stations(high, MOUTH_Y, FACE_TOP, dens);

  // rows: low+1 (last is the lower lip line), POCKET, high+1 (first is the upper)
  const rows = low + 1 + POCKET + high + 1;
  const grid = rows * NC;
  const count = grid + 2 * RIM_N;
  const F = FACES.length;
  const tgt = FACES.map(() => new Float32Array(count * 3));
  const base = new Float32Array(count * 3), bnrm = new Float32Array(count * 3);
  const canon = new Float32Array(count * 2);
  const kind = new Uint8Array(count);          // 0 skin, 1.. pocket depth
  const IL = low, IU = low + 1 + POCKET;       // the two lip rows

  const place = (r, y0, lip) => {
    let from;
    // Finding the chest is most of the work, and the chest is the same on both
    // sides (the expressions are not): settle the right, then copy it across.
    for (let c = cols; c >= 0; c--) {
      const x = sCol[c] * faceHalf(y0);
      const v = r * NC + c, o = v * 3;
      if (c * 2 >= cols) { onChest(x, y0 + rowBend(x, y0), from); from = P3[2]; }
      else {
        const m = (r * NC + cols - c) * 3;
        P3[0] = x; P3[1] = base[m + 1]; P3[2] = base[m + 2];
        N3[0] = -bnrm[m]; N3[1] = bnrm[m + 1]; N3[2] = bnrm[m + 2];
      }
      base[o] = P3[0]; base[o + 1] = P3[1]; base[o + 2] = P3[2];
      bnrm[o] = N3[0]; bnrm[o + 1] = N3[1]; bnrm[o + 2] = N3[2];
      canon[v * 2] = x; canon[v * 2 + 1] = y0;
      const rim = inset(x, y0);
      for (let f = 0; f < F; f++) {
        sculpt(FACES[f], x, y0, lip);
        const T = tgt[f];
        T[o] = P3[0] + N3[0] * off.n + off.x;
        T[o + 1] = P3[1] + N3[1] * off.n + off.y;
        T[o + 2] = P3[2] + N3[2] * off.n + off.z;
        socket(T, o);
        keepOnTop(T, o, rim, 1);
      }
    }
  };
  for (let i = 0; i <= low; i++) place(i, yLow[i], i === low ? -1 : 0);
  for (let i = 0; i <= high; i++) place(IU + i, yHigh[i], i === 0 ? 1 : 0);

  // The pocket. k counts from the lower lip inward, over the floor, up the
  // back of the throat and out along the palate to the upper lip.
  //            from L(0)..U(1), inward, vertical at rest, vertical per metre of gape
  const FOLD = [
    [0.00, 0.030, -0.006, 0.00], [0.00, 0.085, -0.070, -0.05], [0.10, 0.400, -0.085, -0.10],
    [0.75, 0.440, 0.095, 0.10], [1.00, 0.100, 0.085, 0.10], [1.00, 0.030, 0.008, 0.00],
  ];
  for (let k = 0; k < POCKET; k++) {
    const K = FOLD[k];
    for (let c = 0; c < NC; c++) {
      const L = IL * NC + c, U = IU * NC + c, v = (IL + 1 + k) * NC + c;
      const x = canon[L * 2];
      const env = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x) / MOUTH_W, 2.2)), 0.55);
      kind[v] = k + 1;
      canon[v * 2] = x; canon[v * 2 + 1] = MOUTH_Y;
      base.copyWithin(v * 3, L * 3, L * 3 + 3);
      bnrm.copyWithin(v * 3, L * 3, L * 3 + 3);
      for (let f = 0; f < F; f++) {
        const T = tgt[f];
        const lx = T[L * 3], ly = T[L * 3 + 1], lz = T[L * 3 + 2];
        const ux = T[U * 3], uy = T[U * 3 + 1], uz = T[U * 3 + 2];
        const gape = uy - ly;
        const inw = K[1] * env;
        T[v * 3] = (lx + (ux - lx) * K[0]) * (1 - inw * 0.9);
        T[v * 3 + 1] = ly + gape * K[0] + env * (K[2] + K[3] * gape);
        T[v * 3 + 2] = lz + (uz - lz) * K[0] + inw;
      }
    }
  }

  // Triangles. Columns outside the corners skip the pocket: there the two lip
  // rows are the same line and it would be six rows of nothing.
  const index = [];
  const quad = (a, b, c, d, T) => {
    const dd = (p, q) => (T[p * 3] - T[q * 3]) ** 2 + (T[p * 3 + 1] - T[q * 3 + 1]) ** 2 + (T[p * 3 + 2] - T[q * 3 + 2]) ** 2;
    if (dd(a, d) <= dd(b, c)) index.push(a, c, d, a, d, b); else index.push(a, c, b, b, c, d);
  };
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols; c++) {
    const a = r * NC + c;
    if (r >= IL && r < IU) {
      const m = Math.min(Math.abs(canon[a * 2]), Math.abs(canon[a * 2 + 2]));
      if (m >= MOUTH_W) continue;
    }
    quad(a, a + 1, a + NC, a + NC + 1, tgt[0]);
  }

  // Normals per expression, welded where two rows are one line of skin.
  const nrm = tgt.map((T) => {
    const N = new Float32Array(count * 3);
    faceNormals(T, N, index);
    for (let c = 0; c < NC; c++) {
      const L = (IL * NC + c) * 3, U = (IU * NC + c) * 3;
      if (Math.abs(canon[(IL * NC + c) * 2]) < MOUTH_W) continue;
      for (let k = 0; k < 3; k++) { const s = N[L + k] + N[U + k]; N[L + k] = s; N[U + k] = s; }
    }
    for (let i = 0; i < grid; i++) {
      const o = i * 3;
      const r = (i / NC) | 0, c = i % NC;
      if (r === 0 || r === rows - 1 || c === 0 || c === cols) {
        N[o] = bnrm[o]; N[o + 1] = bnrm[o + 1]; N[o + 2] = bnrm[o + 2];
        continue;
      }
      const l = Math.hypot(N[o], N[o + 1], N[o + 2]) || 1;
      N[o] /= l; N[o + 1] /= l; N[o + 2] /= l;
    }
    return N;
  });

  // Occlusion: the body's own, times how deeply each point sits below its
  // neighbours at three widths. Cheap, and it finds every crease by itself.
  const ao = new Float32Array(count);
  const T = tgt[0], N = nrm[0];
  const body = new Float32Array(NC);           // one row of it; symmetric, like the chest
  for (let r = 0; r < rows; r++) for (let c = cols; c >= 0; c--) {
    const v = r * NC + c, o = v * 3;
    if (kind[v]) { ao[v] = kind[v] === 1 || kind[v] === POCKET ? 0.55 : kind[v] === 3 || kind[v] === 4 ? 0.22 : 0.42; continue; }
    let cav = 0;
    for (let s = 1; s <= 4; s *= 2) {
      const lo = r <= IL ? 0 : IU, hi = r <= IL ? IL : rows - 1;
      let sum = 0, len = 0;
      for (let q = 0; q < 4; q++) {
        const w = 3 * (q === 0 ? Math.max(lo, r - s) * NC + c : q === 1 ? Math.min(hi, r + s) * NC + c
          : r * NC + (q === 2 ? Math.max(0, c - s) : Math.min(cols, c + s)));
        const ex = T[w] - T[o], ey = T[w + 1] - T[o + 1], ez = T[w + 2] - T[o + 2];
        sum += ex * N[o] + ey * N[o + 1] + ez * N[o + 2];
        len += Math.hypot(ex, ey, ez);
      }
      cav += Math.max(0, sum / Math.max(len, 1e-5));
    }
    body[c] = c * 2 >= cols
      ? occlusion(bodyDist, base[o], base[o + 1], base[o + 2], bnrm[o], bnrm[o + 1], bnrm[o + 2]) : body[cols - c];
    ao[v] = body[c] * (1 - clamp01(cav * 0.85) * 0.80);
  }

  // ---------------------------------------------------------- the eye rims
  const kept = [];
  for (let i = 0; i < index.length; i += 3) {
    let inside = true;
    for (let k = 0; k < 3 && inside; k++) inside = inHole(canon[index[i + k] * 2], canon[index[i + k] * 2 + 1]);
    if (!inside) kept.push(index[i], index[i + 1], index[i + 2]);
  }
  /** The grid's own occlusion at a canonical point, so the two agree. */
  const aoAt = (x, y) => {
    const s = x / faceHalf(y);
    let c = 0; while (c < cols - 1 && sCol[c + 1] < s) c++;
    let r = IU; while (r < rows - 2 && canon[(r + 1) * NC * 2 + 1] < y) r++;
    const fc = clamp01((s - sCol[c]) / (sCol[c + 1] - sCol[c]));
    const ya = canon[r * NC * 2 + 1], fr = clamp01((y - ya) / (canon[(r + 1) * NC * 2 + 1] - ya));
    const a = r * NC + c, b = a + NC;
    return (ao[a] * (1 - fc) + ao[a + 1] * fc) * (1 - fr) + (ao[b] * (1 - fc) + ao[b + 1] * fc) * fr;
  };
  for (let side = 0; side < 2; side++) {
    const sg = side ? 1 : -1, first = grid + side * RIM_N, C = RIM_SEG + 1;
    for (let k = 0; k < RIM_RINGS; k++) for (let c = 0; c < C; c++) {
      const v = first + k * C + c, o = v * 3;
      const a = (c / RIM_SEG) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      for (let f = 0; f < F; f++) {
        const P = FACES[f], T = tgt[f];
        const open = sa > 0 ? P.openU : P.openD;
        // On the shell: straight out along a direction from the eye.
        const q = RIM_Q[k < 4 ? k : 3];
        const ex = 0.92 * ca * q, ey = open * sa * q - 0.10 * ex;
        const ez = -Math.sqrt(Math.max(0.02, 1 - ex * ex - ey * ey));
        let x, y;
        if (k < 2) {
          const r = RIM_R[k] * EYE_R;
          T[o] = sg * (EC[0] + ex * r); T[o + 1] = EC[1] + ey * r; T[o + 2] = EC[2] + ez * r;
          x = EYE_X + ex * r; y = EYE_Y + ey * r;
        } else {
          const t = RIM_T[k - 2], g = 1.165;
          x = EYE_X + EYE_R * (0.92 * ca * g * (1 - t) + 1.62 * ca * t);
          y = EYE_Y + EYE_R * ((open * sa * g - 0.092 * ca * g) * (1 - t) + 1.60 * sa * t);
          onChest(x, y + rowBend(x, y));
          sculpt(P, sg * x, y, 0);
          off.n -= k === RIM_RINGS - 1 ? 0.009 : k === RIM_RINGS - 2 ? 0.0015 : 0;   // tuck under the sheet
          T[o] = sg * (P3[0] + N3[0] * off.n) + off.x;
          T[o + 1] = P3[1] + N3[1] * off.n + off.y;
          T[o + 2] = P3[2] + N3[2] * off.n + off.z;
          // The first two rings out are still half shell, so that a brow driven
          // down over the eye slides the fold along instead of crumpling it.
          if (k < 4) {
            const w = k === 2 ? 0.30 : 0.75, r = RIM_R[k] * EYE_R;
            T[o] = sg * (EC[0] + ex * r) * (1 - w) + T[o] * w;
            T[o + 1] = (EC[1] + ey * r) * (1 - w) + T[o + 1] * w;
            T[o + 2] = (EC[2] + ez * r) * (1 - w) + T[o + 2] * w;
          }
          socket(T, o);
          if (k < RIM_RINGS - 1) keepOnTop(T, o, inset(x, y), sg);
        }
        if (f === 0) {
          onChest(x, y);
          base[o] = sg * P3[0]; base[o + 1] = P3[1]; base[o + 2] = P3[2];
          bnrm[o] = sg * N3[0]; bnrm[o + 1] = N3[1]; bnrm[o + 2] = N3[2];
          canon[v * 2] = sg * x; canon[v * 2 + 1] = y;
          kind[v] = k === 0 ? INNER : 0;
          ao[v] = k === 0 ? 0.30 : k === 1 ? 0.55 : aoAt(sg * x, y) * (k === 2 ? 0.86 : 1);
        }
      }
    }
    const mine = [];
    for (let k = 0; k < RIM_RINGS - 1; k++) for (let c = 0; c < RIM_SEG; c++) {
      const a = first + k * C + c, b = a + 1, d = a + C, e = d + 1;
      if (sg > 0) mine.push(a, b, d, b, e, d); else mine.push(a, d, b, b, d, e);
    }
    for (let f = 0; f < F; f++) {
      const T = tgt[f], N = nrm[f];
      faceNormals(T, N, mine);
      for (let k = 0; k < RIM_RINGS; k++) {                    // close the seam of the loop
        const a = (first + k * C) * 3, b = a + RIM_SEG * 3;
        for (let q = 0; q < 3; q++) { const w = N[a + q] + N[b + q]; N[a + q] = w; N[b + q] = w; }
      }
      for (let v = first; v < first + RIM_N; v++) {
        const o = v * 3, l = Math.hypot(N[o], N[o + 1], N[o + 2]) || 1;
        N[o] /= l; N[o + 1] /= l; N[o + 2] /= l;
      }
    }
    for (const i of mine) kept.push(i);
  }

  const idx = new Uint8Array(count * 4), wgt = new Float32Array(count * 4);
  for (let v = 0; v < count; v++) weightsAt(base[v * 3] || 1e-6, base[v * 3 + 1], base[v * 3 + 2], idx, wgt, v * 4);

  return { pos: tgt, nrm, base, bnrm, canon, kind, ao, idx, wgt, index: kept, count, rows, NC, IL, IU };
}

// -------------------------------------------------------------------- lids ---
/**
 * One eyelid: a slice of a shell just outside the eyeball, hinged on the line
 * through both corners of the eye. Its bone turns about x at the eye's centre,
 * so it slides over the ball at any angle and can never cut into it - which a
 * morph target, moving in straight lines, always does half way through a blink.
 */
export function buildLid(centre, upper, cols, rows) {
  const s = upper ? 1 : -1;
  const pos = [], nrm = [], tone = [], index = [];
  const A = 1.50;                       // stops short of the poles
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
    const a = -A + (2 * A * c) / cols;
    // Rows 0-1 are the wet margin, turned in toward the eye.
    const e = r === 0 ? 0.0 : r === 1 ? 0.012 : 0.05 + (1.25 * (r - 2)) / (rows - 2);
    const rad = EYE_R * (r === 0 ? 1.004 : r === 1 ? 1.058 : 1.080 - (r === 2 ? 0.006 : 0));
    const cx = Math.sin(a), ca = Math.cos(a);
    const ny = s * Math.sin(e) * ca, nz = -Math.cos(e) * ca;
    pos.push(centre[0] + cx * rad, centre[1] + ny * rad, centre[2] + nz * rad);
    const down = r === 0 ? 0.95 : r === 1 ? 0.55 : 0;       // the margin faces the other lid
    const mx = cx * (1 - down), my = ny * (1 - down) - s * down, mz = nz * (1 - down);
    const l = Math.hypot(mx, my, mz) || 1;
    nrm.push(mx / l, my / l, mz / l);
    tone.push(r);
  }
  const C = cols + 1;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const a = r * C + c, b = a + 1, d = a + C, e = d + 1;
    if (upper) index.push(a, d, b, b, d, e); else index.push(a, b, d, b, e, d);
  }
  return { pos, nrm, tone, index, count: pos.length / 3 };
}

// -------------------------------------------------------------------- hair ---
/** Seeded generator: the creature must be the same creature every run. */
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Hair, for the places where it makes a silhouette: brows, moustache, a few
 * days on the chin, strays on the chest. It is laid on in TUFTS, the way hair is
 * put on for film: each is a narrow strip lying along the skin and lifting off
 * it, and the hairs themselves - eight or nine, each with its own length, lean
 * and colour - are drawn across it by the shader. One sliver of mesh per hair
 * cannot be made thin enough to be a hair at this budget; it looks like wire.
 *
 * A tuft rides its root: every vertex of it takes the root's morph offset.
 */
export function buildHair() {
  const R = rng(90210);
  const root = FACES.map(() => new Float32Array(3));
  const out = { pos: [], nrm: [], card: [], delta: FACES.slice(1).map(() => []), index: [], root: [] };
  const ROWS = 3;
  let seed = 0;
  const tuft = (x, y, dirx, diry, lift, len, wid, hairs) => {
    onChest(x, y + rowBend(x, y));
    const bx = P3[0], by = P3[1], bz = P3[2], nx = N3[0], ny = N3[1], nz = N3[2];
    for (let f = 0; f < FACES.length; f++) {
      sculpt(FACES[f], x, y, 0);
      root[f][0] = bx + nx * off.n + off.x; root[f][1] = by + ny * off.n + off.y; root[f][2] = bz + nz * off.n + off.z;
    }
    // Growth direction laid into the skin, then lifted off it.
    const dn = dirx * nx + diry * ny;
    let tx = dirx - nx * dn, ty = diry - ny * dn, tz = -nz * dn;
    let l = Math.hypot(tx, ty, tz) || 1; tx /= l; ty /= l; tz /= l;
    const sx = ty * nz - tz * ny, sy = tz * nx - tx * nz, sz = tx * ny - ty * nx;   // side
    const first = out.pos.length / 3;
    const curl = (R() - 0.5) * 0.5;
    seed++;
    for (let k = 0; k < ROWS; k++) {
      const t = k / (ROWS - 1);
      const w = wid * (0.85 + 0.35 * t);                       // tufts splay toward the ends
      const up = lift * len * (t - 0.45 * t * t) + 0.002;
      const al = len * t * (1 - 0.12 * t);
      const cx = root[0][0] + tx * al + nx * up + sx * curl * al * t;
      const cy = root[0][1] + ty * al + ny * up + sy * curl * al * t;
      const cz = root[0][2] + tz * al + nz * up + sz * curl * al * t;
      for (let s = -1; s <= 1; s += 2) {
        out.pos.push(cx + sx * w * s, cy + sy * w * s, cz + sz * w * s);
        // Lit mostly as the skin it lies on, rounded across: hair shaded with
        // its own flat normal sparkles.
        const mx = nx * 0.8 + sx * s * 0.45 - tx * 0.2, my = ny * 0.8 + sy * s * 0.45 - ty * 0.2, mz = nz * 0.8 + sz * s * 0.45 - tz * 0.2;
        l = Math.hypot(mx, my, mz) || 1;
        out.nrm.push(mx / l, my / l, mz / l);
        out.card.push(s, t, seed, hairs);
        out.root.push(bx, by, bz);
        for (let f = 1; f < FACES.length; f++) {
          out.delta[f - 1].push(root[f][0] - root[0][0], root[f][1] - root[0][1], root[f][2] - root[0][2]);
        }
      }
      if (k) { const a = first + k * 2 - 2; out.index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
  };

  // Brows: thick, wiry, swept outward along the bone, wild at the outer ends.
  for (let side = -1; side <= 1; side += 2) for (let i = 0; i < 130; i++) {
    const t = Math.pow((i + R()) / 130, 0.85);
    const ax = 0.080 + 0.430 * t;
    const yb = 3.052 + 0.030 * Math.sin((ax - 0.08) * 6.2) - 0.03 * smoothstep(0.40, 0.55, ax);
    const y = yb + (R() - 0.5) * 0.070 * (1 - 0.55 * t) + 0.004;
    const a = 1.15 - 1.35 * t + (R() - 0.5) * 0.8;            // up near the middle, out and down at the ends
    tuft(side * ax, y, side * Math.cos(a), Math.sin(a), 0.30 + R() * 0.45, 0.050 + 0.045 * R(), 0.0100, 9);
  }
  // Moustache: parted, coarse, hanging over the lip without hiding it. Rooted
  // from the lip upward, so that each row falls over the one below.
  for (let i = 0; i < 330; i++) {
    const s = i & 1 ? -1 : 1;
    const ax = 0.012 + 0.345 * Math.pow(R(), 0.95);
    const y = MOUTH_Y + 0.105 + 0.155 * (i / 330) * (1 - ax * 1.6) + 0.02 * R();
    const a = -1.45 + 1.0 * (ax / 0.33) + (R() - 0.5) * 0.62;
    tuft(s * ax, y, s * Math.cos(a), Math.sin(a), 0.20 + R() * 0.28, 0.046 + 0.040 * R(), 0.0110, 9);
  }
  // The odd long stray, on the chin and on the chest above the brow.
  for (let i = 0; i < 40; i++) {
    const x = (R() + R() - 1) * 0.34;
    tuft(x, 1.735 + 0.16 * R(), x * 1.6 + (R() - 0.5) * 1.1, -1, 0.35 + 0.35 * R(), 0.022 + 0.030 * R(), 0.0022, 1);
  }
  for (let i = 0; i < 26; i++) {
    const x = (R() - 0.5) * 0.74;
    tuft(x, 3.105 + 0.075 * R(), x * 1.5 + (R() - 0.5), 0.8 * (R() - 0.35), 0.3 + 0.4 * R(), 0.025 + 0.03 * R(), 0.0018, 1);
  }
  out.count = out.pos.length / 3;
  return out;
}

// ------------------------------------------------------------------- mouth ---
/**
 * Teeth, gums and tongue, one mesh on three bones. People's teeth, not fangs:
 * thirty-odd worn, crowded, tea-stained human teeth the size of a hand are a
 * good deal worse than spikes.
 */
export function buildMouth() {
  const R = rng(4117);
  const pos = [], nrm = [], col = [], bone = [], index = [];
  onChest(0, MOUTH_Y);
  const zf = P3[2] + 0.050;                         // just behind the lips
  const archZ = (x) => zf + 0.95 * x * x + 2.2 * x * x * x * x;
  const lineY = (x) => MOUTH_Y - MOUTH_ARC * 0.80 * Math.min((x / MOUTH_W) ** 2, 1.2);
  const push = (x, y, z, nx, ny, nz, r, g, b, bn) => {
    const l = Math.hypot(nx, ny, nz) || 1;
    pos.push(x, y, z); nrm.push(nx / l, ny / l, nz / l); col.push(r, g, b); bone.push(bn);
    return pos.length / 3 - 1;
  };

  const tooth = (cx, wid, len, down, bn, kindT) => {
    const y0 = lineY(cx) + (down ? -0.006 : 0.006) + (R() - 0.5) * 0.016;   // biting edge
    const dir = down ? 1 : -1;                                   // toward the gum
    const z0 = archZ(cx);
    const yaw = Math.atan(1.9 * cx) + (R() - 0.5) * 0.26;
    const tip = (R() - 0.5) * 0.10, lean = (R() - 0.5) * 0.14;
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    const thick = wid * (kindT === 2 ? 0.95 : 0.62);
    const stain = 0.72 + 0.28 * R();
    const rot = R() < 0.10 ? 0.45 : 1;                           // one in ten is dying
    const SEG = 8, RW = 5;
    const first = pos.length / 3;
    for (let r = 0; r < RW; r++) {
      const v = r / (RW - 1);                                    // 0 edge, 1 gum
      // Incisors are chisels, canines come to a blunt point, molars are blocks.
      const w = wid * 0.5 * (kindT === 1 ? [0.30, 0.82, 1.0, 0.95, 0.72][r] : [0.80, 0.98, 1.0, 0.92, 0.74][r]);
      const t = thick * 0.5 * (kindT === 0 ? [0.34, 0.60, 0.88, 1.0, 0.9][r] : [0.55, 0.90, 1.0, 1.0, 0.9][r]);
      const yy = len * [0.0, 0.09, 0.42, 0.78, 1.06][r];
      for (let s = 0; s < SEG; s++) {
        const a = (s / SEG) * Math.PI * 2 + Math.PI / 8;
        const ca = Math.cos(a), sa = Math.sin(a);
        const lx = w * Math.sign(ca) * Math.pow(Math.abs(ca), 0.62);
        const lz = t * Math.sign(sa) * Math.pow(Math.abs(sa), 0.70);
        const x1 = lx + lean * yy, z1 = lz + tip * yy;
        const nxl = ca, nzl = sa * (w / Math.max(t, 1e-4)) * 0.6, nyl = r === 0 ? -1.4 : r === 1 ? -0.35 : 0;
        const wear = r === 0 ? 0.90 : 1;
        // Ivory at the edge, brown where it meets the gum.
        const k = (1 - 0.40 * v * v) * stain * wear * rot;
        push(cx + x1 * cs - z1 * sn, y0 + dir * yy, z0 + thick * 0.4 + x1 * sn + z1 * cs,
          nxl * cs - nzl * sn, dir * nyl, nxl * sn + nzl * cs,
          0.74 * k, 0.60 * k * (1 - 0.10 * v), 0.37 * k * (1 - 0.32 * v), bn);
      }
    }
    // Winding differs between the rows because one grows up and one down.
    const tri = (a, b, c) => { if (down) index.push(a, b, c); else index.push(a, c, b); };
    for (let r = 0; r < RW - 1; r++) for (let s = 0; s < SEG; s++) {
      const s2 = (s + 1) % SEG, a = first + r * SEG + s, b = first + r * SEG + s2;
      tri(a, a + SEG, b); tri(b, a + SEG, b + SEG);
    }
    const cap = push(cx, y0, z0 + thick * 0.4, 0, -dir, 0, 0.60 * stain * rot, 0.47 * stain * rot, 0.28 * stain * rot, bn);
    for (let s = 0; s < SEG; s++) tri(cap, first + s, first + ((s + 1) % SEG));
  };

  // Upper: broad central incisors, narrower laterals, canines, premolars.
  const row = (widths, kinds, lens, down, bn, gap) => {
    for (let side = -1; side <= 1; side += 2) {
      let x = gap;
      for (let i = 0; i < widths.length; i++) {
        const w = widths[i] * (0.95 + 0.10 * R());
        if (!(down && side > 0 && i === 3) && !(!down && side < 0 && i === 2)) {        // two gaps where teeth were
          tooth(side * (x + w * 0.5), w * 1.02, lens[i] * (0.84 + 0.26 * R()), down, bn, kinds[i]);
        }
        x += w * (1 - 0.35 * x);                                  // foreshortened round the arch
      }
    }
  };
  row([0.090, 0.070, 0.074, 0.070, 0.074, 0.080], [0, 0, 1, 2, 2, 2], [0.112, 0.094, 0.122, 0.092, 0.084, 0.076], true, BONE.jawU, 0.005);
  row([0.060, 0.062, 0.068, 0.070, 0.078, 0.084], [0, 0, 1, 2, 2, 2], [0.088, 0.090, 0.104, 0.082, 0.074, 0.068], false, BONE.jawD, 0.002);

  // Gums: a scalloped rope behind and over the roots.
  for (let g = 0; g < 2; g++) {
    const down = g === 0, dir = down ? 1 : -1, bn = down ? BONE.jawU : BONE.jawD;
    const C = 28, S = 6;
    const first = pos.length / 3;
    for (let c = 0; c <= C; c++) {
      const x = -0.385 + (0.77 * c) / C;
      const len = (down ? 0.102 : 0.084) - 0.09 * x * x;
      const scallop = 0.008 * Math.sin(c * 2.9 + (down ? 0 : 1.7));
      const cy = lineY(x) + dir * (len + 0.030), cz = archZ(x) + 0.026;
      const yaw = Math.atan(1.9 * x), cs = Math.cos(yaw), sn = Math.sin(yaw);
      for (let s = 0; s <= S; s++) {
        const a = -1.75 + (3.5 * s) / S;                          // open at the back
        const ny = Math.sin(a), nz = -Math.cos(a);
        const y = cy + ny * 0.044 + (ny * dir < -0.5 ? scallop : 0), z = nz * 0.036;
        const wet = 0.85 + 0.15 * Math.sin(c * 1.7 + s);
        push(x - z * sn, y, cz + z * cs, -nz * sn, ny, nz * cs, 0.42 * wet, 0.105 * wet, 0.105 * wet, bn);
      }
    }
    for (let c = 0; c < C; c++) for (let s = 0; s < S; s++) {
      const a = first + c * (S + 1) + s, b = a + S + 1;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }

  // Tongue: a slab with a furrow, lying on the floor of the mouth.
  {
    const C = 12, S = 14, first = pos.length / 3;
    for (let c = 0; c <= C; c++) for (let s = 0; s < S; s++) {
      const t = c / C;
      const w = 0.185 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.035 + t * 0.62)), 0.55), h = 0.066 * (0.30 + 0.70 * Math.sin(Math.PI * (0.15 + 0.8 * t)));
      const a = (s / S) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const furrow = sa > 0 ? 0.016 * gauss(ca, 0.22) : 0;
      const y = MOUTH_Y - 0.070 + sa * h - furrow + 0.035 * Math.sin(t * 2.6);
      const z = zf + 0.075 + t * 0.34;
      const k = 0.85 + 0.15 * R();
      push(ca * w, y, z, ca / w * 0.1, sa / h * 0.06, c === 0 ? -1.2 : -0.15, 0.40 * k, 0.12 * k, 0.12 * k, BONE.tongue);
    }
    for (let c = 0; c < C; c++) for (let s = 0; s < S; s++) {
      const s2 = (s + 1) % S, a = first + c * S + s, b = first + c * S + s2;
      index.push(a, b, a + S, b, b + S, a + S);
    }
    const tip = push(0, MOUTH_Y - 0.070, zf + 0.055, 0, 0, -1, 0.40, 0.12, 0.12, BONE.tongue);
    for (let s = 0; s < S; s++) index.push(tip, first + ((s + 1) % S), first + s);
  }
  return { pos, nrm, col, bone, index, count: pos.length / 3 };
}

// -------------------------------------------------------------------- eyes ---
/** Two balls with a cornea. `eye` carries the local direction, |xyz| = 1, and
 *  which eye it is; the iris and everything on it is painted from that. */
export function buildEyes(centre) {
  const pos = [], nrm = [], eye = [], bone = [], index = [];
  const C = 24, S = 11;
  for (let side = 0; side < 2; side++) {
    const sg = side ? 1 : -1;
    const first = pos.length / 3;
    for (let r = 0; r <= S; r++) for (let c = 0; c <= C; c++) {
      // Rings about the line of sight, crowded toward the pupil.
      const th = Math.PI * 0.62 * Math.pow(r / S, 1.25), ph = (c / C) * Math.PI * 2;
      const st = Math.sin(th), nx = st * Math.cos(ph), ny = st * Math.sin(ph), nz = -Math.cos(th);
      // The cornea is a smaller sphere let into the front of a bigger one.
      const bulge = 1 + 0.055 * (1 - smoothstep(0.30, 0.62, th));
      const rad = EYE_R * bulge;
      pos.push(sg * centre[0] + nx * rad, centre[1] + ny * rad, centre[2] + nz * rad);
      const lean = 0.30 * smoothstep(0.05, 0.40, th) * (1 - smoothstep(0.45, 0.70, th));
      const mx = nx * (1 + lean * 1.4), my = ny * (1 + lean * 1.4), l = Math.hypot(mx, my, nz);
      nrm.push(mx / l, my / l, nz / l);
      eye.push(nx, ny, nz, side);
      bone.push(side ? BONE.eyeR : BONE.eyeL);
    }
    for (let r = 0; r < S; r++) for (let c = 0; c < C; c++) {
      const a = first + r * (C + 1) + c, b = a + 1, d = a + C + 1, e = d + 1;
      if (r > 0) index.push(a, b, d);
      index.push(b, e, d);
    }
  }
  return { pos, nrm, eye, bone, index, count: pos.length / 3 };
}

// ----------------------------------------------------------------- glasses ---
export const LENS = { x: 0.344, y: 2.875, w: 0.500, h: 0.292, r: 0.080 };
/**
 * Heavy black frames, snapped at the bridge and bound up with tape. The break
 * is not decoration: the two halves hinge on it, so the angry tilt of the
 * glasses - the one cue that still reads at forty metres - has a reason.
 *
 * Built in body space around each lens centre. `zAt(x)` is the wrap: flat over
 * the nose, falling back toward the flanks.
 */
export function glassesPlane(centre) {
  const front = centre[2] - EYE_R * 1.10 - 0.036;
  const x0 = centre[0];
  // Raked out at the bottom: the cheeks of a chest slope the wrong way.
  return (x, y) => front + 0.22 * (x * x - x0 * x0) + 0.30 * (Math.max(-0.2, y - LENS.y) - 0.02);
}

function lensOutline(k, grow) {
  // A rounded rectangle, wider and squarer along the top like an old pair of
  // reading glasses. k in 0..1 round the rim, counter-clockwise from +x.
  const a = k * Math.PI * 2;
  const ca = Math.cos(a), sa = Math.sin(a);
  const p = 0.40;
  const hx = LENS.w * 0.5 + grow, hy = LENS.h * 0.5 + grow;
  let x = hx * Math.sign(ca) * Math.pow(Math.abs(ca), p), y = hy * Math.sign(sa) * Math.pow(Math.abs(sa), p);
  x *= 1 + 0.055 * (y / hy);                      // wider at the brow
  return [x, y];
}

export function buildFrames(zAt) {
  const pos = [], nrm = [], bone = [], tint = [], index = [];
  const push = (x, y, z, nx, ny, nz, bn, t) => {
    const l = Math.hypot(nx, ny, nz) || 1;
    pos.push(x, y, z); nrm.push(nx / l, ny / l, nz / l); bone.push(bn); tint.push(t);
    return pos.length / 3 - 1;
  };
  const N = 36;
  // Across the rim, inside to outside: growth outward, depth back from the front
  // plane, normal outward, normal back. Acetate is CUT, not blown: flat faces
  // and a small chamfer, so corners are doubled to keep their edges.
  const SEC = [
    [0.000, 0.034, -1, 0], [0.000, 0.006, -1, 0],
    [0.000, 0.006, -0.7, -0.7], [0.005, 0.000, -0.35, -1],
    [0.005, 0.000, 0, -1], [0.032, -0.002, 0.05, -1],
    [0.032, -0.002, 0.35, -1], [0.039, 0.005, 0.8, -0.6],
    [0.039, 0.005, 1, 0], [0.038, 0.038, 1, 0.1],
  ];
  const M = SEC.length;
  for (let side = -1; side <= 1; side += 2) {
    const bn = side < 0 ? BONE.glassL : BONE.glassR;
    const first = pos.length / 3;
    for (let i = 0; i < N; i++) {
      const o0 = lensOutline(i / N, 0), o1 = lensOutline(i / N, 0.05);
      let ox = o1[0] - o0[0], oy = o1[1] - o0[1]; const ol = Math.hypot(ox, oy); ox /= ol; oy /= ol;
      for (let s = 0; s < M; s++) {
        const [g, dz, no, nb] = SEC[s];
        // Thicker along the top bar.
        const gg = g * (1 + 0.35 * Math.max(0, o0[1] / (LENS.h * 0.5)));
        const x = LENS.x + o0[0] + ox * gg, y = LENS.y + o0[1] + oy * gg;
        push(side * x, y, zAt(x, y) + dz, side * ox * no, oy * no, nb, bn, 1);
      }
    }
    for (let i = 0; i < N; i++) for (let s = 0; s < M; s++) {
      if ((s & 1) === 1 && s < M - 1) continue;      // the doubled corner, zero wide
      const i2 = (i + 1) % N, s2 = (s + 1) % M;
      const a = first + i * M + s, b = first + i2 * M + s, c = first + i * M + s2, d = first + i2 * M + s2;
      if (side > 0) index.push(a, b, c, b, d, c); else index.push(a, c, b, b, c, d);
    }
    // Tubes: half the bridge (which reaches past the middle, inside the tape),
    // and the arm that runs back along the flank and disappears into the skin.
    const tube = (pts, rad, bnn, t) => {
      const T = 7, f0 = pos.length / 3;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[Math.max(0, i - 1)], q = pts[Math.min(pts.length - 1, i + 1)];
        let dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2]; const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
        // Any frame will do: up, and whatever is square to it.
        let ux = -dy * dx, uy = 1 - dy * dy, uz = -dy * dz; const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
        const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
        for (let k = 0; k < T; k++) {
          const a = (k / T) * Math.PI * 2, ca = Math.cos(a) * rad[i][0], sa = Math.sin(a) * rad[i][1];
          push(side * (pts[i][0] + ux * ca + vx * sa), pts[i][1] + uy * ca + vy * sa, pts[i][2] + uz * ca + vz * sa,
            side * (ux * ca + vx * sa), uy * ca + vy * sa, uz * ca + vz * sa, bnn, t);
        }
      }
      for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < T; k++) {
        const k2 = (k + 1) % T, a = f0 + i * T + k, b = f0 + i * T + k2, c = a + T, d = b + T;
        if (side > 0) index.push(a, b, c, b, d, c); else index.push(a, c, b, b, c, d);
      }
    };
    const xi = LENS.x - LENS.w * 0.5 - 0.020;
    const by = LENS.y + 0.050;
    tube([[xi, by - 0.012, zAt(xi, by) + 0.016], [xi * 0.55, by + 0.012, zAt(0, by) - 0.006], [-0.004, by + 0.018, zAt(0, by) - 0.012]],
      [[0.030, 0.018], [0.018, 0.016], [0.017, 0.015]], bn, 1);
    const xo = LENS.x + LENS.w * 0.5 + 0.030, yo = LENS.y + 0.085;
    const zo = zAt(xo, yo);
    tube([[xo - 0.02, yo, zo + 0.020], [xo + 0.022, yo, zo + 0.045], [xo + 0.030, yo - 0.004, zo + 0.120], [xo + 0.004, yo - 0.020, zo + 0.250]],
      [[0.026, 0.014], [0.026, 0.013], [0.022, 0.011], [0.016, 0.010]], bn, 1);
  }
  // Tape: a fat grubby lump round the break.
  {
    const T = 10, L = 7, first = pos.length / 3, by = LENS.y + 0.068;
    const R = rng(77);
    for (let i = 0; i < L; i++) for (let k = 0; k < T; k++) {
      const x = -0.040 + (0.080 * i) / (L - 1);
      const a = (k / T) * Math.PI * 2;
      const rad = (i === 0 || i === L - 1 ? 0.019 : 0.0275) + 0.0035 * R();
      push(x, by + Math.cos(a) * rad * 1.1, zAt(0, by) - 0.012 + Math.sin(a) * rad, 0.15 * Math.sign(x), Math.cos(a), Math.sin(a), i < L / 2 ? BONE.glassL : BONE.glassR, 0);
    }
    for (let i = 0; i < L - 1; i++) for (let k = 0; k < T; k++) {
      const k2 = (k + 1) % T, a = first + i * T + k, b = first + i * T + k2, c = a + T, d = b + T;
      index.push(a, b, c, b, d, c);
    }
  }
  return { pos, nrm, bone, tint, index, count: pos.length / 3 };
}

export function buildLenses(zAt) {
  const pos = [], nrm = [], uv = [], bone = [], index = [];
  const N = 28, RG = 4;
  for (let side = -1; side <= 1; side += 2) {
    const first = pos.length / 3;
    const bn = side < 0 ? BONE.glassL : BONE.glassR;
    for (let r = 0; r <= RG; r++) for (let i = 0; i < N; i++) {
      const f = r / RG;
      const o = lensOutline(i / N, 0.004);
      const lx = o[0] * f, ly = o[1] * f;
      const x = LENS.x + lx;
      // Slightly domed, so the sky slides across it instead of switching on.
      const dome = 0.020 * (1 - f * f);
      pos.push(side * x, LENS.y + ly, zAt(x, LENS.y + ly) + 0.014 - dome);
      const nx = 0.44 * x + lx * 0.45, ny = ly * 0.55, l = Math.hypot(nx, ny, 1);
      nrm.push((side * nx) / l, ny / l, -1 / l);
      uv.push(lx / LENS.w, ly / LENS.h);
      bone.push(bn);
    }
    for (let r = 0; r < RG; r++) for (let i = 0; i < N; i++) {
      const i2 = (i + 1) % N, a = first + r * N + i, b = first + r * N + i2, c = a + N, d = b + N;
      if (side > 0) index.push(a, b, c, b, d, c); else index.push(a, c, b, b, c, d);
    }
  }
  return { pos, nrm, uv, bone, index, count: pos.length / 3 };
}
