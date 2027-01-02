import { lips, lids, BARE, S, C, bars, window_, railing } from './buildingKit.js';
import { classic, plain, teeth } from './buildingParts.js';

/**
 * world/buildingTops.js - what a house wears on its head, and what stands on that.
 *
 * A head starts at the eaves (y = 0) on the line of the front wall (o = 0) and covers
 * DEEP metres of the house behind it, walls at both ends included, so that it can be seen
 * from any side. `rise` is how high its flat part lies over the eaves, `flat` from where
 * to where it goes: that is where chimneys and the rest (THINGS) may stand.
 */
export const DEEP = 6.6;
const T = 0.3;              // how thick a party wall is where it comes out through the roof
const COPE = 0.11;          // the snow on it

/** The wall at either end, as it stands up out of the roof: an outline of [o, y] from the street backwards. */
function ends(M, W, line, { cap = true, slot = C.PARTY } = {}) {
  for (const s0 of [0, W - T]) {
    const s1 = s0 + T;
    for (let i = 0; i < line.length - 1; i++) {
      const [a, ya] = line[i], [b, yb] = line[i + 1];
      M.use(S.LOOK, slot);
      if (a !== b) { M.quad([s0, 0, b], [s0, 0, a], [s0, ya, a], [s0, yb, b], 2, 1); M.quad([s1, 0, a], [s1, 0, b], [s1, yb, b], [s1, ya, a], 2, 1); }
      if (cap) M.use(S.CONCRETE, C.STONE);
      const e = cap && M.lod < 2 ? 0.04 : 0, on = Math.abs(yb - ya) < 1.7 * Math.abs(a - b) ? COPE : 0;   // none beside a mansard: it slides off
      if (a !== b) { M.quad([s0 - e, ya + 0.05 * (e ? 1 : 0), a], [s1 + e, ya + (e ? 0.05 : 0), a], [s1 + e, yb + (e ? 0.05 : 0), b], [s0 - e, yb + (e ? 0.05 : 0), b], 1, 1, null, null, e ? lids(on) : null); if (e && !M.lod) for (const s of [s0 - e, s1 + e]) { const l = s < s0; M.quad(l ? [s, yb, b] : [s, ya, a], l ? [s, ya, a] : [s, yb, b], l ? [s, ya + 0.05, a] : [s, yb + 0.05, b], l ? [s, yb + 0.05, b] : [s, ya + 0.05, a], 2, 0.9, null, null, lips(on, 0.05)); } } else M.quad([s0 - e, ya, a], [s1 + e, ya, a], [s1 + e, yb, b], [s0 - e, yb, b], 0, 1);
    }
  }
}

/** The back of it, and the flat of tar and gravel. */
function flat(M, W, o0, y, back = true, lip = 0.35) {
  M.use(S.CONCRETE, C.ZINC).top(0, -DEEP, W, o0, y, [[0.8], [0.8], [0.8], [0.8]]);
  if (!back) return;
  M.use(S.LOOK, C.PARTY);
  M.quad([W, 0, -DEEP], [0, 0, -DEEP], [0, y + lip, -DEEP], [W, y + lip, -DEEP], 0, 1);
  if (lip) { M.face(T, y, W - T, y + lip, -DEEP + 0.25, 0.8); M.use(S.CONCRETE, C.STONE).top(0, -DEEP - 0.03, W, -DEEP + 0.28, y + lip, 1); }
}

const cornice = (M, W, y, h, out, { mat = S.LOOK, slot = C.TRIM } = {}) => { M.use(mat, slot).run(M.lod ? plain(y, h, out) : classic(y, h, out), 0, W, 'c', 'c'); };

/** Pairs of carved brackets under a cornice. */
function brackets(M, W, y, h, out, step) {
  if (M.lod) return;
  const n = Math.max(2, Math.round(W / step));
  for (let i = 0; i < n; i++) for (const d of [-0.09, 0.09]) { const s = (W * (i + 0.5)) / n + d; M.run([[y, 0], [y + h * 0.12, out * 0.28], [y + h * 0.5, out * 0.36], [y + h * 0.85, out * 0.85], [y + h, out * 0.85]], s - 0.055, s + 0.055, 'c', 'c', 0.8); }
}

/**
 * A window in the slope of a roof, its face upright at o. kind: 'peak' a little gable,
 * 'round' a barrel, 'flat' a lid that leans forward.
 */
