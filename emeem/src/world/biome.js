/**
 * EMEEM - where you are in the world.
 *
 * Pure functions. No THREE import, no state, no allocation on the hot paths.
 * This is the single source of truth for "which place is this?" and it is
 * imported by world.js, renderer.js, player.js, monster.js and emeem.js.
 *
 * WHY A MODULE AND NOT A FIELD ON `state`. main.js runs engine.update() BEFORE
 * ctx.world.update(), and world.update() only runs while phase === 'playing'.
 * Routing the biome through shared state would therefore be one frame stale
 * during play, undefined on the first frame, and frozen on the start screen and
 * after a death - which is exactly when the sky is on screen and doing nothing.
 * A pure function of position has none of those problems and needs no ordering
 * contract at all.
 *
 * WHY POSITION AND NOT SCORE. Chunks are seeded by coordinate and rebuilt as
 * you move; streamAround's only rebuild trigger is a rising threat level. A
 * biome keyed to anything that changes while a chunk is alive would make the
 * same coordinate produce different worlds on a rebuild - you would watch a
 * forest turn into a beach behind you. A pure function of (x, z) cannot.
 *
 * WHY PER CHUNK AND NOT PER PROP. In buildChunk the species is rolled BEFORE
 * the position is drawn (findSpot's arguments derive from size draws that come
 * after the species choice), so a prop does not know where it is when it is
 * being chosen. Per-chunk evaluation at the chunk centre is not a simplification
 * - it is the only order the generator allows.
 */

export const FOREST = 0;
export const MOUNTAIN = 1;
export const BEACH = 2;
export const CITY = 3;
export const BIOME_COUNT = 4;

export const BIOME_NAMES = ['forest', 'mountain', 'beach', 'city'];

/**
 * THE BAND GEOGRAPHY, AND WHY IT IS THIS SIZE.
 *
 * The first cut was LEAD 192 / BAND 256, which put the mountain's centre 576m
 * out and the city's 1088m. Then somebody measured how far a run actually gets.
 * A bot that flees up-screen AND diverts for prizes - so that it scores, climbs
 * the threat ladder and eventually dies, which is what a player does - covered
 * a median of 40m and a best of 130m over five runs, dying between 3 and 39
 * seconds in. At that geography three of the four biomes were unreachable: four
 * biomes built, one ever played.
 *
 * So the bands shrank. The first cut of the shrink went to 64m, and that was
 * too far the other way for a reason that is not about distance at all: a chunk
 * is 32m, so a 64m band is TWO CHUNK ROWS. Standing at the middle of one, the
 * row behind was already the previous biome and the row ahead the next, and the
 * beach came out as a sand-coloured stripe between a mountain and a skyline.
 * Fog reaches 112m; a band has to be deep enough to fill that.
 *
 * 96m is three chunk rows and the compromise that holds: the mountain takes
 * over at 136m, the beach at 232m and the city at 328m, cycling every 384m. The
 * median measured run (40m) still lives its whole life in the forest, which is
 * right - that is home - a good one (130m) reaches the mountain, and the city
 * is what a genuinely deep run is for.
 *
 * BAND IS NOT A FREE PARAMETER. A lake keeps the same biome only if
 * BIOME_COUNT * BAND divides LAKE_PERIOD, or lakes walk through the biomes and
 * one eventually lands in a city. 4 * 96 = 384, so LAKE_PERIOD moved to 1152
 * (three cycles) to match.
 */
const LEAD = 40;
/** Metres per biome band. See above: 4 * BAND must divide LAKE_PERIOD. */
const BAND = 96;
/**
 * Metres of cross-fade, centred on each boundary. EXACTLY ONE CHUNK ROW, and
 * that number is the point rather than a coincidence.
 *
 * The blend is where chunks are dithered between two biomes, so it is also
 * where neither biome is at full strength. At 40m it left a pure stretch of 56m
 * against a 32m chunk - not even two clean rows - and standing at the middle of
 * a band, half the chunks in view belonged to a neighbour. The beach came out
 * as speckle rather than as a beach.
 *
 * 32m leaves 64m pure: two whole chunk rows of unmixed biome, one row of mix.
 * The softness that matters is carried elsewhere anyway - the ground tint is
 * per fragment and the scatter tint per position, so both cross the boundary
 * continuously no matter how narrow this is.
 */
