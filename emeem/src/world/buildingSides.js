import { S, C, dice, lintel, sill, downpipe, fireEscape, gooseneck } from './buildingKit.js';
import { bayPlan, bay, column, grid, plain, star, shut, cooler, area, TWO, ONE, SIX } from './buildingParts.js';

/**
 * world/buildingSides.js - flanks and backs: what nobody paid for, and what you mostly see.
 *
 * You run up the street and the houses run past you, so their ends look you in the face
 * far longer than their fronts do. These are pieces 6.6 m long (a flank) and 7.2 m wide
 * (a back), seven storeys high; buildings.js leaves out storeys and stretches what is
 * left to the height of the house in front of them. Everything wears PARTY, the brick of
 * the walls that were never meant to be looked at.
 */
const PAINT = 16, PICTURE = 32;
const skin = () => [S.LOOK, C.PARTY];
const side = (o) => grid({ W: 6.6, up: 0.7, g: 3.3, f: 3.2, n: 7, min: 2, cut: 2, skin, ...o });

const PLAINWIN = { v: 0.85, h: 1.5, deep: 0.14, trim: S.LOOK, trimSlot: C.TRIM, head: { kind: 'flat', h: 0.2, out: 0.02 }, sill: { out: 0.07, h: 0.1 }, win: TWO };

/** The wall in strips, each with its own windows. cells: [[from, to, want(f)], ...]. */
function strips(M, F, cells, o) { for (const [a, b, want] of cells) { M.piece([a, 0], [b, 0], a); column(M, F, b - a, want, o); M.back(); } }

/** An opening that was filled up again, not quite flush and not with quite the same brick. */
function filled(M, s, y, w, h) {
  const was = [M.mat, M.slot];
  if (M.lod === 2) return;
  M.use(S.LOOK, C.BASE);
  const o = 0.006;
  M.face(s, y, s + w, y + h, o, [[0.62], [0.62], [0.5], [0.5]]);
  M.use(S.LOOK, C.TRIM); sill(M, s, s + w, y, { out: 0.05 }); lintel(M, s, s + w, y + h, { h: 0.18, out: 0.02 });
  M.use(...was);
}

/** Where the roof of a house that is gone was let into this wall: a slanting line of old tar, and its plaster under it. */
function scar(M, L, y0, h) {
  if (M.lod === 2) return;
  const was = [M.mat, M.slot];
  M.use(S.PAINT, C.BLACK);
  M.quad([0.3, y0, 0.012], [0.42, y0 - 0.05, 0.012], [L * 0.62, y0 + h - 0.1, 0.012], [L * 0.62, y0 + h, 0.012], 0, 0.8);
  M.quad([L * 0.62, y0 + h - 0.1, 0.012], [L - 0.42, y0 - 0.05, 0.012], [L - 0.3, y0, 0.012], [L * 0.62, y0 + h, 0.012], 0, 0.8);
  M.use(S.LOOK, C.BASE);
  M.quad([0.42, y0 - 0.02, 0.005], [L - 0.42, y0 - 0.02, 0.005], [L * 0.62, y0 + h - 0.08, 0.005], [L * 0.62, y0 + h - 0.08, 0.005], 0, 0.85);
  M.use(...was);
}

/**
 * Ivy climbs: a few stems from the ground, each leaning its own way, with a sheet of leaves
 * hung on it every step, smaller the higher it gets and turned any way at all, so that no
 * edge of a sheet runs along another.
 */
