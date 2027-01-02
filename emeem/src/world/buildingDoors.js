import { lips, lids, WARM, S, C, bars, surround, sconce } from './buildingKit.js';
import { DOOR_W, DOOR_H, classic, plain } from './buildingParts.js';

/**
 * world/buildingDoors.js - ways in: the door, what frames it, and the steps up to it.
 *
 * They stand about the middle of the doorway (s = 0), on the pavement (y = 0), against the
 * wall (o = 0). Two families, because there are two heights of parlour floor in the town:
 *   high  a flight of eight brownstone steps, 1.34 m: you can walk up, or hop onto it
 *   low   three steps of granite, half a metre
 * What is solid about the steps is STEPS, in the same measures. Keep the two in line.
 */
export const HIGH = 1.34;
export const LOW = 0.5;
const LAND = 1.05, TREAD = 0.27, N = 8;
/** [half width, from the wall, to, height]: every rise is one a person can walk up (STEP_HEIGHT in config.js). */
export const STEPS = {
  high: [[1.25, -0.6, LAND, HIGH], [1.1, LAND, LAND + 2 * TREAD, HIGH * 0.75], [1.1, LAND + 2 * TREAD, LAND + 4 * TREAD, HIGH * 0.5], [1.1, LAND + 4 * TREAD, LAND + 6 * TREAD + 0.1, HIGH * 0.25]],
  low: [[1.1, 0, 0.62, LOW], [1.25, 0.62, 1.1, LOW / 2]],
};
export const REACH = { high: LAND + 7 * TREAD + 0.35, low: 1.15 };

const W = DOOR_W / 2;
const TROD = 0.045;      // the snow on steps: you walk on it, and it is swept now and then
/** The lantern by the door shines on the snow before it, so far from the wall. */
const lantern = (M, o) => { M.warm = WARM.lamp(0.85 / (1 + (o * o) / 1.9)); };
const stone = (M) => M.use(S.LOOK, C.TRIM);

/** The sides and the ceiling of the way in, and its back with the door in it. */
function recess(M, up, deep, { leaf = 'double', w = 1.5, h = 2.35, side = 0, panel = S.LOOK, panelSlot = C.TRIM, arch = 0, slot = C.DOOR } = {}) {
  const top = up + DOOR_H;
  if (M.lod === 2) {
    M.use(S.PAINT, C.BLACK).face(-W, up, W, top, 0.02, 0.3);
    M.bit(leaf, -w / 2, up, w / 2, up + h, 0.05, { slot, ao: 0.75 });
    return;
  }
  M.use(panel, panelSlot);
  M.reveal(-W, up, W, top, -deep, 0, { bottom: false, deep: 0.5, near: 0.85 });
  M.use(S.LOOK, C.BASE).top(-W, -deep, W, 0.0, up, 0.6);
  // The back of it: jambs, the door, a light over the door.
  M.use(panel, panelSlot);
  const o = -deep, t = up + h;
  M.face(-W, up, -w / 2 - side, top, o, 0.55); M.face(w / 2 + side, up, W, top, o, 0.55);
  M.bit(leaf, -w / 2, up, w / 2, t, o + 0.02, { slot, ao: 0.78 });
  M.use(S.PAINT, side ? C.WHITE : slot);
  M.box(-w / 2 - side, t - 0.02, o, w / 2 + side, t + 0.07, o + 0.07, M.lod ? 'FB' : 'FTB', 0.7);
  M.room = [-1.6, up, 3.2, 3.3]; M.die = 91;
  if (!arch) M.glass(-w / 2 - side, t + 0.07, w / 2 + side, top, o + 0.01, null, bars(side ? 5 : 2, 1, 0, 1), false, side ? C.WHITE : slot);
  if (side) {
    for (const d of [-1, 1]) {
      const a = d < 0 ? -w / 2 - side : w / 2 + 0.06, b = d < 0 ? -w / 2 - 0.06 : w / 2 + side;
      M.use(S.PAINT, C.WHITE); M.face(a, up, b, up + 0.75, o + 0.03, 0.75);
      if (!M.lod) { M.box(a + 0.05, up + 0.12, o + 0.03, b - 0.05, up + 0.62, o + 0.05, 'FLRT'); M.box(d < 0 ? b : a - 0.06, up, o, d < 0 ? b + 0.06 : a, t, o + 0.08, 'FLR', 0.8); }
      M.glass(a, up + 0.75, b, t, o + 0.02, null, bars(1, 5, 0, 1), false, C.WHITE);
    }
  }
}

