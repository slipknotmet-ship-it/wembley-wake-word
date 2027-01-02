import { S, C } from './buildingKit.js';

/**
 * world/buildingWorks.js - what stands in the road because somebody is always mending
 * the street in this town: granite kerbstones in courses, bricks on their pallets, a skip.
 *
 * They are there to be climbed on, so their tops are flat and as high as the box you
 * stand on. They are made of the same stuff as the houses and drawn together with them,
 * which is why they cost no call of their own.
 *
 * Every one is `w` by `d` by `h` metres round 0, 0, and is stretched a little to fit.
 */

const TROD = 0.035;      // as much snow as you can stand on without going in

/** Kerbstones, one course along, the next across, with a lath between them. */
function kerbs(M, courses, w, d) {
  const H = 0.5, a = w / 2, b = d / 2;
  for (let i = 0; i < courses; i++) {
    const y = i * H, along = i % 2 === 0, len = along ? a : b, wide = along ? b : a, n = M.lod ? 1 : Math.round((wide * 2) / 0.4);
    M.floor = i; M.use(S.ASHLAR, C.STONE);
    for (let k = 0; k < n; k++) {
      const p = -wide + ((wide * 2) / n) * k + 0.012, q = p + (wide * 2) / n - 0.024, e = M.lod ? 0 : ((k * 37 + i * 53) % 10) * 0.008, l = -len + e, r = len - 0.06 + e;
      const ao = i === 0 ? 0.72 : 0.95, under = y + 0.035;
      if (along) M.box(l, under, p, r, y + H, q, k && k < n - 1 ? 'LRT' : 'FLRTK', ao); else M.box(p, under, l, q, y + H, r, k && k < n - 1 ? 'FTK' : 'FLRTK', ao);
    }
    if (M.lod === 0) { M.use(S.PAINT, C.WOOD); for (const k of [-0.62, 0.62]) { if (along) M.box(k * len - 0.05, y, -wide + 0.02, k * len + 0.05, y + 0.035, wide - 0.02, 'FK', 0.5); else M.box(-wide + 0.02, y, k * len - 0.05, wide - 0.02, y + 0.035, k * len + 0.05, 'LR', 0.5); } }
  }
}

/** Bricks as they come from the kiln, strapped up, on laths that a fork goes under. */
function bricks(M, layers, w, d) {
  const H = 0.98, b = d / 2, one = w / 2;
  for (let i = 0; i < layers; i++) {
    for (const x of [-one, 0]) {
      const y = i * H, l = x + 0.03, r = x + one - 0.03;
      M.use(S.CLAP, C.WOOD);
      if (M.lod < 2) { for (const k of [0.04, 0.5, 0.96]) { const o = -b + k * (d - 0.1); M.box(l, y, o, r, y + 0.1, o + 0.1, 'FLRK', 0.6); } M.box(l, y + 0.1, -b, r, y + 0.13, b, 'FLRKB', 0.7); } else M.box(l, y, -b, r, y + 0.13, b, 'FLRK', 0.5);
      M.use(S.LOOK, C.WALL).box(l + 0.02, y + 0.13, -b + 0.03, r - 0.02, y + H, b - 0.03, 'FLRTK', i ? 0.97 : 0.85);
      if (M.lod === 0) { M.use(S.PAINT, C.BLACK); for (const k of [0.3, 0.7]) { const s = l + k * (r - l); M.box(s - 0.012, y + 0.13, -b + 0.02, s + 0.012, y + H + 0.004, b - 0.02, 'FTK'); } }
    }
  }
}

