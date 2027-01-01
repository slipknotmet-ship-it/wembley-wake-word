import { lips, lids, WARM, S, C, LIFE, dice, bars, window_, sill, lintel, surround, railing, downpipe, fireEscape, gooseneck, sconce, rust } from './buildingKit.js';

/**
 * world/buildingParts.js - fronts, doors, roofs, party walls: the pieces a Boston house
 * is put together from (buildingStyles.js says which go with which).
 *
 * Nobody here knows what house he is working on. A front ends at the eaves and leaves a
 * hole for the door; the door brings its own steps; the roof starts at the eaves. So a
 * dozen of each make thousands of houses, and every one of them costs one look at the
 * chip: all pieces lie in the same buffers and are drawn in one go (buildingBatch.js).
 *
 * Every piece is built standing on the street side of a wall: s from its left end, y up,
 * o out toward the street (see buildingKit.js). Floor 0 is what shows of the cellar, or the
 * plinth; floor 1 is the one behind the door; storeys are left out from `cut` upwards.
 */

/* ------------------------------------------------------------ mouldings */

export const classic = (y, h, out) => [[y, 0], [y, 0.05], [y + h * 0.16, 0.07], [y + h * 0.3, out * 0.3], [y + h * 0.42, out * 0.36], [y + h * 0.46, out * 0.86], [y + h * 0.72, out * 0.92], [y + h * 0.78, out], [y + h * 0.94, out], [y + h, 0]];
export const plain = (y, h, out) => [[y, 0], [y + h * 0.3, out * 0.35], [y + h * 0.45, out], [y + h * 0.94, out], [y + h, 0]];
export const band = (y, h, out) => [[y, 0], [y, out], [y + h, out], [y + h, 0]];
const course = (M, y, h, out) => (M.lod ? band(y, h, out) : [[y, 0], [y + h * 0.25, out * 0.8], [y + h * 0.4, out], [y + h * 0.85, out], [y + h, 0]]);

/** Little brackets or teeth under a cornice. */
export function teeth(M, L, y, h, out, step, w = 0.12, s0 = 0) {
  if (M.lod) return;
  const n = Math.round(L / step);
  for (let i = 0; i < n; i++) { const s = s0 + (L * (i + 0.5)) / n; M.box(s - w / 2, y, 0, s + w / 2, y + h, out, 'FLRB', 0.7); }
}

/* -------------------------------------------------------------- a front */

/** The measures of a front. `skin` says what each floor is faced with. */
export function grid(F) {
  F.y = (f) => (f <= 0 ? 0 : f === 1 ? F.up : F.up + F.g + (f - 2) * F.f);
  F.top = F.y(F.n);
  F.cut = F.cut ?? 2;
  F.fixed = F.fixed ?? F.min - F.cut;      // so many floors at the top are always there
  F.skin = F.skin || ((f) => [S.LOOK, f < (F.base ?? 1) ? C.BASE : C.WALL]);
  return F;
}

/** What is drawn on one floor of one column: an opening, or nothing but wall. */
const WIN = { w: 1.0, v: 0.7, h: 1.8 };

/**
 * One width of wall from the ground to the eaves with at most one window to a storey.
 * `want(f)` gives the window of floor f, or null for blank wall, or 'skip' where somebody
 * else builds. In the middle distance the wall at either side of the windows is one piece
 * from the ground up, and far off the whole of it is.
 */
export function column(M, F, L, want, { from = 0, to = F.n, hi = 99 } = {}) {
  const lod = M.lod;
  const specs = [];
  for (let f = from; f < to; f++) specs[f] = want(f);
  // Which floor the line under floor f moves with when storeys are left out, or null if it may vanish.
  const line = (f) => (f <= F.cut ? Math.max(0, f - 1) : f >= F.n - F.fixed ? f : null);
  const size = (q, c) => {
    const w = Math.min(q.w, L - 0.12), m = L / 2 + (q.shift || 0);
    return [m - w / 2, F.y(c) + q.v, m + w / 2, F.y(c) + q.v + q.h];
  };
  // Runs of floors faced alike; a run may not begin among the floors that are left out.
  const runs = [];
  for (let f = from; f < to; f++) {
    const k = F.skin(f), r = runs[runs.length - 1];
    if (specs[f] === 'skip') continue;
    if (r && r.b === f && r.k[0] === k[0] && r.k[1] === k[1]) r.b = f + 1; else runs.push({ a: f, b: f + 1, k });
  }
  /** From y(a) up as far as one piece of wall may go, but not past b. */
  const reach = (a, b) => { if (line(a) !== null) for (let e = b; e > a + 1; e--) if (line(e) !== null) return e; return a + 1; };
  const wall = (s0, s1, a, b) => { const one = b === a + 1; M.sheer(s0, F.y(a), one ? a : line(a), s1, F.y(b), one ? a : line(b)); };
  if (lod > 0) {
    for (const { a, b, k } of runs) {
      M.use(...k);
      for (let f = a; f < b;) {
        const q = specs[f];
        if (lod === 2) { const e = reach(f, b); wall(0, L, f, e); f = e; continue; }
        let e = f + 1;
        if (!q) { while (e < b && !specs[e]) e++; e = reach(f, e); wall(0, L, f, e); f = e; continue; }
        while (e < b && specs[e] && specs[e].w === q.w && (specs[e].shift || 0) === (q.shift || 0)) e++;
        e = reach(f, e);
        const [h0, , h1] = size(q, f);
        // They run half a centimetre behind the pieces between: no light through the joints.
        wall(0, h0 + 0.005, f, e); wall(h1 - 0.005, L, f, e);
        for (let i = f; i < e; i++) {
          const t = specs[i], [, v0, , v1] = size(t, i), y1 = F.y(i + 1), ar = t.arch || 0;
          M.floor = i;
          if (v0 > F.y(i) + 0.01) M.face(h0, F.y(i), h1, v0, 0, [[1], [1], [0.9, 0.9], [0.9, 0.9]]);
          if (ar) M.overArch(h0, h1, v1, y1, ar, 0); else M.face(h0, v1, h1, y1, 0, [[0.86], [0.86], [1], [1]]);
        }
        f = e;
      }
    }
  }
  for (let f = from; f < to; f++) {
    const q = specs[f];
    if (q === 'skip') continue;
    M.floor = f;
    M.lod = lod === 0 && f > hi ? 1 : lod;
    const y0 = F.y(f), y1 = F.y(f + 1), last = f === F.n - 1;
    if (!q) {
      if (lod === 0) M.use(...F.skin(f)).face(0, y0, L, y1, 0, [[1], [1], [1, 0, last ? 0.8 : 0], [1, 0, last ? 0.8 : 0]]);
      continue;
    }
    const [h0, v0, h1, v1] = size(q, f), arch = q.arch || 0, deep = q.deep ?? 0.16;
    if (lod === 0) M.use(...F.skin(f)).hole(0, y0, L, y1, h0, v0, h1, v1, 0, last ? 0.8 : 0, arch);
    M.room = [-Math.min(1.6, L), y0, L + Math.min(3.2, L * 2), y1 - y0 - 0.2];
    M.die = (f * 37 + Math.round(M.along * 13)) & 255;
    M.use(...F.skin(f)).reveal(h0, v0, h1, v1, -deep - 0.02, 0, { arch });
    const life = M.life;
    if (q.life !== undefined) M.life = q.life;
    window_(M, h0, v0, h1, v1, deep, { arch, kind: 'sash', nx: 2, ny: 2, ...(q.win || {}) });
    M.life = life;
    M.use(q.trim ?? S.LOOK, q.trimSlot ?? C.TRIM);
    if (q.sill !== 0) sill(M, h0, h1, v0, q.sill || {});
    if (q.surround) surround(M, h0, v0, h1, v1, q.surround);
    if (q.head) lintel(M, h0, h1, v1, { arch, ...q.head });
    if (q.also) q.also(h0, v0, h1, v1, f);
  }
  M.lod = lod;
}

/**
 * The plan of something that stands out of a wall between s0 and s1, as a list of its
 * sides: { a, b, t, w } from corner to corner, how the light bends, how wide a window fits.
 *   'three'  a three-sided bay,  'oct' the same and deeper,  'bow' a round one with `k` windows
 */
export function bayPlan(M, kind, s0, s1, P, { k = 3, w = 1.0 } = {}) {
  if (kind !== 'bow') {
    const e = P * (kind === 'oct' ? 0.62 : 0.85);
    const q = [[s0, 0], [s0 + e, P], [s1 - e, P], [s1, 0]];
    return [0, 1, 2].map((i) => ({ a: q[i], b: q[i + 1], t: null, w: i === 1 ? Math.min(w * 1.25, s1 - s0 - 2 * e - 0.3) : Math.min(0.78, Math.hypot(e, P) - 0.3), side: i !== 1 }));
  }
  const W = s1 - s0, R = (W * W / 4 + P * P) / (2 * P), A = Math.asin(W / 2 / R), m = (s0 + s1) / 2;
  const at = (a) => [m + Math.sin(a) * R, P - R + Math.cos(a) * R];
  const half = Math.asin(Math.min(0.99, (w / 2 + 0.1) / R));
  const cuts = [-A];
  const out = [];
  if (M.lod === 0) {
    for (let i = 0; i < k; i++) { const c = -A + (2 * A * (i + 0.5)) / k; cuts.push(c - half, c + half); }
    cuts.push(A);
    for (let i = 0; i < cuts.length - 1; i++) out.push([cuts[i], cuts[i + 1], i % 2 ? w : 0]);
  } else for (let i = 0; i < k; i++) out.push([-A + (2 * A * i) / k, -A + (2 * A * (i + 1)) / k, w]);
  return out.map(([a, b, ww]) => { const c = (a + b) / 2; return { a: at(a), b: at(b), t: [a - c, b - c], w: ww, side: false, angle: c }; });
}

/** Builds such a bay from floor `from` up to floor `to`, and closes it at both ends. */
export function bay(M, F, plan, want, { from = 0, to = F.n, hi = 99, lid = S.METAL, lidSlot = C.COPPER, foot = true, cornice = null, belts = [], rise = 0.35 } = {}) {
  let along = plan[0].a[0];
  for (const p of plan) {
    const L = M.piece(p.a, p.b, along, p.t);
    column(M, F, L, (f) => (p.w ? want(f, p) : null), { from, to, hi });
    along += L;
    M.back();
  }
  const pts = [plan[0].a, ...plan.map((p) => p.b)], turns = plan.map((p) => p.t);
  const end = { l: -1, r: -1, turns };
  for (const [f, y, p, mat, slot] of belts) { M.floor = f; M.use(mat ?? S.LOOK, slot ?? C.TRIM).runAlong(p(y), pts, end); }
  const y1 = F.y(to);
  M.floor = to >= F.n ? F.n : to - 1;
  if (cornice) cornice(pts, end, y1);
  const c = [(pts[0][0] + pts[pts.length - 1][0]) / 2, 0], over = cornice ? 1.08 : 1.02;
  if (lid !== null) {
    // A little roof over it, leaning back against the wall.
    M.use(lid, lidSlot);
    const q = (p) => [c[0] + (p[0] - c[0]) * over, y1 + 0.02, p[1] * over], t = (p) => [c[0] + (p[0] - c[0]) * 0.86, y1 + rise, 0];
    for (let i = 0; i < pts.length - 1; i++) M.quad(q(pts[i]), q(pts[i + 1]), t(pts[i + 1]), t(pts[i]), 1, 0.95);
  }
  if (from > 0 && foot) {
    // And its belly, if it hangs above the street.
    const y0 = F.y(from);
    M.floor = from - 1;
    M.use(S.PAINT, C.COPPER);
    const q = (p, k, y) => [c[0] + (p[0] - c[0]) * k, y, p[1] * k];
    for (let i = 0; i < pts.length - 1; i++) { M.quad(q(pts[i], 0.62, y0 - 0.5), q(pts[i + 1], 0.62, y0 - 0.5), q(pts[i + 1], 1, y0), q(pts[i], 1, y0), 0, [[0.3], [0.3], [0.6], [0.6]]); M.quad(q(pts[i], 0, y0 - 0.66), q(pts[i + 1], 0, y0 - 0.66), q(pts[i + 1], 0.62, y0 - 0.5), q(pts[i], 0.62, y0 - 0.5), 0, 0.3); }
  }
}

