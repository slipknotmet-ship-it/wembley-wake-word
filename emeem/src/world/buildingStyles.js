import { Mason, S, C, dice, bars, window_, sill, lintel, surround, railing, balcony, shutters, aircon, dish, downpipe, cable, planter, fireEscape, gooseneck, sconce } from './buildingKit.js';

/**
 * world/buildingStyles.js - the kinds of house there are, and how each is put together.
 *
 * A kind is a grid (how wide a bay, how high a storey, how many of each), a way of
 * drawing one bay of its front, flank and back, what it wears on its head, and the
 * colours it comes in. The parts are all in buildingKit.js.
 *
 * `n` is the tallest it gets. A house loses storeys by leaving some out just above
 * `cutAt` (the skin does that, see buildingSkin.js), so one shape serves every height
 * from `min` to `n` and a street is not a ruled line.
 */

/* ------------------------------------------------------------ one opening */

/**
 * Cuts a window into the bay and puts everything round it. v is measured from the floor.
 * @returns the opening, for whoever wants to hang something on it
 */
function opening(M, c, w, v, h, o = {}) {
  const m = (c.s0 + c.s1) / 2 + (o.shift || 0);
  const h0 = m - w / 2, h1 = m + w / 2;
  const v0 = c.y0 + v, v1 = v0 + h;
  const deep = o.deep ?? 0.2;
  const arch = o.arch || 0;
  M.hole(c.s0, c.y0, c.s1, c.y1, h0, v0, h1, v1, 0, c.last ? 0.9 : o.soot || 0, arch);
  M.reveal(h0, v0, h1, v1, -deep - 0.02, 0, { arch });
  window_(M, h0, v0, h1, v1, deep, { arch, ...(o.win || {}) });
  const was = [M.mat, M.slot];
  M.use(o.trim ?? S.LOOK, o.trimSlot ?? C.TRIM);
  if (o.sill !== 0) sill(M, h0, h1, v0, o.sill || {});
  if (o.surround) surround(M, h0, v0, h1, v1, o.surround);
  if (o.head) lintel(M, h0, h1, v1, { arch, ...o.head });
  M.use(was[0], was[1]);
  return [h0, v0, h1, v1];
}

/** Nothing in this bay but wall. */
function blank(M, c) {
  if (M.lod === 2) return;
  const so = c.last ? 0.9 : 0;
  M.quad([c.s0, c.y0, 0], [c.s1, c.y0, 0], [c.s1, c.y1, 0], [c.s0, c.y1, 0], 0, [[1], [1], [1, 0, so], [1, 0, so]]);
}

/* ------------------------------------------------------------ mouldings */

const classic = (y, h, out) => [[y, 0], [y, 0.05], [y + h * 0.16, 0.07], [y + h * 0.3, out * 0.3], [y + h * 0.42, out * 0.36], [y + h * 0.46, out * 0.86], [y + h * 0.72, out * 0.92], [y + h * 0.78, out], [y + h * 0.94, out], [y + h, 0]];
const plain = (y, h, out) => [[y, 0], [y + h * 0.3, out * 0.35], [y + h * 0.45, out], [y + h * 0.94, out], [y + h, 0]];
const band = (y, h, out) => [[y, 0], [y, out], [y + h, out], [y + h, 0]];

/** The same moulding round as many walls as asked for, its corners mitred. */
function around(M, B, p, far, which = 'FRKL') {
  const q = M.lod ? far || p : p;
  for (const k of which) { const L = B.wall(M, k); M.run(q, 0, L, 1, 1); }
}

/** Little brackets under a cornice. */
function modillions(M, L, y, h, out, step, w = 0.12) {
  if (M.lod) return;
  const n = Math.round(L / step);
  for (let i = 0; i <= n; i++) { const s = (L * i) / n; M.box(s - w / 2, y, 0, s + w / 2, y + h, out, 'FLRB', 0.7); }
}

/** A wall round a flat roof, what lies inside it, and the roof. */
function parapet(M, B, h, { mat = S.LOOK, slot = C.WALL, cap = C.TRIM, t = 0.28, over = 0.06 } = {}) {
  const y = B.top;
  M.floor = B.n;
  const { W, D } = B;
  for (const k of 'FRKL') {
    const L = B.wall(M, k);
    M.use(mat, slot);
    M.face(0, y, L, y + h, 0, [[1, 0, 0.5], [1, 0, 0.5], [0.95], [0.95]]);
    if (M.lod < 2) M.quad([L - t, y, -t], [t, y, -t], [t, y + h, -t], [L - t, y + h, -t], 0, 0.7);
    M.use(S.LOOK, cap);
    if (M.lod < 2) M.run([[y + h, -t - over], [y + h, over], [y + h + 0.09, over], [y + h + 0.12, -t - over]], 0, L, 1, 1);
  }
  B.wall(M, 'F');
  M.use(S.CONCRETE, C.BLACK).top(0, -D, W, 0, y + 0.05, 0.8);
}

/* ----------------------------------------------------------- ground floor */

/**
 * A shop: piers, a board over it for a name that is not there, panels under the glass,
 * a door set back between two slanted panes, lamps, and perhaps an awning.
 */
function shop(M, s0, s1, g, o = {}) {
  const near = M.lod === 0;
  const slot = o.slot ?? C.DOOR;
  const was = [M.mat, M.slot];
  const top = o.top ?? Math.min(3.05, g - 1.15);          // of the glass
  const sb = top + 0.08, st = Math.min(sb + 0.62, g - 0.3);
  // The wall that is left above.
  M.face(s0, st + 0.16, s1, g, 0, [[0.7], [0.7], [1], [1]]);
  const e = o.pier ?? 0.24;
  const wood = () => M.use(S.PAINT, slot);
  wood();
  for (const s of [s0 + 0.03, s1 - e - 0.03]) {
    M.box(s, 0, 0, s + e, sb, 0.09, M.lod ? 'FLR' : 'FLR', 0.95);
    if (near) { M.box(s - 0.02, 0, 0, s + e + 0.02, 0.32, 0.13, 'FLRT'); M.box(s - 0.015, sb - 0.16, 0, s + e + 0.015, sb, 0.13, 'FLRB'); M.box(s + 0.06, 0.5, 0.09, s + e - 0.06, sb - 0.34, 0.075, 'F', 0.75); }
    // Scrolls that carry the board.
    if (near) M.run([[sb, 0], [sb, 0.14], [sb + 0.2, 0.18], [st - 0.06, 0.3], [st, 0.3], [st, 0]], s, s + e, 'c', 'c');
  }
  // The board.
  M.use(S.PAINT, o.board ?? C.ACCENT);
  const b0 = s0 + e + 0.06, b1 = s1 - e - 0.06;
  M.quad([b0, sb, 0.10], [b1, sb, 0.10], [b1, st, 0.17], [b0, st, 0.17], 0, [[0.9], [0.9], [0.62], [0.62]]);
  if (M.lod < 2) M.under(b0, -0.2, b1, 0.10, sb, 0.35);
  wood();
  if (near) { for (const y of [sb, st - 0.05]) M.box(b0, y, 0.1, b1, y + 0.05, y === sb ? 0.135 : 0.2, 'FTB'); for (const s of [b0, b1 - 0.05]) M.box(s, sb, 0.1, s + 0.05, st, 0.17, 'FLR'); }
  M.run(near ? [[st, 0], [st, 0.2], [st + 0.05, 0.27], [st + 0.08, 0.32], [st + 0.13, 0.32], [st + 0.17, 0]] : [[st, 0], [st + 0.06, 0.32], [st + 0.13, 0.32], [st + 0.17, 0]], s0, s1, 'c', 'c');
  // Glass and door.
  const a0 = s0 + e + 0.03, a1 = s1 - e - 0.03, L = a1 - a0;
  // The cheeks of the opening, or you would look past the glass and out at the back.
  if (M.lod < 2) { wood(); M.quad([a0, 0, 0.01], [a0, 0, -0.14], [a0, sb, -0.14], [a0, sb, 0.01], 2, 0.6); M.quad([a1, 0, -0.14], [a1, 0, 0.01], [a1, sb, 0.01], [a1, sb, -0.14], 2, 0.6); }
  const dw = o.door === 'none' ? 0 : Math.min(1.5, L * 0.42);
  const d0 = o.door === 'l' ? a0 : o.door === 'r' ? a1 - dw : a0 + (L - dw) / 2, d1 = d0 + dw;
  const gl = -0.12, rs = 0.55;
  M.room = [s0, -0.0, s1 - s0, top + 0.35];
  M.die = (M.die * 7 + Math.round(s0 * 10)) & 255;
  const code = bars(Math.max(1, Math.round(L / 2.6)), 0, 0, 1);
  const front = (p0, p1) => {
    if (p1 - p0 < 0.15) return;
    wood();
    M.face(p0, 0, p1, rs, gl + 0.07, [[0.7], [0.7], [0.9], [0.9]]);
    if (M.lod < 2) { M.left(p0, 0, rs, gl, gl + 0.07, 0.8); M.right(p1, 0, rs, gl, gl + 0.07, 0.8); }
    if (near) {
      M.top(p0, gl, p1, 0.06, rs, 0.95); M.box(p0, rs - 0.06, gl, p1, rs, 0.06, 'FB');
      const k = Math.max(1, Math.round((p1 - p0) / 0.8));
      for (let i = 0; i < k; i++) { const q0 = p0 + ((p1 - p0) * i) / k + 0.07, q1 = p0 + ((p1 - p0) * (i + 1)) / k - 0.07; M.box(q0, 0.12, gl + 0.07, q1, rs - 0.13, gl + 0.095, 'FLRT'); }
      for (const s of [p0, p1 - 0.06]) M.box(s, rs, gl, s + 0.06, top, gl + 0.08, 'FLR');
      M.box(p0, top - 0.07, gl, p1, top, gl + 0.08, 'FB');
      const y = top - 0.52;
      M.box(p0, y, gl, p1, y + 0.05, gl + 0.06, 'FTB');
      const m = Math.round((p1 - p0) / 1.3);
      for (let i = 1; i < m; i++) { const s = p0 + ((p1 - p0) * i) / m; M.box(s - 0.025, rs, gl, s + 0.025, top, gl + 0.06, 'FLR'); }
    }
    M.glass(p0, rs, p1, top, M.lod === 2 ? gl + 0.08 : gl, [p0, rs, p1, top], near ? 0 : code, true, slot);
  };
  if (!dw || M.lod === 2) front(a0, a1);
  else {
    front(a0, d0); front(d1, a1);
    const back = -1.0, sl = 0.16;
    // Slanted panes lead you in.
    for (const k of [0, 1]) {
      const p = k ? [d1, gl] : [d0, gl], q = k ? [d1 - sl, back] : [d0 + sl, back];
      wood();
      const [A, B_] = k ? [q, p] : [p, q];
      M.quad([A[0], 0, A[1]], [B_[0], 0, B_[1]], [B_[0], rs, B_[1]], [A[0], rs, A[1]], 0, 0.5);
      const keep = [M.mat, M.slot];
      M.use(S.SHOP, slot);
      const pl = [0.02, rs / 10, 0.09, (top - rs) / 10];
      M.quad([A[0], rs, A[1]], [B_[0], rs, B_[1]], [B_[0], top, B_[1]], [A[0], top, A[1]], [[0, 0], [1, 0], [1, 1], [0, 1]], [pl, pl, pl, pl], [40, 33, M.die, bars(1, 0, 0, 1)]);
      M.use(keep[0], keep[1]);
    }
    const x0 = d0 + sl, x1 = d1 - sl;
    wood();
    M.face(x0, 2.35, x1, 2.45, back + 0.04, 0.5);
    for (const s of [x0, x1 - 0.1]) M.box(s, 0.03, back, s + 0.1, 2.4, back + 0.05, near ? 'FLR' : 'F', 0.55);
    M.box(x0 + 0.1, 0.03, back, x1 - 0.1, 0.42, back + 0.05, near ? 'FT' : 'F', 0.5);
    M.glass(x0 + 0.1, 0.42, x1 - 0.1, 2.35, back + 0.02, null, 0, true, slot);
    M.glass(x0, 2.45, x1, top, back + 0.02, null, 0, true);
    if (near) {
      M.use(S.PAINT, C.ZINC).box(x1 - 0.2, 0.95, back + 0.05, x1 - 0.17, 1.35, back + 0.1, 'FLRTB');
      M.use(S.PAINT, C.ZINC).box(x0 + 0.1, 0.06, back + 0.05, x1 - 0.1, 0.28, back + 0.055, 'F');
      M.use(S.LAMP, C.WHITE).quad([d0 + dw * 0.4, top - 0.01, -0.5], [d0 + dw * 0.6, top - 0.01, -0.5], [d0 + dw * 0.6, top - 0.01, -0.3], [d0 + dw * 0.4, top - 0.01, -0.3], 1, [1, 0, 0, 1]);
    }
    M.use(S.CONCRETE, C.WHITE).under(d0, back, d1, 0.0, top, 0.4);
    M.use(S.LOOK, C.BASE).top(d0, back, d1, gl + 0.1, 0.03, 0.5);
  }
  if (o.lamps && M.lod < 2) { const n = Math.max(2, Math.round((s1 - s0) / 1.7)); for (let i = 0; i < n; i++) gooseneck(M, s0 + ((s1 - s0) * (i + 0.5)) / n, st + 0.2); }
  if (o.awning) awning(M, b0, b1, sb + 0.04, o.awning);
  M.mat = was[0]; M.slot = was[1];
}