const BLEND = 32;
/** Blend half-width, in band units. */
const HALF = BLEND / (2 * BAND);
/** Full blend span in band units, so the ramps below are a simple divide. */
const BLEND_SPAN = 2 * HALF;

/** Metres the boundary wanders with X, so it is never a straight line. */
const WARP_A = 12;
const WARP_K = 1 / 97;

export function bandWarp(x) {
  return Math.sin(x * WARP_K) * WARP_A;
}

/**
 * Continuous band coordinate: 0 at the end of the lead, +1 per band.
 * Travel is toward -Z, so -z is distance travelled.
 */
export function bandCoord(x, z) {
  const d = -z - LEAD + bandWarp(x);
  return d <= 0 ? 0 : d / BAND;
}

const wrap = (i) => ((i % BIOME_COUNT) + BIOME_COUNT) % BIOME_COUNT;

/**
 * Fills `out` with { a, b, w }: biome `a` at weight (1 - w), biome `b` at `w`.
 * Inside a band both are the same and w is 0, so callers need no special case.
 */
export function biomeMix(x, z, out) {
  const u = bandCoord(x, z);
  if (u <= HALF) { out.a = FOREST; out.b = FOREST; out.w = 0; return out; }
  const i = Math.floor(u);
  const f = u - i;
  if (f < HALF) {
    out.a = wrap(i - 1); out.b = wrap(i); out.w = 0.5 + f / BLEND_SPAN;
  } else if (f > 1 - HALF) {
    out.a = wrap(i); out.b = wrap(i + 1); out.w = (f - (1 - HALF)) / BLEND_SPAN;
  } else {
    out.a = wrap(i); out.b = wrap(i); out.w = 0;
  }
  return out;
}

/** The single biome that best describes a point, for tests and diagnostics. */
export function biomeAt(x, z, scratch) {
  const m = biomeMix(x, z, scratch || { a: 0, b: 0, w: 0 });
  return m.w < 0.5 ? m.a : m.b;
}

export const BIOME_LEAD = LEAD;
/**
 * The boundary warp, exported so the ground shader can compute the SAME band
 * coordinate this file does. Two copies of a number that must agree is how a
 * ground tint ends up a metre out of step with the props standing on it.
 */
export const BIOME_WARP_A = WARP_A;
export const BIOME_WARP_K = WARP_K;
export const BIOME_BAND = BAND;
export const BIOME_BLEND = BLEND;
/**
 * Sand drifts a little way into a street and stops where the houses begin: from beach to city what
 * lies on the ground is through with the crossing this many times sooner than what stands on it.
 */
export const SAND_STOPS = 1.7;
/** biomeMix() for what LIES there: sand, shells, marram. */
export function groundMix(x, z, out) {
  biomeMix(x, z, out);
  if (out.a === BEACH && out.b === CITY) out.w = Math.min(1, out.w * SAND_STOPS);
  return out;
}

/* ------------------------------------------------------------------ water */

/**
 * THE LAKE.
 *
 * Water is a horizontal SCALAR FIELD - 0 on land, 1 in open water - and it
 * never touches Y. That is the decision the whole feature rests on, and it was
 * reached by working out what lowering the ground would actually cost:
 *
 *   - the ground is one opaque plane, so a lake bed below it would be hidden,
 *     and so would the player standing in it;
 *   - player.js resolves vertically against ground-anchored boxes, so a descent
 *     goes ballistic and re-lands dozens of times across a shoreline;
 *   - past about 1.5m of depth the horizontal collision box stops overlapping
 *     colliders at all, so a wader would walk straight THROUGH trees;
 *   - the emeem placement test would drop below every collider and start
 *     reporting "clear" unconditionally;
 *   - the Protector's stride floor collapses at the shoreline, wedging it
 *     exactly where it is also slowed.
 *
 * Every one of those disappears by not moving the ground. Water changes speed,
 * spawning and pixels. Nothing else.
 */