/** The wall round a door that is not there yet: a hole from the ground, 1.9 m wide. */
export const DOOR_W = 1.9;
export const DOOR_H = 3.02;
function doorway(M, F, L, want, { hi = 99, h = DOOR_H } = {}) {
  column(M, F, L, want, { from: 2, hi });
  const k0 = F.skin(0), k1 = F.skin(1), y2 = F.y(2), h0 = (L - DOOR_W) / 2, h1 = h0 + DOOR_W, v = F.up + h;
  M.floor = 1;
  if (M.lod === 2) { M.use(...k1).sheer(0, 0, 0, L, y2, 1); return; }
  M.use(...k0); M.face(0, 0, h0, F.up, 0); M.face(h1, 0, L, F.up, 0);
  M.use(...k1); M.face(0, F.up, h0, v, 0); M.face(h1, F.up, L, v, 0); M.face(0, v, L, y2, 0);
}

/** Runs along the flat of the front, interrupted by whatever stands out of it. */
function belt(M, F, y, f, p, gaps, { mat = S.LOOK, slot = C.TRIM } = {}) {
  M.floor = f;
  M.use(mat, slot);
  let s = 0;
  for (const [a, b] of [...gaps, [F.W, F.W]]) { if (a - s > 0.03) M.run(p(y), s, a, 0, 0); s = b; }
}

/* ------------------------------------------------------ windows by style */

const SIX = { kind: 'sash', nx: 3, ny: 4 };        // six panes over six
const TWO = { kind: 'sash', nx: 2, ny: 2 };
const ONE = { kind: 'sash', nx: 1, ny: 2 };
const shut = (M, k = 0.05) => (h0, v0, h1, v1) => {
  M.as('shutters', () => {
    const w = (h1 - h0) / 2;
    if (M.lod) { const o = M.lod === 2 ? 0.045 : 0.05; M.bit('louvre', h0 - w, v0, h0, v1, o, { slot: C.ACCENT }); M.bit('louvre', h1, v0, h1 + w, v1, o, { slot: C.ACCENT, flip: true }); return; }
    M.use(S.PAINT, C.ACCENT);
    for (const [a, b, flip] of [[h0 - w, h0 - 0.01, false], [h1 + 0.01, h1 + w, true]]) {
      M.bit('louvre', a, v0, b, v1, 0.07, { slot: C.ACCENT, flip });
      M.box(a, v0, 0.03, b, v1, 0.068, 'LRTB', 0.85);
      M.use(S.PAINT, C.BLACK).box((a + b) / 2 - 0.03, v0 + 0.3, 0.07, (a + b) / 2 + 0.03, v0 + 0.34, 0.085, 'FTB');      // what holds it back
      M.use(S.PAINT, C.ACCENT);
    }
  });
};
const flowers = (M, name = 'boxes', which = 'winbox') => (h0, v0, h1) => {
  M.as(name, () => {
    if (M.lod === 2) return;
    const a = h0 - 0.06, b = h1 + 0.06, w = b - a;
    M.bit(which, a, v0 - 0.02, b, v0 + w * 0.60, 0.30);
    if (M.lod) return;
    M.bit(which, b, v0 - 0.02, a, v0 + w * 0.56, 0.17, { ao: 0.75, part: [0, 0.3, 1, 1] });
    M.bit(which, a + 0.05, v0 + 0.02, b - 0.03, v0 + w * 0.63, 0.12, { ao: 0.6, part: [0.05, 0.3, 1, 1], flip: true });
    M.use(S.PAINT, C.ACCENT).box(a + 0.01, v0, 0.10, b - 0.01, v0 + w * 0.17, 0.29, 'LRB', 0.8);
    M.use(S.PAINT, C.BLACK); for (const s of [a + 0.12, b - 0.14]) M.quad([s, v0 - 0.24, 0.02], [s + 0.02, v0 - 0.24, 0.02], [s + 0.02, v0, 0.28], [s, v0, 0.28], 0, 0.6);
  });
};
const all = (...fs) => (...a) => { for (const f of fs) f(...a); };
/** A box for cold air that somebody wedged into the window for the summer and left there. */
const cooler = (M, h0, v0, w = 0.62) => {
  if (M.lod === 2) return;
  const was = [M.mat, M.slot];
  M.as('coolers', () => {
    M.use(S.PAINT, C.WHITE).box(h0, v0 + 0.03, -0.1, h0 + w, v0 + 0.43, 0.3, M.lod ? 'FLRTB' : 'LRTB', 0.85);
    if (!M.lod) { M.bit('vent', h0, v0 + 0.03, h0 + w, v0 + 0.43, 0.3, { slot: C.WHITE, ao: 0.9 }); M.use(S.PAINT, C.ZINC).box(h0 + 0.05, v0 - 0.02, 0, h0 + 0.09, v0 + 0.03, 0.28, 'FLB', 0.6); }
  });
  M.use(...was);
};

/** The iron fence along the pavement with what grows behind it. Stands `o` out from the wall. */
function area(M, s0, s1, o, { h = 0.95, name = 'bars', kerb = true } = {}) {
  M.floor = 0;
  if (s1 - s0 < 0.5) return;
  if (kerb) { M.use(S.ASHLAR, C.STONE); M.box(s0, 0, o - 0.1, s1, 0.16, o + 0.1, M.lod ? 'F' : 'FLRK');
    // Its top lies in the shade of the bars and has their rust washed over it: clean and
    // in full light it was a row of white teeth between them.
    const worn = [0.42, 0.5, 0.8, 0]; M.top(s0, o - 0.1, s1, o + 0.1, 0.16, [worn, worn, worn, worn]); }
  const L = s1 - s0, n = Math.max(1, Math.round(L / 1.15));
  if (M.lod === 2) { M.bit(name, s0, 0.16, s1, 0.16 + h, o, { slot: C.IRON }); return; }
  for (let i = 0; i < n; i++) M.bit(name, s0 + (L * i) / n, 0.16, s0 + (L * (i + 1)) / n, 0.16 + h, o, { slot: C.IRON });
  for (let i = 0; i < n; i++) M.bit(name, s0 + (L * (i + 1)) / n, 0.16, s0 + (L * i) / n, 0.16 + h, o, { slot: C.IRON });
  M.use(S.PAINT, C.IRON);
  if (M.lod === 0) {
    M.box(s0, 0.16 + h - 0.02, o - 0.02, s1, 0.16 + h + 0.02, o + 0.02, 'FTK');
    for (const s of [s0, s1]) { M.box(s - 0.035, 0.1, o - 0.035, s + 0.035, 0.3 + h, o + 0.035, 'FLRK'); M.lathe(s, o, [[0.3 + h, 0.02], [0.33 + h, 0.05], [0.40 + h, 0.045], [0.47 + h, 0.004]], 6); }
    const k = Math.round(L / 0.14);
    for (let i = 1; i < k; i++) { const s = s0 + (L * i) / k; M.quad([s - 0.02, 0.16 + h, o + 0.003], [s + 0.02, 0.16 + h, o + 0.003], [s, 0.16 + h + 0.11, o], [s, 0.16 + h + 0.11, o], 0, 0.9); }
  }
  for (const s of [s0, s1]) M.bitSide(name, s, 0.16, 0.16 + h, 0.06, o, 0, { slot: C.IRON, part: [0, 0, Math.min(1, o / 1.15), 1] });
  M.as('garden', () => {
    const r = dice(Math.round(s0 * 97 + 5));
    for (let s = s0 + 0.1; s + 0.9 < s1 + 0.25; s += 0.95) { const k = 0.8 + r() * 0.3; M.bit(r() < 0.5 ? 'pots' : 'geranium', s, 0.02, s + k, 0.02 + k * 0.72, o * 0.45, { ao: 0.75, flip: r() < 0.5 }); if (!M.lod) M.bit('geranium', s + 0.3, 0.02, s + 0.3 + k, 0.02 + k * 0.8, o * 0.25, { ao: 0.55 }); }
  });
}

/** The window of the cellar, half under the street, with a grille. */
const cellar = (M, w = 1.0) => ({ w, v: 0.42, h: 0.62, deep: 0.2, sill: { out: 0.04, h: 0.06 }, win: { kind: 'sash', nx: 2, ny: 2 }, also: (h0, v0, h1, v1) => { if (M.lod === 0) M.bit('bars', h0, v0, h1, v1, -0.05, { slot: C.IRON, ao: 0.7 }); } });

/* ------------------------------------------------------------- the fronts */

/**
 * name -> the measures of the front, where its door is, and make(M, F).
 *   door  [middle of the doorway, 'high' up a stoop | 'low' two steps | null there is a shop]
 *   min   how few floors it may have; n how many it is built with
 *   out   how far it stands out over the pavement at most
 */
