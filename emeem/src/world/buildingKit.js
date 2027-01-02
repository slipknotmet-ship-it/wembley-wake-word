/**
 * world/buildingKit.js - the mason's yard: every part a house is put together from.
 *
 * Everything is built on a facade: `s` metres to the right along the wall, `y` up,
 * `o` out of it toward the street (negative is into the house). side() says where
 * that wall stands, and the same window then goes into the front, the flank or the
 * back without knowing which.
 *
 * There are three ways to build a part and `lod` says which:
 *   0  near:   frames, sills, reveals and railings are all really there
 *   1  middle: openings still have depth, but frames and bars are drawn on the glass
 *   2  far:    a wall with flat windows on it
 * The glass draws its own bars in 1 and 2 (buildingSkin.js) at the very measures the
 * real ones have in 0, which is why nobody sees a house change as you come closer.
 *
 * A vertex carries, besides place and normal:
 *   uv     metres on the wall, or a place in the picture of parts, or 0..1 on a pane
 *   aKind  what it is made of, which of the house's colours it wears, which floor it
 *          belongs to, and on glass who is behind it: 0 a home, 1 an office, 2 a hall
 *   aDirt  how open to the sky it is, rain streaks, soot, glow after dark. On glass:
 *          where the pane lies in the room behind it
 *   aWin   on glass: how big that room is, a die for what is in it, the bars. On stone and
 *          paint: what lights the snow on it after dark, see WARM
 *   aLip   SNOW ON LEDGES. The houses are built once, and in winter a hand of snow lies on
 *          every sill, step and cornice of them: with a thickness, for a white line is all
 *          you see of it from the street. So a vertex on the upper edge of a ledge says how
 *          deep the snow on it may get, and is lifted by that; one at the foot of the side
 *          beneath says how far below the edge it is. What the skin gets in between is the
 *          height over the stone: from nought up it is snow. Not one triangle more.
 */

/** Tiling surfaces, in the order of WALLS in tools/bake-city.py. Six of them are brick. */
export const S = { RED: 0, STOCK: 1, DARK: 2, CLINK: 3, ASHLAR: 4, PLASTER: 5, CLAP: 6, SHINGLE: 7, CONCRETE: 8, METAL: 9, WORN: 10, SLATE: 11, BLOCK: 12, WASH: 13,
  LOOK: 16,        // whichever surface this house wears in that colour slot
  PAINT: 32, GLASS: 33, SHOP: 34, BITS: 35, CLOTH: 36, LAMP: 37, SIGN: 38, MIRROR: 39, GILT: 40, DRIFT: 41 };
/** Colour slots. The first ten are dealt out per house, the rest are the same for all. */
export const C = { WALL: 0, BASE: 1, TRIM: 2, FRAME: 3, DOOR: 4, IRON: 5, ACCENT: 6, ROOF: 7, PARTY: 8, COPPER: 9, STONE: 10, BLACK: 11, WHITE: 12, CLAY: 13, ZINC: 14, WOOD: 15 };
/** aLip, in one signed byte: so many metres of snow on top; so many metres under the edge; and where a fire keeps it bare. */
const DEEP = (d) => Math.max(1, Math.min(126, Math.round(d / 0.0015)));
const DROP = (h) => -Math.max(1, Math.min(126, Math.round(Math.sqrt(Math.max(0, h) / 0.002))));
export const BARE = -1;
/** How much stays lying on something so wide, and so far under a roof. */
export const holds = (w, ao = 1) => Math.min(0.13, 0.02 + 0.38 * w) * Math.max(0, Math.min(1, (ao - 0.35) / 0.4));
/** The four corners of a side whose upper edge has snow d deep on it: lower left, lower right, upper right, upper left. */
export const lips = (d, h0, h1 = h0) => (d > 0.004 ? [DROP(h0), DROP(h1), DEEP(d), DEEP(d)] : null);
export const lids = (d) => (d > 0.004 ? [DEEP(d), DEEP(d), DEEP(d), DEEP(d)] : null);
/** aWin of a ledge: lit by the window with this die when that is lit, or by a lamp that always is, 0..1. */
export const WARM = { pane: (die) => [1, 0, die & 255, 0], lamp: (k) => [0, Math.round(k * 255), 0, 0] };

/** Who is behind a pane. OLD is a home whose windows kept some of their first glass, which the sun has turned violet. */
export const LIFE = { HOME: 0, OFFICE: 1, HALL: 2, OLD: 3, CHURCH: 4, BAR: 5 };

/** The picture of parts, 2048 x 1024: x, y, width, height from the top left. */
export const BITS = { six: [0, 0, 168, 380], four: [170, 0, 168, 380], double: [340, 0, 268, 380], shopdoor: [610, 0, 168, 380], steel: [780, 0, 176, 380], roller: [958, 0, 300, 380], louvre: [1260, 0, 124, 380], board: [1386, 0, 150, 380],
  scroll: [1538, 0, 192, 188], bars: [1732, 0, 192, 188], curl: [1538, 190, 192, 188], lace: [1732, 190, 192, 188],
  letters: [1926, 0, 120, 60], grille: [1926, 62, 60, 60], bells: [1988, 62, 26, 60], vent: [1926, 124, 120, 60],
  ivy: [0, 578, 380, 380], winbox: [382, 578, 300, 188], winbox2: [382, 768, 300, 188], pots: [684, 578, 256, 188], geranium: [684, 768, 256, 188], rose: [942, 578, 188, 188], sign: [942, 768, 96, 96] };

export function dice(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const byte = (v) => (v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255));

/** A list of whole numbers that grows. Plain arrays took twice as long to fill. */
class Ints {
  constructor() { this.a = new Uint32Array(3072); this.n = 0; }
  push(a, b, c, d, e, f) {
    if (this.n + 6 > this.a.length) { const t = new Uint32Array(this.a.length * 2); t.set(this.a); this.a = t; }
    const { a: q, n } = this;
    q[n] = a; q[n + 1] = b; q[n + 2] = c;
    if (d === undefined) { this.n += 3; return; }
    q[n + 3] = d; q[n + 4] = e; q[n + 5] = f;
    this.n += 6;
  }
}

/** The one heap every part is piled on: all houses are drawn out of one set of buffers. */
export class Yard {
  constructor(n = 1 << 18) {
    this.cap = n; this.count = 0; this.I = new Uint32Array(n * 3); this.n = 0;
    this.P = new Float32Array(n * 3); this.N = new Int8Array(n * 4); this.U = new Float32Array(n * 2); this.K = new Uint8Array(n * 4); this.D = new Uint8Array(n * 4); this.W = new Uint8Array(n * 4);
  }
  grow() {
    this.cap *= 2;
    for (const k of 'PNUKDW') { const t = new this[k].constructor(this[k].length * 2); t.set(this[k]); this[k] = t; }
  }
  /**
   * Takes what a mason has built. Every group of it becomes two runs of corners: one as
   * it stands and one wound the other way, for the house that is its mirror image.
   * @returns {Object<string, number[]>} group -> [first, first of the mirrored, how many]
   */
  take(M) {
    const out = {};
    for (const name in M.groups) {
      const { a, n } = M.groups[name];
      if (!n) continue;
      while (this.n + n * 2 > this.I.length) { const t = new Uint32Array(this.I.length * 2); t.set(this.I); this.I = t; }
      this.I.set(a.subarray(0, n), this.n);
      const r = this.n + n;
      for (let i = 0; i < n; i += 3) { this.I[r + i] = a[i]; this.I[r + i + 1] = a[i + 2]; this.I[r + i + 2] = a[i + 1]; }
      out[name] = [this.n, r, n];
      this.n += n * 2;
    }
    return out;
  }
}

