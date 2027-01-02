import * as THREE from 'three';
import { MATTER, WIND_PARS, giveMatter } from '../engine/matter.js';
import { LYING_PARS } from '../engine/field.js';
import { FIELD, FIELD_PARS } from './ground.js';
import { bandCoord, biomeMix, FOREST, MOUNTAIN, CITY, LAKE_HALF_Z } from './biome.js';

/**
 * world/leaves.js - LEAVES COMING DOWN.
 *
 * Fourteen real leaves, each cut out of a photograph of a wood's floor
 * (tools/bake-leaves.py): maples, oaks, beeches, a birch, and the four that lie in the
 * grass anyway. Every one has a body: it curls along its rib and cups across it,
 * never twice the same, it has a duller, paler underside and a stalk.
 *
 * HOW A LEAF FALLS. A flat thing in air does one of three, and here they all are:
 *   it swings, like a pendulum without a string: tipped at the end of every swing, where it
 *     nearly stands still, and dropping fastest as it passes the middle;
 *   it spins round its own long axis, and that makes it slide off sideways;
 *   it turns round and round in a slow spiral, one shoulder to the inside.
 * Then it lies there for some seconds, quite still, and is gone again.
 *
 * HOW LARGE. In the air a blade is 24 to 30 centimetres long, a large leaf but a real one: smaller, it was
 * a speck on a phone and nobody could say what tree it was from. It lies down at the size of the
 * leaves that lie there already, and gets from one to the other on its way.
 *
 * NOTHING IS SIMULATED. Every leaf owns a place on a sheet of ground that repeats, and a
 * clock of its own; where it is follows from those two in closed form, counted BACK from the
 * moment it lands. So it lands where it was going to, it cannot slide about once it is
 * down, and not a byte is made or sent while you play. That also tells the
 * upscaler where each of them was a frame ago (engine/motion.js): the same sum, for then.
 *
 * It is one draw call. From the third level up there is a second, for their shadows: each is
 * the leaf itself, seen from the sun, and as blurred as its height makes it.
 */

/** How many could be in the air or on the ground round you, by level, and at Studio. */
const COUNT = [0, 640, 960, 1000];
const STUDIO = 1080;
const MOST = STUDIO;
/**
 * THREE COMPANIES of them. You know a leaf for what it is from two to four metres away, and from ten it
 * is a speck, so most of them fall on a strip of ground no larger than what the camera sees up close:
 *   the steady ones, evenly spaced in time and over the strip, so that there are always some;
 *   the ones that hang on until a gust comes by, and then come down together;
 *   and a few on a wide sheet all round, for the distance.
 * Metres. The strip and the sheet repeat; FAR is where the last of them is.
 */
const STRIP = [10.4, 7.6];
const SHEET = 32;
const FAR = 22;
const SHARES = [0.59, 0.33, 0.08];
/** Seconds from letting go to letting go again. */
const ROUND = 13;
/** In snow: a last few, brown ones. An oak keeps some of its leaves all winter. */
const LATE = 0.2;

/* ------------------------------------------------------------ the fourteen */
/* What tools/bake-leaves.py printed: left, bottom, wide, high on the sheet; its width over
 * its height; foot of the stalk in the cell. Then, by hand: how long the blade is, in
 * metres, how long its stalk (0: it is in the photograph), and how much it likes to curl. */
const KINDS = [
  [0.00488, 0.49318, 0.25293, 0.49545, 1.188, 0.492, 0.077, 0.128, 0.095, 0.40],   //  0 maple, yellow and green
  [0.53418, 0.50455, 0.23242, 0.48409, 1.117, 0.493, 0.151, 0.136, 0.100, 0.46],   //  1 maple, golden
  [0.77637, 0.50455, 0.17969, 0.48409, 0.864, 0.577, 0.072, 0.165, 0.085, 0.80],   //  2 maple, dry
  [0.26855, 0.49318, 0.12988, 0.49545, 0.610, 0.570, 0.032, 0.180, 0.016, 0.62],   //  3 white oak, tan
  [0.40918, 0.49318, 0.11426, 0.49545, 0.537, 0.553, 0.022, 0.172, 0.014, 0.78],   //  4 white oak, rust
  [0.00488, 0.02045, 0.12012, 0.45000, 0.621, 0.451, 0.029, 0.136, 0.016, 0.80],   //  5 beech, orange
  [0.13574, 0.02727, 0.10547, 0.44318, 0.554, 0.548, 0.019, 0.132, 0.016, 0.75],   //  6 beech, yellow
  [0.25098, 0.03636, 0.10840, 0.43409, 0.581, 0.545, 0.020, 0.118, 0.022, 0.60],   //  7 birch
  [0.49902, 0.06136, 0.11816, 0.40909, 0.672, 0.542, 0.062, 0.116, 0.022, 0.80],   //  8 cherry, red
  [0.37012, 0.04091, 0.11816, 0.42955, 0.640, 0.514, 0.015, 0.128, 0.022, 0.65],   //  9 beech, gold
  [0.62793, 0.11364, 0.07715, 0.35682, 0.503, 0.462, 0.019, 0.118, 0.0, 0.50],     // 10 to 13, the four in the grass
  [0.71582, 0.11364, 0.08496, 0.35682, 0.554, 0.494, 0.019, 0.116, 0.0, 0.50],
  [0.81152, 0.11364, 0.08887, 0.35682, 0.580, 0.445, 0.019, 0.112, 0.0, 0.35],
  [0.91113, 0.11364, 0.08203, 0.35682, 0.535, 0.518, 0.019, 0.116, 0.0, 0.45],
];
/** What falls where: sixteen tickets each for the wood, the mountain and the street. */
const TICKETS = [
  0, 0, 1, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6, 7, 9, 13,
  6, 6, 7, 7, 7, 9, 9, 10, 11, 13, 7, 6, 5, 12, 9, 7,
  0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 0, 1, 4, 5, 8, 8,
];
/**
 * ...and how many, as a share of the sheet. A FEW, HERE AND THERE, AND IN THE WOOD ONLY: one or two near enough
 * to know, now and then none. With all of the sheet it rained leaves (the owner: "waaaaay too many"), so that is for checks.
 */
