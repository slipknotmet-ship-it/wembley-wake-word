import { LAYER, rng } from './friendsSkin.js';
import {
  COLOUR, srgb, clamp, mix, ss, gauss, mix3, scale3, steps, curve, box,
  createBuilder, makeSkull, headUs, addFace, hinge, armPoint, addHand, addShoe,
} from './friendsBody.js';

/**
 * entities/friendsRedhead.js  -  the third walker, as surfaces.
 *
 * A grown-up of about 1.68 m with a great deal of wavy auburn hair and a big
 * grey cable-knit jumper with a cream collar. A character in the manner of the
 * other two, measured off nobody.
 *
 * THE HAIR IS THE SILHOUETTE, so most of what there is to spend goes on it. A cap
 * close to the skull, so that no scalp ever shows; then ONE SHEET, sculpted, that
 * sets off from a side parting, goes over the crown and hangs to the shoulder
 * blades, with a dozen locks and their waves in its surface - one skin rather than
 * a bundle of ropes, so nothing pokes out and nothing can be seen through; and
 * then a few loose ones, the biggest of them in front of the right shoulder. Below
 * the chin it all hangs from bones of its own.
 */

const TONE = {
  skin: srgb(0xe3b196), lid: srgb(0xdba088), lip: srgb(0xbd5a50), brow: srgb(0x5e2a18),
  iris: srgb(0x6f8ca6), irisRim: srgb(0x2c3d50),
  hair: srgb(0x6e2f18), under: srgb(0x35150b),
  wool: srgb(0x7c7d80), cream: srgb(0xdccfb2), button: srgb(0xcdb68e),
  trousers: srgb(0x19191c), shoe: srgb(0x141416),
};

export const REDHEAD = {
  name: 'redhead',
  hip: [0.080, 0.842, 0.000], knee: 0.460, ankle: 0.080,
  spine: 0.950, chest: 1.100, neck: 1.318, skull: 1.378,
  shoulder: [0.146, 1.232, -0.010], upperArm: 0.252, foreArm: 0.226,
  heel: 0.062, ball: 0.104, toe: 0.186, footW: 0.041,
  eye: [0.0375, 1.486, 0.0660], eyeR: 0.0242,
  headScale: 1.12, height: 1.72, hand: 0.86,
  /** Where the hair on either side of the neck swings from. */
  swing: [0.080, 1.345, -0.005],
};

