import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import { groundMix, inFallsVoid, waterNear, CITY } from './biome.js';
import { wayAt, wayOn, FRONT } from './way.js';

/**
 * world/streets.js - WHERE THE SIDEWALKS ARE.
 *
 * Every block of houses stands on a slab of its own: brick as far as the kerb, granite round
 * the edge, a hand's breadth above the road. One chunk has one slab and it never reaches past
 * the edge of its chunk, so a word about each of the chunks round you says all there is to
 * know, and everybody asks the same word:
 *
 *   the picture   the slab is a real thing with a real kerb (mesh), drawn in the ground's own
 *                 material, which looks the chunk up in uPlan (STREET_PLAN_PARS below)
 *   the feet      heightAt(), which world.js adds to sampleGroundY()
 *
 * A KERB IS NEVER A WALL. There is no box round it. For whoever crosses it, it is a short
 * slope of a third of a metre, as low as a step can be and still be seen: the Protector, the
 * people, a car and the sweets all go by the same height.
 *
 * It is a pure function of the chunk but for one thing, the alley, which the houses know.
 */

const CS = CONFIG.world.chunkSize;
const GY = CONFIG.world.groundY;

/** How high the sidewalk lies. The houses were built for it: see KERB in buildings.js. */
export const HIGH = 0.15;
/** From the middle of the block to its kerb along the avenue: 3.4 m of brick, and 12 m of road between two blocks. */
export const SIDE = 10;
/** Where the kerb runs along the cross streets, in metres from the chunk's own edge at z = 0: the far end, and the near one, where steps come down. */
export const FAR_END = 2.5, NEAR_END = 30.75;
/** How round a corner is, and how wide the granite. */
export const ROUND = 2.2, GRANITE = 0.17;
/** Half a house block: what lies inside that and is not built on is a yard. */
const HALF = 6.6;
/** An alley is five metres wide, and its mouth comes down to the road. */
export const ALLEY = 2.5;
const DIP = HIGH - 0.025;
/** Where a crossing lies: in front of the corner you come to, with the street across behind it. In metres from the chunk's edge. */
export const CROSS = [4.8, 7.4];
/** Where a street tree may stand, in metres from the chunk's edge, half a metre and more inside the kerb. */
export const TREES = [9.0, 25.2], LAMPS = [5.6, 21.6], KERBSIDE = 0.75;