/**
 * |z| of the first lake centre. Chosen to sit at a BEACH band centre - sand,
 * water and boats belong together - which at LEAD 40 / BAND 96 is 280m. It also
 * brings the first lake 140m closer than it used to be, which is 140m more
 * players who ever see one.
 */
export const LAKE_Z0 = 280;
/**
 * Metres between lake centres. Must be a multiple of BIOME_COUNT * BAND (384)
 * or lakes drift through the biomes and one eventually lands in a city, which
 * boat.js has no answer for. 1152 is three full cycles.
 */
export const LAKE_PERIOD = 1152;
/**
 * MEAN half-depth along the travel axis: a 72m crossing, plus or minus the
 * shore warp below, so between 60m and 84m depending where you enter.
 *
 * Not deeper. At full dread the fog far plane closes to 112 * 0.68 = 76m, so a
 * wider lake would be deeper than the entire visible world at the top tiers -
 * no far shore, no landmark, nothing to tell you the crossing is finite.
 */
export const LAKE_HALF_Z = 36;
/**
 * Half-width across the travel axis. FINITE, and that is load-bearing: an
 * endless band would let a player hold one direction forever with no far shore
 * in that axis, which is a one-input escape from the whole game.
 */
export const LAKE_HALF_X = 120;
/** Metres of taper at every edge, so the shoreline is a ramp not a cliff. */
const LAKE_FEATHER = 10;

/**
 * THE SHORE WARP.
 *
 * Without this the lake is a rectangle, and a rectangle seen from a camera that
 * never rotates puts a dead straight horizontal line across the entire screen -
 * the single most computer-generated thing in the game. Screenshots of the
 * finished lake made that unmissable: not a lake, a swimming pool.
 *
 * Two sines of incommensurate period, so the shore is a long bay with smaller
 * scallops inside it and never visibly repeats across the 240m width. The phase
 * offset on the second stops both from crossing zero at the lake centre, which
 * would put a symmetry axis exactly where the player enters.
 *
 * It is a function of the offset from the lake CENTRE, not of world x, so every
 * lake has the same shore shape and the water mesh can be built once.
 */
const SHORE_A1 = 4.0, SHORE_K1 = 1 / 19;
const SHORE_A2 = 2.0, SHORE_K2 = 1 / 7;
/** Worst case |shoreWarp|. Every conservative test has to inflate by this. */
export const SHORE_WARP_MAX = SHORE_A1 + SHORE_A2;

export function shoreWarp(dx) {
  return Math.sin(dx * SHORE_K1) * SHORE_A1 + Math.sin(dx * SHORE_K2 + 1.7) * SHORE_A2;
}

export function lakeIndex(z) {
  return Math.round((-z - LAKE_Z0) / LAKE_PERIOD);
}
export function lakeCentreZ(n) {
  return -(LAKE_Z0 + n * LAKE_PERIOD);
}
/** Lakes wander across the travel axis so they are not a repeating stripe. */
export function lakeCentreX(n) {
  return Math.sin(n * 2.399) * 34;
}

/** 0 on land, 1 in open water, ramped over LAKE_FEATHER at the edges. */
export function waterAt(x, z) {
  const n = lakeIndex(z);
  if (n < 0) return 0;
  const ox = x - lakeCentreX(n);
  // The waterline bends with x. Both shores bend the SAME way, so the lake is a
  // bay that wanders rather than one that gets fatter and thinner.
  const halfZ = LAKE_HALF_Z + shoreWarp(ox);
  const dz = Math.abs(z - lakeCentreZ(n));
  if (dz >= halfZ) return 0;
  const dx = Math.abs(ox);
  if (dx >= LAKE_HALF_X) return 0;
  const fz = (halfZ - dz) / LAKE_FEATHER;
  const fx = (LAKE_HALF_X - dx) / LAKE_FEATHER;
  const f = fz < fx ? fz : fx;
  return f >= 1 ? 1 : f;
}

/**
 * Conservative: true if a disc of radius r touches water at all.
 *
 * Prop rejection MUST use this rather than testing the centre point. A slab can
 * be 1.75m in radius, so one whose centre sits just outside the shoreline would
 * still put most of its collider into the lake - a boulder standing in the
 * water that the boat then hits.
 */
