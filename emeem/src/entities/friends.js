import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import { inFallsVoid, fallsLipZ, biomeAt, bandWarp, FOREST, BEACH, CITY, BIOME_LEAD, BIOME_BAND, BIOME_COUNT, LAKE_Z0, LAKE_HALF_Z } from '../world/biome.js';
import { shoreNear } from '../world/coast.js';
import { createFriendsMaterial } from './friendsSkin.js';
import { createFriend, wrapPi } from './friendsRig.js';
import { createTread } from './friendsTread.js';

/**
 * entities/friends.js  -  three people who live here.
 *
 * Two grown-ups and a kid. They stand about or stroll, talk, point at things, wave
 * to you, and run for it when they see the Protector. They are not part of the
 * game: nothing collides with them, nothing scores, nothing makes a sound, and the
 * Protector does not know that they exist. This file decides WHEN and WHERE they
 * are and WHAT they do; friendsRig.js moves them, and friendsBody.js and
 * friendsSkin.js are what they look like.
 *
 * YOU MEET THEM NOW AND THEN. They used to be about all the time, running along
 * with you, and it was too much of them. Now there are places where you come
 * across them: some way into the wood, just before the beach, and in the city. See
 * PLACES. In between there is nobody, and that costs nothing. They are there when
 * you come up to them, they wave as you go by, and they stay behind.
 *
 * NOBODY COMES OR GOES IN THE PICTURE. They are only ever put down where no pixel of
 * them shows - so deep in the haze that they are the colour of it, behind a house,
 * or off the side of the screen - and only taken away where none does. See
 * hidden(). There is no fading at all.
 *
 * NOBODY IS EVER CAUGHT. A person who sees the Protector within sixteen metres,
 * or has it within nine whatever is in between, jumps out of his skin and runs,
 * faster than it can, by a way that was looked at first: not into a corner, not
 * into the water. The kid is never left behind.
 */

const TAN_V = Math.tan((68 / 2) * Math.PI / 180);
const CAM_BACK = 5.4;
const WALK = 1.30, SPRINT = 11;
/** The steepest sand they will walk on, and the steepest they will stop on. */
const STEEP = 0.62, LEVEL = 0.26;
/** How far the Protector's hands reach from its middle, at size 1. It runs with
 *  its arms held out, so this is twice the box it collides with; and swimming,
 *  it reaches further still. */
const REACH = 1.88, STROKE = 2.55;
/** Nobody is put down nearer to the Protector than this. */
const WELL_AWAY = 20;
/** Far enough into the fog that all of a person is the fog's own colour. */
const FOGGED = 0.90;
/** Metres outside the side of the picture before somebody counts as out of it:
 *  the length of an arm and a bit. */
const MARGIN = 1.2;
/** Where the shadow of a head falls: the sun is behind you and to the left. */
const SHADE_X = 1.65, SHADE_Z = -1.40;
/** How far out of the picture they have to start, so that neither they nor their
 *  shadow are in it: on the left it is the shadow that decides. */
const OFFSTAGE = (x, half) => (x < 0 ? 1.65 + 1.4 * half + 0.7 : MARGIN + 0.7);
/** The near shore of the lake with the falls in it, as far down it as anybody goes. */
const SHORE = -(LAKE_Z0 - LAKE_HALF_Z - 7.8);
/** How much of the ground round a party is known at a time, each way. */
const PATCH = 22, WIDE = PATCH * 2, CELLS = WIDE * WIDE;
/** Where you come across them, in metres down the road, and again every time the
 *  places come round. The wood the run starts in is only as long as its lead. */
const LAP = BIOME_BAND * BIOME_COUNT, PLACES = [
  BIOME_LEAD + BIOME_BAND * (FOREST + 0.57),                       // a dozen seconds into the wood
  BIOME_LEAD + BIOME_BAND * BEACH - 24,                            // the last of the rocks before the beach
  BIOME_LEAD + BIOME_BAND * (CITY + 0.45),
];
/** After the first three, no sooner than this many seconds after the last time. */
const REST = 60;
/** And for somebody who is not going anywhere, or has a mission to do: after this
 *  long they come walking by, and then again after that long. */
const FIRST_CALL = 24, NEXT_CALL = 80;
/** How long they stay with somebody who stays with them. */
const COMPANY = 20;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mix = (a, b, t) => a + (b - a) * t;
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
const rand = (a, b) => a + (b - a) * Math.random();
const coin = () => (Math.random() < 0.5 ? -1 : 1);

/** Things that stand up off the ground but have no collider to be found by. The
 *  rocks are the low ones you run straight over; a shoe would go into them. */
const SOFT = /^(bush|shrub|buoy|crate|tyre|bench|hydrant|bin1|trash|carton|rock|branch)/;