export function buildRedhead() {
  const K = REDHEAD;
  const b = createBuilder();
  const ey = K.eye[1];
  const skin = TONE.skin;

  // ------------------------------------------------------------------- head
  const H = makeSkull(K, [
    [-0.131, 0.002, 0.004, 0.002, 0.040],
    [-0.128, 0.022, 0.030, 0.022, 0.036],
    [-0.116, 0.044, 0.058, 0.040, 0.025],
    [-0.096, 0.065, 0.079, 0.056, 0.012],
    [-0.068, 0.083, 0.091, 0.074, 0.004],
    [-0.033, 0.094, 0.094, 0.090, 0.000],
    [0.006, 0.099, 0.096, 0.105, 0.000],
    [0.046, 0.101, 0.099, 0.114, 0.000],
    [0.086, 0.099, 0.096, 0.114, 0.000],
    [0.120, 0.088, 0.083, 0.103, 0.000],
    [0.147, 0.060, 0.056, 0.072, 0.000],
    [0.160, 0.004, 0.004, 0.004, 0.000],
  ], (x, y) => {
    const ax = Math.abs(x);
    // A small nose with a tip that turns up a touch.
    const down = ss(0.014, -0.033, y);
    const tip = 1 - ss(-0.033, -0.054, y);
    const nose = (0.0055 + 0.0190 * Math.pow(down, 1.7)) * ss(0.026, 0.002, y) * tip * gauss(x, 0.0090 + 0.0068 * down);
    const wing = 0.0062 * gauss(ax - 0.0136, 0.0088) * gauss(y + 0.0365, 0.0105);
    const ridge = 0.0034 * gauss(y - 0.034, 0.018) * (1 - ss(0.055, 0.085, ax));
    const socket = -0.0102 * gauss(ax - 0.037, 0.027) * gauss(y, 0.024);
    const cheek = 0.0128 * gauss(ax - 0.053, 0.027) * gauss(y + 0.040, 0.025);
    const muzzle = 0.0070 * gauss(x, 0.037) * gauss(y + 0.070, 0.022);
    const chin = 0.0085 * gauss(x, 0.022) * gauss(y + 0.107, 0.015);
    return nose + wing + ridge + socket + cheek + muzzle + chin;
  });
  b.patch({
    us: headUs(24), vs: [-0.131, -0.126, -0.110, -0.092, -0.076, -0.064, -0.055, -0.047, -0.040, -0.031, -0.018, -0.004, 0.012, 0.032, 0.066, 0.128], wrap: true, shade: 0, flesh: 1,
    fn: (u, v, o) => H.point(u, v, o),
    bones: (w, u, v, p) => { const j = ss(-0.062, -0.096, v) * ss(-0.01, 0.05, p[2]); w.push('jaw', j, 'head', 1 - j); },
    color: (u, v, p) => {
      const ax = Math.abs(p[0]);
      const rosy = 0.40 * gauss(ax - 0.054, 0.025) * gauss(v + 0.040, 0.023) + 0.34 * gauss(p[0], 0.014) * gauss(v + 0.036, 0.014);
      const c = mix3(skin, COLOUR.blush, p[2] > 0 ? rosy : 0);
      return scale3(c, 1 - 0.05 * gauss(ax - 0.037, 0.022) * gauss(v, 0.016));
    },
    // The depth of the relief is the strength of the freckles: over the nose and
    // the tops of the cheeks, and a few on the forehead.
    surf: (u, v, p) => [LAYER.FRECKLE, 0.50, p[2] > 0.02 ? 0.26 + 0.74 * gauss(v + 0.030, 0.030) * (1 - ss(0.060, 0.090, Math.abs(p[0]))) : 0.25, 0],
    lit: (u, v, p) => mix(1, 0.82, ss(0.05, 0.09, v)) + (p[2] > 0 ? 0.55 * gauss(p[0], 0.022) * gauss(v + 0.048, 0.011) : 0),
  });
  addFace(b, K, H, {
    skin, lidTint: TONE.lid, pupil: 0.225, iris: 0.575, irisColour: TONE.iris, irisRim: TONE.irisRim, lip: TONE.lip,
    lidUp: 0.505, lidLo: 0.440, lash: 0.075,
    brow: { x0: 0.0150, x1: 0.0680, y: 0.0375, arch: 0.0074, drop: 0.0058, w: 0.0041 }, browColour: TONE.brow,
    mouth: { y: -0.0705, w: 0.0350, lift: 0.0138, open: 0.0175, lipU: 0.0029, lipL: 0.0042 },
    ear: { x: 0.1050, y: -0.012, z: -0.006, w: 0.0180, h: 0.0295 },
  });

  // ------------------------------------------------------------------- neck
  b.patch({
    us: steps(10), vs: steps(4), wrap: true, shade: 0, flesh: 1,
    fn: (u, v, o) => {
      // Opening out at the bottom into what shows above the top button.
      const t = u * Math.PI * 2, y = mix(1.222, 1.440, v), k = ss(1.310, 1.225, y);
      const r = mix(0.0475, 0.0455, v) + 0.030 * k;
      o[0] = Math.sin(t) * r; o[1] = y; o[2] = Math.cos(t) * r * (1 + 0.16 * k) + mix(-0.004, -0.002, v);
    },
    bones: (w, u, v, p) => { const k = ss(1.335, 1.400, p[1]), c = 1 - ss(1.285, 1.335, p[1]); w.push('chest', c, 'neck', (1 - c) * (1 - k), 'head', (1 - c) * k); },
    color: skin, surf: [LAYER.FRECKLE, 0.52, 0.45, 0], lit: 0.88,
  });

  // ----------------------------------------------------------------- jumper
  // Big and soft: it falls straight from the shoulders and puffs out over the
  // ribbing at the hem and the cuffs, which is what makes it look warm.
  const WOOL = curve([
    // y, half width, front, back
    [0.780, 0.158, 0.122, 0.122], [0.836, 0.158, 0.122, 0.121], [0.866, 0.174, 0.140, 0.131], [0.930, 0.176, 0.142, 0.129],
    [1.030, 0.171, 0.138, 0.125], [1.110, 0.170, 0.134, 0.126], [1.175, 0.170, 0.123, 0.123], [1.222, 0.160, 0.107, 0.113],
    [1.255, 0.131, 0.093, 0.098], [1.285, 0.096, 0.080, 0.084], [1.312, 0.072, 0.067, 0.070],
  ]);
  const _t = [0, 0, 0];
  const wool = (u, y, lift, o) => {
    WOOL(y, _t);
    const s = Math.sin(u), c = Math.cos(u);
    const R = box(s, c, _t[0], c > 0 ? _t[1] : _t[2], 2.3) + lift;
    o[0] = R * s; o[1] = y; o[2] = R * c - 0.004;
  };
  const trunkBones = (w, u, v, p) => {
    const y = p[1], ax = Math.abs(p[0]);
    if (y < 0.90) {
      // The bottom of it gives way to a knee coming up, and nearly all of the way:
      // any less and the trousers come through the ribbing at a run.
      const k = 0.88 * ss(0.90, 0.800, y) * ss(-0.05, 0.05, p[2]), l = ss(-0.045, 0.045, p[0]);
      w.push('pelvis', 1 - k, 'thighL', k * l, 'thighR', k * (1 - l));
      return;
    }
    const a = ss(0.915, 0.995, y), c = ss(1.060, 1.150, y);
    const s = 0.62 * ss(0.075, 0.148, ax) * ss(1.150, 1.250, y);
    w.push('pelvis', 1 - a, 'spine', a * (1 - c), 'chest', a * c * (1 - s), p[0] > 0 ? 'clavL' : 'clavR', a * c * s);
  };
  const cable = (deep, crease) => [LAYER.CABLE, 0.94, deep, crease];
  b.patch({
    us: steps(20, -Math.PI, Math.PI), vs: [0.832, 0.842, 0.870, 0.935, 1.015, 1.090, 1.155, 1.205, 1.238, 1.268, 1.312], wrap: true, shade: 1, fit: 0.112, bones: trunkBones,
    fn: (u, y, o) => {
      wool(u, y, 0, o);
      // It rolls over the ribbing in soft swags, and opens in a small V in front.
      const c = Math.cos(u);
      o[2] += 0.006 * Math.sin(u * 5 + 0.7) * gauss(y - 0.885, 0.035) * c;
      o[1] -= 0.046 * gauss(u, 0.42) * ss(1.245, 1.312, y);
    },
    color: TONE.wool, surf: (u, y) => cable(1, 0.24 * ss(1.10, 0.95, y) + 0.05),
    lit: (u, y) => 1 - 0.35 * ss(0.862, 0.834, y),
  });
  b.patch({                                       // the ribbed hem, turned under
    us: steps(20, -Math.PI, Math.PI), vs: [0, 0.10, 0.55, 1], wrap: true, shade: 0, fit: 0.021, bones: trunkBones,
    fn: (u, v, o) => wool(u, mix(0.780, 0.846, v), v < 0.05 ? -0.012 : -0.003 + 0.003 * Math.sin(v * Math.PI), o),
    color: scale3(TONE.wool, 0.94), surf: [LAYER.RIB, 0.94, 1, 0], lit: (u, v) => 1 - 0.40 * ss(0.75, 1, v),
  });

  // --- sleeves
  const LA = K.upperArm, LF = K.foreArm;
  const sleeve = curve([
    [-0.034, 0.002, 0.002], [-0.028, 0.024, 0.034], [-0.010, 0.042, 0.056], [0.018, 0.054, 0.065], [0.060, 0.058, 0.066], [0.120, 0.0565, 0.061], [0.190, 0.054, 0.0575],
    [0.250, 0.0535, 0.0565], [0.320, 0.0520, 0.0550], [0.390, 0.0525, 0.0550], [0.425, 0.0515, 0.0540], [0.446, 0.0370, 0.0400],
  ]);
  const _s = [0, 0];
  const armBones = (w, d) => {
    if (d < 0.080) { const k = ss(-0.026, 0.060, d); w.push('clavL', 1 - k, 'armL', k); } else hinge(w, 'armL', 'foreL', d - LA, 0.045);
  };
  b.patch({
    us: steps(11), vs: [-0.034, -0.028, -0.010, 0.018, 0.055, 0.110, 0.175, 0.225, 0.262, 0.330, 0.422, 0.446], wrap: true, mirror: true, shade: 1, fit: 0.112,
    fn: (u, d, o) => {
      sleeve(d, _s);
      const ruck = 0.0030 * Math.sin(d * 96) * (gauss(d - LA, 0.06) + 0.9 * ss(LA + 0.05, LA + LF * 0.7, d) * ss(0.446, 0.42, d));
      armPoint(K, d, u * Math.PI * 2 + Math.PI, _s[0] + ruck, _s[1] + ruck, o, -0.003 * gauss(d - LA, 0.09));
    },
    bones: (w, u, d) => armBones(w, d), color: TONE.wool, surf: (u, d) => cable(1, 0.10 + 0.20 * gauss(d - LA, 0.07)),
    lit: (u, d) => 1 - 0.35 * ss(0.424, 0.446, d),
  });
  b.patch({                                       // cuffs; the last ring goes back up inside
    us: steps(10), vs: [0.436, 0.444, 0.484, 0.490, 0.466], wrap: true, mirror: true, shade: 0, fit: 0.021, bones: 'foreL', color: scale3(TONE.wool, 0.94), surf: [LAYER.RIB, 0.94, 1, 0],
    fn: (u, d, o) => { const r = d === 0.466 ? 0.020 : d === 0.490 ? 0.0315 : 0.0335; armPoint(K, d, u * Math.PI * 2 + Math.PI, r, r + 0.003, o); },
  });
  addHand(b, K, skin, K.hand, 1.0);

  // --- the cream collar: up out of the neck, over, and down onto the shoulders
  const _in = [0, 0, 0], _out = [0, 0, 0];
  const stitch = [LAYER.STITCH, 0.93, 1, 0];
  const collar = (u, v, o) => {
    // v: 0 down inside the neck, 0.3 the fold, 1 the edge that lies on the wool.
    const t = clamp((v - 0.3) / 0.7, 0, 1);
    const th = Math.PI + u * (Math.PI - mix(0.20, 0.40, t));
    const s = Math.sin(th), c = Math.cos(th), front = ss(-0.2, 1, c);
    const R = box(s, c, 0.0660, 0.0640, 2);
    _in[0] = R * s; _in[1] = mix(1.3480, 1.3020, front); _in[2] = R * c + 0.002;
    if (v < 0.3) { const k = 1 - v / 0.3; o[0] = _in[0] * (1 - 0.10 * k); o[1] = _in[1] - 0.030 * k; o[2] = _in[2] * (1 - 0.10 * k); return; }
    // Longest in front, where it comes to two soft points.
    wool(th, mix(1.2640, 1.2180, front) - 0.020 * ss(0.86, 1, Math.abs(u)), v > 1.01 ? 0.002 : 0.011, _out);
    const roll = Math.sin(Math.PI * Math.pow(t, 0.62));
    o[0] = mix(_in[0], _out[0], t) + s * 0.013 * roll; o[1] = mix(_in[1], _out[1], t) + 0.013 * roll; o[2] = mix(_in[2], _out[2], t) + c * 0.013 * roll;
  };
  b.patch({
    us: [-1, -0.96, -0.86, -0.72, -0.56, -0.38, -0.19, 0, 0.19, 0.38, 0.56, 0.72, 0.86, 0.96, 1], vs: [0, 0.22, 0.34, 0.50, 0.75, 1, 1.02], shade: 1, flip: true, far: [2, 2],
    fn: collar, bones: (w, u, v, p) => { const k = 0.40 * ss(1.290, 1.340, p[1]); w.push('chest', 1 - k, 'neck', k); }, color: TONE.cream, surf: stitch, swapUV: true,
    lit: (u, v) => (v < 0.25 ? 0.62 : v > 1.01 ? 0.6 : 1),
  });
  // --- and the button placket under it
  b.patch({
    us: [-1, -0.84, 0, 0.84, 1], vs: [0, 0.03, 0.34, 0.67, 0.97, 1], shade: 0, bones: trunkBones, color: TONE.cream, surf: stitch,
    fn: (u, v, o) => { const e = v < 0.01 || v > 0.99 || Math.abs(u) > 0.9 ? 0.001 : 0.0075; wool(u * 0.150, mix(1.064, 1.262, v), e, o); },
  });
  for (const y of [1.216, 1.156, 1.096]) {
    b.patch({
      us: steps(9), vs: [0, 0.66, 0.80, 1], wrap: true, shade: 0, far: 0, flip: true, bones: 'chest', color: TONE.button, surf: [LAYER.SKIN, 0.32, 0.2, 0],
      fn: (u, v, o) => {
        const t = u * Math.PI * 2, r = 0.0132 * Math.min(1, v * 1.04);
        wool(Math.cos(t) * r / 0.128, y + Math.sin(t) * r, 0, o);
        // Dished, with a rim round it.
        o[2] += 0.0078 + (v < 0.5 ? 0.0030 : v < 0.9 ? 0.0052 : 0.0006);
      },
      lit: (u, v) => (v > 0.9 ? 0.45 : v < 0.5 ? 0.80 : 1.1),
    });
  }

  // --------------------------------------------------------------- trousers
  const leg = curve([
    [0.066, 0.0390, 0.0470, 0, -0.004], [0.150, 0.0430, 0.0510, 0, -0.010], [0.260, 0.0495, 0.0580, 0, -0.012], [0.380, 0.0490, 0.0540, 0, -0.003],
    [0.460, 0.0525, 0.0585, 0, 0.005], [0.540, 0.0565, 0.0640, 0, 0.004], [0.660, 0.0665, 0.0770, 0, 0], [0.770, 0.0760, 0.0920, -0.002, -0.003], [0.846, 0.0790, 0.1020, -0.004, -0.005],
  ]);
  const _l = [0, 0, 0, 0];
  const legPoint = (u, y, lift, o) => {
    leg(y, _l);
    const t = u * Math.PI * 2 - Math.PI / 2, s = Math.sin(t), c = Math.cos(t);
    const ruck = 0.0014 * Math.sin(y * 92 + 1.4 * s) * (0.8 * gauss(y - K.knee + 0.02, 0.05) + ss(0.16, 0.07, y));
    const R = box(s, c, _l[0] + ruck + lift, _l[1] + ruck + lift, 2.15);
    o[0] = K.hip[0] + _l[2] + R * s; o[1] = y; o[2] = R * c + _l[3];
  };
  b.patch({
    us: steps(10), vs: [0.066, 0.110, 0.230, 0.350, 0.415, 0.460, 0.505, 0.620, 0.846], wrap: true, mirror: true, shade: 1,
    fn: (u, y, o) => legPoint(u, y, 0, o), color: TONE.trousers, surf: (u, y) => [LAYER.TWILL, 0.86, 1, 0.10 + 0.20 * gauss(y - K.knee, 0.07) + 0.16 * ss(0.18, 0.08, y)],
    bones: (w, u, v, p) => { const y = p[1]; if (y > 0.60) { const k = ss(0.890, 0.730, y); w.push('pelvis', 1 - k, 'thighL', k); } else hinge(w, 'shinL', 'thighL', y - K.knee, 0.050); },
  });
  // They come up well inside the wool: a knee lifts the hem higher than the waist,
  // and there has to be something behind it.
  const hips = curve([[0.806, 0.132, 0.056, 0.082], [0.826, 0.148, 0.088, 0.108], [0.945, 0.150, 0.112, 0.108]]);
  b.patch({
    us: steps(12, -Math.PI, Math.PI), vs: [0.806, 0.826, 0.945], wrap: true, shade: 0, bones: 'pelvis', color: TONE.trousers, surf: [LAYER.TWILL, 0.86, 1, 0.2],
    fn: (u, y, o) => { hips(y, _t); const s = Math.sin(u), c = Math.cos(u), R = box(s, c, _t[0], c > 0 ? _t[1] : _t[2], 2.3); o[0] = R * s; o[1] = y; o[2] = R * c - 0.003; },
  });
  addShoe(b, K, {
    sole: 0.020, soleColour: scale3(TONE.shoe, 0.7), colour: TONE.shoe, surf: [LAYER.GRAIN, 0.36, 0.8, 0],
    top: [[-0.40, 0.076], [-0.30, 0.104], [-0.05, 0.112], [0.18, 0.096], [0.40, 0.074], [0.62, 0.060], [0.83, 0.054], [0.94, 0.046], [1.0, 0.028]],
  });

  // ================================================================== hair
  const hairSurf = [LAYER.HAIR, 0.50, 0.75, 0];
  const R = rng(5);
  /** Held by the head as far as the jaw; from there down it hangs. */
  const hang = (bone) => (w, u, v, p) => { const k = ss(1.430, 1.300, p[1]); w.push('head', 1 - k, bone, k); };

  // --- close to the skull
  const edge = curve([[0, 0.121], [0.34, 0.116], [0.62, 0.094], [0.90, 0.066], [1.22, 0.026], [1.46, -0.006], [1.80, -0.050], [2.40, -0.086], [3.1416, -0.096]]);
  const _g = [0];
  b.patch({
    us: headUs(20), vs: [0, 0.12, 0.45, 1], wrap: true, shade: 0, bones: 'head',
    fn: (u, v, o) => {
      edge(Math.min(Math.PI, Math.abs(u)), _g);
      H.shell(u, mix(_g[0], 0.1595, Math.pow(v, 0.82)), 0.0010 + 0.0050 * ss(0, 0.30, v), o);
    },
    color: scale3(TONE.hair, 0.78), surf: hairSurf, lit: 0.72,
  });

  /**
   * A lock along a path. `rows` is [how far along, x, y, z, half width, half
   * thickness]. It winds a little about that path, which seen from any side is a
   * wave, and its flat side faces away from the neck.
   */
  const lock = (rows, o) => {
    const ribs = o.ribs || 0, twist = o.twist || 0;
    const at = curve(rows), r = [0, 0, 0, 0, 0], q = [0, 0, 0, 0, 0];
    const kept = [new Float64Array(9), new Float64Array(9)], keptV = [NaN, NaN];
    let next = 0;
    const turns = o.waves || 0, amp = o.amp || 0, ph = o.phase || 0;
    const middle = (v, out) => {
      at(v, out);
      const k = amp * ss(o.from || 0, (o.from || 0) + 0.25, v), a = v * turns * Math.PI * 2 + ph;
      const d = Math.hypot(out[0], out[2] + 0.01) || 1, ox = out[0] / d, oz = (out[2] + 0.01) / d;
      const across = Math.sin(a) * k, away = Math.cos(a) * k * 0.55;
      out[0] += oz * across + ox * away; out[2] += -ox * across + oz * away;
      return out;
    };
    const frame = (v) => {
      if (keptV[0] === v) return kept[0];
      if (keptV[1] === v) return kept[1];
      const f = kept[next]; keptV[next] = v; next ^= 1;
      const e = v > 0.99 ? -0.004 : 0.004;
      middle(v + e, q); const x1 = q[0], y1 = q[1], z1 = q[2];
      middle(v, r);
      const tx = (x1 - r[0]) / e, ty = (y1 - r[1]) / e, tz = (z1 - r[2]) / e;
      // Out from the middle of the head above, out from the neck below.
      const cx = r[0], cy = r[1] > ey ? r[1] - ey : 0, cz = r[2] + 0.012;
      let ax = ty * cz - tz * cy, ay = tz * cx - tx * cz, az = tx * cy - ty * cx;
      let l = Math.hypot(ax, ay, az) || 1; ax /= l; ay /= l; az /= l;
      let nx = ay * tz - az * ty, ny = az * tx - ax * tz, nz = ax * ty - ay * tx;
      l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      f[0] = r[0]; f[1] = r[1]; f[2] = r[2];
      f[3] = ax * r[3]; f[4] = ay * r[3]; f[5] = az * r[3];
      f[6] = nx * r[4]; f[7] = ny * r[4]; f[8] = nz * r[4];
      return f;
    };
    const tone = o.tone || 1;
    b.patch({
      us: steps(o.sides || 6), vs: steps(o.rows || 7), wrap: true, shade: o.shade || 0, far: [2, 2], bones: o.bones || 'head', surf: hairSurf,
      fn: (u, v, out) => {
        const f = frame(v), t = u * Math.PI * 2, k = ribs ? 1 + 0.17 * Math.cos(ribs * t + twist * v) : 1, a = Math.cos(t) * k, n = Math.sin(t) * k;
        out[0] = f[0] + f[3] * a + f[6] * n; out[1] = f[1] + f[4] * a + f[7] * n; out[2] = f[2] + f[5] * a + f[8] * n;
      },
      color: (u, v) => scale3(TONE.hair, tone * (0.78 + 0.30 * v) * (ribs ? 0.80 + 0.24 * Math.cos(ribs * u * Math.PI * 2 + twist * v) : 1)),
      lit: (u, v) => 0.82 + 0.18 * Math.max(0, Math.sin(u * Math.PI * 2)) - (ribs ? 0.16 * (1 - Math.cos(ribs * u * Math.PI * 2 + twist * v)) : 0),
    });
  };
  /** A point just off the skull, for a lock to start from or lie along. */
  const on = (t, th, y, h, w, thick) => { const p = [0, 0, 0]; H.shell(th, y, h, p); return [t, p[0], p[1], p[2], w, thick]; };

  // --- THE SHEET. A column of it is one strand: it leaves the parting, goes over
  // the skull by the shortest way to where it lets go of it, and hangs from there.
  // `a` is how far round it hangs: 0 down the back, below 0 toward the right cheek.
  const RIGHT = hang('swingR'), LEFT = hang('swingL');
  const HANG = curve([
    // y, half width, how far back, how far forward at the sides
    [1.000, 0.090, 0.142, 0.100], [1.060, 0.126, 0.160, 0.104], [1.150, 0.150, 0.170, 0.104], [1.240, 0.152, 0.162, 0.092],
    [1.320, 0.147, 0.156, 0.078], [1.400, 0.143, 0.155, 0.076], [1.480, 0.137, 0.153, 0.082], [1.560, 0.124, 0.140, 0.096], [1.640, 0.080, 0.095, 0.080],
  ]);
  const _h = [0, 0, 0];
  const EDGE_R = -1.98, EDGE_L = 1.86, LOCKS = 13;
  const CY = 1.525, CZ = -0.012;                                   // the middle of the skull
  const tones = Array.from({ length: LOCKS + 1 }, () => 0.90 + 0.22 * R()), offs = Array.from({ length: LOCKS + 1 }, () => R() * 1.4 - 0.7);
  /** Which lock a strand is in, and how far up its side: 0 in the groove between two. */
  const _k = [0, 0];
  const lockOf = (u) => {
    const w = clamp(u + 0.018 * Math.sin(u * 21) + 0.012 * Math.sin(u * 47 + 1), 0, 0.99999) * LOCKS, i = Math.floor(w), x = w - i;
    _k[0] = i; _k[1] = Math.pow(Math.sin(Math.PI * x), 0.62);
    return _k;
  };
  const ON = 0.36;                                                 // the share of a strand that lies on the skull
  const sheet = (u, v, lift, o) => {
    lockOf(u);
    const ridge = _k[1], mine = offs[_k[0]] * ridge, a0 = mix(EDGE_R, EDGE_L, u), side = Math.abs(a0) / 1.9;
    // Where it leaves the parting: the front of it for what frames the face, the
    // crown for what goes down the back.
    const pt = clamp(1.10 - side, 0, 1);
    let sx = 0.032 - 0.018 * pt, sy = mix(0.070, 0.120, Math.min(1, pt * 2.0)), sz = mix(0.092, -0.052, pt);
    let l = Math.hypot(sx / 0.103, sy / 0.120, sz / 0.115); sx /= l; sy /= l; sz /= l;
    // Where it lets go, at the height of the eyes.
    const yTop = 1.478;
    HANG(yTop, _h);
    const tuck = 1 - 0.22 * ss(0.80, 1.04, side);                  // in toward the cheek, at the very edge
    const ca = -Math.cos(a0), tx = Math.sin(a0) * _h[0] * tuck, tz = ca * (ca > 0 ? _h[2] : _h[1]);
    const over = clamp(v / ON, 0, 1);
    if (over < 1) {
      const e = over;
      let x = mix(sx, tx, e), y = mix(sy, yTop - CY, e) - 0.012 * ss(0.7, 1.04, side) * Math.sin(Math.PI * e), z = mix(sz, tz - CZ, e);
      // Out to the size of the head, plus what hair adds: least at the parting, most
      // over the crown and the sides.
      const r = Math.hypot(x / 0.103, y / 0.120, z / 0.115);
      const puff = 1.050 + (0.19 + 0.07 * ss(-0.4, -1.6, a0)) * ss(0, 0.42, e) * (1 - 0.72 * ss(0.80, 1.04, side)), end = Math.hypot(tx / 0.103, (yTop - CY) / 0.120, (tz - CZ) / 0.115);
      const size = mix(puff, end, ss(0.55, 1, e)) / r;
      const k = size + ((ridge - 0.6) * 0.085 * ss(0.10, 0.50, e) + lift / 0.11);
      o[0] = x * k; o[1] = CY + y * k; o[2] = CZ + z * k;
      return;
    }
    const t = (v - ON) / (1 - ON);
    // The end is not cut straight: every lock comes to a point of its own.
    const low = 1.045 + 0.055 * (1 - ridge) + 0.030 * Math.abs(mine) + 0.030 * side * side;
    const y = mix(yTop, low, t);
    HANG(y, _h);
    // Broad waves, a hand's breadth each, a little out of step with the next lock.
    const deep = ss(0.02, 0.35, t), wave = (yTop - y) * 47 + u * 4.2 + mine;
    const a = a0 + 0.085 * deep * Math.sin(wave) * (1 - 0.35 * side);
    const c = -Math.cos(a), out = 1 + (ridge - 0.6) * 0.105 + deep * 0.062 * Math.sin(wave + 1.3) + lift / 0.14 - 0.16 * ss(0.86, 1, t);
    o[0] = Math.sin(a) * _h[0] * out * mix(tuck, 1, ss(0, 0.45, t)); o[1] = y; o[2] = c * (c > 0 ? _h[2] : _h[1]) * out - 0.004;
  };
  const sheetBones = (w, u, v, p) => {
    // The sides swing with their own side and the back with the middle, or the
    // whole of it would move like a curtain.
    const k = ss(1.430, 1.300, p[1]), s = ss(0.35, 1.25, Math.abs(mix(EDGE_R, EDGE_L, u)));
    w.push('head', 1 - k, 'swing', k * (1 - s), u < 0.5 ? 'swingR' : 'swingL', k * s);
  };
  b.patch({
    us: steps(52), vs: [0, 0.035, 0.08, 0.13, 0.185, 0.24, 0.30, 0.36, 0.44, 0.51, 0.58, 0.65, 0.72, 0.79, 0.86, 0.93, 1], shade: 1, far: [2, 2], bones: sheetBones, surf: hairSurf,
    fn: (u, v, o) => sheet(u, v, 0, o),
    color: (u, v) => { lockOf(u); return scale3(TONE.hair, tones[_k[0]] * mix(0.50, 1.02, _k[1]) * (0.84 + 0.26 * v)); },
    lit: (u, v) => { lockOf(u); return mix(0.42, 1, _k[1]) * (v < 0.04 ? 0.55 : 1); },
  });
  b.patch({                                       // its inside, as seen past the neck
    us: steps(10), vs: [0.30, 0.50, 0.75, 0.97], shade: 0, flip: true, bones: sheetBones, color: TONE.under, surf: hairSurf, lit: 0.42,
    fn: (u, v, o) => sheet(u, v, -0.012, o),
  });

  // --- THE BIG ONE, in front of the right shoulder: it comes off the cheek, over
  // the collar and down the front of the jumper.
  lock([
    [0, -0.118, 1.505, 0.018, 0.022, 0.016], [0.16, -0.130, 1.425, 0.036, 0.040, 0.025], [0.36, -0.130, 1.330, 0.076, 0.051, 0.031],
    [0.55, -0.124, 1.250, 0.124, 0.054, 0.033], [0.74, -0.112, 1.168, 0.156, 0.047, 0.031], [0.88, -0.101, 1.100, 0.167, 0.034, 0.024], [0.95, -0.090, 1.062, 0.160, 0.021, 0.015], [1, -0.076, 1.036, 0.148, 0.005, 0.004],
  ], { waves: 2.1, amp: 0.017, phase: 0.3, from: 0.08, tone: 1.04, rows: 16, sides: 13, ribs: 3, twist: 3.4, bones: RIGHT, shade: 1 });
  // --- and one that got away on the other side, down behind the collar.
  lock([[0, 0.122, 1.500, 0.016, 0.016, 0.012], [0.25, 0.138, 1.405, 0.024, 0.026, 0.018], [0.5, 0.146, 1.310, 0.030, 0.027, 0.020], [0.78, 0.150, 1.205, 0.050, 0.022, 0.017], [1, 0.140, 1.110, 0.064, 0.003, 0.003]],
    { waves: 2.0, amp: 0.014, phase: 2.2, from: 0.10, tone: 1.06, rows: 10, sides: 6, bones: LEFT });

  b.occlude([
    [0, 1.490, 0, 0.100], [0, 1.590, 0, 0.095], [0, 1.180, 0, 0.115], [0, 1.050, 0, 0.115], [0, 0.900, 0, 0.115],
    [0.190, 1.120, 0, 0.050], [-0.190, 1.120, 0, 0.050], [0.080, 0.660, 0, 0.070], [-0.080, 0.660, 0, 0.070], [0.080, 0.460, 0, 0.056], [-0.080, 0.460, 0, 0.056],
    [0.080, 0.220, 0, 0.050], [-0.080, 0.220, 0, 0.050],
  ]);
  return b.finish();
}