export const FRONTS = {
  /** Brownstone, a three-sided bay from cellar to eaves, the door beside it. */
  back1: {
    W: 7.2, up: 1.34, g: 3.75, f: 3.3, n: 6, min: 5, base: 2, door: [5.75, 'high'], out: 1.0,
    make(M, F) {
      const P = bayPlan(M, 'three', 0.3, 4.3, 0.95, { w: 1.1 });
      const carved = { kind: 'hood', h: 0.2 }, flat = { kind: 'flat', h: 0.26, out: 0.06 };
      const w = (f, p) => (f === 0 ? cellar(M, p && p.side ? 0.6 : 1.1) : { w: p ? p.w : 1.25, v: f === 1 ? 0.55 : 0.72, h: f === 1 ? 2.35 : f === 5 ? 1.6 : 1.95, head: f === 1 || f === 2 ? (p && !p.side ? carved : flat) : flat, sill: { out: 0.1, h: 0.12 }, win: ONE, also: p && !p.side && f > 1 ? flowers(M) : (h0, v0) => { if (!p && f === 4) cooler(M, h0 + 0.3, v0); } });
      bay(M, F, P, w, {
        belts: [[1, F.y(1) - 0.1, (y) => course(M, y, 0.22, 0.1)], [1, F.y(2) - 0.2, (y) => course(M, y, 0.26, 0.12)], [F.n - 1, F.y(F.n) - 0.95, (y) => course(M, y, 0.14, 0.06)]],
        cornice: (pts, end, y) => { M.use(S.PAINT, C.COPPER).runAlong(M.lod ? plain(y - 0.5, 0.54, 0.4) : classic(y - 0.55, 0.6, 0.42), pts, end); },
      });
      // Panels let into the bay below its windows.
      if (M.lod === 0) for (let f = 2; f < F.n; f++) { M.floor = f; for (const p of P) { const L = M.piece(p.a, p.b); M.use(S.LOOK, C.TRIM).box(0.2, F.y(f) + 0.12, 0, L - 0.2, F.y(f) + 0.5, 0.035, 'FLRTB'); M.back(); } }
      M.piece([4.3, 0], [F.W, 0], 7.5); doorway(M, F, F.W - 4.3, (f) => w(f)); M.back();
      M.piece([0, 0], [0.3, 0], 0); column(M, F, 0.3, () => null); M.back();
      belt(M, F, F.y(2) - 0.2, 1, (y) => course(M, y, 0.26, 0.1), [[0.3, 4.3]]);
      area(M, 0.15, 4.25, 1.55);
    },
  },

  /** A round bow in brick with brownstone about the windows, arches on the first floor. */
  back2: {
    W: 7.6, up: 1.34, g: 3.8, f: 3.25, n: 6, min: 5, base: 1, door: [1.6, 'high'], out: 0.95,
    make(M, F) {
      const P = bayPlan(M, 'bow', 3.1, 7.35, 0.9, { k: 3, w: 1.0 });
      const w = (f, p) => (f === 0 ? cellar(M, 0.9) : f === 1 ? { w: 1.02, v: 0.5, h: 2.1, arch: 0.5, head: { kind: 'flat', h: 0.25, out: 0.05 }, sill: { out: 0.1, h: 0.14 }, win: ONE } : { w: f === 5 && !p ? 1.3 : 1.02, v: 0.72, h: f === 5 ? 1.55 : 1.95, arch: f === 5 ? 0.3 : 0, head: { kind: f === 2 ? 'key' : 'flat', h: 0.28, out: 0.05 }, sill: { out: 0.1, h: 0.14 }, win: ONE, also: f === 2 ? flowers(M) : (h0, v0) => { if (p && f === 3 && p.angle > 0.3) cooler(M, h0 + 0.2, v0); } });
      bay(M, F, P, w, {
        belts: [[1, F.y(1) - 0.12, (y) => course(M, y, 0.24, 0.1)], [1, F.y(2) - 0.16, (y) => course(M, y, 0.22, 0.1)], [3, F.y(4) - 0.1, (y) => course(M, y, 0.16, 0.06)]],
        cornice: (pts, end, y) => { M.use(S.PAINT, C.COPPER).runAlong(M.lod ? plain(y - 0.5, 0.54, 0.38) : classic(y - 0.55, 0.6, 0.4), pts, end); M.use(S.LOOK, C.TRIM).runAlong(course(M, y - 0.85, 0.16, 0.05), pts, end); },
      });
      M.piece([0, 0], [3.1, 0], 0); doorway(M, F, 3.1, (f) => w(f), {}); M.back();
      M.piece([7.35, 0], [F.W, 0], 8); column(M, F, F.W - 7.35, () => null); M.back();
      belt(M, F, F.y(2) - 0.16, 1, (y) => course(M, y, 0.22, 0.1), [[3.1, 7.35]]);
      belt(M, F, F.y(4) - 0.1, 3, (y) => course(M, y, 0.16, 0.06), [[3.1, 7.35]]);
      area(M, 3.1, 7.45, 1.5, { name: 'curl' });
    },
  },

  /** Flat, two windows to a floor, and a copper oriel hung on the second and third. */
  back3: {
    W: 6.6, up: 1.34, g: 3.7, f: 3.25, n: 6, min: 5, base: 2, door: [1.5, 'high'], out: 0.85,
    make(M, F) {
      const w = (x) => (f) => (f === 0 ? cellar(M, x ? 1.4 : 1) : { w: f === 1 ? 1.7 : x ? 1.2 : 1.1, v: f === 1 ? 0.5 : 0.7, h: f === 1 ? 2.4 : f === 5 ? 1.5 : 1.9, arch: f === 4 ? 0.35 : 0, head: { kind: f === 5 ? 'flat' : f === 1 ? 'hood' : 'key', h: 0.24, out: 0.05 }, sill: { out: 0.1, h: 0.12, brackets: true }, win: f === 1 ? { kind: 'casement', nx: 2, ny: 2 } : TWO, also: f === 1 && x ? flowers(M, 'boxes', 'winbox2') : null });
      const a = 3.0, O = [a + 0.35, a + 3.2];
      M.piece([0, 0], [a, 0], 0); doorway(M, F, a, w(0)); M.back();
      M.piece([a, 0], [F.W, 0], a); column(M, F, F.W - a, (f) => (M.lod && (f === 2 || f === 3) ? null : f === 2 || f === 3 ? null : w(1)(f))); M.back();
      const G = { ...F, skin: () => [S.PAINT, C.COPPER] };
      bay(M, G, bayPlan(M, 'three', O[0], O[1], 0.82, { w: 1.15 }), (f, p) => ({ w: p.w + 0.1, v: 0.75, h: 1.95, deep: 0.08, sill: { out: 0.05, h: 0.06 }, trim: S.PAINT, trimSlot: C.COPPER, win: { ...ONE, fw: 0.05 } }), {
        from: 2, to: 4, belts: [[2, F.y(2) + 0.02, (y) => course(M, y, 0.16, 0.08), S.PAINT, C.COPPER], [2, F.y(3) - 0.1, (y) => course(M, y, 0.2, 0.08), S.PAINT, C.COPPER]],
        cornice: (pts, end, y) => M.use(S.PAINT, C.COPPER).runAlong(plain(y - 0.28, 0.32, 0.22), pts, end), rise: 0.6,
      });
      if (M.lod === 0) for (const f of [2, 3]) { M.floor = f; for (const p of bayPlan(M, 'three', O[0], O[1], 0.82)) { const L = M.piece(p.a, p.b); M.use(S.PAINT, C.COPPER).box(0.14, F.y(f) + 0.24, 0, L - 0.14, F.y(f) + 0.6, 0.03, 'FLRTB'); M.back(); } }
      for (const [f, y] of [[1, F.y(1) - 0.1], [1, F.y(2) - 0.2], [4, F.y(5) - 0.1]]) belt(M, F, y, f, (q) => course(M, q, 0.22, 0.09), []);
      area(M, 2.9, 6.45, 1.35);
    },
  },

  /** The widest: a bay of two floors with a balustrade on it, quoins, three windows above. */
  back4: {
    W: 8.6, up: 1.34, g: 3.9, f: 3.3, n: 6, min: 5, base: 1, door: [6.95, 'high'], out: 1.05,
    make(M, F) {
      const w = (f, p) => (f === 0 ? cellar(M, p && p.side ? 0.55 : 1.0) : { w: p && f < 3 ? p.w : 1.15, v: f === 1 ? 0.5 : 0.7, h: f === 1 ? 2.45 : f === 5 ? 1.45 : 1.95, arch: f === 5 ? 0.4 : 0, surround: M.lod < 2 && f > 1 && f < 5 ? { w: 0.15, out: 0.05, ears: true } : undefined, head: f === 5 || f === 1 ? { kind: 'key', h: 0.24, out: 0.05 } : f === 3 ? { kind: 'hood', h: 0.22 } : undefined, sill: { out: 0.11, h: 0.13, brackets: f > 2 }, win: TWO, also: f === 3 ? flowers(M) : null });
      const P = bayPlan(M, 'oct', 0.5, 5.1, 1.0, { w: 1.5 });
      bay(M, F, P, w, { to: 3, belts: [[1, F.y(1) - 0.1, (y) => course(M, y, 0.22, 0.1)], [1, F.y(2) - 0.2, (y) => course(M, y, 0.28, 0.12)]], lid: null, cornice: (pts, end, y) => M.use(S.LOOK, C.TRIM).runAlong(M.lod ? plain(y - 0.3, 0.36, 0.26) : classic(y - 0.34, 0.4, 0.28), pts, end) });
      M.floor = 1; M.use(S.METAL, C.COPPER); { const y = F.y(3) + 0.03; M.quad([0.5, y, 0], [5.1, y, 0], [5.1 - 0.62, y, 1.0], [0.5 + 0.62, y, 1.0], 1, 0.9); }
      // A balustrade to stand behind on a warm evening.
      const pts = [[0.5, 0.0], [1.12, 1.0], [4.48, 1.0], [5.1, 0.0]];
      M.use(S.LOOK, C.TRIM);
      M.runAlong(band(F.y(3) + 0.78, 0.13, 0.1), pts, { l: -1, r: -1 });
      for (let i = 0; i < 3; i++) { const L = M.piece(pts[i], pts[i + 1]); if (M.lod === 2) M.face(0, F.y(3), L, F.y(3) + 0.8, 0, 0.8); else { const n = Math.round(L / 0.26); for (let j = 0; j < n; j++) { const s = (L * (j + 0.5)) / n; if (M.lod) M.box(s - 0.055, F.y(3), -0.06, s + 0.055, F.y(3) + 0.8, 0.05, 'FLR', 0.85); else M.lathe(s, 0, [[F.y(3), 0.075], [F.y(3) + 0.1, 0.06], [F.y(3) + 0.3, 0.085], [F.y(3) + 0.62, 0.035], [F.y(3) + 0.78, 0.07]], 6, 0.9); } } for (const s of [0, L]) M.box(s - 0.1, F.y(3), -0.1, s + 0.1, F.y(3) + 1.0, 0.1, 'FLRTK'); M.back(); }
      M.piece([0.5, 0], [5.1, 0], 0.5); { const L = 4.6; M.piece([0, 0], [L / 2, 0], 0); column(M, F, L / 2, w, { from: 3 }); M.back(); M.piece([L / 2, 0], [L, 0], L / 2); column(M, F, L / 2, w, { from: 3 }); M.back(); } M.back();
      M.piece([0, 0], [0.5, 0], 0); column(M, F, 0.5, () => null); M.back();
      M.piece([5.1, 0], [F.W, 0], 9); doorway(M, F, F.W - 5.1, (f) => w(f)); M.back();
      belt(M, F, F.y(2) - 0.2, 1, (y) => course(M, y, 0.28, 0.1), [[0.5, 5.1]]); belt(M, F, F.y(3) - 0.15, 2, (y) => course(M, y, 0.2, 0.08), [[0.5, 5.1]]); belt(M, F, F.y(5) - 0.08, 4, (y) => course(M, y, 0.16, 0.07), []);
      quoins(M, F, 1);
      area(M, 0.1, 5.1, 1.6);
    },
  },

  /** Federal: flat, narrow, three windows to a floor and nothing that is not needed. */
  fed1: {
    W: 6.6, up: 0.5, g: 3.3, f: 3.0, n: 5, min: 4, base: 1, door: [1.3, 'low'], out: 0.35, life: LIFE.OLD,
    make(M, F) {
      const w = (f) => (f === 0 ? null : { w: 0.98, v: f === 1 ? 0.75 : 0.72, h: [0, 1.95, 1.85, 1.7, 1.25][f], deep: 0.1, head: { kind: f === 1 ? 'key' : 'flat', h: 0.24, out: 0.02 }, sill: { out: 0.07, h: 0.09 }, win: SIX, also: f === 1 ? all(shut(M), flowers(M)) : f < 4 ? shut(M) : null });
      M.piece([0, 0], [2.6, 0], 0); doorway(M, F, 2.6, w); M.back();
      for (const [a, b] of [[2.6, 4.6], [4.6, 6.6]]) { M.piece([a, 0], [b, 0], a); column(M, F, b - a, w); M.back(); }
      belt(M, F, F.y(1) - 0.12, 0, (y) => course(M, y, 0.14, 0.05), [[0.3, 2.3]], { mat: S.ASHLAR, slot: C.STONE });
      scraper(M, 2.55);
    },
  },

  /** The same people a little richer: the whole front swells out in one shallow bow. */
  fed2: {
    W: 7.9, up: 0.5, g: 3.45, f: 3.05, n: 6, min: 4, base: 1, door: [6.55, 'low'], out: 0.75, life: LIFE.OLD,
    make(M, F) {
      const P = bayPlan(M, 'bow', 0.25, 5.2, 0.62, { k: 3, w: 0.98 });
      const w = (f) => (f === 0 ? null : { w: 1.0, v: f === 1 ? 0.55 : 0.7, h: [0, 2.15, 1.95, 1.75, 1.6, 1.2][f], deep: 0.1, head: { kind: f === 2 ? 'key' : 'flat', h: 0.26, out: 0.025 }, sill: { out: 0.08, h: 0.1 }, win: SIX, also: f === 1 ? flowers(M, 'boxes', 'winbox2') : null });
      bay(M, F, P, w, { belts: [[0, F.y(1) - 0.12, (y) => course(M, y, 0.14, 0.05), S.ASHLAR, C.STONE], [1, F.y(2) - 0.1, (y) => course(M, y, 0.16, 0.05)]], cornice: (pts, end, y) => { M.use(S.PAINT, C.FRAME).runAlong(M.lod ? plain(y - 0.3, 0.34, 0.26) : classic(y - 0.36, 0.42, 0.28), pts, end); }, lid: S.SLATE, lidSlot: C.ROOF, rise: 0.2 });
      M.piece([5.2, 0], [F.W, 0], 6); doorway(M, F, F.W - 5.2, (f) => { const q = w(f); if (q && f > 1) q.also = shut(M); return q; }); M.back();
      M.piece([0, 0], [0.25, 0], 0); column(M, F, 0.25, () => null); M.back();
      // An iron balcony along the drawing room, as light as a fan.
      M.as('balcony', () => {
        M.floor = 1; const pts = [P[0].a, ...P.map((p) => p.b)].map(([s, o]) => [2.725 + (s - 2.725) * 0.97, o + 0.55]), y = F.y(2) + 0.02;
        M.use(S.PAINT, C.IRON);
        for (let i = 0; i < pts.length - 1; i++) { const L = M.piece(pts[i], pts[i + 1]); M.bit('lace', 0, y, L, y + 0.85, 0, { slot: C.IRON, part: [0, 0, Math.min(1, L / 1.0), 1] }); M.use(S.PAINT, C.IRON); if (M.lod < 2) { M.box(0, y - 0.07, -0.55, L, y, 0.02, M.lod ? 'FB' : 'FTB', 0.8); M.box(0, y + 0.83, -0.02, L, y + 0.87, 0.02, 'FTK'); } M.back(); }
        for (const q of [pts[0], pts[pts.length - 1]]) M.bitSide('lace', q[0], y, y + 0.85, 0.02, q[1], 0, { slot: C.IRON, part: [0, 0, 0.5, 1] });
      });
      scraper(M, 5.5);
    },
  },

  /** Five windows wide with the door in the middle: a captain built it. */
  fed3: {
    W: 9.4, up: 0.5, g: 3.4, f: 3.05, n: 5, min: 4, base: 1, door: [4.7, 'low'], out: 0.35, life: LIFE.OLD,
    make(M, F) {
      const w = (f) => (f === 0 ? null : { w: 0.96, v: f === 1 ? 0.7 : 0.72, h: [0, 2.0, 1.85, 1.65, 1.2][f], deep: 0.1, head: { kind: 'key', h: 0.26, out: 0.025 }, sill: { out: 0.07, h: 0.1 }, win: SIX, also: f === 1 ? all(shut(M), flowers(M)) : f < 4 ? shut(M) : null });
      for (const [a, b] of [[0, 1.85], [1.85, 3.5], [5.9, 7.55], [7.55, 9.4]]) { M.piece([a, 0], [b, 0], a); column(M, F, b - a, w); M.back(); }
      M.piece([3.5, 0], [5.9, 0], 3.5); doorway(M, F, 2.4, (f) => ({ ...w(f), w: f === 2 ? 1.5 : 0.96, arch: f === 2 ? 0.35 : 0, also: null, win: f === 2 ? { kind: 'sash', nx: 4, ny: 4 } : SIX })); M.back();
      belt(M, F, F.y(1) - 0.12, 0, (y) => course(M, y, 0.14, 0.05), [[3.7, 5.7]], { mat: S.ASHLAR, slot: C.STONE });
      belt(M, F, F.y(2) - 0.1, 1, (y) => course(M, y, 0.18, 0.05), []); belt(M, F, F.y(3) - 0.1, 2, (y) => course(M, y, 0.18, 0.05), []);
      scraper(M, 3.6);
    },
  },

  /** South End: a deep round bow, garden windows under it, and its neighbour does the same. */
  south1: {
    W: 6.7, up: 1.34, g: 3.55, f: 3.1, n: 6, min: 5, base: 1, door: [5.55, 'high'], out: 1.2,
    make(M, F) {
      const P = bayPlan(M, 'bow', 0.12, 4.35, 1.12, { k: 3, w: 1.0 });
      const w = (f) => (f === 0 ? cellar(M, 0.9) : { w: 1.02, v: f === 1 ? 0.45 : 0.7, h: f === 1 ? 2.3 : f === 5 ? 1.5 : 1.85, head: f === 1 ? { kind: 'hood', h: 0.18 } : { kind: 'flat', h: 0.24, out: 0.05 }, sill: { out: 0.1, h: 0.12 }, win: TWO, also: f === 1 ? flowers(M) : null });
      bay(M, F, P, w, { belts: [[0, F.y(1) - 0.2, (y) => course(M, y, 0.2, 0.08)]], cornice: (pts, end, y) => { M.use(S.LOOK, C.TRIM).runAlong(M.lod ? plain(y - 0.5, 0.54, 0.36) : classic(y - 0.55, 0.6, 0.38), pts, end); if (!M.lod) for (const p of P) { const L = M.piece(p.a, p.b, 0, p.t); M.use(S.LOOK, C.TRIM); teeth(M, L, y - 0.36, 0.14, 0.26, 0.3, 0.1); M.back(); } } });
      M.piece([4.35, 0], [F.W, 0], 6); doorway(M, F, F.W - 4.35, (f) => { const q = w(f); if (q && f > 1) { q.also = (h0, v0) => { if (f === 3) cooler(M, h0 + 0.2, v0); }; } return q; }); M.back();
      M.piece([0, 0], [0.12, 0], 0); column(M, F, 0.12, () => null); M.back();
      belt(M, F, F.y(1) - 0.2, 0, (y) => course(M, y, 0.2, 0.06), [[0.12, 6.6]]);
      area(M, 0.1, 4.45, 1.85);
    },
  },

  /** Its sister with flat sides: the windows in pairs, arched on the parlour floor. */
  south2: {
    W: 6.3, up: 1.34, g: 3.5, f: 3.1, n: 6, min: 4, base: 1, door: [1.25, 'high'], out: 1.1,
    make(M, F) {
      const P = bayPlan(M, 'oct', 2.35, 6.15, 1.0, { w: 1.3 });
      const w = (f, p) => (f === 0 ? cellar(M, p && p.side ? 0.55 : 1.2) : { w: p ? p.w : 1.0, v: f === 1 ? 0.45 : 0.68, h: f === 1 ? 2.05 : f === 5 ? 1.35 : 1.8, arch: f === 1 || f === 5 ? 0.32 : 0, head: { kind: f === 1 ? 'key' : 'flat', h: 0.24, out: 0.05 }, sill: { out: 0.1, h: 0.12, brackets: f === 2 }, win: p && !p.side ? { kind: 'sash', nx: 2, ny: 2 } : ONE, also: p && !p.side && f === 2 ? flowers(M, 'boxes', 'winbox2') : null });
      bay(M, F, P, w, { belts: [[0, F.y(1) - 0.2, (y) => course(M, y, 0.2, 0.08)], [1, F.y(2) - 0.15, (y) => course(M, y, 0.2, 0.08)], [2, F.y(3) - 0.12, (y) => course(M, y, 0.16, 0.06)]], cornice: (pts, end, y) => M.use(S.LOOK, C.TRIM).runAlong(M.lod ? plain(y - 0.5, 0.54, 0.34) : classic(y - 0.55, 0.6, 0.36), pts, end) });
      M.piece([0, 0], [2.35, 0], 0); doorway(M, F, 2.35, (f) => w(f)); M.back();
      M.piece([6.15, 0], [F.W, 0], 7); column(M, F, F.W - 6.15, () => null); M.back();
      belt(M, F, F.y(2) - 0.15, 1, (y) => course(M, y, 0.2, 0.07), [[2.35, 6.15]]);
      area(M, 2.3, 6.2, 1.7, { name: 'curl' });
    },
  },

  /** All of brownstone, the bow shallow and wide, with a carved band at every floor. */
  south3: {
    W: 7.2, up: 1.34, g: 3.65, f: 3.15, n: 6, min: 5, base: 6, door: [6.05, 'high'], out: 0.95,
    make(M, F) {
      const P = bayPlan(M, 'bow', 0.2, 4.85, 0.85, { k: 3, w: 1.05 });
      const w = (f) => (f === 0 ? cellar(M, 0.95) : { w: 1.06, v: f === 1 ? 0.5 : 0.72, h: f === 1 ? 2.25 : f === 5 ? 1.5 : 1.85, surround: M.lod < 2 ? { w: 0.13, out: 0.06, foot: false } : undefined, head: f === 1 || f === 2 ? { kind: 'hood', h: 0.22 } : undefined, sill: { out: 0.11, h: 0.14, brackets: true }, win: ONE, also: f === 3 ? flowers(M, 'boxes', 'winbox2') : null });
      const belts = [1, 2, 3, 4].map((f) => [f, F.y(f + 1) - 0.14, (y) => course(M, y, 0.18, 0.07)]);
      bay(M, F, P, w, { belts: [[0, F.y(1) - 0.16, (y) => course(M, y, 0.2, 0.09)], ...belts], cornice: (pts, end, y) => M.use(S.PAINT, C.COPPER).runAlong(M.lod ? plain(y - 0.55, 0.6, 0.42) : classic(y - 0.6, 0.66, 0.44), pts, end) });
      M.piece([4.85, 0], [F.W, 0], 6); doorway(M, F, F.W - 4.85, (f) => w(f)); M.back();
      M.piece([0, 0], [0.2, 0], 0); column(M, F, 0.2, () => null); M.back();
      for (const [f, y, p] of belts) belt(M, F, y, f, p, [[0.2, 4.85]]);
      area(M, 0.1, 4.9, 1.6, { name: 'lace' });
    },
  },
};

