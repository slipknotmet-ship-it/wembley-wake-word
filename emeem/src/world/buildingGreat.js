import { S, C, LIFE, bars, window_, railing, surround, gooseneck, sconce } from './buildingKit.js';
import { column as wall, grid, classic, plain, band, teeth, star, shop, awning, cooler, flowers, course, TWO, ONE } from './buildingParts.js';
import { column as post } from './buildingDoors.js';

/**
 * world/buildingGreat.js - the large ones: warehouse, market, library, offices, towers.
 *
 * They are made of PANELS, one width of wall each from the pavement to the cornice, set
 * side by side all round (GREAT in buildingStyles.js says which). Four walls of the same
 * six panels in another order are another building, at any size the panels divide.
 * CROWNS go on top, or stand in a corner from the ground up.
 */
const pier = (M, F, w, out, f0 = 0, f1 = F.n) => { for (let f = f0; f < f1; f++) { M.floor = f; M.use(...F.skin(f)); for (const s of [0, F.W - w]) M.box(s, F.y(f), 0, s + w, F.y(f + 1), out, s ? 'FL' : 'FR', 0.98); } };
const halves = (M, F, want, n = 2, o) => { const L = F.W / n; for (let i = 0; i < n; i++) { M.piece([i * L, 0], [(i + 1) * L, 0], i * L); wall(M, F, L, want(i), o); M.back(); } };
const along = (M, F, y, f, p, mat = S.LOOK, slot = C.TRIM) => { M.floor = f; M.use(mat, slot).run(p(y), 0, F.W, 0, 0); };

const STEEL = { kind: 'grid', nx: 4, ny: 6 };
const WARE = { W: 4.4, up: 1.0, g: 4.0, f: 3.5, n: 7, min: 5, base: 1, out: 0.5, life: LIFE.OFFICE };
const DOWN = { W: 3.3, up: 0.8, g: 5.0, f: 3.5, n: 13, min: 9, cut: 3, base: 3, out: 1.3, life: LIFE.OFFICE };
const GLASS = { W: 4.4, up: 0.2, g: 5.2, f: 3.7, n: 15, min: 10, cut: 2, base: 2, out: 0.4, life: LIFE.OFFICE };
const CIVIC = { W: 4.4, up: 0.4, g: 5.2, f: 3.5, n: 7, min: 6, cut: 2, base: 7, out: 1.6, life: LIFE.OFFICE };
const PUB = { W: 4.4, up: 0.16, g: 4.0, f: 3.15, n: 6, min: 4, base: 2, out: 0.9 };
const ROMAN = { W: 4.4, up: 1.1, g: 4.6, f: 3.7, n: 4, min: 3, cut: 2, base: 9, out: 0.5, life: LIFE.HALL };
const HALL = { W: 24 / 7, up: 0.5, g: 4.2, f: 3.6, n: 3, min: 3, cut: 2, base: 9, out: 1.3, life: LIFE.HALL };
const STATE = { W: 4.4, up: 1.2, g: 4.4, f: 3.6, n: 4, min: 3, cut: 2, base: 1, out: 0.5, life: LIFE.OLD };

/* ------------------------------------------------------------- warehouse */

function wareTop(M, F) {
  M.floor = F.n; M.use(S.LOOK, C.WALL);
  M.run(M.lod ? [[F.top - 0.9, 0], [F.top - 0.6, 0.2], [F.top + 0.8, 0.2]] : [[F.top - 0.95, 0], [F.top - 0.95, 0.06], [F.top - 0.78, 0.06], [F.top - 0.78, 0.12], [F.top - 0.6, 0.12], [F.top - 0.6, 0.2], [F.top + 0.8, 0.2]], 0, F.W, 0, 0);
  teeth(M, F.W, F.top - 1.0, 0.4, 0.17, 0.36, 0.18);
  M.use(S.ASHLAR, C.STONE).box(0, F.top + 0.8, -0.2, F.W, F.top + 0.95, 0.27, 'FTK');
}
const wareWin = (o = {}) => ({ w: 1.3, v: 0.85, h: 1.75, arch: 0.3, deep: 0.24, head: { kind: 'flat', h: 0.28, out: 0.02 }, sill: { out: 0.08, h: 0.16, over: 0.1 }, win: STEEL, ...o });

/* ------------------------------------------------------- downtown, 1905 */

function downFloor(F, f) {
  if (f < 3) return { w: 1.2, v: f === 2 ? 0.55 : 0, h: 2.1, deep: 0.25, win: ONE, surround: { w: 0.14, out: 0.05 } };
  if (f >= F.n - 2) return { w: 1.15, v: f === F.n - 1 ? 0.1 : 0.55, h: f === F.n - 1 ? 2.2 : 2.9, arch: f === F.n - 1 ? 0.5 : 0, deep: 0.4, sill: f === F.n - 1 ? 0 : { out: 0.1, h: 0.14 }, win: { ...ONE, kind: 'sash' } };
  return { w: 1.05, v: 0.75, h: 1.95, deep: 0.22, head: { kind: 'flat', h: 0.24, out: 0.03 }, sill: { out: 0.08, h: 0.12 }, win: ONE };
}
function downBody(M, F, from) {
  halves(M, F, () => (f) => (f < from ? 'skip' : downFloor(F, f)), 2, { hi: 4 });
  pier(M, F, 0.3, 0.16, 3);
  // Plates of bronze gone green between the windows of one floor and the next: from across the
  // river it is these that draw the building upward. Every third storey rests on a course of stone.
  for (let f = 3; f < F.n - 2; f++) {
    M.floor = f; const y = F.y(f), o = M.lod === 2 ? 0.02 : 0.04;
    M.use(S.PAINT, C.COPPER); for (const s of [0.36, 2.01]) { M.box(s, y - 0.53, 0, s + 0.93, y + 0.62, o, M.lod ? 'F' : 'FLRTB', 0.8); if (!M.lod) M.box(s + 0.12, y - 0.41, o, s + 0.81, y + 0.48, o + 0.025, 'FLRTB', 0.9); }
    if (f % 3 === 0 && M.lod < 2) along(M, F, y - 0.1, f, (v) => band(v, 0.2, 0.19));
  }
  along(M, F, F.y(3) - 0.3, 2, (y) => course(M, y, 0.45, 0.25));
  along(M, F, F.y(F.n - 2) - 0.2, F.n - 2, (y) => course(M, y, 0.34, 0.24));
  M.floor = F.n;
  M.use(S.LOOK, C.TRIM).run(band(F.top - 0.65, 0.5, 0.12), 0, F.W, 0, 0);
  if (!M.lod) { for (let i = 0; i < 6; i++) { const s = (F.W * (i + 0.5)) / 6; M.run([[F.top - 0.2, 0.1], [F.top - 0.05, 0.25], [F.top + 0.35, 0.8], [F.top + 0.5, 0.95]], s - 0.1, s + 0.1, 'c', 'c', 0.7); } }
  M.use(S.PAINT, C.COPPER).run(M.lod ? [[F.top - 0.1, 0.1], [F.top + 0.45, 1.05], [F.top + 0.9, 1.2], [F.top + 1.0, 0]] : [[F.top - 0.15, 0.1], [F.top + 0.02, 0.22], [F.top + 0.1, 0.3], [F.top + 0.5, 0.98], [F.top + 0.55, 1.1], [F.top + 0.78, 1.14], [F.top + 0.9, 1.24], [F.top + 1.02, 1.24], [F.top + 1.1, 0]], 0, F.W, 0, 0);
  if (!M.lod) for (let i = 0; i < 3; i++) M.lathe((F.W * (i + 0.5)) / 3, 1.2, [[F.top + 0.95, 0.12], [F.top + 1.2, 0.1], [F.top + 1.36, 0.02]], 5);
}