const SHARE = { [FOREST]: 0.06 };
const share = (b) => SHARE[b] || 0;

/* ------------------------------------------------------------------- shape */
/** One leaf: a grid, one across and one along, and after it the stalk: two lines of points with z = 1. */
function body(across, along, stalk) {
  const at = [];
  const ix = [];
  for (let j = 0; j <= along; j++) for (let i = 0; i <= across; i++) at.push(i / across - 0.5, j / along, 0);
  for (let j = 0; j < along; j++) for (let i = 0; i < across; i++) { const a = j * (across + 1) + i; const b = a + across + 1; ix.push(a, a + 1, b, b, a + 1, b + 1); }
  const s = at.length / 3;
  for (let j = 0; j <= stalk; j++) for (const x of [-0.5, 0.5]) at.push(x, j / stalk, 1);
  for (let j = 0; j < stalk; j++) { const a = s + j * 2; ix.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setIndex(ix);
  return g;
}

/* ------------------------------------------------------------ where it is */
const n1 = (v) => { const s = String(v); return s.includes('.') || s.includes('e') ? s : `${s}.0`; };
/** How fast the gusts go over the land, in lengths of their pattern (engine/matter.js). */
const GUST = (7.5 / 74).toFixed(6);
const LEAF_PARS = /* glsl */`
attribute vec4 aSeed;          // company + when, where on its sheet, and its turn: the last are the first to go
uniform vec4 uSheet;           // which way the camera looks along the ground, how much of the turn there is, how many pixels a metre is at one metre
uniform vec4 uCell[ ${KINDS.length} ]; uniform vec4 uFoot[ ${KINDS.length} ]; uniform vec2 uGrow[ ${KINDS.length} ];
uniform vec4 uTicket[ ${TICKETS.length / 4} ];
struct Leaf {
	vec3 at, X, Y, Z;          // its middle; across it, along its rib, out of its upper face
	vec3 bend;                 // along the rib, across it, and twisted
	float size, show, left, high;    // how long; how much of it there is; seconds until it lies; how high it hangs
	float grown, cold;         // how much larger than it will be down there; does it fall on snow
	int kind, place;
	vec4 luck;
};
// k: seconds on its own clock, drift: where the gusts are, both for the moment asked about.
void leafAt( float k, vec2 drift, out Leaf f ) {
	int lot = int( aSeed.x );
	vec2 own = vec2( hash2( aSeed.yz * 311.7 ), hash2( aSeed.zy * 173.3 + 41.7 ) );
	// It lands on the stroke of its own clock. All clocks go alike, and the strokes are evenly spaced.
	float from = mix( 8.2, 9.6, own.x ), speed = mix( 0.86, 1.22, own.y );
	// It drops, and only then does the air get hold of it: y is speed * ( r + 0.12 * ( r - 3.5 )^2 ) from three and a half seconds up.
	float T = 3.5 + ( sqrt( 1.0 + 0.48 * ( from / speed - 3.5 ) ) - 1.0 ) / 0.24, lie = ${n1(ROUND - 1.5)} - T;
	float turn = ( k + T ) / ${n1(ROUND)} + fract( aSeed.x ), n = floor( turn ), age = ( turn - n ) * ${n1(ROUND)};
	vec2 q = vec2( aSeed.y * 311.7 + n * 1.7, aSeed.z * 173.3 + aSeed.w * 91.0 + n * 5.3 );
	vec4 a = vec4( hash2( q ), hash2( q + 17.31 ), hash2( q + 41.7 ), hash2( q + 73.9 ) );
	vec4 b = vec4( hash2( q + 101.3 ), hash2( q + 137.1 ), hash2( q + 167.9 ), hash2( q + 199.3 ) );
	f.luck = vec4( b.w, fract( a.w * 7.7 + b.x ), fract( b.y * 9.1 + a.z ), fract( b.z * 5.3 + a.x ) );

	// Where it comes past at the height of your eyes. The sheet repeats, so this is a spot of the world and not of the camera.
	vec2 sheet = lot < 2 ? vec2( ${STRIP.map(n1).join(', ')} ) : vec2( ${n1(SHEET)} );
	vec2 mid = cameraPosition.xz + uSheet.xy * ( lot < 2 ? sheet.y * 0.5 - 0.6 : sheet.y * 0.37 );
	vec2 spot = fract( aSeed.yz + n * vec2( 0.754878, 0.569840 ) ) * sheet, past = spot + sheet * floor( ( mid - spot ) / sheet + 0.5 ), off = past - mid;
	// Where a sheet ends they thin out, and not all of them at the same line. Here and below: a narrow line, for
	// whoever stands still would otherwise see half a leaf all the way down.
	vec2 rim = sheet * 0.5 - abs( off );
	float show = smoothstep( 0.0, 0.1, rim.x ) * smoothstep( 0.0, 0.2, rim.y - ( lot < 2 ? 2.6 : 5.0 ) * a.y * step( 0.0, dot( off, uSheet.xy ) ) );

	// Seconds until it lies, and the last of them go by more and more slowly: a soft landing.
	float tau = T - age, r = tau > 0.28 ? tau : tau > - 0.28 ? ( tau + 0.28 ) * ( tau + 0.28 ) / 1.12 : 0.0;
	// One company waits for a gust, and so does half of the last. It is asked where the gust is as they come past you, or the
	// slow ones and the quick ones would have drifted apart by then. And it is asked in numbers that stay the same to the last
	// digit while it falls (how far the wind's clock is from this one: rounded), or a leaf on the brink would flicker.
	vec2 slip = floor( fract( drift - WIND * ( ${GUST} * k ) ) * 16.0 + 0.5 ) / 16.0;
	float gust = smoothstep( 0.42, 0.95, textureLod( tNoise, past * ${(1 / 74).toFixed(6)} - slip - fract( WIND * ( ${GUST} * ( ( n - fract( aSeed.x ) ) * ${n1(ROUND)} - 2.8 ) ) ), 0.0 ).a );
	if ( lot == 1 || ( lot == 2 && own.x < 0.5 ) ) show *= step( 0.51, gust );
	// The wind has less and less hold on it toward the ground.
	float hold = 0.30 + 0.45 * b.w + 2.2 * gust, carry = hold * r * r / ( r + 1.8 );
	vec2 land = past + WIND * ( hold * 1.35 );
	// The hand and the road before it are kept clear. Between the camera and the two of them there is a line; where
	// would this one be as it comes down to that? Nearly all that would cross it there never let go.
	float deep = dot( past - cameraPosition.xz, uSheet.xy ), rt = clamp( 2.9 - 0.38 * deep, 0.3, 4.0 );       // 2.9: how high it hangs, whatever it does while you jump
	float way = abs( dot( land - WIND * ( hold * rt * rt / ( rt + 1.8 ) ) - cameraPosition.xz, vec2( - uSheet.y, uSheet.x ) ) );
	bool held = dot( uSheet.xy, uSheet.xy ) < 0.5;                       // a camera that is held up to one of them
	if ( a.x > 0.05 && ! held ) show *= max( smoothstep( 0.0, 0.05, way - mix( 0.75, 1.35, a.y ) ), smoothstep( 0.0, 0.1, deep - mix( 7.0, 8.8, a.y ) ) );

	// Nor does any let go that would come down right in front of the lens: it would be there for a whole second.
	if ( ! held ) show *= smoothstep( 0.0, 0.05, distance( past, cameraPosition.xz ) - mix( 2.0, 2.4, a.y ) );

	// What grows here, and whether it lets go of anything.
	vec3 bio = biomeField( land );
	int place = int( ( a.z < bio.z ? bio.y : bio.x ) + 0.5 );
	float much = place == ${FOREST} ? ${n1(share(FOREST))} : place == ${MOUNTAIN} ? ${n1(share(MOUNTAIN))} : place == ${CITY} ? ${n1(share(CITY))} : 0.0;
	float snow = lyingAt( land ).x;
	much *= mix( 1.0, ${n1(LATE)}, smoothstep( 0.05, 0.50, snow ) );       // bare trees by the time there is snow
	bool there = aSeed.w * uSheet.z < much && lakeField( land ) < - 0.6;
	// Over the edge of the falls nothing is to be seen yet, and nothing may say what there is.
	if ( uLake.z > 0.5 && land.y < uLake.y - ${n1(LAKE_HALF_Z + 4)} && cameraPosition.z > uLake.y - ${n1(LAKE_HALF_Z + 4)} ) there = false;
	float gone = smoothstep( T + lie, T + lie + 1.3, age );
	show *= smoothstep( 0.0, 0.7, age ) * ( 1.0 - gone );

	float settle = smoothstep( 0.0, 0.75, r );
	f.left = r;
	f.cold = step( 0.15 + 0.3 * f.luck.w, snow );
	f.kind = f.cold > 0.5 ? ( a.w < 0.2 ? 2 : a.w < 0.5 ? 3 : 4 )
		: int( uTicket[ ( place == ${FOREST} ? 0 : place == ${MOUNTAIN} ? 4 : 8 ) + int( a.w * 4.0 ) ][ int( fract( a.w * 4.0 ) * 4.0 ) ] + 0.5 );
	f.place = place;
	vec2 grow = uGrow[ f.kind ];
	float wide = uFoot[ f.kind ].x, low = uFoot[ f.kind ].w;
	// Up there it is as large as the largest of its kind, or you would not know it from the camera. Coming down, that
	// is lost over two seconds, and it lies among the others as one of them.
	f.grown = mix( 1.0, clamp( low * 2.0, 0.27, 0.30 ) / low, smoothstep( 0.0, 2.4, r ) );
	f.size = low * f.grown * mix( 0.88, 1.0, f.luck.y );
	f.show = 0.0; f.at = vec3( past.x, - 9.0, past.y ); f.high = speed * ( r + 0.12 * max( r - 3.5, 0.0 ) * max( r - 3.5, 0.0 ) ); f.bend = vec3( 0.0 );
	f.X = vec3( 1.0, 0.0, 0.0 ); f.Y = vec3( 0.0, 0.0, 1.0 ); f.Z = vec3( 0.0, 1.0, 0.0 );
	if ( ! there || show <= 0.0 ) return;

	// You run one way, and so the camera looks one way: most of them show you a face and not an edge.
	float yaw = b.x * 6.2832, spin = b.y < 0.42 ? 3.14159 : 0.0, tip = 0.0, w;
	vec2 aside = vec2( 0.0 ), D;
	float y = f.high;
	if ( b.z < 0.44 ) {
		// The pendulum.
		w = mix( 2.5, 3.9, f.luck.z );
		float s = sin( w * r + 0.5 * sin( r * 0.9 ) );
		D = normalize( vec2( cos( a.w * 40.0 ) * 0.6, sin( a.w * 40.0 ) + 1e-3 ) );
		aside = D * s * mix( 0.34, 0.72, f.luck.w ) * ( 0.85 + 0.15 * sin( r * 1.3 ) );
		y += speed * 0.72 / ( 2.0 * w ) * sin( 2.0 * w * r );
		tip = s * mix( 0.50, 0.80, f.luck.x ) + 0.45 * ( f.luck.y < 0.5 ? 1.0 : - 1.0 );
		yaw += r * ( f.luck.w - 0.5 ) * 1.2;
	} else if ( b.z < 0.74 ) {
		// Round its long axis. What is broad turns slower.
		w = mix( 5.5, 10.5, f.luck.z ) * ( wide > 0.8 ? 0.6 : 1.0 ) * ( f.luck.w < 0.5 ? 1.0 : - 1.0 );
		spin += w * r;
		yaw = ( b.x - 0.5 ) * 2.4 + ( f.luck.x < 0.5 ? 0.0 : 3.14159 );
		D = vec2( cos( yaw ), sin( yaw ) );
		aside = vec2( - D.y, D.x ) * sign( w ) * speed * 0.75 * r * r / ( r + 1.2 );
		tip = 0.22 * sin( r * 1.9 + a.w * 20.0 );
		y += speed * 0.10 / abs( w ) * sin( 2.0 * w * r );
	} else {
		// The spiral.
		w = mix( 2.4, 4.0, f.luck.z ) * ( f.luck.w < 0.5 ? 1.0 : - 1.0 );
		float s = w * r + a.w * 20.0;
		D = vec2( cos( s ), sin( s ) );
		aside = D * mix( 0.22, 0.48, f.luck.x );
		tip = mix( 0.52, 0.85, f.luck.y );
		yaw += s;
	}
	// A leaf is limp: it trembles a little all the way down.
	tip = ( tip + 0.10 * sin( r * 9.0 + a.w * 30.0 ) ) * settle;

	float c = cos( yaw ), s = sin( yaw );
	f.Y = vec3( c, 0.0, s ); f.X = vec3( - s, 0.0, c ); f.Z = vec3( 0.0, 1.0, 0.0 );
	float cs = cos( spin ), ss = sin( spin );
	vec3 X = f.X * cs - f.Z * ss; f.Z = f.X * ss + f.Z * cs; f.X = X;
	// Tipped, its upper face toward the middle of the swing.
	vec3 K = vec3( - D.y, 0.0, D.x );
	float ct = cos( tip ), st = sin( tip );
	f.X = f.X * ct + cross( K, f.X ) * st + K * dot( K, f.X ) * ( 1.0 - ct );
	f.Y = f.Y * ct + cross( K, f.Y ) * st + K * dot( K, f.Y ) * ( 1.0 - ct );
	f.Z = f.Z * ct + cross( K, f.Z ) * st + K * dot( K, f.Z ) * ( 1.0 - ct );

	// How it has dried: along the rib mostly back, across it mostly up at the sides. On the ground it lies flatter.
	f.bend = vec3( mix( - 0.42, 0.40, a.z ), mix( - 0.20, 0.75, b.w ), ( f.luck.x - 0.5 ) * 0.5 ) * grow.y * mix( 0.50, 1.0, settle );
	f.bend.xy += 0.07 * settle * sin( r * vec2( 7.0, 5.3 ) + a.w * 9.0 );

	// Whatever hangs lowest may not go through the floor.
	float under = max( abs( f.Y.y ), abs( f.X.y ) * wide ) * 0.5;
	vec2 sag = f.bend.xy * vec2( 0.5, 0.5 * wide * wide ) * ( f.Z.y > 0.0 ? 1.0 : - 1.0 );
	f.high = y;
	f.at = vec3( land.x, 0.011 + y + f.size * mix( under - min( sag.x, 0.0 ) - min( sag.y, 0.0 ), 0.35, smoothstep( 0.15, 1.2, y ) ) - 0.010 * gone, land.y );
	f.at.xz += aside - WIND * carry;

	float far = distance( cameraPosition, f.at );
	f.show = show * smoothstep( 1.5, 1.75, far )                             // and if one has swung there
		* ( 1.0 - smoothstep( ${n1(FAR - 7)}, ${n1(FAR)}, far ) );
}
// A point of it, and which way that faces. p: across -0.5 to 0.5, along 0 to 1, and 1 for the stalk.
vec3 leafPoint( Leaf f, vec3 p, out vec3 N, out vec2 uv ) {
	vec4 foot = uFoot[ f.kind ], cell = uCell[ f.kind ];
	vec3 v = cameraPosition - f.at;
	float far = length( v ); v /= far;
	float px = uSheet.w / far;                                 // pixels in a metre, there
	vec2 m = vec2( p.x * foot.x, p.y - 0.5 );                  // in lengths of the leaf
	uv = p.xy + vec2( 0.5, 0.0 );
	float len = 0.0;
	if ( p.z > 0.5 ) { m = vec2( ( foot.y - 0.5 ) * foot.x, foot.z - 0.5 ); uv = foot.yz + vec2( 0.0, 0.012 ); len = uGrow[ f.kind ].x * f.grown * ( 1.0 - smoothstep( 6.0, 9.0, far ) ); }
	float x = m.x - ( foot.y - 0.5 ) * foot.x;                 // from the rib
	float z = f.bend.x * m.y * m.y * 2.0 + f.bend.y * x * x * 2.0 + f.bend.z * x * m.y * 2.0;
	vec2 dz = vec2( f.bend.y * x * 4.0 + f.bend.z * m.y * 2.0, f.bend.x * m.y * 4.0 + f.bend.z * x * 2.0 );
	N = normalize( f.Z - f.X * dz.x - f.Y * dz.y );
	// Curled, it is not as long as it was flat.
	vec3 o = f.X * m.x * ( 1.0 - 0.45 * f.bend.y * f.bend.y * foot.x * foot.x ) + f.Y * m.y * ( 1.0 - 0.45 * f.bend.x * f.bend.x ) + f.Z * z;
	o *= f.size;
	// Seen along its edge it would be thinner than a pixel, there in one picture and gone in the next. It
	// keeps a pixel and a half: pushed apart in the one direction in which it has shrunk.
	float nv = dot( f.Z, v ), least = clamp( 1.7 / ( px * f.size * min( 1.0, foot.x + 0.2 ) ), 0.03, 0.85 );
	if ( abs( nv ) < least ) {
		vec3 e = normalize( v - f.Z * nv + f.X * 1e-4 ), up = normalize( f.Z - v * nv + f.X * 1e-4 );
		o += up * dot( f.X * m.x + f.Y * m.y, e ) * f.size * ( least - abs( nv ) ) * ( nv < 0.0 ? 1.0 : - 1.0 );
	}
	o *= max( 1.0, min( 1.7, 3.2 / ( px * f.size ) ) );        // nor is it ever smaller than three
	if ( p.z > 0.5 ) {
		// The stalk goes on as the rib does, and hangs. It is a thread, turned to face you.
		float t = p.y, droop = ( f.luck.z - 0.35 ) * 0.9 * mix( 0.25, 1.0, smoothstep( 0.0, 0.6, f.left ) );
		vec3 go = normalize( - f.Y - f.X * dz.x * 0.3 + f.Z * f.bend.x );
		vec3 s = go * t * len + ( f.X * ( f.luck.w - 0.5 ) * 0.7 - f.Z * droop ) * t * t * len;
		float thick = max( ( mix( 0.0022, 0.0013, t ) + 0.0016 * smoothstep( 0.85, 1.0, t ) ) * f.grown, 0.9 / px );
		o += s + normalize( cross( go, v ) + f.X * 1e-4 ) * p.x * thick;
		N = normalize( v + f.Z * 0.3 );
		if ( f.at.y + o.y < 0.004 ) o.y = 0.004 - f.at.y;
	}
	uv = cell.xy + uv * cell.zw;
	return f.at + o;
}
`;
/** For the patch of a built-in material: what it has declared already goes. */
const PARS = `${FIELD_PARS}${LYING_PARS}${WIND_PARS}${LEAF_PARS}`;

/* ------------------------------------------------------------- how it looks */
/** What the sun puts in at the back and what of it comes out in front. */
const THROUGH = /* glsl */`reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
	if ( MATTER_ON ) {
		float back = saturate( - dot( geometryNormal, directLight.direction ) );
		float into = saturate( - dot( geometryViewDir, directLight.direction ) );
		reflectedLight.directDiffuse += directLight.color * gDye * back * ( 1.0 + 1.5 * into * into * into * into ) * RECIPROCAL_PI;
	}`;

function leafMaterial(assets, own) {
  const m = new THREE.MeshLambertMaterial({ map: assets.tex.fallD, alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, FIELD, own);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        ${PARS}
        varying vec3 vLX, vLY, vLZ, vDye, vOdd;      // odd: how much of it there is, 1 on the stalk, how high it hangs`)
      .replace('#include <beginnormal_vertex>', /* glsl */`
        Leaf f; vec3 objectNormal; vec2 luv;
        leafAt( uTime, uWind.xy, f );
        vec3 transformed = f.show > 0.004 ? leafPoint( f, position, objectNormal, luv ) : vec3( 0.0, - 1e4, 0.0 );
        if ( f.show <= 0.004 ) { objectNormal = f.Z; luv = vec2( 0.0 ); }
        vMapUv = luv;
        vOdd = vec3( f.show, position.z, f.at.y );
        vLX = ( viewMatrix * vec4( f.X, 0.0 ) ).xyz; vLY = ( viewMatrix * vec4( f.Y, 0.0 ) ).xyz; vLZ = ( viewMatrix * vec4( objectNormal, 0.0 ) ).xyz;
        // No two of a kind are of one colour. In the street the maples have turned red.
        vDye = mix( vec3( 1.08, 0.96, 0.92 ), vec3( 0.86, 0.70, 0.80 ), f.luck.x );
        if ( f.cold > 0.5 ) vDye = mix( vec3( 0.80, 0.62, 0.52 ), vec3( 0.58, 0.44, 0.40 ), f.luck.x );
        else if ( f.place == ${CITY} ) { if ( f.kind < 3 && f.luck.y < 0.84 ) vDye = mix( vec3( 1.22, 0.24, 0.46 ), vec3( 1.28, 0.62, 0.50 ), smoothstep( 0.35, 0.85, f.luck.z ) ) * mix( 0.72, 1.08, f.luck.x ); }
        else if ( f.luck.y < 0.15 && ( f.kind == 0 || f.kind == 6 || f.kind == 7 || f.kind == 13 ) ) vDye = vec3( 0.34, 0.72, 0.85 ) * mix( 0.8, 1.05, f.luck.x );      // and some are green yet`)
      .replace('#include <begin_vertex>', '');
    s.fragmentShader = giveMatter(s.fragmentShader)
      .replace('float gShine = 1.0;', 'vec3 gDye = vec3( 0.0 );\nfloat gShine = 1.0;')
      .replace('reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );', THROUGH)
      .replace('#include <common>', '#include <common>\nvarying vec3 vLX, vLY, vLZ, vDye, vOdd;\nuniform sampler2D tLeafN; uniform float uTime; uniform float uWet; uniform float uSnow; uniform vec4 uLeafIs;')
      .replace('#include <map_fragment>', /* glsl */`
        vec4 lc = texture2D( map, vMapUv );
        vec4 ln = texture2D( tLeafN, vMapUv );              // tilt, roughness, how much light comes through
        // The edge is one pixel wide however large or small it is drawn.
        float la = vOdd.y > 0.5 ? 1.0 : clamp( ( lc.a - 0.42 ) / max( fwidth( lc.a ), 0.02 ) + 0.5, 0.0, 1.0 );
        vec3 lit = lc.rgb * vDye * 0.88;
        float lf = dot( normalize( vLZ ), normalize( vViewPosition ) );
        if ( lf < 0.0 ) {
          // Underneath it is paler, duller, and the veins stand out.
          float l = dot( lit, vec3( 0.25, 0.65, 0.10 ) );
          lit = mix( lit, l * vec3( 1.26, 1.08, 0.66 ) + 0.010, 0.38 * uLeafIs.y ) * mix( 1.0, 1.10 - 0.24 * ln.a, uLeafIs.y );
        }
        if ( vOdd.y > 0.5 ) { lit = mix( lit, vec3( 0.30, 0.17, 0.06 ), 0.45 ); ln = vec4( 0.5, 0.5, 0.6, 0.25 ); }
        lit *= mix( 1.0, 0.60, uWet );
        diffuseColor.rgb = lit;
        diffuseColor.a = la;`)
      .replace('#include <alphatest_fragment>', /* glsl */`
        #ifdef texture
          // Frames are laid over each other here: a different few pixels of a thinning one every time.
          { vec3 fp = fract( vec3( gl_FragCoord.xy, floor( mod( uTime * 60.0 + 9.0, 64.0 ) ) ) * 0.1031 ); fp += dot( fp, fp.zyx + 31.32 ); float fn = fract( ( fp.x + fp.y ) * fp.z );
            if ( la * vOdd.x <= mix( 0.06, 0.96, fn ) ) discard; diffuseColor.a = 1.0; }
        #else
          diffuseColor.a = la * vOdd.x;
          if ( diffuseColor.a < 0.12 ) discard;
        #endif`)
      .replace('#include <normal_fragment_begin>', /* glsl */`
        float side = lf < 0.0 ? - 1.0 : 1.0;
        vec3 normal = normalize( vLZ ); vec3 nonPerturbedNormal = normal;`)
      .replace('#include <normal_fragment_maps>', /* glsl */`
        if ( MATTER_ON ) {
          vec2 e = ( ln.xy * 2.0 - 1.0 ) * uLeafIs.x;
          normal = normalize( normal * sqrt( max( 0.1, 1.0 - dot( e, e ) ) ) + vLX * e.x + vLY * e.y );
          gDye = lit * vec3( 1.40, 1.10, 0.52 ) * ln.a * ln.a * 1.5 * uLeafIs.z;      // the veins are thick, and stand dark in it
        }
        normal *= side;
        gRough = clamp( mix( ln.b, mix( ln.b * 0.42 + 0.10, 0.5, smoothstep( 6.0, 16.0, vViewPosition.z ) ), uWet ) + ( side < 0.0 ? 0.14 : 0.0 ), 0.2, 1.0 );
        gShine = ( side < 0.0 ? 0.25 : 0.55 ) * uLeafIs.w;
        gOcc = 0.75 + 0.25 * smoothstep( 0.02, 0.30, vOdd.z );`)
      // The shade of a wood is the shade UNDER the crowns, and a leaf starts out up in them.
      .replace('#include <lights_pars_begin>', `#include <lights_pars_begin>
        float leafSun( vec3 w ) { return mix( cloudAt( w ), 1.0, 0.50 * smoothstep( 0.5, 6.0, vOdd.z ) ); }`)
      .replace('#include <lights_fragment_begin>', '#define cloudAt leafSun\n#include <lights_fragment_begin>\n#undef cloudAt')
      // And the sky shines through it as the sun does.
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        #ifdef USE_LIGHT_PROBES
          if ( MATTER_ON ) reflectedLight.indirectDiffuse += getLightProbeIrradiance( lightProbe, - geometryNormal ) * gDye * ( 1.05 * RECIPROCAL_PI );
        #endif`);
  };
  m.customProgramCacheKey = () => 'emeem-falling-leaves';
  return m;
}

/**
 * Its shadow: the leaf as the sun sees it, laid out on the ground. A leaf is small and the sun is not
 * a point, so up high there is next to none of it, and it gathers as the two come together.
 */
function shadeMaterial(assets, own) {
  const m = new THREE.ShadowMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, FIELD, own);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${PARS}uniform vec2 uSlant; varying vec2 vQ, vL; varying vec4 vS; flat varying vec4 vC;`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3( 0.0, 1.0, 0.0 );')
      .replace('#include <begin_vertex>', /* glsl */`
        Leaf f; leafAt( uTime, uWind.xy, f );
        vec3 transformed = vec3( 0.0, - 1e4, 0.0 );
        float blur = 0.004 + 0.021 * f.at.y, grow = f.size * 0.62 + blur;
        if ( f.show > 0.01 && f.at.y < 7.0 ) {
          vec2 q = position.xz * 2.0 * grow;
          // From this spot of the ground toward the sun until it meets the leaf.
          vec3 S = vec3( uSlant.x, 1.0, uSlant.y ), g = vec3( q.x, 0.0, q.y );
          float sz = dot( S, f.Z ); sz = ( sz < 0.0 ? - 1.0 : 1.0 ) * max( abs( sz ), 0.22 );
          vec3 o = ( g - S * dot( g, f.Z ) / sz ) / f.size;
          vL = vec2( dot( o, f.X ) / uFoot[ f.kind ].x, dot( o, f.Y ) ) + 0.5;
          vC = uCell[ f.kind ];
          vQ = position.xz * 2.0;
          float soft = clamp( blur / f.size, 0.0, 4.0 );
          vS = vec4( f.show / ( 1.0 + soft * soft * 6.0 ) * min( 1.0, abs( dot( normalize( S ), f.Z ) ) + 0.25 ), log2( max( blur / f.size * uCell[ f.kind ].w * 440.0, 1.0 ) ), smoothstep( 0.05, 0.22, soft ), f.at.y );
          transformed = vec3( f.at.x - uSlant.x * f.at.y + q.x, 0.007, f.at.z - uSlant.y * f.at.y + q.y );
        }`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vQ, vL; varying vec4 vS; flat varying vec4 vC; uniform sampler2D map; uniform float uSunny;')
      .replace('gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );', /* glsl */`
        float shape = 0.0;
        if ( vL.x > 0.0 && vL.x < 1.0 && vL.y > 0.0 && vL.y < 1.0 ) shape = textureLod( map, vC.xy + vL * vC.zw, vS.y ).a;
        float blob = exp( - dot( vQ, vQ ) * 3.2 ) - 0.04;
        float dark = mix( shape, max( blob, 0.0 ) * 1.3, vS.z ) * vS.x * uSunny;
        if ( dark < 0.004 ) discard;
        gl_FragColor = vec4( 0.0, 0.0, 0.0, dark * getShadowMask() * cloudAt( vFogDir + cameraPosition ) );`)
      .replace('#include <fog_fragment>', '');
  };
  m.customProgramCacheKey = () => 'emeem-falling-leaves-shade';
  return m;
}

/** For the upscaler: how far every point of them came across the picture since the last frame. */
function pastMaterial(own, past, { fragment, ...common }) {
  return new THREE.ShaderMaterial({
    name: 'motion of leaves', side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
    uniforms: { ...FIELD, ...own, ...common, ...past },
    vertexShader: /* glsl */`
      uniform mat4 uNow; uniform mat4 uThen; uniform vec2 uShift; uniform float uTimeThen; uniform vec4 uWindThen;
      varying vec3 vNow; varying vec3 vThen;
      ${PARS}
      void main() {
        Leaf f; vec3 N; vec2 uv;
        leafAt( uTime, uWind.xy, f );
        vNow = vThen = vec3( 0.0, 0.0, 1.0 );
        if ( f.show <= 0.004 ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }
        vec4 p = uNow * vec4( leafPoint( f, position, N, uv ), 1.0 );
        leafAt( uTimeThen, uWindThen.xy, f );
        vec4 q = uThen * vec4( leafPoint( f, position, N, uv ), 1.0 );
        vNow = p.xyw; vThen = q.xyw; p.xy += uShift * p.w; gl_Position = p;
      }`,
    fragmentShader: fragment,
  });
}

/* ----------------------------------------------------------------- the lot */

/** @param {object} assets what engine/assets.js loaded */
export function createLeaves(assets) {
  const group = new THREE.Group();
  group.name = 'leaves';
  group.userData.noMirror = true;          // too small to be missed there
  const none = { group, setTier() {}, update() {}, count: 0 };
  // A phone on the lowest level never asked for the pictures. It never had leaves either.
  if (!assets.tex.fallD || !assets.tex.fallN) return none;

  const own = {
    uSheet: { value: new THREE.Vector4(0, 0, 1, 600) },
    uCell: { value: KINDS.map((k) => new THREE.Vector4(k[0], k[1], k[2], k[3])) },
    uFoot: { value: KINDS.map((k) => new THREE.Vector4(k[4], k[5], k[6], k[7])) },
    uGrow: { value: KINDS.map((k) => new THREE.Vector2(k[8], k[9])) },
    uTicket: { value: Array.from({ length: TICKETS.length / 4 }, (_, i) => new THREE.Vector4(...TICKETS.slice(i * 4, i * 4 + 4))) },
    tLeafN: { value: assets.tex.fallN },
    // How much of each there is: relief, the other underside, light coming through, sheen. A check takes one away.
    uLeafIs: { value: new THREE.Vector4(1, 1, 1, 1) },
    uSunny: { value: 0.6 },
  };
  const seed = new Float32Array(MOST * 4);
  // Each company in the order of a sequence that leaves no gaps, in time nor over the ground, wherever you cut it off.
  const sent = [0, 0, 0];
  for (let i = 0; i < MOST; i++) {
    let c = 0;
    for (let j = 1; j < 3; j++) if (SHARES[j] * (i + 1) - sent[j] > SHARES[c] * (i + 1) - sent[c]) c = j;
    const j = ++sent[c] + c * 1000;
    seed.set([c + 0.0005 + 0.999 * ((j * 0.8191725134) % 1), (j * 0.6710436067) % 1, (j * 0.5497004779) % 1, (i + 0.5) / MOST], i * 4);
  }
  const turn = new THREE.InstancedBufferAttribute(seed, 4);
  // Folded along the rib; from the third level up it is round.
  const plain = body(2, 4, 2);
  const round = body(4, 3, 2);
  const fine = body(4, 8, 4);
  const flat = new THREE.InstancedBufferGeometry();
  const card = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  flat.setAttribute('position', card.attributes.position);
  flat.setIndex(card.index);
  for (const g of [plain, round, fine, flat]) { g.setAttribute('aSeed', turn); g.instanceCount = 0; }

  const mesh = new THREE.Mesh(plain, leafMaterial(assets, own));
  mesh.name = 'leaves falling';
  mesh.receiveShadow = true;
  const shade = new THREE.Mesh(flat, shadeMaterial(assets, { ...own, map: { value: assets.tex.fallD } }));
  shade.name = 'leaves shade';
  shade.receiveShadow = true;
  shade.renderOrder = 0.8;
  for (const o of [mesh, shade]) { o.frustumCulled = false; o.matrixAutoUpdate = false; o.visible = false; o.userData.noMirror = true; group.add(o); }

  // How large a metre is, in the pixels this is really drawn with: the upscaler draws fewer of them than you see.
  const _size = new THREE.Vector2();
  mesh.onBeforeRender = (renderer, scene, camera) => {
    const t = renderer.getRenderTarget();
    const h = t ? t.height : renderer.getDrawingBufferSize(_size).y;
    own.uSheet.value.w = h * camera.projectionMatrix.elements[5] * 0.5;
  };

  const past = { uTimeThen: { value: 0 }, uWindThen: { value: new THREE.Vector4() } };
  let twin = null;
  /** The sum itself, for a check that wants to ask the chip where they are (tools/leaves.mjs). */
  group.userData.sum = PARS;
  group.userData.sway = {
    make(common) { twin = new THREE.Mesh(mesh.geometry, pastMaterial(own, past, common)); return [{ of: mesh, twin }]; },
    get twin() { return twin; },
    drawn() { past.uTimeThen.value = FIELD.uTime.value; past.uWindThen.value.copy(MATTER.uWind.value); },
  };

  let most = 0;
  let casts = false;
  const _m = { a: 0, b: 0, w: 0 };
  /** The largest share of the sheet anybody from here to the haze could ask for. */
  function wanted(x, z) {
    let k = 0;
    for (let d = 5; d >= -25; d -= 6) {
      if (bandCoord(x, z + d) <= 0) { k = share(FOREST); break; }
      biomeMix(x, z + d, _m);
      k = Math.max(k, _m.w < 1 ? share(_m.a) : 0, _m.w > 0 ? share(_m.b) : 0);
    }
    return k;
  }
  return {
    group, mesh, shade, uniforms: own,
    /** Times as many as there are in play: a check that looks at leaves wants more than one of them to look at. */
    many: 1,
    /** How many are on the sheet now, those included that wait for a gust. */
    get count() { return mesh.visible ? mesh.geometry.instanceCount : 0; },
    setTier(level, studio) {
      most = studio ? STUDIO : COUNT[level] || 0;
      casts = studio || level > 2;
      const g = studio ? fine : level > 2 ? round : plain;
      if (mesh.geometry !== g) { mesh.geometry = g; if (twin) twin.geometry = g; }
      if (!most) mesh.visible = shade.visible = false;
    },
    /** @param {object} st state, @param {object} L look.js's answer, @param {THREE.Vector3} eye, @param {THREE.Vector3} ahead where the camera looks */
    update(st, L, eye, ahead) {
      const k = most && L && st.phase !== 'falling' && !L.gorge ? wanted(eye.x, eye.z) * (L.snow > 0.97 ? LATE * 1.5 : 1) : 0;
      mesh.visible = k > 0;
      shade.visible = k > 0 && casts;
      if (!k) return;
      const n = Math.min(most, Math.ceil(most * k * this.many) + 1);
      mesh.geometry.instanceCount = flat.instanceCount = n;
      own.uSheet.value.set(ahead.x, ahead.z, MOST / most / this.many, own.uSheet.value.w);
      // What the sun's share is of all the light there is: that is how dark a shadow can be.
      const sun = L.sunI * (0.2126 * L.sun.r + 0.7152 * L.sun.g + 0.0722 * L.sun.b) * 0.24;
      own.uSunny.value = 0.85 * sun / (sun + L.sh[0].y * 0.30 + 1e-3);
    },
  };
}