Object.assign(FRONTS, {
  /** North End: narrow, an iron stair down its face, a cafe at its foot. */
  north1: {
    W: 7.6, up: 0.16, g: 3.9, f: 3.1, n: 6, min: 5, base: 2, door: null, out: 1.3, glow: [[3.2, 5.0]],
    make(M, F) {
      const w = (i) => (f) => (f < 2 ? 'skip' : { w: 0.95, v: 0.7, h: f === 5 ? 1.55 : 1.75, head: { kind: f === 2 ? 'hood' : 'key', h: 0.22, out: 0.05 }, sill: { out: 0.09, h: 0.1 }, win: TWO, also: (h0, v0, h1) => { if (i === 0 && f % 2) cooler(M, h0 + 0.2, v0); if (i === 3) flowers(M)(h0, v0, h1); } });
      for (let i = 0; i < 4; i++) { M.piece([i * 1.9, 0], [i * 1.9 + 1.9, 0], i * 1.9); column(M, F, 1.9, w(i), { from: 2 }); M.back(); }
      M.floor = 1; M.use(S.LOOK, C.BASE);
      plinth(M, 0, F.W, F.up);
      M.face(5.7, F.up, 5.9, F.y(2), 0); M.face(7.4, F.up, F.W, F.y(2), 0);
      shop(M, 0, 5.7, F.y(2) - 0.05, { door: 'r', awning: 1.2, lamps: false, sign: true });
      M.use(S.LOOK, C.BASE); hallDoor(M, 5.9, 7.4, F.y(2) - 0.05, F.up);
      for (let f = 2; f < F.n; f++) { M.floor = f; fireEscape(M, 1.95, 5.65, F.y(f) + 0.3, F.f, 1.1, f % 2 ? 1 : -1, f === F.n - 1); }
      belt(M, F, F.y(2) - 0.1, 1, (y) => plain(y, 0.24, 0.14), []);
      for (let f = 1; f < F.n; f++) { M.floor = f; downpipe(M, F.W - 0.12, F.y(f), F.y(f + 1)); }
    },
  },

  /** Arched windows in moulded brick, one room wide, a bakery below. */
  north2: {
    W: 6.1, up: 0.16, g: 3.8, f: 3.05, n: 6, min: 5, base: 1, door: null, out: 1.2, glow: [[3.9, 3.9]],
    make(M, F) {
      const w = (i) => (f) => (f < 2 ? 'skip' : { w: 1.0, v: 0.65, h: f === 5 ? 1.4 : 1.6, arch: 0.42, head: { kind: 'key', h: 0.26, out: 0.05 }, sill: { out: 0.1, h: 0.12, brackets: true }, win: TWO, also: (h0, v0, h1) => { if (i === 2 && f === 3) cooler(M, h0 + 0.2, v0); if (i < 2 && f === 2) flowers(M, 'boxes', 'winbox2')(h0, v0, h1); } });
      const L = F.W / 3;
      for (let i = 0; i < 3; i++) { M.piece([i * L, 0], [i * L + L, 0], i * L); column(M, F, L, w(i), { from: 2 }); M.back(); }
      M.floor = 1; plinth(M, 0, F.W, F.up);
      M.use(S.LOOK, C.BASE).face(0, F.up, 0.2, F.y(2), 0); M.face(1.75, F.up, 1.95, F.y(2), 0);
      hallDoor(M, 0.2, 1.75, F.y(2), F.up); shop(M, 1.95, F.W, F.y(2), { door: 'c', awning: 1.1, sign: true, slot: C.ACCENT, board: C.DOOR });
      for (let f = 2; f < F.n; f++) belt(M, F, F.y(f) - 0.02 + 0.5, f, (y) => course(M, y, 0.13, 0.05), []);
      // Iron stars: the ends of the rods that keep the front from leaning out.
      if (M.lod < 2) for (const f of [3, 4]) for (const s of [L, 2 * L]) star(M, s, F.y(f) + 0.1, 0.17, f);
    },
  },

  /** Two stacks of bay windows clad in pressed metal, a shop under each. */
  north3: {
    W: 9.4, up: 0.16, g: 4.0, f: 3.1, n: 6, min: 5, base: 1, door: null, out: 1.25, glow: [[2.0, 3.8], [7.4, 3.8]],
    make(M, F) {
      const w = (f) => (f < 2 ? 'skip' : { w: 0.95, v: 0.7, h: f === 5 ? 1.5 : 1.8, head: { kind: 'flat', h: 0.26, out: 0.05 }, sill: { out: 0.09, h: 0.1 }, win: ONE });
      const G = { ...F, skin: () => [S.PAINT, C.COPPER] };
      for (const s of [0.35, 5.95]) {
        M.piece([s, 0], [s + 3.1, 0], s); column(M, F, 3.1, (f) => (f < 2 ? 'skip' : null), { from: 2 }); M.back();
        bay(M, G, bayPlan(M, 'three', s, s + 3.1, 0.85, { w: 1.2 }), (f, p) => ({ w: p.w + 0.12, v: 0.8, h: 1.9, deep: 0.07, sill: { out: 0.05, h: 0.06 }, trim: S.PAINT, trimSlot: C.COPPER, win: { ...ONE, fw: 0.05 } }), {
          from: 2, to: F.n, lid: S.METAL,
          belts: [2, 3, 4, 5].map((f) => [f, F.y(f) + 0.02, (y) => course(M, y, 0.2, 0.09), S.PAINT, C.COPPER]), cornice: (pts, end, y) => M.use(S.PAINT, C.COPPER).runAlong(plain(y - 0.4, 0.44, 0.3), pts, end),
        });
      }
      for (const [a, b] of [[0, 0.35], [3.45, 5.95], [9.05, 9.4]]) { M.piece([a, 0], [b, 0], a); column(M, F, b - a, b - a > 1 ? w : (f) => (f < 2 ? 'skip' : null), { from: 2 }); M.back(); }
      M.floor = 1; plinth(M, 0, F.W, F.up);
      M.use(S.LOOK, C.BASE).face(3.95, F.up, 4.0, F.y(2), 0); M.face(5.4, F.up, 5.45, F.y(2), 0);
      shop(M, 0, 3.95, F.y(2), { door: 'r', lamps: true, sign: true }); shop(M, 5.45, F.W, F.y(2), { door: 'l', lamps: true, board: C.DOOR, slot: C.ACCENT, sign: true });
      M.use(S.LOOK, C.BASE); hallDoor(M, 4.0, 5.4, F.y(2), F.up);
    },
  },

  /** A brownstone that took in shops: one half a flight down, one up the steps behind a great bay of glass. */
  new1: {
    W: 7.6, up: 1.34, g: 3.8, f: 3.25, n: 6, min: 5, base: 2, door: [6.15, 'high'], out: 1.25, glow: [[2.5, 4.4]],
    make(M, F) {
      const w = (f) => (f < 2 ? 'skip' : { w: f === 2 ? 1.5 : 1.15, v: f === 2 ? 0.5 : 0.7, h: f === 2 ? 2.2 : f === 5 ? 1.5 : 1.9, arch: f === 5 ? 0.3 : 0, head: { kind: f === 2 ? 'hood' : 'key', h: 0.24, out: 0.05 }, sill: { out: 0.1, h: 0.12, brackets: true }, win: f === 2 ? { kind: 'casement', nx: 2, ny: 2 } : TWO, also: f === 3 ? flowers(M) : null });
      for (const [a, b] of [[0, 2.4], [2.4, 4.8]]) { M.piece([a, 0], [b, 0], a); column(M, F, 2.4, w, { from: 2 }); M.back(); }
      M.piece([4.8, 0], [F.W, 0], 4.8); doorway(M, F, 2.8, w); M.back();
      M.floor = 1; M.use(S.LOOK, C.BASE).face(0, 0, 0.3, F.y(2), 0); M.face(4.6, 0, 4.8, F.y(2), 0);
      if (M.lod === 2) M.face(0.3, 0, 4.6, F.y(2), 0, 0.5);
      showcase(M, 0.3, 4.6, F.up, F.y(2), 1.15);
      // The lower shop: you see its ceiling lamps and the heads of its customers.
      M.room = [0.3, -1.2, 4.3, 2.5]; M.die = 77;
      const o = 0.45;
      M.use(S.PAINT, C.ACCENT); M.face(0.3, 0, 4.6, 0.2, o, 0.6);
      M.glass(0.36, 0.2, 3.1, F.up - 0.22, o - 0.02, null, bars(3, 1, 0, 1), true, C.ACCENT);
      M.glass(3.35, 0.02, 4.4, F.up - 0.22, M.lod === 2 ? o - 0.02 : o - 0.3, null, bars(1, 1, 0, 1), true, C.ACCENT);
      if (M.lod < 2) { M.use(S.PAINT, C.ACCENT); M.box(3.1, 0, o - 0.3, 3.35, F.up - 0.2, o, 'FLR', 0.7); M.box(4.4, 0, o - 0.3, 4.6, F.up - 0.2, o, 'FL', 0.7); M.box(0.3, 0.16, o - 0.02, 3.12, 0.22, o + 0.05, 'FT'); M.quad([0.3, 0, 0], [0.3, 0, o], [0.3, F.up, o], [0.3, F.up, 0], 2, 0.6); M.quad([4.6, 0, o], [4.6, 0, 0], [4.6, F.up, 0], [4.6, F.up, o], 2, 0.6); }
      belt(M, F, F.y(2) - 0.16, 1, (y) => plain(y, 0.3, 0.16), []); belt(M, F, F.y(3) - 0.12, 2, (y) => course(M, y, 0.18, 0.07), []);
      hangingSign(M, 4.7, F.y(2) - 0.95, 0.95);
    },
  },

  /** The same street, in brick: glass on two floors in a frame of painted iron. */
  new2: {
    W: 7.1, up: 0.5, g: 3.7, f: 3.2, n: 6, min: 5, base: 1, door: [1.3, 'low'], out: 1.2, glow: [[4.8, 4.0]],
    make(M, F) {
      const w = (f) => (f < 2 ? 'skip' : { w: 1.05, v: 0.7, h: f === 5 ? 1.5 : 1.85, arch: f === 4 ? 0.36 : 0, head: { kind: 'key', h: 0.24, out: 0.05 }, sill: { out: 0.1, h: 0.12 }, win: TWO, also: f === 3 ? flowers(M, 'boxes', 'winbox2') : null });
      M.piece([0, 0], [2.6, 0], 0); doorway(M, F, 2.6, w); M.back();
      const a = 2.6;
      for (const [p, q] of [[a, a + 2.25], [a + 2.25, F.W]]) { M.piece([p, 0], [q, 0], p); column(M, F, q - p, (f) => (f === 2 ? null : w(f)), { from: 2 }); M.back(); }
      M.floor = 1; M.use(S.LOOK, C.BASE); M.face(a, 0, F.W, F.y(2), 0, 0.5);
      showcase(M, a + 0.1, F.W - 0.15, 0.5, F.y(2), 0.8, { ground: true });
      M.floor = 1; const G = { ...F, skin: () => [S.PAINT, C.ACCENT] };
      bay(M, G, bayPlan(M, 'three', a + 0.35, F.W - 0.4, 0.8, { w: 2.0 }), (f, p) => ({ w: p.side ? 0.7 : p.w, v: 0.55, h: 2.05, deep: 0.06, sill: { out: 0.05, h: 0.06 }, trim: S.PAINT, trimSlot: C.ACCENT, win: { kind: 'fixed', nx: p.side ? 1 : 3, ny: 2, shop: true } }), { from: 2, to: 3, foot: false, rise: 0.5, lid: S.METAL, cornice: (pts, end, y) => M.use(S.PAINT, C.ACCENT).runAlong(plain(y - 0.3, 0.34, 0.24), pts, end) });
      hangingSign(M, 2.65, F.y(2) - 0.55, 0.9);
      belt(M, F, F.y(4) - 0.1, 3, (y) => course(M, y, 0.18, 0.06), []); quoins(M, F, 2);
    },
  },

  /** Three flats one on top of the other, each with its own porch: porches left, a bay right. */
  deck1: {
    W: 7.4, up: 0.8, g: 2.95, f: 2.95, n: 4, min: 4, cut: 2, fixed: 1, base: 1, door: null, out: 2.9, wood: true,
    make(M, F) { decker(M, F, { porch: [0.15, 4.35], bay: [4.55, 7.25], posts: [0, 0.5, 1], door: 0.95 }); },
  },
  /** Porches right across, on turned columns. */
  deck2: {
    W: 7.6, up: 0.8, g: 3.0, f: 2.95, n: 4, min: 4, cut: 2, fixed: 1, base: 1, door: null, out: 2.9, wood: true,
    make(M, F) { decker(M, F, { porch: [0.1, 7.5], bay: null, posts: [0, 0.33, 0.67, 1], door: 6.3, round: true }); },
  },
  /** Shingled, the porches in the middle under a little gable. */
  deck3: {
    W: 7.2, up: 0.8, g: 2.95, f: 2.9, n: 4, min: 4, cut: 2, fixed: 1, base: 1, door: null, out: 2.9, wood: true,
    make(M, F) { decker(M, F, { porch: [3.0, 7.0], bay: [0.15, 2.85], posts: [0, 1], door: 6.2, gable: true, round: true }); },
  },

  /** What goes up now where something burned down: brick panels, tall glass, a zinc top. */
  infill: {
    W: 9.0, up: 0.16, g: 4.2, f: 3.15, n: 6, min: 5, base: 2, door: null, out: 0.5, flat: true, glow: [[5.6, 6.0]],
    make(M, F) {
      const sk = F.skin; F.skin = (f) => (f === F.n - 1 ? [S.METAL, C.ZINC] : sk(f));
      const w = (i) => (f) => (f < 2 ? 'skip' : { w: f === F.n - 1 ? 1.9 : (i + f) % 2 ? 1.35 : 2.05, shift: f === F.n - 1 ? 0 : (i + f) % 2 ? 0.45 : 0, v: 0.12, h: 2.55, deep: 0.28, sill: { out: 0.02, h: 0.05, over: 0 }, trim: S.PAINT, trimSlot: C.FRAME, win: { kind: 'fixed', nx: (i + f) % 2 ? 1 : 2, ny: 1, fw: 0.06 }, also: (h0, v0, h1) => { if (M.lod < 2 && f < F.n - 1) railing(M, h0 - 0.04, h1 + 0.04, v0 + 0.02, 1.0, 0.06, { ends: false, slot: C.FRAME }); } });
      for (let i = 0; i < 3; i++) { M.piece([i * 3, 0], [i * 3 + 3, 0], i * 3); column(M, F, 3, w(i), { from: 2 }); M.back(); }
      M.floor = 1; plinth(M, 0, F.W, F.up);
      M.use(S.LOOK, C.BASE).face(0, F.up, 0.25, F.y(2), 0); M.face(1.95, F.up, 2.2, F.y(2), 0);
      hallDoor(M, 0.25, 1.95, F.y(2), F.up, { kind: 'shopdoor', slot: C.FRAME });
      shop(M, 2.2, F.W, F.y(2), { door: 'c', slot: C.FRAME, board: C.FRAME, pier: 0.16, top: 3.2 });
      for (let f = 2; f < F.n; f++) { M.floor = f; if (M.lod < 2) M.use(S.CONCRETE, C.STONE).box(0, F.y(f) - 0.12, 0, F.W, F.y(f) + 0.08, 0.03, 'FTB'); }
    },
  },
});

