import * as THREE from 'three';
import {
  lakeCentreX, lakeCentreZ,
  LAKE_HALF_X, LAKE_HALF_Z, LAKE_Z0, LAKE_PERIOD, SHORE_WARP_MAX,
  inFallsVoid, fallsLipZ, carKeep,
  BIOME_LEAD, BIOME_BAND, BIOME_BLEND, BIOME_COUNT, BIOME_WARP_A, BIOME_WARP_K,
  biomeAt, biomeMix, BIOME_NAMES,
} from './biome.js';
import { FIELD, createGroundMaterial, setGroundDetail } from './ground.js';
import { isComputer } from '../engine/quality.js';
import { createWater } from './water.js';
import { tickWaves, waterHeight } from './waves.js';
import { createWakes } from './wakes.js';
import { createPuddles } from './puddles.js';
import { createStreets, SIDE, ROUND, LAMPS, TREES, KERBSIDE, ALLEY } from './streets.js';
import { createLitter } from './litter.js';
import { createWeather } from './weather.js';
import { createMotes } from './motes.js';
import { createLeaves } from './leaves.js';
import { lampsAt } from '../engine/look.js';
import { createProps, NIGHT, duneHeight } from './props.js';
import { treeLook } from './trees.js';
import { iceAt } from '../core/seasons.js';      // [ice]
import { wetAt as seaAndLake, wetOrIce, shoreNear, waterBy, reachOf, onRoad } from './coast.js';
import { createSeams } from './seams.js';            // [seams] the borders on the road: wall, park, last rocks
import { placeAt, riseAt, roomFor } from './way.js';
import { createSkyline } from './skyline.js';
import { createIce } from './ice.js';

/**
 * EMEEM - infinite streaming FOREST.
 *
 * The world is an endless flat plane (y = CONFIG.world.groundY) planted with
 * three kinds of prop, mixed by CONFIG.world.propMix:
 *
 *   TREE  - a leaning trunk under a clump of canopy blobs. The tall thing you
 *           run AROUND. Blocks you at the trunk only (see COLLISION below).
 *   ROCK  - a low, jitter-faceted boulder you can hop onto with the jump
 *           button. Its collider top is exactly its visible top.
 *   BUSH  - a low clump of foliage. Soft clutter that breaks sightlines and
 *           never, ever stops you. It has NO collider at all.
 *
 * It is diced into `chunkSize` metre squares; the chunks inside `viewChunks`
 * of the player exist, everything else is thrown away.
 *
 * Four things matter here and they all pull in the same direction:
 *
 *  1. DETERMINISM. A chunk's layout comes from mulberry32 seeded by a hash of
 *     (cx, cz), never Math.random, so walking back into a chunk you unloaded
 *     five seconds ago gives you the identical forest in the identical places.
 *     Every prop's rng draws depend only on its own rolls, and the obstacle
 *     COUNT is drawn first and always costs exactly one draw, so raising the
 *     threat level can only ADD props - the ones already there never move.
 *
 *  2. DRAW CALLS. A chunk owns no meshes at all, only a list of things and
 *     where they stand. props.js draws every pine in sight as one instanced
 *     call, so the cost follows the number of different SHAPES on screen, not
 *     the number of things.
 *
 *  3. NO PER-FRAME ALLOCATION. queryAABB is called several times per fixed
 *     step (120Hz) by the player and the monster. It buckets colliders by
 *     chunk and refills a caller-owned array, so the hot path allocates
 *     nothing at all. Every scratch object here is hoisted to module scope.
 *
 *  4. COLLISION THAT MATCHES THE SILHOUETTE. See placeTree/placeRock/placeBush.
 *     The single worst thing a forest can do to a chase game is put invisible
 *     walls between the trees, so a tree blocks you at its TRUNK and a canopy
 *     four metres wide costs you nothing but shade.
 */

// ---------------------------------------------------------------- constants

/** Chunks built per frame while streaming. Two merges is ~1ms; a hitch is worse. */
const MAX_BUILDS_PER_FRAME = 2;

/** Radius (in chunks) built synchronously on reset so the first frame isn't bare. */
const PRIME_RADIUS = 2;

/** Minimum gap enforced between two props' footprint circles in a chunk. */
const OBSTACLE_GAP = 0.35;

/** Attempts to find a legal spot for one prop before giving up on it. */
const PLACE_ATTEMPTS = 6;

/**
 * A boulder's collider is the axis-aligned box of its actual (jittered,
 * squashed, rotated) geometry, pulled in horizontally by this much. A boulder
 * is round: the full AABB would leave you standing on thin air out at the
 * corners, where the visible stone has already sloped away.
 */
const ROCK_COLLIDER_SHRINK = 0.82;

/**
 * Trunk collider half-width = trunk bottom radius * this + pad. Slightly wider
 * than the bark, and still only ~a third of the canopy it holds up.
 *
 * The box is vertical while the trunk leans, so it contains the bark only up to
 * the height where the lean has eaten the pad. Measured over a trees-only
 * forest at TREE_LEAN_MAX, the tightest gap between bark and collider face
 * anywhere below the player's 1.5m is 0.106m, i.e. the trunk is wholly inside
 * its own collider everywhere the player can touch it. Higher up a leaning
 * trunk does drift outside - up to ~0.48m at the crown, which costs nothing,
 * since nothing collides up there. That margin, not this spread, is what
 * bounds TREE_LEAN_MAX: raise the lean far enough and the hand starts passing
 * through bark at head height.
 */
const TRUNK_COLLIDER_SPREAD = 1.25;
const TRUNK_COLLIDER_PAD = 0.05;

/**
 * Integer chunk keys. A `${cx},${cz}` string would allocate on every bucket
 * lookup inside queryAABB; this packs the pair into one SMI instead.
 * Range is +/-16383 chunks = +/-524km, which no run will ever reach.
 */
const KEY_OFFSET = 16384;
const KEY_STRIDE = 32768;

const TAU = Math.PI * 2;

// ------------------------------------------------------------------ scratch
// Hoisted so nothing in the per-frame or per-chunk path allocates.

const _colA = new THREE.Color();
const _colB = new THREE.Color();
const _foot4 = [0, 0, 0, 0];
const _bscratch = { a: 0, b: 0, w: 0 };

// --------------------------------------------------------------- primitives

/**
 * mulberry32 - 32-bit PRNG, ~10 ops, excellent distribution for our purposes.
 * Seeded per chunk so chunk content is a pure function of (cx, cz).
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer hash of a chunk coordinate pair -> PRNG seed. */
function hashChunk(cx, cz) {
  let h = Math.imul(cx | 0, 0x27d4eb2d) ^ Math.imul(cz | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x2545f491);
  h ^= h >>> 13;
  h = Math.imul(h, 0x27d4eb2d);
  return (h ^ (h >>> 16)) >>> 0;
}

function chunkKey(cx, cz) {
  return (cx + KEY_OFFSET) * KEY_STRIDE + (cz + KEY_OFFSET);
}

/** Uniform sample in [a, b) from a seeded rng. */
function range(rng, a, b) {
  return a + (b - a) * rng();
}