/** Striped cloth on a frame. High enough that the eye you look through passes under it. */
function awning(M, s0, s1, y, out = 1.05, drop = 0.42) {
  const was = [M.mat, M.slot];
  M.use(S.CLOTH, C.ACCENT);
  const near = M.lod === 0;
  const n = near ? Math.max(3, Math.round((s1 - s0) / 0.9)) : 1;
  const hi = y + drop, lo = y;
  for (let i = 0; i < n; i++) {
    const a = s0 + ((s1 - s0) * i) / n, b = s0 + ((s1 - s0) * (i + 1)) / n;
    M.quad([a, lo, out], [b, lo, out], [b, hi, 0.2], [a, hi, 0.2], [[a, 0], [b, 0], [b, 1], [a, 1]], 1);
    if (near) M.quad([b, lo - 0.012, out], [a, lo - 0.012, out], [a, hi - 0.012, 0.2], [b, hi - 0.012, 0.2], [[b, 0], [a, 0], [a, 1], [b, 1]], 0.5);
  }
  if (near) {
    const k = Math.round((s1 - s0) / 0.24);
    for (let i = 0; i < k; i++) {
      const a = s0 + ((s1 - s0) * i) / k, b = s0 + ((s1 - s0) * (i + 1)) / k, m = (b - a) * 0.16;
      M.quad([a, lo - 0.14, out], [b, lo - 0.14, out], [b, lo, out], [a, lo, out], [[a, 0.2], [b, 0.2], [b, 0], [a, 0]], 0.95);
      M.quad([a + m, lo - 0.2, out], [b - m, lo - 0.2, out], [b, lo - 0.14, out], [a, lo - 0.14, out], [[a + m, 0.3], [b - m, 0.3], [b, 0.2], [a, 0.2]], 0.95);
    }
    M.use(S.PAINT, C.ZINC);
    for (const s of [s0 + 0.03, s1 - 0.03]) { M.tube([[s, lo, out - 0.02], [s, hi - 0.03, 0.2]], 0.014, 3); M.tube([[s, lo - 0.02, out - 0.03], [s, lo - 0.02, 0.1]], 0.012, 3); }
  } else M.quad([s0, lo - 0.18, out], [s1, lo - 0.18, out], [s1, lo, out], [s0, lo, out], [[s0, 0.3], [s1, 0.3], [s1, 0], [s0, 0]], 0.95);
  // The cheeks.
  M.use(S.CLOTH, C.ACCENT);
  M.quad([s0, lo, 0.2], [s0, lo, out], [s0, hi, 0.2], [s0, hi, 0.2], [[0.1, 0], [0.1, 0], [0.1, 1], [0.1, 1]], 0.85);
  M.quad([s1, lo, out], [s1, lo, 0.2], [s1, hi, 0.2], [s1, hi, 0.2], [[0.1, 0], [0.1, 0], [0.1, 1], [0.1, 1]], 0.85);
  M.mat = was[0]; M.slot = was[1];
}

/** The way in for whoever lives here: two steps in a recess, a door, a light over it, lamps, bells, letter boxes. */
function entrance(M, s0, s1, g, o = {}) {
  const was = [M.mat, M.slot];
  const near = M.lod === 0;
  const w = o.w || 1.5, door = o.door || 'double', H = o.h || 2.55, arch = o.arch || 0, up = 0.34;
  const m = (s0 + s1) / 2 + (o.shift || 0), h0 = m - w / 2, h1 = m + w / 2;
  const v1 = up + H + (o.fan ?? 0.45), deep = o.deep || 0.62;
  ground(M, { s0, s1, y0: 0, y1: g });
  M.hole(s0, 0, s1, g, h0, 0, h1, v1, 0, 0, arch);
  M.reveal(h0, 0, h1, v1, -deep, 0, { arch, bottom: false, deep: 0.4 });
  const face = M.lod === 2 ? 0.035 : -deep + 0.03;
  if (door === 'castle' && M.lod < 2) M.use(S.PAINT, C.BLACK).face(h0, up, h1, v1, face - 0.02, 0.1);
  M.bit(door, h0, M.lod === 2 ? 0 : up, h1, up + H, face, { slot: o.slot ?? C.DOOR, ao: 0.8 });
  M.room = [h0 - 1, 0, w + 2, 3.4];
  if (v1 > up + H + 0.1) M.glass(h0, up + H, h1, v1 + arch, face, null, bars(o.fanBars || 3, 1, 0, 1));
  if (M.lod < 2) {
    M.use(S.LOOK, C.BASE);
    M.face(h0, 0, h1, up / 2, -0.02, 0.6); M.top(h0, -0.32, h1, -0.02, up / 2, 0.7); M.face(h0, up / 2, h1, up, -0.32, 0.55); M.top(h0, -deep, h1, -0.32, up, 0.6);
    M.use(S.PAINT, o.slot ?? C.DOOR); M.box(h0, up + H - 0.03, face, h1, up + H + 0.05, face + 0.06, 'FTB', 0.7);
  }
  M.use(o.mat ?? S.LOOK, o.trimSlot ?? C.TRIM);
  if (o.hood === 'temple') {
    for (const s of [h0 - 0.36, h1 + 0.06]) { M.box(s, 0, 0, s + 0.3, v1 + arch, 0.16, M.lod ? 'FLR' : 'FLR'); if (near) { M.box(s - 0.03, 0, 0, s + 0.33, 0.4, 0.2, 'FLRT'); M.box(s - 0.03, v1 + arch - 0.14, 0, s + 0.33, v1 + arch, 0.2, 'FLRB'); } }
    const y = v1 + arch;
    M.run(near ? [[y, 0], [y, 0.18], [y + 0.26, 0.18], [y + 0.3, 0.26], [y + 0.36, 0.42], [y + 0.44, 0.42], [y + 0.5, 0]] : [[y, 0], [y, 0.18], [y + 0.28, 0.2], [y + 0.36, 0.42], [y + 0.5, 0]], h0 - 0.42, h1 + 0.42, 'c', 'c');
  } else if (o.hood === 'slab') {
    M.use(S.CONCRETE, C.STONE).box(h0 - 0.5, v1 + 0.05, 0, h1 + 0.5, v1 + 0.24, 1.0, 'FLRTB', 0.9);
  } else if (o.hood !== 'none') surround(M, h0, up / 2, h1, v1, { w: 0.2, out: 0.06, ears: true });
  if (near) {
    if (o.lamps !== false) for (const s of [h0 - 0.5, h1 + 0.5]) if (s > s0 + 0.1 && s < s1 - 0.1) sconce(M, s, 2.25);
    if (o.hood !== 'temple') M.bit('bells', h1 + 0.28, 1.25, h1 + 0.42, 1.6, 0.03, {});
    M.bitSide('letters', h1 - 0.01, 1.2, 1.62, -0.52, -0.06, -1, { ao: 0.7 });
    M.bitSide('letters', h0 + 0.01, 1.2, 1.62, -0.52, -0.06, 1, { ao: 0.7 });
  }
  M.mat = was[0]; M.slot = was[1];
}

/** A steel curtain that rolls up, with the box it rolls into. */
function garage(M, s0, s1, g, o = {}) {
  const was = [M.mat, M.slot];
  const w = Math.min(s1 - s0 - 0.5, o.w || 3.0), H = o.h || 2.9;
  const m = (s0 + s1) / 2, h0 = m - w / 2, h1 = m + w / 2;
  M.hole(s0, 0, s1, g, h0, 0, h1, H);
  M.reveal(h0, 0, h1, H, -0.3, 0, { bottom: false });
  const o1 = M.lod === 2 ? 0.035 : -0.24;
  M.bit('roller', h0, 0.02, h1, H, o1, { slot: o.slot ?? C.DOOR, ao: 0.85 });
  if (M.lod < 2) {
    M.use(S.PAINT, C.ZINC).box(h0, H - 0.34, o1, h1, H, 0.0, M.lod ? 'FB' : 'FB', 0.75);
    M.use(S.METAL, C.ZINC);
    M.use(S.PAINT, C.IRON).box(h0 - 0.15, H, 0, h1 + 0.15, H + 0.24, 0.05, M.lod ? 'F' : 'FLRTB');
    if (M.lod === 0) {
      for (const s of [h0 - 0.04, h1 - 0.06]) M.use(S.PAINT, C.ZINC).box(s, 0, o1, s + 0.1, H - 0.34, o1 + 0.06, 'FLR', 0.8);
      M.use(S.PAINT, C.IRON).box(h0, 0.02, o1, h1, 0.12, o1 + 0.05, 'FT', 0.7);
      M.use(S.CONCRETE, C.STONE); for (const s of [h0 - 0.2, h1]) M.box(s, 0, 0, s + 0.2, 0.6, 0.12, 'FLRT');
      M.use(S.PAINT, C.IRON).tube([[m - w * 0.3, H + 0.55, 0.02], [m - w * 0.3, H + 0.7, 0.25]], 0.015, 4);
    }
  }
  M.mat = was[0]; M.slot = was[1];
}

/** An archway through to a yard nobody can see the end of. */
function passage(M, s0, s1, g, o = {}) {
  const was = [M.mat, M.slot];
  const w = o.w || 2.1, r = o.r || 0.7, v = o.v || 2.35;
  const m = (s0 + s1) / 2, h0 = m - w / 2, h1 = m + w / 2;
  M.hole(s0, 0, s1, g, h0, 0, h1, v, 0, 0, r);
  const far = -4.5;
  if (M.lod === 2) { M.use(S.PAINT, C.BLACK).face(h0, 0, h1, v + r * 0.6, 0.035, 0.1); M.mat = was[0]; M.slot = was[1]; return; }
  const A = [[0.75], [0.06], [0.05], [0.6]];
  M.quad([h0, 0, 0], [h0, 0, far], [h0, v, far], [h0, v, 0], 2, A);
  M.quad([h1, 0, far], [h1, 0, 0], [h1, v, 0], [h1, v, far], 2, [A[1], A[0], A[3], A[2]]);
  const a = M.arc(h0, h1, v, r, M.lod ? 4 : 8);
  for (let i = 0; i < a.length - 1; i++) M.quad([a[i][0], a[i][1], far], [a[i + 1][0], a[i + 1][1], far], [a[i + 1][0], a[i + 1][1], 0], [a[i][0], a[i][1], 0], 1, [[0.03], [0.03], [0.5], [0.5]]);
  M.use(S.PAINT, C.BLACK).face(h0, 0, h1, v + r, far, 0.05);
  const b = -1.1;
  for (let i = 0; i < 2; i++) M.bit('bars', h0 + (w * i) / 2, 0.05, h0 + (w * (i + 1)) / 2, v + r * 0.45, b, { slot: C.IRON, ao: 0.6 });
  M.use(S.LOOK, C.TRIM);
  for (const s of [h0 - 0.2, h1]) M.box(s, 0, 0, s + 0.2, v, 0.05, M.lod ? 'F' : 'FLR');
  lintel(M, h0, h1, v, { arch: r, kind: 'key', out: 0.05 });
  M.mat = was[0]; M.slot = was[1];
}

/* ------------------------------------------------------------- the house */

/** Everything a style needs to know about the house it is building. */
function frame(K) {
  const B = { ...K, W: K.bay * K.nb, D: K.dbay * K.ds };
  B.y = (f) => (f <= 0 ? 0 : B.g + (f - 1) * B.f);
  B.top = B.y(B.n);
  B.wall = (M, k) => {
    const { W, D } = B;
    if (k === 'F') { M.side(-W / 2, D / 2, 0, 1, 0); return W; }
    if (k === 'R') { M.side(W / 2, D / 2, 1, 0, W); return D; }
    if (k === 'K') { M.side(W / 2, -D / 2, 0, -1, W + D); return W; }
    M.side(-W / 2, -D / 2, -1, 0, W * 2 + D); return D;
  };
  return B;
}

/** Walks the bays of one wall, storey by storey, and has `draw` fill each. */
function bays(M, B, k, n, draw, { from = 0, to = B.n, mat = S.LOOK, slot = C.WALL } = {}) {
  const L = B.wall(M, k);
  const lod = M.lod;
  for (let f = from; f < to; f++) {
    M.floor = f;
    M.lod = lod === 0 && f > B.hi ? 1 : lod;
    const y0 = B.y(f), y1 = B.y(f + 1);
    M.use(mat, slot);
    if (M.lod === 2 && f > 0) M.face(0, y0, L, y1, 0, [[1], [1], [1, 0, f === B.n - 1 ? 0.9 : 0], [1, 0, f === B.n - 1 ? 0.9 : 0]]);
    for (let i = 0; i < n; i++) {
      const s0 = (L * i) / n, s1 = (L * (i + 1)) / n;
      M.use(mat, slot);
      M.room = [s0, y0, s1 - s0, y1 - y0 - 0.25];
      M.die = (f * 37 + i * 11 + 'FRKL'.indexOf(k) * 71) & 255;
      draw({ f, i, n, k, s0, s1, y0, y1, h: y1 - y0, last: f === B.n - 1, top: B.n - 1 - f, r: dice(f * 7919 + i * 104729 + 'FRKL'.indexOf(k) * 31 + B.seed) });
    }
  }
  M.lod = lod;
  return L;
}

/** Ground floor wall for the far version, where nothing else has drawn it. */
const ground = (M, c) => { if (M.lod === 2) M.face(c.s0, c.y0, c.s1, c.y1, 0); };