/** The stone at the foot of a house that stands level with the street. */
function plinth(M, s0, s1, h) { M.use(S.ASHLAR, C.STONE); if (M.lod < 2) M.box(s0, 0, 0, s1, h, 0.05, 'FT'); else M.face(s0, 0, s1, h, 0.02); }

/** An iron star. */
export function star(M, s, y, r, f) {
  const was = [M.mat, M.slot, M.floor];
  M.floor = f; M.use(S.PAINT, C.IRON);
  if (M.lod) { M.quad([s, y - r, 0.03], [s + r, y, 0.03], [s, y + r, 0.03], [s - r, y, 0.03], 0, 0.9); } else {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2, p = (q, k) => [s + Math.sin(q) * r * k, y + Math.cos(q) * r * k, 0.015];
      const t = p(a, 1.15), l = p(a - Math.PI / 5, 0.45), e = p(a + Math.PI / 5, 0.45), c = [s, y, 0.06];
      M.quad(c, l, t, t, 0, 0.95); M.quad(c, t, e, e, 0, 0.8);
    }
  }
  rust(M, s, y - r * 0.6, 0.26, 1.0);
  M.mat = was[0]; M.slot = was[1]; M.floor = was[2];
}

/** A plain door to the flats upstairs, between shops, two lamps over it. */
function hallDoor(M, s0, s1, g, up, { kind = 'four', slot = C.DOOR } = {}) {
  const w = 1.02, m = (s0 + s1) / 2, h0 = m - w / 2, h1 = m + w / 2, H = 2.2, fan = 0.42, deep = 0.45, v1 = up + H + fan;
  const was = [M.mat, M.slot];
  if (M.lod === 2) { M.face(s0, 0, s1, g, 0); M.bit(kind, h0, up, h1, up + H, 0.03, { slot, ao: 0.7 }); M.mat = was[0]; M.slot = was[1]; return; }
  M.hole(s0, up, s1, g, h0, up, h1, v1); M.reveal(h0, up, h1, v1, -deep, 0, { bottom: false, deep: 0.4 });
  M.bit(kind, h0, up, h1, up + H, -deep + 0.02, { slot, ao: 0.8 });
  M.room = [h0 - 1, up, 3, 3.2]; M.glass(h0, up + H, h1, v1, -deep + 0.02, null, bars(1, 1, 0, 1));
  M.use(S.ASHLAR, C.STONE).top(h0, -deep, h1, 0, up + 0.01, 0.6);
  M.use(S.LOOK, C.TRIM); surround(M, h0, up, h1, v1, { w: 0.16, out: 0.06 });
  if (M.lod === 0) { M.use(S.PAINT, slot).box(h0, up + H - 0.03, -deep, h1, up + H + 0.04, -deep + 0.06, 'FTB', 0.7); M.bit('bells', h1 + 0.02, 1.35, h1 + 0.14, 1.68, 0.065, {}); gooseneck(M, m, v1 + 0.24, 0.42); }
  M.mat = was[0]; M.slot = was[1];
}