export class Mason {
  /** @param {number} lod 0 near, 1 middle, 2 far. @param {boolean} fine every bar its own piece: a computer's near */
  constructor(lod, fine, yard = new Yard(4096)) {
    this.lod = lod; this.fine = !!fine && lod === 0;
    this.yard = yard;
    this.groups = { core: new Ints() };
    this.I = this.groups.core;
    this.floor = 0; this.mat = S.PLASTER; this.slot = C.WALL;
    this.room = [0, 0, 3, 3]; this.die = 0; this.life = 0;
    this.turn = null; this.stack = [];
    // For buildingBreath.js, [x, y, z, size]: lamps that are lit, and what smokes or steams.
    this.lamps = []; this.vents = [];
    this.brick = C.WALL;      // what the wall behind everything is of
    this.warm = null;         // WARM: what lights the snow on what is built now
    this.most = 0.13;         // no more snow than this on anything: on some of it you can stand
    this.side(0, 0, 0, 1, 0);
  }

  /** A lamp is lit at s, y, o of this wall. */
  lit(s, y, o, size) { if (this.floor < 2) this.lamps.push([this.ox + s * this.nz + o * this.nx, y, this.oz - s * this.nx + o * this.nz, size]); }
  /** Something comes out here: 0 smoke, 1 steam. */
  vent(s, y, o, kind) { this.vents.push([this.ox + s * this.nz + o * this.nx, y, this.oz - s * this.nx + o * this.nz, kind]); }

  /** What is built inside `f` can be left off a house: shutters, flower boxes, ivy. */
  as(name, f) {
    const was = this.I;
    this.I = this.groups[name] || (this.groups[name] = new Ints());
    f();
    this.I = was;
    return this;
  }