function ivy(M, L, y, seed) {
  const r = dice(seed), stems = 4, step = M.lod === 2 ? 2.1 : M.lod ? 1.35 : 0.95;
  M.as('ivy', () => {
    let k = 0;
    for (let i = 0; i < stems; i++) {
      let s = L * (0.10 + 0.27 * i) + r() * 0.5, lean = (r() - 0.5) * 0.5;
      const top = y * (i % 2 ? 1 : 0.62) * (0.8 + 0.3 * r());
      for (let q = 0.5; q < top; q += step * (0.8 + 0.4 * r())) {
        const t = q / top, h = (1.30 - 0.72 * t) * (0.85 + 0.35 * r()) * (M.lod === 2 ? 1.3 : 1), a = r() * 6.28, c = Math.cos(a) * h, e = Math.sin(a) * h, o = 0.05 + 0.025 * (k++ % 5);
        lean = Math.max(-0.45, Math.min(0.45, lean + (r() - 0.5) * 0.5)); s = Math.max(0.7, Math.min(L - 0.7, s + lean * step));
        M.floor = Math.min(3, Math.max(0, Math.floor((q - 0.6) / 3.2)));
        const was = [M.mat, M.slot];
        const at = (u, v) => [Math.max(0.02, Math.min(L - 0.02, s + u)), Math.max(0.02, q + v), o + (M.lod ? 0 : 0.03 * r())];
        M.use(S.BITS, C.WHITE).quad(at(-c + e, -e - c), at(c + e, e - c), at(c - e, e + c), at(-c - e, -e + c), M.cut('ivy', null, r() < 0.5), 0.72 + 0.26 * r(), null, [0, 0, 1]);
        M.use(...was);
      }
    }
  });
}