/**
 * A shop: piers, a board over it, panels under the glass, a door set back between two
 * slanted panes. What it sells is drawn by the glass (buildingSkin.js, WARES).
 */
export function shop(M, s0, s1, g, o = {}) {
  const near = M.lod === 0;
  const slot = o.slot ?? C.DOOR;
  const was = [M.mat, M.slot], life = M.life;
  M.life = o.life ?? 0;
  const top = o.top ?? Math.min(3.0, g - 0.95);
  const sb = top + 0.06, st = Math.min(sb + 0.52, g - 0.2);
  M.face(s0, st + 0.1, s1, g, 0, [[0.7], [0.7], [1], [1]]);
  const e = o.pier ?? 0.22;
  const wood = () => M.use(S.PAINT, slot);
  wood();
  for (const s of [s0 + 0.02, s1 - e - 0.02]) {
    M.box(s, 0, 0, s + e, sb, 0.09, 'FLR', 0.95);
    if (near) { M.box(s - 0.02, 0, 0, s + e + 0.02, 0.32, 0.13, 'FLRT'); M.box(s - 0.015, sb - 0.16, 0, s + e + 0.015, sb, 0.13, 'FLRB'); M.box(s + 0.05, 0.5, 0.09, s + e - 0.05, sb - 0.34, 0.075, 'F', 0.75); M.run([[sb, 0], [sb, 0.14], [sb + 0.2, 0.18], [st - 0.06, 0.28], [st, 0.28], [st, 0]], s, s + e, 'c', 'c'); }
  }
  // The board: painted, with a gilt line round it and the sign of the trade in the middle.
  M.use(S.PAINT, o.board ?? C.ACCENT);
  const b0 = s0 + e + 0.05, b1 = s1 - e - 0.05;
  M.quad([b0, sb, 0.10], [b1, sb, 0.10], [b1, st, 0.15], [b0, st, 0.15], 0, [[0.9], [0.9], [0.62], [0.62]]);
  if (M.lod < 2) {
    M.under(b0, -0.2, b1, 0.10, sb, 0.35);
    M.use(S.GILT, C.WHITE);
    const q = (y) => 0.108 + 0.05 * (y - sb) / (st - sb), y0 = sb + 0.07, y1 = st - 0.09, c0 = b0 + 0.1, c1 = b1 - 0.1;
    for (const [a, b, c, d] of [[c0, y0, c1, y0 + 0.018], [c0, y1 - 0.018, c1, y1], [c0, y0, c0 + 0.018, y1], [c1 - 0.018, y0, c1, y1]]) M.quad([a, b, q(b)], [c, b, q(b)], [c, d, q(d)], [a, d, q(d)], 0, 0.9);
  }
  wood();
  if (near) { M.box(b0, sb, 0.1, b1, sb + 0.045, 0.135, 'FTB'); }
  M.run(near ? [[st, 0], [st, 0.18], [st + 0.04, 0.25], [st + 0.07, 0.30], [st + 0.11, 0.30], [st + 0.15, 0]] : [[st, 0], [st + 0.05, 0.30], [st + 0.11, 0.30], [st + 0.15, 0]], s0, s1, 'c', 'c');
  const a0 = s0 + e + 0.03, a1 = s1 - e - 0.03, L = a1 - a0;
  if (M.lod < 2) { wood(); M.quad([a0, 0, 0.01], [a0, 0, -0.14], [a0, sb, -0.14], [a0, sb, 0.01], 2, 0.6); M.quad([a1, 0, -0.14], [a1, 0, 0.01], [a1, sb, 0.01], [a1, sb, -0.14], 2, 0.6); }
  const dw = o.door === 'none' ? 0 : Math.min(1.45, L * 0.42);
  const d0 = o.door === 'l' ? a0 : o.door === 'r' ? a1 - dw : a0 + (L - dw) / 2, d1 = d0 + dw;
  const gl = -0.12, rs = o.riser ?? 0.55;
  M.room = [s0, 0, s1 - s0, top + 0.3];
  M.die = (M.die * 7 + Math.round(s0 * 10) + 3) & 255;
  const code = bars(Math.max(1, Math.round(L / 2.2)), 0, 0, 1);
  const pane = (p0, p1) => {
    if (p1 - p0 < 0.15) return;
    wood();
    M.face(p0, 0, p1, rs, gl + 0.07, [[0.7], [0.7], [0.9], [0.9]]);
    if (M.lod < 2) { M.left(p0, 0, rs, gl, gl + 0.07, 0.8); M.right(p1, 0, rs, gl, gl + 0.07, 0.8); }
    if (near) {
      M.warm = WARM.lamp(0.8); M.top(p0, gl, p1, 0.06, rs, 0.95, lids(0.03)); M.box(p0, rs - 0.06, gl, p1, rs, 0.06, 'FB', 1, 0.03); M.warm = null;
      const k = Math.max(1, Math.round((p1 - p0) / 0.8));
      for (let i = 0; i < k; i++) { const q0 = p0 + ((p1 - p0) * i) / k + 0.07, q1 = p0 + ((p1 - p0) * (i + 1)) / k - 0.07; M.box(q0, 0.12, gl + 0.07, q1, rs - 0.13, gl + 0.095, 'FLRT'); }
      for (const s of [p0, p1 - 0.06]) M.box(s, rs, gl, s + 0.06, top, gl + 0.08, 'FLR');
      M.box(p0, top - 0.07, gl, p1, top, gl + 0.08, 'FB');
      const y = top - 0.5;
      M.box(p0, y, gl, p1, y + 0.05, gl + 0.06, 'FTB');
      const m = Math.round((p1 - p0) / 1.3);
      for (let i = 1; i < m; i++) { const s = p0 + ((p1 - p0) * i) / m; M.box(s - 0.025, rs, gl, s + 0.025, top, gl + 0.06, 'FLR'); }
    }
    M.glass(p0, rs, p1, top, M.lod === 2 ? gl + 0.16 : gl, [p0, rs, p1, top], near ? 0 : code, true, slot);
  };
  if (!dw || M.lod === 2) pane(a0, a1);
  else {
    pane(a0, d0); pane(d1, a1);
    const back = -0.95, sl = 0.16;
    for (const k of [0, 1]) {
      const p = k ? [d1, gl] : [d0, gl], q = k ? [d1 - sl, back] : [d0 + sl, back];
      wood();
      const [A, B] = k ? [q, p] : [p, q];
      M.quad([A[0], 0, A[1]], [B[0], 0, B[1]], [B[0], rs, B[1]], [A[0], rs, A[1]], 0, 0.5);
      const keep = [M.mat, M.slot];
      M.use(S.SHOP, slot);
      const pl = [0.02, rs / 10, 0.09, (top - rs) / 10];
      M.quad([A[0], rs, A[1]], [B[0], rs, B[1]], [B[0], top, B[1]], [A[0], top, A[1]], [[0, 0], [1, 0], [1, 1], [0, 1]], [pl, pl, pl, pl], [40, 33, M.die, bars(1, 0, 0, 1)]);
      M.use(keep[0], keep[1]);
    }
    const x0 = d0 + sl, x1 = d1 - sl;
    M.bit('shopdoor', x0, 0.16, x1, 2.4, back + 0.03, { slot, ao: 0.75 });
    M.glass(x0, 2.45, x1, top, back + 0.02, null, 0, true);
    if (near) { wood(); M.box(x0, 2.38, back, x1, 2.47, back + 0.08, 'FTB', 0.55); M.use(S.LAMP, C.WHITE).quad([d0 + dw * 0.4, top - 0.01, -0.5], [d0 + dw * 0.6, top - 0.01, -0.5], [d0 + dw * 0.6, top - 0.01, -0.3], [d0 + dw * 0.4, top - 0.01, -0.3], 1, [1, 0, 0, 1]); }
    M.use(S.CONCRETE, C.WHITE).under(d0, back, d1, 0.0, top, 0.4);
    M.use(S.LOOK, C.BASE).top(d0, back, d1, gl + 0.1, 0.16, 0.5); M.face(d0, 0, d1, 0.16, gl + 0.1, 0.6);
  }
  if (o.lamps && M.lod < 2) { const n = Math.max(2, Math.round((s1 - s0) / 1.7)); for (let i = 0; i < n; i++) gooseneck(M, s0 + ((s1 - s0) * (i + 0.5)) / n, st + 0.16); }
  if (o.awning) M.as('awning', () => awning(M, b0, b1, sb + 0.02, o.awning));
  if (o.sign) hangingSign(M, o.door === 'r' ? s0 + 0.14 : s1 - 0.14, st + 0.75, 0.85);
  M.life = life;
  M.mat = was[0]; M.slot = was[1];
}