function dormer(M, s, y, o, w, h, roof, kind, { mat = S.PAINT, slot = C.TRIM } = {}) {
  // Where its front stands behind the foot of a shallow roof there is no cheek to see.
  const back = (v) => Math.min(o, roof(v));
  const a = s - w / 2, b = s + w / 2, t = 0.13, n = M.lod ? 4 : 8;
  const wood = () => M.use(mat, slot);
  wood();
  const v0 = y + 0.12, v1 = y + h;
  const r = kind === 'round' ? 0.26 : 0;
  M.room = [a - 1, y - 0.7, w + 2, 2.8]; M.die = Math.round(s * 31 + 9) & 255;
  if (M.lod === 2) { M.face(a, y, b, v1 + r + 0.1, o, 0.95); window_(M, a + t, v0, b - t, v1, 0, { nx: 2, ny: 2 }); wood(); } else {
    M.hole(a, y, b, v1 + (r || 0.02) + 0.1, a + t, v0, b - t, v1, o, 0, r);
    const keep = [M.ox, M.oz]; M.ox += o * M.nx; M.oz += o * M.nz;
    M.reveal(a + t, v0, b - t, v1, -0.1, 0, { arch: r }); window_(M, a + t, v0, b - t, v1, 0.08, { kind: 'sash', nx: 2, ny: 2, arch: r });
    [M.ox, M.oz] = keep;
    wood(); M.box(a - 0.05, y, o - 0.05, b + 0.05, v0, o + 0.09, 'FLRT');
    if (!M.lod) for (const q of [a, b - t]) M.box(q + 0.02, v0, o, q + t - 0.02, v1, o + 0.03, 'FLR');
  }
  // Cheeks, clad like the roof; then its own little roof.
  M.use(S.LOOK, C.ROOF);
  const top = v1 + r + 0.1;
  M.quad([a, y, back(y)], [a, y, o], [a, top, o], [a, top, back(top)], 2, 0.85); M.quad([b, y, o], [b, y, back(y)], [b, top, back(top)], [b, top, o], 2, 0.85);
  const f = o + 0.14, e = 0.1;
  if (kind === 'peak') {
    const k = w * 0.34, m = s, z = top, bk = back(top + k) - 0.3;
    wood(); M.quad([a - e, z, f], [b + e, z, f], [m, z + k, f], [m, z + k, f], 0, 1); if (M.lod < 2) { M.box(a - e, z - 0.07, o, b + e, z, f + 0.02, 'FLRB', 0.95); }
    M.use(S.LOOK, C.ROOF); M.quad([a - e, z, f + 0.03], [m, z + k + 0.03, f + 0.03], [m, z + k + 0.03, bk], [a - e, z, bk], [[0, 0], [0, 1], [1.5, 1], [1.5, 0]], 1); M.quad([m, z + k + 0.03, f + 0.03], [b + e, z, f + 0.03], [b + e, z, bk], [m, z + k + 0.03, bk], [[0, 1], [0, 0], [1.5, 0], [1.5, 1]], 1);
    if (!M.lod) { wood(); for (const [p, q, yp, yq] of [[a - e, m, z, z + k], [m, b + e, z + k, z]]) M.quad([p, yp - 0.02, f + 0.05], [q, yq - 0.02, f + 0.05], [q, yq + 0.06, f + 0.05], [p, yp + 0.06, f + 0.05], 0, 1); }
  } else if (kind === 'round') {
    const A = M.arc(a - e, b + e, v1 + 0.08, r + 0.14, n), bk = back(top + 0.2) - 0.3;
    M.use(S.METAL, C.COPPER);
    for (let i = 0; i < n; i++) M.quad([A[i][0], A[i][1] + 0.06, f], [A[i + 1][0], A[i + 1][1] + 0.06, f], [A[i + 1][0], A[i + 1][1] + 0.06, bk], [A[i][0], A[i][1] + 0.06, bk], 1, 1);
    wood(); for (let i = 0; i < n; i++) M.quad([A[i][0], A[i][1] - 0.08, f], [A[i + 1][0], A[i + 1][1] - 0.08, f], [A[i + 1][0], A[i + 1][1] + 0.06, f], [A[i][0], A[i][1] + 0.06, f], 0, 1);
  } else {
    M.use(S.METAL, C.COPPER); const bk = back(top + 0.18) - 0.2; M.quad([a - e, top - 0.02, f + 0.05], [b + e, top - 0.02, f + 0.05], [b + e, top + 0.18, bk], [a - e, top + 0.18, bk], 1, 1); wood(); M.face(a - e, top - 0.12, b + e, top - 0.02, f + 0.05, 1); M.use(S.LOOK, C.ROOF); M.quad([a - e, top - 0.02, bk], [a - e, top - 0.02, f + 0.05], [a - e, top + 0.18, bk], [a - e, top + 0.18, bk], 2, 0.9); M.quad([b + e, top - 0.02, f + 0.05], [b + e, top - 0.02, bk], [b + e, top + 0.18, bk], [b + e, top + 0.18, bk], 2, 0.9);
  }
}