/** Eight steps of stone with a landing on top. `cheeks`: walls of stone at either side; else you see the ends of the steps. */
function flight(M, up, half, { slot = C.TRIM } = {}) {
  M.use(S.LOOK, slot);
  const end = LAND + (N - 1) * TREAD;
  if (M.lod === 2) {
    lantern(M, 0.8); M.top(-half, 0, half, LAND, up, 0.9); lantern(M, 1.8);
    M.quad([-half, 0, end], [half, 0, end], [half, up, LAND], [-half, up, LAND], 1, 0.8); M.warm = null;
    M.quad([-half, 0, 0], [-half, 0, end], [-half, up, LAND], [-half, up, 0], 2, 0.8); M.quad([half, 0, end], [half, 0, 0], [half, up, 0], [half, up, LAND], 2, 0.8);
    return;
  }
  const r = up / N, nose = M.lod ? 0 : 0.035;
  lantern(M, 0.7); M.top(-half, -0.02, half, LAND + nose, up, [[1], [1], [0.75], [0.75]], lids(TROD));
  for (let i = 0; i < N; i++) {
    const y = up - r * (i + 1), o = LAND + i * TREAD;
    lantern(M, o);
    M.face(-half, y, half, y + r - (nose ? 0.05 : 0), o, [[0.62, 0, 0.35], [0.62, 0, 0.35], [0.85], [0.85]], nose ? null : lips(TROD, r));
    if (nose) { M.face(-half, y + r - 0.05, half, y + r, o + nose, 1, lips(TROD, 0.05)); M.under(-half, o, half, o + nose, y + r - 0.05, 0.4); }
    if (i < N - 1) M.top(-half, o, half, o + TREAD + nose, y, [[1], [1], [0.7, 0, 0.25], [0.7, 0, 0.25]], lids(TROD));
    for (const d of [-1, 1]) { const s = half * d; if (d < 0) M.left(s, 0, y + r, i ? o - TREAD : 0, o, 0.85, lips(TROD, y + r)); else M.right(s, 0, y + r, i ? o - TREAD : 0, o, 0.85, lips(TROD, y + r)); }
  }
  M.warm = null;
}

const CAP = 0.1;
/** A slanting wall beside the steps from the landing to the newel, `t` thick, `h` above the nosings. */
function cheek(M, d, half, up, h, t, out = LAND + (N - 1) * TREAD) {
  const a = d < 0 ? -half - t : half, b = a + t;
  const P = [[0, up + h], [LAND - 0.05, up + h], [out, h + up / N], [out, 0]];
  // What you see of it from the side, from above and from the front.
  for (const s of [a, b]) for (let i = 0; i < 2; i++) {
    const [o0, y0] = P[i], [o1, y1] = P[i + 1];
    if (s === a) M.quad([s, 0, o0], [s, 0, o1], [s, y1, o1], [s, y0, o0], 2, 0.9, null, null, M.lod ? lips(CAP, y0, y1) : null); else M.quad([s, 0, o1], [s, 0, o0], [s, y0, o0], [s, y1, o1], 2, 0.9, null, null, M.lod ? lips(CAP, y1, y0) : null);
  }
  const e = M.lod ? 0 : 0.045;
  for (let i = 0; i < 2; i++) {
    const [o0, y0] = P[i], [o1, y1] = P[i + 1];
    M.quad([a - e, y1, o1], [b + e, y1, o1], [b + e, y0, o0], [a - e, y0, o0], 1, 1, null, null, lids(CAP));
    if (e) for (const s of [a - e, b + e]) { const q = s < (a + b) / 2; M.quad(q ? [s, y0 - 0.09, o0] : [s, y1 - 0.09, o1], q ? [s, y1 - 0.09, o1] : [s, y0 - 0.09, o0], q ? [s, y1, o1] : [s, y0, o0], q ? [s, y0, o0] : [s, y1, o1], 2, 0.95, null, null, lips(CAP, 0.09)); }
  }
}