  /** Stand in front of another wall: its lower left corner as seen from outside, and the way it faces. */
  side(ox, oz, nx, nz, along = 0) { this.ox = ox; this.oz = oz; this.nx = nx; this.nz = nz; this.along = along; return this; }
  use(mat, slot) { this.mat = mat; this.slot = slot; return this; }
  /**
   * Stand in front of a piece of wall that leaves the one you stand at: from a to b, both
   * [s, o] of the old one. back() returns to it. `turn` bends the light round a wall that
   * is built flat but meant round: how far it has turned at its left and right end.
   */
  piece(a, b, along = a[0], turn = null) {
    const { nx, nz } = this;
    this.stack.push([this.ox, this.oz, nx, nz, this.along, this.turn]);
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), c = (b[0] - a[0]) / L, d = (b[1] - a[1]) / L;
    const ox = this.ox + a[0] * nz + a[1] * nx, oz = this.oz - a[0] * nx + a[1] * nz;
    this.side(ox, oz, nx * c - nz * d, nz * c + nx * d, this.along + along);
    this.turn = turn ? [turn[0], turn[1], L] : null;
    return L;
  }
  back() { [this.ox, this.oz, this.nx, this.nz, this.along, this.turn] = this.stack.pop(); return this; }

  vert(s, y, o, n0, n1, n2, u, v, d, w, lip) {
    const { nx, nz, yard: Y } = this;
    const i = Y.count++;
    if (i >= Y.cap) Y.grow();
    if (this.turn) {
      const a = this.turn[0] + (this.turn[1] - this.turn[0]) * Math.min(1, Math.max(0, s / this.turn[2])), c = Math.cos(a), e = Math.sin(a), t = n0 * c + n2 * e;
      n2 = n2 * c - n0 * e; n0 = t;
    }
    let j = i * 3;
    const { P, N, U, K, D, W } = Y;
    P[j] = this.ox + s * nz + o * nx; P[j + 1] = y; P[j + 2] = this.oz - s * nx + o * nz;
    j = i * 2; U[j] = u; U[j + 1] = v;
    j = i * 4;
    N[j] = Math.round((n0 * nz + n2 * nx) * 127); N[j + 1] = Math.round(n1 * 127); N[j + 2] = Math.round((-n0 * nx + n2 * nz) * 127);
    if (lip) N[j + 3] = lip;
    K[j] = this.mat; K[j + 1] = this.slot; K[j + 2] = this.floor; K[j + 3] = this.life;
    if (typeof d === 'number') D[j] = byte(d); else { D[j] = byte(d[0]); D[j + 1] = byte(d[1] || 0); D[j + 2] = byte(d[2] || 0); D[j + 3] = byte(d[3] || 0); }
    if (!w) w = this.warm;
    if (w) { W[j] = w[0]; W[j + 1] = w[1]; W[j + 2] = w[2]; W[j + 3] = w[3]; }
    return i;
  }

  /**
   * Four corners, anticlockwise as you look at the face. `m` is how the surface is
   * laid on it: 0 along the wall and up, 1 along and out, 2 out and up, or four uvs.
   * `d` is one shade or four; a shade is openness, or [openness, streak, soot, glow].
   * `lip`: aLip of the four, from lips() or lids().
   */
  quad(a, b, c, d, m = 0, D = 1, w = null, nrm = null, lip = null) {
    let nn = nrm;
    if (!nn) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
      let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      let l = Math.hypot(x, y, z);
      if (l < 1e-9) { const px = c[0] - a[0], py = c[1] - a[1], pz = c[2] - a[2]; x = uy * pz - uz * py; y = uz * px - ux * pz; z = ux * py - uy * px; l = Math.hypot(x, y, z) || 1; }
      nn = [x / l, y / l, z / l];
    }
    const q = [a, b, c, d];
    const i = this.yard.count;
    for (let k = 0; k < 4; k++) {
      const p = q[k];
      const s = p[0] + this.along;
      const n = nrm && Array.isArray(nrm[0]) ? nrm[k] : nn;
      const uv = Array.isArray(m) ? m[k] : m === 0 ? [s, p[1]] : m === 1 ? [s, p[2]] : [p[2], p[1]];
      this.vert(p[0], p[1], p[2], n[0], n[1], n[2], uv[0], uv[1], Array.isArray(D) && D.length === 4 && (Array.isArray(D[0]) || D.corners) ? D[k] : D, w, lip ? lip[k] : 0);
    }
    this.I.push(i, i + 1, i + 2, i, i + 2, i + 3);
    return this;
  }

  /**
   * A wall from the ground to the eaves in one piece. Its foot belongs to floor `f0` and its
   * head to `f1`, so when storeys are left out (CUT in buildingSkin.js) the head comes down.
   */
  sheer(s0, y0, f0, s1, y1, f1, o = 0, D = 1) {
    const was = this.floor, i = this.yard.count, a = this.along;
    this.floor = f0; this.vert(s0, y0, o, 0, 0, 1, s0 + a, y0, D); this.vert(s1, y0, o, 0, 0, 1, s1 + a, y0, D);
    this.floor = f1; this.vert(s1, y1, o, 0, 0, 1, s1 + a, y1, D); this.vert(s0, y1, o, 0, 0, 1, s0 + a, y1, D);
    this.I.push(i, i + 1, i + 2, i, i + 2, i + 3);
    this.floor = was;
    return this;
  }

  /** A flat piece of wall facing the street. D: bottom left, bottom right, top right, top left. */
  face(s0, y0, s1, y1, o = 0, D = 1, lip = null) { return this.quad([s0, y0, o], [s1, y0, o], [s1, y1, o], [s0, y1, o], 0, D, null, null, lip); }
  top(s0, o0, s1, o1, y, D = 1, lip = null) { return this.quad([s0, y, o1], [s1, y, o1], [s1, y, o0], [s0, y, o0], 1, D, null, null, lip); }
  under(s0, o0, s1, o1, y, D = 0.45) { return this.quad([s0, y, o0], [s1, y, o0], [s1, y, o1], [s0, y, o1], 1, D); }
  left(s, y0, y1, o0, o1, D = 1, lip = null) { return this.quad([s, y0, o0], [s, y0, o1], [s, y1, o1], [s, y1, o0], 2, D, null, null, lip); }
  right(s, y0, y1, o0, o1, D = 1, lip = null) { return this.quad([s, y0, o1], [s, y0, o0], [s, y1, o0], [s, y1, o1], 2, D, null, null, lip); }

  /**
   * A block standing proud of the wall. `f`: which faces, of Front Left Right Top Bottom (and K, its back).
   * `snow`: how deep it may lie on it, if that is not to follow from how wide it is; BARE where it melts.
   */
  box(s0, y0, o0, s1, y1, o1, f = 'FLRTB', ao = 1, snow = null) {
    const d = snow ?? (f.includes('T') ? Math.min(this.most, holds(Math.min(s1 - s0, o1 - o0), ao)) : 0);
    const l = d === BARE ? [-127, -127, -127, -127] : lips(d, y1 - y0), t = d === BARE ? l : lids(d);
    for (const c of f) {
      if (c === 'F') this.face(s0, y0, s1, y1, o1, ao, l);
      else if (c === 'L') this.left(s0, y0, y1, o0, o1, ao * 0.92, l);
      else if (c === 'R') this.right(s1, y0, y1, o0, o1, ao * 0.92, l);
      else if (c === 'T') this.top(s0, o0, s1, o1, y1, ao, t);
      else if (c === 'B') this.under(s0, o0, s1, o1, y0, ao * 0.42);
      else this.quad([s1, y0, o0], [s0, y0, o0], [s0, y1, o0], [s1, y1, o0], 0, ao, null, null, l);
    }
    return this;
  }

  /**
   * Wall with an opening in it. The corners of the eight pieces meet, so no light
   * shines through the joints; under the opening the wall is ready for rain streaks.
   */
  hole(s0, y0, s1, y1, h0, v0, h1, v1, o = 0, soot = 0, arch = 0) {
    // From far off the wall is one piece a storey high (see walls() in buildingStyles.js).
    if (this.lod === 2) return this;
    const S_ = [s0, h0, h1, s1];
    const Y = [y0, v0, v1, y1];
    const dirt = (i, j) => {
      const edge = i === 1 || i === 2;
      return [edge && j > 0 && j < 3 ? 0.86 : 1, edge ? (j === 1 ? 0.95 : j === 0 ? 0.35 : 0) : 0, j === 3 ? soot : j === 2 ? soot * 0.4 : 0, 0];
    };
    for (let j = 0; j < 3; j++) {
      for (let i = 0; i < 3; i++) {
        if (i === 1 && j === 1) continue;
        if (S_[i + 1] - S_[i] < 1e-4 || Y[j + 1] - Y[j] < 1e-4) continue;
        if (arch && i === 1 && j === 2) { this.overArch(h0, h1, v1, y1, arch, o, soot); continue; }
        this.face(S_[i], Y[j], S_[i + 1], Y[j + 1], o, [dirt(i, j), dirt(i + 1, j), dirt(i + 1, j + 1), dirt(i, j + 1)]);
      }
    }
    return this;
  }

  /** Heights of an arch of rise r over an opening, in n steps: [s, y] from left to right. */
  arc(h0, h1, v, r, n) {
    const w = (h1 - h0) / 2;
    const R = (w * w + r * r) / (2 * r);
    const out = [];
    const a0 = Math.asin(Math.min(1, w / R));
    const big = r > w ? Math.PI - a0 : a0;
    for (let i = 0; i <= n; i++) { const a = -big + (2 * big * i) / n; out.push([(h0 + h1) / 2 + Math.sin(a) * R, v + r - R + Math.cos(a) * R]); }
    return out;
  }

  overArch(h0, h1, v1, y1, r, o, soot = 0) {
    const a = this.arc(h0, h1, v1, r, this.lod ? 4 : 8);
    for (let i = 0; i < a.length - 1; i++) this.quad([a[i][0], a[i][1], o], [a[i + 1][0], a[i + 1][1], o], [a[i + 1][0], y1, o], [a[i][0], y1, o], 0, [[0.86], [0.86], [1, 0, soot], [1, 0, soot]]);
  }

  /** The four inner sides of an opening, darker the deeper they go. `sill` false leaves the bottom out. */
  reveal(h0, v0, h1, v1, o0, o1, { arch = 0, bottom = true, deep = 0.5, near = 0.86 } = {}) {
    // o0 is the back, o1 the wall's own face.
    if (this.lod === 2) return this;
    const A = [deep, near, near, deep].map((v) => [v]);
    this.quad([h0, v0, o1], [h0, v0, o0], [h0, v1, o0], [h0, v1, o1], 2, [A[1], A[0], A[0], A[1]]);
    this.quad([h1, v0, o0], [h1, v0, o1], [h1, v1, o1], [h1, v1, o0], 2, [A[0], A[1], A[1], A[0]]);
    if (bottom) { this.warm = WARM.pane(this.die); this.quad([h0, v0, o1], [h1, v0, o1], [h1, v0, o0], [h0, v0, o0], 1, [A[1], A[1], A[0], A[0]], null, null, [DEEP(ON_SILL), DEEP(ON_SILL), 1, 1]); this.warm = null; }
    if (arch) {
      const a = this.arc(h0, h1, v1, arch, this.lod ? 4 : 8);
      for (let i = 0; i < a.length - 1; i++) this.quad([a[i][0], a[i][1], o0], [a[i + 1][0], a[i + 1][1], o0], [a[i + 1][0], a[i + 1][1], o1], [a[i][0], a[i][1], o1], 1, [[deep * 0.7], [deep * 0.7], [0.5], [0.5]]);
    } else this.quad([h0, v1, o0], [h1, v1, o0], [h1, v1, o1], [h0, v1, o1], 1, [[deep * 0.7], [deep * 0.7], [0.5], [0.5]]);
    return this;
  }

  /**
   * A moulding drawn along the wall. `p` is its outline [y, o] from the bottom up;
   * `l` and `r` say how the ends meet the next wall: 1 mitred round an outer corner (the
   * tangent of half the turn, for a shallower one), 0 cut square, 'c' square and closed.
   */
  run(p, s0, s1, l = 1, r = 1, ao = 1) {
    const L = l === 'c' ? 0 : l;
    const R = r === 'c' ? 0 : r;
    // Snow lies on what of it leans back to the wall, and shows on the edge below that.
    const on = (i) => { if (i < 1 || i > p.length - 2) return 0; const w = p[i][1] - p[i + 1][1]; return w > 0.02 && Math.abs(p[i + 1][0] - p[i][0]) < 0.75 * w ? holds(w, ao) : 0; };
    const lie = (i) => lids(on(i)) || (Math.abs(p[i + 1][1] - p[i][1]) < 0.6 * (p[i + 1][0] - p[i][0]) ? lips(on(i + 1), p[i + 1][0] - p[i][0]) : null);
    for (let i = 0; i < p.length - 1; i++) {
      const [ya, oa] = p[i];
      const [yb, ob] = p[i + 1];
      const down = yb <= ya + 1e-6 || ob > oa + Math.abs(yb - ya);
      const k = ob > oa + 0.02 && down ? 0.45 : 1;
      this.quad([s0 - oa * L, ya, oa], [s1 + oa * R, ya, oa], [s1 + ob * R, yb, ob], [s0 - ob * L, yb, ob], Math.abs(yb - ya) > Math.abs(ob - oa) ? 0 : 1, ao * k, null, null, lie(i));
    }
    // Ends: a fan from the wall.
    const cap = (s, d) => {
      for (let i = 0; i < p.length - 1; i++) {
        const a = [s, p[i][0], 0], b = [s, p[i][0], p[i][1]], c = [s, p[i + 1][0], p[i + 1][1]], e = [s, p[i + 1][0], 0];
        if (d < 0) this.quad(a, b, c, e, 2, ao, null, [-1, 0, 0], lie(i)); else this.quad(b, a, e, c, 2, ao, null, [1, 0, 0], lie(i));
      }
    };
    if (l === 'c') cap(s0, -1);
    if (r === 'c') cap(s1, 1);
    return this;
  }

  /** A round bar through a list of [s, y, o]. */
  tube(pts, r, n = 5, ao = 1) {
    let prev = null;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      let dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
      const l = Math.hypot(dx, dy, dz) || 1;
      dx /= l; dy /= l; dz /= l;
      // Two directions across the bar.
      let ux = Math.abs(dy) > 0.9 ? 1 : 0, uy = Math.abs(dy) > 0.9 ? 0 : 1, uz = 0;
      const k = ux * dx + uy * dy + uz * dz;
      ux -= dx * k; uy -= dy * k; uz -= dz * k;
      const m = Math.hypot(ux, uy, uz) || 1;
      ux /= m; uy /= m; uz /= m;
      const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
      const ring = [];
      for (let j = 0; j <= n; j++) {
        const t = (j / n) * Math.PI * 2;
        const c = Math.cos(t), s = Math.sin(t);
        const nx = ux * c + vx * s, ny = uy * c + vy * s, nz = uz * c + vz * s;
        ring.push(this.vert(pts[i][0] + nx * r, pts[i][1] + ny * r, pts[i][2] + nz * r, nx, ny, nz, j / n, i, ao));
      }
      if (prev) for (let j = 0; j < n; j++) this.I.push(prev[j], prev[j + 1], ring[j + 1], prev[j], ring[j + 1], ring[j]);
      prev = ring;
    }
    return this;
  }

  /** Something turned on a lathe, standing at [s, o]: outline [y, r] from the bottom. */
  lathe(s, o, prof, n = 10, ao = 1, scale = 1) {
    let prev = null;
    for (let i = 0; i < prof.length; i++) {
      const a = prof[Math.max(0, i - 1)], b = prof[Math.min(prof.length - 1, i + 1)];
      let ny = a[1] - b[1], nr = b[0] - a[0];
      const l = Math.hypot(ny, nr) || 1;
      ny /= l; nr /= l;
      const ring = [];
      for (let j = 0; j <= n; j++) {
        const t = (j / n) * Math.PI * 2;
        const c = Math.sin(t), e = Math.cos(t);
        ring.push(this.vert(s + c * prof[i][1], prof[i][0], o + e * prof[i][1], c * nr, ny, e * nr, (j / n) * Math.max(0.3, prof[0][1] * 6) * scale, prof[i][0], ao));
      }
      if (prev) for (let j = 0; j < n; j++) this.I.push(prev[j], prev[j + 1], ring[j + 1], prev[j], ring[j + 1], ring[j]);
      prev = ring;
    }
    return this;
  }

  /** The same moulding along a line of [s, o] points: round a bay, its corners mitred. `turns` as in piece(), one pair to each stretch. */
  runAlong(p, pts, { l = 'c', r = 'c', ao = 1, turns = null } = {}) {
    const n = pts.length - 1, way = [];
    for (let i = 0; i < n; i++) way.push(Math.atan2(pts[i + 1][1] - pts[i][1], pts[i + 1][0] - pts[i][0]));
    let along = 0;
    for (let i = 0; i < n; i++) {
      const L = this.piece(pts[i], pts[i + 1], along, turns && turns[i]);
      this.run(p, 0, L, i ? Math.tan((way[i - 1] - way[i]) / 2) : l, i < n - 1 ? Math.tan((way[i] - way[i + 1]) / 2) : r, ao);
      along += L;
      this.back();
    }
    return this;
  }

  /** A pane. `full` is the whole opening it belongs to, `bars` how the skin divides that up. */
  glass(s0, y0, s1, y1, o, full, bars = 0, shop = false, frame = C.FRAME) {
    const { mat, slot, room: r } = this;
    const [f0, g0, f1, g1] = full || [s0, y0, s1, y1];
    this.use(shop ? S.SHOP : S.GLASS, frame);
    const u = (s) => (s - f0) / (f1 - f0);
    const v = (y) => (y - g0) / (g1 - g0);
    const place = [(f0 - r[0]) / 10, (g0 - r[1]) / 10, (f1 - f0) / 10, (g1 - g0) / 10];
    this.quad([s0, y0, o], [s1, y0, o], [s1, y1, o], [s0, y1, o], [[u(s0), v(y0)], [u(s1), v(y0)], [u(s1), v(y1)], [u(s0), v(y1)]], [place, place, place, place],
      [Math.round(Math.min(25.5, r[2]) * 10), Math.round(Math.min(25.5, r[3]) * 10), this.die & 255, bars]);
    this.mat = mat; this.slot = slot;
    return this;
  }

  /** One thing out of the picture of parts, hung flat on the wall. part: [x0, y0, x1, y1] of it, 0..1 from the lower left. */
  bit(name, s0, y0, s1, y1, o, { slot = C.WHITE, ao = 1, part = null, flip = false, tilt = 0 } = {}) {
    const uv = this.cut(name, part, flip);
    const { mat } = this; const was = this.slot;
    this.use(S.BITS, slot);
    this.quad([s0, y0, o], [s1, y0, o], [s1, y1, o + tilt], [s0, y1, o + tilt], uv, ao);
    this.mat = mat; this.slot = was;
    return this;
  }
  /** The same, standing edge on to the wall: from o0 to o1, seen from the left (-1), the right (1) or both (0). */
  bitSide(name, s, y0, y1, o0, o1, face, { slot = C.WHITE, ao = 1, part = null } = {}) {
    const uv = this.cut(name, part, false);
    const { mat } = this; const was = this.slot;
    this.use(S.BITS, slot);
    if (face <= 0) this.quad([s, y0, o0], [s, y0, o1], [s, y1, o1], [s, y1, o0], uv, ao);
    if (face >= 0) this.quad([s, y0, o1], [s, y0, o0], [s, y1, o0], [s, y1, o1], uv, ao);
    this.mat = mat; this.slot = was;
    return this;
  }
  cut(name, part, flip) {
    const r = BITS[name];
    const e = 1.5;
    let u0 = (r[0] + e) / 2048, u1 = (r[0] + r[2] - e) / 2048;
    let v0 = 1 - (r[1] + r[3] - e) / 1024, v1 = 1 - (r[1] + e) / 1024;
    if (part) { const a = u0, b = u1, c = v0, d = v1; u0 = a + (b - a) * part[0]; u1 = a + (b - a) * part[2]; v0 = c + (d - c) * part[1]; v1 = c + (d - c) * part[3]; }
    if (flip) { const t = u0; u0 = u1; u1 = t; }
    return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  }
}