export function createFriends(ctx) {
  const { state, world } = ctx;
  const skin = createFriendsMaterial(THREE, ctx.renderer);
  const ground = (x, z) => world.sampleGroundY(x, z);
  const waterNear = (x, z, r) => shoreNear(x, z, r, state.env);
  const group = new THREE.Group();
  group.name = 'friends';
  group.visible = false;

  // ---------------------------------------------------------------- who, where
  /** One of them. `mode` is calm, startle, flee, puff or aside. */
  const folk = ['grownup', 'redhead', 'kid'].map((kind, i) => {
    const f = createFriend(kind, skin.material, ground);
    group.add(f.mesh);
    return {
      f, m: f.m, kind, kid: kind === 'kid', i, band: null,
      mode: 'calm', t: 0, wallH: 0, wallT: -9, goalX: 0, goalZ: 0, goalAt: -9, planAt: -9, path: new Float32Array(128), steps: 0, tight: true, gx: 0, gz: 0, way: 0, side: 0, planIn: 0, spin: 0, near: 99, best: 99, slow: 0,
      delay: -1, watchIn: i * 0.05, dodgeX: 0, dodgeZ: 0, dodgeFor: 0, dodgeV: 0, letBy: false,
      waveIn: 1, waveT: 0, waveGap: 0, waves: 0, clear: false, clearIn: i * 0.08, framed: false, unseen: 9, act: '', actT: 0, actIn: 1, skipIn: 3, skipT: 0, long: false,
    };
  });
  const tread = createTread(folk.map((w) => w.f), ground);
  group.add(tread.mesh);
  const patch = () => ({ x: 1e9, z: 0, at: -9, n: 0, box: new Float64Array(4 * 260), m: 0, soft: new Float64Array(3 * 300), cell: new Uint8Array(CELLS), charted: false, wet: false, dunes: false });
  const [grownup, redhead, kid] = folk;
  for (const w of folk) w.own = patch();

  // The ground they are thinking of going to. Not the ground they are on: while
  // they were asking after somewhere else, that is what they walked by.
  let yonder = patch();
  /** A party: one to three of them who are doing something together. */
  const band = (n) => ({
    n, who: [], mode: 'go', t: 0, until: 8, thinkIn: 0, age: 0, tries: 0, out: 1, greeted: false,
    x: 0, z: 0, unseen: 0, calmT: 0, scared: false, company: 0, leaving: false,
    patch: patch(),
  });
  // One party, all three of them: with so few meetings nobody should be missing.
  const bands = [band(0)], all = bands[0];

  let warmed = false, wasOn = false, met = 0, clock = 0;
  /** Are they about? Which of the places has been had, how long since, and has
   *  anybody set eyes on them yet. */
  const visit = { on: false, seen: false, place: -1, count: 0, since: 0, tryIn: 0, keep: false, now: false };
  // How fast you are really getting along, with the wobble taken out. Taken from
  // where you were and not from the velocity: held against a boulder that still
  // says seven metres a second, and they would plan to meet you fifty metres on.
  const run = { x: 0, z: 0 }, was = { x: 0, z: 0 };

  function gather(b, who) {
    b.who.length = 0;
    for (const w of who) { b.who.push(w); w.band = b; }
  }

  // ------------------------------------------------------------- is it clear?
  const hits = [], lo = { x: 0, y: 0, z: 0 }, hi = { x: 0, y: 0, z: 0 };
  function boxed(x, y0, y1, z, r) {
    lo.x = x - r; lo.y = y0; lo.z = z - r; hi.x = x + r; hi.y = y1; hi.z = z + r;
    return world.queryAABB(lo, hi, hits).length > 0;
  }
  /** Not in the lake, not in the gap at the falls, and nobody who has not been
   *  over the falls yet is to be shown somebody standing on the other side. */
  function wetOrVoid(x, z) {
    if (waterNear(x, z, 1.8) || inFallsVoid(x, z, 2.5)) return true;
    if (z > SHORE || (ctx.falls && ctx.falls.used())) return false;
    // While you are on this side of the lake so are they, all the way along: round
    // the ends of it there is nothing but a blind alley above the drop.
    const you = state.player.pos.z;
    return you > SHORE - 8 || (you > fallsLipZ(state.player.pos.x) && z < fallsLipZ(x) + 2.5);
  }
  /** Less than this far from where the lake begins for them? */
  const beside = (x, z, r) => waterNear(x, z, 1.8 + r) || (z < SHORE + r && wetOrVoid(x, z - r));
  /** Flat enough to stand about on? */
  const level = (x, z) => Math.abs(ground(x + 0.3, z) - ground(x - 0.3, z)) < 0.6 * LEVEL && Math.abs(ground(x, z + 0.3) - ground(x, z - 0.3)) < 0.6 * LEVEL;

  let sweets = null;
  /**
   * What stands and lies round here, in two flat lists: boxes for what is solid,
   * circles for what is not but which nobody walks through - bushes, litter, mud,
   * thorns, a sweet. Asking the world once and keeping the answer is what makes
   * it cheap to try two dozen ways to run.
   */
  function survey(p, x, z) {
    p.x = x; p.z = z; p.at = clock; p.n = p.m = 0; p.charted = false;
    lo.x = x - PATCH; lo.y = 0.06; lo.z = z - PATCH; hi.x = x + PATCH; hi.y = 1.95; hi.z = z + PATCH;
    world.queryAABB(lo, hi, hits);
    for (let i = 0; i < hits.length && p.n < 260; i++) {
      const c = hits[i], o = p.n++ * 4;
      p.box[o] = c.min.x; p.box[o + 1] = c.max.x; p.box[o + 2] = c.min.z; p.box[o + 3] = c.max.z;
    }
    sweets = sweets || ctx.scene.getObjectByName('emeems');
    if (sweets) for (const o of sweets.children) if (o.isMesh && o.visible) puddle(p, o.position.x, o.position.z, 0.30);
    const H = ctx.hazards;
    if (H && H.spots) {
      for (const s of H.spots) if (s.active) puddle(p, s.x, s.z, s.r + 0.2);
      for (const s of H.rocks) if (s.state) puddle(p, s.x, s.z, 2);
    }
    const Q = ctx.pickups && ctx.pickups.quests;
    if (Q) for (const q of Q) if (!q.taken || q.kind === 'gate') puddle(p, q.x, q.z, q.kind === 'gate' ? 1.9 : 0.5);
    const P = world.props;
    if (P) for (const name in P.kinds) {
      if (!SOFT.test(name)) continue;
      const size = P.info[name] ? P.info[name].size : null, half = size ? Math.max(size[0], size[2]) * 0.5 : 0.5;
      for (let b = 0; b < 2; b++) {
        const mesh = b ? P.kinds[name].far.mesh : P.kinds[name].near.mesh, a = mesh.instanceMatrix.array;
        for (let i = 0; i < mesh.count; i++) {
          const o = i * 16, wide = Math.hypot(a[o], a[o + 2]) * half * 0.85;
          if (wide >= 0.18) puddle(p, a[o + 12], a[o + 14], wide);   // or it is a pebble
        }
      }
    }
    p.wet = waterNear(x, z, PATCH + 3) || inFallsVoid(x, z, PATCH + 3) || (z < SHORE + PATCH + 1 && z > SHORE - 120);
    p.dunes = biomeAt(x, z - PATCH) === BEACH || biomeAt(x, z + PATCH) === BEACH;
  }
  function puddle(p, x, z, r) {
    if (p.m >= 300 || Math.abs(x - p.x) > PATCH || Math.abs(z - p.z) > PATCH) return;
    const o = p.m++ * 3;
    p.soft[o] = x; p.soft[o + 1] = z; p.soft[o + 2] = r;
  }
  /** Fresh enough, and still round where they are? */
  function known(b, x, z, old) {
    const p = b.patch;
    if (clock - p.at > old || Math.abs(x - p.x) > 7 || Math.abs(z - p.z) > 7) survey(p, x, z);
    return p;
  }

  /** The ground one of them is on: his party's, or his own if they have left him
   *  so far behind that theirs does not reach. */
  function mine(w) {
    const m = w.m, q = w.band.patch;
    if (Math.abs(m.x - q.x) < PATCH - 8 && Math.abs(m.z - q.z) < PATCH - 8) return q;
    const p = w.own;
    if (clock - p.at > 0.7 || Math.abs(m.x - p.x) > 7 || Math.abs(m.z - p.z) > 7) survey(p, m.x, m.z);
    return p;
  }

  /** How far somebody can go from here this way, up to `len`, before something is in it. */
  function open(p, x, z, s, c, len, r) {
    let best = len;
    const B = p.box, S = p.soft;
    for (let i = 0, o = 0; i < p.n; i++, o += 4) {
      const x0 = B[o] - r - x, x1 = B[o + 1] + r - x, z0 = B[o + 2] - r - z, z1 = B[o + 3] + r - z;
      let t0 = 0, t1 = best;
      if (Math.abs(s) < 1e-5) { if (x0 >= 0 || x1 <= 0) continue; } else { const a = x0 / s, b = x1 / s; if (a < b) { if (a > t0) t0 = a; if (b < t1) t1 = b; } else { if (b > t0) t0 = b; if (a < t1) t1 = a; } }
      if (t0 >= t1) continue;
      if (Math.abs(c) < 1e-5) { if (z0 >= 0 || z1 <= 0) continue; } else { const a = z0 / c, b = z1 / c; if (a < b) { if (a > t0) t0 = a; if (b < t1) t1 = b; } else { if (b > t0) t0 = b; if (a < t1) t1 = a; } }
      if (t0 >= t1) continue;
      // Already brushing it: only going further in is any harm, and in is away
      // from the side he is on. (Not toward its middle: walls are long.)
      if (t0 === 0) {
        const a = -x0, b = x1, e = -z0, f = z1, q = Math.min(a, b, e, f);
        if ((q === a ? -s : q === b ? s : q === e ? -c : c) > -0.03) continue;
      }
      best = t0;
    }
    for (let i = 0, o = 0; i < p.m; i++, o += 3) {
      const dx = S[o] - x, dz = S[o + 1] - z, R = S[o + 2] + r * 0.75, along = dx * s + dz * c;
      if (along <= 0) continue;
      const off = dx * dx + dz * dz - along * along, in2 = R * R - off;
      if (in2 <= 0) continue;
      const t = along - Math.sqrt(in2);
      if (t < best) best = Math.max(0, t);
    }
    if (p.wet || p.dunes) {
      let under = ground(x, z);
      if (p.wet && !wetOrVoid(x, z) && wetOrVoid(x + s * 0.25, z + c * 0.25)) return 0;
      for (let t = 0.9; t < best + 0.4; t += 0.9) {
        const px = x + s * t, pz = z + c * t;
        if (p.wet && wetOrVoid(px, pz)) { best = Math.max(0, t - 0.9); break; }
        if (p.dunes) { const g = ground(px, pz); if (Math.abs(g - under) > STEEP * 0.9) { best = Math.max(0, t - 0.9); break; } under = g; }
      }
    }
    return best;
  }
  /** Is this somewhere a person could stand? */
  function footing(p, x, z, r) {
    // Not at the very edge of the lake, either: there is only one way to run from there.
    if (wetOrVoid(x, z) || !level(x, z) || beside(x, z, 7)) return false;
    const B = p.box, S = p.soft;
    for (let i = 0, o = 0; i < p.n; i++, o += 4) if (x > B[o] - r && x < B[o + 1] + r && z > B[o + 2] - r && z < B[o + 3] + r) return false;
    for (let i = 0, o = 0; i < p.m; i++, o += 3) { const dx = S[o] - x, dz = S[o + 1] - z, R = S[o + 2] + r * 0.8; if (dx * dx + dz * dz < R * R) return false; }
    return !(ctx.pickups && ctx.pickups.near(x, z, 0.9));
  }

  // ------------------------------------------------------------- can it be seen?
  const eye = { x: 0, y: 0, z: 0 };
  let V = new Float32Array(16), halfW = 1, halfH = 1, fogFrom = 100;
  function lookOut() {
    const C = ctx.camera;
    C.updateMatrixWorld();
    V = C.matrixWorldInverse.elements;
    halfH = Math.tan((C.fov / 2) * Math.PI / 180); halfW = halfH * C.aspect;
    eye.x = C.position.x; eye.y = C.position.y; eye.z = C.position.z;
    const F = ctx.scene.fog;
    fogFrom = F ? mix(F.near, F.far, FOGGED) : 100;
  }
  const depthOf = (x, z) => -(V[2] * x + V[6] * 1 + V[10] * z + V[14]);
  /** Metres inside the side of the picture; negative is that far outside it. */
  function inside(x, z) {
    const d = depthOf(x, z);
    return d < 0.4 ? -99 : d * halfW - Math.abs(V[0] * x + V[4] * 1 + V[8] * z + V[12]);
  }
  const away = (x, z) => Math.hypot(x - eye.x, z - eye.z);
  const fogged = (x, z) => away(x, z) > fogFrom;

  /** Does anything solid cross this line? `past` leaves out whatever is nearer than you. */
  function blocked(x0, y0, z0, x1, y1, z1, from) {
    for (let i = from; i < hits.length; i++) {
      const c = hits[i];
      let t0 = 0, t1 = 1;
      let d = x1 - x0, a, b;
      if (Math.abs(d) < 1e-6) { if (x0 < c.min.x || x0 > c.max.x) continue; } else { a = (c.min.x - x0) / d; b = (c.max.x - x0) / d; if (a > b) { const q = a; a = b; b = q; } if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 >= t1) continue; }
      d = y1 - y0;
      if (Math.abs(d) < 1e-6) { if (y0 < c.min.y || y0 > c.max.y) continue; } else { a = (c.min.y - y0) / d; b = (c.max.y - y0) / d; if (a > b) { const q = a; a = b; b = q; } if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 >= t1) continue; }
      d = z1 - z0;
      if (Math.abs(d) < 1e-6) { if (z0 < c.min.z || z0 > c.max.z) continue; } else { a = (c.min.z - z0) / d; b = (c.max.z - z0) / d; if (a > b) { const q = a; a = b; b = q; } if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 >= t1) continue; }
      return true;
    }
    return false;
  }
  function between(x0, y0, z0, x1, y1, z1, pad) {
    lo.x = Math.min(x0, x1) - pad; lo.y = Math.min(y0, y1) - 0.1; lo.z = Math.min(z0, z1) - pad;
    hi.x = Math.max(x0, x1) + pad; hi.y = Math.max(y0, y1) + 0.1; hi.z = Math.max(z0, z1) + pad;
    world.queryAABB(lo, hi, hits);
  }
  /** Is there a clear view of a point `up` above the ground at (x, z)? */
  function plain(x0, y0, z0, x, z, up) {
    const y = ground(x, z) + up;
    between(x0, y0, z0, x, y, z, 0);
    if (blocked(x0, y0, z0, x, y, z, 0)) return false;
    const n = Math.ceil(Math.hypot(x - x0, z - z0) / 2.5);
    for (let i = 1; i < n; i++) { const k = i / n; if (ground(mix(x0, x, k), mix(z0, z, k)) > mix(y0, y, k)) return false; }
    return true;
  }
  /** Is all of a person here behind something? ONE thing, and a big one: between
   *  three tree trunks there is always a gap. Only what is beyond you counts, as
   *  what comes between the camera and the hand is made see-through. */
  function covered(x, z) {
    const g = ground(x, z), line = state.player.pos.z - 2;
    between(eye.x, eye.y, eye.z, x, g + 2, z, 0.8);
    for (let i = 0; i < hits.length; i++) {
      const c = hits[i];
      if (c.max.z > line || (c.max.x - c.min.x < 1.6 && c.max.z - c.min.z < 1.6) || c.max.y < 1.5) continue;
      hits[0] = c; hits.length = 1;
      let all = true;
      // Broader than anybody is, for the arms; and the sun is behind you and to
      // the left, so the shadow goes that way.
      for (let k = -1; k <= 1 && all; k++) for (let j = 0; j < 3 && all; j++) all = blocked(eye.x, eye.y, eye.z, x + k * 0.75, g + (j === 0 ? 0.05 : j === 1 ? 1.0 : 2.1), z, 0);
      for (let k = 1; k < 4 && all; k++) all = blocked(eye.x, eye.y, eye.z, x + k * SHADE_X / 3, g + 0.05, z + k * SHADE_Z / 3, 0);
      if (all) return true;
      between(eye.x, eye.y, eye.z, x, g + 2, z, 0.8);
    }
    return false;
  }
  /** No pixel of anybody standing here shows. */
  const hidden = (x, z, room = 0) => (inside(x, z) < -MARGIN - room && inside(x + SHADE_X, z + SHADE_Z) < -0.4 - room) || fogged(x, z);

  // ------------------------------------------------------- how you are moving
  /** A phone on its side, which is how this is played: a wide, low picture with
   *  room in it for somebody close by, and where anybody further off is tiny. */
  const lying = () => TAN_V * ctx.camera.aspect > 0.8;
  const pace = () => Math.max(0, -run.z);
  /** 'still', 'on' (the way the camera looks), 'across' or 'back'. */
  function going() {
    if (-run.z > 2.2 && -run.z > 0.45 * Math.abs(run.x)) return 'on';
    if (run.z > 2.2 && run.z > 0.8 * Math.abs(run.x)) return 'back';
    return Math.abs(run.x) > 2.4 ? 'across' : 'still';
  }

  // ------------------------------------------------------------ finding a place
  const spot = [{ x: 0, z: 0 }, { x: 0, z: 0 }, { x: 0, z: 0 }];
  /** Where each of a party stands, side by side and facing you, round (x, z). */
  function arrange(b, x, z) {
    const n = b.who.length, d = away(x, z) || 1, rx = -(z - eye.z) / d, rz = (x - eye.x) / d;      // to the right, as you see it
    for (let i = 0; i < n; i++) {
      const u = (i - (n - 1) / 2) * 1.02, back = n === 3 && i !== 1 ? 0.25 : 0;
      spot[i].x = x + rx * u + ((x - eye.x) / d) * back; spot[i].z = z + rz * u + ((z - eye.z) / d) * back;
    }
  }
  const fromIt = (x, z) => Math.hypot(x - state.monster.pos.x, z - state.monster.pos.z);

  /** Somewhere in the picture to stand, for a party that is about already. */
  function choose(b) {
    const P = state.player.pos, close = lying(), p0 = b.who[0];
    for (let n = 0; n < 3; n++) {
      b.tries++;
      const wide = b.tries > 8, ahead = close ? (wide ? rand(3.6, 14) : rand(3, 7.4)) : wide ? rand(8, 17) : rand(9, 12.5);
      const z = P.z - ahead, half = (ahead + CAM_BACK) * halfW;
      const x = eye.x + rand(-1, 1) * Math.min(half * (wide ? 0.86 : 0.70), 9);
      if (Math.abs(x - P.x) < 1.7 + 0.5 * (b.who.length - 1) + (close ? 0 : 0.1 * ahead)) continue;                       // never straight behind the hand
      if (inside(x, z) < 1.5 || fromIt(x, z) < WELL_AWAY - 4) continue;
      // A little way off from where they are: they live here, they do not commute.
      const far = Math.hypot(x - p0.m.x, z - p0.m.z);
      if ((far < 2.2 || (b.unseen === 0 && far > 6.5)) && b.tries < 14) continue;
      let p = b.patch;
      if (Math.abs(x - p.x) > PATCH - 3 || Math.abs(z - p.z) > PATCH - 3) { p = yonder; survey(p, x, z); }
      arrange(b, x, z);
      let good = true;
      for (let i = 0; i < b.who.length && good; i++) {
        good = footing(p, spot[i].x, spot[i].z, 0.42) && inside(spot[i].x, spot[i].z) > 0.8 && plain(eye.x, eye.y, eye.z, spot[i].x, spot[i].z, 1.0);
        // While there is a choice, one they can walk straight to.
        if (good && b.tries < 24 && far < 16) { const w = b.who[i], dx = spot[i].x - w.m.x, dz = spot[i].z - w.m.z, l = Math.hypot(dx, dz) || 1; good = open(p, w.m.x, w.m.z, dx / l, dz / l, l, 0.32) >= l - 0.1; }
      }
      if (!good) continue;
      for (let i = 0; i < b.who.length; i++) aim(b.who[i], spot[i].x, spot[i].z);
      b.mode = 'go'; b.t = 0; b.tries = 0;
      return true;
    }
    return false;
  }
  function aim(w, x, z) { w.gx = x; w.gz = z; w.best = 1e9; w.slow = 0; w.planIn = 0; w.side = 0; }

  /** Puts all three down round (x, z), if nobody can see it and they can stand there. */
  function put(b, x, z, h, mode) {
    // Asked first, being cheap.
    if (fromIt(x, z) < WELL_AWAY || wetOrVoid(x, z) || !(hidden(x, z, 0.2) || covered(x, z))) return false;
    const p = yonder;
    survey(p, x, z); arrange(b, x, z);
    for (let i = 0; i < b.who.length; i++) { const s = spot[i]; if (!footing(p, s.x, s.z, 0.45) || !(hidden(s.x, s.z, 0.2) || covered(s.x, s.z))) return false; }
    yonder = b.patch; b.patch = p;                                // and now it is theirs
    for (let i = 0; i < b.who.length; i++) { settle(b.who[i], spot[i].x, spot[i].z, h); b.who[i].waveIn = 99; }      // not until you are near
    b.mode = mode; b.greeted = false; b.t = b.age = b.company = b.calmT = 0; b.unseen = 9; b.tries = 0; b.thinkIn = 0; b.scared = b.leaving = b.behind = false; b.until = rand(6, 11); b.x = x; b.z = z;
    visit.on = true; visit.seen = false; group.visible = true;
    met++;
    return true;
  }
  /** Down the road, at or about one of the places: in the haze, or behind something.
   *  They are standing there talking, or strolling your way. On a clear day there
   *  are only a few metres between where the haze begins to hide them and where the
   *  ground is not there yet, and in the city there is a house on most of those: so
   *  the place gives a little, and a little more for a corner to come round. */
  function ahead(b, down, place, corner) {
    const P = state.player.pos, haze = fogFrom - CAM_BACK + 0.6, d = corner ? rand(34, 90) : rand(haze < 96 ? Math.max(haze, 62) : 60, 97), lane = world.street(P.x + clamp(run.x, -2.5, 2.5) * 0.8, P.z - d);
    if (Math.abs(down + d - place) > (corner ? 24 : 16)) return false;
    const x = lane + coin() * (corner ? rand(3, 17) : rand(2.2, 7.5)), z = P.z - d;
    // In the city not where a house hides them until you are past. Three seconds off they have
    // to be in plain sight; and from behind a corner it has to be a straight walk out to the street.
    if (biomeAt(x, z) === CITY && !(corner ? plain(lane + Math.sign(x - lane) * 3, 1.2, z + 6, x, z, 1.2) : plain(lane, 1.8, z + 24, x, z, 1.2))) return false;
    if (corner) return put(b, x, z, Math.atan2(lane - x, d), 'come');
    return put(b, x, z, Math.atan2(lane - x, d) + rand(-0.5, 0.5), Math.random() < 0.5 ? 'come' : 'stay');
  }
  /** Out of the wings at a walk, for somebody who is not going anywhere. */
  function aside(b) {
    const P = state.player.pos, q = Math.abs(run.x) > 2.4 ? Math.sign(run.x) : coin();
    for (let n = 0; n < 4; n++) {
      const d = lying() ? rand(3.5, 11) : rand(6, 15);
      // (The one in the middle stands there: the nearest is a metre further in.)
      if (put(b, eye.x + q * ((d + CAM_BACK) * halfW + OFFSTAGE(q, halfW) + rand(1, 3.4)), P.z - d, -q * Math.PI / 2, 'enter')) return true;
    }
    return false;
  }
  /** Is this the moment for them? Then finds them a spot, a try at a time. */
  function call(dt) {
    const P = state.player;
    visit.since += dt; visit.tryIn -= dt;
    if (visit.tryIn > 0 || state.phase !== 'playing') return;
    visit.tryIn = 0.07;
    if (visit.now) { if (aside(all)) { visit.now = false; visit.count++; } return; }
    // Which place is next, and is it near enough to be made ready? Counted from
    // where you are, so a run that starts half way down the road is no matter.
    const down = -P.pos.z + bandWarp(P.pos.x), lap = Math.floor(down / LAP);
    let next = -1, at = 0;
    for (let k = lap * 3; next < 0 && k < lap * 3 + 6; k++) { const d = Math.floor(k / 3) * LAP + PLACES[k % 3]; if (k > visit.place && d > down + 50) { next = k; at = d; } }
    // (The wood, the beach and the city behind the falls are the first five places.)
    // (Only for somebody on the way there: they do not come all that way for you.)
    if (next >= 0 && at - down < 110 && going() === 'on' && (next < 6 || visit.since > REST)) {
      for (let n = 0; n < 4; n++) if (ahead(all, down, at, n > 1)) { visit.place = next; visit.count++; return; }
    }
    if (P.boat || P.car || going() === 'on' || visit.since < (visit.count ? NEXT_CALL : FIRST_CALL)) return;
    if (aside(all)) visit.count++;
  }
  /** Nobody can see them any more, and that was that. */
  function leave() { visit.on = false; visit.since = 0; visit.tryIn = 1; group.visible = false; for (const w of folk) { w.mode = 'calm'; w.delay = -1; w.waveT = 0; w.m.v = 0; } }
  function settle(w, x, z, h) {
    w.f.place(x, z, h); w.way = h; w.mode = 'calm'; w.t = 0; w.spin = 0; w.unseen = 9;
    w.act = ''; w.actT = 0; w.actIn = rand(0.5, 2); w.waveT = 0; w.waveIn = rand(0, 0.5); w.waveGap = 0; w.delay = -1; w.goalAt = w.planAt = -9; w.skipT = 0; w.clear = false; w.framed = false; w.letBy = false;
    aim(w, x, z);
  }

  // ------------------------------------------------------------- getting about
  /** Which way to walk to get where he is going: straight there, or round it. */
  function find(w, p, len) {
    const m = w.m, dx = w.gx - m.x, dz = w.gz - m.z, d = Math.hypot(dx, dz), want = Math.atan2(dx, dz);
    const need = Math.min(d, len);
    if (need < 0.05 || open(p, m.x, m.z, dx / d, dz / d, need, 0.34) >= need - 0.02) { w.way = want; w.side = 0; return; }
    let best = want, top = -1e9;
    const first = w.side || (wrapPi(m.h - want) >= 0 ? 1 : -1);
    for (let k = 1; k < 10; k++) for (let q = 1; q >= -1; q -= 2) {
      const h = want + first * q * k * 0.29, free = open(p, m.x, m.z, Math.sin(h), Math.cos(h), len, 0.34);
      const score = Math.min(free, len) * (1 - 0.055 * k) - (q < 0 && w.side ? 1.2 : 0) - 0.25 * k;
      if (score > top) { top = score; best = h; if (q > 0) w.side = first; else if (free > len - 0.1) w.side = -first; }
      if (free >= len - 0.02) { w.side = first * q; w.way = h; return; }
    }
    w.way = best;
  }

  /** Turns toward the way the way a person does, and goes the way he faces. */
  function step(w, p, speed, grip, dt) {
    const m = w.m, err = wrapPi(w.way - m.h), brisk = clamp(speed / 4, 0, 1), most = mix(2.7, 5, brisk) + 5 * grip;
    w.spin = damp(w.spin, clamp(err * mix(4.5, 9, grip), -most, most), mix(10, 26, grip), dt);
    m.h = wrapPi(m.h + w.spin * dt);
    // Turned the wrong way, he turns first: not a step nearer to it.
    const go = speed * clamp(Math.cos(err) * 1.2, Math.abs(err) > 1.5 ? 0.12 * (1 - grip) : mix(0.15, 0.40, grip), 1);
    m.v = Math.max(0, m.v + clamp(go - m.v, -mix(3 + 5 * brisk, 26, grip) * dt, mix(2.4 + 5 * brisk, 42, grip) * dt));
    if (speed === 0 && m.v < 0.04) m.v = 0;
    if (m.v === 0) return;
    const n = Math.ceil((m.v * dt) / 0.2), k = (m.v * dt) / n, x0 = m.x, z0 = m.z;
    // Running for it, the feet go where he means to go and the shoulders come round
    // after them: swinging wide is how one ends up in a bush.
    const lean = grip === 1 ? 1.5 : 0.5, h = m.h + clamp(err, -lean, lean) * grip, s = Math.sin(h) * k, c = Math.cos(h) * k;
    for (let i = 0; i < n; i++) {
      const x = m.x, z = m.z;
      m.x += s; m.z += c;
      fend(m, p, k + 2.6 * dt / n);
      if (p.wet && wetOrVoid(m.x, m.z) && !wetOrVoid(x, z)) {
        // Along the edge, then, if there is a way along it.
        if (!wetOrVoid(m.x, z)) m.z = z; else if (!wetOrVoid(x, m.z)) m.x = x; else { m.x = x; m.z = z; w.planIn = 0; break; }
      }
    }
    // Held up by something: the legs must not go on without him.
    const got = Math.hypot(m.x - x0, m.z - z0) / dt;
    if (got < m.v * 0.75) {
      // And whatever the map says, that way is no way at all for a while.
      if (grip === 1 && got < m.v * 0.4 && Math.abs(wrapPi(h - w.way)) < 0.3) { w.wallH = h; w.wallT = clock; w.planIn = 0; }
      m.v = Math.max(got, 0); w.planIn = Math.min(w.planIn, 0.05);
    }
  }
  /** Out of anything he has got into, by the shortest way: out of the bushes
   *  first, and then out of what is solid, which has the last word. No further
   *  than `most` at a time: a long way off the world is still being put down, now
   *  and then on top of somebody, and he steps out from under it. He used to be
   *  clear of a boulder in one frame, which is a man jumping two metres sideways. */
  function fend(m, p, most) {
    const B = p.box, S = p.soft, r = 0.27, x0 = m.x, z0 = m.z;
    for (let i = 0, o = 0; i < p.m; i++, o += 3) {
      const dx = m.x - S[o], dz = m.z - S[o + 1], R = S[o + 2] + 0.10, d2 = dx * dx + dz * dz;
      if (d2 >= R * R || d2 < 1e-6) continue;
      const d = Math.sqrt(d2), q = (R - d) / d;
      m.x += dx * q; m.z += dz * q;
    }
    // Out of one wall may be into the next, where two of them meet.
    for (let turn = 0, hit = true; hit && turn < 3; turn++) {
      hit = false;
      for (let i = 0, o = 0; i < p.n; i++, o += 4) {
        const a = m.x - (B[o] - r), b = B[o + 1] + r - m.x, c = m.z - (B[o + 2] - r), d = B[o + 3] + r - m.z;
        if (a <= 0 || b <= 0 || c <= 0 || d <= 0) continue;
        const q = Math.min(a, b, c, d); hit = true;
        if (q === a) m.x -= a + 1e-4; else if (q === b) m.x += b + 1e-4; else if (q === c) m.z -= c + 1e-4; else m.z += d + 1e-4;
      }
    }
    const far = Math.hypot(m.x - x0, m.z - z0);
    if (far > most) { m.x = x0 + (m.x - x0) * most / far; m.z = z0 + (m.z - z0) * most / far; }
  }

  // ---------------------------------------------------------- the Protector
  const Mo = state.monster;
  let bulk = 2, itV = 0;
  /** Can this one see it, or feel it? */
  function notices(w) {
    const m = w.m;
    // The bigger and faster it is, the sooner the ground shakes.
    if (w.near < Math.max(9, bulk + 3 + 0.62 * itV)) return true;
    return w.near < 14.4 + 1.6 * Mo.scale && plain(Mo.pos.x, 1.9 * Mo.scale, Mo.pos.z, m.x, m.z, w.kid ? 1.1 : 1.5);
  }
  function fright(w) {
    if (w.mode === 'startle' || w.mode === 'flee') return;
    w.mode = 'startle'; w.t = 0; w.delay = -1; w.waveT = 0; w.act = '';
    w.f.startle();
    // As long a start as there is time for.
    w.dodgeFor = clock - w.goalAt < 4 ? 0 : clamp((w.near - bulk - 2.6) / Math.max(itV, 2.5) - 1.0, 0, 0.45);
    w.band.scared = true; w.band.calmT = 0;
    for (const o of folk) if (o !== w && o.mode !== 'startle' && o.mode !== 'flee' && o.delay < 0 && (o.band === w.band || Math.hypot(o.m.x - w.m.x, o.m.z - w.m.z) < 7)) o.delay = Math.min(0.28, w.dodgeFor * 0.5) * rand(0.4, 1);
  }

  /**
   * WHICH WAY TO RUN. The ground that has been surveyed is cut into metre
   * squares, and the way out is flooded from where they stand: a square is only
   * entered if they can be there, and be gone, before the Protector's hands
   * could, coming straight for it through anything. So whatever the flood
   * reaches can be reached, and nobody can be headed off on the way. Of all that,
   * the edge of the map is best (it is not a yard with one gate), then having
   * time to spare, then going where the others go, then staying in the picture.
   */
  const NONE = 65535, POOL = CELLS * 5, RUN = 104;                 // decimetres, and those a second
  // `far` is what a way costs, which is what decides between two of them; `real`
  // is how long it is, which is what decides whether there is time for it.
  const far = new Uint16Array(CELLS), real = new Uint16Array(CELLS), from = new Int16Array(CELLS), spare = new Float32Array(CELLS), done = new Uint8Array(CELLS);
  const heads = new Int32Array(64), nextIn = new Int32Array(POOL), cellIn = new Int16Array(POOL), trail = new Int16Array(200);
  // The way one of his party is running, four metres to either side of it, and how
  // many decimetres of a way are not in there. In a town the same place can be run
  // to down two streets, and a row of houses between a child and his own is a long
  // row: so they do not only go to the same place, they go the same way.
  const lane = new Uint8Array(CELLS), astray = new Uint16Array(CELLS);
  function follow(o, ox, oz) {
    lane.fill(0);
    for (let n = -1; n < o.steps; n++) {
      const x = Math.round((n < 0 ? o.m.x : o.path[n * 2]) - ox), z = Math.round((n < 0 ? o.m.z : o.path[n * 2 + 1]) - oz);
      for (let j = Math.max(0, z - 4); j <= Math.min(WIDE - 1, z + 4); j++) for (let i = Math.max(0, x - 4); i <= Math.min(WIDE - 1, x + 4); i++) lane[j * WIDE + i] = 1;
    }
  }
  const SX = [1, -1, 0, 0, 1, 1, -1, -1], SZ = [0, 0, 1, -1, 1, -1, 1, -1];
  /** Everything surveyed marks the squares it is in; only how steep a square of
   *  dune is, and whether it is in the lake, is left until somebody asks. */
  function chart(p) {
    const C = p.cell, B = p.box, S = p.soft, r = 0.5, ox = p.x - PATCH + 0.5, oz = p.z - PATCH + 0.5, last = WIDE - 1, lazy = p.wet || p.dunes;
    C.fill(lazy ? 0 : 1); p.charted = true;
    for (let n = 0, o = 0; n < p.n; n++, o += 4) {
      const i0 = Math.max(0, Math.ceil(B[o] - r - ox)), i1 = Math.min(last, Math.floor(B[o + 1] + r - ox)), j0 = Math.max(0, Math.ceil(B[o + 2] - r - oz)), j1 = Math.min(last, Math.floor(B[o + 3] + r - oz));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) C[j * WIDE + i] = 2;
    }
    for (let n = 0, o = 0; n < p.m; n++, o += 3) {
      const R = S[o + 2] + 0.38, x = S[o] - ox, z = S[o + 1] - oz;
      const i0 = Math.max(0, Math.ceil(x - R)), i1 = Math.min(last, Math.floor(x + R)), j0 = Math.max(0, Math.ceil(z - R)), j1 = Math.min(last, Math.floor(z + R));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if ((i - x) * (i - x) + (j - z) * (j - z) < R * R) C[j * WIDE + i] = 2;
    }
  }
  /** Can anybody run through this square? */
  function free(p, k) {
    const c = p.cell[k];
    if (c) return c === 1;
    const x = p.x - PATCH + (k % WIDE) + 0.5, z = p.z - PATCH + ((k / WIDE) | 0) + 0.5;
    const ok = !(p.wet && wetOrVoid(x, z)) && !(p.dunes && (Math.abs(ground(x + 0.5, z) - ground(x - 0.5, z)) > STEEP * 0.9 || Math.abs(ground(x, z + 0.5) - ground(x, z - 0.5)) > STEEP * 0.9));
    p.cell[k] = ok ? 1 : 2;
    return ok;
  }
  function escape(w, p) {
    if (!p.charted) chart(p);
    const m = w.m, P = state.player, mx = Mo.pos.x, mz = Mo.pos.z, itsPace = Math.max(itV * 1.04, 4), hold = bulk + 1.35;
    const ox = p.x - PATCH + 0.5, oz = p.z - PATCH + 0.5;
    const i0 = clamp(Math.round(m.x - ox), 0, WIDE - 1), j0 = clamp(Math.round(m.z - oz), 0, WIDE - 1), k0 = j0 * WIDE + i0;
    // Getting going takes a moment, and turning round another.
    const late = 0.05 + 0.013 * (SPRINT - m.v), start = (Math.hypot(m.x - mx, m.z - mz) - hold) / itsPace;
    let least = Math.min(0.25, start - 0.12);
    // You, and where you will be in a moment, are in the way as well.
    const px = P.pos.x, pz = P.pos.z, vx = P.vel.x * 0.7, vz = P.vel.z * 0.7, vv = vx * vx + vz * vz, room = P.vel.x ** 2 + P.vel.z ** 2 > 74 ? 2.4 : 1.4;
    let used = 0, open_ = 0, level_ = 0, top = -1e9, goal = -1, out = false;
    const push = (k, d) => { if (used >= POOL) return; cellIn[used] = k; nextIn[used] = heads[d & 63]; heads[d & 63] = used++; open_++; };
    // Whose way is mine? The grown-ups go where the kid goes, the kid with the nearest.
    let pal = null, much = 0;
    for (const o of folk) {
      if (o === w || (o.mode !== 'flee' && !o.kid) || clock - o.planAt > 0.5) continue;
      const d = Math.hypot(o.m.x - m.x, o.m.z - m.z), mate = o.band === w.band;
      const q = !mate && d > 25 ? 0 : (o.kid ? 0.32 : w.kid ? 0.18 : 0.07) * (mate ? 1.6 : 1);
      if (q > much) { much = q; pal = o; }
    }
    // For a grown-up of his party that comes before any comfort of his own.
    const mates = !!pal && pal.band === w.band;
    const cap = mates ? (pal.kid ? 34 : w.kid ? 24 : 14) : pal && pal.kid ? 14 : 7;
    // Counted from the nearest to it that this map goes, or from far enough away
    // every square would be as bad as every other, and nobody would come back.
    const even = pal ? Math.max(0, Math.hypot(pal.goalX - m.x, pal.goalZ - m.z) - PATCH) : 0;
    const own = clock - w.goalAt < 0.6;
    const with_ = mates ? (w.kid ? 0.03 : 0.07) : 0;
    if (with_) follow(pal, ox, oz);
    // If there is no way out with time to spare then the one with the least of it
    // missing: better a close shave than a safe corner that is a trap.
    for (let go = 0; go < 4 && !out; go++, least -= 0.22) {
    far.fill(NONE); done.fill(0); heads.fill(-1); let last = NONE;
    used = open_ = level_ = 0; top = -1e9; goal = -1;
    far[k0] = real[k0] = astray[k0] = 0; from[k0] = -1; spare[k0] = start; push(k0, 0);
    while (open_ > 0) {
      const e = heads[level_ & 63];
      if (e < 0) { level_++; continue; }
      heads[level_ & 63] = nextIn[e]; open_--;
      const k = cellIn[e];
      if (done[k] || far[k] !== level_) continue;
      done[k] = 1;
      const i = k % WIDE, j = (k / WIDE) | 0, x = ox + i, z = oz + j, edge = i === 0 || j === 0 || i === WIDE - 1 || j === WIDE - 1;
      if (k !== k0) {
        const end = (Math.sqrt((x - mx) * (x - mx) + (z - mz) * (z - mz)) - hold) / itsPace - late - real[k] / RUN;
        let v = 14 * Math.min(spare[k], 0.6) + 2.2 * Math.min(end, 2) + (edge ? 100 : Math.min(level_, 120) * 0.02);                   // a way out before any corner, however snug
        if (pal) { const q = Math.max(0, Math.sqrt((x - pal.goalX) ** 2 + (z - pal.goalZ) ** 2) - even); v -= Math.min(cap, much * q) + 0.05 * q; }
        if (with_) v -= Math.min(40, with_ * astray[k]);
        if (own) v -= Math.min(5, 0.18 * Math.sqrt((x - w.goalX) ** 2 + (z - w.goalZ) ** 2));
        if (v + 1.2 > top) { if (inside(x, z) > 0.5 && away(x, z) < 45) v += 1.2; if (v > top) { top = v; goal = k; } }
      }
      // Ways out much longer than the first are not going to be better ones.
      if (edge) { if (k !== k0 && !out) { out = true; last = level_ + 70; } continue; }
      if (level_ > last) break;
      for (let n = 0; n < 8; n++) {
        const a = i + SX[n], c = j + SZ[n], q = c * WIDE + a, cx = ox + a, cz = oz + c;
        if (done[q]) continue;
        let d = level_ + (n < 4 ? 10 : 14);
        if (k === k0) {
          // From where he really is, and which way he is facing.
          const dx = cx - m.x, dz = cz - m.z, l = Math.hypot(dx, dz) || 1, h = Math.atan2(dx, dz);
          if (clock - w.wallT < 0.5 && Math.abs(wrapPi(h - w.wallH)) < 0.45) continue;
          if (open(p, m.x, m.z, dx / l, dz / l, l, 0.29) < l - 0.05) continue;
          d = Math.min(62, Math.round(l * 10 + 9 * Math.abs(wrapPi(h - m.h))));
        } else if (!free(p, q) || (n > 3 && !(free(p, j * WIDE + a) && free(p, c * WIDE + i)))) continue;
        const long = real[k] + (d - level_);
        // A stride clear of the wall, if there is room for one: a corner taken too
        // close is a corner run into.
        if (k !== k0 && ((a > 0 && !free(p, q - 1)) || (a < WIDE - 1 && !free(p, q + 1)) || (c > 0 && !free(p, q - WIDE)) || (c < WIDE - 1 && !free(p, q + WIDE)))) d += 3;
        if (k !== k0 && p.wet && beside(cx, cz, 4)) d += 4;
        if (with_ && k !== k0 && !lane[q]) d += 6;
        if (d >= far[q]) continue;
        const ex = cx - px, ez = cz - pz, u = vv > 0.1 ? clamp((ex * vx + ez * vz) / vv, 0, 1) : 0;
        if ((ex - vx * u) ** 2 + (ez - vz * u) ** 2 < room * room && k !== k0) continue;
        const slack = (Math.sqrt((cx - mx) * (cx - mx) + (cz - mz) * (cz - mz)) - hold) / itsPace - late - long / RUN;
        if (slack < least) continue;
        far[q] = d; real[q] = long; astray[q] = astray[k] + (with_ && !lane[q] ? 10 : 0); from[q] = k; spare[q] = Math.min(spare[k], slack); push(q, d);
      }
    }
    }
    if (goal < 0) {
      w.tight = true;
      // Not a square to go to: then simply away from it, wherever there is room.
      let best = -1e9; const off = Math.atan2(m.x - mx, m.z - mz);
      for (let k = 0; k < 16; k++) { const h = off + (k / 16) * Math.PI * 2, v = Math.min(open(p, m.x, m.z, Math.sin(h), Math.cos(h), 6, 0.29), 6) + 2.5 * Math.cos(h - off); if (v > best) { best = v; w.way = wrapPi(h); } }
      return;
    }
    w.goalX = ox + (goal % WIDE); w.goalZ = oz + ((goal / WIDE) | 0); w.goalAt = w.planAt = clock; w.tight = spare[goal] < 0.45;
    let n = 0;
    for (let k = goal; k !== k0 && n < 200; k = from[k]) trail[n++] = k;
    w.steps = 0;
    for (let i = n - 1, by = Math.max(1, Math.ceil(n / 64)); i >= 0; i -= by) { w.path[w.steps * 2] = ox + (trail[i] % WIDE); w.path[w.steps++ * 2 + 1] = oz + ((trail[i] / WIDE) | 0); }
    // Straight for the furthest square of the way that can be run straight to.
    for (let i = Math.max(0, n - 14); i < n; i += i > n - 5 ? 1 : 2) {
      const k = trail[i], dx = ox + (k % WIDE) - m.x, dz = oz + ((k / WIDE) | 0) - m.z, l = Math.hypot(dx, dz) || 1;
      if (i < n - 1 && open(p, m.x, m.z, dx / l, dz / l, l, 0.34) < l - 0.05) continue;
      w.way = Math.atan2(dx, dz); return;
    }
  }

  /**
   * Where to? A grown-up who is off before the child has even looked up has to know where that will
   * run, or the two of them go round a row of houses on either side. So the child's way is worked
   * out first, and nothing else about the child is changed by that.
   */
  function decide(w, b) {
    if (!w.kid && kid.band === b && clock - kid.planAt > 0.5 && Math.hypot(kid.m.x - w.m.x, kid.m.z - w.m.z) < 14) {
      const goalAt = kid.goalAt, way = kid.way, tight = kid.tight;
      escape(kid, b.patch);
      kid.goalAt = goalAt; kid.way = way; kid.tight = tight;
    }
    escape(w, b.patch);
  }

  // -------------------------------------------------------------- your own legs
  /** Are you, or what you are driving, about to run into this one? Then which way is out. */
  /** A car that stands still is as long as a car, not a point: in it or up against it? Then off by the nearest side. */
  function besideCar(w, dx, dz) {
    const s = Math.sin(state.player.yaw), k = Math.cos(state.player.yaw), C = CONFIG.world.car;
    const ahead = dx * s + dz * k, side = dz * s - dx * k;
    const fore = C.length / 2 + 0.45 - Math.abs(ahead), out = C.width / 2 + 0.45 - Math.abs(side);
    if (fore <= 0 || out <= 0) return false;
    const a = out <= fore ? 0 : ahead < 0 ? -1 : 1, b = out <= fore ? (side < 0 ? -1 : 1) : 0;
    w.way = Math.atan2(k * b - s * a, -s * b - k * a);
    return true;
  }
  function dodge(w, p) {
    const m = w.m, P = state.player, vx = P.vel.x, vz = P.vel.z, v = Math.hypot(vx, vz), car = v > 8.6 || P.car ? 1 : 0;
    const dx = P.pos.x - m.x, dz = P.pos.z - m.z, d = Math.hypot(dx, dz), wide = car ? 2.7 : 1.55;
    if (P.boat) return;
    let close = d, at = 0;
    if (v > 0.6) { at = clamp(-(dx * vx + dz * vz) / (v * v), 0, car ? 1.9 : 1.3); close = Math.hypot(dx + vx * at, dz + vz * at); }
    const still = P.car && v <= 0.6;
    if (still ? !besideCar(w, dx, dz) : close >= wide || (d > 1.35 && v <= 0.6)) return;
    let speed = 3.6;
    if (v > 0.6) {
      // Left or right, by how clear of the way he could really be in the time;
      // and once he has set off that way, that is the way, for nobody is more
      // in the way than somebody who cannot make up his mind.
      const ux = vx / v, uz = vz / v, side = (dx * uz - dz * ux), going = w.mode === 'aside';
      let best = -1e9;
      for (let n = 0; n < 7; n++) {
        const s = n & 1 ? 1 : -1, stay = going ? 0.85 * Math.max(0, 1 - Math.abs(wrapPi((n === 6 ? Math.atan2(ux, uz) : Math.atan2(-uz * s, ux * s)) - w.way)) / 1.2) : 0;
        if (n === 6) {
          // Nowhere to go to the side: then on in front, faster than you are.
          if (car || at < 0.12) break;
          const score = 0.42 * open(p, m.x, m.z, ux, uz, 3.4, 0.34) + stay;
          if (score > best) { w.way = Math.atan2(ux, uz); speed = 8.5; }
          break;
        }
        const sin = n < 2 ? 1 : 0.82, cos = n < 2 ? 0 : n < 4 ? 0.57 : -0.57;
        const x = -uz * s * sin + ux * cos, z = ux * s * sin + uz * cos;
        const far = Math.min(open(p, m.x, m.z, x, z, 3.4, 0.34), 7.5 * Math.max(at - 0.2, 0.12)), clear = s * side + far * sin;
        const score = Math.min(clear, wide + 0.3) + (n < 2 ? 0.08 : 0) + stay;
        if (score > best) { best = score; w.way = Math.atan2(x, z); speed = (wide + 0.3 - s * side) / sin / Math.max(at - 0.28, 0.12); }
      }
    } else if (!still) w.way = Math.atan2(-dx, -dz);
    if (w.mode !== 'aside') { w.mode = 'aside'; w.t = 0; w.act = ''; w.waveT = 0; }
    // As quick as it has to be, with a moment to turn and get going in.
    w.dodgeFor = 0.30; w.dodgeV = clamp(speed, car ? 7.5 : 3.6, 8.5);
  }

  /** Clear of the car where he is: but would his walk take him over the road in
   *  front of it? Then he stands and lets it by. Having just jumped out of its
   *  way, where he was going is as often as not on the other side of it. */
  function crossing(w) {
    const m = w.m, P = state.player, vx = P.vel.x, vz = P.vel.z, v = Math.hypot(vx, vz);
    if (P.boat || v < 0.6 || (v <= 8.6 && !P.car)) return false;
    const dx = P.pos.x - m.x, dz = P.pos.z - m.z, at = clamp(-(dx * vx + dz * vz) / (v * v), 0, 1.9);
    const x = dx + vx * at, z = dz + vz * at, d = Math.hypot(x, z);
    return at > 0.05 && d > 0.01 && d < 6.5 && x * Math.sin(w.way) + z * Math.cos(w.way) > 0.2 * d;
  }

  // -------------------------------------------------------------- what they do
  const toEye = (m) => Math.atan2(eye.x - m.x, eye.z - m.z);

  /** With nothing to be afraid of, they decide what is next. */
  function think(b) {
    const P = state.player.pos, ahead = P.z - b.z, off = Math.hypot(b.x - P.x, b.z - P.z);
    let see = false; for (const w of b.who) if (w.framed) see = true;
    // Near enough to say hello to? Then they stand still, all of them, and wave.
    if (!b.greeted && see && b.mode !== 'go' && (b.mode === 'enter' ? b.who.every((w) => inside(w.m.x, w.m.z) > (b.t < 9 ? 4 : 1.4)) : off < 11 + 1.5 * pace())) {
      b.greeted = true; b.mode = 'greet'; b.t = 0; b.until = rand(3.5, 5);
      for (const w of b.who) { aim(w, w.m.x, w.m.z); w.act = ''; w.waveIn = 0.1 + 0.35 * Math.random(); w.long = true; }
      return;
    }
    // You are not coming to them, so they come to you.
    if (b.mode === 'stay' && !visit.seen && b.age > 12 && going() !== 'on') b.mode = 'come';
    if (b.mode === 'come' || b.mode === 'enter') {
      if (b.mode === 'come' ? ahead < 6 : b.t > 14) { b.mode = 'stay'; b.t = 0; b.until = rand(5, 9); for (const w of b.who) aim(w, w.m.x, w.m.z); return; }
      // To beside where you will pass, each on a line of his own; or into the picture.
      const lane = world.street(P.x + clamp(run.x, -3, 3) * 1.2, b.z), side = b.x > lane ? 1 : -1;
      for (let i = 0; i < b.who.length; i++) {
        const w = b.who[i];
        if (b.mode === 'enter') { w.gx = eye.x + side * (3 + i * 1.05); w.gz = b.z + (i - 1) * 0.3; } else { w.gx = lane + side * (3 + (side > 0 ? i : b.who.length - 1 - i) * 1.05); w.gz = w.m.z + 6; }
      }
      return;
    }
    if (b.mode === 'greet') { if (b.t > b.until) { b.mode = 'stay'; b.t = 0; b.until = rand(6, 11); } return; }
    if (b.mode === 'go') {
      let there = true;
      for (const w of b.who) if (Math.hypot(w.gx - w.m.x, w.gz - w.m.z) > 0.45 && w.slow < 2.2) there = false;
      if (there) { b.mode = 'stay'; b.t = 0; b.until = b.leaving ? 1 : rand(7, 13); if (b.leaving) away_(b); }
      return;
    }
    // Standing about. Whoever stays with them has them for a while; then they are off.
    if (b.company > COMPANY && !visit.keep && off < 40 && b.t > 1 && !b.who.some((w) => w.waveT > 0)) { if (!b.leaving) b.tries = 0; b.leaving = true; away_(b); return; }
    if (b.t > b.until && off < 22 && going() === 'still' && !choose(b)) b.until = b.t + 1;
  }
  /** Out of the picture at a walk, by the nearer side of it, and further each time
   *  that was not far enough. By the other side only when there is no way out here. */
  function away_(b) {
    if (b.tries === 0) b.out = b.x > eye.x ? 1 : -1; else if (b.tries % 5 === 0) b.out = -b.out;
    const q = b.out, d = Math.max(1, depthOf(b.x, b.z)), x = eye.x + q * (d * halfW + OFFSTAGE(q, halfW) + 4 + 2 * (b.tries % 5)), z = b.tries++ ? rand(-5, 5) : 0;
    for (let i = 0; i < b.who.length; i++) { const w = b.who[i]; aim(w, x + q * i * 0.9, w.m.z + z); w.act = ''; w.waveIn = Math.max(w.waveIn, 3); }
    b.mode = 'go'; b.t = 0;
  }

  /** Standing about: a word, a look, something over there. */
  const ACTS = ['talk', 'talk', 'point', 'look', 'hips', 'talk'];
  function idle(w, dt) {
    const m = w.m, b = w.band, others = b.who.length > 1;
    w.actT -= dt;
    if (w.actT > 0 || w.waveT > 0) return;
    if (w.act) { w.act = ''; w.actIn = rand(0.4, 2.2); }
    w.actIn -= dt;
    if (w.actIn > 0) return;
    let a = w.kid ? (Math.random() < 0.45 ? 'balance' : ACTS[(Math.random() * 4) | 0]) : ACTS[(Math.random() * 6) | 0];
    if (a === 'talk') { if (!others) a = 'look'; else for (const o of b.who) if (o.act === 'talk') a = 'look'; }
    if (a === 'hips' && w.kid) a = 'look';
    w.act = a; w.actT = a === 'talk' ? rand(2.2, 4) : a === 'point' ? rand(1.6, 2.6) : a === 'balance' ? rand(2.4, 3.6) : a === 'hips' ? rand(3, 5) : rand(1.2, 2.4);
    if (a === 'point' || a === 'look') { const h = m.h + coin() * rand(0.3, 1.2), d = rand(8, 25); m.pointX = m.x + Math.sin(h) * d; m.pointZ = m.z + Math.cos(h) * d; }
    if (a === 'balance') {
      // Two metres out along nothing at all, and back when he is asked again.
      const h = m.h + coin() * rand(1.2, 1.9), s = Math.sin(h), c = Math.cos(h);
      let near = 9; for (const o of b.who) if (o !== w) near = Math.min(near, Math.hypot(m.x + s * 1.9 - o.m.x, m.z + c * 1.9 - o.m.z));
      if (near > 0.8 && near < 4 && open(b.patch, m.x, m.z, s, c, 2.3, 0.34) > 2.2 && inside(m.x + s * 1.9, m.z + c * 1.9) > 0.8) aim(w, m.x + s * 1.9, m.z + c * 1.9);
      else { w.act = 'look'; w.actT = 1; m.pointX = m.x + s * 9; m.pointZ = m.z + c * 9; }
    }
  }

  function lookAt(m, x, y, z, much, dt) {
    m.lookX = x; m.lookY = y; m.lookZ = z;
    m.look = damp(m.look, much, 6, dt);
  }

  // ------------------------------------------------------------- one of them
  function live(w, dt) {
    const m = w.m, b = w.band, p = mine(w), P = state.player;
    w.t += dt; w.waveGap += dt;
    w.near = fromIt(m.x, m.z);
    w.framed = depthOf(m.x, m.z) > 2 && inside(m.x, m.z) > 0.3 && away(m.x, m.z) < 34 && w.clear;
    w.clearIn -= dt;
    if (w.clearIn <= 0) { w.clearIn = 0.22; w.clear = inside(m.x, m.z) > -0.5 && away(m.x, m.z) < 40 && plain(eye.x, eye.y, eye.z, m.x, m.z, w.kid ? 0.95 : 1.35); }

    // ------- is it there?
    if (w.delay >= 0) { w.delay -= dt; if (w.delay < 0) { w.delay = -1; if (w.mode !== 'startle' && w.mode !== 'flee' && w.near < 30) fright(w); } }
    w.watchIn -= dt;
    if (w.watchIn <= 0) { w.watchIn = 0.12; if (w.mode !== 'startle' && w.mode !== 'flee' && w.near < 20 && notices(w)) fright(w); }

    let speed = 0, grip = 0, jog = 0, skip = 0, wave = 0, balance = 0, face = NaN;
    w.planIn -= dt;
    if (w.mode === 'startle') {
      face = Math.atan2(Mo.pos.x - m.x, Mo.pos.z - m.z); if (Math.abs(wrapPi(face - m.h)) > 1.7 || w.dodgeFor < 0.15) face = NaN;
      grip = 0.4;
      if (w.t >= w.dodgeFor) { w.mode = 'flee'; w.t = 0; w.planIn = 0; }
    }
    if (w.mode === 'flee') {
      const gap = w.near - bulk;
      // The nearer it is the more often he looks where he is going.
      if (w.planIn <= 0) { w.planIn = (gap < 14 || w.tight ? 0.10 : 0.20) + 0.01 * w.i; known(b, m.x, m.z, 0.9); decide(w, b); }
      // As fast as it takes, and no faster: it is meant to look close.
      speed = gap < 6 || w.tight ? SPRINT : gap < 11 ? clamp(itV + 1.2, 7, SPRINT) : clamp(itV + 0.2, 5.5, 9.5);
      if (w.kid) speed = Math.min(SPRINT, speed + 0.4);
      else if (kid.mode === 'flee' && kid.band === b) {
        // Never in front of the one with the short legs.
        const lag = kid.near - w.near, d = Math.hypot(kid.m.x - m.x, kid.m.z - m.z);
        if (lag < -1.2 && gap > 6.5) speed = Math.max(4, speed - 2.6);
        else if (d > 3.5 && lag > 0) speed = SPRINT;
      }
      grip = 1; jog = 1;
    } else if (w.mode === 'puff') {
      if (w.t > w.dodgeFor) { w.mode = 'calm'; w.t = 0; w.waveIn = rand(0.6, 2.5); w.actIn = rand(0.5, 1.5); }
    } else if (w.mode === 'aside') {
      w.dodgeFor -= dt;
      if (w.planIn <= 0) { w.planIn = 0.09; dodge(w, p); }
      speed = w.dodgeV; grip = 0.75; jog = speed > 3 ? 1 : 0.6;
      if (w.dodgeFor <= 0) { w.mode = 'calm'; w.t = 0; w.waveIn = Math.min(w.waveIn, 0.3); aim(w, m.x, m.z); if (b.mode === 'stay') b.until = Math.min(b.until, b.t + 2.5); }
    } else if (w.mode === 'calm') {
      if (m.v > 2.5) grip = 0.25;      // just out of the way with a jump: he catches himself, and does not glide on for three seconds
      if (w.planIn <= 0) {
        w.planIn = 0.14 + 0.01 * w.i;
        if (Math.hypot(P.pos.x - m.x, P.pos.z - m.z) < 28) dodge(w, p);
        // (If he is jumping out of the way, that is the way: not on with his walk.)
        if (w.mode === 'calm') { find(w, p, clamp(1.6 + m.v * 1.1, 2.2, 7)); w.letBy = crossing(w); }
      }
      const left = Math.hypot(w.gx - m.x, w.gz - m.z), moving = b.mode === 'go' || b.mode === 'come' || b.mode === 'enter' || w.act === 'balance' || left > 1.2;
      if (moving && left > 0.22) {
        // They are out for a walk. The only thing they run from is the Protector.
        if (w.act === 'balance') { speed = 0.72; balance = 1; } else speed = WALK * (w.kid ? 1.12 : 1) * (b.mode === 'enter' || left > 9 ? 1.25 : 1);
        speed = Math.min(speed, 0.2 + Math.sqrt(3 * left));
        jog = clamp((speed - 1.9) / 1.2, 0, 1);
        // Every so often walking is not enough.
        if (w.kid && speed > 1 && speed < 2) { w.skipIn -= dt; if (w.skipIn < 0) { w.skipT = rand(1.4, 2.6); w.skipIn = rand(3, 6); } if (w.skipT > 0) { w.skipT -= dt; skip = 1; speed = 2.0; } }
      }
      if (w.letBy && w.mode === 'calm') { speed = jog = skip = balance = 0; grip = 0.5; }
      // Getting nowhere is noticed.
      if (moving) { if (left < w.best - 0.25) { w.best = left; w.slow = 0; } else w.slow += dt; } else w.slow = 0;
      if (b.mode === 'stay') idle(w, dt);

      // ------- the wave
      const greet = w.framed && w.mode === 'calm' && m.v < 8.6;
      if (greet) w.waveIn -= dt; else if (!w.framed) { if (w.unseen > 4) w.waveIn = Math.min(w.waveIn, 0.6); }
      if (w.waveT > 0) {
        w.waveT -= dt; wave = 1;
        if (!w.framed && w.waveT < 1.2) w.waveT = 0;
      } else if (greet && w.waveIn <= 0) {
        const turn = Math.abs(wrapPi(toEye(m) - m.h));
        if (turn > 1.0) { speed = 0; jog = 0; face = toEye(m); } else {
          w.waveT = w.long ? rand(3.6, 4.4) : rand(2.3, 3.3); w.long = false; w.waveIn = rand(6.2, 12.5); w.waveGap = 0; w.waves++; w.act = ''; w.actT = 0; w.actIn = w.waveT + rand(0.5, 2);
          m.both = w.kind === 'redhead' && Math.random() < 0.5 ? 1 : 0;
          // Each waves with the arm that is not next to somebody else.
          let right = 0; for (const o of b.who) if (o !== w) right += Math.sign((o.m.x - m.x) * Math.cos(m.h) - (o.m.z - m.z) * Math.sin(m.h));
          m.waveSide = right > 0 ? -1 : right < 0 ? 1 : coin();
        }
      }
      if (wave && b.mode !== 'come') { speed = 0; jog = 0; balance = 0; }
      if (speed === 0 && Number.isNaN(face) && (b.mode === 'stay' || b.mode === 'greet' || wave)) {
        // Toward you, and a little toward the others.
        face = toEye(m);
        if (!wave && b.who.length > 1) { let sx = 0, sz = 0; for (const o of b.who) { sx += o.m.x; sz += o.m.z; } face += clamp(wrapPi(Math.atan2(sx / b.who.length - m.x, sz / b.who.length - m.z) - face), -0.45, 0.45); }
        if (w.act === 'balance') face = NaN;
      }
    }

    // ------- and off they go
    // Whoever has this moment seen that he must jump keeps the way he chose: what
    // he was standing about looking at is no way out.
    if (w.mode !== 'aside') { if (!Number.isNaN(face)) w.way = face; else if (speed === 0) w.way = m.h; }
    step(w, mine(w), speed, grip, dt);

    // ------- where they look
    const scared = w.mode === 'startle' || w.mode === 'flee';
    if (scared || w.mode === 'puff') {
      // Over one shoulder, and then at where he is going, and then again.
      const beat = (w.t + w.i * 0.6) % 1.9, back = w.mode !== 'flee' || beat < 1.15;
      if (back) lookAt(m, Mo.pos.x, 1.6 * Mo.scale, Mo.pos.z, w.mode === 'puff' ? (w.t > 0.7 ? 0.9 : 0.2) : 1, dt); else lookAt(m, m.x + Math.sin(w.way) * 9, m.y + 1, m.z + Math.cos(w.way) * 9, 1, dt);
    } else if (wave || w.mode === 'aside' || (b.mode === 'greet' && w.framed)) lookAt(m, eye.x, eye.y - 0.5, eye.z, 1, dt);
    else if (w.act === 'point' || w.act === 'look') lookAt(m, m.pointX, 1.2, m.pointZ, 0.9, dt);
    else {
      let to = null;
      for (const o of b.who) if (o !== w) { if (o.act === 'talk') to = o; else if (o.act === 'point' && !to) to = o; else if (w.act === 'talk' && !to) to = o; }
      if (to && to.act === 'point') lookAt(m, to.m.pointX, 1.2, to.m.pointZ, 0.8, dt);
      else if (to) lookAt(m, to.m.x, to.m.y + (to.kid ? 1.05 : 1.6), to.m.z, 0.85, dt);
      else if (w.framed && b.mode !== 'come') lookAt(m, eye.x, eye.y - 0.5, eye.z, 0.85, dt);
      else lookAt(m, eye.x, eye.y, eye.z, 0, dt);
    }

    m.jog = damp(m.jog, jog, scared ? 16 : 6, dt);
    m.skip = damp(m.skip, skip, 6, dt);
    m.balance = balance;
    m.wave = wave; m.joy = damp(m.joy, wave && m.v < 0.5 && w.kid ? 1 : 0, 7, dt);
    m.fright = scared ? 1 : 0; m.puff = w.mode === 'puff' ? 1 : 0;
    m.point = w.act === 'point' && w.mode === 'calm' ? 1 : 0; m.chat = w.act === 'talk' && w.mode === 'calm' ? 1 : 0; m.hips = w.act === 'hips' && w.mode === 'calm' && speed === 0 ? 1 : 0;
    if (w.act === 'point' && !w.f.waving) m.waveSide = wrapPi(Math.atan2(m.pointX - m.x, m.pointZ - m.z) - m.h) > 0 ? 1 : -1;
  }

  // --------------------------------------------------------------- every frame
  /** A new run, or the far side of the falls: there has been a cut, and nobody is about. */
  function begin() {
    gather(all, [grownup, kid, redhead]);
    for (const w of folk) { w.own.at = -9; w.waves = 0; w.waveGap = 0; }
    all.patch.at = -9;
    leave(); visit.tryIn = 0;
  }

  function update(dt) {
    // Coming round on the beach counts: they are about before you are on your feet.
    const on = state.phase === 'playing' || (ctx.falls && ctx.falls.ashore()) || ((state.phase === 'won' || (state.phase === 'dead' && !ctx.engine.isDeathCamera())) && wasOn);
    if (!on) {
      group.visible = false;
      // Behind the start card and behind the camera, once, so the shadow shader
      // for a skinned figure is built now and not in the middle of a run.
      if (!warmed && state.phase === 'menu') {
        warmed = true; group.visible = true;
        for (const w of folk) { w.f.place(state.player.pos.x + w.i, state.player.pos.z + CAM_BACK + 5, 0); w.f.update(0.016); }
      }
      wasOn = false;
      return;
    }
    clock += dt;
    lookOut();
    if (!wasOn) {
      wasOn = true; run.x = run.z = 0; was.x = state.player.pos.x; was.z = state.player.pos.z;
      begin();
    }
    if (dt > 0) {
      const { x, z } = state.player.pos;                          // clamped, for being carried off somewhere
      run.x = damp(run.x, clamp((x - was.x) / dt, -14, 14), 2.6, dt); run.z = damp(run.z, clamp((z - was.z) / dt, -14, 14), 2.6, dt);
      was.x = x; was.z = z;
    }
    if (!visit.on) { call(dt); if (!visit.on) return; }
    itV = state.phase === 'playing' ? Math.hypot(Mo.vel.x, Mo.vel.z) : 0;
    bulk = (waterNear(Mo.pos.x, Mo.pos.z, 1) ? STROKE : REACH) * Mo.scale;

    for (const b of bands) {
      if (b.who.length === 0) continue;
      b.t += dt; b.age += dt;
      b.x = b.z = 0;
      let seen = false, scared = false, near = 99;
      for (const w of b.who) {
        b.x += w.m.x / b.who.length; b.z += w.m.z / b.who.length;
        const h = hidden(w.m.x, w.m.z);
        w.unseen = h ? w.unseen + dt : 0;
        if (!h) seen = true;
        if (w.mode === 'startle' || w.mode === 'flee') scared = true;
        near = Math.min(near, w.near);
      }
      // Behind a house for a while is as good as gone, and dearer to ask about.
      if (seen && clock - (b.askedAt || 0) > 0.4) { b.askedAt = clock; b.behind = !scared && b.who.every(gone); }
      if (seen && !b.behind) { b.unseen = 0; visit.seen = true; }
      // Still on your way to them? Then the clock waits: in a street they are behind a corner for
      // a while, and whoever bumps into a crate there has not changed his mind.
      else b.unseen = !b.greeted && !scared && b.z < state.player.pos.z && going() === 'on' ? Math.min(b.unseen + dt, 1) : b.unseen + dt;
      const off = Math.hypot(b.x - state.player.pos.x, b.z - state.player.pos.z);
      if (off < 40 && b.unseen === 0 && !scared) b.company += dt;
      // You have gone by, or they have: out of the picture, they are gone. Not while
      // they are still on their way into it, nor just off the side of it, where one
      // step back would have shown them.
      if (!visit.keep && b.age > 1 && b.who.every(gone)) {
        const past = b.z > state.player.pos.z + 3;
        if (visit.seen ? b.unseen > (past || b.leaving ? 0.6 : scared ? 0.9 : 3) && (past || off > 11 || b.leaving) : past || off > 130 || (b.mode === 'enter' && b.age > 20)) { leave(); return; }
      }
      if (scared) {
        b.calmT = near > 24 ? b.calmT + dt : 0;
        const lost = b.unseen > 3 && near > 24;
        if (b.calmT > 2 || lost) {
          b.scared = false; b.calmT = 0; b.mode = 'stay'; b.t = 0; b.until = rand(4, 6); b.tries = 0;
          for (const w of b.who) { w.delay = -1; w.t = 0; w.act = ''; w.mode = lost ? 'calm' : 'puff'; w.dodgeFor = rand(2.3, 3.2); aim(w, w.m.x, w.m.z); }
        }
      } else {
        b.scared = false;
        known(b, b.x, b.z, 0.7);
        b.thinkIn -= dt;
        if (b.thinkIn <= 0) { b.thinkIn = 0.16; think(b); }
      }
    }
    for (const w of folk) live(w, dt);
    // Elbow room.
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
      const a = folk[i], b = folk[j], dx = b.m.x - a.m.x, dz = b.m.z - a.m.z, d = Math.hypot(dx, dz);
      if (d > 0.62 || d < 1e-4) continue;
      const push = Math.min(0.62 - d, 1.5 * dt) / d, k = a.m.v + b.m.v > 0.05 ? a.m.v / (a.m.v + b.m.v) : 0;
      if (a.m.v + b.m.v <= 0.05) continue;                        // standing: it can wait until somebody moves
      a.m.x -= dx * push * k; a.m.z -= dz * push * k; b.m.x += dx * push * (1 - k); b.m.z += dz * push * (1 - k);
      fend(a.m, mine(a), 4 * dt); fend(b.m, mine(b), 4 * dt);
    }
    for (const w of folk) {
      const d = away(w.m.x, w.m.z);
      // How tall he is in the picture, in real pixels: below this the lighter
      // body cannot be told from the full one, and the beach has none to spare.
      const tall = 0.9 * ctx.renderer.domElement.height / (d * halfH);
      w.f.far = tall < (w.f.far ? 142 : 130);
      w.f.tall = tall;
      // Nothing to draw where nothing can be seen.
      w.f.mesh.visible = !(d > fogFrom + 1);
      w.f.update(dt);
    }
    tread.update();
  }
  const gone = (w) => hidden(w.m.x, w.m.z) || covered(w.m.x, w.m.z);

  return {
    group, update,
    reset() { leave(); visit.place = -1; visit.count = 0; visit.keep = visit.now = false; wasOn = false; run.x = run.z = 0; met = 0; },
    /** For a test or a picture: here they come, out of the wings, whatever the hour; and with `keep` they stay until the next run. */
    call(keep) { visit.now = !visit.on; visit.keep = !!keep; visit.tryIn = 0; },
    /**
     * Is any of them within r metres of a point? Asked about a small circle, a
     * bonnet's width, it means here and now. Asked about a big one it is somebody
     * about to drop a rock: then it counts where they will be when it lands.
     */
    near(x, z, r) {
      if (!group.visible) return false;
      const ahead = r > 3 ? 1.4 : 0;
      for (let i = 0; i < 3; i++) {
        const m = folk[i].m, gx = Math.sin(m.h) * m.v * ahead, gz = Math.cos(m.h) * m.v * ahead, dx = x - m.x, dz = z - m.z, gg = gx * gx + gz * gz;
        const k = gg > 0 ? clamp((dx * gx + dz * gz) / gg, 0, 1) : 0;
        if ((dx - gx * k) ** 2 + (dz - gz * k) ** 2 < r * r) return true;
      }
      return false;
    },
    /** Puts any of them somewhere, for a picture or a test: { kid: {x, z, h} }. */
    put(where) {
      for (const w of folk) { const s = where[w.kind]; if (s) { settle(w, s.x, s.z, s.h || 0); w.unseen = 0; w.band.mode = 'stay'; w.band.t = 0; w.band.until = s.stay || 6; w.band.unseen = 0; w.band.scared = false; w.band.greeted = true; w.band.leaving = false; w.band.company = 0; } }
      visit.on = visit.seen = visit.keep = true; group.visible = wasOn;                  // and there they stay until the next run
    },
    /** Plain numbers for the suites. */
    info() {
      return {
        on: group.visible, met, fogFrom, run: { ...run }, going: going(), bulk, clock,
        bands: bands.map((b) => ({ who: b.who.map((w) => w.kind), mode: b.mode, t: b.t, age: b.age, unseen: b.unseen, scared: b.scared, leaving: b.leaving })),
        visit: { ...visit },
        folk: folk.map((w) => ({
          kind: w.kind, x: w.m.x, y: w.m.y, z: w.m.z, h: w.m.h, v: w.m.v, mode: w.mode, act: w.act, waves: w.waves, waving: w.f.waving, fear: w.f.fear, framed: w.framed, near: w.near,
          drawn: group.visible && w.f.mesh.visible, far: w.f.far,
          triangles: w.f.far ? w.f.midTriangles : w.f.triangles, shadow: w.f.shadowTriangles,
          feet: w.f.foot.map((o) => ({ x: o.x, z: o.z, y: o.py, gy: o.gy, air: o.air })),
        })),
      };
    },
    /** The three of them, for a picture studio. */
    people: { grownup: grownup.f, redhead: redhead.f, kid: kid.f },
  };
}