export const FLANKS = {
  /** Between two houses: as good as never seen. */
  blind: { make(M) { const F = side(); column(M, F, 6.6, () => null); } },

  /** The outer wall of a row whose next house was never built: the chimney breast, the irons, the filled-up windows. */
  party: {
    make(M) {
      const F = side();
      const q = (f) => (f > 1 && f % 2 === 0 ? { ...PLAINWIN, w: 0.85, h: 1.35 } : null);
      strips(M, F, [[0, 1.9, q], [1.9, 4.7, () => null], [4.7, 6.6, () => null]]);
      for (let f = 0; f < F.n; f++) {
        M.floor = f; M.use(S.LOOK, C.PARTY);
        M.box(2.3, F.y(f), 0, 4.3, F.y(f + 1), 0.32, 'FLR', 0.96);
        if (f > 1 && f % 2) filled(M, 0.5, F.y(f) + 0.8, 0.9, 1.5);
        if (f === 1 || f === 3) filled(M, 5.1, F.y(f) + 0.8, 0.9, 1.5);
        if (f) { downpipe(M, 4.55, F.y(f), F.y(f + 1)); if (M.lod < 2 && f < F.n - 1) for (const s of [2.8, 3.8]) star(M, s, F.y(f + 1) - 0.05, 0.19, f); } else downpipe(M, 4.55, 0.05, F.up, 0.055, C.IRON, true);
      }
      M.floor = 1; scar(M, 2.1, F.y(2) + 0.2, 1.1);
      if (M.lod < 2) { M.use(S.PAINT, C.ZINC).box(5.2, 1.0, 0, 5.7, 1.75, 0.18, 'FLRTB', 0.9); if (!M.lod) { M.tube([[5.35, 1.75, 0.07], [5.35, F.y(2), 0.07]], 0.022, 4); M.bit('grille', 0.6, 0.25, 0.95, 0.6, 0.02, { ao: 0.7 }); } }
    },
  },

  /** An end house: windows down the side as well, the kitchen ones smaller. */
  windows: {
    make(M) {
      const F = side();
      const a = (f) => (f === 0 ? null : { ...PLAINWIN, w: 1.0, h: f === 1 ? 1.9 : 1.65, v: 0.75, head: { kind: f % 3 === 1 ? 'key' : 'flat', h: 0.22, out: 0.03 }, also: f < 5 ? shut(M) : null });
      const b = (f) => (f === 0 ? null : f % 2 ? { ...PLAINWIN, w: 0.7, h: 1.1, v: 1.15, win: ONE } : { ...PLAINWIN, w: 1.0, h: 1.65, v: 0.75, also: (h0, v0) => { if (f === 4) cooler(M, h0 + 0.2, v0); } });
      strips(M, F, [[0, 2.5, a], [2.5, 4.4, b], [4.4, 6.6, a]]);
      for (let f = 1; f < F.n; f++) { M.floor = f; downpipe(M, 2.55, F.y(f), F.y(f + 1)); }
      if (M.lod < 2) { M.floor = 0; M.use(S.ASHLAR, C.STONE).box(0, F.up - 0.12, 0, 6.6, F.up, 0.05, 'FTB'); }
      area(M, 0.2, 6.4, 0.9, { h: 0.85 });
    },
  },

  /** The same wall a hundred years later. */
  ivy: {
    make(M) {
      const F = side();
      const a = (f) => (f === 0 ? null : { ...PLAINWIN, w: 0.95, h: 1.6, v: 0.8, win: SIX });
      strips(M, F, [[0, 2.2, a], [2.2, 4.4, () => null], [4.4, 6.6, a]]);
      for (let f = 1; f < F.n; f++) { M.floor = f; M.use(S.LOOK, C.PARTY).box(2.6, F.y(f), 0, 4.0, F.y(f + 1), 0.28, 'FLR', 0.97); }
      ivy(M, 6.6, 9.5, 91);
    },
  },

  /** Whitewash and two colours on old brick, for something that is not sold any more. No letters are left of it. */
  ghost: {
    make(M) {
      const F = side();
      column(M, F, 6.6, () => null);
      const y0 = 1.45, lay = (k) => (M.lod === 2 ? 0.02 : 0.005) * (k + 1), T = F.y(2) - 0.3;
      M.floor = 1;
      // It stands on the two lowest floors, which no house is without. PAINT + a colour slot is
      // paint on the wall's own brick, PICTURE + a slot the sign of the trade that was here (buildingSkin.js).
      const p = (a, b, c, d, paint, slot, k) => { M.life = paint + slot; M.use(S.LOOK, C.PARTY).face(a, b, c, d, lay(k), 0.95); M.life = 0; };
      p(0.5, y0, 6.1, T, PAINT, C.STONE, 0); p(0.68, y0 + 0.18, 5.92, y0 + 0.3, PAINT, C.ACCENT, 1); p(0.68, T - 0.3, 5.92, T - 0.18, PAINT, C.ACCENT, 1);
      p(0.68, y0 + 0.3, 0.8, T - 0.3, PAINT, C.ACCENT, 1); p(5.8, y0 + 0.3, 5.92, T - 0.3, PAINT, C.ACCENT, 1);
      p(0.8, y0 + 0.62, 5.8, y0 + 1.5, PAINT, C.ACCENT, 1); p(2.0, 3.55, 4.6, 6.15, PICTURE, C.BLACK, 1);
      for (let f = 2; f < F.n; f++) { M.floor = f; if (f % 2) { filled(M, 1.0, F.y(f) + 0.8, 0.9, 1.5); filled(M, 4.4, F.y(f) + 0.8, 0.9, 1.5); } if (M.lod < 2) for (const s of [2.6, 3.6]) star(M, s, F.y(f) + 0.15, 0.19, f); }
      M.floor = 1; if (M.lod < 2) for (const s of [1.8, 4.8]) gooseneck(M, s, T + 0.12, 0.7);
      M.floor = 0; filled(M, 0.8, 0.08, 0.9, 0.5);
    },
  },

  /** For the end of a row that looks down the street: a stack of copper bays. */
  oriel: {
    out: 0.9,
    make(M) {
      const F = side();
      const a = (f) => (f === 0 ? null : { ...PLAINWIN, w: 0.95, h: f === 1 ? 1.9 : 1.7, v: 0.75, head: { kind: 'key', h: 0.22, out: 0.04 } });
      strips(M, F, [[0, 1.7, a], [1.7, 4.9, (f) => (f === 1 ? { ...PLAINWIN, w: 1.9, v: 0.6, h: 2.0, win: { kind: 'casement', nx: 4, ny: 2 } } : null)], [4.9, 6.6, a]]);
      const G = { ...F, skin: () => [S.PAINT, C.COPPER] };
      bay(M, G, bayPlan(M, 'three', 1.75, 4.85, 0.8, { w: 1.2 }), (f, p) => ({ w: p.w + 0.1, v: 0.8, h: 1.9, deep: 0.07, sill: { out: 0.05, h: 0.06 }, trim: S.PAINT, trimSlot: C.COPPER, win: { ...ONE, fw: 0.05 } }), {
        from: 2, to: F.n, belts: [2, 3, 4, 5, 6].map((f) => [f, F.y(f) + 0.02, (y) => plain(y, 0.24, 0.09), S.PAINT, C.COPPER]), cornice: (pts, end, y) => M.use(S.PAINT, C.COPPER).runAlong(plain(y - 0.42, 0.46, 0.3), pts, end), rise: 0.5,
      });
      area(M, 0.2, 6.4, 1.0);
    },
  },

  /** Iron stairs, because the law came after the house. */
  escape: {
    out: 1.25,
    make(M) {
      const F = side();
      const a = (f) => (f < 2 ? null : { ...PLAINWIN, w: 0.95, h: 1.7, v: 0.55 });
      strips(M, F, [[0, 2.3, a], [2.3, 4.4, (f) => (f > 1 && f % 2 ? { ...PLAINWIN, w: 0.6, h: 0.9, v: 1.3, win: ONE } : null)], [4.4, 6.6, a]]);
      for (let f = 2; f < F.n; f++) { M.floor = f; fireEscape(M, 0.7, 5.9, F.y(f) + 0.3, F.f, 1.15, f % 2 ? 1 : -1, f === F.n - 1); }
      M.floor = 1; filled(M, 0.7, F.up + 0.9, 1.0, 1.5);
      if (M.lod < 2) { M.bit('steel', 4.9, 0.05, 5.9, 2.15, 0.03, { slot: C.DOOR, ao: 0.8 }); gooseneck(M, 5.4, 2.6, 0.45); M.use(S.LOOK, C.BASE).box(4.75, 0, 0, 6.05, 0.14, 0.5, 'FLRT'); }
    },
  },
};