/** The steel box behind every kitchen: ribs, pockets for the fork of the lorry, two lids. */
function skip(M, w, d, h) {
  const a = w / 2, b = d / 2, lid = h - 0.07, lean = 0.16;
  M.use(S.PAINT, C.ACCENT);
  // It widens toward the top, and only at the front.
  M.quad([-a + 0.06, 0.16, b - lean - 0.06], [a - 0.06, 0.16, b - lean - 0.06], [a - 0.06, lid, b - 0.06], [-a + 0.06, lid, b - 0.06], 0, [0.55, 0.55, 1, 1].map((v) => [v]));
  M.box(-a + 0.06, 0.16, -b + 0.06, a - 0.06, lid, b - lean - 0.06, 'LRK', 0.9);
  for (const s of [-1, 1]) { const x = s * (a - 0.06); if (s < 0) M.quad([x, 0.16, b - lean - 0.07], [x, 0.16, b - lean - 0.06], [x, lid, b - 0.06], [x, lid, b - lean - 0.07], 2, 0.9); else M.quad([x, 0.16, b - lean - 0.06], [x, 0.16, b - lean - 0.07], [x, lid, b - lean - 0.07], [x, lid, b - 0.06], 2, 0.9); }
  M.box(-a, lid - 0.1, -b, a, lid, b, 'FLRTBK', 0.95);
  if (M.lod < 2) {
    for (const s of [-1, 1]) { const x = s * (a - 0.02); M.box(Math.min(x, x + s * 0.02) - 0.03, 0.72, -b + 0.2, Math.max(x, x + s * 0.02) + 0.03, 0.92, b - 0.36, 'FLRTBK', 0.9); }
    for (let i = 0; i < 4; i++) { const s = -a + 0.3 + (i * (w - 0.6)) / 3; M.quad([s - 0.05, 0.2, b - lean], [s + 0.05, 0.2, b - lean], [s + 0.05, lid - 0.1, b], [s - 0.05, lid - 0.1, b], 0, 0.95); if (!M.lod) for (const e of [-1, 1]) M.quad(...(e < 0 ? [[s - 0.05, 0.2, b - lean - 0.07], [s - 0.05, 0.2, b - lean], [s - 0.05, lid - 0.1, b], [s - 0.05, lid - 0.1, b - 0.07]] : [[s + 0.05, 0.2, b - lean], [s + 0.05, 0.2, b - lean - 0.07], [s + 0.05, lid - 0.1, b - 0.07], [s + 0.05, lid - 0.1, b]]), 2, 0.8); }
  }
  // Two lids of black plastic, a finger apart.
  M.use(S.PAINT, C.BLACK);
  for (const x of [-a - 0.02, 0.012]) { M.box(x, lid, -b - 0.02, x + a + 0.008, h, b + 0.03, 'FLRTK', 0.95); if (!M.lod) for (const k of [0.25, 0.5, 0.75]) M.box(x + a * k - 0.02, h, -b + 0.05, x + a * k + 0.02, h + 0.012, b - 0.05, 'FLRT'); }
  // Small iron wheels, and dark beneath.
  if (M.lod < 2) for (const x of [-a + 0.22, a - 0.22]) for (const o of [-b + 0.22, b - 0.42]) M.box(x - 0.04, 0, o - 0.08, x + 0.04, 0.17, o + 0.08, 'FLRK', 0.5);
  M.use(S.PAINT, C.BLACK).box(-a + 0.14, 0.03, -b + 0.14, a - 0.14, 0.17, b - lean - 0.14, 'FLRK', 0.1);
}

/* ------------------------------------------------- what stands along the kerb */

/** The colours of those: boxes for letters are blue, those for newspapers red, yellow or green, bicycles anything. */
export const STREET = [
  { ACCENT: 0x223a5c, DOOR: 0x7c2c25, TRIM: 0x9a7631, COPPER: 0x2c5a46, IRON: 0x1d1e20, BLACK: 0x1b1b1c, WHITE: 0xc9c3b2, ZINC: 0x85898c, WOOD: 0x574b40 },
  { ACCENT: 0x223a5c, DOOR: 0x2c5a46, TRIM: 0x7c2c25, COPPER: 0x7d2a26, IRON: 0x1d1e20, BLACK: 0x1b1b1c, WHITE: 0xc9c3b2, ZINC: 0x85898c, WOOD: 0x62564a },
  { ACCENT: 0x223a5c, DOOR: 0x9a7631, TRIM: 0x34506e, COPPER: 0x26364a, IRON: 0x1d1e20, BLACK: 0x1b1b1c, WHITE: 0xc9c3b2, ZINC: 0x85898c, WOOD: 0x4f463d },
];