/** A carved post at the foot of the steps. */
function newel(M, s, o, h, w = 0.46) {
  const r = w / 2;
  if (M.lod === 2) { M.box(s - r, 0, o - r, s + r, h, o + r, 'FLRT'); return; }
  M.box(s - r - 0.05, 0, o - r - 0.05, s + r + 0.05, 0.22, o + r + 0.05, 'FLRTK');
  M.box(s - r, 0.22, o - r, s + r, h - 0.2, o + r, 'FLRK');
  if (!M.lod) {
    M.box(s - r + 0.08, 0.36, o + r, s + r - 0.08, h - 0.34, o + r + 0.025, 'FLRT');
    M.box(s - r - 0.025, 0.36, o - r + 0.08, s - r, h - 0.34, o + r - 0.08, 'LFT'); M.box(s + r, 0.36, o - r + 0.08, s + r + 0.025, h - 0.34, o + r - 0.08, 'RFT');
  }
  M.box(s - r - 0.06, h - 0.2, o - r - 0.06, s + r + 0.06, h - 0.06, o + r + 0.06, M.lod ? 'FLRTK' : 'FLRTBK');
  if (!M.lod) { M.box(s - r + 0.02, h - 0.06, o - r + 0.02, s + r - 0.02, h, o + r - 0.02, 'FLRTK'); M.lathe(s, o, [[h, 0.09], [h + 0.05, 0.13], [h + 0.16, 0.17], [h + 0.28, 0.13], [h + 0.36, 0.02]], 9); } else M.lathe(s, o, [[h - 0.06, 0.14], [h + 0.14, 0.17], [h + 0.32, 0.03]], 5);
}

/** A railing out of the picture of parts, going down with the steps: a sheared strip, seen from both sides. */
function fall(M, s, name, h, up, { o0 = 0.05, lift = 0 } = {}) {
  const end = LAND + (N - 1) * TREAD;
  const pts = [[o0, up], [LAND, up], [end + 0.02, up / N]];
  for (let i = 0; i < 2; i++) {
    const [a, ya] = pts[i], [b, yb] = pts[i + 1], k = (b - a) / 1.02, n = Math.max(1, Math.round(k));
    for (let j = 0; j < n; j++) {
      const p = a + ((b - a) * j) / n, q = a + ((b - a) * (j + 1)) / n, yp = ya + ((yb - ya) * j) / n + lift, yq = ya + ((yb - ya) * (j + 1)) / n + lift;
      const uv = M.cut(name, [0, 0, Math.min(1, k / n), 1]);
      M.use(S.BITS, C.IRON);
      M.quad([s, yp, p], [s, yq, q], [s, yq + h, q], [s, yp + h, p], uv, 0.95); M.quad([s, yq, q], [s, yp, p], [s, yp + h, p], [s, yq + h, q], [uv[1], uv[0], uv[3], uv[2]], 0.95);
    }
    M.use(S.PAINT, C.IRON);
    if (M.lod === 0) M.tube([[s, ya + h + lift, a], [s, yb + h + lift, b]], 0.028, 5); else if (M.lod === 1) M.quad([s - 0.03, yb + h + lift, b], [s + 0.03, yb + h + lift, b], [s + 0.03, ya + h + lift, a], [s - 0.03, ya + h + lift, a], 1, 1, null, null, lids(0.03));
  }
}
/** The same of plain bars, each of them there when you are close. */
function barsDown(M, s, h, up) {
  const end = LAND + (N - 1) * TREAD;
  if (M.lod) { fall(M, s, 'bars', h, up); return; }
  M.use(S.PAINT, C.IRON);
  const y = (o) => (o <= LAND ? up : up - ((o - LAND) / TREAD) * (up / N));
  for (const [dy, r] of [[h, 0.022], [0.12, 0.012]]) M.tube([[s, up + dy, 0.02], [s, up + dy, LAND], [s, y(end) + dy, end]], r, 5);
  for (let o = 0.1; o < end; o += 0.125) M.box(s - 0.009, y(o) + 0.02, o - 0.009, s + 0.009, y(o) + h, o + 0.009, 'FLRK', 0.9);
  for (const o of [LAND, end]) { M.box(s - 0.022, y(o) - 0.1, o - 0.022, s + 0.022, y(o) + h + 0.08, o + 0.022, 'FLRK'); M.lathe(s, o, [[y(o) + h + 0.08, 0.02], [y(o) + h + 0.12, 0.045], [y(o) + h + 0.18, 0.035], [y(o) + h + 0.24, 0.004]], 7); }
}