const rear = (o) => grid({ W: 7.2, up: 0.7, g: 3.3, f: 3.2, n: 7, min: 2, cut: 2, skin, ...o });
export const BACKS = {
  blind: { make(M) { column(M, rear(), 7.2, () => null); } },

  /** The yard side: odd windows, a stair of iron, pipes from every kitchen. */
  brick: {
    out: 1.2,
    make(M) {
      const F = rear();
      const w = (i) => (f) => (f === 0 ? null : i === 1 ? { ...PLAINWIN, w: 0.65, h: 1.0, v: 1.2, win: ONE } : f === 1 && i === 2 ? null : { ...PLAINWIN, w: 1.0, h: 1.65, v: 0.7, also: (h0, v0) => { if ((f + i) % 3 === 0) cooler(M, h0 + 0.2, v0); } });
      strips(M, F, [[0, 2.5, w(0)], [2.5, 4.3, w(1)], [4.3, 7.2, w(2)]]);
      for (let f = 2; f < F.n; f++) { M.floor = f; fireEscape(M, 4.35, 7.1, F.y(f) + 0.3, F.f, 1.1, f % 2 ? 1 : -1, f === F.n - 1); }
      for (let f = 0; f < F.n; f++) { M.floor = f; downpipe(M, 2.55, f ? F.y(f) : 0.05, F.y(f + 1), 0.06, C.IRON, f === 0); downpipe(M, 4.25, f ? F.y(f) : 0.05, F.y(f + 1), 0.05, C.ZINC); }
      M.floor = 1; if (M.lod < 2) { M.bit('steel', 5.2, 0.05, 6.2, 2.15, 0.03, { slot: C.DOOR, ao: 0.8 }); gooseneck(M, 5.7, 2.5, 0.45); M.use(S.PAINT, C.ZINC).box(0.5, 1.3, 0, 1.0, 2.0, 0.2, 'FLRTB', 0.9); }
    },
  },

  /** Porches of unpainted wood, one over the other, with the stairs going up between them. */
  porches: {
    out: 1.75,
    make(M) {
      const F = rear();
      const w = (i) => (f) => (f === 0 ? null : { ...PLAINWIN, w: i === 1 ? 0.75 : 1.0, h: i === 1 ? 1.1 : 1.65, v: i === 1 ? 1.1 : 0.7 });
      strips(M, F, [[0, 2.4, w(0)], [2.4, 4.5, () => null], [4.5, 7.2, w(1)]]);
      const a = 0.25, b = 6.2, D = 1.7, near = M.lod === 0;
      const wood = () => M.use(S.PAINT, C.WOOD);
      for (let f = 1; f < F.n; f++) {
        const y = F.y(f), y1 = F.y(f + 1);
        M.floor = f; wood();
        M.box(a, y - 0.2, 0, b, y, D, M.lod === 2 ? 'FT' : 'FLRT', 0.95); M.under(a, 0, b, D, y - 0.2, 0.35);
        for (const s of [a, (a + b) / 2 - 0.07, b - 0.14]) M.box(s, y, D - 0.14, s + 0.14, y1 - 0.2, D, M.lod === 2 ? 'F' : 'FLRK');
        if (M.lod) M.bit('bars', a, y + 0.05, b, y + 0.95, D - 0.05, { slot: C.WOOD, part: [0, 0, 1, 1] }); else { M.box(a, y + 0.1, D - 0.1, b, y + 0.17, D - 0.05, 'FTBK'); const n = Math.round((b - a) / 0.17); for (let i = 0; i < n; i++) { const s = a + ((b - a) * (i + 0.5)) / n; M.box(s - 0.022, y + 0.17, D - 0.09, s + 0.022, y + 0.9, D - 0.05, 'FLR', 0.92); } }
        M.box(a, y + 0.9, D - 0.13, b, y + 0.97, D - 0.02, M.lod ? 'FT' : 'FTBK');
        if (M.lod < 2) {
          M.bit('four', 2.95, y + 0.02, 3.8, y + 2.05, 0.03, { slot: C.DOOR, ao: 0.6 });
          // The stair: two boards and the treads between them.
          if (f < F.n - 1) { const up = f % 2, p = up ? 3.7 : 5.9, q = up ? 5.9 : 3.7, h = y1 - y; for (const o of near ? [0.45, 1.15] : [1.15]) { const l = Math.min(p, q), r = Math.max(p, q), yl = p < q ? y : y + h, yr = p < q ? y + h : y; wood(); M.quad([l, yl - 0.2, o], [r, yr - 0.2, o], [r, yr + 0.05, o], [l, yl + 0.05, o], 0, 0.8); M.quad([r, yr - 0.2, o - 0.01], [l, yl - 0.2, o - 0.01], [l, yl + 0.05, o - 0.01], [r, yr + 0.05, o - 0.01], 0, 0.6); } const k = near ? 11 : 6; for (let i = 1; i < k; i++) { const s = p + ((q - p) * i) / k; M.box(s - 0.13, y + (h * i) / k - 0.03, 0.45, s + 0.13, y + (h * i) / k, 1.15, near ? 'FLRTB' : 'FTB', 0.8); } }
        }
      }
      M.floor = 0; wood(); for (const s of [a, b - 0.14]) M.box(s, 0, D - 0.14, s + 0.14, F.up, D, 'FLR'); M.face(a, 0, b, F.up - 0.2, D - 0.06, 0.3);
      M.floor = F.n; wood(); M.box(a - 0.1, F.top - 0.2, 0, b + 0.1, F.top - 0.05, D + 0.15, M.lod === 2 ? 'F' : 'FLRB'); M.use(S.SHINGLE, C.ROOF).quad([a - 0.1, F.top - 0.05, D + 0.15], [b + 0.1, F.top - 0.05, D + 0.15], [b + 0.1, F.top + 0.25, 0], [a - 0.1, F.top + 0.25, 0], 1, 1);
    },
  },

  /** Plain windows in rows, the wall of a house that had money for two good sides. */
  rows: {
    make(M) {
      const F = rear();
      const w = (f) => (f === 0 ? null : { ...PLAINWIN, w: 1.0, h: f === 1 ? 1.9 : 1.65, v: 0.72, win: SIX });
      strips(M, F, [[0, 2.4, w], [2.4, 4.8, w], [4.8, 7.2, w]]);
      for (let f = 1; f < F.n; f++) { M.floor = f; downpipe(M, 2.4, F.y(f), F.y(f + 1)); }
      area(M, 0.2, 7.0, 0.9, { h: 0.85 });
    },
  },
};