/** Blocks at the corners of a wall, long and short by turns. */
function quoins(M, B, k, y0, y1) {
  if (M.lod === 2) return;
  const L = B.wall(M, k);
  const h = 0.34;
  const lod = M.lod;
  for (let y = y0, i = 0; y < y1 - 0.1; y += h, i++) {
    let f = 0;
    while (f < B.n - 1 && y + h * 0.5 > B.y(f + 1)) f++;
    M.floor = f;
    const w = i % 2 ? 0.52 : 0.34;
    const e = f > B.hi || lod ? 'F' : 'FRTB', d = f > B.hi || lod ? 'F' : 'FLTB';
    const t = Math.min(h - 0.03, y1 - y);
    M.box(0, y, 0, w, y + t, 0.045, e); M.box(L - w, y, 0, L, y + t, 0.045, d);
  }
}

/** Paper pasted on a wall, sheet by sheet, by somebody in a hurry. */
function paste(M, s0, s1, y, r) {
  if (M.lod === 2) return;
  // A handful side by side, somewhere along the wall, and never a whole street of them.
  const room = Math.max(0, s1 - s0 - 2.9);
  s0 += room * r(); s1 = Math.min(s1, s0 + 2.9);
  for (let s = s0, i = 0; s + 0.62 < s1; s += 0.66 + (r() < 0.2 ? 0.5 : 0), i++) {
    const t = (r() - 0.5) * 0.05;
    if (r() < 0.2) continue;
    M.bit(`poster${Math.floor(r() * 5)}`, s, y + t, s + 0.62, y + t + 0.80, 0.012 + (i % 2) * 0.004, { ao: 0.75, slot: C.STONE, flip: r() < 0.5 });
    if (r() < 0.25) M.bit(`poster${Math.floor(r() * 5)}`, s + 0.03, y + t + 0.83, s + 0.65, y + t + 1.63, 0.013, { ao: 0.75, slot: C.STONE });
  }
}

/** A window somebody bricked up: the sill and the lintel are still there. */
function bricked(M, c, w, v, h) {
  const m = (c.s0 + c.s1) / 2;
  const was = [M.mat, M.slot];
  M.hole(c.s0, c.y0, c.s1, c.y1, m - w / 2, c.y0 + v, m + w / 2, c.y0 + v + h, 0, c.last ? 0.9 : 0);
  if (M.lod === 2) return;
  M.reveal(m - w / 2, c.y0 + v, m + w / 2, c.y0 + v + h, -0.13, 0);
  M.face(m - w / 2, c.y0 + v, m + w / 2, c.y0 + v + h, -0.13, [[0.7], [0.7], [0.5], [0.5]]);
  M.use(S.CONCRETE, C.STONE);
  sill(M, m - w / 2, m + w / 2, c.y0 + v, { out: 0.05 });
  lintel(M, m - w / 2, m + w / 2, c.y0 + v + h, { h: 0.18, out: 0.012 });
  M.use(was[0], was[1]);
}

/** A painting over three storeys: a sun, and hills in front of it. The brick shows through the paint. */
function mural(M, s0, y0, s1, y1, mat) {
  const slot = C.ODDS;
  const w = s1 - s0, h = y1 - y0;
  const lay = (k) => (M.lod === 2 ? 0.02 : 0.006) * (k + 1);
  M.use(mat, slot);
  const col = (c) => { M.slot = c; };
  M.face(s0, y0, s1, y1, lay(0), 0.95);
  const n = M.lod === 2 ? 10 : 24, cs = s0 + w * 0.60, cy = y0 + h * 0.64, r = Math.min(w, h) * 0.27;
  for (const [q, c, k] of [[1.45, C.ZINC, 1], [1, C.CLAY, 2]]) {
    col(c);
    for (let i = 0; i < n; i += 2) {
      const p = (j) => [cs + Math.cos((j / n) * Math.PI * 2) * r * q, cy + Math.sin((j / n) * Math.PI * 2) * r * q, lay(k)];
      M.quad([cs, cy, lay(k)], p(i), p(i + 1), p(i + 2), 0, 0.95);
    }
  }
  const hill = (c, k, base, amp, f, ph) => {
    col(c);
    const m = M.lod === 2 ? 6 : 14;
    const at = (i) => y0 + h * (base + amp * Math.sin((i / m) * f + ph));
    for (let i = 0; i < m; i++) M.quad([s0 + (w * i) / m, y0, lay(k)], [s0 + (w * (i + 1)) / m, y0, lay(k)], [s0 + (w * (i + 1)) / m, at(i + 1), lay(k)], [s0 + (w * i) / m, at(i), lay(k)], 0, 0.95);
  };
  hill(C.WHITE, 3, 0.40, 0.11, 5.0, 0.6); hill(C.ACCENT, 4, 0.28, 0.09, 6.0, 2.4); hill(C.DOOR, 5, 0.13, 0.05, 9.0, 0.0);
}

/**
 * The flank of a house that had a neighbour once: bare brick, a chimney breast or
 * somebody's painting, pipes, bricked-up windows, and paper as high as an arm reaches.
 */
function party(M, B, k, { breast = true, art = false, win = null, slot = C.PARTY, door = true } = {}) {
  const L = B.D;
  const side = k === 'R' ? 0 : B.ds - 1;            // the cell by the street
  bays(M, B, k, B.ds, (c) => {
    if (c.f === 0) {
      ground(M, c);
      if (door && c.i === (k === 'R' ? B.ds - 1 : 0)) {
        entrance(M, c.s0, c.s1, B.g, { door: 'steel', w: 1.05, h: 2.15, fan: 0, hood: 'none', slot: C.WHITE, lamps: false, deep: 0.28 });
        gooseneck(M, (c.s0 + c.s1) / 2, 2.95, 0.45);
      } else if (c.i === side && B.ds > 2) { blank(M, c); paste(M, c.s0 + 0.35, c.s1 - 0.1, 0.95, c.r); } else if (c.i % 2) { bricked(M, c, 1.0, 1.0, 1.6); M.bit('grille', c.s1 - 0.5, 0.35, c.s1 - 0.1, 0.75, 0.02, { ao: 0.7 }); } else {
        blank(M, c);
        if (M.lod < 2) {
          const s = c.s0 + 0.7;
          M.use(S.PAINT, C.ZINC).box(s, 0.9, 0, s + 0.55, 1.75, 0.2, 'FLRTB', 0.9);
          M.use(S.PAINT, C.BLACK).box(s + 0.26, 0.95, 0.2, s + 0.28, 1.7, 0.203, 'F');
          M.use(S.PAINT, C.ZINC).tube([[s + 0.15, 1.75, 0.06], [s + 0.15, B.g, 0.06]], 0.025, 4); M.tube([[s + 0.35, 1.75, 0.06], [s + 0.35, B.g, 0.06]], 0.018, 4);
        }
      }
      return;
    }
    if (win && (c.i === 0 || c.i === c.n - 1)) { win(c); if (M.lod < 2 && c.r() < 0.35) aircon(M, (c.s0 + c.s1) / 2 - 0.4, c.y0 + 0.14); } else if (!art && !breast && c.i % 2 && c.f % 2) bricked(M, c, 0.9, 0.9, 1.5); else blank(M, c);
  }, { slot });
  B.wall(M, k);
  const cell = L / B.ds, mid = L * 0.5;
  for (let f = 0; f < B.n; f++) {
    M.floor = f;
    M.use(S.LOOK, slot);
    if (breast && !art && f) M.box(mid - 0.9, B.y(f), 0, mid + 0.9, B.y(f + 1), 0.34, 'FLR', 0.97);
    if (f) downpipe(M, cell * (B.ds - 1) - 0.12, B.y(f), B.y(f + 1), 0.055, C.IRON); else downpipe(M, cell * (B.ds - 1) - 0.12, 0.05, B.g, 0.055, C.IRON, true);
  }
  M.floor = 1;
  if (breast && !art && M.lod < 2) M.use(S.LOOK, slot).under(mid - 0.9, 0, mid + 0.9, 0.34, B.g, 0.4);
  if (art) mural(M, cell + 0.25, B.g + 0.35, L - cell - 0.35, Math.min(B.y(4) - 0.5, B.y(B.min) - 0.6), art);
  cable(M, 0.2, L - 0.2, B.g + 0.14, 0.05);
}

function chimney(M, s, o, y, h, w = 1.1, d = 0.6, pots = 3, slot = C.PARTY) {
  M.use(S.LOOK, slot).box(s - w / 2, y, o - d, s + w / 2, y + h, o, 'FLRTK');
  M.use(S.LOOK, C.TRIM).box(s - w / 2 - 0.06, y + h - 0.2, o - d - 0.06, s + w / 2 + 0.06, y + h - 0.06, o + 0.06, M.lod ? 'FLRK' : 'FLRTBK');
  if (M.lod === 2) return;
  M.use(S.PLASTER, C.CLAY);
  for (let i = 0; i < pots; i++) M.lathe(s - w / 2 + (w * (i + 0.5)) / pots, o - d / 2, [[y + h, 0.14], [y + h + 0.45, 0.11], [y + h + 0.5, 0.14], [y + h + 0.56, 0.13]], M.lod ? 5 : 8);
}

function tank(M, s, o, y) {
  M.use(S.PAINT, C.IRON);
  for (const a of [-0.8, 0.8]) for (const b of [-0.8, 0.8]) M.box(s + a - 0.07, y, o + b - 0.07, s + a + 0.07, y + 1.9, o + b + 0.07, 'FLRK');
  M.box(s - 1.1, y + 1.8, o - 1.1, s + 1.1, y + 1.95, o + 1.1, 'FLRTBK');
  const n = M.lod === 2 ? 7 : 14;
  M.use(S.LOOK, C.WOOD).lathe(s, o, [[y + 1.95, 1.2], [y + 4.3, 1.16]], n);
  M.use(S.PAINT, C.ZINC).lathe(s, o, [[y + 4.25, 1.32], [y + 5.1, 0.02]], n);
  if (M.lod < 2) { M.use(S.PAINT, C.BLACK); for (const h of [2.3, 2.9, 3.5, 4.0]) M.lathe(s, o, [[y + h, 1.215], [y + h + 0.05, 1.21]], n); }
}

const vents = (M, list, y) => {
  for (const [s, o, w, h] of list) { M.use(S.METAL, C.ZINC).box(s - w / 2, y, o - w / 2, s + w / 2, y + h, o + w / 2, 'FLRTK'); if (M.lod === 0) M.use(S.PAINT, C.ZINC).lathe(s + w, o, [[y, 0.12], [y + 1.1, 0.12], [y + 1.1, 0.24], [y + 1.3, 0.02]], 7); }
};

/** A roof with a slope to the street and another to the back; the gables are wall. */
function pitched(M, B, rise, { over = 0.35, mat = S.LOOK, gable = C.WALL, gutter = true } = {}) {
  const { W, D } = B;
  const y = B.top;
  M.floor = B.n;
  const run = D / 2 + over, sl = Math.hypot(run, rise * (run / (D / 2)));
  const low = y - over * (rise / (D / 2)) + 0.12, hi = y + rise + 0.12;
  for (const k of 'FK') {
    B.wall(M, k);
    M.use(mat, C.ROOF);
    M.quad([-0.12, low, over], [W + 0.12, low, over], [W + 0.12, hi, -D / 2], [-0.12, hi, -D / 2], [[0, 0], [W, 0], [W, sl], [0, sl]], 1);
    if (M.lod < 2) {
      M.use(S.PAINT, C.ZINC);
      if (gutter) M.run([[low - 0.13, over - 0.02], [low - 0.13, over + 0.05], [low - 0.05, over + 0.12], [low + 0.01, over + 0.12], [low + 0.01, over - 0.02]], -0.12, W + 0.12, 'c', 'c');
      M.use(S.PAINT, C.WHITE).under(-0.12, 0, W + 0.12, over, low - 0.06, 0.4);
      if (M.lod === 0) { M.use(S.PAINT, C.WOOD); for (let s = 0.3; s < W; s += 0.6) M.box(s - 0.045, low - 0.17, 0, s + 0.045, low - 0.06, over - 0.05, 'FLRB', 0.6); }
    }
  }
  for (const k of 'RL') { const L = B.wall(M, k); M.use(S.LOOK, gable); M.quad([0, y, 0], [L, y, 0], [L / 2, y + rise, 0], [L / 2, y + rise, 0], 0, 1); }
  if (M.lod < 2) { B.wall(M, 'F'); M.use(mat, C.ROOF).tube([[-0.12, hi + 0.01, -D / 2], [W + 0.12, hi + 0.01, -D / 2]], 0.1, 5); }
}

/* --------------------------------------------------------------- the kinds */

const SASH = { kind: 'sash', nx: 2, ny: 2 };