/** A column, standing at [s, o]. */
export function column(M, s, o, y0, y1, r) {
  const h = y1 - y0;
  if (M.lod === 2) { M.lathe(s, o, [[y0, r], [y1, r * 0.86]], 5); return; }
  M.box(s - r * 1.35, y0, o - r * 1.35, s + r * 1.35, y0 + r * 0.55, o + r * 1.35, 'FLRTK');
  M.lathe(s, o, M.lod ? [[y0 + r * 0.5, r * 1.1], [y0 + r, r], [y1 - r * 1.2, r * 0.84], [y1 - r * 0.5, r * 1.15]] : [[y0 + r * 0.55, r * 1.25], [y0 + r * 0.8, r * 1.28], [y0 + r, r * 1.02], [y0 + h * 0.35, r], [y1 - r * 1.3, r * 0.84], [y1 - r * 1.15, r * 0.95], [y1 - r, r * 0.86], [y1 - r * 0.5, r * 1.2]], M.lod ? 7 : 14);
  M.box(s - r * 1.3, y1 - r * 0.5, o - r * 1.3, s + r * 1.3, y1, o + r * 1.3, M.lod ? 'FLR' : 'FLRBK');
}

/** A hood of stone on two carved brackets. */
function hood(M, y, { out = 0.62, w = W + 0.42, peak = 0 } = {}) {
  stone(M);
  if (M.lod < 2) for (const s of [-w + 0.05, w - 0.3]) M.run(M.lod ? [[y - 0.75, 0], [y - 0.6, 0.14], [y - 0.1, out * 0.75], [y, out * 0.75]] : [[y - 0.8, 0], [y - 0.74, 0.1], [y - 0.55, 0.17], [y - 0.38, 0.15], [y - 0.2, out * 0.45], [y - 0.06, out * 0.8], [y, out * 0.8]], s, s + 0.25, 'c', 'c', 0.9);
  M.run(M.lod ? plain(y, 0.42, out) : classic(y, 0.44, out), -w, w, M.lod === 2 ? 0 : 'c', M.lod === 2 ? 0 : 'c');
  if (peak) { const z = y + 0.42; M.quad([-w, z, out * 0.9], [w, z, out * 0.9], [0, z + peak, out * 0.9], [0, z + peak, out * 0.9], 0, 1); M.quad([-w - 0.05, z, out], [0, z + peak + 0.06, out], [0, z + peak + 0.06, 0], [-w - 0.05, z, 0], 1, 1); M.quad([0, z + peak + 0.06, out], [w + 0.05, z, out], [w + 0.05, z, 0], [0, z + peak + 0.06, 0], 1, 1); }
}