export const PANELS = {
  ware: {
    ...WARE,
    make(M, F) {
      halves(M, F, (i) => (f) => (f === 0 ? null : wareWin(f === 1 ? { h: 2.1, v: 0.7 } : f === 4 && i ? { also: (h0, v0) => cooler(M, h0 + 0.3, v0) } : {})), 2, { hi: 4 });
      pier(M, F, 0.42, 0.14, 1);
      for (let f = 2; f < F.n; f++) star(M, F.W / 2, F.y(f) + 0.18, 0.21, f);
      along(M, F, F.y(1) - 0.16, 0, (y) => band(y, 0.16, 0.1), S.BLOCK, C.STONE);
      wareTop(M, F);
    },
  },
  /** Where the goods went in: doors on every floor, one over the other, and the beam they were pulled up by. */
  wareLift: {
    ...WARE,
    make(M, F) {
      const a = 1.25, b = 3.15;
      for (const [p, q] of [[0, a], [b, F.W]]) { M.piece([p, 0], [q, 0], p); wall(M, F, q - p, () => null); M.back(); }
      for (let f = 1; f < F.n; f++) {
        M.floor = f; const y = F.y(f), y1 = F.y(f + 1), v = y + (f === 1 ? 2.9 : 2.5), ar = 0.35;
        M.use(...F.skin(f));
        if (M.lod === 2) M.face(a, y, b, y1, 0); else M.overArch(a, b, v, y1, ar, 0);
        M.reveal(a, y, b, v, -0.3, 0, { arch: ar });
        const o = M.lod === 2 ? 0.03 : -0.28;
        M.use(S.PAINT, C.BLACK).face(a, y, b, v + ar, o - 0.02, 0.2);
        M.bit('board', a, y + 0.05, (a + b) / 2, v + 0.15, o, { slot: C.DOOR, ao: 0.8 }); M.bit('board', (a + b) / 2, y + 0.05, b, v + 0.15, o, { slot: C.DOOR, ao: 0.8, flip: true });
        if (M.lod < 2) { M.use(S.ASHLAR, C.STONE).box(a - 0.15, y - 0.12, 0, b + 0.15, y + 0.06, 0.16, 'FLRTB'); M.use(S.LOOK, C.TRIM); const A = M.arc(a - 0.14, b + 0.14, v - 0.05, ar + 0.22, 6), B = M.arc(a, b, v, ar, 6); for (let i = 0; i < 6; i++) M.quad([B[i][0], B[i][1], 0.02], [B[i + 1][0], B[i + 1][1], 0.02], [A[i + 1][0], A[i + 1][1], 0.02], [A[i][0], A[i][1], 0.02], 0, 0.95); if (f > 1 && !M.lod) railing(M, a, b, y + 0.05, 0.9, 0.02, { ends: false }); }
      }
      M.floor = 0; M.use(S.BLOCK, C.STONE); M.face(a, 0, b, F.up, 0); M.box(a - 0.5, 0, 0, b + 0.5, F.up - 0.1, 1.1, 'FLRT', 0.95);      // the dock
      pier(M, F, 0.42, 0.14, 1);
      wareTop(M, F);
      M.floor = F.n; M.use(S.PAINT, C.BLACK);
      const m = F.W / 2, y = F.top - 0.05;
      M.box(m - 0.09, y, 0, m + 0.09, y + 0.26, 1.5, 'FLRTB'); M.quad([m - 0.05, y - 0.9, 0.05], [m + 0.05, y - 0.9, 0.05], [m + 0.05, y, 1.1], [m - 0.05, y, 1.1], 0, 0.8);
      if (M.lod < 2) { M.lathe(m, 1.36, [[y - 0.3, 0.02], [y - 0.28, 0.12], [y - 0.1, 0.12], [y - 0.08, 0.02]], 8); M.tube([[m, y - 0.3, 1.36], [m, y - 2.6, 1.36]], 0.012, 3); M.tube([[m, y - 2.6, 1.36], [m + 0.07, y - 2.75, 1.36], [m, y - 2.85, 1.36], [m - 0.07, y - 2.78, 1.36]], 0.02, 4); }
    },
  },
  /** The same wall with glass in the ground floor: somebody roasts coffee in there now. */
  wareShop: {
    ...WARE, glow: 3.6,
    make(M, F) {
      halves(M, F, () => (f) => (f < 2 ? 'skip' : wareWin()), 2, { hi: 4 });
      M.floor = 1; M.use(S.BLOCK, C.STONE); M.face(0, 0, 0.42, F.y(2), 0); M.face(F.W - 0.42, 0, F.W, F.y(2), 0);
      if (M.lod === 2) M.face(0, 0, F.W, F.y(2), -0.01);
      M.use(S.LOOK, C.BASE); shop(M, 0.42, F.W - 0.42, F.y(2), { door: 'c', lamps: true, slot: C.BLACK, board: C.BLACK, top: 3.5, pier: 0.14, sign: true });
      pier(M, F, 0.42, 0.14, 1);
      for (let f = 2; f < F.n; f++) star(M, F.W / 2, F.y(f) + 0.18, 0.21, f);
      wareTop(M, F);
    },
  },

  down: {
    ...DOWN, glow: 2.8,
    make(M, F) {
      downBody(M, F, 2);
      M.floor = 1; M.use(S.LOOK, C.BASE);
      const y = F.y(2);
      shop(M, 0.0, F.W, y - 0.1, { door: 'none', slot: C.FRAME, board: C.FRAME, pier: 0.3, top: 3.7, riser: 0.9 });
      M.use(S.LOOK, C.BASE); if (M.lod < 2) for (const s of [0, F.W - 0.34]) for (let i = 0; i < 9; i++) M.box(s, 0.62 * i + 0.02, 0, s + 0.34, 0.62 * i + 0.6, 0.14, s ? 'FL' : 'FR', 0.97);
      if (M.lod === 2) M.face(0, y - 0.3, F.W, y, 0);
    },
  },
  downDoor: {
    ...DOWN,
    make(M, F) {
      downBody(M, F, 2);
      const y = F.y(2), a = 0.65, b = 2.65, v = 3.9, r = 0.95;
      M.floor = 1; M.use(S.LOOK, C.BASE); M.hole(0, 0, F.W, y, a, 0.3, b, v, 0, 0, r); if (M.lod === 2) M.face(0, 0, F.W, y, 0);
      M.reveal(a, 0.3, b, v, -0.9, 0, { arch: r, bottom: false, deep: 0.35 });
      const o = M.lod === 2 ? 0.03 : -0.86;
      M.bit('double', a, 0.3, b, 3.1, o, { slot: C.DOOR, ao: 0.8 }); M.room = [a - 1, 0, 4, 5]; M.glass(a, 3.1, b, v + r, o, null, bars(3, 2, 0, 1), false, C.DOOR);
      if (M.lod < 2) { M.use(S.LOOK, C.BASE).top(a, -0.9, b, 0, 0.3, 0.7); M.box(a - 0.2, 0, 0, b + 0.2, 0.15, 0.7, 'FLRT'); M.box(a - 0.1, 0.15, 0, b + 0.1, 0.3, 0.35, 'FLRT'); M.use(S.LOOK, C.TRIM); const A = M.arc(a - 0.3, b + 0.3, v, r + 0.3, 8), B = M.arc(a, b, v, r, 8); for (let i = 0; i < 8; i++) M.quad([B[i][0], B[i][1], 0.09], [B[i + 1][0], B[i + 1][1], 0.09], [A[i + 1][0], A[i + 1][1], 0.09], [A[i][0], A[i][1], 0.09], 0, 1); for (const s of [a - 0.3, b]) M.box(s, 0.3, 0, s + 0.3, v, 0.09, 'FLR'); sconce(M, 0.3, 2.6); sconce(M, 3.0, 2.6); }
    },
  },

  /** Glass from the pavement to the sky, and the sky in it. */
  glass: {
    ...GLASS, blue: true,
    make(M, F) {
      for (let f = 1; f < F.n; f++) {
        M.floor = f; const y = F.y(f), y1 = F.y(f + 1), sp = 0.75;
        M.die = (f * 29 + 7) & 255;
        const n = M.lod === 2 ? 1 : 3, mir = (a, b, c, d, o, dark) => { M.use(S.MIRROR, C.ACCENT).quad([a, b, o], [c, b, o], [c, d, o], [a, d, o], [[0, 0], [1, 0], [1, 1], [0, 1]], [dark, 0, 0, 0], [n, 1, M.die, 0]); };
        mir(0, y, F.W, y1 - (f === 1 ? 1.2 : sp), 0, 1); mir(0, y1 - (f === 1 ? 1.2 : sp), F.W, y1, 0, 0.55);
        if (M.lod < 2) { M.use(S.METAL, C.ZINC); M.box(0, y1 - 0.06, 0, F.W, y1 + 0.06, 0.08, M.lod ? 'F' : 'FTB'); if (!M.lod) M.box(0, y1 - sp - 0.03, 0, F.W, y1 - sp + 0.03, 0.05, 'FTB'); for (let i = 0; i < 3; i++) { const s = (F.W * i) / 3; M.box(s - 0.03, y, 0, s + 0.03, y1, 0.16, 'FLR'); } }
      }
      M.floor = 1; M.use(S.METAL, C.ZINC).box(0, F.y(2) - 1.2, 0, F.W, F.y(2) - 0.8, 0.5, 'FTB'); M.use(S.CONCRETE, C.STONE).face(0, 0, F.W, F.up, 0.1);
      M.floor = F.n; M.use(S.METAL, C.ZINC).box(0, F.top, -0.3, F.W, F.top + 1.3, 0.1, 'FTK');
    },
  },
  glassDoor: {
    ...GLASS, blue: true,
    make(M, F) {
      PANELS.glass.make(M, F);
      M.floor = 1; M.use(S.CONCRETE, C.STONE).box(0.4, 3.0, 0, F.W - 0.4, 3.3, 2.0, 'FLRTB'); for (const s of [0.7, F.W - 0.9]) M.use(S.METAL, C.ZINC).box(s, 0, 1.6, s + 0.2, 3.0, 1.8, 'FLRK');
      M.bit('shopdoor', 1.2, 0.05, 2.2, 2.9, 0.12, { slot: C.ZINC }); M.bit('shopdoor', 2.2, 0.05, 3.2, 2.9, 0.12, { slot: C.ZINC, flip: true });
    },
  },

  /** Concrete as it came out of the boards, every storey hanging further over the street than the last. */
  civic: {
    ...CIVIC,
    make(M, F) {
      const con = (slot = C.WALL) => M.use(S.LOOK, slot);
      const out = (f) => (f >= F.n - 2 ? 1.5 : f >= F.n - 4 ? 0.7 : 0);
      const near = M.lod < 2;
      // The ground floor stands back behind square columns.
      M.floor = 1; con(C.BASE); M.face(0, 0, F.W, F.up, 0);
      M.room = [0, 0, F.W, 5]; M.die = 40; M.glass(0.35, F.up, F.W - 0.35, F.y(2) - 0.9, near ? -1.5 : -0.02, null, bars(3, 2, 0, 1), true);
      con(); if (near) { M.top(0, -1.5, F.W, 0, F.up, 0.6); M.under(0, -1.5, F.W, 0, F.y(2) - 0.9, 0.35); } M.face(0, F.y(2) - 0.9, F.W, F.y(2), 0);
      for (const s of [0, F.W - 0.35]) M.box(s, F.up, -0.7, s + 0.35, F.y(2) - 0.9, 0, 'FLR');
      for (let f = 2; f < F.n; f++) {
        const o = out(f), o0 = f > 2 ? out(f - 1) : 0, y = F.y(f), y1 = F.y(f + 1), top = f >= F.n - 2, n = top ? 3 : 2, L = F.W / n;
        M.floor = f; con();
        if (o > o0) { M.under(0, o0, F.W, o, y, 0.3); if (!M.lod) for (let i = 0; i <= 4; i++) { const s = (F.W * i) / 4; M.box(Math.max(0, s - 0.1), y - 0.35, o0, Math.min(F.W, s + 0.1), y, o - 0.15, 'FLRB', 0.5); } }
        const keep = [M.ox, M.oz]; M.ox += o * M.nx; M.oz += o * M.nz;
        for (let i = 0; i < n; i++) {
          const a = i * L, b = a + L, h0 = a + 0.22, h1 = b - 0.22, v0 = y + (top ? 0.9 : 0.6), v1 = y1 - 0.5;
          M.hole(a, y, b, y1, h0, v0, h1, v1); if (M.lod === 2) M.face(a, y, b, y1, 0); M.reveal(h0, v0, h1, v1, -0.6, 0, { deep: 0.35 });
          M.room = [a - 1, y, 4, 3.2]; M.die = (f * 31 + i * 17) & 255; M.glass(h0, v0, h1, v1, near ? -0.58 : 0.02, null, bars(top ? 1 : 2, 1, 0, 1));
          if (!M.lod && top) { con(); M.box((h0 + h1) / 2 - 0.07, v0, -0.5, (h0 + h1) / 2 + 0.07, v1, 0, 'FLR', 0.8); }
        }
        con(); if (f === F.n - 1) { M.floor = F.n; M.box(0, y1, -2, F.W, y1 + 0.9, 0.12, 'FTKB'); }
        [M.ox, M.oz] = keep;
      }
    },
  },

  /** A pub with a hundred years of green paint on it, and flats over it. */
  pub: {
    ...PUB, glow: 3.6,
    make(M, F) {
      pubBody(M, F); M.floor = 1; M.use(S.LOOK, C.BASE);
      shop(M, 0, F.W, F.y(2) - 0.05, { door: 'none', lamps: true, riser: 1.0, slot: C.DOOR, board: C.DOOR, top: 2.9, life: LIFE.BAR });
    },
  },
  pubDoor: {
    ...PUB, glow: 3.6,
    make(M, F) {
      pubBody(M, F); M.floor = 1; M.use(S.LOOK, C.BASE);
      shop(M, 0, F.W, F.y(2) - 0.05, { door: 'c', lamps: true, riser: 1.0, slot: C.DOOR, board: C.DOOR, top: 2.9, sign: true, life: LIFE.BAR });
    },
  },
  /** The same house where it is only a house. */
  pubPlain: {
    ...PUB,
    make(M, F) {
      pubBody(M, F, 1);
      M.floor = 0; M.use(S.ASHLAR, C.STONE).face(0, 0, F.W, F.up, 0.03);
    },
  },

  /** Rough granite and bands of brownstone, windows in threes under one arch. */
  roman: {
    ...ROMAN,
    make(M, F) {
      halves(M, F, () => (f) => (f === 0 ? null : f === F.n - 1 ? { w: 0.95, v: 0.5, h: 1.7, arch: 0.47, deep: 0.35, head: { kind: 'flat', out: 0.05 }, sill: 0, win: ONE } : { w: 1.15, v: 0.6, h: f === 1 ? 2.5 : 2.2, deep: 0.35, head: { kind: 'flat', h: 0.36, out: 0.05 }, sill: { out: 0.1, h: 0.2 }, win: { kind: 'sash', nx: 1, ny: 4 } }), 3);
      for (let f = 1; f < F.n; f++) { along(M, F, F.y(f) - 0.14, f, (y) => band(y, 0.3, 0.07)); if (f === F.n - 1) along(M, F, F.y(f) + 0.28, f, (y) => band(y, 0.22, 0.09)); }
      M.floor = F.n; M.use(S.LOOK, C.TRIM).run(M.lod ? plain(F.top - 0.3, 0.5, 0.4) : classic(F.top - 0.4, 0.6, 0.42), 0, F.W, 0, 0); teeth(M, F.W, F.top - 0.62, 0.3, 0.2, 0.37, 0.18);
    },
  },
  /** Its way in: an arch you could drive a coach through, low and very deep. */
  romanArch: {
    ...ROMAN, W: 8.8,
    make(M, F) {
      const a = 1.9, b = 6.9, v = 2.4, r = 2.45, m = F.W / 2;
      M.floor = 1; M.use(S.LOOK, C.WALL);
      if (M.lod === 2) { M.face(0, 0, F.W, F.y(2), 0); M.use(S.PAINT, C.BLACK); M.face(a + 0.3, 0.2, b - 0.3, v + 1.2, 0.03, 0.2); } else {
        M.hole(0, 0, F.W, F.y(2), a, 0, b, v, 0, 0, r);
        // Three rings of stones, each further back.
        for (let k = 0; k < 3; k++) {
          const g = k * 0.42, o = -k * 0.38, n = M.lod ? 7 : 15, A = M.arc(a + g - 0.0, b - g, v, r - g, n), B = M.arc(a + g + 0.42, b - g - 0.42, v, r - g - 0.42, n);
          M.use(S.LOOK, k % 2 ? C.WALL : C.TRIM);
          for (let i = 0; i < n; i++) M.quad([B[i][0], B[i][1], o - 0.02], [B[i + 1][0], B[i + 1][1], o - 0.02], [A[i + 1][0], A[i + 1][1], o - 0.02], [A[i][0], A[i][1], o - 0.02], [[i * 0.5, 0], [i * 0.5 + 0.5, 0], [i * 0.5 + 0.5, 0.42], [i * 0.5, 0.42]], 0.95);
          for (let i = 0; i < n; i++) M.quad([B[i][0], B[i][1], o - 0.4], [B[i + 1][0], B[i + 1][1], o - 0.4], [B[i + 1][0], B[i + 1][1], o - 0.02], [B[i][0], B[i][1], o - 0.02], 1, 0.5);
          for (const s of [a + g, b - g - 0.42]) { M.face(s, 0, s + 0.42, v, o - 0.02, 0.9); if (s < m) M.right(s + 0.42, 0, v, o - 0.4, o - 0.02, 0.5); else M.left(s, 0, v, o - 0.4, o - 0.02, 0.5); M.use(S.LOOK, C.TRIM).box(s - 0.03, v - 0.25, o - 0.1, s + 0.45, v, o + 0.06, 'FLRTB'); M.use(S.LOOK, k % 2 ? C.WALL : C.TRIM); }
        }
        const p = a + 1.26, q = b - 1.26, o = -1.16;
        M.use(S.LOOK, C.BASE).top(a, -1.2, b, 0, 0.3, 0.6); M.box(a - 0.3, 0, 0, b + 0.3, 0.15, 0.8, 'FLRT'); M.face(a, 0.15, b, 0.3, 0, 0.7);
        M.bit('double', p, 0.3, q, v + 0.1, o, { slot: C.DOOR, ao: 0.7 }); M.room = [0, 0, 8, 5]; M.glass(p, v + 0.1, q, v + r - 1.28, o, null, bars(5, 1, 0, 1), false, C.DOOR);
        sconce(M, a - 0.5, 2.6); sconce(M, b + 0.5, 2.6);
      }
      M.piece([0, 0], [F.W, 0], 0); { const L = F.W / 5; for (let i = 0; i < 5; i++) { M.piece([i * L, 0], [i * L + L, 0], i * L); wall(M, F, L, (f) => (f < 2 ? 'skip' : { w: 1.0, v: 0.5, h: f === F.n - 1 ? 1.7 : 2.3, arch: f === F.n - 1 ? 0.5 : 0, deep: 0.35, head: { kind: 'flat', h: 0.34, out: 0.05 }, sill: { out: 0.1, h: 0.18 }, win: ONE }), { from: 2 }); M.back(); } } M.back();
      for (let f = 2; f < F.n; f++) along(M, F, F.y(f) - 0.14, f, (y) => band(y, 0.3, 0.07));
      // A gable over the arch, a round window in it.
      M.floor = F.n; M.use(S.LOOK, C.WALL); M.face(1.2, F.top, 7.6, F.top + 0.5, 0.06); M.quad([1.2, F.top + 0.5, 0.06], [7.6, F.top + 0.5, 0.06], [m, F.top + 4.0, 0.06], [m, F.top + 4.0, 0.06], 0, 1);
      M.use(S.LOOK, C.TRIM); for (const [p, q, yp, yq] of [[0.9, m, F.top + 0.3, F.top + 4.25], [m, 7.9, F.top + 4.25, F.top + 0.3]]) { M.quad([p, yp, 0.2], [q, yq, 0.2], [q, yq + 0.34, 0.2], [p, yp + 0.34, 0.2], 0, 1); M.quad([p, yp + 0.34, 0.2], [q, yq + 0.34, 0.2], [q, yq + 0.34, -0.4], [p, yp + 0.34, -0.4], 1, 1); }
      { const n = M.lod ? 8 : 14, R = 0.85, y = F.top + 1.6, P = (i, k, o) => [m + Math.sin((i / n) * 6.2832) * k, y + Math.cos((i / n) * 6.2832) * k, o]; for (let i = 0; i < n; i++) { M.use(S.LOOK, C.TRIM).quad(P(i + 1, R, 0.12), P(i, R, 0.12), P(i, R + 0.25, 0.12), P(i + 1, R + 0.25, 0.12), 0, 0.95); M.use(S.PAINT, C.BLACK).quad([m, y, 0.08], P(i + 1, R, 0.08), P(i, R, 0.08), P(i, R, 0.08), 0, 0.4); } }
      M.use(S.LOOK, C.ROOF); M.quad([1.0, F.top + 0.55, 0.05], [m, F.top + 4.3, 0.05], [m, F.top + 4.3, -5], [1.0, F.top + 0.55, -5], [[0, 0], [0, 4], [5, 4], [5, 0]], 1); M.quad([m, F.top + 4.3, 0.05], [7.8, F.top + 0.55, 0.05], [7.8, F.top + 0.55, -5], [m, F.top + 4.3, -5], [[0, 4], [0, 0], [5, 0], [5, 4]], 1);
      M.use(S.LOOK, C.TRIM).run(plain(F.top - 0.3, 0.5, 0.4), 0, F.W, 0, 0);
    },
  },

  /** The market: an arch of glass, a canopy, crates. */
  hall: {
    ...HALL, glow: 3.0,
    make(M, F) {
      wall(M, F, F.W, (f) => (f === 0 ? null : f === 1 ? 'skip' : { w: 1.5, v: 0.6, h: 2.1, deep: 0.3, head: { kind: 'flat', h: 0.34, out: 0.06 }, sill: { out: 0.1, h: 0.2 }, win: { kind: 'sash', nx: 3, ny: 4 } }));
      const y = F.y(2), a = 0.5, b = F.W - 0.5, v = 2.7, r = (b - a) / 2 - 0.02;
      M.floor = 1; M.use(S.LOOK, C.BASE); M.hole(0, F.up, F.W, y, a, F.up, b, v, 0, 0, r); if (M.lod === 2) M.face(0, F.up, F.W, y, 0); M.reveal(a, F.up, b, v, -0.35, 0, { arch: r, bottom: false });
      M.room = [0, 0, F.W, 4.2]; M.die = (Math.round(M.along * 7) + 5) & 255;
      M.glass(a, F.up, b, v + r, M.lod === 2 ? 0.03 : -0.33, null, bars(3, 2, 0, 1), true);
      if (M.lod < 2) { M.use(S.LOOK, C.TRIM); const n = M.lod ? 6 : 10, A = M.arc(a - 0.28, b + 0.28, v, r + 0.28, n), B = M.arc(a, b, v, r, n); for (let i = 0; i < n; i++) M.quad([B[i][0], B[i][1], 0.05], [B[i + 1][0], B[i + 1][1], 0.05], [A[i + 1][0], A[i + 1][1], 0.05], [A[i][0], A[i][1], 0.05], [[i * 0.4, 0], [i * 0.4 + 0.4, 0], [i * 0.4 + 0.4, 0.3], [i * 0.4, 0.3]], 1); M.use(S.LOOK, C.BASE).top(0, -0.35, F.W, 0, F.up, 0.8); }
      M.as('awning', () => awning(M, 0.15, F.W - 0.15, 2.75, 1.2, 0.5));
      M.floor = 2; along(M, F, y - 0.15, 1, (q) => course(M, q, 0.3, 0.12));
      M.floor = F.n; M.use(S.LOOK, C.TRIM).run(M.lod ? plain(F.top - 0.2, 0.6, 0.45) : classic(F.top - 0.3, 0.7, 0.48), 0, F.W, 0, 0);
    },
  },
  /** Its end: four columns and a gable, like a temple to fish. */
  hallEnd: {
    ...HALL, W: 12, out: 1.9,
    make(M, F) {
      const P = 1.45;
      halves(M, F, (i) => (f) => (f === 0 ? null : f === 1 && i === 1 ? 'skip' : { w: 1.5, v: 0.5, h: f === 1 ? 2.6 : 2.0, deep: 0.3, head: { kind: 'flat', h: 0.34, out: 0.05 }, sill: { out: 0.1, h: 0.2 }, win: { kind: 'sash', nx: 3, ny: 4 } }), 3);
      M.floor = 1; M.use(S.LOOK, C.BASE); M.hole(4, F.up, 8, F.y(2), 5, F.up, 7, 3.6); if (M.lod === 2) M.face(4, F.up, 8, F.y(2), 0); M.reveal(5, F.up, 7, 3.6, -0.4, 0, { bottom: false }); M.bit('double', 5, F.up, 7, 3.6, M.lod === 2 ? 0.03 : -0.36, { slot: C.DOOR, ao: 0.8 });
      M.use(S.LOOK, C.BASE); M.box(0.6, 0, 0, 11.4, F.up, P + 0.4, 'FLRT'); for (let i = 0; i < 3; i++) M.box(0.6 - 0, 0, P + 0.4, 11.4, F.up * (1 - (i + 1) / 4), P + 0.4 + 0.28 * (i + 1), 'FLRT', 0.95);
      for (const s of [1.5, 4.35, 7.65, 10.5]) { M.use(S.LOOK, C.TRIM); post(M, s, P, F.up, F.top - 0.9, 0.46); }
      M.floor = F.n; M.use(S.LOOK, C.TRIM); M.box(0.7, F.top - 0.9, 0, 11.3, F.top - 0.1, P + 0.5, 'FLRB'); M.runAlong(M.lod ? plain(F.top - 0.15, 0.4, 0.3) : classic(F.top - 0.2, 0.45, 0.32), [[0.7, 0], [0.7, P + 0.5], [11.3, P + 0.5], [11.3, 0]], { l: 0, r: 0 });
      const y = F.top + 0.22, h = 2.3, o = P + 0.45;
      M.quad([0.7, y, o], [11.3, y, o], [6, y + h, o], [6, y + h, o], 0, 0.9);
      for (const [p, q, yp, yq] of [[0.2, 6, y - 0.02, y + h + 0.16], [6, 11.8, y + h + 0.16, y - 0.02]]) { M.quad([p, yp, o + 0.35], [q, yq, o + 0.35], [q, yq + 0.36, o + 0.35], [p, yp + 0.36, o + 0.35], 0, 1); M.quad([q, yq, o], [p, yp, o], [p, yp, o + 0.35], [q, yq, o + 0.35], 1, 0.4); M.use(S.LOOK, C.ROOF).quad([p, yp + 0.36, o + 0.35], [q, yq + 0.36, o + 0.35], [q, yq + 0.36, -0.1], [p, yp + 0.36, -0.1], 1, 1); M.use(S.LOOK, C.TRIM); }
      M.use(S.LOOK, C.TRIM).run(plain(F.top - 0.2, 0.6, 0.45), 0, F.W, 0, 0);
    },
  },

  /** Brick and white wood, and everything in its place. */
  state: {
    ...STATE,
    make(M, F) {
      halves(M, F, () => (f) => (f === 0 ? null : { w: 1.05, v: 0.7, h: f === F.n - 1 ? 1.4 : 2.1, arch: f === 1 ? 0.5 : 0, deep: 0.16, head: { kind: 'key', h: 0.26, out: 0.04 }, sill: { out: 0.08, h: 0.12 }, win: { kind: 'sash', nx: 3, ny: 4 } }), 2);
      along(M, F, F.y(1) - 0.14, 0, (y) => band(y, 0.16, 0.08), S.ASHLAR, C.STONE); along(M, F, F.y(2) - 0.15, 1, (y) => band(y, 0.22, 0.06)); 
      M.floor = F.n; M.use(S.PAINT, C.WHITE).run(M.lod ? plain(F.top - 0.3, 0.6, 0.45) : classic(F.top - 0.35, 0.65, 0.46), 0, F.W, 0, 0); teeth(M, F.W, F.top - 0.18, 0.14, 0.26, 0.25, 0.12);
      M.box(0, F.top + 0.3, -0.25, F.W, F.top + 0.45, 0, 'FTK'); M.bit('bars', 0, F.top + 0.45, F.W, F.top + 1.1, -0.1, { slot: C.WHITE }); M.use(S.PAINT, C.WHITE).box(0, F.top + 1.1, -0.2, F.W, F.top + 1.2, 0, 'FTKB'); M.box(0, F.top + 0.3, -0.3, 0.3, F.top + 1.35, 0.05, 'FLRTK'); M.box(F.W - 0.3, F.top + 0.3, -0.3, F.W, F.top + 1.35, 0.05, 'FLRTK');
    },
  },
  stateFront: {
    ...STATE, W: 13.2, out: 3.2,
    make(M, F) {
      for (const s of [0, 4.4, 8.8]) { M.piece([s, 0], [s + 4.4, 0], s); PANELS.state.make(M, { ...F, W: 4.4 }); M.back(); }
      // A row of arches, and on top of them white columns.
      const P = 1.9, y = F.y(2) - 0.1, n = 5, a = 1.6, b = 11.6, L = (b - a) / n;
      M.floor = 1; M.use(S.LOOK, C.WALL);
      const k = [M.ox, M.oz]; M.ox += P * M.nx; M.oz += P * M.nz;
      for (let i = 0; i < n; i++) { const p = a + i * L, q = p + L; M.hole(p, 0, q, y, p + 0.35, 0, q - 0.35, 3.1, 0, 0, 0.62); if (M.lod === 2) { M.face(p, 0, q, y, 0); M.use(S.PAINT, C.BLACK).face(p + 0.4, 0.05, q - 0.4, 3.6, 0.03, 0.2); M.use(S.LOOK, C.WALL); } M.reveal(p + 0.35, 0, q - 0.35, 3.1, -0.5, 0, { arch: 0.62, bottom: false }); }
      [M.ox, M.oz] = k;
      M.left(a, 0, y, 0, P, 0.9); M.right(b, 0, y, 0, P, 0.9);
      M.use(S.PAINT, C.WHITE).box(a - 0.1, y, 0, b + 0.1, y + 0.3, P + 0.15, 'FLRT'); railing(M, a, b, y + 0.3, 0.85, P + 0.05, { slot: C.WHITE, ornate: false });
      M.floor = F.n - 1; for (let i = 0; i <= n; i++) { M.use(S.PAINT, C.WHITE); post(M, Math.min(b - 0.25, Math.max(a + 0.25, a + i * L)), P - 0.35, y + 0.3, F.top - 0.7, 0.24); }
      M.floor = F.n; M.use(S.PAINT, C.WHITE); M.box(a - 0.05, F.top - 0.7, 0, b + 0.05, F.top - 0.1, P, 'FLRB'); M.runAlong(plain(F.top - 0.1, 0.45, 0.35), [[a - 0.05, 0], [a - 0.05, P], [b + 0.05, P], [b + 0.05, 0]], { l: 0, r: 0 });
      const z = F.top + 0.3, m = (a + b) / 2; M.quad([a - 0.3, z, P + 0.2], [b + 0.3, z, P + 0.2], [m, z + 1.9, P + 0.2], [m, z + 1.9, P + 0.2], 0, 1); M.use(S.LOOK, C.ROOF); M.quad([a - 0.4, z, P + 0.3], [m, z + 2, P + 0.3], [m, z + 2, -3], [a - 0.4, z, -3], 1, 1); M.quad([m, z + 2, P + 0.3], [b + 0.4, z, P + 0.3], [b + 0.4, z, -3], [m, z + 2, -3], 1, 1);
      M.use(S.ASHLAR, C.STONE); for (let i = 0; i < 4; i++) M.box(a, 0, P, b, 0.16 * (4 - i) - 0.14, P + 0.3 * (i + 1), 'FLRT', 0.95);
    },
  },
};