const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
function dice(a, b, c = 0) {
  let h = Math.imul((a | 0) ^ 0x51ab3f27, 0x85ebca6b) ^ Math.imul((b | 0) + 0x3c6ef372, 0xc2b2ae35) ^ Math.imul((c | 0) + 0x1b873593, 0x27d4eb2f);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** What a street is made of. */
export const ASPHALT = 0, COBBLE = 1, SETTS = 2;
/** The street across, at the line z = line * 32, between two avenues: two in five were never asphalted. */
const across = (cx, line) => (dice(cx, line, 11) < 0.42 ? COBBLE : ASPHALT);
/** And now and then a whole avenue, for a stretch of three blocks. Not the one you come down in. */
const along = (k, cz) => (k !== 0 && dice(k, Math.floor(cz / 3), 12) < 0.16 ? SETTS : ASPHALT);

/** One corner in three has one, and never two in a row up the same avenue. */
const crossing = (k, cz) => ((k + cz) & 1) === 0 && dice(k, cz, 13) < 0.66;

const _m = { a: 0, b: 0, w: 0 }, _w = { r: 0, on: 0, town: 0, park: 0 };
/** Is this town, and dry, and not the drop? Houses ask for more than a sidewalk does. */
function firm(x, z, env) {
  if (inFallsVoid(x, z, 1.2) || waterNear(x, z, 1.5)) return false;
  if (wayOn(x, z, env)) { const w = wayAt(x, z, _w); return w.town > FRONT + 0.9 && w.park < -1.4; }
  groundMix(x, z, _m);
  return (_m.a === CITY ? 1 - _m.w : 0) + (_m.b === CITY ? _m.w : 0) > 0.55;
}

/**
 * The slab of a chunk, or null where there is none. All in metres from the chunk's own corner.
 * @returns {{cx:number, cz:number, far:number, near:number, alley:number, bond:number, farWay:number, nearWay:number, left:number, right:number, crossL:boolean, crossR:boolean, trees:number, tone:number}|null}
 */
export function planAt(cx, cz, env) {
  const x0 = cx * CS + CS / 2, z0 = cz * CS;
  const good = (q) => firm(x0 - SIDE, z0 + q, env) && firm(x0, z0 + q, env) && firm(x0 + SIDE, z0 + q, env);
  // The longest stretch of it that is all town. Counted in quarters of a metre, as it is sent to the shader.
  let far = 0, near = 0, from = -1;
  for (let q = FAR_END; q <= NEAR_END + 0.01; q += 0.25) {
    const g = good(q);
    if (g && from < 0) from = q;
    if (from >= 0 && g && q - from > near - far) { far = from; near = q; }
    if (!g) from = -1;
  }
  if (near - far < 7) return null;
  const n = (k) => dice(cx, cz, k);
  return {
    cx, cz, far, near, alley: 0,
    bond: n(1) < 0.5 ? 0 : 1,
    farWay: across(cx, cz), nearWay: across(cx, cz + 1), left: along(cx, cz), right: along(cx + 1, cz),
    // Two blocks share the avenue between them, and each draws its half: so the dice are the avenue's.
    crossL: far < FAR_END + 0.1 && crossing(cx, cz), crossR: far < FAR_END + 0.1 && crossing(cx + 1, cz),
    trees: 0, tone: Math.floor(n(3) * 4), ends: 0,
  };
}

/* ---------------------------------------------------------------- the shape */

/** Metres inside the kerb at a spot of the chunk (qx, qz from its corner), negative on the road. */
export function insideOf(s, qx, qz) {
  const ex = Math.abs(qx - CS / 2) - SIDE + ROUND, ez = Math.abs(qz - (s.far + s.near) / 2) - (s.near - s.far) / 2 + ROUND;
  const ox = Math.max(ex, 0), oz = Math.max(ez, 0);
  return ROUND - Math.sqrt(ox * ox + oz * oz) - Math.min(Math.max(ex, ez), 0);
}
/** How far the kerb is let down here, 0..1: on every corner, and where an alley comes out. `d` is insideOf(). */
function letDown(s, qx, qz, d) {
  if (d > 1.25) return 0;
  const a = SIDE - Math.abs(qx - CS / 2), b = (s.near - s.far) / 2 - Math.abs(qz - (s.far + s.near) / 2);
  const corner = (1 - smooth(0.62, 1.15, Math.abs(a - b) * 0.7071)) * (1 - smooth(0.05, 1.2, d));
  const mouth = s.alley > 0 && a < 1.3 ? (1 - smooth(ALLEY - 0.8, ALLEY - 0.1, Math.abs(qz - s.alley))) * (1 - smooth(0.05, 1.2, d)) : 0;
  return Math.max(corner, mouth);
}
/** What can be seen: how high the slab lies at a spot inside its kerb. */
const topOf = (s, qx, qz, d) => HIGH - DIP * letDown(s, qx, qz, d);
/** What can be felt: the same, and the kerb itself a slope, from a hand in front of it to a hand behind. */
const FOOT = -0.20, EDGE = 0.14;
function feel(s, qx, qz) {
  const d = insideOf(s, qx, qz);
  return d <= FOOT ? 0 : smooth(FOOT, EDGE, d) * topOf(s, qx, qz, Math.max(0, d));
}

/* ----------------------------------------------------------------- the mesh */

// Once round the slab: twelve steps to a corner, and a step at either side of an alley's mouth and in it.
const BEND = 12, MOUTH = [-ALLEY + 0.1, -ALLEY + 0.45, -ALLEY + 0.8, 0, ALLEY - 0.8, ALLEY - 0.45, ALLEY - 0.1];
const ROUNDS = 4 * (BEND + 1) + 2 * MOUTH.length, RINGS = 4;
/** How far in each ring lies: the foot, the top of its face, the worn edge, and where a ramp has ended. */
const IN = [0, 0, 0.028, 1.22], LIFT = [0, -0.022, 0, 0];
const VERTS = ROUNDS * RINGS + 1, TRIS = ROUNDS * (2 * (RINGS - 1) + 1);

/** Where the kerb is at each step of the round, and which way is out. Clockwise, seen from above. */
function outline(s, out) {
  const mid = CS / 2, zm = (s.far + s.near) / 2, hz = (s.near - s.far) / 2;
  let n = 0;
  const put = (x, z, nx, nz) => { out[n++] = x; out[n++] = z; out[n++] = nx; out[n++] = nz; };
  const bend = (sx, sz, a0) => { for (let i = 0; i <= BEND; i++) { const a = a0 + (i / BEND) * Math.PI / 2, c = Math.cos(a), t = Math.sin(a); put(mid + sx * (SIDE - ROUND) + c * ROUND, zm + sz * (hz - ROUND) + t * ROUND, c, t); } };
  // With no alley the steps still have to go somewhere: they share the straight among them.
  const at = (i) => (s.alley > 0 ? s.alley + MOUTH[i] : zm + (i - 3) * 0.5);
  bend(1, 1, 0); bend(-1, 1, Math.PI / 2);
  for (let i = MOUTH.length - 1; i >= 0; i--) put(mid - SIDE, at(i), -1, 0);
  bend(-1, -1, Math.PI); bend(1, -1, Math.PI * 1.5);
  for (let i = 0; i < MOUTH.length; i++) put(mid + SIDE, at(i), 1, 0);
  return out;
}

const _round = new Float32Array(ROUNDS * 4);
/** Writes one slab: positions in the world, and which way each corner looks. */
function build(s, P, N, v) {
  const x0 = s.cx * CS, z0 = s.cz * CS;
  outline(s, _round);
  for (let r = 0; r < RINGS; r++) {
    for (let i = 0; i < ROUNDS; i++) {
      const [x, z, nx, nz] = [_round[i * 4], _round[i * 4 + 1], _round[i * 4 + 2], _round[i * 4 + 3]];
      const qx = x - nx * IN[r], qz = z - nz * IN[r], k = (v + r * ROUNDS + i) * 3;
      const y = r === 0 ? 0 : Math.max(0.004, topOf(s, qx, qz, IN[r]) + LIFT[r]);
      P[k] = x0 + qx; P[k + 1] = GY + y; P[k + 2] = z0 + qz;
      const up = [0, 0.35, 0.93, 1][r], flat = Math.sqrt(1 - up * up);
      N[k] = nx * flat; N[k + 1] = up; N[k + 2] = nz * flat;
    }
  }
  const k = (v + ROUNDS * RINGS) * 3;
  P[k] = x0 + CS / 2; P[k + 1] = GY + HIGH; P[k + 2] = z0 + (s.far + s.near) / 2;
  N[k] = 0; N[k + 1] = 1; N[k + 2] = 0;
}
/** The corners of its triangles, the same for every slab. */
const WEAVE = (() => {
  const I = [];
  for (let r = 0; r < RINGS - 1; r++) for (let i = 0; i < ROUNDS; i++) { const j = (i + 1) % ROUNDS, a = r * ROUNDS + i, b = r * ROUNDS + j, c = a + ROUNDS, d = b + ROUNDS; I.push(a, c, b, b, c, d); }
  for (let i = 0; i < ROUNDS; i++) I.push((RINGS - 1) * ROUNDS + i, ROUNDS * RINGS, (RINGS - 1) * ROUNDS + ((i + 1) % ROUNDS));
  return new Uint16Array(I);
})();

/* ------------------------------------------------------------ the GLSL twin */

const f = (v) => { const s = String(+(+v).toFixed(5)); return s.includes('.') || s.includes('e') ? s : `${s}.0`; };
/** Eight by eight chunks, two words each. Seven by seven are standing at any time, so no two share a place. */
const PLAN = new Uint32Array(8 * 8 * 2);
export const STREETS = { uPlan: { value: PLAN } };
const slotOf = (cx, cz) => (cx & 7) + 8 * (cz & 7);

/** For the ground. kerbAt(): x metres inside the kerb, y and z where in the chunk, w 1 if the nearest kerb runs along z. */
export const STREET_PLAN_PARS = /* glsl */`
uniform highp uvec4 uPlan[ 32 ];
uvec2 gPlan = uvec2( 0u );                // what streets.js says of the chunk this pixel is in
vec2 gEnd = vec2( 99.0 );                 // how far it is to where the town ends, along z and along x
float planBit( uint at ) { return float( ( gPlan.y >> at ) & 1u ); }
vec4 kerbAt( vec2 p ) {
	ivec2 c = ivec2( floor( p / ${f(CS)} ) );
	int i = ( ( c.x & 7 ) + 8 * ( c.y & 7 ) );
	uvec4 two = uPlan[ i >> 1 ];
	gPlan = ( i & 1 ) == 0 ? two.xy : two.zw;
	vec2 q = p - vec2( c ) * ${f(CS)};
	if ( gPlan.x == 0u ) return vec4( - 99.0, q, 1.0 );
	if ( ( gPlan.y >> 17u ) != 0u ) {
		vec4 to = mix( vec4( 99.0 ), vec4( q.y, ${f(CS)} - q.y, q.x, ${f(CS)} - q.x ), vec4( planBit( 17u ), planBit( 18u ), planBit( 19u ), planBit( 20u ) ) );
		gEnd = min( to.xz, to.yw );
	}
	float far = float( gPlan.x & 255u ) * 0.25, near = float( ( gPlan.x >> 8u ) & 255u ) * 0.25;
	vec2 e = abs( q - vec2( ${f(CS / 2)}, ( far + near ) * 0.5 ) ) - vec2( ${f(SIDE - ROUND)}, ( near - far ) * 0.5 - ${f(ROUND)} );
	return vec4( ${f(ROUND)} - length( max( e, 0.0 ) ) - min( max( e.x, e.y ), 0.0 ), q, e.x > e.y ? 1.0 : 0.0 );
}
`;

/** How much more water the road holds here than in its middle: along the kerb, and where wheels have worn it. `d` metres from the kerb, `a` from the middle of the avenue. */
const more = (d, a) => 0.060 * (1 - smooth(0.25, 1.15, d)) + 0.022 * (1 - smooth(0.25, 0.75, Math.abs(Math.abs(a - 2.9) - 0.8))) - 0.030 * (1 - smooth(0.3, 1.4, a));

/**
 * What the ground's shader paints where streets.js has a plan. Once noise2, hash2 and noiseD are known.
 * sidewalk(): walk 1 granite, 2 brick, 3 cobbles. roadside(): everything a street has that a yard of
 * asphalt has not. px is how many metres a pixel covers: an edge is never finer than that.
 */
export const STREET_FACE_PARS = /* glsl */`
float gLane = 0.0;                        // where wheels run, for the snow
vec2 gWide = vec2( 0.0 );                 // how many metres a pixel covers along x and along z
float gDraw = 0.0;                        // how much more water it holds: see more() in streets.js
// For a phone that holds no picture of a brick: the bond, its joints and a colour to each, and cobbles in rows.
vec3 laidPlain( bool brick, vec2 p, vec3 c, inout float high ) {
	// w is how much of a stone one pixel covers, across and along: seen flat those are two very different
	// numbers. A joint gets as wide as that, and where it would be wider than its brick it is only a tone.
	vec2 size = brick ? vec2( 0.20, 0.10 ) : vec2( 0.215, 0.20 ), b = p / size, w = gWide / size, near = 1.0 - smoothstep( vec2( 0.30 ), vec2( 0.85 ), w );
	float row = floor( b.y ), gap;
	b.x += brick ? 0.5 * mod( row, 2.0 ) : 3.0 * hash2( vec2( row, 5.0 ) );
	vec2 e = abs( fract( b ) - 0.5 );
	if ( brick ) {
		vec2 g = mix( vec2( 0.08, 0.17 ), smoothstep( vec2( 0.44, 0.37 ) - 0.5 * w, vec2( 0.48, 0.46 ) + 0.5 * w, e ), near );
		gap = max( g.x, g.y );
	} else {
		float m = 0.5 * max( w.x, w.y );
		gap = mix( 0.20, smoothstep( 0.40 - m, 0.50 + m, length( max( e - 0.18, 0.0 ) ) + 0.18 ), near.x * near.y );
	}
	float h = mix( 0.5, hash2( floor( b ) + 0.5 ), near.x * near.y ), grit = clamp( dot( c, vec3( 0.3, 0.6, 0.1 ) ) * 3.0 + 0.55, 0.95, 1.3 );
	high = mix( 0.66, 0.16, gap );
	return ( brick ? mix( mix( vec3( 0.090, 0.042, 0.032 ), vec3( 0.190, 0.092, 0.064 ), h ), vec3( 0.075, 0.060, 0.046 ), gap )
		: mix( mix( vec3( 0.105, 0.108, 0.108 ), vec3( 0.205, 0.190, 0.170 ), h ), vec3( 0.040, 0.037, 0.031 ), gap ) ) * grit;
}
void sidewalk( int walk, vec4 k, vec2 p, float px, vec4 st, float n2, inout vec3 c, inout float high ) {
	vec2 m = abs( k.yz - vec2( ${f(CS / 2)}, 0.0 ) );
	if ( walk == 1 ) {
		// Split granite: long stones, no two of a length or quite of a colour.
		float s = ( k.w > 0.5 ? p.y : p.x ) + 0.7, id = floor( s / 3.9 ), at = s - id * 3.9, cut = 1.45 + 1.0 * hash2( vec2( id, k.w + 3.0 ) );
		float j = min( min( at, 3.9 - at ), abs( at - cut ) ), tone = hash2( vec2( id + step( cut, at ) * 0.5, k.w + 11.0 ) );
		float grit = clamp( dot( c, vec3( 0.3, 0.6, 0.1 ) ) * 4.2 + 0.42, 0.45, 1.5 ), side = 1.0 - smoothstep( 0.30, 0.80, vWNor.y );
		c = mix( vec3( 0.235, 0.232, 0.226 ), vec3( 0.345, 0.330, 0.308 ), tone ) * grit * ( 0.86 + 0.28 * n2 );
		// Rubbed bright along its edge by a hundred years of wheels; black at the foot, where the water runs.
		c *= 1.0 + 0.20 * ( 1.0 - smoothstep( 0.0, 0.06, k.x ) ) * ( 1.0 - side );
		c *= mix( 1.0, mix( 0.40, 0.92, smoothstep( 0.0, 0.10, vWPos.y ) ), side );
		float gap = ( 1.0 - smoothstep( 0.004, 0.010 + px, j ) ) * 0.030 / ( 0.030 + px );
		gap = max( gap, ( 1.0 - smoothstep( 0.006, 0.014 + px, abs( k.x - ${f(GRANITE - 0.008)} ) ) ) * 0.030 / ( 0.030 + px ) );
		c *= 1.0 - 0.80 * gap;
		high = 0.62; gBump.xy *= 0.45; gR = mix( 0.52, 0.72, tone ); gO = mix( 1.0, 0.7, gap ); gSun = mix( 1.0, gSun, 0.4 );
		return;
	}
	float wide = noise2( p * 0.31 + 4.0 );
	if ( walk == 2 ) {
		// Every block was laid by somebody else, and where a pipe was mended the bricks are newer.
		float tone = float( ( gPlan.y >> 11u ) & 3u );
		// Further off they run together: a wall of bricks is one colour from across the road.
		c = mix( c, vec3( 0.122, 0.070, 0.047 ), 0.60 * smoothstep( 0.010, 0.050, px ) );
		c *= mix( vec3( 0.86, 0.84, 0.86 ), vec3( 1.10, 1.04, 1.00 ), tone / 3.0 ) * ( 0.80 + 0.36 * wide );
		float joint = 1.0 - smoothstep( 0.22, 0.50, high ), green = smoothstep( 0.56, 0.74, st.b * 0.55 + n2 * 0.45 ), sand = smoothstep( 0.58, 0.78, wide * 0.6 + n2 * 0.4 );
		c = mix( c, vec3( 0.150, 0.122, 0.086 ), joint * sand * 0.75 );
		c = mix( c, vec3( 0.040, 0.056, 0.016 ), joint * green * 0.85 );
		// Roots and frost have lifted it, here and there.
		vec3 h = noiseD( p * 0.62 + 2.0 );
		gBump.xy += vec2( - h.y, h.z ) * 0.17 * smoothstep( 0.35, 0.75, wide );
		// Under the walls it never quite dries, and along the kerb lies what the road throws up. Nobody sweeps either.
		float dirt = max( 1.0 - smoothstep( ${f(HALF)}, ${f(HALF + 1.0)}, m.x + 0.6 * n2 - 0.1 ), 0.85 * ( 1.0 - smoothstep( 0.10, 0.50 + 0.45 * wide, k.x - ${f(GRANITE)} ) ) * smoothstep( 0.25, 0.70, n2 * 0.6 + wide * 0.5 ) );
		c = mix( c, vec3( 0.066, 0.055, 0.044 ) * ( 0.6 + 0.8 * n2 ), dirt * mix( 0.72, 0.50, high ) );
		// Where the bricks end, at a yard or an alley, a row of granite holds them together.
		float alley = float( ( gPlan.x >> 16u ) & 255u ) * 0.25, side = m.x - ${f(HALF)}, end = abs( k.z - ${f(CS / 2)} ) - 12.0, rim = max( side, end ), along = side > end ? p.y : p.x;
		if ( alley > 0.0 && abs( k.z - alley ) - ${f(ALLEY)} < rim ) { rim = abs( k.z - alley ) - ${f(ALLEY)}; along = p.x; }
		if ( rim < 0.2 ) {
			float sett = floor( along / 0.27 ), in_ = 1.0 - smoothstep( 0.150 - px, 0.150 + px, rim );
			float gap = max( 1.0 - smoothstep( 0.006, 0.014 + px, 0.135 - abs( along - ( sett + 0.5 ) * 0.27 ) ), 1.0 - smoothstep( 0.004, 0.012 + px, abs( rim - 0.145 ) ) ) * 0.030 / ( 0.030 + px );
			c = mix( c, mix( vec3( 0.150, 0.148, 0.144 ), vec3( 0.265, 0.252, 0.236 ), hash2( vec2( sett, 31.0 ) ) ) * ( 0.72 + 0.56 * n2 ) * ( 1.0 - 0.75 * gap ), in_ );
			gBump.xy *= 1.0 - 0.5 * in_; gR = mix( gR, 0.62, in_ ); high = mix( high, 0.62 - 0.4 * gap, in_ ); gO = mix( gO, 1.0 - 0.3 * gap, in_ );
		}
		// A lid over somebody's coal hole, and the grate of a cellar.
		float b = hash2( floor( p / ${f(CS)} ) + ( k.y > ${f(CS / 2)} ? 7.3 : 1.9 ) ), zc = 9.5 + 3.0 * b + ( b > 0.5 ? 9.0 : 0.0 );
		vec2 o = vec2( m.x - 9.05, k.z - zc );
		float r = length( o );
		if ( r < 0.40 ) {
			float in_ = 1.0 - smoothstep( 0.185 - px, 0.185 + px, r ), fine = clamp( 1.0 - px * 30.0, 0.0, 1.0 );
			vec2 t = o * 62.0;
			float stud = mix( 0.5, smoothstep( 0.0, 0.5, sin( t.x ) * sin( t.y ) ), fine * step( r, 0.15 ) );
			c = mix( c, vec3( 0.30, 0.285, 0.265 ) * ( 0.7 + 0.5 * n2 ), 1.0 - smoothstep( 0.27 - px, 0.27 + px, max( abs( o.x ), abs( o.y ) ) ) );
			c = mix( c, mix( vec3( 0.030, 0.027, 0.025 ), vec3( 0.115, 0.108, 0.100 ), stud ), in_ );
			gR = mix( gR, 0.40, in_ ); gBump.xy *= 1.0 - 0.8 * in_; high = mix( high, 0.6, in_ ); gSun = mix( gSun, 1.0, in_ );
		}
		o = vec2( m.x - ${f(HALF + 0.42)}, k.z - ( b > 0.5 ? zc - 5.0 : zc + 11.0 ) );
		float e = max( abs( o.x ) - 0.28, abs( o.y ) - 0.55 );
		if ( e < 0.1 ) {
			float in_ = 1.0 - smoothstep( - px, px, e ), slot = smoothstep( 0.14, 0.24, abs( fract( o.y * 13.0 ) - 0.5 ) ) * step( abs( o.x ), 0.235 ) * step( abs( o.y ), 0.50 );
			slot = mix( 0.5, slot, clamp( 1.0 - px * 26.0, 0.0, 1.0 ) );
			c = mix( c, mix( vec3( 0.085, 0.078, 0.070 ), vec3( 0.003 ), slot ), in_ );
			gR = mix( gR, 0.45, in_ ); gBump.xy *= 1.0 - 0.8 * in_; gSun = mix( gSun, 1.0, in_ );
		}
		// The square somebody has left open round a tree: earth, and an iron edge.
		for ( int i = 0; i < 2; i ++ ) {
			if ( planBit( ( k.y > ${f(CS / 2)} ? 15u : 13u ) + uint( i ) ) < 0.5 ) continue;
			o = abs( vec2( m.x - ${f(SIDE - KERBSIDE)}, k.z - ( i == 0 ? ${f(TREES[0])} : ${f(TREES[1])} ) ) );
			e = max( o.x - 0.52, o.y - 0.70 );
			if ( e > 0.15 ) continue;
			float in_ = 1.0 - smoothstep( - px, px, e );
			c = mix( c, mix( vec3( 0.052, 0.038, 0.026 ), vec3( 0.100, 0.076, 0.052 ), n2 ) * ( 0.6 + 0.8 * noise2( p * 23.0 ) ), in_ );
			float rim = ( 1.0 - smoothstep( 0.022, 0.030 + px, abs( e + 0.01 ) ) ) * 0.05 / ( 0.05 + px );
			c = mix( c, vec3( 0.045, 0.040, 0.036 ), rim );
			gR = mix( mix( gR, 0.95, in_ ), 0.42, rim ); high = mix( high, 0.35, in_ );
		}
		return;
	}
	// Cobbles, and down the middle of an alley the two long rows the water runs in.
	float alley = float( ( gPlan.x >> 16u ) & 255u ) * 0.25, mid = abs( k.z - alley );
	c *= 0.72 + 0.34 * wide;
	c = mix( c, vec3( 0.036, 0.048, 0.016 ), ( 1.0 - smoothstep( 0.15, 0.45, high ) ) * smoothstep( 0.45, 0.70, st.b * 0.5 + n2 * 0.5 ) * 0.8 );
	if ( alley > 0.0 && mid < ${f(ALLEY)} ) {
		c *= 1.0 - 0.42 * ( 1.0 - smoothstep( 0.10, 0.75, mid ) );
		gBump.y += 0.16 * ( 1.0 - smoothstep( 0.2, 0.9, mid ) ) * sign( k.z - alley ) * smoothstep( 0.0, 0.15, mid );
	}
}
void roadside( bool paved, vec4 k, vec2 p, float px, float n2, inout vec3 c, inout float high ) {
	float d = - k.x, ax = k.y < ${f(CS / 2)} ? k.y : ${f(CS)} - k.y;       // from the kerb, and from the middle of the avenue
	float rut = 1.0 - smoothstep( 0.25, 0.75, abs( abs( ax - 2.9 ) - 0.8 ) );
	if ( uSnow > 0.0 && ax < ${f(CS / 2 - SIDE)} ) {
		// Two cars never keep to quite the same line, and where they have not been for an hour it is white again.
		float way = ax - 2.9 + 0.9 * ( noise2( vec2( p.y * 0.045, floor( p.x / ${f(CS)} + 0.5 ) * 7.0 + step( ${f(CS / 2)}, k.y ) ) ) - 0.5 );
		gLane = 1.0 - smoothstep( 0.10, 0.62, abs( abs( way ) - 0.8 ) + 0.55 * ( n2 - 0.5 ) + 0.30 * ( noise2( p * 3.7 ) - 0.5 ) );
		gLane *= smoothstep( 0.20, 0.55, noise2( p * vec2( 0.35, 0.11 ) + 20.0 ) ) * smoothstep( 0.0, 9.0, gEnd.x );
	}
	gDraw = 0.060 * ( 1.0 - smoothstep( 0.25, 1.15, d ) ) + 0.022 * rut - 0.030 * ( 1.0 - smoothstep( 0.3, 1.4, ax ) );
	if ( d < 1.3 ) {
		// Whatever the rain brings along stays here: silt, and the dark of the kerb over it.
		float silt = ( 1.0 - smoothstep( 0.05, 0.28 + 0.5 * n2, d ) ) * smoothstep( 0.25, 0.60, noise2( p * 1.1 + 8.0 ) * 0.6 + n2 * 0.4 );
		c = mix( c, vec3( 0.105, 0.088, 0.066 ) * ( 0.7 + 0.6 * n2 ), silt * 0.72 );
		c *= 1.0 - 0.30 * ( 1.0 - smoothstep( 0.1, 0.8, d ) );
		float ao = mix( 0.42, 1.0, smoothstep( 0.0, 0.20, d ) );
		c *= mix( ao, 1.0, 0.45 ); gO *= ao;
		// The sun stands where it always stands, and the kerb is a hand high.
		vec2 s = k.w > 0.5 ? vec2( k.y > ${f(CS / 2)} ? - 1.0 : 1.0, 0.0 ) : vec2( 0.0, k.z > ${f(CS / 2)} ? - 1.0 : 1.0 );
		float hides = dot( s, vec2( -0.56, 0.47 ) ) * ${f(HIGH / 0.68)};
		if ( hides > 0.0 ) gSun *= smoothstep( hides - 0.015 - px, hides + 0.015 + px, d );
		// A drain for it, hard against the granite.
		if ( k.w > 0.5 ) {
			vec2 o = vec2( d - 0.30, k.z - ( k.y > ${f(CS / 2)} ? 13.4 : 22.2 ) );
			float e = max( abs( o.x ) - 0.25, abs( o.y ) - 0.42 );
			if ( e < 0.16 ) {
				float in_ = 1.0 - smoothstep( - px, px, e ), slot = smoothstep( 0.13, 0.23, abs( fract( o.y * 9.0 ) - 0.5 ) ) * step( abs( o.x ), 0.20 ) * step( abs( o.y ), 0.37 );
				slot = mix( 0.5, slot, clamp( 1.0 - px * 20.0, 0.0, 1.0 ) );
				c = mix( c, c * 0.5, 1.0 - smoothstep( 0.0, 0.15, e ) );
				c = mix( c, mix( vec3( 0.088, 0.080, 0.070 ) * ( 0.7 + 0.6 * n2 ), vec3( 0.002 ), slot ), in_ );
				gR = mix( gR, 0.42, in_ ); gBump.xy *= 1.0 - 0.8 * in_; high = mix( high, 0.5, in_ ); gDraw -= 0.05 * in_;
			}
		}
	}
	if ( paved || ax > ${f(CS / 2 - SIDE)} ) return;
	rut *= smoothstep( 0.0, 6.0, gEnd.x );
	c *= 1.0 - 0.11 * rut;
	gR *= 1.0 - 0.10 * rut;
	// Paint, and how little of it is left: under the wheels least.
	float worn = noise2( p * vec2( 1.9, 0.8 ) + 3.0 ) * 0.42 + noise2( p * vec2( 9.1, 6.3 ) ) * 0.30 + noise2( p * 31.0 ) * 0.28 + ( high - 0.5 ) * 0.25, paint = 0.0;
	float grit = clamp( dot( c, vec3( 0.3, 0.6, 0.1 ) ) * 3.4 + 0.55, 0.55, 1.25 );
	float near = float( ( gPlan.x >> 8u ) & 255u ) * 0.25, far = float( gPlan.x & 255u ) * 0.25;
	if ( planBit( k.y > ${f(CS / 2)} ? 10u : 9u ) > 0.5 && k.z > ${f(CROSS[0] - 0.1)} && k.z < ${f(CROSS[1] + 0.1)} ) {
		float bar = abs( fract( ax / 0.96 + 0.5 ) - 0.5 ) * 0.96 - 0.215, end = abs( k.z - ${f((CROSS[0] + CROSS[1]) / 2)} ) - ${f((CROSS[1] - CROSS[0]) / 2)};
		paint = ( 1.0 - smoothstep( - px, px, max( bar, end ) ) ) * smoothstep( 0.36, 0.56, worn + 0.03 - 0.13 * rut ) * step( ax, 5.55 );
		c = mix( c, vec3( 0.315, 0.308, 0.290 ) * grit, paint * 0.84 );
	} else if ( ax < 0.34 && k.z > far + ${f(CROSS[1] - FAR_END + 0.7)} && k.z < near - 1.2 ) {
		paint = ( 1.0 - smoothstep( - px, px, abs( ax - 0.155 ) - 0.055 ) ) * smoothstep( 0.45, 0.60, worn );
		c = mix( c, vec3( 0.285, 0.172, 0.030 ) * grit, paint * 0.84 );
	}
	gR = mix( gR, 0.55, paint ); gBump.xy *= 1.0 - 0.4 * paint;
}
`;

/* -------------------------------------------------------------- the builder */

const SLOTS = 64;

/** @param {THREE.Material} material  the ground's own */
export function createStreets(material, group) {
  /** By the chunk's place among eight by eight. */
  const here = new Array(64).fill(null);
  const free = Array.from({ length: SLOTS }, (_, i) => SLOTS - 1 - i);
  const g = new THREE.BufferGeometry();
  const P = new THREE.BufferAttribute(new Float32Array(SLOTS * VERTS * 3), 3), N = new THREE.BufferAttribute(new Float32Array(SLOTS * VERTS * 3), 3);
  const I = new THREE.BufferAttribute(new Uint16Array(SLOTS * TRIS * 3), 1);
  for (const a of [P, N, I]) a.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', P); g.setAttribute('normal', N); g.setIndex(I);
  g.setDrawRange(0, 0);
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'sidewalks';
  mesh.receiveShadow = true;
  mesh.castShadow = false;              // its one shadow is as wide as a hand: the ground draws it
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.visible = false;
  mesh.userData.noMirror = true;
  // Before the ground it lies on, or the road under every block is worked out for nothing.
  mesh.renderOrder = -0.05;
  group.add(mesh);
  const stats = { slabs: 0, triangles: 0 };

  function words(s) {
    const i = slotOf(s.cx, s.cz) * 2;
    PLAN[i] = Math.round(s.far * 4) | (Math.round(s.near * 4) << 8) | (Math.round(s.alley * 4) << 16);
    PLAN[i + 1] = s.bond | (s.farWay << 1) | (s.nearWay << 3) | (s.left << 5) | (s.right << 7) | ((s.crossL ? 1 : 0) << 9) | ((s.crossR ? 1 : 0) << 10) | (s.tone << 11) | (s.trees << 13) | (s.ends << 17);
  }
  /** On which sides the town ends with this block: 1 ahead, 2 behind, 4 left, 8 right. What wheels and road menders left behind must not stop there as if cut. */
  const ends = (cx, cz, env) => [[0, -1], [0, 1], [-1, 0], [1, 0]].reduce((v, [x, z], i) => { const s = here[slotOf(cx + x, cz + z)]; return v | ((s && s.cx === cx + x && s.cz === cz + z) || planAt(cx + x, cz + z, env) ? 0 : 1 << i); }, 0);
  function drop(cx, cz) {
    const i = slotOf(cx, cz), s = here[i];
    if (!s || s.cx !== cx || s.cz !== cz) return;
    here[i] = null; PLAN[i * 2] = PLAN[i * 2 + 1] = 0;
    free.push(s.slot);
  }
  /** A chunk is being built: its slab lies there before anything is stood on it. */
  function lay(cx, cz, env) {
    drop(cx, cz);
    const s = planAt(cx, cz, env);
    const i = slotOf(cx, cz);
    if (here[i]) drop(here[i].cx, here[i].cz);
    if (!s || !free.length) return null;
    s.slot = free.pop();
    s.ends = ends(cx, cz, env);
    here[i] = s;
    words(s);
    return s;
  }
  /** The houses stand, and the trees: now it is known where its kerb comes down. */
  function finish(s) {
    s.alley = Math.round(s.alley * 4) / 4;
    // A mouth too near a corner has no room to come down: there it is the corner that does.
    if (s.alley - ALLEY < s.far + ROUND || s.alley + ALLEY > s.near - ROUND) s.alley = 0;
    words(s);
    const v = s.slot * VERTS;
    build(s, P.array, N.array, v);
    P.addUpdateRange(v * 3, VERTS * 3); N.addUpdateRange(v * 3, VERTS * 3);
    P.needsUpdate = N.needsUpdate = true;
  }

  const at = (x, z) => { const cx = Math.floor(x / CS), cz = Math.floor(z / CS), s = here[slotOf(cx, cz)]; return s && s.cx === cx && s.cz === cz ? s : null; };
  /** How much higher than the road it is at (x, z). */
  const heightAt = (x, z) => { const s = at(x, z); return s ? feel(s, x - s.cx * CS, z - s.cz * CS) : 0; };
  /** Metres inside the kerb, negative on the road, and very much so where there is no slab. */
  const insideAt = (x, z) => { const s = at(x, z); return s ? insideOf(s, x - s.cx * CS, z - s.cz * CS) : -99; };

  /** How much more water stands at (x, z) than in the middle of the road: the twin of gDraw. */
  const drawAt = (x, z) => { const s = at(x, z); if (!s) return 0; const qx = x - s.cx * CS, d = -insideOf(s, qx, z - s.cz * CS); return d <= 0 ? -1 : more(d, Math.min(qx, CS - qx)); };

  /** Those that may be in the picture. `v` is what props.fill() is told. */
  function fill(px, pz, v) {
    let n = 0; stats.slabs = 0;
    for (let i = 0; i < 64; i++) {
      const s = here[i];
      if (!s) continue;
      const x = s.cx * CS + CS / 2, z1 = s.cz * CS + s.near, z0 = s.cz * CS + s.far;
      if (z0 < v.cutZ) continue;                      // the city is a surprise: see drawProps()
      const dz = Math.max(0, z0 - pz, pz - z1), dx = Math.max(0, Math.abs(x - px) - SIDE);
      if (dx * dx + dz * dz > v.far * v.far) continue;
      // The lens is some way behind whoever is running, and looks the way they run.
      const from_ = pz + 11 + (v.back || 0);
      if (!v.free && (from_ < z0 || dx > 7 + Math.max(0, from_ - z0) * v.tan)) continue;
      const from = s.slot * VERTS;
      for (let k = 0; k < WEAVE.length; k++) I.array[n + k] = WEAVE[k] + from;
      n += WEAVE.length; stats.slabs++;
    }
    if (n) { I.clearUpdateRanges(); I.addUpdateRange(0, n); I.needsUpdate = true; }
    g.setDrawRange(0, n);
    mesh.visible = n > 0;
    stats.triangles = n / 3;
  }
  function clear() { for (const s of here) if (s) drop(s.cx, s.cz); }

  return { mesh, lay, finish, drop, clear, at, heightAt, insideAt, drawAt, fill, stats, plans: () => here.filter(Boolean), left: () => free.length };
}