/* ------------------------------------------------------------ the winter */

/**
 * What the wind has heaped against the foot of a wall from s0 to s1, `top` metres at its
 * highest. The skin lowers it where there is less snow and on the sides out of the wind
 * (DRIFT in buildingSkin.js), and it is only drawn at all where snow lies.
 */
export function drift(M, s0, s1, top = 0.5) {
  const L = s1 - s0;
  if (L < 0.5) return;
  const n = Math.max(3, Math.round(L / (M.lod ? 1.5 : 0.62))), P = M.lod ? [[1, 0], [0.34, 0.36], [0, 1]] : [[1, 0], [0.60, 0.14], [0.27, 0.38], [0.09, 0.66], [0, 1]];
  const high = (s) => { const q = s + top * 31; return top * (0.58 + 0.24 * Math.sin(q * 1.07) + 0.18 * Math.sin(q * 2.3 + 1)) * (0.45 + 0.55 * Math.min(1, Math.min(s - s0, s1 - s) / 1.1 + 0.02)); };
  const at = (s, k) => { const h = high(s); return [s, h * P[k][0], 0.01 + (0.22 + 1.9 * h) * P[k][1]]; };
  M.floor = 0; M.use(S.DRIFT, C.WHITE);
  const rows = P.map((_, k) => {
    const row = [];
    for (let i = 0; i <= n; i++) {
      const s = s0 + (L * i) / n, a = at(s, k), b = at(Math.min(s1, s + 0.2), k), c = at(Math.max(s0, s - 0.2), k), u = at(s, Math.max(0, k - 1)), d = at(s, Math.min(P.length - 1, k + 1));
      // Along it and up it; what stands on both is where it looks.
      const ax = b[0] - c[0], ay = b[1] - c[1], az = b[2] - c[2], bx = u[0] - d[0], by = u[1] - d[1], bz = u[2] - d[2];
      const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, l = Math.hypot(x, y, z) || 1;
      row.push(M.vert(a[0], a[1], a[2], x / l, y / l, z / l, s, a[2], k ? 0.95 : 0.8));
    }
    return row;
  });
  for (let k = 0; k < rows.length - 1; k++) for (let i = 0; i < n; i++) M.I.push(rows[k + 1][i], rows[k + 1][i + 1], rows[k][i + 1], rows[k + 1][i], rows[k][i + 1], rows[k][i]);
}