function pubBody(M, F, from = 2) {
  halves(M, F, (i) => (f) => (f < from ? (from === 1 ? null : 'skip') : { w: 1.1, v: 0.65, h: f === F.n - 1 ? 1.5 : 1.85, arch: f === 2 || f === F.n - 1 ? 0.3 : 0, head: { kind: f === 2 ? 'key' : 'flat', h: 0.26, out: 0.05 }, sill: { out: 0.1, h: 0.13, brackets: true }, win: TWO, also: f === 3 && i ? (h0, v0) => cooler(M, h0 + 0.3, v0) : f === 2 ? flowers(M, 'boxes', 'winbox2') : null }), 2, { from: from === 1 ? 0 : 2 });
  for (let f = from + 1; f < F.n; f++) along(M, F, F.y(f) - 0.12, f - 1 < 2 ? 1 : f - 1, (y) => course(M, y, 0.2, 0.07));
  pier(M, F, 0.24, 0.08, 2);
  M.floor = F.n; M.use(S.PAINT, C.COPPER).run(M.lod ? plain(F.top - 0.5, 1.0, 0.6) : classic(F.top - 0.55, 1.05, 0.62), 0, F.W, 0, 0);
  if (!M.lod) for (let i = 0; i < 4; i++) { const s = (F.W * (i + 0.5)) / 4; M.run([[F.top - 0.85, 0], [F.top - 0.7, 0.16], [F.top - 0.3, 0.3], [F.top - 0.05, 0.5]], s - 0.07, s + 0.07, 'c', 'c', 0.8); }
  M.use(S.LOOK, C.WALL).face(0, F.top + 0.3, F.W, F.top + 0.5, -0.2, 0.7);
}