/** A box for letters: four short legs, a round top, a flap to pull. */
function letter(M) {
  const a = 0.27, b = 0.25, y0 = 0.15, y1 = 0.92, n = [9, 6, 3][M.lod];
  M.use(S.PAINT, C.BLACK);
  if (M.lod < 2) for (const s of [-a + 0.05, a - 0.05]) for (const o of [-b + 0.05, b - 0.05]) M.box(s - 0.035, 0, o - 0.035, s + 0.035, y0, o + 0.035, 'FLRK', 0.6);
  M.use(S.PAINT, C.ACCENT).box(-a, y0, -b, a, y1, b, 'FLRKB', 0.95);
  const at = (i) => { const t = (i / n) * Math.PI; return [y1 + Math.sin(t) * b * 1.05, Math.cos(t) * b]; };
  for (let i = 0; i < n; i++) {
    const [y, o] = at(i), [v, q] = at(i + 1);
    M.quad([-a, y, o], [a, y, o], [a, v, q], [-a, v, q], Math.abs(o + q) > b ? 0 : 1, 1);
    for (const s of [-a, a]) { const l = s < 0; M.quad(l ? [s, y1, q] : [s, y1, o], l ? [s, y1, o] : [s, y1, q], l ? [s, y, o] : [s, v, q], l ? [s, v, q] : [s, y, o], 2, 0.97); }
  }
  if (M.lod === 2) return;
  // The flap, its handle, a card that says when it is emptied, and a seam round its foot.
  M.use(S.PAINT, C.BLACK).box(-a + 0.05, 0.90, b - 0.02, a - 0.05, 0.915, b + 0.012, 'FTB', 0.6);
  M.use(S.PAINT, C.ACCENT).box(-a + 0.05, 0.915, b - 0.05, a - 0.05, 1.06, b + 0.006, 'FLRT', 1);
  M.use(S.PAINT, C.ZINC).box(-0.10, 0.975, b, 0.10, 0.998, b + 0.035, 'FLRTB', 1);
  M.use(S.PAINT, C.WHITE).box(-0.085, 0.58, b - 0.01, 0.085, 0.76, b + 0.005, 'F', 0.95);
  M.use(S.PAINT, C.ACCENT).box(-a - 0.012, y0 + 0.02, -b - 0.012, a + 0.012, y0 + 0.07, b + 0.012, 'FLRTK', 0.85);
}

/** Two boxes with newspapers in them, side by side, and a window to see what is left. */
function papers(M) {
  for (const [s, slot] of [[-0.25, C.DOOR], [0.25, C.TRIM]]) {
    const a = 0.21, b = 0.19, y0 = 0.34, y1 = 1.02;
    M.use(S.PAINT, C.BLACK).box(s - 0.045, 0, -0.045, s + 0.045, y0, 0.045, 'FLRK', 0.6);
    if (M.lod < 2) M.box(s - 0.16, 0, -0.15, s + 0.16, 0.03, 0.15, 'FLRTK', 0.7);
    M.use(S.PAINT, slot).box(s - a, y0, -b, s + a, y1, b - 0.03, 'LRKBF', 0.95);
    // Its top slopes to the front.
    M.quad([s - a, y1 - 0.03, b], [s + a, y1 - 0.03, b], [s + a, y1 + 0.05, -b], [s - a, y1 + 0.05, -b], 1, 1);
    for (const e of [-1, 1]) { const x = s + e * a, l = e < 0, f = [x, y1 - 0.03, b], k = [x, y1 + 0.05, -b], g = [x, y1 - 0.06, b], h = [x, y1 - 0.06, -b]; M.quad(l ? h : g, l ? g : h, l ? f : k, l ? k : f, 2, 0.95); }
    M.box(s - a, y0, b - 0.03, s + a, y0 + 0.16, b, 'FLRT', 0.95); M.box(s - a, y1 - 0.14, b - 0.03, s + a, y1 - 0.03, b, 'FLRB', 0.95);
    for (const e of [-1, 1]) M.box(Math.min(s + e * a, s + e * (a - 0.045)), y0 + 0.16, b - 0.03, Math.max(s + e * a, s + e * (a - 0.045)), y1 - 0.14, b, 'FLR', 0.95);
    M.use(S.PAINT, C.BLACK).box(s - a + 0.045, y0 + 0.16, b - 0.032, s + a - 0.045, y1 - 0.14, b - 0.026, 'F', 0.55);
    // A front page: a line, a picture, and grey where the words are.
    M.use(S.PAINT, C.WHITE).box(s - 0.145, y0 + 0.17, b - 0.026, s + 0.145, y1 - 0.20, b - 0.02, 'F', 0.9);
    if (M.lod === 0) {
      M.use(S.PAINT, C.ZINC).box(s - 0.13, y1 - 0.30, b - 0.02, s + 0.02, y1 - 0.42, b - 0.018, 'F', 0.6); M.box(s + 0.04, y1 - 0.30, b - 0.02, s + 0.13, y1 - 0.44, b - 0.018, 'F', 0.9);
      M.use(S.PAINT, C.BLACK).box(s - 0.125, y1 - 0.265, b - 0.02, s + 0.125, y1 - 0.235, b - 0.018, 'F', 0.8);
      M.use(S.PAINT, C.ZINC).box(s + 0.06, y1 + 0.0, -0.06, s + 0.15, y1 + 0.13, 0.04, 'FLRTK', 0.9);
    }
  }
}

