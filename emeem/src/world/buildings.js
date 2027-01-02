import * as THREE from 'three';
import { pickTier } from '../engine/quality.js';
import { FAMILIES, GREAT, KINDS, YARDS, PORCHES, buildLooks } from './buildingStyles.js';
import { Yard, Mason, C, drift } from './buildingKit.js';
import { FRONTS, grid } from './buildingParts.js';
import { DOORS, STEPS, REACH, HIGH, LOW } from './buildingDoors.js';
import { HEADS, THINGS, DEEP } from './buildingTops.js';
import { FLANKS, BACKS } from './buildingSides.js';
import { PANELS, CROWNS } from './buildingGreat.js';
import { WORKS } from './buildingWorks.js';
import { HouseBatch, pack } from './buildingBatch.js';
import { createBreath } from './buildingBreath.js';
import { layBlock } from './buildingBlocks.js';
import { createSkin } from './buildingSkin.js';
import { createBehind } from './behind.js';
import { LYING } from '../engine/field.js';

/**
 * world/buildings.js - the houses of the city, and how to put one somewhere.
 *
 * FOR WHOEVER LAYS THE STREETS
 *
 *   const H = props.buildings;
 *   const p = H.plan(seed, { width: 13, floors: 6, kind: 'warehouse' });
 *   H.put(items, x, z, yaw, p);                  // items: the chunk's own list
 *   for (const c of H.colliders(p, x, z, yaw)) pushCollider(bucket, c.x, c.z, c.hx, c.hz, c.top);
 *
 * plan() decides, put() places, and neither draws anything: a house becomes an item
 * in the chunk's list like a tree does, and props.fill() has it drawn. Everything in the
 * wish list is optional. Ask for a width and you get a house that can be made exactly
 * that wide without looking stretched (at most an eighth); ask for a kind and the nearest
 * width it has. Narrow houses are 6 to 10 m wide, the large ones begin at 9 and go
 * to 18. What comes back:
 *
 *   kind, seed, row          what it is; the same seed and wishes give the same house
 *   shape                    a word for its geometry: two houses with the same one are twins
 *   w, d, h, floors          metres across its front, metres deep, to the eaves, storeys
 *   doors                    [{ x, z, w, step }] in the house's own frame: step is how far
 *                            the door lies back from the front, w how wide the way in is
 *   front                    how far what is SOLID stands out before the front wall: the
 *                            steps, the bay, the little garden. Up to 2.8 m. Keep the
 *                            kerb, the lamps and the trees outside of it.
 *   side                     how far a round corner stands out past the side of the house, nearly always 0
 *   over                     how far awnings, balconies and cornices hang over the pavement
 *   r                        how far it reaches from its middle
 *
 * The frame of a house: x along its front, z out of the front toward the street, the
 * middle of the GROUND it stands on at 0, 0. yaw 0 looks toward +z, which is at the
 * camera; yaw PI/2 toward +x, the front of a house on the left side of the street;
 * -PI/2 toward -x. Turn a house by quarter turns only: colliders are square to the world.
 * place(p, x, z, yaw, lx, lz) turns a point of the house into a point of the world.
 *
 * A whole side of a street at once: row(seed, length, wishes) returns plans that fill
 * `length` to the centimetre (from 12 m up; 6 to 10 m is one house), each with `at`, the
 * middle of its front along the row. No two that stand side by side are the same shape.
 * For a row on the left of the street (fronts toward +x) going away from the camera:
 *   for (const p of H.row(seed, 48)) H.put(items, frontX - p.d / 2, z0 - p.at, Math.PI / 2, p);
 * It is the front that stands on the line, whatever the depth behind it.
 *
 * A whole block, two rows back to back or one large building: block(), see buildingBlocks.js.
 *
 * THE PAVEMENT. Houses stand on a level `kerb` (0.15 m) above the road, and their feet go
 * another 24 cm into the ground, so a pavement of that height meets them without a gap.
 * put() takes that level as its last argument; the tops colliders() returns are above the
 * house's own foot, so add it there too. Between two rows of houses there are 18.8 m: room
 * for three metres of pavement clear of nearly every step, and a street. When the pavement
 * is laid, set `paved`: the light of the shop windows, and the benches and bins in front of the
 * houses (leftOut() in world.js), come up onto it from the road.
 *
 * A chunk owns the houses whose middle lies in it, and nothing may be solid more than
 * about 4.9 m outside the chunk that owns it (world.js, queryAABB). colliders() returns
 * pieces no bigger than that; give each piece to the chunk its own middle is in. Some of
 * them are steps: 1.34 m high and a place to hop onto.
 *
 * IN THE ROAD. works(items, x, z, yaw, hx, hz, top, r) fills a box with kerbstones, bricks on
 * pallets or a skip (buildingWorks.js), flat on top and to be climbed: push the collider yourself.
 * It is drawn with the houses, so it costs no call. Every chunk of the city has to have four
 * things to climb on, two of them no higher than a metre; world.js sees to it after the houses.
 *
 * LAMPS. Call halo(x, y, z) for a street lamp that is lit, between begin() and end() as props.js
 * does, and it gets the glow in the mist that the lamps on the houses have (buildingBreath.js).
 * It is there from the second level up (`breath` is null on the lowest).
 *
 * Leave at least five metres between blocks. The Protector does not plan his way.
 *
 * NO TWO ALIKE. A house is a front, a door with its steps, a roof, two flanks, a back and
 * what stands on the roof, each out of a small stock, each side as likely as its mirror
 * image, in one of 410 liveries. `serial` (a number no other house within two chunks has)
 * deals them so that two houses of one livery are never of one shape: see deal().
 *
 * WHAT IT COSTS. Everything is drawn by one material out of one set of buffers in one
 * call (buildingBatch.js); once more for the sun and once more for the puddles. So what
 * counts is triangles. Each piece exists three times over: `near` has real frames, sills,
 * railings and lamps; `middle` has depth but draws its frames on the glass; `far` is a
 * box with windows that line up with the real ones to the centimetre. Where one takes over
 * from the other both are there for a third of a second, each pixel either the one or the
 * other (FADE in buildingSkin.js). detail (0..1) sets how fine and how far: 1 is a computer.
 */

const computer = () => typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;