/** A board on an iron arm, square to the wall, with the picture of what is sold here. */
function hangingSign(M, s, y, out) {
  const was = [M.mat, M.slot];
  M.as('sign', () => {
    const a = 0.72, o0 = out - a + 0.12, o1 = out + 0.12, y0 = y - a;
    M.use(S.SIGN, C.ACCENT);
    const uv = M.cut('sign');
    M.quad([s - 0.03, y0, o0], [s - 0.03, y0, o1], [s - 0.03, y, o1], [s - 0.03, y, o0], uv, 1);
    M.quad([s + 0.03, y0, o1], [s + 0.03, y0, o0], [s + 0.03, y, o0], [s + 0.03, y, o1], uv, 1);
    if (M.lod < 2) {
      M.use(S.PAINT, C.BLACK); M.box(s - 0.03, y0, o0, s + 0.03, y, o1, 'FTBK', 0.8);
      M.box(s - 0.018, y + 0.1, 0, s + 0.018, y + 0.14, out + 0.18, 'FLRTB');
      if (!M.lod) { M.tube([[s, y - 0.45, 0.02], [s, y - 0.05, out * 0.25], [s, y + 0.1, out * 0.62]], 0.014, 4); for (const o of [o0 + 0.1, o1 - 0.1]) M.box(s - 0.008, y, o - 0.008, s + 0.008, y + 0.1, o + 0.008, 'FLRK'); M.lathe(s, out + 0.2, [[y + 0.07, 0.01], [y + 0.12, 0.04], [y + 0.17, 0.01]], 6); }
    }
  });
  M.mat = was[0]; M.slot = was[1];
}

/** A bay of glass to show hats in: a shallow glass room hung on the front, its floor at `y`. */
function showcase(M, s0, s1, y, y1, P, { ground: low = false } = {}) {
  const slot = C.ACCENT, e = P * 0.8, was = [M.mat, M.slot];
  const pts = [[s0, 0], [s0 + e, P], [s1 - e, P], [s1, 0]], top = y1 - 0.62, foot = y + (low ? 0.1 : 0.28);
  M.room = [0, y - 0.1, s1 - s0, 3.2]; M.die = Math.round(s0 * 40 + 31) & 255;
  let along = s0;
  for (let i = 0; i < 3; i++) {
    const L = M.piece(pts[i], pts[i + 1], along);
    M.room = [-(along - s0) - 0.3, y - 0.1, s1 - s0 + 1.2, 3.2];
    M.use(S.PAINT, slot);
    M.face(0, low ? 0 : y - 0.12, L, foot, 0, 0.9);
    M.glass(0.05, foot, L - 0.05, top, -0.03, [0.05, foot, L - 0.05, top], M.lod ? bars(i === 1 ? 3 : 1, 0, 0, 1) : 0, true, slot);
    if (M.lod < 2) {
      M.use(S.PAINT, slot);
      for (const s of [0, L - 0.07]) M.box(s, foot, -0.03, s + 0.07, top, 0.03, 'FLR', 0.9);
      if (!M.lod) { M.box(0, top - 0.5, -0.03, L, top - 0.455, 0.02, 'FTB'); if (i === 1) for (const q of [1 / 3, 2 / 3]) M.box(L * q - 0.025, foot, -0.03, L * q + 0.025, top, 0.02, 'FLR'); M.box(0.12, (low ? 0.02 : y - 0.06), 0, L - 0.12, foot - 0.06, 0.02, 'FLRT'); }
    }
    M.back();
    along += L;
  }
  const end = { l: -1, r: -1 };
  M.use(S.PAINT, slot);
  M.runAlong(M.lod ? [[top, 0], [top, 0.05], [y1 - 0.18, 0.08], [y1 - 0.12, 0.2], [y1 - 0.02, 0.2], [y1, 0]] : [[top, 0], [top, 0.05], [top + 0.3, 0.06], [y1 - 0.2, 0.08], [y1 - 0.14, 0.16], [y1 - 0.08, 0.2], [y1 - 0.01, 0.2], [y1 + 0.02, 0]], pts, end);
  M.runAlong([[foot - 0.05, 0], [foot - 0.05, 0.05], [foot + 0.02, 0.05], [foot + 0.03, 0]], pts, end);
  if (M.lod < 2) { M.use(S.GILT, C.WHITE); const L = s1 - s0 - 2 * e; M.face(s0 + e + 0.1, top + 0.07, s0 + e + L - 0.1, top + 0.085, P + 0.058); M.face(s0 + e + 0.1, top + 0.29, s0 + e + L - 0.1, top + 0.305, P + 0.066); }
  M.use(S.METAL, C.COPPER);
  const c = (s0 + s1) / 2, q = (p) => [c + (p[0] - c) * 1.05, y1, p[1] * 1.15];
  for (let i = 0; i < 3; i++) M.quad(q(pts[i]), q(pts[i + 1]), [c + (pts[i + 1][0] - c) * 0.9, y1 + 0.25, 0], [c + (pts[i][0] - c) * 0.9, y1 + 0.25, 0], 1, 0.95);
  if (!low && M.lod < 2) { M.use(S.PAINT, slot); for (let i = 0; i < 3; i++) M.quad([c + (pts[i][0] - c) * 0.9, y - 0.3, pts[i][1] * 0.45], [c + (pts[i + 1][0] - c) * 0.9, y - 0.3, pts[i + 1][1] * 0.45], [pts[i + 1][0], y - 0.12, pts[i + 1][1]], [pts[i][0], y - 0.12, pts[i][1]], 0, 0.4); }
  M.mat = was[0]; M.slot = was[1];
}

const SAG = 0.06;      // the snow a cloth can carry
/** Striped cloth on a frame. High enough that the eye you look through passes under it. */
export function awning(M, s0, s1, y, out = 1.05, drop = 0.42) {
  const was = [M.mat, M.slot];
  M.use(S.CLOTH, C.ACCENT);
  const near = M.lod === 0;
  const n = near ? Math.max(3, Math.round((s1 - s0) / 0.9)) : 1;
  const hi = y + drop, lo = y;
  for (let i = 0; i < n; i++) {
    const a = s0 + ((s1 - s0) * i) / n, b = s0 + ((s1 - s0) * (i + 1)) / n;
    M.quad([a, lo, out], [b, lo, out], [b, hi, 0.2], [a, hi, 0.2], [[a, 0], [b, 0], [b, 1], [a, 1]], 1, null, null, lids(SAG));
    if (near) M.quad([b, lo - 0.012, out], [a, lo - 0.012, out], [a, hi - 0.012, 0.2], [b, hi - 0.012, 0.2], [[b, 0], [a, 0], [a, 1], [b, 1]], 0.5);
  }
  if (near) {
    const k = Math.round((s1 - s0) / 0.24);
    for (let i = 0; i < k; i++) {
      const a = s0 + ((s1 - s0) * i) / k, b = s0 + ((s1 - s0) * (i + 1)) / k, m = (b - a) * 0.16;
      M.quad([a, lo - 0.14, out], [b, lo - 0.14, out], [b, lo, out], [a, lo, out], [[a, 0.2], [b, 0.2], [b, 0], [a, 0]], 0.95, null, null, lips(SAG, 0.14));
      M.quad([a + m, lo - 0.2, out], [b - m, lo - 0.2, out], [b, lo - 0.14, out], [a, lo - 0.14, out], [[a + m, 0.3], [b - m, 0.3], [b, 0.2], [a, 0.2]], 0.95);
    }
    M.use(S.PAINT, C.ZINC);
    for (const s of [s0 + 0.03, s1 - 0.03]) { M.tube([[s, lo, out - 0.02], [s, hi - 0.03, 0.2]], 0.014, 3); M.tube([[s, lo - 0.02, out - 0.03], [s, lo - 0.02, 0.1]], 0.012, 3); }
  } else M.quad([s0, lo - 0.18, out], [s1, lo - 0.18, out], [s1, lo, out], [s0, lo, out], [[s0, 0.3], [s1, 0.3], [s1, 0], [s0, 0]], 0.95, null, null, lips(SAG, 0.18));
  M.use(S.CLOTH, C.ACCENT);
  M.quad([s0, lo, 0.2], [s0, lo, out], [s0, hi, 0.2], [s0, hi, 0.2], [[0.1, 0], [0.1, 0], [0.1, 1], [0.1, 1]], 0.85);
  M.quad([s1, lo, out], [s1, lo, 0.2], [s1, hi, 0.2], [s1, hi, 0.2], [[0.1, 0], [0.1, 0], [0.1, 1], [0.1, 1]], 0.85);
  M.mat = was[0]; M.slot = was[1];
}

