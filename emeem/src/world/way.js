import { BIOME_LEAD, BIOME_BAND, BIOME_COUNT, FOREST, MOUNTAIN, BEACH, CITY, LAKE_HALF_X, LAKE_HALF_Z, lakeIndex, lakeCentreX, lakeCentreZ, shoreWarp, bandWarp, groundMix } from './biome.js';
import { coveSide, coveField, onRoad } from './coast.js';

/**
 * world/way.js - WHERE ONE COUNTRY ENDS AND THE NEXT BEGINS.
 *
 * Every border used to be thirty metres in which a coin said, for each block of ground,
 * which of two places it belonged to: a house among the ferns, and a town that grew out of
 * bare sand. A road through a real country has reasons. The sand stops at a SEA WALL, with
 * a promenade behind it, and only then the town. The town stops at a PARK, and the park's
 * old trees become a wood. The wood gets thin and low before the first rocks, and the last
 * rocks lie half sunk in the sand.
 *
 * This file is the map of all that, in numbers and nothing else, so that the ground's
 * picture (the GLSL twin below), the things on it (seams.js), what lies about (litter.js)
 * and the floor under your feet all mean the same line.
 *
 * ONLY ON THE ROAD, AND ONLY PAST THE FALLS: levels keep every stone, and the first town
 * is a surprise. Ask wayOn() first; everything else here takes that as read.
 */

/** From the border to where the lawn begins: the last houses stand before that. */
export const PARK_AT = BIOME_BAND - 12;
/** How deep the promenade is, from the wall to the kerb of the first street. */
export const FRONT = 9.6;
/** Metres of beach that are left between the water and the wall. */
export const STRAND = 6;
/** Openings in the wall, and gates of the park: metres from one to the next. One is always at x = 0. */
export const OPENINGS = 14;
export const OPEN_HALF = 1.7;
export const GATES = 28;
export const GATE_HALF = 3;
/** How high the wall stands, and how thick it is. Low enough to run over: see riseAt(). */
export const WALL_H = 0.54;
export const WALL_DEEP = 0.72;
/** The post at either side of an opening: how far from the middle of it, and how high. */
export const POST_AT = OPEN_HALF + 0.30;
const POST_H = 0.9;
/** The little iron rail round the park. */
export const RAIL_AT = 1.3;
export const RAIL_H = 0.36;

const LAP = BIOME_BAND * BIOME_COUNT;
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Metres along the road, and which round of four places that is, counted from the start of its beach. */
export const roadD = (x, z) => bandWarp(x) - z - BIOME_LEAD;
export const lapOf = (d) => Math.floor((d - 2 * BIOME_BAND) / LAP);
export const wayOn = (x, z, env) => onRoad(env) && lapOf(roadD(x, z)) >= 1;

/** Metres inside the waterline of whatever water beach `r` has. */
export function beachWater(x, z, r) {
  if (coveSide(r)) return coveField(x, z, r);
  if (r % 3) return -1e3;
  const n = lakeIndex(z);
  const ox = x - lakeCentreX(n);
  return Math.min(LAKE_HALF_Z + shoreWarp(ox) - Math.abs(z - lakeCentreZ(n)), LAKE_HALF_X - Math.abs(ox));
}

/**
 * The two lines everything hangs on. out.town: metres behind the sea wall, which follows the
 * border until the bay comes round, and then the shore. out.park: metres past the kerb where
 * the town ends. out.on: metres past the border itself. Minus is before.
 */
export function wayAt(x, z, out) {
  const d = roadD(x, z);
  const r = lapOf(d);
  const on = d - 3 * BIOME_BAND - LAP * r;
  out.r = r;
  out.on = on;
  out.town = on < -60 || on > BIOME_BAND + 60 ? on : Math.min(on, -STRAND - beachWater(x, z, r));
  out.park = on - PARK_AT;
  return out;
}

/** The middle of the path that comes nearest to x, `park` metres past the kerb. */
export const pathX = (x, park) => Math.round(x / GATES) * GATES + 2.6 * Math.sin(park * 0.085) * smooth(4, 20, park);
/** Half as wide as the path is there; it is lost among the trees in the end. */
export const pathHalf = (park) => (park < -0.4 ? 0 : 1.55 * (1 - smooth(30, 52, park)));
/** How much of the ground is mown, 0..1. */
export const lawnAt = (park) => (park < 0 ? 0 : 1 - smooth(18, 42, park));