/** A bicycle against an iron hoop. */
function cycle(M) {
  const n = [14, 9, 6][M.lod], k = [5, 3, 3][M.lod], lean = (y) => 0.07 - 0.2 * y;
  const bar = (r, ...p) => M.tube(p.map(([s, y, o = 0]) => [s, y, lean(y) + o]), r, k, 0.95);
  const hub = 0.335, back = -0.52, front = 0.53;
  M.use(S.PAINT, C.BLACK);
  for (const s of [back, front]) bar(0.019, ...Array.from({ length: n + 1 }, (_, i) => { const t = (i / n) * Math.PI * 2; return [s + Math.cos(t) * 0.315, hub + Math.sin(t) * 0.315]; }));
  if (M.lod < 2) { bar(0.012, [0.34, 0.97, -0.24], [0.30, 1.0, -0.1], [0.30, 1.0, 0.1], [0.34, 0.97, 0.24]); M.box(-0.34, 0.865, lean(0.88) - 0.06, -0.08, 0.91, lean(0.88) + 0.06, 'FLRTBK', 0.95); }
  M.use(S.PAINT, C.ZINC);
  if (M.lod === 0) for (const s of [back, front]) for (let i = 0; i < 5; i++) { const t = (i / 5) * Math.PI + 0.2, c = Math.cos(t) * 0.30, d = Math.sin(t) * 0.30; M.tube([[s - c, hub - d, lean(hub - d)], [s + c, hub + d, lean(hub + d)]], 0.0035, 3, 0.9); }
  M.use(S.PAINT, C.COPPER);
  const r = 0.0165;
  bar(r, [-0.05, 0.29], [-0.19, 0.80]); bar(r, [-0.18, 0.76], [0.35, 0.79]); bar(r, [-0.05, 0.29], [0.37, 0.70]); bar(r, [0.33, 0.90], [0.38, 0.68], [front, hub]);
  if (M.lod < 2) { bar(0.011, [-0.05, 0.29], [back, hub]); bar(0.011, [back, hub], [-0.18, 0.74]); M.use(S.PAINT, C.ZINC); bar(0.012, [-0.19, 0.78], [-0.215, 0.88]); bar(0.012, [0.33, 0.88], [0.30, 1.0]); }
  // The hoop it is chained to.
  M.use(S.PAINT, C.IRON);
  const m = M.lod ? 4 : 8;
  M.tube([[-0.36, 0, -0.15], ...Array.from({ length: m + 1 }, (_, i) => { const t = Math.PI - (i / m) * Math.PI; return [Math.cos(t) * 0.36, 0.52 + Math.sin(t) * 0.30, -0.15]; }), [0.36, 0, -0.15]], 0.024, k + 1, 0.95);
}

/** A young street tree without its leaves: what carries them. The leaves are shrubs, up there: see world.js. */
function trunk(M) {
  const n = [9, 6, 4][M.lod];
  M.use(S.PLASTER, C.WOOD);
  M.lathe(0, 0, [[-0.05, 0.15], [0.10, 0.112], [0.5, 0.092], [2.2, 0.078], [3.15, 0.066]], n, 0.9);
  const limbs = [[0.9, 0.35, 5.1], [-0.75, 0.55, 4.9], [-0.1, -0.85, 4.8], [0.1, 0.1, 5.7]];
  for (const [s, o, y] of M.lod < 2 ? limbs : limbs.slice(3)) M.tube([[0, 2.95, 0], [s * 0.35, 3.0 + (y - 3.0) * 0.45, o * 0.35], [s, y, o]], 0.036, M.lod ? 3 : 5, 0.85);
}

export const WORKS = {
  letter: { street: true, w: 0.54, d: 0.5, h: 1.18, make: letter },
  papers: { street: true, w: 0.94, d: 0.4, h: 1.07, make: papers },
  cycle: { street: true, w: 1.7, d: 0.5, h: 1.0, make: cycle },
  trunk: { street: true, w: 0.3, d: 0.3, h: 5.7, make: trunk },
  kerbs: { w: 2.3, d: 1.9, h: 1.0, low: true, make(M) { M.most = TROD; kerbs(M, 2, 2.3, 1.9); } },
  bricks: { w: 2.3, d: 1.8, h: 0.98, low: true, make(M) { M.most = TROD; bricks(M, 1, 2.3, 1.8); } },
  kerbs4: { w: 2.3, d: 1.9, h: 2.0, make(M) { M.most = TROD; kerbs(M, 4, 2.3, 1.9); } },
  bricks2: { w: 2.3, d: 1.8, h: 1.96, make(M) { M.most = TROD; bricks(M, 2, 2.3, 1.8); } },
  skip: { w: 2.5, d: 1.9, h: 1.95, make(M) { M.most = TROD; skip(M, 2.5, 1.9, 1.95); } },
};