/* ------------------------------------------------------------ windows */

/** Packs how a window is divided: panes across, panes up, a heavier bar half way up, and how thick the frame is (cm). */
export const bars = (nx, ny, meet = 0, thick = 0) => (nx & 7) | ((ny & 7) << 3) | (meet ? 64 : 0) | (thick ? 128 : 0);

/**
 * A window in an opening [h0, v0, h1, v1]. The glass lies `deep` behind the wall.
 * kind: 'sash' two lights one over the other, 'casement' two doors side by side,
 *       'fixed' one pane, 'grid' steel bars
 */
export function window_(M, h0, v0, h1, v1, deep, { kind = 'sash', nx = 2, ny = 2, fw = 0.06, arch = 0, shop = false, slot = C.FRAME } = {}) {
  const o = -deep;
  const full = [h0, v0, h1, v1 + arch];
  const code = bars(nx, ny, kind === 'sash', kind !== 'grid');
  const { mat, slot: was } = M;
  const top = v1 + arch;
  if (M.lod > 0) {
    M.glass(h0, v0, h1, top, M.lod === 2 ? 0.03 : o, full, code, shop);
    return;
  }
  // The frame first: four bars, each with the face you see and the edge that gives it depth.
  const f = kind === 'grid' ? 0.035 : fw;
  const t = kind === 'grid' ? 0.03 : 0.055;
  M.use(S.PAINT, slot);
  const bar = (a0, b0, a1, b1, oo, d, faces) => M.box(a0, b0, oo, a1, b1, oo + d, faces, 0.85, 0);      // no snow on these: they are a hand deep in the wall
  if (!arch) bar(h0, top - f, h1, top, o, t, 'FB');
  else {
    const a = M.arc(h0, h1, v1, arch, 8);
    for (let i = 0; i < 8; i++) M.quad([a[i][0], a[i][1] - f, o + t], [a[i + 1][0], a[i + 1][1] - f, o + t], [a[i + 1][0], a[i + 1][1], o + t], [a[i][0], a[i][1], o + t], 0, 0.8);
  }
  bar(h0, v0, h0 + f, v1, o, t, 'FR');
  bar(h1 - f, v0, h1, v1, o, t, 'FL');
  bar(h0 + f, v0, h1 - f, v0 + f * 1.3, o, t, 'FT');
  const mid = (v0 + top) / 2;
  if (kind === 'sash') {
    // The upper sash runs in front of the lower one: four centimetres, and it is the
    // first thing that tells a real window from a drawn one.
    M.glass(h0 + f, mid, h1 - f, top - (arch ? 0 : f), o + 0.03, full, bars(nx, ny, 0, 0), shop);
    M.glass(h0 + f, v0 + f, h1 - f, mid, o - 0.015, full, bars(nx, ny, 0, 0), shop);
    bar(h0 + f, mid - 0.025, h1 - f, mid + 0.03, o + 0.0, 0.055, 'FTB');
    bar(h0 + f, mid, h0 + f + 0.035, top - f, o + 0.02, 0.025, 'FR');
    bar(h1 - f - 0.035, mid, h1 - f, top - f, o + 0.02, 0.025, 'FL');
  } else if (kind === 'casement') {
    M.glass(h0 + f, v0 + f, h1 - f, top - (arch ? 0 : f), o + 0.01, full, bars(M.fine ? 0 : nx, M.fine ? 0 : ny, 0, 0), shop);
    const m = (h0 + h1) / 2;
    bar(m - 0.05, v0 + f, m + 0.05, top - f, o, t + 0.015, 'FLR');
    if (M.fine) for (let j = 1; j < ny; j++) { const y = v0 + ((top - v0) * j) / ny; bar(h0 + f, y - 0.014, h1 - f, y + 0.014, o, 0.04, 'FTB'); }
  } else {
    const fine = M.fine && kind === 'grid';
    M.glass(h0 + f, v0 + f, h1 - f, top - (arch ? 0 : f), o + 0.005, full, bars(fine ? 0 : nx, fine ? 0 : ny, 0, 0), shop);
    if (fine) {
      for (let i = 1; i < nx; i++) { const s = h0 + ((h1 - h0) * i) / nx; bar(s - 0.016, v0 + f, s + 0.016, top - f * (arch ? 3 : 1), o, 0.035, 'FLR'); }
      for (let j = 1; j < ny; j++) { const y = v0 + ((top - v0) * j) / ny; bar(h0 + f, y - 0.016, h1 - f, y + 0.016, o, 0.035, 'FTB'); }
    } else if (kind === 'grid') {
      // One pair of heavier bars round the part that opens.
      const a = h0 + (h1 - h0) / nx, b = h1 - (h1 - h0) / nx, c = v0 + ((top - v0) * 2) / ny, d = v0 + ((top - v0) * (ny - 1)) / ny;
      bar(a - 0.02, c, a + 0.02, d, o, 0.06, 'FLR'); bar(b - 0.02, c, b + 0.02, d, o, 0.06, 'FLR');
      bar(a, c - 0.02, b, c + 0.02, o, 0.06, 'FTB'); bar(a, d - 0.02, b, d + 0.02, o, 0.06, 'FB');
    }
  }
  M.mat = mat; M.slot = was;
}