export function waterNear(x, z, r) {
  const n = lakeIndex(z);
  if (n < 0) return false;
  // SHORE_WARP_MAX, not shoreWarp(ox): this test has to be conservative in the
  // same direction everywhere, and paying 6m of extra keep-out on the shallow
  // half of the shore is far cheaper than a boulder standing in the water on
  // the deep half.
  return Math.abs(z - lakeCentreZ(n)) < LAKE_HALF_Z + SHORE_WARP_MAX + r
      && Math.abs(x - lakeCentreX(n)) < LAKE_HALF_X + r;
}

/* ------------------------------------------------------------- the falls */

/**
 * The far lip of the FIRST lake, which is where the waterfall is.
 *
 * Exported because two very different things need the same number: the cutscene
 * that fires when you cross it, and the prop keep-out that stops anything
 * standing in the gap between the lip and the cloud bank beyond it.
 */
export function fallsLipZ(x) {
  return lakeCentreZ(0) - (LAKE_HALF_Z + shoreWarp(x - lakeCentreX(0)));
}

/**
 * Metres past the lip that are kept empty.
 *
 * Standing on the far shore you could see the CITY across the drop, which
 * announced the landing before the fall had even started - and made a
 * forty-six metre plunge look like a step onto the next block. A bank of cloud
 * now sits just past the lip and hides everything behind it; this keep-out is
 * the strip in front of that cloud, so nothing poles through it.
 *
 * It is deliberately shallow. Everything past the cloud is hidden by the cloud,
 * so emptying more of the world would cost the city you land IN for no gain.
 */
export const FALLS_VOID = 16;

/**
 * The air over the first lake is beach air right up to the edge. Sky and colour look a little ahead, and the
 * city's sky has the city in it: its towers stood over the clouds before you had gone over. Past the edge it
 * comes in over forty metres, for whoever walks back this way. Changes `m`, a biomeMix for (x, z - ahead).
 */
export function keepCityHidden(x, z, m) {
  const over = fallsLipZ(x) - z;
  if (m.b !== CITY || over > 40) return m;
  if (m.a === CITY) { m.a = BEACH; m.w = 1; }
  m.w *= over <= 0 ? 0 : over / 40;
  return m;
}

/** True if a prop of radius r would stand in that strip. */
export function inFallsVoid(x, z, r) {
  const lip = fallsLipZ(x);
  return z < lip + r && z > lip - FALLS_VOID - r;
}

/**
 * WHERE THE SEA PUTS YOU DOWN.
 *
 * You go over the falls, and wake up on a beach; and only then comes the city.
 * The far side of the first lake is the edge of a city and nothing else, so it
 * cannot be there. But one turn of the wheel further on is a beach with no lake
 * on it and the next city at the end of it: a few paces in, with the whole depth
 * of the sand in front of you. Falling is a cut, so nobody sees the ground that
 * was skipped, and not one band had to move to make room.
 */
const SAND_BEHIND = 18;
export function landingZ(x) {
  return -(LEAD + BAND * (BIOME_COUNT + BEACH) + SAND_BEHIND) + bandWarp(x);
}

/* ------------------------------------------------------------------- boat */

/** Boats per lake, spread along the near shore. */
export const BOATS_PER_LAKE = 3;
/** Metres between them: wide enough to matter, close enough that one is visible. */
const BOAT_SPACING = 56;

/**
 * Deterministic boat moorings on the NEAR (+Z) shore of lake `n`.
 *
 * Three, 56m apart across a 240m shore. The visible ground is about 72m wide at
 * 30m out on the narrowest phone the suite tests, so at least one is on screen
 * from anywhere on the approach - a boat you have to go hunting for is a boat
 * you drown looking for.
 */
export function boatSpot(n, i, out) {
  const ox = (i - 1) * BOAT_SPACING;
  out.x = lakeCentreX(n) + ox;
  // 2m inside the waterline AT THIS X. A fixed dz would beach a boat wherever
  // the shore warp bends the water away from it, and a beached boat is one the
  // player walks past on dry land wondering why it does nothing.
  out.z = lakeCentreZ(n) + LAKE_HALF_Z + shoreWarp(ox) - 2;
  return out;
}