export const KINDS = {
  /** Red brick, shops below, an iron stair down its face and a cornice too big for it. */
  tenement: {
    bay: 2.45, nb: 5, dbay: 3.0, ds: 4, g: 4.2, f: 3.2, n: 7, min: 5, seed: 11,
    make(M, B) {
      const top = B.n - 1;
      bays(M, B, 'F', 5, (c) => {
        if (c.f === 0) {
          if (c.i === 0) { M.use(S.LOOK, C.BASE); shop(M, 0, c.s1 * 2, B.g, { door: 'r', awning: 1.1, lamps: false }); }
          if (c.i === 2) { M.use(S.LOOK, C.BASE); entrance(M, c.s0, c.s1, B.g, { door: 'double', w: 1.45, hood: 'temple', slot: C.DOOR }); }
          if (c.i === 3) { M.use(S.LOOK, C.BASE); shop(M, c.s0, B.W, B.g, { door: 'l', lamps: true, board: C.DOOR, slot: C.ACCENT }); }
          return;
        }
        const w = opening(M, c, 1.08, 0.72, c.f === top ? 1.65 : 1.85, { deep: 0.17, win: SASH, head: c.f === 1 ? { kind: 'hood', h: 0.2 } : c.f === top ? { arch: 0.0, h: 0.24, kind: 'key' } : { kind: 'key', h: 0.22 }, sill: { brackets: c.f < 3 } });
        if (M.lod < 2 && c.i !== 1 && c.i !== 2 && c.r() < 0.28) aircon(M, w[0] + 0.1, w[1] + 0.02); else if (c.i > 2 && c.r() < 0.3) planter(M, w[0], w[2], w[1], 0.02);
      });
      B.wall(M, 'F');
      const a = B.bay * 1.06, b = B.bay * 2.94;
      for (let f = 1; f < B.n; f++) { M.floor = f; const keep = M.lod; if (f > B.hi && !keep) M.lod = 1; fireEscape(M, a, b, B.y(f) + 0.34, B.f, 1.12, f % 2 ? 1 : -1, f === top); M.lod = keep; }
      for (let f = 1; f < B.n; f++) { M.floor = f; downpipe(M, B.W - 0.16, B.y(f), B.y(f + 1)); }
      M.floor = 1; cable(M, 0.3, B.W - 0.3, B.y(1) + 0.3);
      for (const k of 'RL') party(M, B, k, { art: k === 'R' && S.STOCK, win: (c) => opening(M, c, 0.95, 0.85, 1.55, { deep: 0.15, win: SASH, trim: S.CONCRETE, trimSlot: C.STONE, head: { kind: 'flat', h: 0.2 } }) });
      back(M, B);
      M.floor = 1; M.use(S.LOOK, C.TRIM); B.wall(M, 'F'); M.run(M.lod ? band(B.g - 0.1, 0.2, 0.1) : plain(B.g - 0.14, 0.3, 0.16), 0, B.W, 1, 1);
      M.floor = B.n;
      M.use(S.PAINT, C.ROOF);
      const L = B.wall(M, 'F');
      M.run(M.lod ? plain(B.top - 0.55, 1.15, 0.72) : classic(B.top - 0.55, 1.2, 0.75), 0, L, 1, 1);
      modillions(M, L, B.top - 0.16, 0.24, 0.6, 0.61, 0.15);
      if (!M.lod) for (let s = 0.3; s < L; s += 1.22) M.box(s - 0.3, B.top - 0.48, 0.05, s + 0.3, B.top - 0.2, 0.09, 'FLRTB', 0.9);
      parapet(M, B, 0.62, { slot: C.PARTY, cap: C.STONE });
      B.wall(M, 'F');
      tank(M, B.W * 0.28, -B.D * 0.55, B.top); chimney(M, B.W * 0.8, -B.D * 0.3, B.top, 1.9); vents(M, [[B.W * 0.6, -3, 0.9, 1.0]], B.top);
    },
  },

  /** Pale stone, iron lace, a slate roof with dormers. The balconies run through on the second and the fifth. */
  boulevard: {
    bay: 2.7, nb: 5, dbay: 3.0, ds: 4, g: 4.5, f: 3.25, n: 7, min: 5, cutAt: 3, seed: 23,
    make(M, B) {
      const roof = B.n - 1, run = (f) => f === 2 || f === B.n - 2;
      const stone = (c) => {
        const o = c.f === 1 || run(c.f);
        opening(M, c, 1.18, o ? 0.1 : 0.34, o ? 2.45 : 2.15, { deep: 0.22, sill: 0, surround: { w: 0.17, out: 0.05, foot: false }, head: run(c.f) ? { kind: 'hood', h: 0.16 } : { kind: 'key', h: 0.14 }, win: { kind: 'casement', nx: 2, ny: 4, fw: 0.07 } });
        if (!run(c.f)) { const m = (c.s0 + c.s1) / 2; if (c.f === 1) balcony(M, m - 0.95, m + 0.95, c.y0 + 0.1, 0.55, { ornate: true }); else railing(M, m - 0.62, m + 0.62, c.y0 + 0.34, 0.85, 0.1, { ornate: true, ends: false }); }
      };
      bays(M, B, 'F', 5, (c) => {
        if (c.f === 0) {
          if (c.i === 0) { M.use(S.LOOK, C.BASE); shop(M, 0, c.s1 * 2, B.g, { door: 'l', awning: 1.25, lamps: false }); }
          if (c.i === 2) { M.use(S.LOOK, C.BASE); entrance(M, c.s0, c.s1, B.g, { door: 'castle', w: 1.8, h: 2.7, fan: 0, hood: 'temple', lamps: true, slot: C.WHITE, trimSlot: C.BASE }); }
          if (c.i === 3) { M.use(S.LOOK, C.BASE); shop(M, c.s0, B.W, B.g, { door: 'r', awning: 1.25 }); }
          return;
        }
        stone(c);
      }, { to: roof });
      for (let f = 1; f < roof; f++) if (run(f)) { M.floor = f; const keep = M.lod; if (!keep && f > B.hi) M.lod = 1; B.wall(M, 'F'); balcony(M, 0.25, B.W - 0.25, B.y(f) + 0.1, 0.8, { ornate: true, brackets: 10 }); M.lod = keep; }
      for (const k of 'RL') {
        bays(M, B, k, B.ds, (c) => { if (c.f === 0) { M.use(S.LOOK, C.BASE); ground(M, c); if (c.i === 1) shop(M, c.s0, c.s1 * 1.5, B.g, { door: 'none' }); else if (c.i === 2) { M.face((c.s0 + c.s1) / 2, 0, c.s1, c.y1, 0); } else opening(M, c, 1.3, 1.0, 2.2, { arch: 0.35, head: { kind: 'key', h: 0.3 }, win: { kind: 'grid', nx: 3, ny: 4 } }); } else if (c.i === 1 || c.i === 2) blank(M, c); else stone(c); }, { to: roof });
        if (M.lod < 2) { B.wall(M, k); for (let f = 1; f < roof; f++) { M.floor = f; downpipe(M, B.D * 0.5, B.y(f), B.y(f + 1), 0.06, C.ZINC); } }
      }
      back(M, B, roof);
      M.use(S.LOOK, C.TRIM);
      M.floor = 1; around(M, B, plain(B.g - 0.16, 0.34, 0.2), band(B.g - 0.1, 0.24, 0.16));
      M.floor = roof;
      const e = B.y(roof);
      around(M, B, classic(e - 0.35, 0.62, 0.5), plain(e - 0.3, 0.56, 0.5));
      for (const k of 'FRKL') { const L = B.wall(M, k); modillions(M, L, e - 0.12, 0.1, 0.38, 0.42, 0.14); }
      // The slope, steep enough to live in.
      const H = B.f + 0.1, inn = 0.95, y0 = e + 0.22, y1 = e + H;
      for (const k of 'FRKL') {
        const L = B.wall(M, k);
        M.use(S.SLATE, C.ROOF).quad([0, y0, 0], [L, y0, 0], [L - inn, y1, -inn], [inn, y1, -inn], [[0, 0], [L, 0], [L - inn, H], [inn, H]], 1);
        M.use(S.PAINT, C.ZINC);
        if (M.lod < 2) M.run([[y1 - 0.05, -inn], [y1 - 0.05, -inn + 0.14], [y1 + 0.1, -inn + 0.14], [y1 + 0.12, -inn]], inn, L - inn, 1, 1);
        const n = k === 'F' || k === 'K' ? 5 : 3;
        for (let i = 0; i < n; i++) {
          const m = (L * (i + 0.5)) / n;
          if (m < 1.3 || m > L - 1.3) continue;
          M.room = [m - 1.4, e, 2.8, 3]; M.die = (i * 41 + 7) & 255;
          const w = 0.55, a = y0 + 0.25, b = y0 + 2.0;
          M.use(S.PAINT, C.ZINC);
          M.left(m - w - 0.12, a - 0.15, b + 0.2, -0.95, -0.02); M.right(m + w + 0.12, a - 0.15, b + 0.2, -0.95, -0.02);
          if (M.lod < 2) {
            M.hole(m - w - 0.12, a - 0.15, m + w + 0.12, b + 0.2, m - w, a, m + w, b, -0.02);
            M.reveal(m - w, a, m + w, b, -0.16, -0.02);
          } else M.face(m - w - 0.12, a - 0.15, m + w + 0.12, b + 0.2, -0.02);
          window_(M, m - w, a, m + w, b, M.lod === 2 ? 0 : 0.16, { kind: 'casement', nx: 2, ny: 3 });
          M.use(S.PAINT, C.ZINC);
          M.quad([m - w - 0.25, b + 0.16, 0.08], [m + w + 0.25, b + 0.16, 0.08], [m + w + 0.2, b + 0.44, -0.95], [m - w - 0.2, b + 0.44, -0.95], 1, 1);
          M.face(m - w - 0.25, b + 0.08, m + w + 0.25, b + 0.17, 0.08);
        }
      }
      B.wall(M, 'F');
      M.use(S.METAL, C.ZINC).top(inn, -B.D + inn, B.W - inn, -inn, y1 + 0.05, 0.9);
      for (const s of [0.9, B.W - 0.9]) chimney(M, s, -B.D * 0.35, y1, 1.7, 0.7, 2.4, 2, C.WALL);
    },
  },

  /** Painted plaster with shutters, washing on a line and a tiled roof. */
  plaster: {
    bay: 2.6, nb: 4, dbay: 2.7, ds: 4, g: 3.9, f: 3.05, n: 5, min: 3, seed: 37,
    make(M, B) {
      const win = (c) => {
        const french = c.f === 1 && (c.i === 1 || c.i === 2) && c.k === 'F';
        const w = french ? opening(M, c, 1.1, 0.08, 2.3, { deep: 0.24, sill: 0, surround: { w: 0.13, out: 0.03, foot: false }, win: { kind: 'casement', nx: 2, ny: 4 } }) : opening(M, c, 1.0, 0.8, 1.55, { deep: 0.24, sill: { out: 0.1, h: 0.07 }, surround: { w: 0.11, out: 0.025, foot: false }, win: { kind: 'casement', nx: 2, ny: 3 } });
        const q = c.r();
        if (q < 0.2 && !french) { M.bit('louvre', w[0], w[1], (w[0] + w[2]) / 2, w[3], M.lod === 2 ? 0.04 : -0.08, { slot: C.ACCENT }); M.bit('louvre', (w[0] + w[2]) / 2, w[1], w[2], w[3], M.lod === 2 ? 0.04 : -0.08, { slot: C.ACCENT, flip: true }); } else shutters(M, w[0] - 0.02, w[1], w[2] + 0.02, w[3], q > 0.75 ? 0.5 : 0.05);
        if (!french && c.r() < 0.45) planter(M, w[0] - 0.05, w[2] + 0.05, w[1], 0.03);
        else if (M.lod < 2 && c.r() < 0.2) aircon(M, w[0] + 0.1, w[1] - 0.85);
      };
      bays(M, B, 'F', 4, (c) => {
        if (c.f === 0) {
          M.use(S.LOOK, C.BASE);
          if (c.i === 0) passage(M, c.s0, c.s1, B.g);
          if (c.i === 1) { opening(M, c, 1.2, 1.0, 1.8, { deep: 0.25, surround: { w: 0.15 }, win: { kind: 'grid', nx: 3, ny: 3 } }); ground(M, c); if (M.lod < 2) M.bit('bars', (c.s0 + c.s1) / 2 - 0.6, 1.0, (c.s0 + c.s1) / 2 + 0.6, 2.8, 0.05, { slot: C.IRON }); }
          if (c.i === 2) shop(M, c.s0, B.W, B.g, { door: 'r', awning: 1.0, top: 2.6, slot: C.ACCENT, board: C.DOOR });
          if (c.i === 0) ground(M, c);
          return;
        }
        win(c);
      });
      M.floor = 1; B.wall(M, 'F'); balcony(M, B.bay * 1.12, B.bay * 2.88, B.g + 0.06, 0.85, { brackets: 4, mat: S.LOOK });
      if (M.lod < 2) { M.floor = B.n - 1; B.wall(M, 'F'); M.bit('washing', B.bay * 1.15, B.y(B.n - 1) + 0.25 - 1.15, B.bay * 2.1, B.y(B.n - 1) + 0.25, 0.5); M.bit('washing', B.bay * 2.1, B.y(B.n - 1) + 0.25 - 1.15, B.bay * 1.15, B.y(B.n - 1) + 0.25, 0.49); }
      for (const k of 'RL') bays(M, B, k, B.ds, (c) => {
        if (c.f === 0) M.use(S.LOOK, C.BASE);
        if (c.f === 0) ground(M, c);
        if (c.f === 0 && c.i === 1) entrance(M, c.s0, c.s1, B.g, { door: 'castle', w: 1.3, h: 2.2, fan: 0, hood: 'none', slot: C.WHITE });
        else if (c.i % 2 === 0 || c.f === 0) { if (c.f === 0) opening(M, c, 0.9, 1.5, 1.0, { win: { kind: 'grid', nx: 2, ny: 2 } }); else win(c); } else blank(M, c);
      });
      back(M, B);
      B.wall(M, 'F');
      for (let f = 0; f < B.n; f++) { M.floor = f; downpipe(M, 0.14, B.y(f) + (f ? 0 : 0.05), B.y(f + 1), 0.05, C.CLAY, f === 0); }
      M.use(S.LOOK, C.TRIM);
      M.floor = 1; around(M, B, band(B.g - 0.12, 0.2, 0.05), null, M.lod ? 'F' : 'FRL');
      quoins(M, B, 'F', 0.6, B.top - 0.15);
      M.floor = 0; M.use(S.BLOCK, C.STONE); for (const k of 'FRL') { const L = B.wall(M, k); if (k !== 'F' && M.lod < 2) { M.run(band(0, 0.55, 0.05), 0, B.dbay + 0.4, 1, 0); M.run(band(0, 0.55, 0.05), B.dbay * 2 - 0.4, L, 0, 1); } }
      M.use(S.LOOK, C.TRIM); M.floor = B.n; around(M, B, plain(B.top - 0.3, 0.3, 0.16), band(B.top - 0.2, 0.2, 0.12), 'FK');
      pitched(M, B, 1.9, { over: 0.5 });
      B.wall(M, 'F'); chimney(M, B.W * 0.75, -B.D * 0.34, B.top + 0.9, 1.5, 0.9, 0.55, 2, C.WALL); if (M.lod < 2) dish(M, B.W * 0.3, B.top + 0.35);
    },
  },

  /** Dark brick and steel windows as high as a man can reach twice. */
  warehouse: {
    bay: 3.8, nb: 4, dbay: 3.7, ds: 4, g: 4.8, f: 3.95, n: 6, min: 4, seed: 41,
    make(M, B) {
      M.life = 2;
      const win = (c, low) => opening(M, c, 2.65, low ? 1.25 : 0.85, low ? 2.2 : 2.15, { deep: 0.26, arch: 0.34, head: { kind: 'brick', h: 0.24, arch: 0.34, out: 0.025 }, sill: { out: 0.12, h: 0.16, over: 0.1 }, trim: S.CONCRETE, trimSlot: C.STONE, win: { kind: 'grid', nx: 5, ny: 5 } });
      bays(M, B, 'F', 4, (c) => {
        if (c.f === 0) {
          M.use(S.LOOK, C.BASE); ground(M, c);
          if (c.i === 0) garage(M, c.s0, c.s1, B.g, { w: 3.0, h: 3.1 });
          else if (c.i === 1) { entrance(M, c.s0, c.s1, B.g, { door: 'steel', w: 1.15, h: 2.15, fan: 0.55, fanBars: 2, hood: 'slab', slot: C.WHITE, deep: 0.4, lamps: false }); if (M.lod < 2) gooseneck(M, c.s0 + 0.75, 3.35, 0.7); } else if (c.i === 2) win(c, true);
          else garage(M, c.s0, c.s1, B.g, { w: 3.0, h: 3.1, slot: C.ACCENT });
          return;
        }
        win(c);
      });
      for (const k of 'RL') bays(M, B, k, B.ds, (c) => {
        if (c.f === 0) { M.use(S.LOOK, C.BASE); ground(M, c); }
        if (c.f === 0 && c.i !== 2) { if (c.i === 0) win(c, true); else if (c.i === 1) garage(M, c.s0, c.s1, B.g, { w: 2.8, h: 2.9 }); else blank(M, c); } else win(c, c.f === 0);
      });
      back(M, B);
      // Piers from the ground to the parapet: they carry the floors, and the shade between the bays.
      for (const k of 'FRL') {
        const L = B.wall(M, k), n = k === 'F' ? 4 : B.ds;
        for (let f = 0; f < B.n; f++) {
          M.floor = f;
          if (M.lod === 2 && k !== 'F') continue;
          M.use(S.LOOK, f ? C.WALL : C.BASE);
          for (let i = 0; i <= n; i++) { const s = Math.min(L - 0.28, Math.max(0.28, (L * i) / n)); M.box(s - 0.28, B.y(f), 0, s + 0.28, B.y(f + 1), 0.14, 'FLR'); }
          if (M.lod === 0 && f > 1 && f <= B.hi) { M.use(S.PAINT, C.IRON); for (let i = 0; i <= n; i++) { const s = Math.min(L - 0.28, Math.max(0.28, (L * i) / n)); M.lathe(s, 0.14, [[B.y(f) + 0.02, 0.0]], 3); M.box(s - 0.16, B.y(f) - 0.03, 0.14, s + 0.16, B.y(f) + 0.03, 0.17, 'FLRTB'); M.box(s - 0.03, B.y(f) - 0.16, 0.14, s + 0.03, B.y(f) + 0.16, 0.172, 'FLRTB'); } }
        }
      }
      M.use(S.CONCRETE, C.STONE); M.floor = 1; around(M, B, band(B.g - 0.12, 0.28, 0.17), null, 'FRL');
      M.floor = B.n; M.use(S.LOOK, C.WALL); around(M, B, [[B.top - 0.5, 0], [B.top - 0.5, 0.06], [B.top - 0.36, 0.06], [B.top - 0.36, 0.12], [B.top - 0.2, 0.12], [B.top - 0.2, 0.2], [B.top, 0.2], [B.top, 0]], band(B.top - 0.3, 0.3, 0.18));
      parapet(M, B, 1.0, { cap: C.STONE });
      B.wall(M, 'F');
      M.use(S.LOOK, C.WALL).box(B.W * 0.35, B.top + 1.0, -0.28, B.W * 0.65, B.top + 1.7, 0.0, 'FLRTK');
      tank(M, B.W * 0.75, -B.D * 0.5, B.top); vents(M, [[B.W * 0.3, -4, 1.4, 1.3], [B.W * 0.5, -6, 0.9, 1.0]], B.top);
      B.wall(M, 'L'); for (let f = 0; f < B.n; f++) { M.floor = f; downpipe(M, B.dbay, B.y(f), B.y(f + 1), 0.07, C.IRON, f === 0); }
      B.wall(M, 'R'); for (let f = 0; f < B.n; f++) { M.floor = f; downpipe(M, B.dbay * 3, B.y(f), B.y(f + 1), 0.07, C.IRON, f === 0); }
    },
  },

  /** Cream and round: windows that go about the corner, three lines for speed. */
  deco: {
    bay: 3.3, nb: 4, dbay: 3.3, ds: 4, g: 4.3, f: 3.15, n: 6, min: 4, seed: 53,
    make(M, B) {
      const R = 1.65, { W, D } = B;
      const N = M.lod === 2 ? 2 : M.lod ? 3 : 6;
      const q = Math.tan(Math.PI / 8 / N);         // how a moulding is cut where two facets meet
      // One storey of a wall with a long steel window in it, from s0 to s1.
      const strip = (c, s0, s1, nx, l = 0, r = 0) => {
        const v0 = c.y0 + 0.95, v1 = c.y0 + 2.5;
        M.hole(s0, c.y0, s1, c.y1, s0 + 0.0001, v0, s1 - 0.0001, v1, 0, c.last ? 0.9 : 0);
        if (M.lod < 2) { M.quad([s0, v0, 0], [s1, v0, 0], [s1, v0, -0.16], [s0, v0, -0.16], 1, 0.8); M.quad([s0, v1, -0.16], [s1, v1, -0.16], [s1, v1, 0], [s0, v1, 0], 1, 0.4); }
        M.room = [s0, c.y0, Math.max(1.5, s1 - s0), 2.9];
        window_(M, s0, v0, s1, v1, M.lod === 2 ? 0 : 0.14, { kind: M.lod ? 'grid' : 'fixed', nx, ny: 4, fw: 0.04 });
        M.use(S.LOOK, C.TRIM);
        if (M.lod < 2) { M.run([[v0 - 0.14, 0], [v0 - 0.14, 0.09], [v0, 0.09], [v0, 0]], s0, s1, l, r); M.run([[v1, 0], [v1, 0.16], [v1 + 0.12, 0.16], [v1 + 0.12, 0]], s0, s1, l, r); } else { M.face(s0, v1, s1, v1 + 0.14, 0.05); M.face(s0, v0 - 0.14, s1, v0, 0.05); }
        if (M.lod === 0) for (const y of [v1 + 0.26, v1 + 0.38]) M.run([[y, 0], [y, 0.035], [y + 0.05, 0.035], [y + 0.05, 0]], s0, s1, l, r);
      };
      const faces = [];          // straight runs and the facets between them: [x, z, nx, nz, length, kind]
      const add = (x, z, nx, nz, L, t) => faces.push([x, z, nx, nz, L, t]);
      const bend = (cx, cz, a0) => {          // a0: the way it faces where it starts
        for (let i = 0; i < N; i++) {
          const a = a0 + (i / N) * Math.PI / 2, b = a0 + ((i + 1) / N) * Math.PI / 2;
          const p = [cx + Math.sin(a) * R, cz + Math.cos(a) * R], q = [cx + Math.sin(b) * R, cz + Math.cos(b) * R];
          const m = (a + b) / 2;
          add(p[0], p[1], Math.sin(m), Math.cos(m), Math.hypot(q[0] - p[0], q[1] - p[1]), 'c');
        }
      };
      add(-W / 2 + R, D / 2, 0, 1, W - 2 * R, 'f'); bend(W / 2 - R, D / 2 - R, 0);
      add(W / 2, D / 2 - R, 1, 0, D - R, 'r');
      add(W / 2, -D / 2, 0, -1, W, 'k');
      add(-W / 2, -D / 2, -1, 0, D - R, 'l'); bend(-W / 2 + R, D / 2 - R, -Math.PI / 2);
      const lod = M.lod;
      let along = 0;
      for (const [x, z, nx, nz, L, t] of faces) {
        M.side(x, z, nx, nz, along); along += L;
        for (let f = 0; f < B.n; f++) {
          M.floor = f; M.lod = lod === 0 && f > B.hi ? 1 : lod;
          const c = { f, y0: B.y(f), y1: B.y(f + 1), last: f === B.n - 1 };
          M.die = (f * 29 + Math.round(along * 3)) & 255;
          M.use(S.LOOK, f ? C.WALL : C.BASE);
          if (M.lod === 2 && (f || t === 'k')) M.face(0, c.y0, L, c.y1, 0);
          if (f === 0) {
            if (t === 'f') {
              const m = L / 2;
              shop(M, 0, m - 1.5, B.g, { door: 'l', pier: 0.14, slot: C.FRAME });
              M.use(S.LOOK, C.BASE); entrance(M, m - 1.5, m + 1.5, B.g, { door: 'double', w: 1.9, h: 2.5, fan: 0.5, hood: 'slab', lamps: false });
              M.use(S.LOOK, C.BASE); shop(M, m + 1.5, L, B.g, { door: 'r', pier: 0.14, slot: C.FRAME });
            } else if (t === 'c') {
              M.room = [-1, 0, 5, 3.4];
              M.face(0, 0, L, 0.55, 0); M.face(0, 3.05, L, B.g, 0); M.glass(0, 0.55, L, 3.05, 0, null, bars(1, 0, 0, 1), true);
            } else if (t === 'k') { if (M.lod < 2) M.face(0, 0, L, B.g, 0); } else { M.face(0, 0, 1.2, B.g, 0); shop(M, 1.2, 6.2, B.g, { door: 'none', slot: C.FRAME }); M.use(S.LOOK, C.BASE).face(6.2, 0, L, B.g, 0); }
            continue;
          }
          if (t === 'f') {
            const m = L / 2;
            strip(c, 0, m - 1.5, 4, q, 0); M.use(S.LOOK, C.WALL); strip(c, m + 1.5, L, 4, 0, q);
            M.use(S.LOOK, C.WALL);
            // The stair, behind a tall window between fins.
            M.hole(m - 1.5, c.y0, m + 1.5, c.y1, m - 0.75, c.y0 + 0.02, m + 0.75, c.y1 - 0.02, 0, 0);
            M.room = [m - 1.5, c.y0, 3, 3]; window_(M, m - 0.75, c.y0 + 0.02, m + 0.75, c.y1 - 0.02, M.lod === 2 ? 0 : 0.14, { kind: 'grid', nx: 4, ny: 5 });
            if (M.lod < 2) M.reveal(m - 0.75, c.y0 + 0.02, m + 0.75, c.y1 - 0.02, -0.16, 0);
            M.use(S.LOOK, C.TRIM);
            for (const s of [m - 1.3, m - 0.95, m + 0.75, m + 1.1]) M.box(s, c.y0, 0, s + 0.2, c.y1, 0.24, 'FLR');
          } else if (t === 'c') strip(c, 0, L, M.lod === 2 ? 2 : 1, q, q);
          else if (t === 'k') { if (M.lod < 2) { const e = L / 4; for (let i = 0; i < 4; i++) { M.use(S.LOOK, C.WALL); opening(M, { ...c, s0: e * i, s1: e * (i + 1) }, 1.2, 0.95, 1.5, { win: { kind: 'grid', nx: 3, ny: 4 } }); } } } else { const a = t === 'r' ? 0 : L - 4.4, b = t === 'r' ? 4.4 : L; strip(c, a, b, 5, t === 'r' ? q : 0, t === 'r' ? 0 : q); M.use(S.LOOK, C.WALL); const e = (L - 4.4) / 2; for (let i = 0; i < 2; i++) { const s0 = (t === 'r' ? 4.4 : 0) + e * i; M.use(S.LOOK, C.WALL); opening(M, { ...c, s0, s1: s0 + e }, 1.5, 0.95, 1.55, { win: { kind: 'grid', nx: 3, ny: 4 }, sill: { out: 0.06 } }); } }
        }
        M.lod = lod;
        // Head: a parapet with a rolled top, higher over the stair.
        const l = t === 'k' || t === 'l' ? 1 : q, r = t === 'r' || t === 'k' ? 1 : q;
        M.floor = B.n; const y = B.top;
        M.use(S.LOOK, C.WALL).face(0, y, L, y + 0.7, 0, 0.97);
        M.use(S.LOOK, C.TRIM).run([[y + 0.62, 0], [y + 0.62, 0.1], [y + 0.74, 0.14], [y + 0.86, 0.1], [y + 0.88, -0.25]], 0, L, l, r);
        if (M.lod < 2) M.run(band(y - 0.02, 0.12, 0.18), 0, L, l, r);
        M.floor = 1; M.run(band(B.g - 0.16, 0.22, 0.42), 0, L, l, r, 0.95);
      }
      B.wall(M, 'F'); M.floor = B.n;
      const m = W / 2, y = B.top;
      M.use(S.LOOK, C.WALL).box(m - 1.5, y, -0.5, m + 1.5, y + 1.9, 0.06, 'FLRTK');
      M.use(S.LOOK, C.TRIM); for (const s of [m - 1.3, m - 0.95, m + 0.75, m + 1.1]) M.box(s, y, 0.06, s + 0.2, y + 2.3, 0.24, 'FLRTK');
      M.use(S.PAINT, C.IRON).box(m - 0.05, y + 1.9, -0.25, m + 0.05, y + 5.4, -0.15, 'FLRK');
      M.use(S.CONCRETE, C.BLACK).top(0.5, -D, W - 0.5, -0.4, y + 0.1, 0.8);
      vents(M, [[W * 0.25, -5, 1.2, 1.1]], y);
    },
  },

  /** Nineteen sixty-something: precast concrete, loggias, a dish on every other one. */
  slab: {
    bay: 3.1, nb: 6, dbay: 3.5, ds: 3, g: 3.5, f: 2.85, n: 10, min: 6, seed: 67,
    make(M, B) {
      bays(M, B, 'F', 6, (c) => {
        const { s0, s1, y0, y1 } = c;
        if (c.f === 0) {
          M.use(S.LOOK, C.BASE); ground(M, c);
          if (c.i === 2) entrance(M, s0, s1, B.g, { door: 'double', w: 1.7, h: 2.3, fan: 0, hood: 'slab', lamps: false });
          else if (c.i === 0 || c.i === 5) garage(M, s0, s1, B.g, { w: 2.5, h: 2.5 });
          else opening(M, c, 2.1, 1.1, 1.3, { win: { kind: 'fixed', nx: 3, ny: 1 }, sill: { out: 0.05 } });
          return;
        }
        if (c.i === 1 || c.i === 4) { opening(M, c, 1.9, 0.9, 1.45, { deep: 0.16, win: { kind: 'fixed', nx: 2, ny: 1 }, sill: { out: 0.06, h: 0.05 }, trim: S.CONCRETE, trimSlot: C.STONE }); if (M.lod < 2 && c.r() < 0.4) aircon(M, s0 + 0.2, y0 + 0.12); return; }
        // A loggia: a room with its front left off.
        const a = s0 + 0.13, b = s1 - 0.13, d = -1.15, t = y1 - 0.2;
        if (M.lod === 2) {
          M.use(S.LOOK, C.WALL).face(a, y0 + 1.0, b, t, 0.02, 0.22);
          M.glass(a + 0.9, y0 + 0.9, b - 0.15, t - 0.1, 0.04, null, bars(2, 1, 0, 1));
        } else {
          const wall = () => M.use(S.LOOK, C.WALL);
          wall(); M.face(s0, y0, a, y1, 0); M.face(b, y0, s1, y1, 0); M.face(a, t, b, y1, 0, [[1], [1], [1, 0, c.last ? 0.9 : 0.2], [1, 0, c.last ? 0.9 : 0.2]]);
          M.quad([a, y0, 0], [a, y0, d], [a, t, d], [a, t, 0], 2, [[0.75], [0.35], [0.25], [0.6]]); M.quad([b, y0, d], [b, y0, 0], [b, t, 0], [b, t, d], 2, [[0.35], [0.75], [0.6], [0.25]]);
          M.quad([a, t, d], [b, t, d], [b, t, 0], [a, t, 0], 1, [[0.2], [0.2], [0.5], [0.5]]); M.quad([a, y0, 0], [b, y0, 0], [b, y0, d], [a, y0, d], 1, [[0.7], [0.7], [0.3], [0.3]]);
          M.use(S.PLASTER, C.WHITE).face(a, y0, b, t, d, [[0.4], [0.4], [0.3], [0.3]]);
          window_(M, a + 0.15, y0 + 0.08, a + 1.0, t - 0.25, -d - 0.02, { kind: 'fixed', nx: 1, ny: 1 });
          window_(M, a + 1.05, y0 + 0.85, b - 0.15, t - 0.25, -d - 0.02, { kind: 'fixed', nx: 2, ny: 1 });
          const q = c.r();
          if (q < 0.3) { M.bit('washing', a + 0.2, y0 + 1.25, b - 0.2, t - 0.15, -0.35); }
          if (c.r() < 0.45) dish(M, a + 0.45, y0 + 1.55, 0.34);
          if (c.r() < 0.35) aircon(M, b - 1.0, y0 + 0.05);
        }
        // The panel in front, in the colour somebody chose for the whole estate.
        M.use(S.PAINT, (c.i + c.f) % 3 === 0 ? C.ACCENT : C.TRIM);
        if (M.lod === 0) { M.box(a + 0.03, y0 + 0.06, 0.02, b - 0.03, y0 + 0.92, 0.07, 'FLRTBK'); M.use(S.PAINT, C.IRON).box(a, y0 + 1.0, 0.02, b, y0 + 1.05, 0.07, 'FTBK'); for (const s of [a + 0.5, (a + b) / 2, b - 0.5]) M.box(s - 0.02, y0 + 0.9, 0.03, s + 0.02, y0 + 1.02, 0.06, 'FLR'); } else M.face(a, y0 + 0.03, b, y0 + 0.98, 0.05, 0.95);
        M.use(S.CONCRETE, C.STONE); if (M.lod < 2) M.box(s0, y0 - 0.12, 0, s1, y0 + 0.05, 0.06, M.lod ? 'F' : 'FTB');
      });
      for (const k of 'RL') bays(M, B, k, B.ds, (c) => {
        if (c.f === 0) { M.use(S.LOOK, C.BASE); ground(M, c); blank(M, c); paste(M, c.s0 + 0.4, c.s1 - 0.4, 0.95, c.r); return; }
        if (c.i === 1) opening(M, c, 1.0, 0.3, 2.2, { deep: 0.14, win: { kind: 'fixed', nx: 1, ny: 3 }, sill: 0 }); else blank(M, c);
        // Joints between the cast panels.
        if (M.lod === 0) { M.use(S.PAINT, C.BLACK); M.box(c.s0 - 0.012, c.y0, 0, c.s0 + 0.012, c.y1, 0.004, 'F', 0.5); M.box(c.s0, c.y0 - 0.012, 0, c.s1, c.y0 + 0.012, 0.004, 'F', 0.5); }
      });
      back(M, B);
      parapet(M, B, 0.5, { cap: C.STONE });
      B.wall(M, 'F');
      M.use(S.LOOK, C.WALL).box(B.W * 0.4, B.top, -B.D * 0.75, B.W * 0.62, B.top + 2.6, -B.D * 0.3, 'FLRTK');
      vents(M, [[B.W * 0.2, -4, 1.0, 1.0], [B.W * 0.8, -5, 1.3, 1.2]], B.top);
      M.use(S.PAINT, C.IRON).box(B.W * 0.5, B.top + 2.6, -5, B.W * 0.5 + 0.06, B.top + 6, -4.94, 'FLRK');
    },
  },

  /** Glass from the pavement to the plant room. */
  office: {
    bay: 3.0, nb: 6, dbay: 3.0, ds: 5, g: 5.4, f: 3.6, n: 12, min: 8, seed: 79,
    make(M, B) {
      M.life = 1;
      const wall = (k, n) => {
        bays(M, B, k, n, (c) => {
          const { s0, s1, y0, y1 } = c;
          M.room = [s0 - 1.5, y0 + 0.1, 6, 3.3];
          M.die = (c.f * 37 + (c.i >> 1) * 13) & 255;
          if (c.f === 0) {
            M.room = [0, 0, B.W, B.g]; M.die = 9;
            const d = -1.4;
            if (M.lod === 2) { M.use(S.PAINT, C.BLACK).face(s0, 0, s1, B.g, 0, 0.3); M.glass(s0, 0.1, s1, B.g - 0.9, 0.03, null, bars(2, 2, 0, 1), true); } else {
              M.glass(s0, 0.08, s1, B.g - 0.6, d, null, bars(2, 2, 0, 1), true);
              M.use(S.PAINT, C.STONE).quad([s0, B.g - 0.6, d], [s1, B.g - 0.6, d], [s1, B.g - 0.6, 0], [s0, B.g - 0.6, 0], 1, [[0.35], [0.35], [0.6], [0.6]]);
              M.use(S.LOOK, C.BASE).top(s0, d, s1, 0, 0.03, 0.6);
              if (M.lod === 0) for (const q of [0.25, 0.75]) M.use(S.LAMP, C.WHITE).quad([s0 + 3 * q - 0.1, B.g - 0.61, -0.8], [s0 + 3 * q + 0.1, B.g - 0.61, -0.8], [s0 + 3 * q + 0.1, B.g - 0.61, -0.6], [s0 + 3 * q - 0.1, B.g - 0.61, -0.6], 1, [1, 0, 0, 1]);
            }
            M.use(S.PAINT, C.TRIM).box(s0, B.g - 0.6, 0, s1, B.g, 0.06, 'FTB');
            return;
          }
          const sp = 0.82;
          M.use(S.PAINT, C.BLACK).face(s0, y0, s1, y0 + sp, 0.0, 0.55);
          M.glass(s0, y0 + sp, s1, y1, 0.0, null, bars(2, 1, 0, 0));
          M.use(S.PAINT, C.TRIM);
          if (M.lod < 2) { M.box(s0, y0 + sp - 0.04, 0, s1, y0 + sp + 0.04, 0.09, M.lod ? 'F' : 'FTB'); M.box(s0, y0 - 0.05, 0, s1, y0 + 0.05, 0.09, M.lod ? 'F' : 'FTB'); }
          for (const s of [s0, s0 + 1.5]) M.box(s - 0.035, y0, 0, s + 0.035, y1, M.lod === 2 ? 0.08 : 0.26, M.lod === 2 ? 'F' : 'FLR');
        });
        const L = B.wall(M, k);
        M.floor = 0;
        for (let i = 0; i <= n / 2; i++) { const s = Math.min(L - 0.4, Math.max(0.4, (L * i) / (n / 2))); M.use(S.LOOK, C.BASE).box(s - 0.4, 0, -0.9, s + 0.4, B.g - 0.6, -0.05, 'FLR', 0.9); }
      };
      wall('F', 6); wall('R', 5); wall('K', 6); wall('L', 5);
      M.floor = 0; B.wall(M, 'F');
      M.use(S.PAINT, C.TRIM).box(B.W / 2 - 2.2, 3.5, 0, B.W / 2 + 2.2, 3.68, 1.5, 'FLRTB', 0.95);
      if (M.lod === 0) { M.use(S.LAMP, C.WHITE).quad([B.W / 2 - 2, 3.49, 0.2], [B.W / 2 + 2, 3.49, 0.2], [B.W / 2 + 2, 3.49, 0.3], [B.W / 2 - 2, 3.49, 0.3], 1, [1, 0, 0, 1]); M.use(S.PAINT, C.ZINC); for (const s of [-1.05, -0.02, 1.0]) M.box(B.W / 2 + s, 0.05, -1.4, B.W / 2 + s + 0.05, 2.6, -1.3, 'FLR'); M.box(B.W / 2 - 1.05, 2.55, -1.4, B.W / 2 + 1.05, 2.65, -1.3, 'FTB'); }
      parapet(M, B, 1.1, { mat: S.PAINT, slot: C.TRIM, cap: C.TRIM, over: 0.28 });
      B.wall(M, 'F'); M.use(S.METAL, C.ZINC).box(3, B.top, -B.D + 3, B.W - 3, B.top + 2.8, -3, 'FLRTK');
      vents(M, [[4.5, -B.D / 2, 1.8, 3.9], [B.W - 5, -B.D / 2, 1.4, 3.6]], B.top);
    },
  },

  /** One room wide and older than all the rest, with a stepped gable to the street. */
  narrow: {
    bay: 1.95, nb: 3, dbay: 3.3, ds: 3, g: 3.9, f: 3.05, n: 5, min: 4, seed: 83,
    make(M, B) {
      bays(M, B, 'F', 3, (c) => {
        if (c.f === 0) {
          M.use(S.LOOK, C.BASE);
          if (c.i === 0) { ground(M, c); entrance(M, 0, c.s1, B.g, { door: 'town', w: 1.15, h: 2.5, fan: 0.4, hood: 'temple', lamps: false }); }
          if (c.i === 1) shop(M, c.s0, B.W, B.g, { door: 'none', slot: C.DOOR, awning: 0 });
          return;
        }
        opening(M, c, 1.06, 0.55, 1.95, { deep: 0.14, win: { kind: 'sash', nx: 3, ny: 4, fw: 0.07 }, head: { kind: 'flat', h: 0.2 }, sill: { out: 0.1 } });
      });
      for (const k of 'RL') party(M, B, k, { breast: false, door: false, win: (c) => (c.i === 2 ? blank(M, c) : opening(M, c, 0.8, 1.0, 1.3, { win: { kind: 'sash', nx: 2, ny: 2 }, head: { kind: 'flat', h: 0.16 }, trim: S.CONCRETE, trimSlot: C.STONE })) });
      back(M, B);
      B.wall(M, 'F');
      for (let f = 1; f < B.n; f++) { M.floor = f; if (M.lod < 2 && f <= B.hi) { M.use(S.PAINT, C.IRON); for (const s of [B.bay, B.bay * 2]) { M.box(s - 0.02, B.y(f) - 0.25, 0, s + 0.02, B.y(f) + 0.25, 0.03, 'FLR'); } } downpipe(M, B.W - 0.1, B.y(f), B.y(f + 1), 0.045, C.ZINC); }
      M.use(S.LOOK, C.TRIM); M.floor = 1; M.run(M.lod ? band(B.g - 0.08, 0.2, 0.12) : plain(B.g - 0.12, 0.28, 0.18), 0, B.W, 1, 1);
      // The gable: five steps up to a little pediment, and a beam to hoist furniture from.
      M.floor = B.n;
      const y = B.top, W = B.W;
      const st = [[0, 1.0], [0.75, 1.9], [1.5, 2.9], [2.1, 3.9]];
      st.forEach(([s, h], i) => {
        const y0 = i ? y + st[i - 1][1] : y;
        M.use(S.LOOK, C.WALL);
        if (i === 1 && M.lod < 2) { M.room = [s, y, W - 2 * s, 3]; M.face(s, y0, W - s, y + h, 0); } else M.face(s, y0, W - s, y + h, 0);
        M.left(s, y0, y + h, -0.4, 0); M.right(W - s, y0, y + h, -0.4, 0);
        M.quad([W - s, y0, -0.4], [s, y0, -0.4], [s, y + h, -0.4], [W - s, y + h, -0.4], 0, 0.9);
        M.use(S.LOOK, C.TRIM);
        const nx = i < 3 ? st[i + 1][0] : W / 2;
        M.box(s - 0.07, y + h, -0.46, nx + 0.05, y + h + 0.13, 0.08, M.lod === 2 ? 'FLT' : 'FLRTBK'); M.box(W - nx - 0.05, y + h, -0.46, W - s + 0.07, y + h + 0.13, 0.08, M.lod === 2 ? 'FRT' : 'FLRTBK');
      });
      M.room = [0, y, W, 3]; M.die = 77;
      const m = W / 2;
      window_(M, m - 0.45, y + 0.5, m + 0.45, y + 1.85, M.lod === 2 ? 0 : -0.03, { kind: 'casement', nx: 2, ny: 3 });
      surround(M, m - 0.45, y + 0.5, m + 0.45, y + 1.85, { w: 0.12, out: 0.09 });
      M.use(S.PAINT, C.WOOD).box(m - 0.07, y + 2.35, 0, m + 0.07, y + 2.55, 0.9, 'FLRTB');
      pitched(M, B, 3.1, { over: 0.0, gable: C.PARTY, gutter: false });
    },
  },

  /** A picture house. The boards over its doors are lit, and there is nothing on them. */
  cinema: {
    bay: 3.2, nb: 5, dbay: 4.0, ds: 4, g: 4.9, f: 3.5, n: 4, min: 4, seed: 97,
    make(M, B) {
      const { W } = B;
      const near = M.lod === 0;
      M.life = 2;
      bays(M, B, 'F', 5, (c) => {
        const { s0, s1, y0, y1 } = c;
        if (c.f === 0) {
          M.use(S.GLAZED, C.BASE);
          if (c.i === 0 || c.i === 4) {
            if (M.lod < 2 || true) M.face(s0, 0, s1, B.g, 0);
            M.use(S.PAINT, C.TRIM);
            const m = (s0 + s1) / 2;
            for (const q of [-0.68, 0.68]) { M.box(m + q - 0.55, 0.85, 0, m + q + 0.55, 2.35, 0.08, M.lod === 2 ? 'F' : 'FLRTB'); M.bit(`poster${(c.i + (q > 0 ? 1 : 0)) % 5}`, m + q - 0.48, 0.92, m + q + 0.48, 2.28, 0.088, { slot: C.STONE, ao: 0.85 }); }
            return;
          }
          const d = -1.6, t = 3.0;
          if (M.lod === 2) { M.face(s0, t, s1, B.g, 0); M.glass(s0, 0, s1, t, 0, null, bars(4, 1, 0, 1), true); return; }
          M.face(s0, t, s1, B.g, 0);
          M.use(S.PAINT, C.STONE).quad([s0, t, d], [s1, t, d], [s1, t, 0], [s0, t, 0], 1, [[0.5], [0.5], [0.6], [0.6]]);
          M.use(S.LOOK, C.BASE).top(s0, d, s1, 0, 0.03, 0.6);
          if (c.i === 1) M.use(S.GLAZED, C.BASE).left(s0, 0, t, d, 0, 0.6) && M.quad([s0, 0, 0], [s0, 0, d], [s0, t, d], [s0, t, 0], 2, 0.6);
          if (c.i === 3) M.use(S.GLAZED, C.BASE).quad([s1, 0, d], [s1, 0, 0], [s1, t, 0], [s1, t, d], 2, 0.6);
          M.room = [0, 0, W, 3.2]; M.die = 21;
          M.glass(s0, 0.05, s1, t, d, null, bars(4, 1, 0, 1), true);
          M.use(S.PAINT, C.DOOR);
          if (near) for (let i = 0; i < 4; i++) { const s = s0 + 0.8 * i; M.box(s, 0, d, s + 0.1, t, d + 0.07, 'FLR', 0.7); M.box(s + 0.1, 0.05, d, s + 0.8, 0.35, d + 0.05, 'FT', 0.6); M.box(s + 0.1, 2.25, d, s + 0.8, 2.37, d + 0.06, 'FTB', 0.7); M.use(S.PAINT, C.CLAY).box(s + 0.2, 1.0, d + 0.05, s + 0.7, 1.05, d + 0.1, 'FTB'); M.use(S.PAINT, C.DOOR); }
          if (near) for (let i = 0; i < 4; i++) for (const o of [-1.2, -0.6]) M.use(S.LAMP, C.WHITE).quad([s0 + 0.35 + i * 0.8, t - 0.01, o], [s0 + 0.5 + i * 0.8, t - 0.01, o], [s0 + 0.5 + i * 0.8, t - 0.01, o + 0.15], [s0 + 0.35 + i * 0.8, t - 0.01, o + 0.15], 1, [1, 0, 0, 1]);
          return;
        }
        if (c.i === 2) {
          // The middle: tall glass between fins.
          M.hole(s0, y0, s1, y1, s0 + 0.5, y0 + 0.01, s1 - 0.5, y1 - 0.01);
          M.room = [s0, y0, 3.2, 3.2];
          window_(M, s0 + 0.5, y0 + 0.01, s1 - 0.5, y1 - 0.01, M.lod === 2 ? 0 : 0.2, { kind: 'grid', nx: 5, ny: 5 });
          if (M.lod < 2) M.reveal(s0 + 0.5, y0 + 0.01, s1 - 0.5, y1 - 0.01, -0.22, 0);
        } else if (c.i === 0 || c.i === 4) opening(M, c, 1.5, 0.9, 1.7, { deep: 0.18, win: { kind: 'grid', nx: 3, ny: 4 }, sill: { out: 0.06 }, head: { kind: 'flat', h: 0.14, out: 0.1 } });
        else {
          blank(M, c);
          M.use(S.LOOK, C.TRIM); if (M.lod < 2) for (let j = 0; j < 4; j++) M.box(s0, y0 + 0.3 + j * 0.85, 0, s1, y0 + 0.42 + j * 0.85, 0.05, 'FTB');
        }
        M.use(S.LOOK, C.TRIM);
        if (c.i === 2) for (const s of [s0 - 0.25, s0 + 0.15, s1 - 0.4, s1]) M.box(s, y0, 0, s + 0.25, y1, 0.42, 'FLR');
      });
      // The canopy, with its blank white boards and a row of bulbs.
      M.floor = 0; B.wall(M, 'F');
      const a = B.bay * 0.85, b = B.bay * 4.15, y = 3.35, h = 0.95, o = 1.7;
      M.use(S.PAINT, C.ACCENT); M.box(a, y, 0, b, y + 0.12, o, 'FLRB', 0.8); M.box(a, y + h - 0.12, 0, b, y + h, o, 'FLRT', 0.95);
      M.use(S.LAMP, C.WHITE); M.face(a + 0.02, y + 0.12, b - 0.02, y + h - 0.12, o - 0.04, [0.9, 0, 0, 0.5]); M.left(a + 0.04, y + 0.12, y + h - 0.12, 0, o - 0.04, [0.9, 0, 0, 0.5]); M.right(b - 0.04, y + 0.12, y + h - 0.12, 0, o - 0.04, [0.9, 0, 0, 0.5]);
      M.use(S.PAINT, C.ACCENT);
      if (M.lod < 2) { const n = 6; for (let i = 0; i <= n; i++) { const s = a + ((b - a) * i) / n; M.box(s - 0.04, y + 0.1, o - 0.06, s + 0.04, y + h - 0.1, o + 0.01, M.lod ? 'F' : 'FLR'); } for (const yy of [y + 0.4, y + 0.66]) if (near) M.box(a, yy - 0.012, o - 0.03, b, yy + 0.012, o - 0.005, 'FTB'); }
      if (M.lod < 2) { M.use(S.LAMP, C.CLAY); const n = near ? 44 : 22; for (let i = 0; i < n; i++) { const s = a + ((b - a) * (i + 0.5)) / n; for (const yy of near ? [y + 0.06, y + h - 0.06] : [y + 0.06]) M.box(s - 0.045, yy - 0.045, o, s + 0.045, yy + 0.045, o + 0.05, near ? 'FTB' : 'F', [1, 0, 0, 1].corners ? 1 : 1); } }
      // And the blade above it, lit from inside, without a name.
      M.floor = 1; const x = B.bay * 4.45, y2 = B.top + 1.6;
      M.use(S.PAINT, C.ACCENT).box(x - 0.16, B.g + 0.5, 0.25, x + 0.16, y2, 1.45, 'FLRTBK');
      M.use(S.LAMP, C.WHITE);
      for (let i = 0; i < 6; i++) { const p = B.g + 0.8 + i * ((y2 - B.g - 1.3) / 6), q = p + (y2 - B.g - 1.3) / 6 - 0.12; M.left(x - 0.165, p, q, 0.4, 1.3, [0.9, 0, 0, 0.45]); M.right(x + 0.165, p, q, 0.4, 1.3, [0.9, 0, 0, 0.45]); }
      for (const k of 'RL') bays(M, B, k, B.ds, (c) => {
        if (c.f === 0) { ground(M, c); if (c.i === 2 && M.lod < 2) { entrance(M, c.s0, c.s1, B.g, { door: 'steel', w: 1.1, h: 2.1, fan: 0, hood: 'slab', slot: C.WHITE, lamps: false }); return; } }
        if (c.f === 2 && c.i % 2) opening(M, c, 1.4, 1.0, 1.4, { win: { kind: 'grid', nx: 3, ny: 3 } }); else blank(M, c);
        if (c.f === 0 && c.i !== 2) paste(M, c.s0 + 0.5, c.s1 - 0.5, 0.95, c.r);
        M.use(S.LOOK, C.PARTY); if (c.i < 4) M.box(c.s1 - 0.3, c.y0, 0, c.s1 + (c.i < 3 ? 0.3 : 0), c.y1, 0.2, 'FLR');
      }, { slot: C.PARTY });
      back(M, B);
      M.floor = B.n; M.use(S.LOOK, C.TRIM); around(M, B, plain(B.top - 0.3, 0.5, 0.3), band(B.top - 0.2, 0.35, 0.25), 'F');
      parapet(M, B, 0.8, { cap: C.TRIM });
      B.wall(M, 'F');
      const m = W / 2;
      for (const [w, t] of [[7.0, 1.5], [4.4, 2.4], [2.0, 3.2]]) { M.use(S.LOOK, C.WALL).box(m - w / 2, B.top + 0.8, -0.35, m + w / 2, B.top + t, 0.02, 'FLRK'); M.use(S.LOOK, C.TRIM).box(m - w / 2 - 0.05, B.top + t, -0.4, m + w / 2 + 0.05, B.top + t + 0.14, 0.1, 'FLRTBK'); }
      vents(M, [[4, -6, 1.6, 1.6], [W - 4, -8, 1.2, 1.4]], B.top);
    },
  },

  /** Yellow brick, bay windows two storeys high, a slate roof and a railing. */
  terrace: {
    bay: 3.05, nb: 3, dbay: 2.9, ds: 4, g: 3.7, f: 3.1, n: 4, min: 3, cutAt: 2, seed: 101,
    make(M, B) {
      const sash = (c, w = 1.05) => opening(M, c, w, 0.75, 1.8, { deep: 0.13, win: { kind: 'sash', nx: 2, ny: 1 }, head: { kind: 'key', h: 0.24, arch: 0 }, sill: { brackets: true } });
      // Three windows standing out of the wall in a half hexagon.
      const oriel = (c, base) => {
        const m = (c.s0 + c.s1) / 2, W = 1.25, P = 0.72, w = 0.62;
        const y0 = c.y0, y1 = c.y1, v0 = y0 + (base ? 0.85 : 0.75), v1 = v0 + (base ? 1.95 : 1.8);
        if (M.lod < 2) { M.face(c.s0, y0, m - W, y1, 0); M.face(m + W, y0, c.s1, y1, 0); } else if (!c.f) M.face(c.s0, y0, c.s1, y1, 0);
        const keep = [M.ox, M.oz, M.nx, M.nz, M.along];
        const at = (s, o) => [keep[0] + s * keep[3] + o * keep[2], keep[1] - s * keep[2] + o * keep[3]];
        const pts = [[m - W, 0], [m - w, P], [m + w, P], [m + W, 0]];
        for (let i = 0; i < 3; i++) {
          const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const ds = (b[0] - a[0]) / L, dd = (b[1] - a[1]) / L;       // along the wall and out of it
          const p = at(a[0], a[1]);
          // Its outward normal in the plan, turned from the wall's own.
          M.side(p[0], p[1], keep[2] * ds - keep[3] * dd, keep[3] * ds + keep[2] * dd, keep[4] + a[0]);
          M.room = [-1.2, y0, 3.4, 2.9];
          const e = i === 1 ? 0.13 : 0.12;
          M.use(S.LOOK, C.TRIM);
          M.hole(0, y0, L, y1, e, v0, L - e, v1, 0);
          if (M.lod === 2) M.face(0, y0, L, y1, 0);
          M.reveal(e, v0, L - e, v1, -0.1, 0);
          window_(M, e, v0, L - e, v1, M.lod === 2 ? 0 : 0.08, { kind: 'sash', nx: i === 1 ? 2 : 1, ny: 1 });
          M.use(S.LOOK, C.TRIM);
          M.run(M.lod ? band(y1 - 0.2, 0.2, 0.09) : [[y1 - 0.34, 0], [y1 - 0.34, 0.03], [y1 - 0.2, 0.05], [y1 - 0.12, 0.13], [y1 - 0.04, 0.13], [y1, 0]], -0.05, L + 0.05, 0, 0);
          if (M.lod < 2) M.box(0, v0 - 0.1, 0, L, v0, 0.07, 'FTB');
          if (M.lod === 0) M.box(0.14, y0 + 0.16, 0, L - 0.14, v0 - 0.22, 0.03, 'FLRTB');
        }
        M.side(keep[0], keep[1], keep[2], keep[3], keep[4]);
        if (c.f === 1) { M.use(S.SLATE, C.ROOF); const y = y1; for (let i = 0; i < 3; i++) { const a = pts[i], b = pts[i + 1]; const q = (p) => [m + (p[0] - m) * 1.07, y, p[1] * 1.1]; M.quad(q(a), q(b), [m + (b[0] - m) * 0.8, y + 0.62, 0], [m + (a[0] - m) * 0.8, y + 0.62, 0], 0, 1); } }
      };
      bays(M, B, 'F', 3, (c) => {
        if (c.i < 2 && c.f < 2) { oriel(c, c.f === 0); return; }
        if (c.f === 0) { ground(M, c); entrance(M, c.s0, c.s1, B.g, { door: 'town', w: 1.15, h: 2.3, fan: 0.4, hood: 'temple', lamps: false }); return; }
        sash(c);
      });
      for (const k of 'RL') party(M, B, k, { art: k === 'L' && S.STOCK, win: (c) => sash(c, 0.9) });
      back(M, B);
      B.wall(M, 'F');
      M.use(S.LOOK, C.TRIM); M.floor = 2; M.run(M.lod ? band(B.y(2) - 0.1, 0.2, 0.06) : plain(B.y(2) - 0.1, 0.22, 0.1), 0, B.W, 1, 1);
      for (let f = 0; f < B.n; f++) { M.floor = f; downpipe(M, B.W - 0.12, B.y(f), B.y(f + 1), 0.05, C.IRON, f === 0); }
      M.floor = B.n; M.use(S.LOOK, C.TRIM); M.run(M.lod ? plain(B.top - 0.35, 0.4, 0.3) : classic(B.top - 0.45, 0.5, 0.34), 0, B.W, 1, 1); modillions(M, B.W, B.top - 0.28, 0.12, 0.24, 0.4, 0.1);
      pitched(M, B, 2.6, { over: 0.3, gable: C.PARTY });
      B.wall(M, 'R'); chimney(M, B.D * 0.5, 0.34, B.top, 4.1, 1.8, 0.8, 5); B.wall(M, 'L'); chimney(M, B.D * 0.5, 0.34, B.top, 4.1, 1.8, 0.8, 5);
    },
  },

  /** What they build now: pale brick, big dark windows, a balcony behind glass, a metal hat. */
  infill: {
    bay: 3.3, nb: 4, dbay: 3.2, ds: 4, g: 4.3, f: 3.0, n: 8, min: 5, seed: 113,
    make(M, B) {
      const hat = B.n - 1;
      const big = (c, w, shift) => opening(M, c, w, 0.25, 2.3, { deep: 0.25, shift, sill: { out: 0.03, h: 0.04, over: 0 }, trim: S.PAINT, trimSlot: C.FRAME, win: { kind: 'fixed', nx: w > 2 ? 2 : 1, ny: 1, fw: 0.07 } });
      bays(M, B, 'F', 4, (c) => {
        if (c.f === 0) {
          M.use(S.LOOK, C.BASE);
          if (c.i === 0) { ground(M, c); entrance(M, c.s0, c.s1, B.g, { door: 'double', w: 1.6, h: 2.4, fan: 0.5, fanBars: 1, hood: 'slab', lamps: false, slot: C.FRAME }); }
          if (c.i === 1) shop(M, c.s0, B.W, B.g, { door: 'c', slot: C.FRAME, board: C.FRAME, pier: 0.2, top: 3.2 });
          return;
        }
        if (c.i % 3 === 0) { big(c, 2.25, 0); if (M.lod < 2) { const m = (c.s0 + c.s1) / 2; M.use(S.PAINT, C.FRAME).box(m - 1.1, c.y0 + 1.12, 0.02, m + 1.1, c.y0 + 1.16, 0.06, 'FTB'); if (M.lod === 0) for (const s of [-1.1, 0, 1.08]) M.box(m + s, c.y0 + 0.15, 0.02, m + s + 0.03, c.y0 + 1.14, 0.05, 'FLR'); } } else {
          big(c, 1.5, c.i === 1 ? -0.5 : 0.5);
          if (c.f % 2 && c.i === 1) { const a = c.s0 + 0.3, b = c.s1 + 3.0; M.use(S.CONCRETE, C.STONE).box(a, c.y0 + 0.05, 0, b, c.y0 + 0.24, 1.3, 'FLRTB'); railing(M, a + 0.05, b - 0.05, c.y0 + 0.24, 1.0, 1.24, { slot: C.FRAME }); if (c.r() < 0.5 && M.lod < 2) planter(M, a + 0.3, a + 1.5, c.y0 + 0.26, 0.9); }
        }
      }, { to: hat });
      for (const k of 'RL') bays(M, B, k, B.ds, (c) => {
        if (c.f === 0) { M.use(S.LOOK, C.BASE); ground(M, c); }
        if (c.i === 1 || (c.i === 3 && c.f)) big(c, 1.5, 0); else blank(M, c);
      }, { to: hat });
      back(M, B, hat);
      M.floor = hat; const y = B.y(hat);
      M.use(S.PAINT, C.FRAME); around(M, B, band(y - 0.02, 0.14, 0.05));
      for (const k of 'FRKL') {
        const L = B.wall(M, k), e = 0.7, n = k === 'F' || k === 'K' ? 4 : 3;
        M.use(S.METAL, C.ROOF).face(e, y, L - e, y + B.f, -e, 0.97);
        M.room = [0, y, 4, 2.8];
        if (k !== 'K') for (let i = 0; i < n; i++) { const s = (L * (i + 0.5)) / n; M.die = i * 51 + 9; window_(M, s - 0.9, y + 0.15, s + 0.9, y + 2.4, M.lod === 2 ? e - 0.0 : e - 0.03, { kind: 'fixed', nx: 2, ny: 1 }); }
        if (k === 'F') railing(M, 0.1, L - 0.1, y + 0.12, 1.0, -0.06, { slot: C.FRAME, ends: false });
      }
      M.floor = B.n; B.wall(M, 'F'); M.use(S.PAINT, C.FRAME).box(0.5, B.top, -B.D + 0.5, B.W - 0.5, B.top + 0.22, -0.5, 'FLRTBK'); M.use(S.CONCRETE, C.STONE).top(0, -B.D, B.W, 0, y + 0.13, 0.9);
      vents(M, [[4, -6, 1.2, 1.2], [8, -7, 1.6, 0.9]], B.top + 0.2);
    },
  },

  /** A workshop: brick to the sill, corrugated iron above, and three doors a lorry fits through. */
  workshop: {
    bay: 4.1, nb: 3, dbay: 3.8, ds: 4, g: 4.7, f: 3.4, n: 2, min: 2, seed: 127,
    make(M, B) {
      M.life = 2;
      bays(M, B, 'F', 3, (c) => {
        if (c.f === 0) { M.use(S.LOOK, C.BASE); ground(M, c); if (c.i === 1) { entrance(M, c.s0, c.s1, B.g, { door: 'steel', w: 1.1, h: 2.15, shift: -0.9, fan: 0, hood: 'slab', slot: C.WHITE, deep: 0.35, lamps: false }); if (M.lod < 2) { const s = c.s0 + 2.1; M.room = [c.s0, 0, 4, 3.4]; M.use(S.PAINT, C.IRON).box(s, 1.1, 0, s + 1.6, 2.5, 0.05, 'FLRTB'); window_(M, s + 0.07, 1.17, s + 1.53, 2.43, -0.055, { kind: 'grid', nx: 4, ny: 3 }); aircon(M, s + 0.4, 2.9); } } else garage(M, c.s0, c.s1, B.g, { w: 3.5, h: 3.4, slot: c.i ? C.ACCENT : C.DOOR }); return; }
        opening(M, c, 2.9, 1.0, 1.3, { deep: 0.1, win: { kind: 'grid', nx: 6, ny: 2 }, sill: { out: 0.06 }, trim: S.PAINT, trimSlot: C.ZINC });
      });
      for (const k of 'RL') bays(M, B, k, B.ds, (c) => {
        if (c.f === 0) { M.use(S.LOOK, C.BASE); ground(M, c); }
        if (c.f === 1 || c.i % 2) opening(M, c, 2.2, c.f ? 1.0 : 1.5, 1.3, { deep: 0.12, win: { kind: 'grid', nx: 5, ny: 3 }, sill: { out: 0.06 }, trim: S.CONCRETE, trimSlot: C.STONE }); else blank(M, c);
      });
      back(M, B);
      M.floor = 1; M.use(S.PAINT, C.ZINC); around(M, B, [[B.g - 0.1, 0], [B.g - 0.1, 0.12], [B.g + 0.02, 0.12], [B.g + 0.12, 0]], null, 'FRL');
      B.wall(M, 'F'); for (const s of [0.12, B.W - 0.12]) for (let f = 0; f < 2; f++) { M.floor = f; downpipe(M, s, B.y(f), B.y(f + 1), 0.07, C.ZINC, !f); }
      pitched(M, B, 2.2, { over: 0.25, mat: S.METAL, gable: C.WALL });
      B.wall(M, 'F'); M.floor = B.n; vents(M, [[B.W * 0.3, -B.D / 2, 0.9, 3.0], [B.W * 0.7, -B.D / 2, 0.9, 3.0]], B.top);
    },
  },
};

