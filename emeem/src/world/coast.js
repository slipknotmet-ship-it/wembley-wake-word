import { LAKE_Z0, LAKE_HALF_Z, BIOME_BAND, BIOME_COUNT, lakeIndex, lakeCentreX, lakeCentreZ, waterAt, waterNear } from './biome.js';
import { SEASONS, lakeFrozen } from '../core/seasons.js';

/**
 * world/coast.js - THE SEA BESIDE THE ROAD.
 *
 * Every third beach has a lake across it and the one you wash up on has its surf.
 * The others used to be sand and nothing else, and a beach with no water on it is a
 * desert. So on those the sea lies along one side, the right one time and the left
 * the next: a bay that begins twenty-five metres from the middle of the road, comes round
 * from beside the last rocks and bends away again past the first houses of the town.
 *
 * A COVE IS A LAKE TURNED BY A QUARTER. Everything that draws, floats or splashes
 * asks for a lake in the lake's own measure: q.x along its near shore, q.y toward
 * it. Turn that measure so that the near shore is the road's side, and waves, foam,
 * wet sand, pebbles and wakes all come along without knowing. Only the line of the
 * shore is another one: see baySwing().
 *
 * ONLY ON THE ROAD. A level stands where it always stood, to the last stone, so all
 * of this is asked with state.env and says no unless that is the road through endless.
 */

/**
 * Metres from the middle of the road to the water, and from there to the far side, which nobody sees.
 * From as low as your eyes are, water forty metres off is a line three pixels thick: nearer, or it is not there.
 */
export const COVE_FROM = 25;
export const COVE_HALF = 120;
/** How the shore swings away at its two ends: after how many metres, and how fast. Behind you, and ahead. */
export const SWING = { back: 30, backBy: 0.050, on: 38, onBy: 0.038 };

/** Metres between one beach and the next. */
const LAP = BIOME_BAND * BIOME_COUNT;
/** The same shore line as a lake's, along the other way: biome.js. */
const wave = (q) => Math.sin(q / 19) * 4 + Math.sin(q / 7 + 1.7) * 2;

/** Which beach lies nearest: 0 is the one with the falls, 1 the one you wash up on. */
export const beachIndex = (z) => Math.round((-z - LAKE_Z0) / LAP);
/** 1 if beach `r` has the sea on its right, -1 on its left, 0 if it has none: a lake, or the surf. */
export function coveSide(r) {
  if (r < 2 || r % 3 === 0) return 0;
  return (r - Math.floor(r / 3)) % 2 ? -1 : 1;
}
export const coveCentreZ = (r) => -(LAKE_Z0 + r * LAP);
export const coveCentreX = (r) => coveSide(r) * (COVE_FROM + COVE_HALF);

/** How far the near shore has swung back from the road, `on` metres further along than the middle of the beach. */
export function baySwing(on) {
  const a = Math.max(0, on - SWING.on);
  const b = Math.max(0, -on - SWING.back);
  return a * a * SWING.onBy + b * b * SWING.backBy;
}

/** Metres inside the waterline of cove `r`: positive in the sea, negative on land. The twin of lakeField() in ground.js. */
export function coveField(x, z, r) {
  const s = coveSide(r);
  if (!s) return -1e3;
  const on = coveCentreZ(r) - z;
  const qx = -s * on;
  const qy = COVE_HALF - (x * s - COVE_FROM);
  const a = Math.max(0, on - SWING.on);
  const b = Math.max(0, -on - SWING.back);
  const k = 2 * (a * SWING.onBy + b * SWING.backBy);
  const near = (COVE_HALF + wave(qx) - a * a * SWING.onBy - b * b * SWING.backBy - qy) / Math.sqrt(1 + k * k);
  return Math.min(near, COVE_HALF + qy);
}

export const onRoad = (env) => !!env && env.weather === SEASONS;

/** The cove nearest to z, if that beach has one and this is the road; else 0. (No cove is number 0.) */
export function coveAt(z, env) {
  if (!onRoad(env)) return 0;
  const r = beachIndex(z);
  return coveSide(r) ? r : 0;
}

/** 0 on land, 1 in the sea, with the same ramp as a lake. */
export function coveWet(x, z, env) {
  const r = coveAt(z, env);
  if (!r) return 0;
  const f = coveField(x, z, r) / 10;
  return f <= 0 ? 0 : f >= 1 ? 1 : f;
}

/** Water of any kind at (x, z), 0..1: a lake, or on the road the sea. A frozen lake is counted as ice and not as water. */
export function wetAt(x, z, env) {
  const r = coveAt(z, env);
  if (r) return coveWet(x, z, env);
  return lakeFrozen(lakeIndex(z), env) ? 0 : waterAt(x, z);
}

/** Wet or frozen, 0..1: for whoever keeps off a lake either way, and off the sea. */
export const wetOrIce = (x, z, env) => Math.max(waterAt(x, z), coveWet(x, z, env));

/** True if a disc of radius r might touch any water, frozen or not: what waterNear() is for the lakes. */
export function shoreNear(x, z, r, env) {
  const c = coveAt(z, env);
  if (c) return coveField(x, z, c) > -r - 1;
  return waterNear(x, z, r);
}

/**
 * The body of water nearest to you, for everybody who can only think of one at a time
 * (FIELD.uLake in ground.js). Fills { x, z, n, side }: n is the lake's number or -1, side
 * is 0 for a lake. They lie 384 m apart, so the change from one to the next is out of sight.
 */
export function waterBy(z, env, out) {
  const r = coveAt(z, env);
  out.r = r;
  if (r) { out.x = coveCentreX(r); out.z = coveCentreZ(r); out.n = -1; out.side = coveSide(r); return out; }
  out.n = lakeIndex(z); out.side = 0;
  out.x = lakeCentreX(out.n); out.z = lakeCentreZ(out.n);
  return out;
}
/** Half of how far that water reaches along the road. */
export const reachOf = (side) => (side ? 100 : LAKE_HALF_Z);