/* ---------------------------------------------- what stands on them or in their corners */


export const CROWNS = {
  /** A flat roof, one metre square before it is stretched. */
  /** A flat roof and the low wall at its edge: a metre of each, to be stretched as far as it must go. */
  lid: { make(M) { M.use(S.CONCRETE, C.ZINC).top(0, 0, 1, 1, 0, 0.85); } },
  edge: { make(M) { M.use(S.LOOK, C.PARTY).box(0, -0.06, -0.28, 1, 0.36, 0.0, 'FK'); M.use(S.CONCRETE, C.STONE).box(0, 0.36, -0.31, 1, 0.43, 0.03, M.lod ? 'FTK' : 'FTKB'); } },

  /** A round corner of bay windows with a cap of copper: it turns with the street. */
  turret: {
    ...PUB, R: 1.75, tall: true,
    make(M, F) {
      const R = 1.75, n = M.lod === 2 ? 6 : 8, half = Math.PI / n;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, L = 2 * R * Math.sin(half);
        const at = (b) => [Math.sin(b) * R, Math.cos(b) * R];
        const p = at(a - half);
        M.side(p[0], p[1], Math.sin(a), Math.cos(a), i * L);
        M.turn = [-half, half, L];
        wall(M, F, L, (f) => (f < 2 ? null : { w: 0.82, v: 0.65, h: 1.85, deep: 0.12, head: { kind: 'flat', h: 0.24, out: 0.05 }, sill: { out: 0.09, h: 0.12 }, win: ONE }));
        for (let f = 2; f < F.n; f++) { M.floor = f - 1 < 2 ? 1 : f - 1; const t = Math.tan(half); M.use(S.LOOK, C.TRIM).run(course(M, F.y(f) - 0.12, 0.22, 0.09), 0, L, t, t); }
        M.floor = F.n; const t = Math.tan(half); M.use(S.PAINT, C.COPPER).run(M.lod ? plain(F.top - 0.5, 1.0, 0.5) : classic(F.top - 0.55, 1.05, 0.52), 0, L, t, t);
        M.turn = null;
        // The ground floor: glass in a frame of green wood.
        M.floor = 1; M.room = [0, 0, L, 3.2]; M.die = 30 + i; M.glass(0.12, 1.0, L - 0.12, 2.9, 0.05, null, bars(1, 2, 0, 1), true, C.DOOR);
        M.use(S.PAINT, C.DOOR).run([[0, 0.06], [0.95, 0.06], [0.95, 0.12], [1.0, 0.12], [1.0, 0.05]], 0, L, t, t); M.run([[2.9, 0.05], [2.9, 0.1], [3.5, 0.14], [3.55, 0.26], [3.68, 0.26], [3.72, 0]], 0, L, t, t);
        if (M.lod < 2) { M.box(0, 1.0, 0, 0.12, 2.9, 0.1, 'FR'); M.box(L - 0.12, 1.0, 0, L, 2.9, 0.1, 'FL'); }
      }
      M.side(0, 0, 0, 1, 0);
      M.floor = F.n; const y = F.top + 0.45, m = M.lod === 2 ? 8 : 18;
      M.use(S.METAL, C.COPPER).lathe(0, 0, [[y, R + 0.35], [y + 0.25, R + 0.2], [y + 1.1, R * 0.92], [y + 2.1, R * 0.55], [y + 2.9, R * 0.22], [y + 3.3, 0.14], [y + 3.5, 0.2], [y + 3.7, 0.05], [y + 4.6, 0.02]], m, 1, 1);
    },
  },

  /** The same in granite, with a cone of slate on it. */
  cone: {
    ...ROMAN, n: 4, R: 2.2, tall: true,
    make(M, F) {
      const R = 2.2, n = M.lod === 2 ? 7 : 10, half = Math.PI / n, up = 2.6;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, L = 2 * R * Math.sin(half), b = a - half, t = Math.tan(half);
        M.side(Math.sin(b) * R, Math.cos(b) * R, Math.sin(a), Math.cos(a), i * L);
        M.turn = [-half, half, L];
        wall(M, F, L, (f) => (f === 0 ? null : (i + f) % 3 === 0 || f === F.n - 1 ? { w: 0.55, v: 0.8 + (i % 3) * 0.2, h: 1.7, deep: 0.3, head: { kind: 'flat', h: 0.3, out: 0.05 }, sill: { out: 0.08, h: 0.16 }, win: ONE } : null));
        for (let f = 1; f < F.n; f++) { M.floor = f; M.use(S.LOOK, C.TRIM).run(band(F.y(f) - 0.14, 0.3, 0.08), 0, L, t, t); }
        // One more storey than the house has: open arches under the cone.
        M.floor = F.n; M.use(S.LOOK, C.WALL).face(0, F.top, L, F.top + up, 0); M.use(S.PAINT, C.BLACK).face(L * 0.2, F.top + 0.6, L * 0.8, F.top + up - 0.5, 0.01, 0.15); M.use(S.LOOK, C.TRIM).run(band(F.top + 0.1, 0.35, 0.1), 0, L, t, t); M.run(plain(F.top + up - 0.3, 0.5, 0.35), 0, L, t, t);
        M.turn = null;
      }
      M.side(0, 0, 0, 1, 0);
      const y = F.top + up + 0.15;
      M.use(S.LOOK, C.ROOF).lathe(0, 0, [[y, R + 0.45], [y + 0.4, R + 0.2], [y + 6.2, 0.12]], M.lod === 2 ? 8 : 18, 1, 1);
      M.use(S.PAINT, C.COPPER).lathe(0, 0, [[y + 6.0, 0.2], [y + 6.25, 0.16], [y + 6.4, 0.26], [y + 6.6, 0.05], [y + 7.8, 0.015]], 7);
    },
  },

  /** A roof of slate with four slopes over a square of 13.2 m; stretched for others. */
  hip: {
    make(M) {
      const L = 13.2, h = 3.6, q = 4.2; M.use(S.LOOK, C.ROOF);
      for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a)); M.side(s * (L / 2 + 0.3) - c * (L / 2 + 0.3), c * (L / 2 + 0.3) + s * (L / 2 + 0.3), s, c, 0); const W = L + 0.6; M.quad([0, 0, 0], [W, 0, 0], [W - q, h, -q], [q, h, -q], [[0, 0], [W, 0], [W - q, 5.5], [q, 5.5]], 1); if (M.lod < 2) for (const m of [W * 0.33, W * 0.67]) { M.use(S.PAINT, C.TRIM).face(m - 0.6, 0.4, m + 0.6, 1.5, -0.35, 1); M.glass(m - 0.45, 0.5, m + 0.45, 1.4, -0.33, null, bars(2, 2, 0, 1)); M.use(S.LOOK, C.ROOF); M.quad([m - 0.8, 1.45, -0.2], [m + 0.8, 1.45, -0.2], [m + 0.6, 1.8, -2], [m - 0.6, 1.8, -2], 1, 1); M.left(m - 0.6, 0.4, 1.5, -1.6, -0.35, 0.9); M.right(m + 0.6, 0.4, 1.5, -1.6, -0.35, 0.9); } }
      M.side(0, 0, 0, 1, 0); M.use(S.METAL, C.COPPER).top(-2.9, -2.9, 2.9, 2.9, h, 1);
    },
  },

  /** The long roof of the market: lights along it, and a dome of copper over the middle. Length along o. */
  hallRoof: {
    tall: true,
    make(M) {
      const W = 12, L = 24, h = 2.9;
      M.use(S.LOOK, C.ROOF); M.side(-W / 2 - 0.4, -L / 2, -1, 0, 0); M.quad([0, 0.2, 0], [L, 0.2, 0], [L, h, -W / 2 - 0.4], [0, h, -W / 2 - 0.4], [[0, 0], [L, 0], [L, 6.8], [0, 6.8]], 1); M.side(W / 2 + 0.4, L / 2, 1, 0, 0); M.quad([0, 0.2, 0], [L, 0.2, 0], [L, h, -W / 2 - 0.4], [0, h, -W / 2 - 0.4], [[0, 0], [L, 0], [L, 6.8], [0, 6.8]], 1);
      if (M.lod < 2) for (const d of [-1, 1]) { if (d < 0) M.side(-W / 2, -L / 2, -1, 0, 0); else M.side(W / 2, L / 2, 1, 0, 0); for (const s of [2.5, 5.5, 8.5, 15.5, 18.5, 21.5]) { const g = (o) => 0.35 + ((h - 0.2) * -o) / (W / 2 + 0.4); M.use(S.METAL, C.COPPER).quad([s - 0.95, g(-1.6), -1.6], [s + 0.95, g(-1.6), -1.6], [s + 0.95, g(-3.9), -3.9], [s - 0.95, g(-3.9), -3.9], 1, 1); M.use(S.GLASS, C.COPPER); const pl = [0.1, 0.1, 0.17, 0.2]; M.quad([s - 0.85, g(-1.7) + 0.03, -1.7], [s + 0.85, g(-1.7) + 0.03, -1.7], [s + 0.85, g(-3.8) + 0.03, -3.8], [s - 0.85, g(-3.8) + 0.03, -3.8], [[0, 0], [1, 0], [1, 1], [0, 1]], [pl, pl, pl, pl], [40, 40, 9, bars(3, 2, 0, 1)]); } }
      M.side(0, 0, 0, 1, 0);
      const n = M.lod === 2 ? 10 : 24;
      M.use(S.LOOK, C.TRIM).box(-3.2, 0.3, -3.2, 3.2, 3.6, 3.2, 'FLRK'); M.lathe(0, 0, [[3.6, 3.1], [3.7, 3.1], [3.75, 2.75], [5.2, 2.75], [5.25, 3.0], [5.5, 3.05], [5.55, 2.8]], n, 1, 1);
      if (M.lod < 2) { M.use(S.PAINT, C.BLACK); for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.2832, c = Math.cos(a), s = Math.sin(a), e = 0.3; M.quad([s * 2.77 - c * e, 3.95, c * 2.77 + s * e], [s * 2.77 + c * e, 3.95, c * 2.77 - s * e], [s * 2.77 + c * e, 5.0, c * 2.77 - s * e], [s * 2.77 - c * e, 5.0, c * 2.77 + s * e], 0, 0.3); } }
      M.use(S.METAL, C.COPPER).lathe(0, 0, [[5.5, 2.9], [6.2, 2.75], [7.0, 2.35], [7.7, 1.7], [8.15, 0.95], [8.35, 0.5], [8.4, 0.5], [9.2, 0.45], [9.25, 0.6], [9.6, 0.3], [9.9, 0.05], [10.8, 0.02]], n, 1, 1);
    },
  },

  /** What you steer by: a square tower, a clock on every side of it, a pyramid on top. Six and a half metres wide. */
  clock: {
    tall: true, land: true,
    make(M) {
      const R = 3.25, sh = 15, n = M.lod ? 12 : 28;
      for (let i = 0; i < 4; i++) {
        const c = [1, 0, -1, 0][i], s = [0, 1, 0, -1][i], W = 2 * R;
        M.side(s * R - c * R, c * R + s * R, s, c, i * 2);
        M.use(S.LOOK, C.WALL).face(0, 0, W, sh + 6.5, 0);
        for (const a of [0, W - 0.7]) M.box(a, 0, 0, a + 0.7, sh + 6.2, 0.16, a ? 'FL' : 'FR');
        for (let f = 0; f < 4; f++) for (const a of [1.7, 3.1, 4.5]) { M.room = [a - 1, f * 3.4, 3, 3]; M.die = f * 13 + Math.round(a * 5); M.glass(a - 0.3, 1.2 + f * 3.4, a + 0.3, 3.3 + f * 3.4, M.lod === 2 ? 0.02 : 0.01, null, bars(1, 2, 0, 1)); }
        M.use(S.LOOK, C.TRIM).run(classic(sh - 0.9, 0.7, 0.4), 0, W, 1, 1);
        // The dial: a lit disc, a ring, twelve strokes and two hands. It is always ten to two.
        const m = W / 2, y = sh + 2.9, r = 2.15, P = (a, k, o) => [m + Math.sin(a) * k, y + Math.cos(a) * k, o];
        M.use(S.PAINT, C.STONE).face(m - 2.45, y - 2.45, m + 2.45, y + 2.45, 0.05, 0.9);
        for (let k = 0; k < n; k++) { const a = (k / n) * 6.28319, b = ((k + 1) / n) * 6.28319; M.use(S.LAMP, C.WHITE).quad([m, y, 0.09], P(b, r, 0.09), P(a, r, 0.09), P(a, r, 0.09), 0, [1, 0, 0, 0.75]); M.use(S.GILT, C.WHITE).quad(P(b, r, 0.13), P(a, r, 0.13), P(a, r + 0.2, 0.13), P(b, r + 0.2, 0.13), 0, 1); }
        M.use(S.PAINT, C.BLACK);
        const bar = (a, p, q, w, o) => { const dx = Math.cos(a) * w, dy = -Math.sin(a) * w, A = P(a, p, o), B = P(a, q, o); M.quad([A[0] - dx, A[1] - dy, o], [A[0] + dx, A[1] + dy, o], [B[0] + dx, B[1] + dy, o], [B[0] - dx, B[1] - dy, o], 0, 1); };
        for (let k = 0; k < 12; k++) bar((k / 12) * 6.28319, r * (k % 3 ? 0.80 : 0.72), r * 0.95, k % 3 ? 0.05 : 0.09, 0.12);
        bar(-1.02, -0.3, r * 0.58, 0.1, 0.15); bar(1.05, -0.4, r * 0.86, 0.07, 0.17);
        // Over it an open arcade, then the roof.
        M.use(S.LOOK, C.TRIM).run(classic(sh + 5.7, 0.9, 0.65), 0, W, 1, 1);
        M.use(S.PAINT, C.BLACK).face(0.5, sh + 6.6, W - 0.5, sh + 9.6, -0.5, 0.15); M.use(S.LOOK, C.WALL); for (let k = 0; k <= 4; k++) { const a = 0.2 + (k * (W - 0.9)) / 4; M.box(a, sh + 6.5, -0.5, a + 0.5, sh + 9.5, 0, 'FLR'); } M.box(0.2, sh + 9.3, -0.5, W - 0.2, sh + 10.0, 0.0, 'FB'); M.use(S.LOOK, C.TRIM).run(plain(sh + 9.9, 0.6, 0.5), 0, W, 1, 1);
        M.use(S.LOOK, C.ROOF).quad([-0.35, sh + 10.4, 0.35], [W + 0.35, sh + 10.4, 0.35], [m + 0.45, sh + 20, -R + 0.45], [m - 0.45, sh + 20, -R + 0.45], [[0, 0], [W, 0], [W / 2 + 0.5, 10], [W / 2 - 0.5, 10]], 1);
        if (M.lod < 2) { M.use(S.PAINT, C.TRIM).face(m - 0.55, sh + 11.6, m + 0.55, sh + 13.2, -0.15, 1); M.quad([m - 0.75, sh + 13.2, -0.05], [m + 0.75, sh + 13.2, -0.05], [m, sh + 14.2, -0.05], [m, sh + 14.2, -0.05], 0, 1); M.use(S.LAMP, C.WHITE).face(m - 0.3, sh + 11.9, m + 0.3, sh + 13, -0.13, [1, 0, 0, 0.6]); }
      }
      M.side(0, 0, 0, 1, 0);
      M.use(S.PAINT, C.COPPER).box(-0.55, sh + 20, -0.55, 0.55, sh + 20.3, 0.55, 'FLRTK'); M.use(S.LAMP, C.WHITE).box(-0.4, sh + 20.3, -0.4, 0.4, sh + 21.5, 0.4, 'FLRK', 1); M.use(S.GILT, C.WHITE).lathe(0, 0, [[sh + 21.5, 0.7], [sh + 22.6, 0.12], [sh + 22.9, 0.25], [sh + 23.2, 0.05], [sh + 24.6, 0.02]], 8);
    },
  },

  /** A church of white wood on brick: nave, tower, and a spire over all the roofs of its end of the town. Front at o = 0. */
  steeple: {
    tall: true, land: true,
    make(M) {
      const W = 10.4, D = 21, H = 9.2, near = M.lod === 0;
      const arched = (s, y, w, h, o = 0) => { M.room = [s - 2, y - 2, 5, h + 3.5]; M.life = LIFE.CHURCH; M.die = 60 + Math.round(s * 9); if (M.lod < 2) { M.use(S.PAINT, C.WHITE); surround(M, s - w / 2, y, s + w / 2, y + h, { w: 0.13, out: 0.05 + o, foot: false }); } window_(M, s - w / 2, y, s + w / 2, y + h, M.lod === 2 ? 0 : -0.01 - o, { kind: 'sash', nx: 4, ny: 6, arch: w / 2 - 0.02, slot: C.WHITE }); M.life = 0; };
      // The nave.
      for (const d of [1, -1]) {
        if (d > 0) M.side(W / 2, 0, 1, 0, 0); else M.side(-W / 2, -D, -1, 0, 0);
        M.use(S.LOOK, C.WALL).face(0, 0, D, H, 0); M.use(S.ASHLAR, C.STONE).face(0, 0, D, 0.7, 0.04);
        for (let i = 0; i < 5; i++) { const s = 2.6 + i * 4; arched(s, 2.2, 1.5, 4.3); if (M.lod < 2) { M.use(S.LOOK, C.WALL); M.box(s + 1.7, 0, 0, s + 2.2, H - 1, 0.3, 'FLRT'); } }
        M.use(S.PAINT, C.WHITE).run(M.lod ? plain(H - 0.3, 0.6, 0.5) : classic(H - 0.35, 0.65, 0.5), 0, D, 0, 0); teeth(M, D, H - 0.2, 0.14, 0.28, 0.34, 0.15);
        M.use(S.LOOK, C.ROOF).quad([-0.3, H + 0.25, 0.5], [D + 0.3, H + 0.25, 0.5], [D + 0.3, H + 4.4, -W / 2], [-0.3, H + 4.4, -W / 2], [[0, 0], [D, 0], [D, 7], [0, 7]], 1);
      }
      for (const back of [false, true]) {
        if (back) M.side(W / 2, -D, 0, -1, 0); else M.side(-W / 2, 0, 0, 1, 0);
        M.use(S.LOOK, C.WALL).face(0, 0, W, H, 0); M.quad([0, H, 0], [W, H, 0], [W / 2, H + 4.1, 0], [W / 2, H + 4.1, 0], 0, 1);
        M.use(S.PAINT, C.WHITE); for (const [p, q, yp, yq] of [[-0.4, W / 2, H + 0.05, H + 4.25], [W / 2, W + 0.4, H + 4.25, H + 0.05]]) { M.quad([p, yp, 0.3], [q, yq, 0.3], [q, yq + 0.4, 0.3], [p, yp + 0.4, 0.3], 0, 1); M.quad([q, yq, 0], [p, yp, 0], [p, yp, 0.3], [q, yq, 0.3], 1, 0.5); }
        for (const s of [1.5, W - 1.5]) { arched(s, 2.2, 1.25, 3.2); }
      }
      // The tower stands out of the front of it.
      const R = 2.5, oz = 0.9;
      const stage = (r, y0, y1, mat, slot, f) => { for (let i = 0; i < 4; i++) { const c = [1, 0, -1, 0][i], s = [0, 1, 0, -1][i]; M.side(s * r - c * r, oz + c * r + s * r, s, c, 0); M.use(mat, slot).face(0, y0, 2 * r, y1, 0); f(2 * r, i); } };
      stage(R, 0, 15, S.LOOK, C.WALL, (w, i) => {
        M.use(S.ASHLAR, C.STONE).face(0, 0, w, 0.7, 0.04);
        if (i === 0) { M.use(S.PAINT, C.WHITE); M.box(0.9, 0, 0, 1.25, 4.1, 0.25, 'FLR'); M.box(w - 1.25, 0, 0, w - 0.9, 4.1, 0.25, 'FLR'); M.run(plain(4.1, 0.5, 0.45), 0.7, w - 0.7, 'c', 'c'); M.quad([0.6, 4.6, 0.4], [w - 0.6, 4.6, 0.4], [w / 2, 5.7, 0.4], [w / 2, 5.7, 0.4], 0, 1); M.bit('double', 1.3, 0.3, w - 1.3, 3.2, 0.04, { slot: C.DOOR }); M.room = [0, 0, 5, 5]; M.glass(1.3, 3.2, w - 1.3, 4.05, 0.05, null, bars(4, 1, 0, 1), false, C.WHITE); M.use(S.ASHLAR, C.STONE).box(0.6, 0, 0, w - 0.6, 0.15, 1.0, 'FLRT'); M.box(0.8, 0.15, 0, w - 0.8, 0.3, 0.6, 'FLRT'); }
        arched(w / 2, 7.2, 1.3, 2.8);
        for (const y of [6.3, 11.4]) M.use(S.LOOK, C.TRIM).run(band(y, 0.28, 0.1), 0, w, 1, 1);
        M.use(S.PAINT, C.WHITE).run(M.lod ? plain(14.6, 0.8, 0.6) : classic(14.5, 0.9, 0.62), 0, w, 1, 1); teeth(M, w, 14.65, 0.16, 0.34, 0.34, 0.16);
      });
      stage(2.05, 15.3, 20.2, S.CLAP, C.WHITE, (w) => { const s = w / 2; M.use(S.PAINT, C.BLACK); const a = M.arc(s - 0.7, s + 0.7, 18.2, 0.69, 6); for (let k = 0; k < 6; k++) M.quad([a[k][0], 16.2, 0.02], [a[k + 1][0], 16.2, 0.02], [a[k + 1][0], a[k + 1][1], 0.02], [a[k][0], a[k][1], 0.02], 0, 0.3); if (M.lod < 2) { M.use(S.PAINT, C.WHITE); for (let k = 0; k < 7; k++) M.box(s - 0.68, 16.3 + k * 0.33, 0, s + 0.68, 16.38 + k * 0.33, 0.06, 'FTB'); } M.use(S.PAINT, C.WHITE); for (const q of [0.08, w - 0.48]) M.box(q, 15.3, 0, q + 0.4, 20.2, 0.14, 'FLR'); M.run(plain(20.0, 0.7, 0.5), 0, w, 1, 1); });
      M.side(0, oz, 0, 1, 0);
      const n = 8;
      M.use(S.PAINT, C.WHITE).lathe(0, 0, [[20.6, 1.75], [21.2, 1.75], [21.25, 1.45], [24.2, 1.45], [24.25, 1.75], [24.6, 1.8], [24.7, 1.5]], n, 1, 1);
      M.use(S.PAINT, C.BLACK); for (let i = 0; i < n; i++) { const a = ((i + 0.5) / n) * 6.2832, c = Math.cos(a), s = Math.sin(a), r = 1.45 * Math.cos(Math.PI / 8) + 0.02, e = 0.3; M.quad([s * r - c * e, 21.7, c * r + s * e], [s * r + c * e, 21.7, c * r - s * e], [s * r + c * e, 23.7, c * r - s * e], [s * r - c * e, 23.7, c * r + s * e], 0, 0.3); }
      M.use(S.PAINT, C.WHITE).lathe(0, 0, [[24.6, 1.5], [25.0, 1.3], [36.5, 0.08]], n, 1, 1); M.use(S.GILT, C.WHITE).lathe(0, 0, [[36.3, 0.05], [36.6, 0.22], [36.85, 0.05], [38.0, 0.02]], 7); M.box(-0.6, 37.3, -0.02, 0.5, 37.45, 0.02, 'FKTB');
      if (near) for (const s of [-R + 0.05, R - 0.05]) M.lathe(s, R - 0.05, [[15.3, 0.16], [15.9, 0.16], [16.1, 0.24], [16.5, 0.05]], 7);
    },
  },

  /** Gold, so thin that all of it would fit in your hand, over a drum of white wood. */
  gold: {
    tall: true, land: true,
    make(M) {
      const n = M.lod === 2 ? 12 : 28;
      M.use(S.PAINT, C.WHITE).box(-4.3, 0, -4.3, 4.3, 2.2, 4.3, 'FLRTK'); M.lathe(0, 0, [[2.2, 3.9], [2.6, 3.9], [2.65, 3.3], [6.2, 3.3], [6.25, 3.9], [6.8, 4.0], [6.9, 3.6]], n, 1, 1);
      for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.2832; if (M.lod < 2) { M.use(S.PAINT, C.WHITE).lathe(Math.sin(a) * 3.6, Math.cos(a) * 3.6, [[2.6, 0.22], [6.2, 0.17]], 7); } const b = a + 0.2618, c = Math.cos(b), s = Math.sin(b), e = 0.45, r = 3.32; M.use(S.PAINT, C.BLACK).quad([s * r - c * e, 3.3, c * r + s * e], [s * r + c * e, 3.3, c * r - s * e], [s * r + c * e, 5.5, c * r - s * e], [s * r - c * e, 5.5, c * r + s * e], 0, 0.3); }
      M.use(S.GILT, C.WHITE).lathe(0, 0, [[6.85, 3.75], [7.3, 3.8], [8.4, 3.65], [9.5, 3.2], [10.4, 2.5], [11.1, 1.6], [11.5, 0.9], [11.6, 0.85]], n, 1, 1);
      M.use(S.PAINT, C.WHITE).lathe(0, 0, [[11.5, 0.95], [11.7, 0.95], [11.75, 0.7], [13.2, 0.7], [13.25, 0.95], [13.45, 0.9]], n > 12 ? 12 : 8, 1, 1); M.use(S.GILT, C.WHITE).lathe(0, 0, [[13.4, 0.85], [13.9, 0.7], [14.3, 0.25], [14.5, 0.2], [14.8, 0.28], [15.1, 0.05], [16.2, 0.02]], 9);
    },
  },
};