/** One number for how much a house may cost. Picked once: shapes cannot change in mid-run without a hitch. */
export function cityDetail() {
  try { const d = new URLSearchParams(location.search).get('detail'); if (d !== null) return Math.max(0, Math.min(1, +d)); } catch { /* no address bar */ }
  const { level } = pickTier();
  if (level === 0) return 0;
  return level < 2 ? 0.3 : level < 3 ? 0.5 : computer() ? 1 : 0.6;
}

export const hash = (a, b) => {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x7f4a7c15, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
};
const pick = (list, r) => list[Math.min(list.length - 1, Math.floor(r * list.length))];

/* -------------------------------------------------------------- the stock */

/** A house may leave these off. One bit each, so that what it wears is one number. */
/** How high the houses stand above the road. */
const KERB = 0.15;
const EXTRAS = ['shutters', 'boxes', 'coolers', 'garden', 'balcony', 'awning', 'sign', 'ivy'];
/** And this one not the house but the weather decides: what the snow has heaped against it. */
const DRIFT = 1 << EXTRAS.length;

/**
 * Builds every piece at every distance, all into one heap.
 * @returns {{yard: Yard, parts: Object<string, {W:number, out:number, F:object|null, g:Array}>}}
 */
export function buildStock(detail) {
  const yard = new Yard();
  const parts = {};
  // Between the door, the railings and the porch there is wall for the snow to blow against.
  const bare = (name, F, W) => {
    const not = [YARDS[name], PORCHES[name], F.door && [F.door[0] - 1.4, F.door[0] + 1.4]].filter(Boolean).sort((a, b) => a[0] - b[0]), out = [];
    let s = 0.05;
    for (const q of not) { out.push([s, q[0], 0.3]); s = Math.max(s, q[1]); }
    return [...out, [s, W - 0.05, 0.3]];
  };
  /** What the smallest level holds up against the sun in place of a wall: a sheet as wide and as high. */
  const card = (W, yard, top) => {
    const M = new Mason(2, false, yard);
    M.side(0, 0, 0, 1, 0);
    M.quad([0, 0, 0], [W, 0, 0], [W, top, 0], [0, top, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]);
    return Object.values(yard.take(M)).map((r) => [0, ...r]);
  };
  const add = (name, W, out, make, F = null, brick = C.WALL, drifts = null) => {
    const g = []; let first = null;
    for (let lod = detail > 0 ? 0 : 1; lod < 3; lod++) {
      const M = new Mason(lod, detail > 0.8, yard);
      if (F) M.life = F.life ?? 0;
      M.brick = brick;
      make(M);
      if (drifts && detail > 0 && lod < 2) { M.side(0, 0, 0, 1, 0); M.as('drift', () => { for (const q of drifts) drift(M, ...q); }); }
      first = first || M;
      const got = yard.take(M), runs = [];
      for (const k in got) runs.push([k === 'core' ? 0 : k === 'drift' ? DRIFT : 1 << EXTRAS.indexOf(k), ...got[k]]);
      g[lod] = runs;
    }
    if (!g[0]) g[0] = g[1];
    let top = 0;
    for (const [, a, , n] of g[2]) for (let i = a; i < a + n; i++) top = Math.max(top, yard.P[yard.I[i] * 3 + 1]);
    if (detail === 0) g[3] = out === 9 ? g[2] : out === 3 ? [] : card(W, yard, top);
    parts[name] = { name, W, out, F, g, top, lamps: first.lamps, vents: first.vents };
  };
  for (const k in FRONTS) { const F = grid({ ...FRONTS[k] }); add(k, F.W, F.out ?? 1, (M) => F.make(M, F), F, C.WALL, bare(k, F, F.W)); }
  for (const k in PANELS) { const F = grid({ ...PANELS[k] }); add(k, F.W, F.out ?? 1, (M) => F.make(M, F), F, C.WALL, [[0, F.W, 0.24]]); }
  for (const k in DOORS) add(`door ${k}`, 1, 3, (M) => DOORS[k].make(M));
  for (const k in HEADS) {
    // A cornice has no business being stretched, so a roof comes in two widths.
    for (const W of k === 'deck' ? [7.4] : k === 'glass' ? [9] : [6.9, 8.6]) add(`head ${k} ${W}`, W, 9, (M) => HEADS[k].make(M, W));
  }
  for (const k in THINGS) add(`thing ${k}`, 1, 9, (M) => THINGS[k].make(M));
  for (const k in WORKS) add(`works ${k}`, WORKS[k].w, 9, (M) => WORKS[k].make(M));
  for (const k in FLANKS) add(`flank ${k}`, DEEP, FLANKS[k].out ?? 0.5, (M) => FLANKS[k].make(M), null, C.PARTY, k === 'blind' ? null : [[0, DEEP, 0.55]]);
  for (const k in BACKS) add(`back ${k}`, 7.2, BACKS[k].out ?? 0.5, (M) => BACKS[k].make(M), null, C.PARTY, [[0, 7.2, 0.5]]);
  for (const k in CROWNS) { const K = CROWNS[k], F = K.n ? grid({ ...K }) : null; add(`crown ${k}`, K.W ?? 1, 9, (M) => K.make(M, F), F); }
  return { yard, parts };
}

/* --------------------------------------------------------------- the plan */

const STRETCH = 0.1;
const LONGEST = 9.8;
/** Flanks and backs are drawn to one measure: a ground floor of four metres and storeys of 3.2. */
const SIDE = { n: 7, g: 4, f: 3.2, cut: 2 };

/** Every width a house of this kind can have, with what it is made of then. */
const WIDTHS = [];
for (const kind in FAMILIES) for (const front of FAMILIES[kind].fronts) WIDTHS.push({ kind, front, W: FRONTS[front].W, share: FAMILIES[kind].share / FAMILIES[kind].fronts.length });
for (const kind in GREAT) {
  const K = GREAT[kind];
  if (K.fixed) WIDTHS.push({ kind, W: K.fixed[0], share: K.only ? 0 : K.share });
  else for (let n = K.w[0]; n <= K.w[1]; n++) WIDTHS.push({ kind, nx: n, W: n * K.panel, share: K.only ? 0 : K.share / (K.w[1] - K.w[0] + 1) });
}

/** Turned by quarters, without the noise of a sine. */
const turnOf = (yaw) => ((Math.round(yaw / (Math.PI / 2)) % 4) + 4) % 4;
const COS = [1, 0, -1, 0], SIN = [0, 1, 0, -1];