export const DOORS = {
  /** Solid stone: cheek walls with a cap, carved newels, a hood on brackets. */
  stone: {
    up: 'high',
    make(M) {
      recess(M, HIGH, 0.6, { leaf: 'double', w: 1.52 });
      flight(M, HIGH, 0.98);
      stone(M); for (const d of [-1, 1]) cheek(M, d, 0.98, HIGH, 0.42, 0.3, LAND + (N - 2) * TREAD);
      stone(M); for (const d of [-1, 1]) { newel(M, d * 1.13, LAND + (N - 1) * TREAD - 0.02, 1.2); if (M.lod < 2) M.box(d * 1.13 - 0.2, 0, 0.0, d * 1.13 + 0.2, HIGH + 0.95, 0.4, 'FLRT'); }
      stone(M); surround(M, -W, HIGH, W, HIGH + DOOR_H, { w: 0.26, out: 0.12, ears: true });
      hood(M, HIGH + DOOR_H + 0.3, { peak: 0.5 });
      if (M.lod === 0) { M.use(S.LOOK, C.TRIM).box(-0.5, HIGH + DOOR_H + 0.86, 0.5, 0.5, HIGH + DOOR_H + 0.9, 0.6, 'FTB'); sconce(M, -W - 0.13, HIGH + 2.0); M.bit('bells', W + 0.06, HIGH + 1.2, W + 0.18, HIGH + 1.5, 0.125, {}); }
    },
  },

  /** South End: the same flight, and down both sides of it a band of cast iron like black lace. */
  iron: {
    up: 'high',
    make(M) {
      recess(M, HIGH, 0.55, { leaf: 'double', w: 1.52 });
      flight(M, HIGH, 1.12);
      for (const d of [-1, 1]) fall(M, d * 1.06, 'curl', 0.92, HIGH, {});
      if (M.lod < 2) {
        M.use(S.PAINT, C.IRON);
        for (const d of [-1, 1]) M.lathe(d * 1.06, LAND + (N - 1) * TREAD + 0.06, M.lod ? [[0, 0.1], [1.1, 0.07], [1.3, 0.03]] : [[0, 0.15], [0.12, 0.15], [0.16, 0.09], [0.5, 0.07], [0.56, 0.1], [0.62, 0.06], [1.05, 0.055], [1.1, 0.11], [1.16, 0.12], [1.28, 0.08], [1.36, 0.01]], M.lod ? 5 : 9);
      }
      stone(M); surround(M, -W, HIGH, W, HIGH + DOOR_H, { w: 0.2, out: 0.09 });
      hood(M, HIGH + DOOR_H + 0.24, { out: 0.5 });
      if (M.lod === 0) { M.use(S.LOOK, C.TRIM).box(-0.12, HIGH + DOOR_H - 0.06, 0, 0.12, HIGH + DOOR_H + 0.34, 0.18, 'FLRTB'); sconce(M, W + 0.14, HIGH + 2.05); }
    },
  },

  /** A porch of stone on two columns, a railing of plain bars going up to it. */
  portal: {
    up: 'high',
    make(M) {
      recess(M, HIGH, 0.5, { leaf: 'four', w: 1.05, side: 0.3, panel: S.LOOK, panelSlot: C.TRIM });
      flight(M, HIGH, 1.12);
      stone(M);
      const y = HIGH + DOOR_H - 0.12, o = LAND - 0.22;
      for (const d of [-1, 1]) { stone(M); column(M, d * 1.0, o, HIGH, y, 0.15); if (M.lod < 2) M.box(d * 1.0 - 0.17, HIGH, 0, d * 1.0 + 0.17, y, 0.1, 'FLR', 0.8); barsDown(M, d * 1.08, 0.9, HIGH); }
      stone(M);
      M.box(-1.2, y, 0, 1.2, y + 0.34, LAND - 0.02, M.lod === 2 ? 'FLR' : 'FLRB', 0.97);
      const q = M.lod ? plain(y + 0.34, 0.2, 0.16) : classic(y + 0.3, 0.26, 0.17);
      M.runAlong(q, [[-1.2, 0], [-1.2, LAND - 0.02], [1.2, LAND - 0.02], [1.2, 0]], { l: 0, r: 0 });
      M.use(S.METAL, C.COPPER).top(-1.3, 0, 1.3, LAND + 0.1, y + 0.56, 1, lids(0.08));
      M.bit('scroll', -1.15, y + 0.56, 0, y + 1.1, LAND - 0.06, { slot: C.IRON }); M.bit('scroll', 0, y + 0.56, 1.15, y + 1.1, LAND - 0.06, { slot: C.IRON });
      if (M.lod === 0) { M.use(S.PAINT, C.BLACK).tube([[0, y, 0.45], [0, y - 0.28, 0.45]], 0.01, 3); M.lathe(0, 0.45, [[y - 0.62, 0.03], [y - 0.58, 0.09]], 6); M.lathe(0, 0.45, [[y - 0.3, 0.12], [y - 0.24, 0.02]], 6); M.use(S.LAMP, C.WHITE).lathe(0, 0.45, [[y - 0.58, 0.075], [y - 0.3, 0.11]], 6, [1, 0, 0, 1]); }
    },
  },

  /** Federal: a fan of glass over the door, a strip of it down either side, and white wood round both. */
  fan: {
    up: 'low',
    make(M) {
      const top = LOW + DOOR_H, w = 1.0, H = 2.2, o = -0.28;
      if (M.lod === 2) {
        M.use(S.PAINT, C.WHITE).face(-W - 0.12, 0, W + 0.12, top + 0.25, 0.02);
        M.bit('six', -w / 2, LOW, w / 2, LOW + H, 0.05, { slot: C.DOOR, ao: 0.85 });
        M.room = [-1.6, LOW, 3.2, 3.3]; M.glass(-0.85, LOW + H + 0.1, 0.85, top - 0.1, 0.05, null, bars(5, 1, 0, 1), false, C.WHITE);
      } else {
        M.use(S.PAINT, C.WHITE).reveal(-W, LOW, W, top, o, 0, { bottom: false, deep: 0.7 });
        M.face(-W, LOW, W, top, o - 0.005, 0.8);
        M.bit('six', -w / 2, LOW, w / 2, LOW + H, o + 0.04, { slot: C.DOOR, ao: 0.9 });
        M.room = [-1.6, LOW, 3.2, 3.3]; M.die = 23;
        for (const d of [-1, 1]) {
          const a = d < 0 ? -0.86 : 0.58;
          M.use(S.PAINT, C.WHITE).box(a, LOW, o, a + 0.28, LOW + 0.7, o + 0.05, 'FT', 0.9);
          M.glass(a + 0.02, LOW + 0.72, a + 0.26, LOW + H - 0.02, o + 0.02, null, bars(1, 4, 0, 1), false, C.WHITE);
          M.use(S.PAINT, C.WHITE); if (M.lod === 0) for (const s of [d * 0.54, d * 0.9]) M.lathe(s, o + 0.05, [[LOW, 0.055], [LOW + 0.1, 0.045], [LOW + H - 0.12, 0.038], [LOW + H, 0.055]], 7); 
        }
        // The fan: an ellipse of eleven panes, drawn by the glass and crossed by ribs that are there.
        const y = LOW + H + 0.1, R = 0.86, r = 0.62, n = M.lod ? 6 : 12;
        M.use(S.PAINT, C.WHITE).box(-W, y - 0.1, o, W, y, o + 0.1, 'FTB', 0.9);
        const p = (i, k) => { const a = Math.PI * (1 - i / n); return [Math.cos(a) * R * k, y + Math.sin(a) * r * k, o + 0.02]; };
        const { mat, slot } = M;
        for (let i = 0; i < n; i++) {
          M.use(S.GLASS, C.WHITE);
          const pl = [0.16 + 0, 0.24, 0.17, 0.07];
          M.quad([0, y, o + 0.02], p(i + 1, 1), p(i, 1), p(i, 1), [[0.5, 0], [0.5 + p(i + 1, 1)[0] / 2, 0.9], [0.5 + p(i, 1)[0] / 2, 0.9], [0.5 + p(i, 1)[0] / 2, 0.9]], [pl, pl, pl, pl], [32, 33, M.die, 0]);
          M.use(S.PAINT, C.WHITE);
          M.quad([...p(i + 1, 1).slice(0, 2), o + 0.06], [...p(i + 1, 1.1).slice(0, 2), o + 0.06], [...p(i, 1.1).slice(0, 2), o + 0.06], [...p(i, 1).slice(0, 2), o + 0.06], 0, 1);
          if (M.lod === 0 && i % 2 === 0 && i) { const a = p(i, 0.25), b = p(i, 0.98), t = 0.011; const nx = -(b[1] - a[1]), ny = b[0] - a[0], l = Math.hypot(nx, ny); M.quad([a[0] - (nx / l) * t, a[1] - (ny / l) * t, o + 0.035], [b[0] - (nx / l) * t, b[1] - (ny / l) * t, o + 0.035], [b[0] + (nx / l) * t, b[1] + (ny / l) * t, o + 0.035], [a[0] + (nx / l) * t, a[1] + (ny / l) * t, o + 0.035], 0, 1, null, [0, 0, 1]); }
        }
        M.use(mat, slot);
      }
      // Slim pilasters and a cornice.
      M.use(S.PAINT, C.WHITE);
      if (M.lod < 2) {
        for (const d of [-1, 1]) { const a = d < 0 ? -W - 0.2 : W; M.box(a, LOW * 0.5, 0, a + 0.2, top, 0.08, 'FLR'); if (!M.lod) { M.box(a - 0.03, LOW * 0.5, 0, a + 0.23, LOW + 0.16, 0.11, 'FLRT'); M.box(a - 0.03, top - 0.12, 0, a + 0.23, top, 0.11, 'FLRB'); for (const q of [0.05, 0.1, 0.15]) M.box(a + q - 0.008, LOW + 0.25, 0.08, a + q + 0.008, top - 0.2, 0.088, 'FLR', 0.7); } }
        M.run(M.lod ? plain(top, 0.34, 0.26) : classic(top, 0.36, 0.27), -W - 0.24, W + 0.24, 'c', 'c');
      }
      granite(M, 1.1);
      if (M.lod === 0) { sconce(M, W + 0.42, LOW + 1.95); M.bit('bells', -W - 0.16, LOW + 1.1, -W - 0.05, LOW + 1.38, 0.09, {}); }
    },
  },

  /** A door set back between panelled sides, with a light of four panes over it. */
  plain: {
    up: 'low',
    make(M) {
      recess(M, LOW, 0.7, { leaf: 'six', w: 1.1, h: 2.25, panel: S.PAINT, panelSlot: C.FRAME });
      M.use(S.ASHLAR, C.STONE); 
      if (M.lod < 2) { surround(M, -W, LOW, W, LOW + DOOR_H, { w: 0.2, out: 0.05, foot: false }); M.box(-W - 0.3, LOW + DOOR_H + 0.2, 0, W + 0.3, LOW + DOOR_H + 0.34, 0.16, 'FLRTB'); } else M.box(-W - 0.2, LOW + DOOR_H, 0, W + 0.2, LOW + DOOR_H + 0.3, 0.06, 'F');
      if (M.lod === 0) for (const d of [-1, 1]) for (const [a, b] of [[0.15, 1.0], [1.1, 2.1], [2.2, 2.85]]) { M.use(S.PAINT, C.FRAME); if (d < 0) M.box(-W, LOW + a, -0.6, -W + 0.02, LOW + b, -0.1, 'RFTB', 0.75); else M.box(W - 0.02, LOW + a, -0.6, W, LOW + b, -0.1, 'LFTB', 0.75); }
      granite(M, 1.1);
      if (M.lod < 2) {
        M.use(S.PAINT, C.IRON);
        for (const d of [-1, 1]) if (!M.lod) { M.tube([[d * 1.0, LOW + 0.9, 0.05], [d * 1.0, LOW + 0.9, 0.6], [d * 1.0, 0.95, 1.15]], 0.018, 5); for (const [o, a, b] of [[0.1, LOW, LOW + 0.9], [0.58, LOW, LOW + 0.9], [1.12, 0, 0.97]]) M.box(d * 1.0 - 0.012, a, o - 0.012, d * 1.0 + 0.012, b, o + 0.012, 'FLRK'); M.lathe(d * 1.0, 1.15, [[0.93, 0.02], [0.97, 0.045], [1.03, 0.03], [1.06, 0.003]], 6); }
        sconce(M, -W - 0.45, LOW + 2.0);
      }
    },
  },

  /** A little white porch on two columns, with an iron rail on its roof. */
  porch: {
    up: 'low',
    make(M) {
      recess(M, LOW, 0.3, { leaf: 'six', w: 1.0, h: 2.2, side: 0.34, panel: S.PAINT, panelSlot: C.WHITE });
      const y = LOW + DOOR_H - 0.15, out = 0.95;
      M.use(S.PAINT, C.WHITE);
      for (const d of [-1, 1]) { column(M, d * 0.98, out - 0.2, LOW, y, 0.12); if (M.lod < 2) M.box(d * 0.98 - 0.12, LOW, 0, d * 0.98 + 0.12, y, 0.07, 'FLR', 0.85); }
      M.box(-1.16, y, 0, 1.16, y + 0.3, out, M.lod === 2 ? 'FLR' : 'FLRB');
      M.runAlong(M.lod ? plain(y + 0.28, 0.2, 0.15) : classic(y + 0.26, 0.24, 0.16), [[-1.16, 0], [-1.16, out], [1.16, out], [1.16, 0]], { l: 0, r: 0 });
      if (!M.lod) for (let i = 0; i < 15; i++) { const s = -1.08 + i * 0.154; M.box(s - 0.03, y + 0.2, out, s + 0.03, y + 0.27, out + 0.05, 'FLRB', 0.8); }
      M.use(S.METAL, C.COPPER).top(-1.28, 0, 1.28, out + 0.12, y + 0.5, 1, lids(0.08));
      for (const [a, b] of [[-1.14, 0], [0, 1.14]]) M.bit('lace', a, y + 0.5, b, y + 1.12, out - 0.04, { slot: C.IRON });
      if (M.lod < 2) for (const s of [-1.14, 1.14]) M.bitSide('lace', s, y + 0.5, y + 1.12, 0, out - 0.04, 0, { slot: C.IRON, part: [0, 0, 0.9, 1] });
      lantern(M, 0.8); M.use(S.ASHLAR, C.STONE).box(-1.25, 0, 0, 1.25, LOW, out + 0.05, 'FLRT', 0.95, TROD); lantern(M, 1.4); M.box(-1.25, 0, out + 0.05, 1.25, LOW / 2, out + 0.4, 'FLRT', 0.9, TROD); M.warm = null;
    },
  },
};

/** Three steps of granite, worn in the middle. */
function granite(M, half) {
  M.use(S.ASHLAR, C.STONE); lantern(M, 0.6);
  if (M.lod === 2) { M.box(-half, 0, 0, half, LOW, 0.9, 'FLRT', 0.95, TROD); M.warm = null; return; }
  M.box(-half, LOW / 3, 0, half, LOW, 0.58, 'FLR', 0.9, TROD); M.top(-half, -0.35, half, 0.58, LOW, 0.95, lids(TROD));
  M.box(-half - 0.02, LOW / 3, 0.58, half + 0.02, (LOW * 2) / 3, 0.86, 'FLRT', 0.95, TROD); lantern(M, 1.3);
  M.box(-half - 0.06, 0, 0, half + 0.06, LOW / 3, 1.15, 'FLRT', 0.95, TROD); M.warm = null;
}