const ON_SILL = 0.062;
/** The stone it stands on. Under it is where the rain runs down. */
export function sill(M, h0, h1, v, { out = 0.09, h = 0.09, over = 0.07, brackets = false } = {}) {
  if (M.lod === 2) return;
  // By night the snow on it is the colour of whoever is at home.
  M.warm = WARM.pane(M.die);
  M.box(h0 - over, v - h, 0, h1 + over, v, out, M.lod ? 'FTB' : 'FLRTB', 1, ON_SILL);
  M.warm = null;
  if (brackets && M.lod === 0) for (const s of [h0, h1 - 0.1]) M.box(s, v - h - 0.13, 0, s + 0.1, v - h, out * 0.7, 'FLRB', 0.75);
}

/** What holds the wall up over an opening: 'flat', 'key' with a keystone, 'hood' with a little roof, 'brick' stood on end. */
export function lintel(M, h0, h1, v, { kind = 'flat', h = 0.22, arch = 0, out = 0.03 } = {}) {
  if (M.lod === 2) { if (kind !== 'brick') M.box(h0 - 0.08, v, 0, h1 + 0.08, v + h, 0.035, 'F'); return; }
  const near = M.lod === 0;
  if (arch) {
    const a = M.arc(h0, h1, v, arch, near ? 9 : 4);
    const b = M.arc(h0 - 0.16, h1 + 0.16, v - 0.05, arch + 0.25, near ? 9 : 4);
    for (let i = 0; i < a.length - 1; i++) M.quad([a[i][0], a[i][1], out], [a[i + 1][0], a[i + 1][1], out], [b[i + 1][0], b[i + 1][1], out], [b[i][0], b[i][1], out], [[i * 0.1, 0], [i * 0.1 + 0.1, 0], [i * 0.1 + 0.1, 0.22], [i * 0.1, 0.22]], 0.95);
  } else M.box(h0 - 0.12, v, 0, h1 + 0.12, v + h, out, near ? 'FLRTB' : 'F', 0.96);
  if (kind === 'key' && near) { const m = (h0 + h1) / 2, y = v + arch; M.box(m - 0.08, y - 0.03, 0, m + 0.08, y + h + 0.06, out + 0.05); }
  if (kind === 'hood') {
    const y = v + h;
    M.run(near ? [[y, 0], [y, 0.07], [y + 0.05, 0.13], [y + 0.07, 0.19], [y + 0.12, 0.19], [y + 0.16, 0]] : [[y, 0], [y + 0.02, 0.19], [y + 0.12, 0.19], [y + 0.16, 0]], h0 - 0.14, h1 + 0.14, 'c', 'c');
    if (near) for (const s of [h0 - 0.12, h1 + 0.01]) M.box(s, y - 0.28, 0, s + 0.11, y, 0.11, 'FLRB', 0.8);
  }
}

/** A raised band round an opening. */
export function surround(M, h0, v0, h1, v1, { w = 0.14, out = 0.04, foot = true, ears = false } = {}) {
  if (M.lod === 2) return;
  const f = M.lod ? 'F' : null;
  M.box(h0 - w, v0, 0, h0, v1, out, f || 'FL'); M.box(h1, v0, 0, h1 + w, v1, out, f || 'FR');
  M.box(h0 - w - (ears ? 0.05 : 0), v1, 0, h1 + w + (ears ? 0.05 : 0), v1 + w * 1.15, out + (ears ? 0.02 : 0), f || 'FLRTB');
  if (foot && M.lod === 0) for (const s of [h0 - w - 0.02, h1 - 0.02]) M.box(s, v0, 0, s + w + 0.04, v0 + 0.16, out + 0.03, 'FLRT');
}

/* ------------------------------------------------------- things on walls */

/** Railing along the wall from s0 to s1, standing `o` out. `ends`: closed back to the wall at both sides. */
export function railing(M, s0, s1, y, h, o, { ends = true, ornate = false, from = 0, slot = C.IRON } = {}) {
  const { mat, slot: was } = M;
  M.use(S.PAINT, slot);
  const name = ornate ? 'scroll' : 'bars';
  const L = s1 - s0;
  const n = Math.max(1, Math.round(L / (ornate ? 1.02 : 1.3)));
  if (M.lod > 0 || ornate) {
    for (let i = 0; i < n; i++) M.bit(name, s0 + (L * i) / n, y, s0 + (L * (i + 1)) / n, y + h, o, { slot });
    if (ends) { M.bitSide(name, s0, y, y + h, from, o, 0, { slot, part: [0, 0, Math.min(1, (o - from) / 1.1), 1] }); M.bitSide(name, s1, y, y + h, from, o, 0, { slot, part: [0, 0, Math.min(1, (o - from) / 1.1), 1] }); }
  }
  if (M.lod < 2) M.box(s0 - 0.02, y + h - 0.02, o - 0.03, s1 + 0.02, y + h + 0.025, o + 0.03, M.lod ? 'FT' : 'FTBK');
  if (M.lod === 0) {
    if (ends) for (const s of [s0, s1]) M.box(s - 0.025, y + h - 0.02, from, s + 0.025, y + h + 0.025, o, 'LRTB');
    for (const s of ends ? [s0, s1] : []) M.box(s - 0.022, y, o - 0.022, s + 0.022, y + h + 0.05, o + 0.022, 'FLRK');
    if (!ornate) {
      M.box(s0, y + 0.07, o - 0.015, s1, y + 0.1, o + 0.015, 'FTB');
      const k = Math.round(L / (M.fine ? 0.11 : 0.135));
      const r = 0.011;
      const put = (s, oo, dx) => {
        // Two faces of each bar: nobody ever sees the other two.
        const a = dx ? [s, oo + r] : [s - r, oo], b = dx ? [s + (dx * r), oo] : [s, oo + r], c = dx ? [s, oo - r] : [s + r, oo];
        for (const [p, q] of [[a, b], [b, c]]) {
          if (dx < 0) M.quad([q[0], y + 0.08, q[1]], [p[0], y + 0.08, p[1]], [p[0], y + h, p[1]], [q[0], y + h, q[1]], 0, 0.9);
          else M.quad([p[0], y + 0.08, p[1]], [q[0], y + 0.08, q[1]], [q[0], y + h, q[1]], [p[0], y + h, p[1]], 0, 0.9);
        }
      };
      for (let i = 1; i < k; i++) put(s0 + (L * i) / k, o, 0);
      if (ends) { const e = Math.round((o - from) / 0.135); for (let i = 1; i < e; i++) { const oo = from + ((o - from) * i) / e; put(s0, oo, -1); put(s1, oo, 1); } }
    }
  }
  M.mat = mat; M.slot = was;
}