/** A mansard: one steep slope of slate, dormers in it, a curb of copper and a flat behind. */
function mansard(M, W, { lo = 0.44, hi = 2.75, o0 = 0.06, o1 = -0.95, kinds, band: two = false, head = 'bracket', at = null }) {
  const back = (y) => o0 + ((o1 - o0) * (y - lo)) / (hi - lo);
  const sl = Math.hypot(hi - lo, o1 - o0);
  if (head === 'bracket') { cornice(M, W, -0.16, 0.62, 0.5, { mat: S.PAINT, slot: C.COPPER }); brackets(M, W, -0.5, 0.55, 0.42, 1.3); } else if (head === 'stone') { cornice(M, W, -0.1, 0.55, 0.42); teeth(M, W, 0.02, 0.13, 0.24, 0.3, 0.1); } else { cornice(M, W, -0.06, 0.5, 0.36, { mat: S.PAINT, slot: C.FRAME }); teeth(M, W, 0.03, 0.1, 0.2, 0.2, 0.09); }
  // The gutter behind it, and the slope.
  M.use(S.METAL, C.COPPER).top(0, o0, W, 0.42, lo, 0.9);
  M.use(S.LOOK, C.ROOF);
  const strip = (ya, yb, slot) => { M.use(S.LOOK, slot); const q = (y) => ((y - lo) / (hi - lo)) * sl; M.quad([0, ya, back(ya)], [W, ya, back(ya)], [W, yb, back(yb)], [0, yb, back(yb)], [[0, q(ya)], [W, q(ya)], [W, q(yb)], [0, q(yb)]], [[1, 0, 0.25], [1, 0, 0.25], [1], [1]]); };
  if (two && M.lod < 2) { strip(lo, lo + 0.85, C.ROOF); strip(lo + 0.85, lo + 1.35, C.BASE); strip(lo + 1.35, hi, C.ROOF); } else strip(lo, hi, C.ROOF);
  const n = kinds.length, xs = at || kinds.map((_, i) => (W * (i + 0.5)) / n);
  kinds.forEach((k, i) => dormer(M, xs[i], lo + 0.3, 0.02, k === 'wide' ? 1.7 : 1.16, 1.3, back, k === 'wide' ? 'peak' : k));
  if (M.lod < 2) { M.use(S.METAL, C.COPPER).run([[hi - 0.04, o1], [hi - 0.04, o1 + 0.1], [hi + 0.08, o1 + 0.12], [hi + 0.12, o1 + 0.04], [hi + 0.12, o1 - 0.14]], 0, W, 0, 0); }
  flat(M, W, o1, hi + 0.02);
  ends(M, W, [[0.1, lo], [0.1, lo + 0.25], [o1 + 0.05, hi + 0.4], [-DEEP, hi + 0.4]]);
}