/* ------------------------------------------------------------------- cars */

/**
 * WHERE THE CARS ARE PARKED.
 *
 * On the road, along the kerb, wheels on the asphalt. Two rows across every city band,
 * 38 m apart, and in each two cars to every three avenues, one at the right kerb and one at
 * the left: whichever way you run, the next one is some 42 m off. All of them point up the
 * street, as in a street that goes one way.
 *
 * A pure function of the coordinates like everything else in this file. World
 * generation keeps the space clear and entities/car.js stands a car in it, and
 * the two never have to speak to each other.
 */
export const CAR_PITCH = 48;
/** Metres into the city band of each row. Both lie where the city is unmixed. */
export const CAR_ROWS = [34, 72];
/** First car just right of the middle, where most people come down. */
const CAR_X0 = 6;
/** The avenues are 32 m apart and 12 m wide (SIDE in streets.js). This far from the middle of one a car stands at its kerb. */
const AVENUE = 32, CAR_KERB = 4.85;
/** How far the second row is set over, in steps along a row: one avenue. */
const CAR_OVER = AVENUE / CAR_PITCH;
/** Between the corners of a block, in metres from the edge of its chunk. */
const CAR_BLOCK = [10, 25.5];
/** Half the length and half the width of a parked car, and the room kept round it. */
const CAR_HALF_L = 2.0;
const CAR_HALF_W = 0.85;
const CAR_ROOM = 1.35;
/** Metres of open street kept in front of it: enough to pull out and pick a gap. */
const CAR_LANE = 13;

const _carHash = (a, b, c) => {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Which city band lies nearest to z: 0 for the first, -1 for none. */
export function cityIndex(z) {
  const n = Math.round((-z - LEAD - BAND * (CITY + 0.5)) / (BAND * BIOME_COUNT));
  return n < 0 ? -1 : n;
}

/**
 * The car at city `n`, row 0 or 1, column `k`. Fills { x, z, yaw, paint }.
 * Parked nose up the street: getting in must not mean turning round.
 */
export function carSpot(n, row, k, out) {
  const j = _carHash(n * 2 + row, k, 71);
  const odd = k & 1;
  const x = (3 * ((k - odd) / 2) + odd * 2 + row) * AVENUE + (odd ? -1 : 1) * (CAR_KERB - j * 0.12);
  out.x = x;
  const z = -(LEAD + BAND * (n * BIOME_COUNT + CITY) + CAR_ROWS[row]) + bandWarp(x) * 0.45;          // (not all of it, or two of them end up in one block)
  const from = Math.floor(z / AVENUE) * AVENUE;
  out.z = from + Math.min(CAR_BLOCK[1], Math.max(CAR_BLOCK[0], z - from));
  out.yaw = (_carHash(n * 2 + row, k, 72) - 0.5) * 0.07;
  // Neighbours in a row are never the same colour.
  out.paint = (((k * 2 + row + n) % 4) + 4) % 4;
  return out;
}

const _spot = { x: 0, z: 0, yaw: 0, paint: 0 };

/**
 * Would something of radius r stand in a parked car, or in its way out?
 * @param {boolean} [lane] false asks about the car's own space only
 */
export function carKeep(x, z, r, lane = true) {
  const n = cityIndex(z);
  if (n < 0) return false;
  for (let row = 0; row < 2; row++) {
    const at = Math.round((x - CAR_X0) / CAR_PITCH - row * CAR_OVER);
    for (let k = at - 1; k <= at + 1; k++) {
      carSpot(n, row, k, _spot);
      const dx = x - _spot.x;
      const dz = z - _spot.z;
      // Its own forward is (-sin yaw, -cos yaw), as everywhere in this game.
      const s = Math.sin(_spot.yaw), c = Math.cos(_spot.yaw);
      const ahead = -dx * s - dz * c;
      const side = Math.abs(dx * c - dz * s);
      if (side < CAR_HALF_W + CAR_ROOM + r
        && ahead > -(CAR_HALF_L + CAR_ROOM + r)
        && ahead < CAR_HALF_L + (lane ? CAR_LANE : CAR_ROOM) + r) return true;
    }
  }
  return false;
}
