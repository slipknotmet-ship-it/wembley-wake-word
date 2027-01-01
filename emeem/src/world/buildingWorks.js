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

export const WORKS = {
  kerbs: { w: 2.3, d: 1.9, h: 1.0, low: true, make(M) { M.most = TROD; kerbs(M, 2, 2.3, 1.9); } },
  bricks: { w: 2.3, d: 1.8, h: 0.98, low: true, make(M) { M.most = TROD; bricks(M, 1, 2.3, 1.8); } },
  kerbs4: { w: 2.3, d: 1.9, h: 2.0, make(M) { M.most = TROD; kerbs(M, 4, 2.3, 1.9); } },
  bricks2: { w: 2.3, d: 1.8, h: 1.96, make(M) { M.most = TROD; bricks(M, 2, 2.3, 1.8); } },
  skip: { w: 2.5, d: 1.9, h: 1.95, make(M) { M.most = TROD; skip(M, 2.5, 1.9, 1.95); } },
};