const _w = { r: 0, on: 0, town: 0, park: 0 };

/** Which place a THING belongs to at (x, z). No coin and no blend: a house is in the town or it is not there. */
export function placeAt(x, z) {
  const w = wayAt(x, z, _w);
  if (w.on >= BIOME_BAND * 2) return MOUNTAIN;
  if (w.park >= 0) return FOREST;
  return w.town >= 0 ? CITY : BEACH;
}

/**
 * How likely a thing of this kind is at (x, z), 0..1, for a thing `r` metres wide each way of
 * a chunk that is being filled as `place`; -1 if that is another country altogether, and the
 * thing should look for a spot elsewhere. This is where the wood gets thin.
 */
export function roomFor(place, kind, x, z, r) {
  if (placeAt(x, z) !== place) return -1;
  const w = wayAt(x, z, _w);
  if (place === CITY) {
    // Houses keep back from the front, and leave the park its edge.
    if (w.park > -3 - r) return 0;
    return w.town > (kind === 'pylon' ? FRONT + 3.5 : FRONT + 1) + r ? 1 : 0;
  }
  if (place === FOREST) {
    const left = 2 * BIOME_BAND - w.on;                       // to the first scree
    const park = smooth(18, 50, w.park);
    // The path out of the park stays free to its end and a little beyond: it may not lead up to a trunk.
    if (w.park < 68 && Math.abs(x - pathX(x, w.park)) < 2.3 + r) return 0;
    if (kind === 'tree') return park * (0.16 + 0.84 * smooth(0, 34, left));
    return park * (0.45 + 0.55 * smooth(0, 30, left));
  }
  if (place === MOUNTAIN) {
    const t = w.on - 2 * BIOME_BAND; const left = BIOME_BAND - t;
    if (kind === 'tree' || kind === 'fallen') return smooth(0, 26, left);
    return 0.5 + 0.5 * smooth(0, 24, t);
  }
  // The beach. Firs and bare poles do not stand in the sand of a sea; by a lake they may.
  const from = w.on + BIOME_BAND;
  if (kind === 'tree') return w.r % 3 === 0 && w.town < -4 - r ? smooth(0, 8, from) : 0;
  // No dune between you and the sea: from as low as your eyes are it would hide all of it.
  if (kind === 'dune') return w.town < -2.6 - r * 0.7 && beachWater(x, z, w.r) < -24 - r ? smooth(4, 20, from) : 0;
  return w.town < -1.6 - r ? 1 : 0;
}

/** How tall a tree grows at (x, z) for what it would be in the middle of its wood. */
export function tallAt(x, z) {
  const w = wayAt(x, z, _w);
  return 1 - 0.38 * smooth(BIOME_BAND * 2 - 44, BIOME_BAND * 2 + 4, w.on);
}

/** Whole numbers of a line: how far x is from the nearest opening. */
const fromOpening = (x, every) => Math.abs(x - Math.round(x / every) * every);

/**
 * What you step up on that is not a dune: the wall, and the rail of the park. NEITHER IS A
 * COLLIDER. A run straight on, without a thought and without a jump, has to go over both of
 * them, for you and for the one behind you; so they are a hump in the ground, as the dunes are.
 * The sand is banked up against the wall, and the far side is a step down onto the paving.
 * The posts at the openings stand where you run, so they are a hump as well, and a higher one.
 */
export function riseAt(x, z) {
  const d = roadD(x, z);
  if (d < 6 * BIOME_BAND) return 0;
  const on = d - 3 * BIOME_BAND - LAP * lapOf(d);
  if (on > -1.6 && on < PARK_AT) {
    const w = wayAt(x, z, _w);
    if (w.town < -1.5 || w.town > WALL_DEEP + 0.5) return 0;
    const aside = fromOpening(x, OPENINGS);
    const post = (POST_H - WALL_H) * (1 - smooth(0.25, 0.85, Math.abs(aside - POST_AT - 0.1)));
    const open = smooth(OPEN_HALF - 0.45, OPEN_HALF + 0.15, aside);
    return (WALL_H * open + post) * smooth(-1.5, -0.05, w.town) * (1 - smooth(WALL_DEEP, WALL_DEEP + 0.5, w.town));
  }
  const p = on - PARK_AT - RAIL_AT;
  if (p > -0.8 && p < 0.8) return RAIL_H * smooth(GATE_HALF - 0.1, GATE_HALF + 0.5, fromOpening(x, GATES)) * (1 - smooth(0.1, 0.8, Math.abs(p)));
  return 0;
}