export const HEADS = {
  three: { rise: 2.77, front: 1.1, make: (M, W) => mansard(M, W, { kinds: W > 8 ? ['peak', 'peak', 'peak'] : ['peak', 'peak'] }) },
  barrel: { rise: 2.77, front: 1.1, make: (M, W) => mansard(M, W, { kinds: W > 8 ? ['round', 'round', 'round', 'round'] : ['round', 'round', 'round'], band: true, head: 'stone' }) },
  broad: { rise: 2.95, front: 1.1, make: (M, W) => mansard(M, W, { hi: 2.93, kinds: ['flat', 'wide', 'flat'], at: [W * 0.17, W * 0.5, W * 0.83], head: 'stone' }) },
  tall: { rise: 3.3, front: 1.0, make: (M, W) => mansard(M, W, { hi: 3.25, o1: -0.8, kinds: W > 8 ? ['peak', 'round', 'peak'] : ['round', 'peak'], head: 'wood', band: true }) },

  /** Federal: a slope to the street and one to the yard, a white wooden cornice, chimneys in the end walls. */
  ridge: {
    rise: 2.4, front: 3.3, flat: null,
    make(M, W) {
      const h = 2.75, m = -DEEP / 2, lo = 0.3, q = (o) => lo + (h - lo) * (o > m ? (0.22 - o) / (0.22 - m) : (o + DEEP + 0.15) / (m + DEEP + 0.15));
      cornice(M, W, -0.16, 0.44, 0.32, { mat: S.PAINT, slot: C.FRAME }); teeth(M, W, -0.04, 0.1, 0.17, 0.17, 0.08);
      const sl = Math.hypot(h - lo, 3.5);
      M.use(S.LOOK, C.ROOF);
      M.quad([0, lo, 0.22], [W, lo, 0.22], [W, h, m], [0, h, m], [[0, 0], [W, 0], [W, sl], [0, sl]], 1);
      M.quad([W, lo, -DEEP - 0.15], [0, lo, -DEEP - 0.15], [0, h, m], [W, h, m], [[0, 0], [W, 0], [W, sl], [0, sl]], 1);
      if (M.lod < 2) { M.use(S.METAL, C.COPPER).run([[h - 0.03, m + 0.12], [h + 0.05, m + 0.05], [h + 0.05, m - 0.05], [h - 0.03, m - 0.12]], 0, W, 0, 0); M.use(S.PAINT, C.ZINC).run([[lo - 0.12, 0.2], [lo - 0.12, 0.3], [lo + 0.02, 0.34], [lo + 0.02, 0.22]], 0, W, 'c', 'c'); }
      for (const s of W > 8 ? [W * 0.2, W * 0.5, W * 0.8] : [W * 0.28, W * 0.72]) dormer(M, s, 0.72, -0.5, 1.05, 1.1, (y) => 0.22 - ((y - lo) / (h - lo)) * (0.22 - m), 'peak', { slot: C.FRAME });
      M.use(S.LOOK, C.PARTY);
      M.quad([W, -0.02, -DEEP], [0, -0.02, -DEEP], [0, lo, -DEEP], [W, lo, -DEEP], 0, 0.8);
      ends(M, W, [[0.05, q(0.05) + 0.1], [m, h + 0.22], [-DEEP, q(-DEEP) + 0.1]], { cap: true });
      // A stack at either end, from before there was any other heat.
      for (const s of [0.02, W - 0.62]) {
        M.use(S.LOOK, C.PARTY).box(s, 0.8, m - 1.35, s + 0.6, h + 1.25, m - 0.1, 'FLRTK', 1, BARE); M.box(s - 0.05, h + 1.05, m - 1.4, s + 0.65, h + 1.17, m - 0.05, M.lod ? 'FLRK' : 'FLRTBK', 1, M.lod ? 0 : 0.03);
        if (M.lod < 2) for (let i = 0; i < 3; i++) M.use(S.PLASTER, C.CLAY).lathe(s + 0.3, m - 0.33 - i * 0.38, [[h + 1.25, 0.12], [h + 1.62, 0.1], [h + 1.66, 0.125], [h + 1.72, 0.115]], M.lod ? 5 : 8);
      }
    },
  },

  /** A parapet of brick set on edge and corbelled out, a cap of stone. */
  corbel: {
    rise: 0.12, front: 0.3,
    make(M, W) {
      M.use(S.LOOK, C.WALL);
      M.run(M.lod ? [[-0.5, 0], [-0.3, 0.14], [1.0, 0.14]] : [[-0.62, 0], [-0.62, 0.05], [-0.5, 0.05], [-0.5, 0.1], [-0.38, 0.1], [-0.38, 0.03], [0.02, 0.03], [0.02, 0.1], [0.12, 0.1], [0.12, 0.16], [0.95, 0.16]], 0, W, 'c', 'c');
      if (!M.lod) { teeth(M, W, -0.36, 0.34, 0.12, 0.24, 0.12); M.use(S.LOOK, C.TRIM); const n = Math.round(W / 1.6); for (let i = 0; i < n; i++) { const a = (W * i) / n + 0.16, b = (W * (i + 1)) / n - 0.16; M.box(a, 0.3, 0.16, b, 0.78, 0.185, 'FLRTB'); } }
      M.use(S.LOOK, C.WALL).face(0, 0.1, W, 0.95, -0.24, 0.7);
      M.use(S.CONCRETE, C.STONE); M.box(-0.02, 0.95, -0.3, W + 0.02, 1.06, 0.22, 'FLRTBK');
      flat(M, W, -0.24, 0.12, true, 0.5);
      ends(M, W, [[0.0, 0.95], [-DEEP, 0.75]]);
    },
  },

  /** Pressed copper, as deep as the builder could pay for, a small gable in the middle of it. */
  press: {
    rise: 0.15, front: 0.7,
    make(M, W) {
      const y = -0.25;
      cornice(M, W, y, 1.15, 0.78, { mat: S.PAINT, slot: C.COPPER });
      M.use(S.PAINT, C.COPPER);
      if (!M.lod) { brackets(M, W, y - 0.1, 0.68, 0.66, 1.05); teeth(M, W, y + 0.12, 0.1, 0.14, 0.2, 0.1); const n = Math.round(W / 1.05); for (let i = 0; i <= n; i++) { const s = (W * i) / n; M.lathe(Math.min(W - 0.12, Math.max(0.12, s)), 0.035, [[y + 0.24, 0.02], [y + 0.32, 0.1], [y + 0.4, 0.02]], 6); } }
      for (const s of [0.16, W - 0.16]) M.box(s - 0.16, y - 0.35, 0, s + 0.16, y + 1.3, 0.55, M.lod ? 'FLRT' : 'FLRTBK');
      const a = W / 2 - 1.15, b = W / 2 + 1.15, z = y + 1.1;
      M.quad([a, z, 0.66], [b, z, 0.66], [W / 2, z + 0.62, 0.66], [W / 2, z + 0.62, 0.66], 0, 1); M.quad([a - 0.1, z, 0.74], [W / 2, z + 0.7, 0.74], [W / 2, z + 0.7, 0], [a - 0.1, z, 0], 1, 1); M.quad([W / 2, z + 0.7, 0.74], [b + 0.1, z, 0.74], [b + 0.1, z, 0], [W / 2, z + 0.7, 0], 1, 1);
      if (!M.lod) M.lathe(W / 2, 0.66, [[z + 0.12, 0.01], [z + 0.24, 0.16], [z + 0.36, 0.01]], 8);
      M.use(S.LOOK, C.PARTY).face(0, 0.1, W, y + 1.12, -0.2, 0.7); M.use(S.METAL, C.COPPER).top(0, -0.2, W, 0.1, y + 1.13, 1);
      flat(M, W, -0.2, 0.12, true, 0.4);
      ends(M, W, [[-0.05, 0.85], [-DEEP, 0.7]]);
    },
  },

  /** A balustrade of stone, and a garden behind it if they are lucky. */
  rail: {
    rise: 0.35, front: 0.3,
    make(M, W) {
      cornice(M, W, -0.3, 0.66, 0.46); teeth(M, W, -0.12, 0.13, 0.24, 0.28, 0.12);
      M.use(S.LOOK, C.TRIM);
      M.box(0, 0.36, -0.3, W, 0.54, 0.02, 'FTK'); M.box(0, 1.16, -0.3, W, 1.3, 0.03, 'FTBK');
      const n = Math.round(W / 2.2);
      for (let i = 0; i <= n; i++) { const s = Math.min(W - 0.2, Math.max(0.2, (W * i) / n)); M.box(s - 0.2, 0.36, -0.34, s + 0.2, 1.38, 0.06, 'FLRTK'); }
      if (M.lod === 2) { M.bit('bars', 0, 0.54, W, 1.16, -0.14, { slot: C.TRIM }); } else for (let i = 0; i < n; i++) { const a = (W * i) / n + 0.22, b = (W * (i + 1)) / n - 0.22, k = Math.round((b - a) / 0.24); for (let j = 0; j < k; j++) { const s = a + ((b - a) * (j + 0.5)) / k; if (M.lod) M.box(s - 0.05, 0.54, -0.2, s + 0.05, 1.16, -0.08, 'FLR', 0.85); else M.lathe(s, -0.14, [[0.54, 0.07], [0.62, 0.055], [0.78, 0.08], [1.02, 0.035], [1.16, 0.065]], 6, 0.9); } }
      flat(M, W, -0.3, 0.36, true, 0.5);
      ends(M, W, [[-0.05, 0.9], [-DEEP, 0.9]]);
    },
  },

  /** A gable of brick in steps, its own window in it, slate behind. */
  gable: {
    rise: 0.4, front: 4.6, flat: [-4.7, -DEEP],
    make(M, W) {
      const g = Math.min(W - 1.2, 5.2), a = (W - g) / 2, b = a + g, n = 4, h = 3.7, st = h / (n + 0.6);
      cornice(M, W, -0.12, 0.42, 0.28); 
      M.use(S.LOOK, C.WALL);
      // Steps: each a strip of wall with a cap of stone; the window goes through the middle of the lowest two.
      for (let i = 0; i < n; i++) {
        const k = (i / n) * g * 0.44, p = a + k, q = b - k, y0 = i * st + 0.28, y1 = (i + 1) * st + 0.28, m = W / 2;
        M.use(S.LOOK, C.WALL);
        if (i < 2 && M.lod < 2) { const u = 0.62; M.face(p, y0, m - u, y1, 0.02, 1); M.face(m + u, y0, q, y1, 0.02, 1); if (i === 0) { M.face(m - u, y0, m + u, 0.78, 0.02, 1); } } else M.face(p, y0, q, y1, 0.02, 1);
        M.quad([q, y0, -0.28], [p, y0, -0.28], [p, y1, -0.28], [q, y1, -0.28], 0, 0.9);
        M.left(p, y0, y1, -0.28, 0.02, 0.9); M.right(q, y0, y1, -0.28, 0.02, 0.9);
        M.use(S.LOOK, C.TRIM); const nx = ((i + 1) / n) * g * 0.44, w = i === n - 1 ? (q - p) / 2 + 0.05 : nx - k + 0.06;
        M.box(p - 0.06, y1 - 0.02, -0.33, p - 0.06 + w, y1 + 0.11, 0.09, M.lod ? 'FLRT' : 'FLRTB'); M.box(q + 0.06 - w, y1 - 0.02, -0.33, q + 0.06, y1 + 0.11, 0.09, M.lod ? 'FLRT' : 'FLRTB');
      }
      const y = 0.78, m = W / 2, t = 2 * st + 0.28;
      M.floor = 0; M.room = [m - 2, 0, 4, 2.9]; M.die = 77;
      if (M.lod < 2) {
        M.use(S.LOOK, C.WALL).reveal(m - 0.62, y, m + 0.62, t - 0.02, -0.14, 0.02, {}); window_(M, m - 0.62, y, m + 0.62, t - 0.02, 0.12, { kind: 'casement', nx: 2, ny: 2 });
        M.use(S.LOOK, C.TRIM).box(m - 0.78, t - 0.02, 0, m + 0.78, t + 0.2, 0.07, 'FLRTB'); M.box(m - 0.74, y - 0.12, 0, m + 0.74, y, 0.11, 'FLRTB');
        M.lathe(m, 0.03, [[t + 0.42, 0.02], [t + 0.44, 0.2], [t + 0.6, 0.27], [t + 0.76, 0.2], [t + 0.78, 0.02]].map(([a1, r]) => [a1, r]), 8);
      } else window_(M, m - 0.62, y, m + 0.62, t, 0.01, { nx: 2, ny: 2 });
      // The roof behind: two slopes running back from the gable.
      const r = h - 0.55; M.use(S.LOOK, C.ROOF);
      M.quad([a - 0.45, 0.28, -0.28], [m, r, -0.28], [m, r, -4.6], [a - 0.45, 0.28, -4.6], [[0, 0], [0, 4], [4.3, 4], [4.3, 0]], 1); M.quad([m, r, -0.28], [b + 0.45, 0.28, -0.28], [b + 0.45, 0.28, -4.6], [m, r, -4.6], [[0, 4], [0, 0], [4.3, 0], [4.3, 4]], 1);
      M.use(S.LOOK, C.PARTY); M.quad([b + 0.45, 0.28, -4.6], [a - 0.45, 0.28, -4.6], [m, r, -4.6], [m, r, -4.6], 0, 1);
      M.use(S.LOOK, C.WALL); for (const [p, q] of [[0, a - 0.0], [b, W]]) { M.face(p, 0.28, q, 0.95, 0.02, 1); M.use(S.LOOK, C.TRIM).box(p, 0.95, -0.3, q, 1.06, 0.1, 'FTK'); M.use(S.LOOK, C.WALL); }
      flat(M, W, -0.28, 0.3, true, 0.4);
      ends(M, W, [[-0.05, 0.95], [-DEEP, 0.75]]);
    },
  },

  /** What a three-decker has: brackets of sawn wood, a deep board, a flat you can sleep on in August. */
  deck: {
    rise: 0.4, front: 0.5, wood: true,
    make(M, W) {
      M.use(S.PAINT, C.TRIM).run(M.lod ? plain(-0.42, 0.85, 0.62) : classic(-0.45, 0.9, 0.64), 0, W, 1, 1);
      for (const [k, L] of [['r', DEEP], ['l', DEEP]]) {
        const keep = [M.ox, M.oz, M.nx, M.nz]; if (k === 'r') M.side(W, 0, 1, 0); else M.side(0, -DEEP, -1, 0);
        M.use(S.PAINT, C.TRIM).run(M.lod ? plain(-0.42, 0.85, 0.62) : classic(-0.45, 0.9, 0.64), 0, L, k === 'r' ? 1 : 0, k === 'r' ? 0 : 1);
        if (!M.lod) brackets(M, L, -0.62, 0.62, 0.55, 1.1);
        M.side(...keep);
      }
      brackets(M, W, -0.62, 0.62, 0.55, 0.95);
      M.use(S.CONCRETE, C.ZINC).top(-0.6, -DEEP, W + 0.6, 0.6, 0.43, 0.9);
    },
  },

  /** Somebody paid a great deal to live up here behind a rail of glass. */
  glass: {
    rise: 3.1, front: 2.2, flat: [-2.4, -DEEP],
    make(M, W) {
      M.use(S.METAL, C.ZINC); M.box(0, -0.1, -0.3, W, 0.22, 0.05, 'FTB');
      M.use(S.CONCRETE, C.STONE).top(0, -2, W, -0.3, 0.1, 0.9);
      railing(M, 0.1, W - 0.1, 0.1, 1.05, -0.08, { ends: false, slot: C.FRAME });
      M.room = [0, 0, W, 2.9]; M.die = 51;
      M.glass(0.3, 0.12, W - 0.3, 2.75, -2, null, bars(6, 1, 0, 1), false, C.FRAME);
      M.use(S.METAL, C.ZINC); M.box(0, 2.75, -DEEP, W, 3.05, -1.3, 'FLRTBK'); M.left(0.3, 0, 2.75, -DEEP, -2, 0.9); M.right(W - 0.3, 0, 2.75, -DEEP, -2, 0.9); M.quad([W - 0.3, 0, -DEEP], [0.3, 0, -DEEP], [0.3, 2.75, -DEEP], [W - 0.3, 2.75, -DEEP], 0, 0.9);
    },
  },
};