/** A wooden house of three flats. What is white on it is TRIM, in paint. */
function decker(M, F, { porch: [a, b], bay: by, posts, door, round = false, gable = false }) {
  const D = 1.85, near = M.lod === 0;
  const white = () => M.use(S.PAINT, C.TRIM);
  const cased = { trim: S.PAINT, trimSlot: C.TRIM, sill: { out: 0.06, h: 0.06 }, surround: M.lod < 2 ? { w: 0.1, out: 0.03, foot: false } : undefined, deep: 0.06, win: TWO };
  const win = (w) => (f) => (f === 0 ? null : { w, v: 0.68, h: 1.6, ...cased });
  // The wall behind the porch: a door to each flat and a window beside it.
  const L = b - a, dx = door - a;
  const cells = dx < L / 2 ? [[0, dx + 0.75, 1], [dx + 0.75, L, 0]] : [[0, dx - 0.75, 0], [dx - 0.75, L, 1]];
  for (const [p, q, isDoor] of cells) {
    M.piece([a + p, 0], [a + q, 0], a + p);
    const W = q - p;
    if (!isDoor && W > 3.4) { M.piece([0, 0], [W / 2, 0], 0); column(M, F, W / 2, win(0.95)); M.back(); M.piece([W / 2, 0], [W, 0], W / 2); column(M, F, W / 2, win(0.95)); M.back(); } else if (!isDoor) column(M, F, W, win(Math.min(1.15, W - 0.8)));
    else {
      column(M, F, W, () => null);
      for (let f = 1; f < F.n; f++) {
        const m = dx - p, y = F.y(f) + 0.06;
        M.floor = f; M.bit('four', m - 0.46, y, m + 0.46, y + 2.1, 0.03, { slot: C.DOOR, ao: 0.75 });
        white(); if (M.lod < 2) surround(M, m - 0.46, y, m + 0.46, y + 2.1, { w: 0.1, out: 0.05, foot: false });
        if (near) { M.use(S.LAMP, C.WHITE).lathe(m, 0.16, [[y + 2.38, 0.02], [y + 2.42, 0.08], [y + 2.5, 0.07]], 6, [1, 0, 0, 1]); M.use(S.PAINT, C.BLACK).box(m - 0.01, y + 2.5, 0, m + 0.01, y + 2.52, 0.17, 'FLRTB'); }
      }
    }
    M.back();
  }
  for (const [p, q] of [[0, by ? Math.min(a, by[0]) : a], [by ? Math.max(b, by[1]) : b, F.W], ...(by ? [[Math.min(b, by[1]), Math.max(a, by[0])]] : [])]) if (q - p > 0.02) { M.piece([p, 0], [q, 0], p); column(M, F, q - p, () => null); M.back(); }
  if (by) bay(M, F, bayPlan(M, 'three', by[0], by[1], 0.72, { w: 0.95 }), (f, p) => (f === 0 ? null : { w: p.side ? 0.66 : p.w, v: 0.68, h: 1.6, ...cased, surround: p.side ? undefined : cased.surround }), { lid: null, belts: [1, 2, 3].map((f) => [f, F.y(f) - 0.14, (y) => band(y, 0.22, 0.05), S.PAINT, C.TRIM]) });
  // Corner boards, and a band of white at every floor.
  for (let f = 1; f < F.n; f++) { M.floor = f; white(); if (M.lod < 2) for (const s of [0, F.W - 0.14]) M.box(s, F.y(f), 0, s + 0.14, F.y(f + 1), 0.04, 'FLR'); belt(M, F, F.y(f) - 0.14, f, (y) => band(y, 0.2, 0.035), by ? [[by[0], by[1]]] : [], { mat: S.PAINT, slot: C.TRIM }); }
  // The porches.
  const r = 0.115;
  for (let f = 1; f < F.n; f++) {
    const y = F.y(f), y1 = F.y(f + 1);
    M.floor = f;
    white();
    M.box(a, y - 0.24, 0, b, y - 0.02, D, M.lod === 2 ? 'F' : 'FLR', 0.95); M.under(a, 0, b, D, y - 0.22, 0.4);
    M.use(S.PAINT, C.ZINC).top(a - 0.04, 0, b + 0.04, D + 0.04, y, 0.75);
    white();
    for (const k of posts) {
      const s = a + r + (L - 2 * r) * k;
      if (M.lod === 2) M.face(s - r, y, s + r, y1, D - 0.02); else if (round && near) { M.box(s - r - 0.03, y, D - r * 2 - 0.05, s + r + 0.03, y + 0.16, D + 0.01, 'FLRTK'); M.lathe(s, D - r - 0.02, [[y + 0.16, r], [y + 1.0, r * 1.02], [y1 - 0.55, r * 0.82], [y1 - 0.48, r * 1.05], [y1 - 0.42, r * 1.15]], 9); M.box(s - r - 0.03, y1 - 0.42, D - r * 2 - 0.05, s + r + 0.03, y1 - 0.34, D + 0.01, 'FLRBK'); } else M.box(s - r, y, D - r * 2, s + r, y1 - 0.34, D, near ? 'FLRK' : 'FLR');
      if (near && !round) { M.box(s - r - 0.03, y + 1.02, D - r * 2 - 0.03, s + r + 0.03, y + 1.08, D + 0.03, 'FLRTB'); M.box(s - r - 0.03, y1 - 0.44, D - r * 2 - 0.03, s + r + 0.03, y1 - 0.34, D + 0.03, 'FLRB'); }
    }
    M.box(a, y1 - 0.34, D - 0.2, b, y1 - 0.22, D, M.lod === 2 ? 'F' : 'FLRBK', 0.9);
    if (f > 1) rail(M, a + 0.05, b - 0.05, y, D - 0.1); else if (M.lod < 2) { for (const s of [a + 0.12, b - 0.12]) railSide(M, s, y, 0.05, D - 0.25); }
    if (near) for (const k of posts) for (const d of [-1, 1]) { const s = a + r + (L - 2 * r) * k; if ((k === 0 && d < 0) || (k === 1 && d > 0)) continue; const q = d * 0.42; white(); M.quad(...(d > 0 ? [[s + r, y1 - 0.8, D - 0.06], [s + r + 0.05, y1 - 0.8, D - 0.06], [s + r + q, y1 - 0.34, D - 0.06], [s + r, y1 - 0.34, D - 0.06]] : [[s - r - 0.05, y1 - 0.8, D - 0.06], [s - r, y1 - 0.8, D - 0.06], [s - r, y1 - 0.34, D - 0.06], [s - r + q, y1 - 0.34, D - 0.06]]), 0, 0.85); }
  }
  // Lattice under the lowest one, and broad steps up to it.
  M.floor = 0;
  const w0 = a + 0.4, w1 = b - 0.4;
  white();
  M.face(a, 0, b, F.up - 0.22, D - 0.05, 0.35);
  for (let i = 0; i < 3; i++) { const y = (F.up / 4) * (i + 1), o = D + 0.9 - i * 0.3; M.use(S.PAINT, C.ZINC).top(w0, o - 0.3, w1, o, y, 0.8); white(); M.face(w0, y - F.up / 4, w1, y - 0.03, o - 0.02, 0.75); if (M.lod < 2) { M.left(w0, 0, y, D - 0.1, o, 0.7); M.right(w1, 0, y, D - 0.1, o, 0.7); } }
  if (gable) {
    M.floor = F.n; const y = F.top + 0.5, m = (a + b) / 2, h = 1.35;
    white(); M.quad([a - 0.15, y, D + 0.1], [b + 0.15, y, D + 0.1], [m, y + h, D + 0.1], [m, y + h, D + 0.1], 0, 1);
    M.use(S.SHINGLE, C.WALL).quad([a + 0.35, y + 0.12, D + 0.11], [b - 0.35, y + 0.12, D + 0.11], [m, y + h - 0.16, D + 0.11], [m, y + h - 0.16, D + 0.11], 0, 0.95);
    M.use(S.SHINGLE, C.ROOF); M.quad([a - 0.2, y - 0.02, D + 0.2], [m, y + h + 0.06, D + 0.2], [m, y + h + 0.06, -2.4], [a - 0.2, y - 0.02, -2.4], [[0, 0], [0, 2.4], [4, 2.4], [4, 0]], 1); M.quad([m, y + h + 0.06, D + 0.2], [b + 0.2, y - 0.02, D + 0.2], [b + 0.2, y - 0.02, -2.4], [m, y + h + 0.06, -2.4], [[0, 2.4], [0, 0], [4, 0], [4, 2.4]], 1);
  }
  // The roof of the topmost porch runs on from the cornice of the house (see HEADS.deck).
  M.floor = F.n; white();
  M.run(M.lod ? plain(F.top - 0.24, 0.6, 0.32) : classic(F.top - 0.24, 0.62, 0.34), a, b, 1, 1, 1);
}
/** A wooden rail with turned sticks. */
function rail(M, s0, s1, y, o, h = 0.92) {
  M.use(S.PAINT, C.TRIM);
  const L = s1 - s0;
  if (M.lod) { M.bit('bars', s0, y + 0.05, s1, y + h, o, { slot: C.TRIM, part: [0, 0, Math.min(1, L / 4), 1] }); M.use(S.PAINT, C.TRIM).box(s0, y + h - 0.05, o - 0.04, s1, y + h + 0.03, o + 0.04, M.lod === 2 ? 'F' : 'FT'); if (M.lod === 1) M.box(s0, y + 0.08, o - 0.03, s1, y + 0.15, o + 0.03, 'FT'); } else {
    M.box(s0, y + h - 0.05, o - 0.045, s1, y + h + 0.03, o + 0.045, 'FTBK'); M.box(s0, y + 0.09, o - 0.03, s1, y + 0.15, o + 0.03, 'FTBK');
    const n = Math.round(L / 0.13); for (let i = 0; i < n; i++) { const s = s0 + (L * (i + 0.5)) / n; M.box(s - 0.02, y + 0.15, o - 0.02, s + 0.02, y + h - 0.05, o + 0.02, 'FLR', 0.92); }
  }
  for (const s of [s0 + 0.04, s1 - 0.04]) railSide(M, s, y, 0.05, o, h);
}
function railSide(M, s, y, o0, o1, h = 0.92) {
  M.use(S.PAINT, C.TRIM);
  if (M.lod < 2) M.box(s - 0.035, y + h - 0.05, o0, s + 0.035, y + h + 0.03, o1, 'LRT');
  if (M.lod) { if (M.lod === 1) M.bitSide('bars', s, y + 0.05, y + h, o0, o1, 0, { slot: C.TRIM, part: [0, 0, 0.5, 1] }); return; }
  M.box(s - 0.025, y + 0.09, o0, s + 0.025, y + 0.15, o1, 'LRT');
  const n = Math.round((o1 - o0) / 0.13); for (let i = 0; i < n; i++) { const o = o0 + ((o1 - o0) * (i + 0.5)) / n; M.box(s - 0.02, y + 0.15, o - 0.02, s + 0.02, y + h - 0.05, o + 0.02, 'LR', 0.92); }
}

/** Something to scrape your boots on, let into the granite beside the door. */
function scraper(M, s) {
  if (M.lod) return;
  M.floor = 0; M.use(S.PAINT, C.BLACK);
  for (const d of [0, 0.26]) M.tube([[s + d, 0.02, 0.14], [s + d, 0.26, 0.14], [s + d + (d ? 0.04 : -0.04), 0.33, 0.14]], 0.012, 4);
  M.box(s, 0.17, 0.135, s + 0.26, 0.2, 0.145, 'FTBK');
}

/** Blocks at the corners of the front, long and short by turns. */
export function quoins(M, F, from = 1, { slot = C.TRIM } = {}) {
  if (M.lod === 2) return;
  const h = 0.34;
  for (let f = from; f < F.n; f++) {
    M.floor = f;
    const k = Math.round((F.y(f + 1) - F.y(f)) / h), t = (F.y(f + 1) - F.y(f)) / k;
    for (let i = 0; i < k; i++) {
      const y = F.y(f) + i * t, w = i % 2 ? 0.5 : 0.32;
      M.use(S.LOOK, slot);
      M.box(0, y + 0.01, 0, w, y + t - 0.01, 0.045, M.lod ? 'F' : 'FRTB'); M.box(F.W - w, y + 0.01, 0, F.W, y + t - 0.01, 0.045, M.lod ? 'F' : 'FLTB');
    }
  }
}
export { SIX, TWO, ONE, shut, flowers, all, cooler, area, belt, doorway, course, cellar, WIN };