/** Deterministic index into a pool of variants. */
function pick(rng, n) {
  const i = (rng() * n) | 0;
  return i < 0 ? 0 : i >= n ? n - 1 : i;
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
/** Config reader: falls back when a key is missing or not a finite number. */
const num = (v, dflt) => (Number.isFinite(v) ? v : dflt);

/**
 * True only for a usable streaming centre. A non-finite player coordinate is
 * unrecoverable here: Math.floor(NaN) keys a chunk by NaN, every NaN comparison
 * in the unload test is false so that chunk can never be evicted, and its NaN
 * colliders sit in the shared list poisoning every queryAABB for the rest of
 * the run. Cheaper to refuse the coordinate at the door and keep streaming
 * around the last good one.
 */
function usableCoord(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Symmetric U-shaped roll on [0,1]. v is uniform on [-1,1]; raising |v| to a
 * power BELOW one pushes it toward the ends of the band, so a rock comes out
 * decidedly small or decidedly big and the middling ones - the ones you cannot
 * read at a glance - are rare. P(middle third) = 3^(-1/spread).
 */
function sizeRoll(rng, spread) {
  const v = rng() * 2 - 1;
  return 0.5 + 0.5 * Math.sign(v) * Math.pow(Math.abs(v), spread);
}
const bandRoll = (rng, band, spread) => band[0] + (band[1] - band[0]) * sizeRoll(rng, spread);

// ================================================================== factory

/**
 * @param {object} ctx - { THREE, CONFIG, state, bus, scene, camera, ... }
 * @returns {{group: THREE.Group, colliders: Array, queryAABB: Function,
 *            sampleGroundY: Function, update: Function, reset: Function}}
 */
export function createWorld(ctx) {
  const CONFIG = ctx.CONFIG;
  const W = CONFIG.world;
  const P = CONFIG.palette;
  const assets = ctx.assets;
  const CS = W.chunkSize;
  const VIEW = W.viewChunks;

  const group = new THREE.Group();
  group.name = 'world';
  group.matrixAutoUpdate = false;

  // ------------------------------------------------------------- prop sizes
  // Derived from the config so retuning obstacleMaxSize/Height, the jump or the
  // camera actually changes the forest instead of silently disagreeing with it.

  const HALF_MIN = W.obstacleMinSize * 0.5;
  const HALF_MAX = W.obstacleMaxSize * 0.5;

  /** Apex of a jump, in metres above the feet: v^2 / 2g. */
  const JUMP_APEX =
    (CONFIG.player.jumpVelocity * CONFIG.player.jumpVelocity) /
    (2 * Math.abs(CONFIG.player.gravity));

  /**
   * Lowest a canopy may ever hang. The chase camera rides at camera.height
   * above the player's feet, so keeping every leaf above that means a tree can
   * shade you but can never swallow the camera - the one thing a forest can do
   * to a fixed-heading chase cam that would be unforgivable. The 15cm on top is
   * headroom the geometry is not allowed to spend.
   */
  const CANOPY_FLOOR = CONFIG.camera.height + 0.15;

  const TREE_H_MIN = W.treeHeightMin;   // 8.0
  const TREE_H_MAX = W.treeHeightMax;   // 11.0
  /** Crown radius ceiling as a fraction of the TREE's own height, so a tall
   *  tree gets a proportionate canopy instead of the generic prop half-size. */
  const CROWN_R_PER_H = 0.42;
  const CROWN_R_MIN = 1.2;
  /** Trunk bottom radius as a fraction of tree height: slenderness 7.2 to 11.1.
   *  Thickness follows the TREE, not the crown - a 9m tree on the old
   *  0.19-0.39m trunk is a broom handle. */
  const TRUNK_R_PER_H_MIN = 0.045;
  const TRUNK_R_PER_H_MAX = 0.069;
  const TREE_LEAN_MAX = 0.18; // radians, ~10 degrees. Breaks the warehouse look.
  /** Metres the trunk TOP may wander off its base. The lean has to be capped by
   *  DISPLACEMENT rather than by angle now: a fixed 0.18 rad on an 11m trunk
   *  drags the canopy 1.97m sideways, which reads as a fallen tree rather than
   *  a leaning one - and drags the bark that far outside its vertical collider. */
  const TREE_LEAN_XZ_MAX = 1.1;
  /** Worst-case height a leaning trunk gives up, now bounded by that displacement. */
  const LEAN_LOSS = TREE_H_MAX - Math.sqrt(TREE_H_MAX * TREE_H_MAX - TREE_LEAN_XZ_MAX * TREE_LEAN_XZ_MAX);
  /** How far below the trunk top the lowest leaf may reach, as a fraction of crown height. */
  const CANOPY_DROP = 0.2;
  /** Shortest crown worth drawing. 1.0 was fine on a 5m tree; on a 9.5m one it
   *  is a flagpole. */
  const MIN_CROWN_H = 1.8;
  /** Trunk height the canopy floor demands of a tree of total height h. */
  const minTrunkFor = (h) => (CANOPY_FLOOR + LEAN_LOSS + CANOPY_DROP * h) / (1 + CANOPY_DROP);
  /**
   * Shortest a tree can be and still hold a real crown above CANOPY_FLOOR.
   * Solving minTrunkFor(h) <= h - MIN_CROWN_H gives exactly this, so no config
   * edit can produce a tree whose canopy has to be squashed into nothing to
   * stay above the camera.
   */
  const MIN_TREE_H = CANOPY_FLOOR + LEAN_LOSS + MIN_CROWN_H * (1 + CANOPY_DROP);

  /**
   * Tall enough to jump onto and no taller. Tie it to the actual jump so a
   * change to jumpVelocity can never quietly produce un-hoppable boulders.
   */
  /**
   * The three rock jobs, from config. Their bands are absolute metres rather
   * than fractions of a generic prop size, because what makes a rock a platform
   * or a wall is its height against the PLAYER's jump, not against other props.
   *
   * Note JUMP_APEX above is the CONTINUOUS v^2/2g and is 3.5cm low: the 120Hz
   * integrator takes velocity first, so the discrete apex is v0*dt/2 higher.
   * Nothing here uses JUMP_APEX any more - CONFIG.world.rockHopCeiling carries
   * the measured 1.525 instead, and the bands are checked against it below.
   */
  const ROCK = W.rock;
  const ROCK_SPREAD = num(W.rockSizeSpread, 0.55);
  const HUMMOCK_SHARE = num(W.hummockShare, 0.30);
  const STACK_SHARE = num(W.stackShare, 0.34);
  /**
   * Edge-to-edge gap of a deliberate slab/block pair, and the largest rise the
   * pair may have. 2.15m is wide enough that you cannot fall between them by
   * accident and short enough that the hop is one clear input.
   * The rise stops 0.175m under the 1.525m ceiling so a mistimed launch still
   * gets up; its lower bound (0.55, in placeRock) sits 0.20m clear of the 0.35m
   * step-up window, so the climb is always a jump and never a teleport.
   */
  const STACK_GAP = 2.15;
  const STACK_RISE_MAX = 1.35;
  const SCATTER_PER_CHUNK = Math.max(0, Math.round(num(W.scatterPerChunk, 36)));

  /**
   * Collider tops an emeem may sit on, rebuilt beside the flat collider list.
   * Eligibility is tested on the AABB alone, so nothing needs new metadata:
   *   top in [0.50, 2.35]  - excludes tree trunks, whose collider runs the
   *                          tree's whole 8-11m, and anything at ground level
   *   min(halfX, halfZ) >= 0.70 - excludes anything too narrow to stand on
   * Cobbles and bushes never appear because they push no collider at all.
   * What is left is exactly the slabs and the blocks.
   */
  const PERCH_TOP_MIN = 0.50;
  const PERCH_TOP_MAX = 2.35;
  const PERCH_HALF_MIN = 0.70;
  /** Keeps a perched emeem's disc clear of the lip: its radius plus a margin. */
  const PERCH_INSET = num(CONFIG.emeem.radius, 0.22) + 0.30;
  const HOP_CEIL = num(W.rockHopCeiling, 1.525);
  const rockShares = [
    ['cobble', num(ROCK.cobble.share, 0.30)],
    ['slab', num(ROCK.slab.share, 0.46)],
    ['block', num(ROCK.block.share, 0.24)],
  ];
  const rockShareTotal = rockShares.reduce((a, r) => a + r[1], 0) || 1;

  // Build-time guards. These are the two rules the whole rock design rests on,
  // so they fail loudly at load rather than quietly in the field.
  if (ROCK.slab.h[1] >= HOP_CEIL) {
    throw new Error(`world: slab top ${ROCK.slab.h[1]} must stay under the hop ceiling ${HOP_CEIL}`);
  }
  if (ROCK.block.h[0] <= HOP_CEIL) {
    throw new Error(`world: block base ${ROCK.block.h[0]} must clear the hop ceiling ${HOP_CEIL}`);
  }

  /**
   * THE BUNDLES: config's per-biome rules, pre-chewed into the form buildChunk
   * wants. Cumulative thresholds so one rng draw picks a species, a total to
   * scale that draw by, and every band pre-clamped against the same build-time
   * guards the forest's own numbers are held to.
   */
  const RAW_BUNDLES = (W.biomes && W.biomes.length === BIOME_COUNT) ? W.biomes : null;
  const BUNDLES = [];
  for (let i = 0; i < BIOME_COUNT; i++) {
    const raw = RAW_BUNDLES ? RAW_BUNDLES[i] : null;
    // Read propMix directly rather than the mTree/mRock/mBush consts below:
    // those are declared after this block and would be in their temporal
    // dead zone here.
    const pm = W.propMix || {};
    const mix = (raw && raw.mix) || { tree: pm.tree, rock: pm.rock, bush: pm.bush };
    const order = ['tree', 'rock', 'bush', 'fallen', 'dune', 'pylon'];
    const cum = [];
    let acc = 0;
    for (const k of order) { acc += Math.max(0, Number(mix[k]) || 0); cum.push(acc); }
    const t = (raw && raw.tint) || {};
    BUNDLES.push({
      name: (raw && raw.name) || 'forest',
      cum,
      total: acc || 1,
      treeH: (raw && raw.treeH) || [TREE_H_MIN, TREE_H_MAX],
      bareTrees: num(raw && raw.bareTrees, 0),
      rock: (raw && raw.rock) || null,
      bushScale: num(raw && raw.bushScale, 1),
      scatterMul: num(raw && raw.scatterMul, 1),
      pebbleShare: num(raw && raw.pebbleShare, 0.45),
      tint: {
        bark: t.bark || [1, 1, 1],
        leaf: t.leaf || [1, 1, 1],
        stone: t.stone || [1, 1, 1],
      },
    });
  }
  // Per-biome rock shares, resolved the same way the forest's are.
  for (const b of BUNDLES) {
    const r = b.rock || { cobble: ROCK.cobble.share, slab: ROCK.slab.share, block: ROCK.block.share };
    const list = [['cobble', num(r.cobble, 0)], ['slab', num(r.slab, 0)], ['block', num(r.block, 0)]];
    const tot = list.reduce((a, x) => a + x[1], 0) || 1;
    b.rockShares = list;
    b.rockTotal = tot;
  }

  const FALLEN = W.fallen || { len: [4, 9], radius: [0.22, 0.46] };
  const DUNE = W.dune || { halfX: [2.2, 4.4], top: [0.55, 1.30] };
  /** Furthest any collider can reach past the chunk that owns it: half a log. */
  const OVERHANG = FALLEN.len[1] * 0.5 + FALLEN.radius[1];
  /** ...and the furthest a dune's drawn sand can. */
  const DUNE_REACH = DUNE.halfX[1] * 1.34;
  const PYLON = W.pylon || { half: [1.1, 2.4], height: [4.5, 9.5], spacing: 3.6 };
  // The same rule the slabs are held to: a log or a dune is a thing you HOP,
  // so its top must clear neither more nor less than the measured ceiling.
  if (DUNE.top[1] >= HOP_CEIL) {
    throw new Error(`world: dune top ${DUNE.top[1]} must stay under the hop ceiling ${HOP_CEIL}`);
  }
  if (FALLEN.radius[1] * 2 >= HOP_CEIL) {
    throw new Error(`world: a log of radius ${FALLEN.radius[1]} is ${FALLEN.radius[1] * 2} tall, over the hop ceiling ${HOP_CEIL}`);
  }
  // And the opposite rule for a pylon: never hoppable, never a rock.
  if (PYLON.height[0] <= HOP_CEIL) {
    throw new Error(`world: pylon base height ${PYLON.height[0]} must clear the hop ceiling ${HOP_CEIL}`);
  }

  const BUSH_R_MIN = HALF_MIN;
  const BUSH_R_MAX = HALF_MAX * 0.62;
  const BUSH_H_MIN = 0.4;
  const BUSH_H_MAX = 1.3;

  // Normalised propMix -> cumulative thresholds for one rng draw.
  const MIX = W.propMix || {};
  const mTree = Math.max(0, Number(MIX.tree) || 0);
  const mRock = Math.max(0, Number(MIX.rock) || 0);
  const mBush = Math.max(0, Number(MIX.bush) || 0);
  const mSum = mTree + mRock + mBush;
  const MIX_TREE = mSum > 0 ? mTree / mSum : 0.44;
  const MIX_ROCK_END = mSum > 0 ? (mTree + mRock) / mSum : 0.7;

  // -------------------------------------------------------------- materials
  // Three plain vertex-coloured materials that other modules borrow - the
  // canoes and the waterfall's set. The landscape itself is photographed and
  // gets its mood from the light, not from tinting its paint.
  const barkMaterial = new THREE.MeshLambertMaterial({ color: P.obstacleCalm, vertexColors: true, dithering: true });
  const foliageMaterial = new THREE.MeshLambertMaterial({ color: P.foliageCalm, vertexColors: true, dithering: true });
  const stoneMaterial = new THREE.MeshLambertMaterial({ color: P.rockCalm, vertexColors: true, dithering: true });

  const groundMaterial = createGroundMaterial(assets);
  const props = createProps(ctx, assets, groundMaterial);
  group.add(props.group);
  // [seams] What it needs of this file: the same things the placers use, for a place it has chosen itself.
  const seams = createSeams(ctx, props, {
    items: () => items,
    contact: (x, z, rx, rz, yaw) => contact(x, z, rx, rz, yaw),
    solid(x, z, hx, hz, top) { pushCollider(bucketNow, x, z, hx, hz, top); addFoot(x, z, Math.max(hx, hz) + 0.5); },
    lamp(x, z, yaw) {
      props.put(items, 'lamp', x, W.groundY, z, 1.45, 1.45, 1.45, yaw, 1);
      contact(x, z, 0.7, 0.7, 0);
      props.put(items, 'pool', x, W.groundY + 0.05, z, 5.5, 1, 5.5, 0, 5.5);
      pushCollider(bucketNow, x, z, 0.24, 0.24, 5.4);
      addFoot(x, z, 1.1);
    },
    tree(x, z, h, trunkR, rng) {
      const half = trunkR * TRUNK_COLLIDER_SPREAD + TRUNK_COLLIDER_PAD;
      const foot = trunkR * 0.86;
      const tree = treeLook(0, h, trunkR, { x, y: W.groundY - 0.05, z, yaw: rng() * TAU, foot, lean: rng() * 0.05, leanDir: rng() * TAU, tint: tint(rng, 1.04, 0.14, 0.05) });
      pushCollider(bucketNow, x, z, half, half, h);
      props.trees.put(items, tree);
      contact(x, z, foot * 4.8, foot * 4.8, 0);
      addFoot(x, z, 3.2);
    },
    stone(x, z, radius, h, rng) {
      biomeNow = 1;
      emitStone(rng, x, z, radius, h, true, bucketNow, FLAT_ROCKS[1], 0.34);
      addFoot(x, z, Math.max(radius, spacingFor(radius * ROCK_COLLIDER_SHRINK)));
    },
    dune(x, z, yaw, sx, sy, sz) {
      dunesNow.push({ x, z, ax: Math.cos(yaw), az: -Math.sin(yaw), sx, sy, sz, r: Math.max(sx, sz) });
      props.put(items, 'dune', x, W.groundY - 0.03, z, sx, sy, sz, yaw, sx * 1.1);
    },
  });
  const skyline = createSkyline(ctx, NIGHT);
  group.add(skyline.mesh);
  const FALLS_Z = lakeCentreZ(0) - LAKE_HALF_Z;
  const litter = createLitter(ctx, assets, { solids, sampleGroundY, insideAt: (x, z) => streets.insideAt(x, z) });
  /**
   * DETAIL, 0 to 1: how finely the ground is traced and how much lies on it. The
   * tier decides unless somebody else does; 1 is a desktop computer.
   */
  function setDetail(d) {
    const t = ctx.engine ? ctx.engine.level : 2;
    const v = d ?? (t < 2 ? 0 : t === 2 ? (isComputer() ? 0.3 : 0) : isComputer() ? 1 : 0.3);
    setGroundDetail(ctx.engine && ctx.engine.studio ? 3 : v);
    litter.setDetail(t, v);
    if (water) water.setTier(t);
  }
  group.add(litter.group);
  const weather = createWeather(ctx.engine ? ctx.engine.level : 2);
  group.add(weather.mesh);
  const motes = createMotes(ctx.engine ? ctx.engine.level : 2);
  group.add(motes.air, motes.puffs);
  const leaves = createLeaves(assets);                         // [leaves] what the trees let go of
  leaves.setTier(ctx.engine ? ctx.engine.level : 2, !!(ctx.engine && ctx.engine.studio));
  group.add(leaves.group);

  // ----------------------------------------------------------------- ground
  // A single plane that follows the player, snapped to whole chunks, instead of
  // per-chunk ground meshes. Half of it must still clear fogFar after
  // followGround() snaps it, which can leave the player up to CS/2 off centre.
  // Deriving the floor from fogFar means raising the fog distance widens the
  // plane instead of silently hanging its edge where the player can see it.
  const GROUND_SIZE = Math.max(
    (VIEW * 2 + 5) * CS,
    Math.ceil(((W.fogFar + CS) * 2) / CS) * CS,
  );
  // In squares of fifteen metres. Two triangles this size are not exact about how
  // deep they lie: with the camera nudged for the upscaler, one frame in sixteen came
  // out a hair higher, and every leaf and pebble in the snow blinked with it.
  const groundGeometry = new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE, 24, 24);
  groundGeometry.rotateX(-Math.PI / 2);
  const groundMesh = new THREE.Mesh(groundGeometry, groundMaterial);
  groundMesh.name = 'ground';
  groundMesh.receiveShadow = true;
  groundMesh.castShadow = false;
  groundMesh.matrixAutoUpdate = false;
  // The player is always over the middle of it, so culling it is never right.
  groundMesh.frustumCulled = false;
  groundMesh.position.set(0, W.groundY, 0);
  groundMesh.updateMatrix();
  group.add(groundMesh);
  /** [streets] The sidewalks: what they look like, and how high they lie. */
  const streets = createStreets(groundMaterial, group);

  // ------------------------------------------------------------------ water
  // What it is made of is in water.js, how high it stands in waves.js. All that is
  // decided here is which lake it lies on, so its place is the middle of that lake.
  const water = createWater(assets, (ctx.engine && ctx.engine.sunDir) || new THREE.Vector3(-0.5, 0.7, 0.5), ctx.engine ? ctx.engine.level : 2, ctx);
  const waterMesh = water.mesh;
  waterMesh.onBeforeRender = () => water.update(ctx.camera);
  const wakes = createWakes(ctx, ctx.engine ? ctx.engine.level : 2);
  water.uniforms.uTrail = wakes.uMap;
  water.uniforms.tTrail.value = wakes.target.texture;
  // [puddles] What is thrown up off a wet street, and by whom.
  const puddles = createPuddles(ctx, { sampleGroundY, waterAt: (x, z) => wetAt(x, z), iceAt: (x, z) => iceHere(x, z), lamps: () => props.kinds.lamp, drawAt: streets.drawAt }, ctx.engine ? ctx.engine.level : 2);
  motes.spare = (x, z) => puddles.standsAt(x, z) > 0;     // in a puddle it is water that flies, and not a puff
  // Two megabytes of ripples go to the card now, not when you first see the lake.
  if (ctx.engine && ctx.engine.renderer) for (const t of [water.uniforms.tRip, water.uniforms.tFoam]) ctx.engine.renderer.initTexture(t.value);
  group.add(waterMesh, wakes.spray, puddles.mesh);
  /** Whatever floats is asked to, once a frame and in every phase, when the water has moved. */
  const floaters = [];

  // ------------------------------------------------------------------ [ice]
  // Every second lake is frozen over (core/seasons.js). Ice is ground to everybody:
  // this is the one place that says so, and all who ask how wet it is ask here.
  const anyWater = (x, z) => wetOrIce(x, z, ctx.state.env);
  const iceHere = (x, z) => iceAt(x, z, ctx.state.env);
  const wetAt = (x, z) => seaAndLake(x, z, ctx.state.env);
  /** Might a disc of this size touch any water there is, frozen or not? */
  const wetNear = (x, z, r) => shoreNear(x, z, r, ctx.state.env);
  const _by = { x: 0, z: 0, n: 0, r: 0, side: 0 };
  const ice = createIce(ctx);
  group.add(ice.group);

  /** Puts the water plane on the nearest lake, or hides it if none is close. */
  function placeWater(px, pz) {
    const by = waterBy(pz, ctx.state.env, _by);
    const n = by.n;
    FIELD.uCove.value = by.side;
    FIELD.uRoad.value = onRoad(ctx.state.env) ? 1 : 0;
    if (by.side) {
      // The sea beside the road: coast.js.
      ice.place(-1, px, pz);
      FIELD.uLake.value.set(by.x, by.z, 0, 0);
      waterMesh.visible = Math.abs(pz - by.z) < W.fogFar + reachOf(by.side);
      waterMesh.position.set(by.x, W.groundY, by.z);
      return;
    }
    if (ice.place(n, px, pz)) { waterMesh.visible = false; FIELD.uLake.value.set(lakeCentreX(n), lakeCentreZ(n), 0, 1); return; }
    if (n < 0) { waterMesh.visible = false; FIELD.uLake.value.set(0, 1e6, 0, 0); return; }
    const cz = lakeCentreZ(n);
    // The ground and the grass need the shoreline even before the water shows.
    FIELD.uLake.value.set(lakeCentreX(n), cz, n === 0 ? 1 : 0, 0);
    // Only bother when it could be on screen at all: fogFar plus the lake's own
    // half-depth, so it is never popped in while visible.
    if (Math.abs(pz - cz) > W.fogFar + LAKE_HALF_Z + SHORE_WARP_MAX) { waterMesh.visible = false; return; }
    waterMesh.position.set(lakeCentreX(n), W.groundY, cz);
    waterMesh.visible = true;
  }

  // ----------------------------------------------------------------- chunks
  /** @type {Map<number, {cx:number,cz:number,id:string,items:Array,colliders:Array,builtLevel:number}>} */
  const chunks = new Map();

  /** Flat live list of every world-space AABB. Rebuilt when chunks come and go. */
  const colliders = [];
  /** Subset of `colliders` whose tops an emeem may sit on. See PERCH_TOP_MIN. */
  const perches = [];
  let collidersDirty = false;

  /**
   * Footprint circles (x, z, radius) of the props already placed in the chunk
   * being built. A flat preallocated array, so spacing costs no garbage - and a
   * circle rather than a box because rocks and canopies are rotated.
   */
  const FOOT_CAP = Math.max(8, Math.ceil(W.obstaclesPerChunkMax) + 2);
  const FOOT_ROOM = FOOT_CAP + 40;       // [seams] what stands on a border comes on top
  const _foot = new Float64Array(FOOT_ROOM * 3);
  let footCount = 0;
  let spotX = 0;
  let spotZ = 0;

  /**
   * Offsets from the player's chunk, pre-sorted nearest-first. Streaming walks
   * this in order so the chunk you are about to run into is built first.
   */
  const ORDER = [];
  for (let dx = -VIEW; dx <= VIEW; dx++) {
    for (let dz = -VIEW; dz <= VIEW; dz++) {
      ORDER.push({ dx, dz, d2: dx * dx + dz * dz, ring: Math.max(Math.abs(dx), Math.abs(dz)) });
    }
  }
  ORDER.sort((a, b) => a.d2 - b.d2);

  let lastDread = -1;
  /** Set whenever the set of things in the world changes; cleared by drawProps. */
  let propsDirty = true;
  /** The chunk list being filled. Placers push into it. */
  let items = [];
  let biomeNow = 0;
  /** [seams] What places that chunk has in it, and what is being placed. null in a level and wherever there is no road. */
  let planNow = null;
  let kindNow = '';
  let bucketNow = [];
  /** [streets] The slab of that chunk, if it has one. */
  let slabNow = null;
  let lastGroundX = NaN;
  let lastGroundZ = NaN;

  /**
   * [cars] SOLID THINGS THAT ARE NOT SCENERY. A parked car can be driven off, so
   * it cannot live in a chunk's list; entities/car.js keeps this one, a handful
   * of boxes long, and queryAABB looks through it after the chunks. That is all
   * it takes for a sweet, a hazard, the Protector and a landing hand to treat a
   * parked car the way they treat a crate.
   */
  const extras = [];

  // The streaming centre. Follows the player, but only ever through
  // recentre(), so one bad frame of physics cannot wedge the world.
  let centreX = 0;
  let centreZ = 0;

  /**
   * Moves the streaming centre to a position, ignoring unusable coordinates.
   * The range limit is the one the packed chunk key can address without two
   * chunks aliasing onto the same Map entry - ~524km, or 20 hours of running.
   */
  const CENTRE_LIMIT = (KEY_OFFSET - 2) * CS;
  function recentre(pos) {
    if (!pos) return;
    if (usableCoord(pos.x) && Math.abs(pos.x) < CENTRE_LIMIT) centreX = pos.x;
    if (usableCoord(pos.z) && Math.abs(pos.z) < CENTRE_LIMIT) centreZ = pos.z;
  }

  // ---------------------------------------------------------------- props

  /**
   * Props per chunk = clamp(base + level * perLevel, base, max).
   * The fractional part is carried probabilistically (deterministically, from
   * the chunk's own rng) so density ramps smoothly instead of stepping. It
   * always costs EXACTLY one rng draw, which is what keeps every prop after it
   * identical across levels.
   */
  function obstacleCountFor(level, rng) {
    const raw = W.obstaclesPerChunkBase + level * W.obstaclesPerChunkPerLevel;
    const clamped = Math.min(Math.max(raw, W.obstaclesPerChunkBase), W.obstaclesPerChunkMax);
    const whole = Math.floor(clamped);
    const n = whole + (rng() < clamped - whole ? 1 : 0);
    return Math.min(n, FOOT_CAP);
  }

  function addFoot(x, z, r) {
    if (footCount >= (planNow ? FOOT_ROOM : FOOT_CAP)) return;
    const i = footCount * 3;
    _foot[i] = x;
    _foot[i + 1] = z;
    _foot[i + 2] = r;
    footCount++;
  }

  /** Inside `r` of where this run starts? Nothing may be placed there. */
  function nearSpawn(px, pz, r) {
    if (ctx.learn && ctx.learn.glade(px, pz, r)) return true;   // [learn] nothing tall where signs are read
    const dx = px - ctx.state.spawn.x;
    const dz = pz - ctx.state.spawn.z;
    return dx * dx + dz * dz < r * r;
  }

  /**
   * True if a footprint circle overlaps anything already placed in this chunk. `more`: how much wider than
   * usual the gap between two big things has to be. In a street a car has to get through, and the gap made
   * for a hand is a metre and a fifth. (A lane without anything in it helps the driver more, and costs whoever
   * is on foot the cover: then he catches a third more of those.)
   */
  function overlapsPlaced(px, pz, r, more = 0) {
    if (inLot(px, pz, r + OBSTACLE_GAP)) return true;
    for (let i = 0, n = footCount * 3; i < n; i += 3) {
      const dx = px - _foot[i];
      const dz = pz - _foot[i + 1];
      const rr = r + _foot[i + 2] + OBSTACLE_GAP + (r > 0.45 && _foot[i + 2] > 0.45 ? more : 0);
      if (dx * dx + dz * dz < rr * rr) return true;
    }
    return false;
  }

  /**
   * Is an exact spot legal? Same three rules findSpot applies - inside its own
   * chunk by `inset`, outside the spawn keep-out, clear of everything already
   * placed - but for a position we have already chosen rather than one we are
   * searching for. The stack partner needs this: its position is DERIVED from
   * the slab's, so it cannot be drawn at random, but it must still pass every
   * check, or 11.3% of partners end up outside their own chunk, where
   * queryAABB never looks and the player walks straight through them.
   */
  function spotIsFree(px, pz, inset, spacing) {
    const originX = Math.floor(px / CS) * CS;
    const originZ = Math.floor(pz / CS) * CS;
    if (px < originX + inset || px > originX + CS - inset) return false;
    if (pz < originZ + inset || pz > originZ + CS - inset) return false;
    if (nearSpawn(px, pz, W.spawnClearRadius + inset)) return false;
    if (carKeep(px, pz, inset)) return false;
    return !overlapsPlaced(px, pz, spacing);
  }

  /**
   * Finds a legal spot for one prop, writing it to spotX/spotZ.
   *
   * `inset` keeps the prop's COLLIDER wholly inside its own chunk, which is the
   * invariant that lets queryAABB test only the buckets a query box touches.
   * Canopies and bushes are allowed to overhang the chunk line - they carry no
   * collider out there, and a forest that stopped dead at every 32m boundary
   * would read as a grid of hedges.
   *
   * Both coordinates are drawn on every attempt, before any rejection, so an
   * attempt always costs exactly two rng values.
   */
  function findSpot(rng, originX, originZ, inset, spacing, visualR) {
    const span = CS - inset * 2;
    if (!(span > 0)) return false;
    const clearR = W.spawnClearRadius + visualR;
    for (let a = 0; a < PLACE_ATTEMPTS; a++) {
      const px = originX + inset + rng() * span;
      const pz = originZ + inset + rng() * span;
      // Nothing at all - not even a leaf - inside the spawn keep-out circle.
      if (nearSpawn(px, pz, clearR)) continue;
      // Nothing standing in the lake. The INFLATED test, not a centre-point
      // one: a slab can be 1.75m in radius, so a centre just outside the
      // shoreline still puts most of its collider in the water - a boulder in
      // the lake for the boat to hit.
      if (wetNear(px, pz, visualR)) continue;
      // Nothing in the strip between the first lake's lip and the cloud bank
      // beyond it. Anything standing there is a thing you can see across the
      // drop, and seeing across the drop is what stops it reading as a drop.
      if (inFallsVoid(px, pz, visualR)) continue;
      // [cars] Nor where a car is parked, nor in its way out of there.
      if (carKeep(px, pz, visualR)) continue;
      // [streets] Nor with one foot on the sidewalk, nor where somebody comes running out of an alley.
      if (slabNow && (Math.abs(streets.insideAt(px, pz)) < Math.min(inset, 1.3) || (slabNow.alley > 0 && Math.abs(pz - originZ - slabNow.alley) < ALLEY + inset && Math.abs(px - originX - CS / 2) < SIDE + 3))) continue;
      if (overlapsPlaced(px, pz, spacing, biomeNow === 3 ? 1.8 : 0)) continue;
      // [seams] Nor in the next country, nor in the strip between the two.
      if (planNow) { const may = seams.allows(biomeNow, kindNow, px, pz, visualR, rng); if (may < 0) continue; if (may === 0) return false; }
      spotX = px;
      spotZ = pz;
      return true;
    }
    return false;
  }

  /**
   * Guaranteed DIAGONAL gate between any two colliders placed in one chunk.
   * The player is 0.90m across, so 1.20 leaves 30cm of squeeze. Two boxes
   * offset at 45 degrees leave hypot(dx,dz) = D - sqrt(2)*(halfA+halfB), so
   * demanding this spacing from every collider-bearing prop makes the gate a
   * CONSTRUCTION rather than an accident. It matters far more now that trunk
   * colliders are up to 2m wide instead of 1.06m.
   */
  const PASS_GAP = 1.20;
  const spacingFor = (half) => half * Math.SQRT2 + (PASS_GAP - OBSTACLE_GAP) * 0.5;

  function pushCollider(bucket, cx, cz, halfX, halfZ, top) {
    bucket.push({
      min: new THREE.Vector3(cx - halfX, W.groundY, cz - halfZ),
      max: new THREE.Vector3(cx + halfX, W.groundY + top, cz + halfZ),
    });
  }

  /** One of a list, by the chunk's own dice. */
  const oneOf = (rng, list) => list[pick(rng, list.length)];
  /** A tint around white: `v` of brightness spread, `h` of warm/cool spread. */
  function tint(rng, base, v, h) {
    const k = base * (1 + (rng() * 2 - 1) * v);
    const t = (rng() * 2 - 1) * h;
    return [k * (1 + t), k, k * (1 - t)];
  }
  const FLAT_ROCKS = [
    ['rockA5', 'rockA6', 'rockB07', 'rockB13', 'rockA2'],
    ['rockB13', 'rockB07', 'rockB10', 'rockA5', 'rockB11'],
    ['rockD1', 'rockC1'],
    ['rockD1', 'rockC1'],
  ];
  const TALL_ROCKS = [['rockA1', 'rockA4', 'rockA3', 'rockB11'], ['rockB11', 'rockB13', 'rockA4', 'rockC1'], ['rockC1', 'rockD1'], ['rockC1']];
  const SMALL_ROCKS = [
    ['rockA1', 'rockA3', 'rockA4', 'rockB08', 'rockB12'],
    ['rockB07', 'rockB08', 'rockB09', 'rockB10', 'rockB12'],
    ['rockC1', 'rockD1', 'rockB09'],
    ['rockD1', 'rockC1', 'rockB09'],
  ];
  const ROCK_TONE = [1.05, 1.12, 1.18, 0.82];
  const contact = (x, z, rx, rz, yaw) => props.put(items, 'contact', x, W.groundY + 0.018, z, rx, 1, rz, yaw, Math.max(rx, rz));
  /** The same under something square, hx by hz, reaching m metres out from its foot: see M.contact in props.js. */
  const footing = (x, z, hx, hz, yaw, m = 0.5, y = 0) => props.put(items, 'contact', x, W.groundY + y + 0.018, z, hx + m, 1 + m, hz + m, yaw, Math.max(hx, hz) + m);

  /**
   * TREE. A real trunk under the crown of a scanned conifer.
   *
   * The crown is drawn half as tall again as the height the collider was rolled
   * from: a forest should tower, and nothing up there touches anybody.
   *
   * COLLISION: the collider is the TRUNK and nothing else - roughly 0.7-1.1m
   * across under a canopy that can be 4.2m wide. Boxing the canopy instead
   * would hang an invisible wall between every pair of trees, turning a forest
   * you weave through into a maze you bounce off, and at 7.2 m/s that is the
   * difference between the game working and the game being unplayable. You run
   * UNDER the leaves; you go AROUND the trunk. The collider runs the full
   * height of the tree so the Protector - who tramples anything shorter than
   * its stride - can never step over one.
   */
  function placeTree(rng, originX, originZ, bucket, B) {
    if (slabNow && biomeNow === 3) return;       // [streets] what stands in a street stands in line: see furnishStreet()
    const band = (B && B.treeH) || [TREE_H_MIN, TREE_H_MAX];
    const h = Math.max(range(rng, band[0], band[1]), MIN_TREE_H);
    // A BARE tree: trunk, no crown. Standing deadwood on a mountain, a
    // bleached snag on a beach, a pole in a city. Same trunk, same collider,
    // and the whole foliage half below is skipped.
    const bare = rng() < ((B && B.bareTrees) || 0);
    const trunkFrac = range(rng, 0.62, 0.75);
    // Keep the lowest leaf above the chase camera: with the canopy reaching
    // CANOPY_DROP * crownH below the trunk top, that solves to this floor.
    const trunkH = clamp(h * trunkFrac, minTrunkFor(h), h - MIN_CROWN_H);
    const crownH = h - trunkH;
    // Crown WIDTH follows crown HEIGHT. Rolling the two independently gave
    // short trees a full-width canopy, which reads as a parasol on a pole
    // rather than as a tree.
    const crownR = clamp(crownH * range(rng, 0.78, 1.18), CROWN_R_MIN, h * CROWN_R_PER_H);
    const trunkR = h * range(rng, TRUNK_R_PER_H_MIN, TRUNK_R_PER_H_MAX);
    // Cap the lean by displacement, not angle - see TREE_LEAN_XZ_MAX.
    const leanMax = Math.min(TREE_LEAN_MAX, Math.asin(Math.min(1, TREE_LEAN_XZ_MAX / trunkH)));
    const lean = range(rng, 0, leanMax);
    const leanDir = rng() * TAU;
    const leanXZ = Math.sin(lean) * trunkH;

    const colliderHalf = trunkR * TRUNK_COLLIDER_SPREAD + TRUNK_COLLIDER_PAD;
    const visualR = crownR * 1.3 + leanXZ;
    // Spacing is measured trunk-to-trunk, not canopy-to-canopy: canopies are
    // meant to knit together overhead, but two trunks must always leave a gap
    // a running hand (and, for as long as it fits, the Protector) can take.
    const spacing = Math.max(crownR * 0.72, spacingFor(colliderHalf));

    if (!findSpot(rng, originX, originZ, colliderHalf + 0.02, spacing, visualR)) return;
    const px = spotX;
    const pz = spotZ;
    addFoot(px, pz, spacing);
    pushCollider(bucket, px, pz, colliderHalf, colliderHalf, h);
    const low = planNow ? seams.tall(px, pz) : 1;      // [seams] a wood gets low before it ends

    // A city's dead poles are street lamps, still standing.
    if (biomeNow === 3 && bare) {
      const k = h / 5.4;
      props.put(items, 'lamp', px, W.groundY, pz, 1.45 * k, 1.45, 1.45 * k, rng() < 0.5 ? 0 : Math.PI / 2, 1);
      contact(px, pz, 0.7, 0.7, 0);
      props.put(items, 'pool', px, W.groundY + 0.05, pz, 5.5, 1, 5.5, 0, 5.5);
      return;
    }
    rng();                                    // used to choose the kind: trees.js does that now
    const yaw = rng() * TAU;
    const colour = tint(rng, 1.0, 0.16, 0.05);
    const foot = trunkR * 0.86;
    const tree = treeLook(biomeNow, h * low, trunkR * low, { x: px, y: W.groundY - 0.05, z: pz, yaw, foot, lean: lean * 0.35, leanDir, tint: colour });
    if (bare) {
      tree.snag = true;
      tree.H = h * range(rng, 0.75, 1.5);
      props.trees.put(items, tree);
      contact(px, pz, foot * 3.6, foot * 3.6, 0);
      return;
    }
    // Trees used to ask for these numbers. They are still drawn, so that every wood stays where it was.
    const draw = (n) => { for (let i = 0; i < n; i++) rng(); };
    draw(2);
    if (biomeNow < 2 && rng() < 0.35) draw(4);
    draw(2);
    props.trees.put(items, tree);
    if (biomeNow < 2) props.trees.young(items, tree, colliderHalf, (x, z, r) => contact(x, z, r, r, 0));
    contact(px, pz, foot * 4.8, foot * 4.8, 0);   // roots spread: the dark has to begin where they end
  }

  /**
   * ROCK. A squashed, yaw-turned, vertex-jittered icosahedron, seated in the
   * ground so a third of it is buried.
   *
   * COLLISION: capped at ROCK_H_MAX, which is tied to the actual jump apex, so
   * every boulder in the world can be hopped onto. The collider TOP is the
   * geometry's own measured top, so you stand on the stone and not in the air
   * above it; the sides are pulled in by ROCK_COLLIDER_SHRINK because the AABB
   * of a round thing sticks out past it at the corners, where the visible
   * surface has already fallen away.
   *
   * A happy consequence of the height cap: the Protector's stride
   * (monster STEP_OVER, which scales with its size) passes over boulders from
   * about tier 4 on. Early on you both have to go around them; later it walks
   * straight through the ones you still have to jump.
   */
  /**
   * Emits one stone, with its collider if it has one. Returns its top.
   *
   * `h` is the height you STAND at. A scanned boulder is not a box: it has a
   * plateau and then a few higher knobs, and the baker measured where the
   * plateau is. The stone is scaled so that plateau lands exactly on `h`.
   */
  function emitStone(rng, px, pz, radius, h, wantCollider, bucket, list, bury = 0.10) {
    if (biomeNow === 3 && wantCollider) {
      // No boulder ever lay in this street, but it is always being mended.
      const heap = (x, z, half, top) => {
        props.buildings.works(items, x, z, rng() < 0.5 ? Math.PI / 2 : 0, half, half, top, rng(), W.groundY);
        pushCollider(bucket, x, z, half, half, top);
        footing(x, z, half, half, 0);
        return top;
      };
      // What is too high for one hop has a low one beside it. No room for that: then it is low itself.
      const half = radius * ROCK_COLLIDER_SHRINK, step = range(rng, 0.8, 1.0), low = Math.max(0.6, Math.min(0.95, h - 1.1)), d = half + STACK_GAP + step;
      if (h < HOP_CEIL) return heap(px, pz, half, h);
      for (let i = 0, dir = (rng() * 4) | 0; i < 4; i++, dir = (dir + 1) % 4) {
        const x = px + (dir === 0 ? d : dir === 1 ? -d : 0), z = pz + (dir === 2 ? d : dir === 3 ? -d : 0), room = spacingFor(step);
        if (!spotIsFree(x, z, step + 0.05, room) || wetNear(x, z, step) || inFallsVoid(x, z, step)) continue;
        addFoot(x, z, room);
        heap(x, z, step, low);
        return heap(px, pz, half, h);
      }
      return heap(px, pz, half, range(rng, 0.6, 0.95));
    }
    const key = oneOf(rng, list || SMALL_ROCKS[biomeNow]);
    const R = props.info[key];
    const aspect = range(rng, 0.70, 1.0);
    const yaw = rng() * TAU;
    const H = h / Math.max(0.3, R.top - bury);
    props.put(items, key, px, W.groundY - bury * H, pz, radius, H, radius * aspect, yaw, radius,
      { tint: tint(rng, ROCK_TONE[biomeNow], 0.13, 0.03) });
    if (radius > 0.45) contact(px, pz, radius * 1.32, radius * aspect * 1.32, yaw);

    if (!wantCollider) return h;
    // The collider is the outline of the stone that is really there, drawn in a
    // little because a box round a round thing sticks out at the corners.
    const f = props.footprint(key, radius, radius * aspect, yaw, _foot4);
    pushCollider(bucket, px + f[0], pz + f[1], f[2] * ROCK_COLLIDER_SHRINK, f[3] * ROCK_COLLIDER_SHRINK, h);
    return h;
  }

  /** Ferns that have taken root on top of a stone. */
  function addHummock(rng, px, pz, radius, top) {
    const n = 2 + (rng() < 0.5 ? 1 : 0);
    for (let b = 0; b < n; b++) {
      const a = rng() * TAU;
      const d = radius * range(rng, 0.0, 0.42);
      const k = range(rng, 0.7, 1.05);
      props.put(items, oneOf(rng, FERNS), px + Math.cos(a) * d, W.groundY + top - 0.05, pz + Math.sin(a) * d, k, k, k, rng() * TAU, 0.6,
        { tint: tint(rng, 1.0, 0.15, 0.08) });
    }
  }
  const FERNS = ['fern_a', 'fern_b', 'fern_c', 'fern_d'];

  /**
   * THE CITY'S SLABS. The same job as a rock you can hop onto, done by the
   * things a street really has: an abandoned car under its cover, a concrete
   * barrier, a cast block. Returns the top, or 0 if it did not fit.
   * `broad`: it has to be one you can stand on: a barrier is too narrow for that, and most are low
   * enough to be up on in one careless hop.
   */
  function placeStreetSlab(rng, originX, originZ, bucket, broad = false) {
    let roll = rng();
    if (broad) roll = roll < 0.25 ? 0.7 : 0.9;
    const across = rng() < 0.5;
    let key = 'car';
    let k = range(rng, 0.96, 1.06);
    let hx;
    let hz;
    let top;
    if (roll < 0.42) { hx = 0.80 * k; hz = 1.95 * k; top = 1.30 * k; } else if (roll < 0.66) {
      key = rng() < 0.5 ? 'barrier1' : 'barrier2';
      k = range(rng, 1.15, 1.30);
      const S = props.info[key].size;
      hx = S[0] * 0.48 * k; hz = S[2] * 0.42 * k; top = S[1] * 0.98 * k;
    } else if (roll < 0.84) {
      // A packing crate somebody left in the road.
      key = 'crate';
      k = range(rng, broad ? 1.65 : 1.45, 1.80);
      const S = props.info[key].size;
      hx = S[0] * 0.49 * k; hz = S[2] * 0.49 * k; top = S[1] * k;
    } else {
      key = 'block'; k = 1; hx = range(rng, 0.9, broad ? 1.2 : 1.5); hz = hx * range(rng, broad ? 0.8 : 0.7, 1.0); top = range(rng, 0.6, broad ? 0.95 : 1.3);
    }
    if (across) { const t = hx; hx = hz; hz = t; }
    const reach = Math.max(hx, hz);
    if (!findSpot(rng, originX, originZ, reach + 0.05, Math.max(reach, spacingFor(Math.min(hx, hz)) * 0.8 + reach * 0.4), reach)) return 0;
    const px = spotX;
    const pz = spotZ;
    addFoot(px, pz, Math.max(reach, spacingFor(Math.min(hx, hz)) * 0.8 + reach * 0.4));
    pushCollider(bucket, px, pz, hx, hz, top);
    const yaw = (across ? Math.PI / 2 : 0) + (rng() < 0.5 ? Math.PI : 0) + range(rng, -0.05, 0.05);
    if (key === 'block') {
      props.buildings.works(items, px, pz, across ? Math.PI / 2 : 0, hx, hz, top, rng(), W.groundY);
    } else {
      props.put(items, key, px, W.groundY, pz, k, k, k, yaw, reach, { tint: tint(rng, 1.05, 0.12, 0.05) });
    }
    footing(px, pz, across ? hz : hx, across ? hx : hz, yaw, key === 'car' ? 0.65 : 0.45);
    return top;
  }

  /**
   * ROCK. Three jobs, and the size tells you which.
   *
   * COBBLE gets NO collider. Every height under the player's 0.35m STEP_HEIGHT
   * would make tryStepUp set wy = top with no interpolation - up to 32cm in one
   * 8.3ms frame while the camera lags at followLerp 6.5. That is the same
   * bob-up-and-over placeBush's docstring already refuses to ship.
   *
   * SLAB is the platform: 0.55 to 1.40, landable from flat ground with 12.5cm
   * of margin under the 1.525m hop ceiling.
   *
   * BLOCK is the climb: 1.75 to 2.30, so it can NEVER be hopped from the ground
   * (22.5cm of margin the other way), only from a slab. It is deliberately WIDE
   * - the width buys a forgiving landing window, not the possibility of the
   * jump, which a narrow pillar has too.
   *
   * A slab may emit a block partner outright (see below). Emergent adjacency
   * cannot do this job: two rocks that merely land near each other have
   * uncorrelated heights, so the step between them is as likely to be 5cm - a
   * step-up teleport - as 80cm. A readable staircase has to be built.
   *
   * The collider TOP is the geometry's own measured top, so you stand on the
   * stone and not in the air above it; the sides are pulled in by
   * ROCK_COLLIDER_SHRINK because the AABB of a round thing sticks out past it
   * at the corners, where the visible surface has already fallen away.
   */
  function placeRock(rng, originX, originZ, bucket, B) {
    // Pick the job first, then the size inside that job's band. The shares are
    // the biome's: a mountain is outcrop and scree, a beach is shingle, and the
    // same three rock classes cover both by weighting them differently.
    const shares = (B && B.rockShares) || rockShares;
    const shareTotal = (B && B.rockTotal) || rockShareTotal;
    let roll = rng() * shareTotal;
    let job = 'cobble';
    for (let i = 0; i < shares.length; i++) {
      if (roll < shares[i][1]) { job = shares[i][0]; break; }
      roll -= shares[i][1];
    }
    const band = ROCK[job];
    const radius = bandRoll(rng, band.r, ROCK_SPREAD);
    const h = bandRoll(rng, band.h, ROCK_SPREAD);
    const solid = job !== 'cobble';
    if (biomeNow === 3 && job === 'slab') { placeStreetSlab(rng, originX, originZ, bucket); return; }
    // Now and then a forest slab is the stump of something enormous.
    if (biomeNow === 0 && job === 'slab' && rng() < 0.14) {
      const k = range(rng, 1.35, 1.75);
      const half = 0.56 * k;
      if (!findSpot(rng, originX, originZ, half + 0.3, spacingFor(half), 0.8 * k)) return;
      addFoot(spotX, spotZ, spacingFor(half));
      pushCollider(bucket, spotX, spotZ, half, half, 0.50 * k);
      props.put(items, 'stump', spotX, W.groundY - 0.03, spotZ, k, k, k, rng() * TAU, k, { tint: tint(rng, 1.05, 0.12, 0.04) });
      contact(spotX, spotZ, k, k, 0);
      return;
    }

    // SPACING BUG, fixed here. This passed `radius` as the spacing argument,
    // so two rocks only had to clear centre-to-centre >= rA + rB + OBSTACLE_GAP
    // while their colliders reach 0.82*r each way. Measured over 80 sites at
    // level 7: 7.8% of rock-rock pairs left a diagonal corridor under the 1.20m
    // PASS_GAP this file promises, and 4.5% under the player's own 0.90m width.
    // Those are pinches you cannot walk through, not platforms.
    const half = radius * ROCK_COLLIDER_SHRINK;
    const spacing = solid ? Math.max(radius, spacingFor(half)) : radius;
    if (!findSpot(rng, originX, originZ, radius, spacing, radius)) return;
    const px = spotX;
    const pz = spotZ;
    addFoot(px, pz, spacing);

    const top = emitStone(rng, px, pz, radius, h, solid, bucket, solid ? (job === 'slab' ? FLAT_ROCKS : TALL_ROCKS)[biomeNow] : null);
    if (job === 'slab' && biomeNow === 0 && rng() < HUMMOCK_SHARE) addHummock(rng, px, pz, radius, top);

    // --- the deliberate climb: a slab, then a block one hop above it.
    if (job !== 'slab' || rng() >= STACK_SHARE) return;
    // The rise is clamped at BOTH ends and neither bound is cosmetic. The raw
    // bands allow a rise of exactly 0.35 - precisely STEP_HEIGHT, which would
    // teleport the player up 35cm with no jump and no input, the cobble bug
    // relocated to head height - and up to 1.75, which is above the 1.525
    // ceiling and therefore not climbable at all.
    const blockTop = clamp(
      range(rng, top + 0.55, top + 1.35),
      ROCK.block.h[0],
      ROCK.block.h[1],
    );
    if (blockTop < top + 0.55 || blockTop > top + STACK_RISE_MAX) return;
    const blockR = bandRoll(rng, ROCK.block.r, ROCK_SPREAD);
    const blockHalf = blockR * ROCK_COLLIDER_SHRINK;
    const blockSpacing = Math.max(blockR, spacingFor(blockHalf));
    // Cardinal offsets only: an angled offset makes the realised axis-aligned
    // face gap land anywhere in 0.55-2.30 against a designed 0.90-1.60, and
    // only about half fall in band. On an axis the gap is exactly what we set.
    const dir = (rng() * 4) | 0;
    const d = half + STACK_GAP + blockHalf;
    const bx = px + (dir === 0 ? d : dir === 1 ? -d : 0);
    const bz = pz + (dir === 2 ? d : dir === 3 ? -d : 0);
    // Back through findSpot, NOT emitted blind: 11.3% of blind partners left
    // their own chunk by up to 0.97m, and queryAABB never visits a neighbouring
    // chunk's bucket, so that is stone the player would walk straight through.
    if (!spotIsFree(bx, bz, blockR, blockSpacing)) return;
    addFoot(bx, bz, blockSpacing);
    emitStone(rng, bx, bz, blockR, blockTop, true, bucket, FLAT_ROCKS[biomeNow]);
  }

  /**
   * BUSH. Two or three small foliage blobs sunk into the ground.
   *
   * COLLISION: NONE, deliberately. A bush is knee-to-waist high, so any
   * collider it could carry would be under the player's 0.35m step height -
   * meaning the hand would climb onto every shrub it touched and bob back down
   * off the far side, which looks broken - or above it, meaning a shrub could
   * stop a player fleeing at 7.2 m/s dead in front of the Protector. Neither is
   * a trade worth making for clutter whose entire job is to break up
   * sightlines. So you run straight through the leaves, the Protector does too,
   * and bushes cost the 120Hz collision path exactly nothing: they never enter
   * a collider bucket at all. They still take a spacing footprint, so they
   * cannot grow out of the middle of a boulder.
   */
  /**
   * A FALLEN TREE. A trunk on its side, and the one prop in the world whose
   * collider is not a single box.
   *
   * An axis-aligned box around a 9m log lying at 20 degrees is 8.9m by 3.5m -
   * two and a half metres of invisible wall on either side of something 0.9m
   * thick. So the log is bucketed in THREE segments along its own length, each
   * with its own tight AABB: the same hop, without the moat.
   */
  function placeFallen(rng, originX, originZ, bucket, B) {
    const len = range(rng, FALLEN.len[0], FALLEN.len[1]);
    const r = range(rng, FALLEN.radius[0], FALLEN.radius[1]);
    // Near-axis-aligned, with a little jitter: a free yaw would put the segment
    // boxes back on the diagonal this exists to avoid.
    const yaw = (rng() < 0.5 ? 0 : Math.PI / 2) + range(rng, -0.30, 0.30);
    const ax = Math.cos(yaw);
    const az = Math.sin(yaw);
    const half = len * 0.5;
    // Same reasoning as the dune: a 9m log inset by its own half-length would
    // be looking for a spot in a 14m box, and mostly not finding one. It may
    // overhang a chunk edge; it is thin, and what it must not do is overlap
    // something else, which is what the spacing is for.
    if (!findSpot(rng, originX, originZ, 0.6, spacingFor(r * 2), half)) return;
    const px = spotX;
    const pz = spotZ;
    addFoot(px, pz, Math.max(r * 2, 1.2));

    const SEGS = 3;
    const segHalf = half / SEGS;
    for (let i = 0; i < SEGS; i++) {
      const t = -half + segHalf * (2 * i + 1);
      const hx = Math.abs(ax) * segHalf + Math.abs(az) * r;
      const hz = Math.abs(az) * segHalf + Math.abs(ax) * r;
      pushCollider(bucket, px + ax * t, pz + az * t, hx, hz, r * 2);
    }

    // The scans lie along x already. The thin one is a clean pole, the stout one
    // has its stubs of branches; pick by how fat this log is.
    const key = r < 0.30 ? 'log2' : 'log1';
    const S = props.info[key].size;
    const fat = (r * 2) / ((S[1] + S[2]) / 2) * (key === 'log1' ? 1.06 : 1);
    // They lie flat now, which takes off their height; stouter, they come up to where you stand on them.
    props.put(items, key, px, W.groundY + r * 1.38, pz, len / S[0], fat * 1.5, fat * 1.3, -yaw + (rng() < 0.5 ? Math.PI : 0), half,
      { tint: tint(rng, biomeNow === 2 ? 1.45 : 1.05, 0.14, 0.04) });
    contact(px, pz, half * 1.04, r * 2.1, -yaw);
  }

  /**
   * A DUNE. A low sand ridge: two to four flattened blobs strung along one
   * axis, under one collider, with its top held under the hop ceiling so it is
   * always something you clear rather than something you walk around.
   *
   * It is built from ROCK blobs into the STONE buffer rather than the foliage
   * one, so the beach's stone tint carries it - a dune is sand, not a shrub.
   */
  let dunesNow = [];
  function placeDune(rng, originX, originZ, bucket, B) {
    const hx = range(rng, DUNE.halfX[0], DUNE.halfX[1]);
    const top = range(rng, DUNE.top[0], DUNE.top[1]);
    const yaw = rng() * TAU;
    const ax = Math.cos(yaw);
    const az = Math.sin(yaw);
    const hz = hx * range(rng, 0.42, 0.66);
    const reach = Math.max(hx, hz);
    // A SMALL inset and a SMALL spacing, both deliberate.
    //
    // findSpot insets the placement box by its `inset` on every side, so a 15m
    // dune asking for its own half-length left a 17m box inside a 32m chunk and
    // almost every dune was rejected before it was drawn - which is why the
    // first beach had no dunes on it at all. A dune may overhang a chunk edge
    // exactly as a tree canopy does; only the collider has to be inside, and it
    // is, because pushCollider clamps nothing and the chunk owns it either way.
    //
    // The spacing is the ridge's WIDTH, not its length, so dunes lie alongside
    // each other and run together into a field. A dune field is continuous;
    // spacing them like boulders gives you nine separate molehills.
    if (!findSpot(rng, originX, originZ, 0.6, Math.max(hz, 1.6), reach)) return;
    const px = spotX;
    const pz = spotZ;
    addFoot(px, pz, hz * 0.85);
    // No collider. A box round a turned ridge stops you on bare sand well short
    // of anything you can see, and then holds you up in the air above it. A dune
    // is ground: sampleGroundY() answers with the same curve that is drawn, and
    // the hand, the Protector and the sweets all go up and over it.
    const sx = hx * 1.34;
    const sy = top * 1.05 + 0.03;
    const sz = hz * 1.62;
    dunesNow.push({ x: px, z: pz, ax, az, sx, sy, sz, r: Math.max(sx, sz) });
    props.put(items, 'dune', px, W.groundY - 0.03, pz, sx, sy, sz, -yaw, hx * 1.4);
    // Marram on the crest, where it would hold.
    const tufts = 1 + pick(rng, 3);
    for (let i = 0; i < tufts; i++) {
      const t = range(rng, -0.5, 0.5);
      const k = range(rng, 0.7, 1.15);
      props.put(items, oneOf(rng, DRY), px + ax * hx * t, W.groundY + top * (1 - Math.abs(t)) * 0.86, pz + az * hx * t, k, k * 0.8, k, rng() * TAU, 0.6,
        { tint: [1.35, 1.12, 0.72] });
    }
  }
  const DRY = ['bush_a', 'bush_b', 'bush_c'];

  /**
   * ONE BLOCK OF THE CITY per chunk (world/buildingBlocks.js says what stands on it), with
   * an avenue nineteen metres wide on either side of it and an alley at the end. The
   * avenues run the way you run, so there is always a street ahead.
   *
   * The Protector has no pathfinding beyond an obstacle slowdown, so blocks keep
   * their distance and the gaps between two houses of one block are no gaps at all.
   * A lot where a car is parked stays empty.
   */
  const lots = [];
  function placeBlock(cx, cz, originX, originZ, bucket) {
    const H = props.buildings;
    const rng = mulberry32(hashChunk(cx, cz) ^ 0x5bd1e995);
    const mid = originX + CS / 2;
    const stand = (p, x, zc, yaw) => {
      const turned = Math.abs(Math.sin(yaw)) > 0.5;
      const hx = (turned ? p.d : p.w) / 2;
      const hz = (turned ? p.w : p.d) / 2;
      H.put(items, x, zc, yaw, p, W.groundY + H.kerb);
      // No sweets on a stoop: it ends at a closed door, and he is behind you.
      for (const c of H.colliders(p, x, zc, yaw)) { pushCollider(bucket, c.x, c.z, c.hx, c.hz, c.top + H.kerb); bucket[bucket.length - 1].home = true; }
      lots.push([x - hx, x + hx, zc - hz, zc + hz]);
      // Its steps and bays as well, or a crate would stand half inside them.
      for (const c of H.colliders(p, x, zc, yaw)) lots.push([c.x - c.hx, c.x + c.hx, c.z - c.hz, c.z + c.hz]);
      footing(x, zc, hx, hz, 0, 1.1, H.paved ? H.kerb : 0);
      leftOut(rng, p, x, zc, yaw);
    };
    const seed = Math.floor(rng() * 1e9);
    const many = {};
    // From the end nearest the camera to the far one, leaving out what cannot be built on.
    // (Where the town begins or ends the sidewalk can be shorter than the block, and then so is the row.)
    const end = originZ + (slabNow ? Math.max(4, slabNow.far + 1) : 4);
    for (let z = originZ + (slabNow ? Math.min(CS - 4, slabNow.near - 1) : CS - 4), n = 0; z > end + 5; n++) {
      while (z > end + 5 && !buildable(mid - 6.6, mid + 6.6, z - 1, z)) z -= 1;
      let to = z;
      while (to > end && buildable(mid - 6.6, mid + 6.6, to - 1, to)) to -= 1;
      to = Math.max(to, end);
      const near = z;
      if (z - to >= 5.4) {
        for (const b of H.block(seed + n, { cx, cz, length: z - to, many, free: (x0, x1, a, b) => buildable(mid + x0, mid + x1, near - b, near - a) })) stand(b.p, mid + b.x, near - b.z, b.yaw);
        if (slabNow && many.alley) slabNow.alley = near - many.alley - originZ;
        many.alley = 0;
      }
      z = to - 0.5;
    }
  }

  /** May a house cover this ground? Not a car, its way out, a shore, the falls or your start. */
  function buildable(x0, x1, z0, z1) {
    const nx = Math.max(1, Math.ceil((x1 - x0) / 1.4));
    const nz = Math.max(1, Math.ceil((z1 - z0) / 1.4));
    for (let i = 0; i <= nx; i++) {
      for (let j = 0; j <= nz; j++) {
        const px = x0 + ((x1 - x0) * i) / nx;
        const pz = z0 + ((z1 - z0) * j) / nz;
        if (carKeep(px, pz, 0.7) || wetNear(px, pz, 1) || inFallsVoid(px, pz, 2) || nearSpawn(px, pz, W.spawnClearRadius + 2)) return false;
        if (planNow && roomFor(3, 'pylon', px, pz, 0) <= 0) return false;      // [seams] past the promenade, and short of the park
      }
    }
    return true;
  }

  /** What stands and lies in front of a house, clear of its steps and its door. None of it can stop you. */
  function leftOut(rng, p, px, pz, yaw) {
    const H = props.buildings;
    const junk = pick(rng, 3);
    for (let i = 0; i < junk; i++) {
      const what = pick(rng, 6);
      const end = (i ? -1 : 1) * (p.w / 2 - range(rng, 0.5, 1.1));
      const t = { tint: tint(rng, 1.02, 0.12, 0.03) };
      const put = (name, along, out, k, turn, r) => {
        const g = H.place(p, px, pz, yaw, along, p.d / 2 + p.front + out, _spot);
        // [streets] On the sidewalk, or not at all: nothing leans half over the kerb, and nothing lies in an alley's mouth.
        if (H.paved && name === 'hydrant') return;      // that stands at the kerb: see furnishStreet()
        if (H.paved && (streets.insideAt(g.x, g.z) < 0.45 || (slabNow.alley > 0 && Math.abs(g.z - Math.floor(pz / CS) * CS - slabNow.alley) < ALLEY + 0.4))) return;
        props.put(items, name, g.x, W.groundY - 0.01 + (H.paved ? H.kerb : 0), g.z, k, k, k, turn, r, t);
      };
      if (what === 0) put('tyre', end, 0.5, 1.1, rng() * TAU, 0.6);
      else if (what === 1) put('bench', end, 0.5, 1.05, yaw, 0.8);
      else if (what === 2) put('hydrant', end, 1.1, 1.0, rng() * TAU, 0.5);
      else if (what === 3) {
        // Rubbish never comes one bag at a time.
        for (let n = 0; n < 3; n++) put(n === 2 ? 'carton' : 'trash', end + (n - 1) * 0.55, range(rng, 0.40, 0.72), range(rng, 0.9, 1.25), rng() * TAU, 0.6);
      } else if (what === 4) put('bin1', end, 0.52, 1.05, rng() * TAU, 0.6);
      else put(oneOf(rng, DRY), end, 0.4, 0.8, rng() * TAU, 0.6);
    }
  }
  const _spot = {};

  /** Inside a house, or within r of its wall? */
  function inLot(px, pz, r) {
    for (let i = 0; i < lots.length; i++) {
      const l = lots[i];
      if (px > l[0] - r && px < l[1] + r && pz > l[2] - r && pz < l[3] + r) return true;
    }
    return false;
  }

  function placeBush(rng, originX, originZ, B) {
    // Marram on a dune is not a forest shrub: the biome scales the whole plant
    // rather than getting a species of its own.
    const bs = (B && B.bushScale) || 1;
    const radius = range(rng, BUSH_R_MIN, BUSH_R_MAX) * bs;
    // Wider than it is tall, always. A bush as tall as it is wide is a shrub
    // sculpture; undergrowth spreads.
    const h = clamp(range(rng, radius * 0.5, radius * 0.92), BUSH_H_MIN, BUSH_H_MAX);
    // Soft clutter nestles: half spacing, so bushes gather under canopies and
    // against boulders the way undergrowth actually does.
    if (!findSpot(rng, originX, originZ, 0.2, radius * 0.5, radius)) return;
    const px = spotX;
    const pz = spotZ;
    addFoot(px, pz, radius * 0.5);

    const key = biomeNow === 2 ? oneOf(rng, DRY) : biomeNow === 1 && rng() < 0.5 ? oneOf(rng, DRY) : oneOf(rng, SHRUBS);
    const S = props.info[key].size;
    // Fit the scan to the height and spread this bush was rolled at.
    const ky = (h * 1.15) / S[1];
    const kx = (radius * 2.1) / Math.max(S[0], S[2]);
    const tone = biomeNow === 3 ? [1.05, 0.95, 0.62] : biomeNow === 2 ? [1.45, 1.22, 0.80] : tint(rng, 0.95, 0.18, 0.10);
    props.put(items, key, px, W.groundY - 0.04, pz, kx, (ky + kx) * 0.5, kx, rng() * TAU, radius, { tint: tone });
    contact(px, pz, radius * 1.05, radius * 1.05, 0);
    // Ferns round the skirts of it.
    const skirt = biomeNow === 0 ? 2 + pick(rng, 3) : 0;
    for (let b = 0; b < skirt; b++) {
      const a = rng() * TAU;
      const d = radius * range(rng, 0.7, 1.25);
      const k = range(rng, 0.8, 1.35);
      props.put(items, oneOf(rng, FERNS), px + Math.cos(a) * d, W.groundY - 0.02, pz + Math.sin(a) * d, k, k, k, rng() * TAU, 0.6,
        { tint: tint(rng, 1.0, 0.16, 0.09) });
    }
  }
  const SHRUBS = ['shrub_a', 'shrub_b', 'shrub_c', 'shrub_d'];

  /**
   * Which biome's rules this chunk is built by.
   *
   * A WEIGHTED COIN, not a threshold. Inside a blend the mix says "0.3 of the
   * mountain"; there is no such thing as 0.3 of a pylon, so the chunk commits
   * to one - but it commits with probability w, so a boundary row comes out a
   * MIX of chunks rather than a line ruled across the world. The draw is the
   * chunk's own deterministic rng, so a chunk rebuilt at a higher threat level
   * lands on the same biome it had before.
   *
   * Evaluated at the chunk CENTRE because buildChunk rolls the species before
   * it draws the position - a prop does not know where it is when it is chosen.
   */
  function chunkBiome(cx, cz, rng) {
    const m = biomeMix(cx * CS + CS * 0.5, cz * CS + CS * 0.5, _bscratch);
    return rng() < m.w ? m.b : m.a;
  }

  function buildChunk(cx, cz, level) {
    let rng = mulberry32(hashChunk(cx, cz));
    let bi = chunkBiome(cx, cz, rng);
    const count = obstacleCountFor(level, rng);
    const originX = cx * CS;
    const originZ = cz * CS;

    const bucket = [];
    dunesNow = [];
    footCount = 0;
    items = [];
    biomeNow = bi;
    bucketNow = bucket;

    // [seams] On the road a block that lies on a border is filled once for each place that has
    // a part of it, and keeps to that part. What stands on the border itself goes in first.
    // Every filling has dice of its own, so that one more bush in the wood moves no house.
    planNow = seams.plan(cx, cz);
    if (planNow) {
      bi = planNow[0].place;
      seams.furnish(cx, cz, mulberry32(hashChunk(cx, cz) ^ 0x5ea3));
    }
    // Houses come first: they take the room they need, and the rest finds its place between them.
    lots.length = 0;
    const town = planNow ? (planNow.find((p) => p.place === 3) || { share: 0 }).share : bi === 3 ? 1 : 0;
    // [streets] And before the houses the sidewalk they stand on.
    slabNow = town > 0 ? streets.lay(cx, cz, ctx.state.env) : (streets.drop(cx, cz), null);
    props.buildings.paved = !!slabNow;
    if (slabNow) placeBlock(cx, cz, originX, originZ, bucket);      // where the town frays out and no sidewalk fits, no house does
    const onIt = items.length; const boxesOnIt = bucket.length;
    if (slabNow) furnishStreet(slabNow, originX, originZ, bucket);
    for (let q = 0; q < (planNow ? planNow.length : 1); q++) {
      if (planNow && planNow.length > 1) rng = mulberry32(hashChunk(cx, cz) ^ (0x1f3d * (planNow[q].place + 1)));
      biomeNow = planNow ? planNow[q].place : bi;
      const B = BUNDLES[biomeNow];
      const many = planNow ? Math.max(1, Math.round(count * planNow[q].share)) : count;
      for (let i = 0; i < many; i++) {
        const roll = rng() * B.total;
        const c = B.cum;
        kindNow = roll < c[0] ? 'tree' : roll < c[1] ? 'rock' : roll < c[2] ? 'bush' : roll < c[3] ? 'fallen' : roll < c[4] ? 'dune' : 'pylon';
        if (roll < c[0]) placeTree(rng, originX, originZ, bucket, B);
        else if (roll < c[1]) placeRock(rng, originX, originZ, bucket, B);
        else if (roll < c[2]) placeBush(rng, originX, originZ, B);
        else if (roll < c[3]) placeFallen(rng, originX, originZ, bucket, B);
        else if (roll < c[4]) placeDune(rng, originX, originZ, bucket, B);
        // (The city's share of houses is not rolled: placeBlock() has built them already.)
      }
    }
    biomeNow = bi;
    const B = BUNDLES[bi];
    // Houses leave less room for what fell down, and some missions are about standing on it: four
    // things to climb on in every stretch of street, and two of them no higher than your waist. Not
    // more, and none of them large: they are in the way of whoever runs, too.
    if (town > 0) {
      biomeNow = 3; kindNow = 'rock';
      const spare = mulberry32(hashChunk(cx, cz) ^ 0x2f6b1c3d);
      // Counted again after each, and only what stands in this chunk: a crate can turn out too small, and a house leans over its neighbour's line.
      const low = (most) => bucket.filter((c) => { const x = (c.min.x + c.max.x) / 2 - originX, z = (c.min.z + c.max.z) / 2 - originZ; return x >= 0 && x < CS && z >= 0 && z < CS && c.max.y >= PERCH_TOP_MIN && c.max.y <= most && c.max.x - c.min.x >= PERCH_HALF_MIN * 2 && c.max.z - c.min.z >= PERCH_HALF_MIN * 2; }).length;
      // Between cars, houses and their way out it can take a few tries to find room for one.
      for (let tries = 0; tries < 90 && (low(PERCH_TOP_MAX) < 4 * town || low(1) < 2 * town); tries++) placeStreetSlab(spare, originX, originZ, bucket, true);
      biomeNow = bi;
    }

    // What lies about on the ground and grows out of it - stones you can kick,
    // twigs, ferns, flowers - is litter.js's, by the square metre and not by the
    // chunk. Here is only what the tide brings in: half buried, bleached, and big
    // enough to be seen from far off.
    const washed = biomeNow === 2 ? Math.round(SCATTER_PER_CHUNK * B.scatterMul * (1 - B.pebbleShare) * 0.06 + rng()) : 0;
    for (let i = 0; i < washed; i++) {
      const px = originX + rng() * CS;
      const pz = originZ + rng() * CS;
      const what = pick(rng, 3);
      if (planNow && (placeAt(px, pz) !== 2 || riseAt(px, pz) > 0)) continue;
      if (nearSpawn(px, pz, W.spawnClearRadius) || anyWater(px, pz) > 0 || inFallsVoid(px, pz, 0.8) || carKeep(px, pz, 0.2, false)) continue;
      if (what === 0) props.put(items, 'buoy', px, W.groundY - 0.40, pz, 1, 1, 1, rng() * TAU, 0.6, { lean: range(rng, -0.5, 0.5), leanDir: rng() * TAU });
      else if (what === 1) props.put(items, 'crate', px, W.groundY - 0.24, pz, 1.1, 1.1, 1.1, rng() * TAU, 0.8, { lean: 0.22, leanDir: rng() * TAU, tint: [1.25, 1.2, 1.1] });
      else props.put(items, 'roots', px, W.groundY - 0.22, pz, 0.42, 0.42, 0.42, rng() * TAU, 0.9, { tint: [1.7, 1.6, 1.45] });
    }

    if (slabNow) {
      // Everything since then was put down at the height of the road. Whoever stands on the sidewalk comes up onto it.
      for (let i = onIt; i < items.length; i++) { const it = items[i]; const y = streets.heightAt(it.x, it.z); if (y > 0) lift(it, y); }
      for (let i = boxesOnIt; i < bucket.length; i++) { const c = bucket[i]; c.on = streets.heightAt((c.min.x + c.max.x) / 2, (c.min.z + c.max.z) / 2); c.max.y += c.on; }
      streets.finish(slabNow);
      slabNow = null;
    }

    const chunk = {
      cx,
      cz,
      id: `${cx},${cz}`,
      items,
      colliders: bucket,
      dunes: dunesNow,
      builtLevel: level,
      biome: bi,
    };
    chunks.set(chunkKey(cx, cz), chunk);
    collidersDirty = true;
    propsDirty = true;
    return chunk;
  }

  /** An item, whatever it is made of, that much higher. */
  function lift(it, y) {
    if (it.m) it.m[13] += y;
    else if (it.tree) it.tree[1] += y;
    else if (it.at) { for (let j = 13; j < it.at.length; j += 16) it.at[j] += y; it.top += y; if (it.walls) it.walls += y; }
  }

  /** [streets] What stands along the kerb, in line and evenly: lamps first. Nothing of it stands in anybody's way out. */
  function furnishStreet(s, originX, originZ, bucket) {
    // All of it is thin. With a wider foot each would keep what you climb on four metres off, out in the road.
    const POST = 0.45;
    const free = (x, z, r, room = 1.85) => {
      const q = z - originZ;
      if (q < s.far + ROUND + 0.3 || q > s.near - ROUND - 0.3 || (s.alley > 0 && Math.abs(q - s.alley) < ALLEY + 0.7 + r)) return false;
      // Between it and the steps of a house the Protector has room, or at least you do, or it stands somewhere else.
      return !inLot(x, z, r + room) && !nearSpawn(x, z, W.spawnClearRadius + r) && !overlapsPlaced(x, z, 0.8);
    };
    for (const side of [-1, 1]) {
      const x = originX + CS / 2 + side * (SIDE - 0.50);
      for (const q of LAMPS) {
        const away = [0, 1.1, -1.1, 2.2, -2.2, 3.1, -3.1];
        const off = away.find((o) => free(x, originZ + q + o, 0.2)) ?? away.find((o) => free(x, originZ + q + o, 0.2, 0.95));
        if (off === undefined) continue;
        const z = originZ + q + off;
        addFoot(x, z, POST);
        pushCollider(bucket, x, z, 0.19, 0.19, 5.2);
        props.put(items, 'lamp', x, W.groundY, z, 1.45, 1.45, 1.45, Math.PI / 2, 1);
        contact(x, z, 0.55, 0.55, 0);
        props.put(items, 'pool', x, W.groundY + 0.05, z, 5.5, 1, 5.5, 0, 5.5);
      }
    }
    // Few of them, all in the line of the lamps: whoever keeps to the houses or to the road meets none.
    const rng = mulberry32(hashChunk(s.cx, s.cz) ^ 0x3c91b7), H = props.buildings;
    const first = rng() < 0.5 ? -1 : 1;
    for (const side of [first, -first]) {
      const wall = -side * Math.PI / 2;         // the way its front looks: to the houses
      const which = rng() < 0.5 ? 0 : 1, leafy = rng() < 0.5, shade = rng(), what = rng(), die = rng(), q0 = 9.5 + rng() * 14, turn = rng() * TAU;
      if (leafy) {
        const x = originX + CS / 2 + side * (SIDE - KERBSIDE), z = originZ + TREES[which];
        if (free(x, z, 0.15, 1.25)) {
          s.trees |= 1 << ((side > 0 ? 2 : 0) + which);
          addFoot(x, z, POST);
          pushCollider(bucket, x, z, 0.13, 0.13, 5);
          H.thing(items, 'trunk', x, z, 0, die, W.groundY);
          // Its leaves: three shrubs such as grow by the road, up where nobody runs into them.
          const green = [0.80 + 0.18 * shade, 0.92, 0.62 + 0.16 * shade];
          for (let i = 0; i < 3; i++) {
            const a = turn + (i * TAU) / 3, k = 1.75 + 0.25 * ((i * 0.37 + die) % 1);
            props.put(items, SHRUBS[(i + Math.floor(die * 4)) % 4], x + Math.cos(a) * 0.42, W.groundY + 3.15 + i * 0.35, z + Math.sin(a) * 0.42, k, k * 1.05, k, a * 1.7, 1.7, { tint: green, slim: 0.6 });
          }
          contact(x, z, 0.5, 0.5, 0);
        }
      }
      const name = what < 0.20 ? 'hydrant' : what < 0.38 ? 'letter' : what < 0.56 ? 'papers' : what < 0.80 ? 'cycle' : '';
      if (!name) continue;
      const x = originX + CS / 2 + side * (SIDE - 0.55);
      const off = [0, 1.5, -1.5, 3, -3].find((o) => free(x, originZ + q0 + o, name === 'cycle' ? 0.8 : 0.3));
      if (off === undefined) continue;
      const z = originZ + q0 + off;
      addFoot(x, z, POST);
      if (name === 'hydrant') {
        pushCollider(bucket, x, z, 0.17, 0.17, 0.82);
        props.put(items, 'hydrant', x, W.groundY - 0.01, z, 1.05, 1.05, 1.05, wall + Math.PI, 0.5);
        contact(x, z, 0.34, 0.34, 0);
      } else {
        const K = H.thing(items, name, x, z, wall, die, W.groundY);
        pushCollider(bucket, x, z, K.d / 2, K.w / 2, K.h);
        contact(x, z, K.d * 0.85, K.w * 0.68, 0);
      }
      bucket[bucket.length - 1].kerb = true;     // nothing to climb, and no place for a sweet
    }
  }

  /** Drops a chunk's things and its colliders. */
  function disposeChunk(chunk) {
    chunk.items.length = 0;
    propsDirty = true;
    chunk.colliders.length = 0;
    chunks.delete(chunkKey(chunk.cx, chunk.cz));
    streets.drop(chunk.cx, chunk.cz);
    collidersDirty = true;
  }

  function disposeAll() {
    for (const chunk of chunks.values()) disposeChunk(chunk);
    chunks.clear();
    colliders.length = 0;
    collidersDirty = false;
  }

  /**
   * Refreshes the flat collider list after chunks appeared or vanished, and the
   * parallel list of tops an emeem may sit on. One pass, same loop: a perch
   * list that could ever disagree with the collider list would put a prize in
   * mid-air over a chunk that had already been freed.
   */
  function rebuildColliderList() {
    colliders.length = 0;
    perches.length = 0;
    for (const chunk of chunks.values()) {
      const bucket = chunk.colliders;
      for (let i = 0; i < bucket.length; i++) {
        const c = bucket[i];
        colliders.push(c);
        const top = c.max.y - (c.on || 0);      // as high as it is from where you stand before it
        if (top < PERCH_TOP_MIN || top > PERCH_TOP_MAX || c.home || c.kerb) continue;
        const hx = (c.max.x - c.min.x) * 0.5;
        const hz = (c.max.z - c.min.z) * 0.5;
        if (hx < PERCH_HALF_MIN || hz < PERCH_HALF_MIN) continue;
        perches.push(c);
      }
    }
    collidersDirty = false;
  }

  /**
   * Picks a perch inside the ring band and writes (x, top, z) to `out`.
   *
   * The jitter is bounded so the emeem's own disc always lands on real stone
   * rather than over the lip. Returns false rather than searching hard: a
   * failed pick just falls through to an ordinary ground spawn, and this is
   * called up to three times a frame.
   */
  function pickPerch(px, pz, rMin, rMax, isTaken, out) {
    if (collidersDirty) rebuildColliderList();
    const n = perches.length;
    if (n === 0) return false;
    const r2min = rMin * rMin;
    const r2max = rMax * rMax;
    // Ten tries, not four. The band test is the binding constraint - only the
    // perches inside [rMin, rMax] of the player qualify, and they are a small
    // slice of the streamed set - so too few tries silently converts most
    // perched spawns into ordinary ground ones and the mechanic quietly
    // disappears. Measured at four tries the realised share was ~5% against an
    // intended 22%. This still allocates nothing and still gives up rather than
    // searching hard.
    for (let t = 0; t < 10; t++) {
      const c = perches[(Math.random() * n) | 0];
      const cx = (c.min.x + c.max.x) * 0.5;
      const cz = (c.min.z + c.max.z) * 0.5;
      const dx = cx - px;
      const dz = cz - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 < r2min || d2 > r2max) continue;
      const hx = (c.max.x - c.min.x) * 0.5;
      const hz = (c.max.z - c.min.z) * 0.5;
      const j = Math.max(0, Math.min(hx, hz) - PERCH_INSET);
      const x = cx + (Math.random() * 2 - 1) * j;
      const z = cz + (Math.random() * 2 - 1) * j;
      if (isTaken && isTaken(x, z)) continue;
      out.x = x; out.y = c.max.y; out.z = z;
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------- streaming

  /**
   * Keeps the live set of chunks centred on (px, pz). Unloads first (free
   * memory before allocating), then builds at most `budget` chunks so a burst
   * of new terrain can never stall a frame.
   */
  function streamAround(px, pz, budget, level) {
    const pcx = Math.floor(px / CS);
    const pcz = Math.floor(pz / CS);

    // Unload anything outside the square view radius. Deleting the current
    // entry during Map iteration is well defined.
    for (const chunk of chunks.values()) {
      if (Math.abs(chunk.cx - pcx) > VIEW || Math.abs(chunk.cz - pcz) > VIEW) disposeChunk(chunk);
    }

    // Build missing chunks, nearest first.
    let built = 0;
    for (let i = 0; i < ORDER.length && built < budget; i++) {
      const o = ORDER[i];
      const cx = pcx + o.dx;
      const cz = pcz + o.dz;
      if (chunks.has(chunkKey(cx, cz))) continue;
      buildChunk(cx, cz, level);
      built++;
    }

    // Spare budget goes to re-rolling stale chunks: the world is meant to get
    // more cluttered as the monster escalates, but regenerating terrain near
    // the player would pop in front of their face, so only the outermost ring
    // (deep in fog) is ever upgraded, farthest first. Because generation is
    // additive across levels, an upgrade only ever makes new props appear -
    // nothing the player has already seen moves or vanishes.
    for (let i = ORDER.length - 1; i >= 0 && built < budget; i--) {
      const o = ORDER[i];
      if (o.ring < VIEW) continue; // outermost ring only
      const chunk = chunks.get(chunkKey(pcx + o.dx, pcz + o.dz));
      if (!chunk || chunk.builtLevel >= level) continue;
      const cx = chunk.cx;
      const cz = chunk.cz;
      disposeChunk(chunk);
      buildChunk(cx, cz, level);
      built++;
    }

    if (collidersDirty) rebuildColliderList();
  }

  /** Snaps the ground plane to whole chunk coordinates under the player. */
  function followGround(px, pz) {
    const gx = Math.round(px / CS) * CS;
    const gz = Math.round(pz / CS) * CS;
    if (gx === lastGroundX && gz === lastGroundZ) return;
    lastGroundX = gx;
    lastGroundZ = gz;
    groundMesh.position.set(gx, W.groundY, gz);
    groundMesh.updateMatrix();
  }

  /** Drives the calm -> dread colour ramp on the three borrowed materials. */
  function applyDread(dread) {
    const t = Math.min(Math.max(dread || 0, 0), 1);
    if (Math.abs(t - lastDread) < 0.002) return;
    lastDread = t;
    barkMaterial.color.copy(_colA.setHex(P.obstacleCalm).lerp(_colB.setHex(P.obstacleDread), t));
    foliageMaterial.color.copy(_colA.setHex(P.foliageCalm).lerp(_colB.setHex(P.foliageDread), t));
    stoneMaterial.color.copy(_colA.setHex(P.rockCalm).lerp(_colB.setHex(P.rockDread), t));
  }

  /**
   * Refills the instanced batches when it matters: something was built or
   * dropped, the player has moved a few metres, or the camera has left its
   * fixed heading and may now be looking anywhere.
   */
  // Whoever it is that fills a list asks fallsLipZ() as well, for the edge is not a straight line: this is its
  // nearest point. It holds to the very moment you go over, wherever you do. (falls.js lets a jump of twelve metres by.)
  const cityHides = () => (centreZ > fallsLipZ(centreX) - 12 && !(ctx.falls && ctx.falls.used()) ? FALLS_Z + SHORE_WARP_MAX : -Infinity);
  let fillX = 1e9;
  let fillZ = 1e9;
  let fillFree = false;
  let fillTan = 0;
  let fillBack = 0;
  const _facing = new THREE.Vector3();
  const _view = { near: 20, far: 130, tan: 1.5, free: false, cutZ: -Infinity, back: 0 };
  function drawProps() {
    const e = ctx.engine;
    // Waking up on the beach is a staged shot too, but one that always looks up
    // the beach: drawing what lies behind it cost a third as much again. It does
    // start a little turned, so it gets that much more to either side.
    const up = !!(ctx.falls && ctx.falls.ashore());
    const free = !!(e && (e.isDeathCamera() || (e.isCinematic() && !up)));
    const cam = ctx.camera;
    let tan = cam ? Math.tan((cam.fov * Math.PI) / 360) * Math.max(0.4, cam.aspect) : 1.5;
    if (up && cam) {
      cam.getWorldDirection(_facing);
      tan = Math.tan(Math.min(1.35, Math.atan(tan) + Math.abs(Math.atan2(_facing.x, -_facing.z))));
    }
    const back = e && e.stepsBack ? e.stepsBack() : 0;
    const dx = centreX - fillX;
    const dz = centreZ - fillZ;
    props.trees.at(centreX, centreZ);
    if (!propsDirty && !props.buildings.again && free === fillFree && back === fillBack && Math.abs(tan - fillTan) < 0.12 && dx * dx + dz * dz < 6) return;
    propsDirty = false;
    fillX = centreX;
    fillZ = centreZ;
    fillFree = free;
    fillTan = tan;
    fillBack = _view.back = back;
    _view.free = free;
    // The city is a surprise. Until you have gone over the falls there is only
    // cloud past the lip, however tall the buildings behind it are.
    _view.cutZ = cityHides();
    _view.tan = tan * 1.06;
    _view.near = (e && e.tier.near) || 18;
    _view.cast = e && e.tier.box ? 92 : 26;              // as far as the sun throws shadows at that level
    _view.far = ((e && e.look && e.look.far) || W.fogFar) + 5;
    props.fill(chunks.values(), centreX, centreZ, _view);
    streets.fill(centreX, centreZ, _view);
  }
  /** Is something this wide and high beside the picture, or behind houses in it? For whoever is drawn by itself. */
  function outOfSight(x, z, r, top) {
    if (_view.free) return false;
    return Math.abs(x - fillX) - r > 14 + Math.max(0, fillZ + 8 + fillBack - z) * _view.tan || props.buildings.hides(x, z, r, top);
  }

  // Whoever is walking about gets the same soft patch of shade under them that
  // the rocks have. In open shade it is the only thing that puts them ON the
  // ground instead of in front of it.
  const feetGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const feet = [0, 1].map(() => {
    const m = new THREE.Mesh(feetGeo, props.materials.contact);
    m.renderOrder = 0.7;
    m.name = 'contact';
    group.add(m);
    return m;
  });
  function shade(mesh, x, y, z, r) {
    // Fades as they leave the ground, and there is no ground out on the water.
    const gy = sampleGroundY(x, z);
    const k = Math.max(0, 1 - (y + W.groundY - gy) * 0.55) * (wetAt(x, z) > 0 ? 0 : 1);
    mesh.visible = k > 0.05;
    if (!mesh.visible) return;
    mesh.position.set(x, gy + (gy > W.groundY ? 0.06 : 0.022), z);
    mesh.scale.set(r * k, 1, r * k);
  }

  function wade(out, who, r) {
    const wet = who && !who.boat && who.pos.y < 0.6 ? wetAt(who.pos.x, who.pos.z) : 0;
    if (wet <= 0.02) { out.w = 0; return; }
    out.set(who.pos.x, who.pos.z, r, Math.min(1, wet * 2) * Math.min(1, 0.65 + 0.3 * Math.hypot(who.vel ? who.vel.x : 0, who.vel ? who.vel.z : 0)));
  }

  let clock = 0;
  /** Feeds the wind, the water and the weather. Cosmetic, so it runs always. */
  function animate(dt, s) {
    clock = (clock + dt) % 3600;
    const e = ctx.engine;
    const L = e && e.look;
    FIELD.uTime.value = clock;
    tickWaves(dt, L);
    for (let i = 0; i < floaters.length; i++) floaters[i](dt);
    if (L) {
      FIELD.uWet.value = L.wet;
      FIELD.uSnow.value = L.snow;
      NIGHT.value = lampsAt(L.night);
      const w = water.uniforms;
      const lit = 0.2126 * L.sun.r + 0.7152 * L.sun.g + 0.0722 * L.sun.b;
      w.uLight.value = Math.min(1.15, 0.30 + lit * 0.62 + L.sh[0].y * 0.12);
      w.uSunC.value.copy(L.sun).multiplyScalar(Math.min(1, L.sunI / 3) ** 2);      // a veiled sun does not sparkle
    }
    const p = s.player && s.player.pos;
    if (p) {
      const mp = s.monster && s.monster.pos;
      shade(feet[0], p.x, p.y - W.groundY, p.z + 0.1, 0.72);
      if (mp) shade(feet[1], mp.x, mp.y - W.groundY, mp.z, 0.95 * (s.monster.scale || 1));
    }
    // Whoever stands in the lake keeps the sky from the water at his feet.
    wade(water.uniforms.uFeet.value[0], s.player, 0.22);
    wade(water.uniforms.uFeet.value[1], s.monster, 0.55 * ((s.monster && s.monster.scale) || 1));
    wakes.update(dt, s, Math.min(1, 0.25 + 0.8 * water.uniforms.uLight.value));
    puddles.update(dt, s, L, clock);
    litter.update(dt, s, L, cityHides());
    if (p) skyline.update(p.x, p.z, L);
    ice.update(dt, s, L);
    weather.update(clock, L, ctx.camera);
    if (ctx.camera) {
      ctx.camera.getWorldDirection(_facing);
      motes.update(dt, clock, s, L, ctx.camera.position, _facing, anyWater);
      leaves.update(s, L, ctx.camera.position, _facing);
    }
  }

  /** Builds the inner chunks immediately so the first rendered frame is populated. */
  function primeAround(px, pz, level) {
    const pcx = Math.floor(px / CS);
    const pcz = Math.floor(pz / CS);
    const r = Math.min(PRIME_RADIUS, VIEW);
    for (let i = 0; i < ORDER.length; i++) {
      const o = ORDER[i];
      if (o.ring > r) continue;
      const cx = pcx + o.dx;
      const cz = pcz + o.dz;
      if (!chunks.has(chunkKey(cx, cz))) buildChunk(cx, cz, level);
    }
    rebuildColliderList();
    followGround(px, pz);
  }

  // ------------------------------------------------------------- public API

  /**
   * Returns every collider overlapping the given world-space box.
   * Spatially indexed: only the chunk buckets the box actually touches are
   * tested, and `out` is cleared and refilled so nothing is allocated.
   *
   * @param {{x:number,y:number,z:number}} min
   * @param {{x:number,y:number,z:number}} max
   * @param {Array} [out]
   * @returns {Array<{min:THREE.Vector3, max:THREE.Vector3}>}
   */
  function queryAABB(min, max, out = []) {
    out.length = 0;
    // Logs lie across chunk edges, and so does the odd boulder. Look as far past
    // the box as the longest of them can hang: without this the overhanging end
    // is not there until you are inside it, and then it throws you out.
    const cx0 = Math.floor((min.x - OVERHANG) / CS);
    const cz0 = Math.floor((min.z - OVERHANG) / CS);
    // A NaN corner is already harmless - every comparison below is false, so
    // the loop runs zero times. An INFINITE one is not: `cx++` never advances
    // past +/-Infinity and `cx <= cx1` stays true, so the 120Hz path would spin
    // forever with no exception and no way back. Refuse the box at the door,
    // exactly as recentre() refuses an unusable streaming centre.
    if (!Number.isFinite(cx0) || !Number.isFinite(cz0)) return out;
    // Defensive clamp: a degenerate/huge query box must not spin the loop.
    // With cx0/cz0 finite these are finite too, so both loops always terminate.
    const cx1 = Math.min(Math.floor((max.x + OVERHANG) / CS), cx0 + 9);
    const cz1 = Math.min(Math.floor((max.z + OVERHANG) / CS), cz0 + 9);

    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const chunk = chunks.get(chunkKey(cx, cz));
        if (chunk === undefined) continue;
        const bucket = chunk.colliders;
        for (let i = 0; i < bucket.length; i++) {
          const c = bucket[i];
          if (c.max.x < min.x || c.min.x > max.x) continue;
          if (c.max.y < min.y || c.min.y > max.y) continue;
          if (c.max.z < min.z || c.min.z > max.z) continue;
          out.push(c);
        }
      }
    }
    for (let i = 0; i < extras.length; i++) {
      const c = extras[i];
      if (c.max.x < min.x || c.min.x > max.x) continue;
      if (c.max.y < min.y || c.min.y > max.y) continue;
      if (c.max.z < min.z || c.min.z > max.z) continue;
      out.push(c);
    }
    return out;
  }

  /**
   * [litter] What stands in a patch of ground, cars left out: they drive away.
   * False if the chunks it lies in are not all built yet.
   */
  function solids(x0, z0, x1, z1, out) {
    out.length = 0;
    for (let cx = Math.floor(x0 / CS); cx <= Math.floor(x1 / CS); cx++) {
      for (let cz = Math.floor(z0 / CS); cz <= Math.floor(z1 / CS); cz++) {
        const chunk = chunks.get(chunkKey(cx, cz));
        if (chunk === undefined) return false;
        for (const c of chunk.colliders) if (c.max.x > x0 && c.min.x < x1 && c.max.z > z0 && c.min.z < z1) out.push(c);
      }
    }
    return true;
  }

  /**
   * Ground height under a point: flat, except where a dune is. The single source
   * of truth for the player controller, the monster and the emeems. Cheap away
   * from a beach, where every chunk's list is empty.
   */
  function sampleGroundY(x, z) {
    let y = W.groundY;
    const cx1 = Math.floor((x + DUNE_REACH) / CS);
    const cz1 = Math.floor((z + DUNE_REACH) / CS);
    for (let cx = Math.floor((x - DUNE_REACH) / CS); cx <= cx1; cx++) {
      for (let cz = Math.floor((z - DUNE_REACH) / CS); cz <= cz1; cz++) {
        const chunk = chunks.get(chunkKey(cx, cz));
        if (chunk === undefined || chunk.dunes.length === 0) continue;
        for (let i = 0; i < chunk.dunes.length; i++) {
          const d = chunk.dunes[i];
          const dx = x - d.x;
          const dz = z - d.z;
          if (dx * dx + dz * dz > d.r * d.r) continue;
          const h = W.groundY - 0.03 + d.sy * duneHeight((dx * d.ax + dz * d.az) / d.sx, (dz * d.ax - dx * d.az) / d.sz);
          if (h > y) y = h;
        }
      }
    }
    y = Math.max(y, W.groundY + streets.heightAt(x, z));       // [streets]
    // [seams] The sea wall and the rail of the park are humps in the floor, and only on the road.
    return onRoad(ctx.state.env) ? Math.max(y, W.groundY + riseAt(x, z)) : y;
  }

  /** Diagnostics for the suites: which biome is a point in, by name. */
  function biomeNameAt(x, z) { return BIOME_NAMES[biomeAt(x, z, _bscratch)]; }

  function update(dt, c) {
    const s = (c && c.state) || ctx.state;
    recentre(s.player && s.player.pos);
    if (s.player && s.player.pos) placeWater(s.player.pos.x, s.player.pos.z);
    streamAround(centreX, centreZ, MAX_BUILDS_PER_FRAME, s.levelIndex | 0);
    followGround(centreX, centreZ);
    applyDread(s.dread);
    drawProps();
  }

  function reset() {
    disposeAll();
    lastDread = -1;
    lastGroundX = NaN;
    lastGroundZ = NaN;
    const s = ctx.state;
    recentre(s.player && s.player.pos);
    applyDread(s.dread);
    primeAround(centreX, centreZ, s.levelIndex | 0);
    placeWater(centreX, centreZ);
    drawProps();
    litter.reset(centreX, centreZ);
    wakes.reset();
    puddles.reset();
  }

  // main.js never adds the world group itself, so we do it here. ctx.scene is
  // live at construction time (the renderer is built first); ctx.world and
  // ctx.audio are not, which is why nothing above touches them.
  if (ctx.scene) ctx.scene.add(group);

  applyDread(ctx.state.dread);
  recentre(ctx.state.player && ctx.state.player.pos);
  primeAround(centreX, centreZ, ctx.state.levelIndex | 0);
  placeWater(centreX, centreZ);
  drawProps();
  setDetail();
  litter.reset(centreX, centreZ);

  return {
    group, colliders, perches, pickPerch, queryAABB, sampleGroundY, update, reset, outOfSight,
    /** Wind, water and weather. Runs every frame, whatever the phase. */
    animate,
    stir: motes.stir,                                          // [learn]
    leaves,
    refreshProps: () => { propsDirty = true; drawProps(); motes.setTier(ctx.engine ? ctx.engine.level : 2); puddles.setTier(ctx.engine ? ctx.engine.level : 2); leaves.setTier(ctx.engine ? ctx.engine.level : 2, !!(ctx.engine && ctx.engine.studio)); weather.setTier(ctx.engine ? ctx.engine.level : 2); },
    /** [litter] The tier has changed: as much ground as it can afford. Or say how much. */
    setGrass: () => setDetail(),
    setDetail,
    litter,
    props,
    /** [streets] Sidewalks and kerbs. */
    streets,
    water,
    wakes,
    puddles,
    floaters,
    /** The water by hand, for the suites: move it on, and ask how high it stands. */
    tickWaves, waterHeight,
    /** Shared so the boat costs no new material and no new draw call class. */
    barkMaterial,
    stoneMaterial,
    foliageMaterial,
    primeAround,
    /** [cars] Boxes entities/car.js keeps for the cars that are standing still. */
    extras,
    /** Whoever runs at x now will pass z somewhere near here: in the city that is down an avenue, not through a block. */
    street: (x, z) => { const mid = Math.round(x / CS) * CS; return biomeAt(x, z, _bscratch) === 3 ? clamp(x, mid - 4, mid + 4) : x; },
    /** 0 on land, 1 in open water. The single source of truth for wetness. */
    waterAt: wetAt,
    waterNear: wetNear,
    /** [ice] 0 on land, 1 on the clear ice of a frozen lake. */
    iceAt: iceHere,
    ice,
    puff: motes.dust,
    /** Diagnostics for the suites. */
    biomeNameAt,
    inFallsVoid,
    biomeLead: BIOME_LEAD,
    biomeBand: BIOME_BAND,
    lakeZ0: LAKE_Z0,
    lakePeriod: LAKE_PERIOD,
    lakeHalfZ: LAKE_HALF_Z,
  };
}