/** The side nobody paid for: small windows, pipes, the same brick. */
function back(M, B, to = B.n) {
  bays(M, B, 'K', B.nb, (c) => {
    if (c.f === 0) { ground(M, c); if (c.i === 1) { entrance(M, c.s0, c.s1, B.g, { door: 'steel', w: 1.0, h: 2.1, fan: 0, hood: 'none', slot: C.WHITE, lamps: false, deep: 0.3 }); return; } }
    if (c.f === 0 && c.i % 2) { blank(M, c); return; }
    opening(M, c, Math.min(1.1, c.s1 - c.s0 - 0.9), c.f ? 0.9 : 1.6, 1.45, { deep: 0.14, trim: S.CONCRETE, trimSlot: C.STONE, head: { kind: 'flat', h: 0.18, out: 0.015 }, win: SASH });
  }, { slot: C.PARTY, to });
  if (M.lod < 2) { B.wall(M, 'K'); for (let f = 0; f < to; f++) { M.floor = f; downpipe(M, B.bay, B.y(f), B.y(f + 1), 0.06, C.IRON, f === 0); } }
}

/**
 * Builds one kind at one distance.
 * @param {number} hi  the highest storey that gets real frames and railings when near:
 *   from the street nobody sees the fifth floor well enough to miss them
 */
export function raise(name, lod, { fine = false, hi = 3 } = {}) {
  const B = frame(KINDS[name]);
  B.hi = hi;
  const M = new Mason(lod, fine);
  B.make(M, B);
  return { M, B };
}