/** What stands about on roofs: each on its own, its foot at y = 0, about s = 0, o = 0. */
export const THINGS = {
  stack: { r: 0.8, make(M) { chimney(M, 1.5, 0.62, 2.1, 4); } },
  stack2: { r: 0.6, make(M) { chimney(M, 0.9, 0.6, 1.6, 2); } },
  /** The little house over the stairs, and the vents. */
  hatch: {
    r: 1.4,
    make(M) {
      M.use(S.LOOK, C.PARTY).box(-1.0, 0, -1.2, 1.0, 2.2, 1.2, 'FLRK'); M.use(S.METAL, C.COPPER); M.quad([-1.1, 2.3, 1.3], [1.1, 2.3, 1.3], [1.1, 2.0, -1.3], [-1.1, 2.0, -1.3], 1, 1);
      if (M.lod < 2) { M.face(-1.1, 2.15, 1.1, 2.3, 1.3); M.bit('steel', -0.45, 0.05, 0.45, 2.0, 1.22, { slot: C.ZINC, ao: 0.85 }); M.use(S.PAINT, C.ZINC).lathe(1.5, 0.3, [[0, 0.13], [1.0, 0.13], [1.0, 0.26], [1.22, 0.02]], 7); M.lathe(1.45, -0.6, [[0, 0.06], [1.4, 0.06]], 5); }
    },
  },
  /** A garden in the air: planks, a rail, two chairs and something in pots. */
  deck: {
    r: 2.1,
    make(M) {
      const a = 1.9, b = 1.5;
      M.use(S.CLAP, C.WOOD).top(-a, -b, a, b, 0.28, 1); M.box(-a, 0, -b, a, 0.27, b, 'FLRK', 0.7);
      M.use(S.PAINT, C.WOOD);
      const rail = (x0, z0, x1, z1) => { const n = Math.round(Math.hypot(x1 - x0, z1 - z0) / (M.lod ? 1.9 : 0.16)); for (let i = 0; i <= n; i++) { const s = x0 + ((x1 - x0) * i) / n, o = z0 + ((z1 - z0) * i) / n, r = i % 8 === 0 || M.lod ? 0.045 : 0.018; M.box(s - r, 0.28, o - r, s + r, 1.25, o + r, 'FLRK'); } };
      if (M.lod < 2) { rail(-a, b, a, b); rail(-a, -b, -a, b); rail(a, -b, a, b); }
      M.box(-a, 1.22, b - 0.05, a, 1.3, b + 0.05, 'FTBK'); M.box(-a - 0.05, 1.22, -b, -a + 0.05, 1.3, b, 'LRT'); M.box(a - 0.05, 1.22, -b, a + 0.05, 1.3, b, 'LRT');
      if (M.lod === 0) for (const s of [-0.7, 0.55]) { M.use(S.PAINT, C.WHITE).box(s - 0.27, 0.6, -0.3, s + 0.27, 0.65, 0.3, 'FLRTBK'); M.quad([s - 0.27, 0.65, -0.3], [s + 0.27, 0.65, -0.3], [s + 0.27, 1.25, -0.5], [s - 0.27, 1.25, -0.5], 0, 1); M.quad([s + 0.27, 0.65, -0.32], [s - 0.27, 0.65, -0.32], [s - 0.27, 1.25, -0.52], [s + 0.27, 1.25, -0.52], 0, 0.9); for (const q of [-0.24, 0.2]) M.box(s + q, 0.28, 0.2, s + q + 0.04, 0.6, 0.24, 'FLRK'); }
      if (M.lod < 2) { M.bit('pots', -a + 0.1, 0.28, -a + 1.3, 1.5, b - 0.2, {}); M.bit('geranium', a - 1.3, 0.28, a - 0.1, 1.5, b - 0.2, {}); }
    },
  },
  /** Light for the top of a staircase. */
  light: {
    r: 1.2,
    make(M) {
      M.use(S.METAL, C.COPPER).box(-0.8, 0, -1.0, 0.8, 0.4, 1.0, 'FLRK');
      M.room = [-2, -2, 4, 3]; M.die = 12;
      const g = (a, b, c, d) => { const p = [[0, 0.1, 0.16, 0.12]]; M.use(S.GLASS, C.COPPER).quad(a, b, c, d, [[0, 0], [1, 0], [1, 1], [0, 1]], [p[0], p[0], p[0], p[0]], [30, 28, 12, bars(4, 1, 0, 1)]); };
      g([-0.8, 0.4, 1.0], [0.8, 0.4, 1.0], [0.8, 0.95, 0], [-0.8, 0.95, 0]); g([0.8, 0.4, -1.0], [-0.8, 0.4, -1.0], [-0.8, 0.95, 0], [0.8, 0.95, 0]);
      M.use(S.METAL, C.COPPER); M.quad([-0.8, 0.4, -1], [-0.8, 0.4, 1], [-0.8, 0.95, 0], [-0.8, 0.95, 0], 2, 0.9); M.quad([0.8, 0.4, 1], [0.8, 0.4, -1], [0.8, 0.95, 0], [0.8, 0.95, 0], 2, 0.9);
    },
  },
  /** Water for the floors the pressure does not reach. */
  tank: {
    r: 1.4, tall: true,
    make(M) {
      M.use(S.PAINT, C.IRON);
      for (const a of [-0.8, 0.8]) for (const b of [-0.8, 0.8]) M.box(a - 0.07, 0, b - 0.07, a + 0.07, 1.9, b + 0.07, 'FLRK');
      M.box(-1.1, 1.8, -1.1, 1.1, 1.95, 1.1, 'FLRTBK');
      const n = M.lod === 2 ? 7 : 14;
      M.use(S.CLAP, C.WOOD).lathe(0, 0, [[1.95, 1.2], [4.3, 1.16]], n); M.use(S.PAINT, C.ZINC).lathe(0, 0, [[4.25, 1.32], [5.1, 0.02]], n);
      if (M.lod < 2) { M.use(S.PAINT, C.BLACK); for (const h of [2.3, 2.9, 3.5, 4.0]) M.lathe(0, 0, [[h, 1.215], [h + 0.05, 1.21]], n); }
    },
  },
  /** Machines that hum. */
  plant: {
    r: 1.6, tall: true,
    make(M) {
      M.use(S.METAL, C.ZINC).box(-1.4, 0.25, -0.9, 1.4, 1.7, 0.9, 'FLRTK'); M.box(1.6, 0, -0.5, 2.3, 1.1, 0.4, 'FLRTK');
      if (M.lod < 2) { M.bit('vent', -1.3, 0.5, 0, 1.5, 0.91, { slot: C.ZINC }); M.bit('vent', 0.05, 0.5, 1.3, 1.5, 0.91, { slot: C.ZINC }); M.use(S.PAINT, C.BLACK).lathe(-0.6, 0, [[1.7, 0.5], [1.85, 0.5], [1.85, 0.05]], 10); M.lathe(0.65, 0, [[1.7, 0.5], [1.85, 0.5], [1.85, 0.05]], 10); M.box(-1.3, 0, -0.8, -1.2, 0.25, 0.8, 'FLRK'); M.box(1.2, 0, -0.8, 1.3, 0.25, 0.8, 'FLRK'); }
    },
  },
};

export function chimney(M, w, d, h, pots) {
  const a = w / 2, b = d / 2;
  // Where a fire burns no snow stays: thin on its ledges, and none on its head.
  M.use(S.LOOK, C.PARTY).box(-a, -0.6, -b, a, h, b, 'FLRTK', 1, BARE);
  M.box(-a - 0.05, h - 0.42, -b - 0.05, a + 0.05, h - 0.32, b + 0.05, M.lod ? 'FLRK' : 'FLRTBK', 1, M.lod ? 0 : 0.025); M.box(-a - 0.09, h - 0.2, -b - 0.09, a + 0.09, h - 0.06, b + 0.09, M.lod ? 'FLRK' : 'FLRTBK', 1, M.lod ? 0 : 0.03);
  M.vent(-a + w / pots / 2, h + 0.5, 0, 0);
  if (M.lod === 2) return;
  M.use(S.PLASTER, C.CLAY);
  for (let i = 0; i < pots; i++) M.lathe(-a + (w * (i + 0.5)) / pots, 0, [[h, 0.13], [h + 0.42, 0.105], [h + 0.47, 0.135], [h + 0.53, 0.125]], M.lod ? 5 : 8);
}