/** groundMix() for what LIES on the ground of the road: sharp where a wall or a kerb is, and as ragged as ever elsewhere. */
export function layMix(x, z, env, out) {
  groundMix(x, z, out);
  out.front = 0; out.lawn = 0;
  if (!wayOn(x, z, env)) return out;
  const w = wayAt(x, z, _w);
  if (w.on > -20 && w.on < PARK_AT) {
    out.a = BEACH; out.b = CITY; out.w = w.town > 0.4 ? 1 : 0;
    out.front = w.town > 0 && w.town < FRONT ? 1 : 0;
  } else if (w.park >= 0 && w.park < 60) {
    out.a = CITY; out.b = FOREST;
    out.w = Math.abs(x - pathX(x, w.park)) < pathHalf(w.park) ? 0 : 1;
    out.lawn = lawnAt(w.park);
  } else if (Math.abs(w.on - 2 * BIOME_BAND) < 26) out.lawn = 0.75 * (1 - smooth(8, 26, Math.abs(w.on - 2 * BIOME_BAND)));       // turf between the last trees and the first rocks
  return out;
}

/* ------------------------------------------------------- the GLSL twins */

const f = (v) => { const s = String(+(+v).toFixed(5)); return s.includes('.') || s.includes('e') ? s : `${s}.0`; };
/** For whoever has biomeField() and lakeField(): x as out.town, y as out.park, z as out.on above. */
export const WAY_PARS = /* glsl */`
vec3 wayField( vec2 p, float lake ) {
	float d = sin( p.x / 97.0 ) * 12.0 - p.y - ${f(BIOME_LEAD)};
	float r = floor( ( d - ${f(2 * BIOME_BAND)} ) / ${f(LAP)} );
	if ( uRoad < 0.5 || r < 1.0 ) return vec3( - 1e3 );
	float on = d - ${f(3 * BIOME_BAND)} - ${f(LAP)} * r;
	return vec3( min( on, - ${f(STRAND)} - lake ), on - ${f(PARK_AT)}, on );
}
float wayPath( float x, float park ) {
	float mid = floor( x / ${f(GATES)} + 0.5 ) * ${f(GATES)} + 2.6 * sin( park * 0.085 ) * smoothstep( 4.0, 20.0, park );
	return 1.55 * ( 1.0 - smoothstep( 30.0, 52.0, park ) ) - abs( x - mid );
}
`;
/**
 * The promenade: brick, laid in courses along the sea, with granite under the wall, along the
 * kerb and across it every few paces. deep is metres from the wall, px metres to a pixel.
 */
export const PAVING_PARS = /* glsl */`
void wayPaving( vec2 p, float deep, float px, inout vec3 c, inout float high ) {
	float grey = clamp( dot( c, vec3( 0.3, 0.6, 0.1 ) ) * 3.2 + 0.52, 0.5, 1.4 );
	vec2 b = vec2( p.x / 0.215, deep / 0.108 );
	b.x += 0.5 * mod( floor( b.y ), 2.0 );
	vec2 e = abs( fract( b ) - 0.5 );
	float fine = clamp( 1.3 - px * 14.0, 0.0, 1.0 );
	float gap = max( smoothstep( 0.450, 0.480, e.x ), smoothstep( 0.400, 0.460, e.y ) ) * fine;
	vec3 brick = mix( vec3( 0.168, 0.092, 0.072 ), vec3( 0.250, 0.146, 0.116 ), mix( 0.5, hash2( floor( b ) ), fine ) );
	float band = min( min( abs( deep - 0.3 ) - 0.55, abs( deep - ${f(FRONT - 0.17)} ) - 0.17 ), abs( abs( mod( p.x, ${f(OPENINGS)} ) - ${f(OPENINGS / 2)} ) - 3.5 ) - 0.16 );
	float stone = 1.0 - smoothstep( - px, px, band );
	float cut = ( 1.0 - smoothstep( 0.008, 0.016 + px, abs( band ) ) ) * 0.03 / ( 0.03 + px );
	c = mix( mix( brick, vec3( 0.110, 0.100, 0.090 ), gap ), vec3( 0.285, 0.272, 0.258 ), stone ) * grey * ( 1.0 - 0.7 * cut );
	high = mix( 0.62, 0.28, max( gap * ( 1.0 - stone ), cut ) );
	gBump.xy *= 0.5;
}
`;