/** A balcony: a slab on brackets, with a railing. */
export function balcony(M, s0, s1, y, out, { ornate = false, slab = 0.14, brackets = 2, h = 1.0, mat = S.LOOK, slot = C.TRIM } = {}) {
  const was = [M.mat, M.slot];
  M.use(mat, slot);
  if (M.lod < 2) M.run(M.lod ? [[y - slab, 0], [y - slab, out], [y, out], [y, 0]] : [[y - slab, 0], [y - slab, out - 0.05], [y - slab + 0.05, out - 0.03], [y - slab + 0.06, out], [y, out], [y, 0]], s0, s1, 'c', 'c');
  else M.box(s0, y - slab, 0, s1, y, out, 'FB');
  if (M.lod === 0) {
    for (let i = 0; i < brackets; i++) {
      const s = brackets === 1 ? (s0 + s1) / 2 : s0 + 0.14 + ((s1 - s0 - 0.28) * i) / (brackets - 1);
      M.run([[y - slab - 0.42, 0], [y - slab - 0.36, 0.08], [y - slab - 0.2, 0.12], [y - slab - 0.1, out * 0.55], [y - slab, out * 0.72]], s - 0.07, s + 0.07, 'c', 'c', 0.7);
    }
  }
  railing(M, s0 + 0.03, s1 - 0.03, y, h, out - 0.05, { ornate });
  M.mat = was[0]; M.slot = was[1];
}

/** Two wooden leaves, folded back against the wall or standing a little off it. ajar: 0 flat, 1 half shut. */
export function shutters(M, h0, v0, h1, v1, ajar = 0, slot = C.ACCENT) {
  const w = (h1 - h0) / 2;
  if (M.lod > 0) {
    const o = M.lod === 2 ? 0.035 : 0.05;
    M.bit('louvre', h0 - w, v0, h0, v1, o, { slot }); M.bit('louvre', h1, v0, h1 + w, v1, o, { slot, flip: true });
    return;
  }
  const uv = M.cut('louvre');
  const was = [M.mat, M.slot];
  for (const d of [-1, 1]) {
    const hinge = d < 0 ? h0 : h1;
    const a = 0.10 + ajar * 1.1;
    const e = hinge + d * w * Math.cos(a), oo = 0.03 + w * Math.sin(a);
    M.use(S.BITS, slot);
    const p = d < 0 ? [[e, oo], [hinge, 0.03]] : [[hinge, 0.03], [e, oo]];
    const t = 0.035;
    M.quad([p[0][0], v0, p[0][1] + t], [p[1][0], v0, p[1][1] + t], [p[1][0], v1, p[1][1] + t], [p[0][0], v1, p[0][1] + t], uv, 0.97);
    M.use(S.PAINT, slot);
    M.quad([e, v0, d < 0 ? oo - 0.0 : oo + t], [e, v0, d < 0 ? oo + t : oo], [e, v1, d < 0 ? oo + t : oo], [e, v1, d < 0 ? oo : oo + t], 2, 0.9);
    M.quad([p[0][0], v1, p[0][1] + t], [p[1][0], v1, p[1][1] + t], [p[1][0], v1, p[1][1]], [p[0][0], v1, p[0][1]], 1, 0.9);
  }
  M.mat = was[0]; M.slot = was[1];
}



/** One storey of downpipe, with its collar. */
export function downpipe(M, s, y0, y1, r = 0.055, slot = C.IRON, shoe = false) {
  const was = [M.mat, M.slot];
  M.use(S.PAINT, slot);
  if (M.lod === 2) M.box(s - r, y0, 0, s + r, y1, r * 2, 'F', 0.8);
  else {
    M.tube(shoe && M.lod === 0 ? [[s, y1, 0.1], [s, y0 + 0.25, 0.1], [s, y0 + 0.1, 0.16], [s, y0 + 0.06, 0.26]] : [[s, y1, 0.1], [s, y0, 0.1]], r, M.lod ? 3 : 6, 0.9);
    if (M.lod === 0) { M.box(s - r - 0.02, y1 - 0.16, 0, s + r + 0.02, y1 - 0.08, 0.1 + r + 0.015, 'FLRTB', 0.9); M.box(s - r - 0.05, y0 + (y1 - y0) * 0.45, 0, s + r + 0.05, y0 + (y1 - y0) * 0.45 + 0.04, 0.05, 'FLRTB', 0.7); }
  }
  M.mat = was[0]; M.slot = was[1];
}



/**
 * What iron does to the wall it is let into: a brown stain that runs down from it and thins
 * out. It is the wall itself once more, a hair in front, with rust in the fourth shade.
 */
export function rust(M, s, y, w, h) {
  if (M.lod === 2) return;
  const was = [M.mat, M.slot], o = M.lod ? 0.014 : 0.004, a = s - w / 2, b = s + w / 2;
  M.use(S.LOOK, M.brick);
  M.quad([a, y - h, o], [s, y - h, o], [s, y, o], [a, y, o], 0, [[1], [1], [0.9, 0.5, 0, 1], [1]]);
  M.quad([s, y - h, o], [b, y - h, o], [b, y, o], [s, y, o], 0, [[1], [1], [1], [0.9, 0.5, 0, 1]]);
  M.mat = was[0]; M.slot = was[1];
}