/**
 * @param {{kinds:object, tex:object, night:object, group:THREE.Group}} o  kinds and group are props.js's own
 */
export function createBuildings({ kinds, tex, night, group, engine = null }) {
  // Where the sun stands, and the two ways across its light: its shadow map is a square held up against it.
  const SUN = (engine && engine.sunDir) || new THREE.Vector3(-0.56, 0.68, 0.47).normalize();
  const ACROSS = new THREE.Vector3(0, 1, 0).cross(SUN).normalize(), UPWARD = new THREE.Vector3().copy(SUN).cross(ACROSS).normalize();
  const detail = cityDetail();
  const looks = buildLooks();
  const { yard, parts } = buildStock(detail);
  const skin = createSkin(tex, looks, night);
  const mesh = new HouseBatch(yard, skin.material, skin.depth, skin.since);
  group.add(mesh);
  // How much of the sky is the town's own, or no photograph of anywhere else: see FADE in buildingSkin.js.
  const ours = (name) => (name === 'forest' || name === 'mountain' || name === 'beach' ? 0 : 1);
  mesh.before = () => { const L = engine && engine.look; skin.town.value = L ? ours(L.skyA) * (1 - L.w) + ours(L.skyB) * L.w : 1; if (heaped() !== drifts) H.again = true; if (view && !view.free && engine && engine.camera && houseOf(engine.camera.position) !== within) H.again = true; };
  // The cheapest phones go without: see THIRTEEN, what to leave out first.
  const breath = detail > 0 ? createBreath(night) : null;
  if (breath) group.add(breath.mesh);

  /* ---- deciding ---- */

  /**
   * Which livery and which variation. Two houses whose serials differ by less than 400
   * never come out the same: the livery is the serial counted round and round, and each
   * time round the variation moves on by one from where this livery starts.
   */
  function deal(serial, K, ways) {
    const rows = looks.rows[K.name], i = ((serial % rows.length) + rows.length) % rows.length;
    const start = Math.floor(hash(i * 31 + 7, K.salt) * ways);
    return { row: rows[i], way: (start + Math.floor(serial / rows.length)) % ways };
  }
  Object.keys(KINDS).forEach((name, i) => { KINDS[name].name = name; KINDS[name].salt = i * 101 + 3; });

  function choose(seed, { width = 0, floors = 0, kind = '', not = '', kindsOf = null }) {
    const fits = (q) => (!width || Math.abs(width / q.W - 1) <= STRETCH) && (!floors || !q.front || (floors >= FRONTS[q.front].min && floors <= FRONTS[q.front].n));
    const mine = WIDTHS.filter((q) => (kind ? q.kind === kind : (kindsOf ? kindsOf.includes(q.kind) : q.share > 0) && q.kind !== not));
    const can = mine.filter(fits);
    if (!can.length) return (mine.length ? mine : WIDTHS).slice().sort((a, b) => Math.abs(a.W - (width || 7)) - Math.abs(b.W - (width || 7)))[0];
    let t = 0;
    for (const q of can) t += q.share || 1;
    t *= hash(seed, 11);
    for (const q of can) { t -= q.share || 1; if (t <= 0) return q; }
    return can[can.length - 1];
  }

  /**
   * @param {number} seed
   * @param {{width?:number, depth?:number, floors?:number, kind?:string, kinds?:string[], front?:string, not?:string, row?:number,
   *   serial?:number, unlike?:string[], again?:Function, trade?:number, left?:string, right?:string, back?:string, corner?:number}} [o]
   *   kinds   any of these; front: this very one (buildingParts.js)
   *   row     this livery, counted within the kind
   *   serial  see NO TWO ALIKE above; left out, it is made from the seed
   *   unlike  shapes that stand next to it; again(kind): the next free serial, should the first one give one of those
   *   size    a line of WIDTHS, for asking again
   *   trade   what it sells if it has a shop, 0..7; see trade() in buildingSkin.js
   *   left, right, back   'blind' where a neighbour stands, or the name of a flank (buildingSides.js)
   *   corner  which corner of a large one is round: -1 its left, 1 its right
   */
  function plan(seed, o = {}) {
    const q = o.size ? WIDTHS[o.size - 1] : o.front ? WIDTHS.find((w) => w.front === o.front) : choose(seed, { ...o, kindsOf: o.kind ? null : o.kinds });
    let serial = o.serial ?? Math.floor(hash(seed, 37) * 400);
    for (let i = 0; ; i++) {
      const p = (q.front ? house : large)(seed, q, o, serial);
      // Whoever has to try again takes a fresh serial: any other number might be somebody else's.
      if (i <= 7 && o.unlike && o.unlike.includes(p.shape)) { serial = o.again ? o.again(q.kind) : serial + 401; continue; }
      // Asked again with the same wishes and other flanks it is the same house.
      p.wish = { ...o, front: q.front, kind: q.kind, size: WIDTHS.indexOf(q) + 1, serial, unlike: null, again: null };
      return p;
    }
  }

  const base = (seed, K, q, o, w, d, h, n) => ({
    kind: K.name, seed, w, d, h, floors: n, die: ((o.trade ?? Math.floor(hash(seed, 59) * 8)) + 0.04 + 0.9 * hash(seed, 53)) / 8, on: 0, doors: [], solid: [], pieces: [], glow: [], front: 0, side: 0, over: 1.2, flip: false, shape: '', row: 0, r: Math.hypot(w, d) / 2 + 1,
  });

  /** One more piece. x, z, turn: where its own left corner goes, in quarter turns; F: the storeys it is made of. */
  function piece(p, name, x, y, z, turn, sx = 1, sy = 1, sz = 1, F = null, cut = 0) {
    const part = parts[name];
    p.pieces.push({ part, x, y, z, turn, sx, sy, sz, cut, at: F ? F.cut : 2, f: F ? F.f : 3, all: !!F || name.startsWith('flank') || name.startsWith('back') });
  }
  const shut = (p, x0, x1, z0, z1, top) => p.solid.push([x0, x1, z0, z1, top]);

  /** A flank or a back, brought to the height of the house by leaving storeys out and stretching what is left. */
  function side(p, name, x, z, turn, len, W) {
    const k = Math.max(2, Math.min(SIDE.n, Math.round((p.h - SIDE.g) / SIDE.f) + 2));
    piece(p, name, x, 0, z, turn, len / W, p.h / (SIDE.g + SIDE.f * (k - 2)), 1, SIDE, SIDE.n - k);
  }
  /** One side of the house from its front to its back: in two pieces if it is a deep house. */
  function flank(p, d, name, second) {
    const { w, d: D } = p, n = D > DEEP * 1.36 ? 2 : 1, L = D / n;
    for (let i = 0; i < n; i++) side(p, `flank ${i ? second : name}`, (d * w) / 2, d < 0 ? D / 2 - L * (i + 1) : D / 2 - L * i, d < 0 ? 3 : 1, L, DEEP);
  }

  /** One house of a row. */
  function house(seed, q, o, serial) {
    const K = FAMILIES[q.kind], F = parts[q.front].F;
    const heads = [...new Set(K.heads)], ups = F.n - F.min + 1;
    const doors = F.door ? K.doors.filter((k) => DOORS[k].up === F.door[1]) : [null];
    const ways = 2 * heads.length * doors.length * ups;
    const { row, way } = deal(serial, K, ways);
    // What the variation leaves open: every way is a different house.
    let w4 = way;
    const flip = w4 % 2 === 1; w4 = Math.floor(w4 / 2);
    const head = heads[w4 % heads.length]; w4 = Math.floor(w4 / heads.length);
    const n = o.floors ? Math.max(F.min, Math.min(F.n, o.floors)) : F.n - (w4 % ups); w4 = Math.floor(w4 / ups);
    const door = doors[w4 % doors.length];
    const w = o.width ? Math.max(F.W * (1 - STRETCH), Math.min(F.W * (1 + STRETCH), o.width)) : F.W;
    const sx = w / F.W, d = o.depth || (K.alone ? 9.4 : DEEP);
    const p = base(seed, K, q, o, w, d, F.up + F.g + (n - 2) * F.f, n);
    p.row = o.row >= 0 ? looks.rows[K.name][o.row % K.looks] : row;
    p.flip = flip;
    p.shape = `${q.front} ${flip ? 'left' : 'right'} ${n} ${head} ${door || '-'}`;
    for (const k in K.odds) if (hash(seed, 301 + EXTRAS.indexOf(k)) * 10 < K.odds[k]) p.on |= 1 << EXTRAS.indexOf(k);

    piece(p, q.front, -w / 2, 0, d / 2, 0, sx, 1, 1, F, F.n - n);
    if (door) {
      const s = F.door[0] * sx - w / 2, high = F.door[1] === 'high';
      piece(p, `door ${door}`, s, 0, d / 2, 0, sx);
      p.doors.push({ x: s, z: d / 2, w: 1.5 * sx, step: high ? 0.75 : 0.5 });
      for (const [half, a, b, top] of STEPS[F.door[1]]) shut(p, s - half * sx, s + half * sx, d / 2 + a, d / 2 + b, top);
      p.front = REACH[F.door[1]] - (high ? 0.45 : 0.05);
    } else p.doors.push({ x: 0, z: d / 2, w: 1.5, step: 0.8 });
    const yard = YARDS[q.front];
    if (yard) { const out = p.on & 8 || yard[2] < 0.8 ? yard[2] : Math.min(yard[2], 1.05); shut(p, yard[0] * sx - w / 2, yard[1] * sx - w / 2, d / 2, d / 2 + out, p.h); p.front = Math.max(p.front, out); }
    const porch = PORCHES[q.front];
    if (porch) { shut(p, porch[0] * sx - w / 2, porch[1] * sx - w / 2, d / 2, d / 2 + 1.85, F.up); p.front = 2.8; p.doors[0].x = (porch[0] + porch[1]) * 0.5 * sx - w / 2; }
    p.over = Math.max(1, F.out);
    for (const [s, gw] of F.glow || []) p.glow.push([s * sx - w / 2, d / 2 + 0.9, gw]);

    // The roof, and behind it, over a deep house, a flat one.
    const cls = head === 'deck' ? 7.4 : head === 'glass' ? 9 : Math.abs(w - 6.9) < Math.abs(w - 8.6) ? 6.9 : 8.6, T = HEADS[head];
    piece(p, `head ${head} ${cls}`, -w / 2, p.h, d / 2, 0, w / cls);
    if (d > DEEP + 0.1) { piece(p, 'crown lid', -w / 2, p.h + 0.12, -d / 2, 0, w, 1, d - DEEP); for (const [x, z, t, L] of [[w / 2, -d / 2, 2, w], [-w / 2, -d / 2, 3, d - DEEP], [w / 2, d / 2 - DEEP, 1, d - DEEP]]) piece(p, 'crown edge', x, p.h, z, t, L); }
    roofs(p, seed, T.flat === undefined ? [-2.1, -DEEP + 0.5] : T.flat, T.rise, !!T.wood);

    const ends = K.ends, named = (v, i) => v || ends[Math.floor(hash(seed, 71 + i) * ends.length * 0.999)];
    // (A house that is its own mirror image has its left neighbour on its right.)
    const [l, r] = flip ? [o.right, o.left] : [o.left, o.right];
    const a = named(l, 0); let b = named(r, 1); if (b === a && !r && ends.length > 1) b = ends[(ends.indexOf(a) + 1) % ends.length];
    flank(p, -1, a, 'party'); flank(p, 1, b, a === 'blind' ? 'blind' : 'party');
    side(p, `back ${o.back || K.backs[Math.floor(hash(seed, 73) * K.backs.length * 0.999)]}`, w / 2, -d / 2, 2, w, 7.2);

    for (let x0 = -w / 2, m = Math.ceil(w / LONGEST), i = 0; i < m; i++) for (let j = 0, mz = Math.ceil(d / LONGEST); j < mz; j++) shut(p, x0 + (w * i) / m, x0 + (w * (i + 1)) / m, -d / 2 + (d * j) / mz, -d / 2 + (d * (j + 1)) / mz, p.h);
    return finish(p);
  }

  /** Chimneys on the walls between houses, and in the middle whatever this one has up there. */
  function roofs(p, seed, flat, y, wood) {
    if (!flat) { piece(p, 'thing stack', p.w / 2 - 0.5, p.h + y - 1.5, p.d / 2 - DEEP / 2, 1); return; }
    const z = (k) => p.d / 2 + flat[0] + (flat[1] - flat[0]) * k, e = p.w / 2 - 0.42, h = (i) => hash(seed, 401 + i);
    piece(p, h(0) < 0.6 ? 'thing stack' : 'thing stack2', -e, p.h + y, z(0.2 + 0.25 * h(1)), 1);
    if (h(2) < 0.7) piece(p, h(3) < 0.4 ? 'thing stack' : 'thing stack2', e, p.h + y, z(0.55 + 0.25 * h(4)), 1);
    const what = wood ? ['', '', 'light'] : ['hatch', 'deck', 'light', 'hatch', ''];
    const t = pick(what, h(5));
    if (t) piece(p, `thing ${t}`, (h(6) - 0.5) * 1.2, p.h + y, z(0.5), h(7) < 0.5 ? 0 : 2);
  }

  /** A large one: walls of equal panels on all four sides. */
  function large(seed, q, o, serial) {
    const K = GREAT[q.kind];
    const ups = K.n ? K.n[1] - K.n[0] + 1 : 1;
    const ways = 2 * K.ways * ups;
    const { row, way } = deal(serial, K, ways);
    const flip = way % 2 === 1, v = Math.floor(way / 2) % K.ways, n = K.n ? (o.floors ? Math.max(K.n[0], Math.min(K.n[1], o.floors)) : K.n[1] - Math.floor(way / 2 / K.ways)) : 1;
    let nx = q.nx, nz = 0, w, d;
    if (K.fixed) [w, d] = K.fixed;
    else {
      nz = o.depth ? Math.max(1, Math.round(o.depth / K.panel)) : K.d[0] + Math.floor(hash(seed, 29) * (K.d[1] - K.d[0] + 0.999));
      w = nx * K.panel; d = nz * K.panel;
    }
    const sx = o.width ? Math.max(1 - STRETCH, Math.min(1 + STRETCH, o.width / w)) : 1, sz = o.depth ? Math.max(1 - STRETCH, Math.min(1 + STRETCH, o.depth / d)) : 1;
    w *= sx; d *= sz;
    const p = base(seed, K, q, o, w, d, 0, n);
    p.row = o.row >= 0 ? looks.rows[K.name][o.row % K.looks] : row; p.flip = flip;
    p.on = (1 << EXTRAS.length) - 1;
    p.shape = `${q.kind} ${Math.round(w)}x${Math.round(d)} ${flip ? 'left' : 'right'} ${n} ${v}`;
    p.over = 1.2;
    if (K.whole) {
      piece(p, `crown ${K.whole}`, 0, 0, d / 2, 0, sx, 1, sz);
      p.h = K.high; p.doors.push({ x: 0, z: d / 2, w: 2, step: 0.4 }); p.front = 1.2; p.r += 2;
    } else {
      const A = K.walls(nx, nz, v), F = parts[(A.back || A.front)[0]].F;
      p.h = F.up + F.g + (n - 2) * F.f;
      const wall = (list, turn, x, z, dx, dz, k) => {
        let s = 0;
        for (const name of list) {
          const W = name ? parts[name].W : K.panel, f = name && parts[name].F;
          if (name) {
            piece(p, name, x + dx * s, 0, z + dz * s, turn, k, 1, 1, f, f.n - n);
            const glow = f.glow, m = s + (W * k) / 2;
            if (glow) { const g = typeof glow === 'number' ? glow : glow[0][1]; p.glow.push([x + dx * m + 0.9 * -dz, z + dz * m + 0.9 * dx, g, turn]); }
            if (turn === 0 && /Door|Arch|Lift|Front|End/.test(name)) { p.doors.push({ x: x + m, z, w: 1.6, step: 0.6 }); p.front = Math.max(p.front, name === 'stateFront' ? 2.9 : name === 'hallEnd' ? 1.9 : 0.8); }
          }
          s += W * k;
        }
      };
      wall(A.front, 0, -w / 2, d / 2, 1, 0, sx);
      wall(A.right, 1, w / 2, d / 2, 0, -1, sz);
      wall(A.back, 2, w / 2, -d / 2, -1, 0, sx);
      wall(A.left, 3, -w / 2, -d / 2, 0, 1, sz);
      if (A.front.includes('stateFront')) shut(p, -w / 2 + 1.5, w / 2 - 1.5, d / 2, d / 2 + 2.0, p.h);
      if (A.front.includes('hallEnd')) { shut(p, -w / 2 + 0.6, w / 2 - 0.6, d / 2, d / 2 + 1.9, p.h); shut(p, -w / 2 + 0.6, w / 2 - 0.6, -d / 2 - 1.9, -d / 2, p.h); }
      // The roof.
      if (K.top === 'hip') piece(p, 'crown hip', 0, p.h, 0, 0, w / 13.2, 1, d / 13.2);
      else if (K.top === 'lid') piece(p, 'crown lid', -w / 2, p.h + 0.1, -d / 2, 0, w, 1, d);
      else piece(p, `crown ${K.top}`, 0, p.h, 0, 0, sx, 1, sz);
      if (K.crown) piece(p, `crown ${K.crown}`, 0, p.h, 0, 0);
      if (K.tower) { const z = d / 2 - 1.9; piece(p, `crown ${K.tower}`, 0, 0, z, 0); shut(p, -3.25, 3.25, d / 2, z + 3.25, 26); p.front = 1.4; }
      if (K.corner) {
        const c = CROWNS[K.corner], side_ = (o.corner ?? -1) * (flip ? -1 : 1), f = parts[`crown ${K.corner}`].F;
        piece(p, `crown ${K.corner}`, (side_ * w) / 2 - side_ * c.R * 0.35, 0, d / 2 - c.R * 0.35, 0, 1, 1, 1, f, f.n - n);
        shut(p, (side_ * w) / 2 - c.R * 0.9 - side_ * c.R * 0.35, (side_ * w) / 2 + c.R * 0.9 - side_ * c.R * 0.35, d / 2, d / 2 + c.R * 0.6, p.h);
        p.front = Math.max(p.front, c.R * 0.62); p.side = c.R * 0.6; p.r += 1;
      }
      if (K.things && !K.crown) for (let i = 0, m = Math.max(1, Math.round((w * d) / 75)); i < m; i++) piece(p, `thing ${K.things[(i + Math.floor(hash(seed, 83) * 7)) % K.things.length]}`, (hash(seed, 85 + i) - 0.5) * (w - 5.4), p.h + 0.1, d / 2 - 2.6 - ((i + hash(seed, 95 + i) * 0.7) / m) * (d - 5), i % 2 ? 1 : 0);
    }
    const mx = Math.ceil(w / LONGEST), mz = Math.ceil(d / LONGEST);
    for (let i = 0; i < mx; i++) for (let j = 0; j < mz; j++) shut(p, w * (i / mx - 0.5), w * ((i + 1) / mx - 0.5), d * (j / mz - 0.5), d * ((j + 1) / mz - 0.5), p.h);
    return finish(p);
  }

  /** Whoever is his own mirror image has his doors on the other side too. */
  function finish(p) {
    if (p.flip) {
      for (const t of p.doors) t.x = -t.x;
      for (const t of p.solid) [t[0], t[1]] = [-t[1], -t[0]];
      for (const t of p.glow) t[0] = -t[0];
    }
    return p;
  }

  /* ---- a row ---- */

  /** Widths to stand side by side so that, each stretched alike, they come out at `length`. */
  function line(seed, left, not, among, i, sum, length) {
    // Close enough to share the rest out. Of two near misses the one that stretches less.
    if (sum && Math.abs(length / sum - 1) <= STRETCH * 0.8 && left < 4.5) return [];
    if (i > 24) return null;
    const pool = among.filter((k) => k.front !== not && (sum + k.W) * (1 - STRETCH * 0.8) <= length);
    while (pool.length) {
      let t = 0;
      for (const k of pool) t += k.share || 1;
      t *= hash(seed, i * 31 + pool.length);
      let n = pool.length - 1;
      for (let j = 0; j < pool.length; j++) { t -= pool[j].share || 1; if (t <= 0) { n = j; break; } }
      const [k] = pool.splice(n, 1);
      const rest = line(seed, left - k.W, k.front, among, i + 1, sum + k.W, length);
      if (rest) return [k, ...rest];
    }
    return null;
  }

  /**
   * @param {{kinds?:string[], mix?:number, serials?:Function, ends?:Array, back?:string, depth?:number}} [o]  wishes as for plan(), and
   *   mix      how likely a house is to be of another kind than those asked for, 0..1
   *   serials  (kind) -> the next serial of that kind; see NO TWO ALIKE
   *   ends     names of flanks for the two open ends of the row, left and right as you look at the fronts
   * Every plan comes with `wish`: plan(p.seed, { ...p.wish, left: 'party' }) is the same house with another flank.
   */
  function row(seed, length, o = {}) {
    const all = WIDTHS.filter((q) => q.front && !FAMILIES[q.kind].alone);
    const among = all.filter((q) => !o.kinds || o.kinds.includes(q.kind)).map((q) => ({ ...q }));
    if (o.kinds && o.mix) for (const q of all) if (!o.kinds.includes(q.kind)) among.push({ ...q, share: (q.share * o.mix) / 3 });
    let ks = line(seed, length, '', among, 0, 0, length) || line(seed, length, '', all, 0, 0, length);
    if (!ks) { const k = among.filter((q) => q.W * (1 - STRETCH) <= length).sort((a, b) => b.W - a.W)[0]; ks = k ? [k] : []; }
    let sum = 0;
    for (const k of ks) sum += k.W;
    const f = sum ? Math.max(1 - STRETCH, Math.min(1 + STRETCH, length / sum)) : 1;
    let at = 0, before = null;
    return ks.map((k, i) => {
      const last = i === ks.length - 1;
      const p = plan(Math.floor(hash(seed, i * 7 + 3) * 1e9), { ...o, kinds: undefined, front: k.front, width: k.W * f, unlike: before ? [before] : undefined, trade: (Math.floor(hash(seed, 5) * 8) + i * 3) % 8,
        serial: o.serials ? o.serials(k.kind) : undefined, again: o.serials, left: i === 0 ? o.ends && o.ends[0] : 'blind', right: last ? o.ends && o.ends[1] : 'blind' });
      before = p.shape;
      p.at = at + p.w / 2;
      at += p.w;
      return p;
    });
  }

  /* ---- placing ---- */

  const _g = {};
  const house_ = { name: 'house', max: 170, house: true };

  function put(items, x, z, yaw, p, y = KERB) {
    const q = turnOf(yaw), c = COS[q], s = SIN[q], mx = p.flip ? -1 : 1, n = p.pieces.length;
    const at = new Float32Array(n * 16), face = new Float32Array(n * 4), list = [], lamps = [], vents = [];
    for (let i = 0; i < n; i++) {
      const e = p.pieces[i], a = COS[e.turn], b = SIN[e.turn], j = i * 16;
      // Columns of turn and stretch, then the mirror, then the house's own turn.
      const ax = a * e.sx * mx, az = -b * e.sx, bx = b * e.sz * mx, bz = a * e.sz, px = e.x * mx, pz = e.z;
      at[j] = ax * c + az * s; at[j + 2] = -ax * s + az * c; at[j + 5] = e.sy; at[j + 8] = bx * c + bz * s; at[j + 10] = -bx * s + bz * c;
      at[j + 12] = x + px * c + pz * s; at[j + 13] = y - 0.02 + e.y; at[j + 14] = z - px * s + pz * c; at[j + 15] = 1;
      // Which way it looks: what turns its back on you is not drawn. Roofs look everywhere.
      const nx = b * mx, nz = a; face[i * 4] = nx * c + nz * s; face[i * 4 + 1] = -nx * s + nz * c;
      face[i * 4 + 2] = face[i * 4] * at[j + 12] + face[i * 4 + 1] * at[j + 14]; face[i * 4 + 3] = e.part.out === 9 ? 1e6 : e.part.out;
      list.push(e.part.g, pack(p.row, e.cut, e.at, e.f));
      for (const [from, to] of [[e.part.lamps, lamps], [e.part.vents, vents]]) for (const [u, v, w, k] of from) to.push(at[j] * u + at[j + 8] * w + at[j + 12], v * e.sy + at[j + 13], at[j + 2] * u + at[j + 10] * w + at[j + 14], k);
    }
    // One fire in three is lit, and it is in one grate of the house; every other cellar has its boiler on.
    // How high it goes with everything that is on it, and the walls that hide what is behind it (behind.js).
    // Not every house is a box: the market is open below, and a steeple is none at all.
    let top = p.h;
    for (const e of p.pieces) if (e.part.out === 9) top = Math.max(top, e.y + e.part.top * e.sy);
    const K = KINDS[p.kind], solid = !!K && !K.land && p.kind !== 'market', turned = q % 2 === 1;
    const fire = hash(Math.round(x * 7), Math.round(z * 7) + 5), breathes = [];
    for (let i = 0, hot = false; i < vents.length; i += 4) if (vents[i + 3] ? fire > 0.5 : fire < 0.34 && !hot) { if (!vents[i + 3]) hot = true; breathes.push(vents[i], vents[i + 1], vents[i + 2], vents[i + 3]); }
    items.push({ k: house_, x, z, r: p.r, p, at, face, list, n, lv: -1, was: -1, at_: 0, seen: false, lamps, vents: breathes, on: p.on, flip: p.flip, die: p.die, top: top + y, walls: solid ? p.h + y : 0, hx: (turned ? p.d : p.w) / 2, hz: (turned ? p.w : p.d) / 2, out: Math.max(p.over, p.front || 0, p.side || 0) + 0.6 });
    // After dark the shops light the pavement in front of them (`pool` is props.js's own).
    if (kinds.pool) {
      for (const [gx, gz, w, turn] of p.glow) {
        place(p, x, z, yaw, gx, gz, _g);
        const across = (q + (turn || 0)) % 2 === 1, a = w * 0.72, b = 2.9;
        const m = new Float32Array(16);
        m[0] = across ? b : a; m[5] = 1; m[10] = across ? a : b; m[12] = _g.x; m[13] = y - (H.paved ? 0 : KERB) + 0.045; m[14] = _g.z; m[15] = 1;
        items.push({ k: kinds.pool, m, x: _g.x, z: _g.z, r: w, c: null });
      }
    }
  }

  /**
   * Something to climb on that belongs in a street (buildingWorks.js), filling a box 2hx by 2hz by `top`.
   * Low ones are for hopping on, high ones are reached from a low one; `r` 0..1 says which, and of what colour.
   */
  const dark = looks.rows.tenement.filter((i) => looks.data[(i * 16 + C.ACCENT) * 4 + 1] < 0.12);      // nobody paints a skip cream
  function works(items, x, z, yaw, hx, hz, top, r, y = 0) {
    const names = Object.keys(WORKS).filter((k) => !WORKS[k].street && !!WORKS[k].low === top < 1.5), name = names[Math.floor(r * names.length * 0.9999)], W = WORKS[name];
    const across = turnOf(yaw) % 2 === 1, a = across ? hz : hx, b = across ? hx : hz;
    const p = base(Math.floor(r * 1e6), KINDS.tenement, WIDTHS[0], {}, a * 2, b * 2, top, 1);
    p.kind = 'works'; p.shape = name; p.row = dark[Math.floor(r * 9973) % dark.length];
    piece(p, `works ${name}`, 0, 0, 0, 0, (a * 2) / W.w, (top + 0.02) / W.h, (b * 2) / W.d);
    put(items, x, z, yaw, p, y);
  }

  /** One of the small things along the kerb (`street` in WORKS), as big as it is, its front to yaw. Returns what it measures. */
  function thing(items, name, x, z, yaw, r, y = 0) {
    const W = WORKS[name], p = base(Math.floor(r * 1e6), KINDS.tenement, WIDTHS[0], {}, W.w, W.d, W.h, 1);
    p.kind = 'works'; p.shape = name; p.row = looks.rows.street[Math.floor(r * 9973) % looks.rows.street.length];
    piece(p, `works ${name}`, 0, 0, 0, 0, 1, 1, 1);
    put(items, x, z, yaw, p, y);
    return W;
  }

  function place(p, x, z, yaw, lx, lz, out = {}) {
    const q = turnOf(yaw), c = COS[q], s = SIN[q];
    out.x = x + lx * c + lz * s;
    out.z = z - lx * s + lz * c;
    return out;
  }

  /** What is solid about it: boxes square to the world, none wider than 9.8 m. The house itself comes last. */
  function colliders(p, x, z, yaw) {
    const a = {}, b = {};
    return p.solid.map(([x0, x1, z0, z1, top]) => {
      place(p, x, z, yaw, x0, z0, a); place(p, x, z, yaw, x1, z1, b);
      return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, hx: Math.abs(a.x - b.x) / 2, hz: Math.abs(a.z - b.z) / 2, top };
    });
  }

  /* ---- drawing ---- */

  // How far the near and the middle shape go, in `near`s of the tier, measured from the
  // wall and not from the middle of the house.
  const REACHES = detail > 0.8 ? [2.3, 5.2] : detail > 0 ? [1.0, 2.6] : [-9, 0.85];
  // The shadow is thrown by the middle shape close by and by the far one beyond. On the
  // smallest phone always by the far one: its outline is the same, and there the shadows
  // cost more than the houses did.
  const fine = detail > 0 ? 24 : -99;
  /** How long one shape takes to give way to the next (FADE, buildingSkin.js), and how far back you go before it does so again. */
  const TURN = 1 / 3, BACK = 1.5;
  let ex = 0, ez = 0, dn = 0, dm = 0, view = null, drifts = 0;
  let sx = 0, sz = 0, half = 1e9, hiding = false, waits = 0;
  /**
   * THE CAMERA IN A HOUSE. It stands behind you and never turns, so close behind a row it is in one. Walls are not there
   * from behind, but sills, bars and bays would hang across the picture: that house is left out, all but its shadow.
   */
  const close = []; let within = null;
  const holds = (it, c) => Math.abs(c.x - it.x) < it.hx + 0.25 && Math.abs(c.z - it.z) < it.hz + 0.25 && c.y < it.top;
  const houseOf = (c) => { for (const it of close) if (holds(it, c)) return it; return null; };
  /** Can anything of this house throw a shadow onto the map? Whatever lies beside it is drawn for nothing. */
  function inSun(it) {
    const x = it.x - sx, z = it.z - sz, u = x * ACROSS.x + z * ACROSS.z, v = x * UPWARD.x + z * UPWARD.z, r = it.r * 0.7;
    return Math.abs(u) - it.r < half && v - r < half && v + r + it.top * UPWARD.y > -half;
  }

  const behind = createBehind();
  /**
   * Is the camera where a list for (ex, ez) expects it? After a jump to somewhere else it has yet to get
   * there: then nothing is left out, and `again` asks world.js for another list in the next picture.
   */
  const there = (c) => !!c && Math.abs(c.position.x - ex) < 6 && Math.abs(c.position.z - ez) < 6 && c.position.y < 9;
  /** All the houses there are, one by one, between begin() and the first draw(): who hides whom has to be known before. */
  function stand(it) {
    if (!it.walls) return;
    if (hiding) behind.wall(it.x, it.z, it.hx, it.hz, it.walls); else if (waits > 0 && waits < 30) H.again = true;
  }
  /** Is something this wide and high behind houses? For everybody who fills a list. */
  const hides = (x, z, r, top) => hiding && behind.hides(x, z, r, r, top);

  const heaped = () => { const k = LYING.uSnowK.value; return Math.max(k.x, k.y, k.z, k.w) > 0.12 ? DRIFT : 0; };

  /** Before the first house of a list. px, pz: where the player is; the camera stands 5.4 m behind. */
  function begin(px, pz, v) {
    view = v; ex = px; ez = pz + 5.4;
    const box = engine && engine.sunBox;
    sx = px; sz = pz - (box ? box.ahead : 0); half = box ? box.half + 2 : 1e9;
    dn = Math.max(-50, v.near * REACHES[0]); dm = Math.max(dn + 8, v.near * REACHES[1]);
    // Is there snow anywhere between here and the end of what you see?
    drifts = heaped();
    const cam = engine && engine.camera;
    hiding = H.hiding && !view.free && there(cam);
    waits = hiding || !H.hiding || view.free ? 0 : waits + 1; H.again = false;
    if (hiding) behind.begin(cam.position.x, cam.position.y, cam.position.z, view.tan);
    close.length = 0; within = null;
    mesh.begin();
    if (breath) breath.begin();
  }

  function draw(it, ahead) {
    const dx = it.x - ex, dz = it.z - ez, d = Math.sqrt(dx * dx + dz * dz) - it.r * 0.5;
    // Seen, or only good for its shadow?
    const near = view.free || (ahead + it.r > -1.5 && Math.abs(dx) - it.r < 4 + Math.max(0, ahead) * view.tan);
    if (d < 14) close.push(it);
    const inside = !view.free && !!engine && !!engine.camera && holds(it, engine.camera.position);
    if (inside) within = it;
    const seen = near && !inside && !(hiding && behind.hides(it.x, it.z, it.hx + it.out, it.hz + it.out, it.top));
    const sun = d < 46 && inSun(it), pool = detail > 0 && seen && d < 60;
    if (breath && near) {
      if (seen && d < 42 && night.value > 0.01) for (let i = 0, a = it.lamps; i < a.length; i += 4) breath.halo(a[i], a[i + 1], a[i + 2], a[i + 3], 0.8);
      if (d < 62) for (let i = 0, a = it.vents; i < a.length; i += 4) breath.puffs(a[i], a[i + 1], a[i + 2], a[i + 3], 0.55 + 0.4 * it.die, it.die);
    }
    // Which of its three shapes: near, middle or far. One that was not in sight before has nothing to turn from.
    const now = mesh.made, lv = d < dn + (it.lv === 0 ? BACK : 0) ? 0 : d < dm + (it.lv < 2 ? BACK : 0) ? 1 : 2;
    if (it.lv !== lv) { if (seen && it.seen) { it.was = it.lv; it.at_ = now; } else it.was = -1; it.lv = lv; }
    it.seen = seen;
    let age = it.was >= 0 ? now - it.at_ : 9;
    if (!(age >= 0 && age < TURN)) { it.was = -1; age = 1.28; }
    const a = Math.round(age * 100) + it.die * 0.998, w = a + 64, { main, sun: shade, pool: wet } = mesh, back = view.free ? 1e9 : 3.6;
    // A wall you stand behind is left out. But what stands out from it, a bay or a stoop, is seen past the corner of
    // the house from as many times further behind as you are further off.
    for (let i = 0; i < it.n; i++) {
      const j = i * 4, f = it.face, facing = ex * f[j] + ez * f[j + 1] - f[j + 2] > -(f[j + 3] * Math.max(1, d) + back);
      // The map is made of what turns its back on the sun. On the other side there are only the bays and
      // the railings to throw one, and the smallest level has those round the corner and no further.
      const g = it.list[i * 2], shady = sun && (detail > 0 || d < 12 || f[j + 3] > 1e5 || f[j] * SUN.x + f[j + 1] * SUN.z < 0.01);
      if (!facing && !shady) continue;
      const code = it.list[i * 2 + 1];
      if (facing && seen) {
        runs(main, g[lv], mesh.slot(it.at, i * 16, code, a, it.x, it.z), it, drifts);
        if (it.was >= 0) runs(main, g[it.was], mesh.slot(it.at, i * 16, code, w, it.x, it.z), it, drifts);
      }
      if (shady || (pool && facing)) {
        const slot = mesh.slot(it.at, i * 16, code, 128 + it.die * 0.998, it.x, it.z);
        if (shady) runs(shade, g[d < fine ? 1 : detail > 0 || d < 12 ? 2 : 3], slot, it);
        if (pool && facing) runs(wet, g[2], slot, it);
      }
    }
  }
  function runs(list, g, slot, it, also = 0) {
    if (slot < 0) return;
    const on = it.on | also;
    for (let i = 0; i < g.length; i++) { const r = g[i]; if (r[0] === 0 || (r[0] & on)) list.add(it.flip ? r[2] : r[1], r[3], slot); }
  }
  const end = () => { mesh.end(); if (breath) breath.end(); };
  /** A lamp in the street that is lit, told between begin() and end(): it gets the same glow as the ones on the houses. */
  const halo = (x, y, z, size = 1.5, much = 1) => { if (breath && night.value > 0.01) breath.halo(x, y, z, size, much); };

  const H = { breath, halo, plan, row, put, works, thing, place, colliders, detail, kinds: Object.keys(KINDS), material: skin.material, mesh, parts, begin, draw, end, looks, high: HIGH, low: LOW, kerb: KERB, paved: false, stand, hides, hiding: true, again: false };
  H.block = (seed, o) => layBlock(H, seed, o);
  return H;
}