/** One storey of a fire escape: landing, rail and the stair up to the next. `up` -1 or 1, 0 for the top landing. */
export function fireEscape(M, s0, s1, y, H, out, up, last) {
  const was = [M.mat, M.slot];
  const slot = C.IRON;
  M.use(S.PAINT, slot);
  const near = M.lod === 0;
  M.box(s0, y - 0.1, 0.02, s1, y, out, near ? 'FLR' : 'FTB', 0.8, 0.075);
  if (near) {
    // You see the sky through the floor of it, in slats.
    const uv = (a) => { const q = M.cut('bars', [0, 0.16, 1, 0.84]); return a ? [q[3], q[0], q[1], q[2]] : [q[0], q[1], q[2], q[3]]; };
    const n = Math.round((s1 - s0) / 1.1);
    M.use(S.BITS, slot);
    for (let i = 0; i < n; i++) {
      const a = s0 + ((s1 - s0) * i) / n, b = s0 + ((s1 - s0) * (i + 1)) / n;
      M.quad([a, y - 0.01, out], [b, y - 0.01, out], [b, y - 0.01, 0.02], [a, y - 0.01, 0.02], uv(0), 0.9, null, null, lids(0.075));
      M.quad([a, y - 0.02, 0.02], [b, y - 0.02, 0.02], [b, y - 0.02, out], [a, y - 0.02, out], uv(0), 0.55);
    }
    M.use(S.PAINT, slot);
  }
  if (M.lod === 2) { railing(M, s0, s1, y, 0.95, out, { ends: false, slot }); if (!last) { const a = up > 0 ? s0 + 0.35 : s1 - 0.35, b = up > 0 ? s1 - 0.55 : s0 + 0.55, l = Math.min(a, b), r = Math.max(a, b), q = a < b ? 0 : H; M.quad([l, y + q - 0.1, out - 0.1], [r, y + H - q - 0.1, out - 0.1], [r, y + H - q + 0.14, out - 0.1], [l, y + q + 0.14, out - 0.1], 0, 0.8); } M.mat = was[0]; M.slot = was[1]; return; }
  railing(M, s0, s1, y, 0.95, out, { slot });
  for (const s of [s0 + 0.17, s1 - 0.18]) rust(M, s, y - 0.8, 0.34, 1.9);
  if (near) {
    M.box(s0, y + 0.5, out - 0.012, s1, y + 0.53, out + 0.012, 'FTB');
    for (const s of [s0 + 0.15, s1 - 0.2]) M.quad([s, y - 0.85, 0.02], [s, y - 0.1, out - 0.1], [s + 0.05, y - 0.1, out - 0.1], [s + 0.05, y - 0.85, 0.02], 0, 0.6);
    for (const s of [s0 + 0.15, s1 - 0.2]) { M.left(s, y - 0.85, y - 0.1, 0.02, 0.06, 0.6); M.quad([s, y - 0.85, 0.02], [s, y - 0.78, 0.02], [s, y - 0.1, out - 0.17], [s, y - 0.1, out - 0.1], 2, 0.6); }
  }
  if (!last) {
    const a = up > 0 ? s0 + 0.35 : s1 - 0.35, b = up > 0 ? s1 - 0.55 : s0 + 0.55;
    const o0 = out - 0.62, o1 = out - 0.1;
    const th = near ? 0.16 : 0.2;
    for (const o of near ? [o0, o1] : [o1]) {
      const A = [a, y, o + 0.015], B = [b, y + H, o + 0.015];
      if (up > 0) { M.quad(A, [a + 0.2, y, A[2]], [B[0], B[1] - th * 0.4, B[2]], [B[0] - 0.2, B[1], B[2]], 0, 0.85); } else M.quad([a - 0.2, y, A[2]], A, [B[0] + 0.2, B[1], B[2]], [B[0], B[1] - th * 0.4, B[2]], 0, 0.85);
      if (near) { if (up > 0) M.quad([a + 0.2, y, o], A.slice(0, 2).concat(o), [B[0] - 0.2, B[1], o], [B[0], B[1] - th * 0.4, o], 0, 0.7); else M.quad([a, y, o], [a - 0.2, y, o], [B[0], B[1] - th * 0.4, o], [B[0] + 0.2, B[1], o], 0, 0.7); }
      if (near) M.tube([[a, y + 0.85, o], [b, y + H + 0.85, o]], 0.016, 4);
    }
    const n = near ? 11 : 5;
    for (let i = 1; i < n; i++) { const t = i / n; const s = a + (b - a) * t, yy = y + H * t; M.box(s - 0.11, yy - 0.02, o0, s + 0.11, yy, o1, near ? 'FTB' : 'TB', 0.75); }
  } else if (near) {
    // The last ladder hangs above the street, out of reach.
    for (const s of [s1 - 0.85, s1 - 0.45]) M.box(s, y - 1.3, out - 0.06, s + 0.04, y + 1.0, out - 0.02, 'FLRB');
    for (let i = 0; i < 7; i++) M.box(s1 - 0.83, y - 1.2 + i * 0.3, out - 0.05, s1 - 0.43, y - 1.17 + i * 0.3, out - 0.03, 'FTB');
  }
  M.mat = was[0]; M.slot = was[1];
}

/** A lamp on a bent arm over a shop sign: the kind that is on before the shutters are up. */
export function gooseneck(M, s, y, out = 0.55) {
  if (M.lod === 2) return;
  const was = [M.mat, M.slot];
  M.use(S.PAINT, C.BLACK);
  if (M.lod === 0) M.tube([[s, y, 0.02], [s, y + 0.22, 0.12], [s, y + 0.27, out * 0.6], [s, y + 0.14, out]], 0.016, 4);
  M.lathe(s, out, [[y, 0.15], [y + 0.07, 0.09], [y + 0.15, 0.045]], M.lod ? 5 : 9);
  M.use(S.LAMP, C.WHITE);
  M.lit(s, y - 0.02, out, 0.8);
  const k = M.lod ? 5 : 8;
  for (let i = 0; i < k; i += 2) {
    const a = (i / k) * 6.283, b = ((i + 1) / k) * 6.283, c = ((i + 2) / k) * 6.283;
    M.quad([s, y + 0.02, out], [s + Math.sin(c) * 0.13, y + 0.012, out + Math.cos(c) * 0.13], [s + Math.sin(b) * 0.13, y + 0.012, out + Math.cos(b) * 0.13], [s + Math.sin(a) * 0.13, y + 0.012, out + Math.cos(a) * 0.13], 1, [1, 0, 0, 1]);
  }
  M.mat = was[0]; M.slot = was[1];
}

/** A lantern beside a door. */
export function sconce(M, s, y) {
  if (M.lod === 2) return;
  const was = [M.mat, M.slot];
  M.use(S.PAINT, C.BLACK);
  M.box(s - 0.05, y - 0.12, 0, s + 0.05, y + 0.12, 0.03, 'FLRTB');
  M.box(s - 0.02, y + 0.06, 0.03, s + 0.02, y + 0.09, 0.16, 'LRTB');
  M.lathe(s, 0.16, [[y + 0.1, 0.1], [y + 0.2, 0.02]], 6); M.lathe(s, 0.16, [[y - 0.2, 0.03], [y - 0.14, 0.06]], 6);
  M.use(S.LAMP, C.WHITE);
  M.lathe(s, 0.16, [[y - 0.14, 0.055], [y + 0.1, 0.085]], 6, [1, 0, 0, 1]);
  M.lit(s, y, 0.16, 0.75);
  M.mat = was[0]; M.slot = was[1];
}
