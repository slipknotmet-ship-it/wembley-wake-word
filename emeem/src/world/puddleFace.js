
/**
 * world/puddleFace.js - THE FACE OF A PUDDLE: what rain, wind and feet do to still water.
 *
 * A puddle used to be glass. Now it is water, and there are four things that move it:
 *
 *   drops    A ring where each one lands, which spreads and dies. Four sizes lie over each
 *            other and cross. How hard it rains is HOW MANY there are, not how strong they
 *            are, and when it stops they get fewer for some ten seconds and then there are none.
 *   wind     Small ripples that run along with it, more of them where a gust has hold.
 *   feet     A hole where somebody has stepped, which closes, and a train of rings from it.
 *   wheels   Two strips swept nearly dry behind a car, which the water runs back into.
 *
 * NOTHING HERE IS LIGHT. All of this is the SLOPE of the water, and a slope bends what the
 * water mirrors and turns up or down how much of it mirrors at all. It never adds anything,
 * because the last time something bright went over this street it was hated, and rightly.
 *
 * What is too small for a pixel to show is not drawn as a shimmer: it goes, and the mirror
 * gets as much more blurred as the water is rough there. The second half of the answer says
 * how much.
 */

/** How many footsteps the water remembers, and how many spots along the way of a car. */
export const RINGS = 12, TRACKS = 10;
/** Seconds after which a ring from a foot is nothing any more. */
export const RING_LIFE = 2.6;
/** And the same for what a wheel leaves. */
export const TRACK_LIFE = 2.4;
/** From the middle of a car to the middle of its tyres. */
const TYRE = 0.706;

export const FACE = {
  uDrops: { value: 0 },                                       // how hard it rains on the water, 0..1
  uRings: { value: new Float32Array(RINGS * 4) },             // x, z, when, how strong
  uRingsB: { value: new Float32Array(RINGS * 4) },            // how far it may go, the length of its waves, how wide the hole is, how fast it goes
  uRingN: { value: 0 },                                       // how many of those to look at: none at all, mostly
  uTrack: { value: new Float32Array(TRACKS * 4) },            // x, z, when, how strong; 0 ends the line
  uTrackN: { value: 0 },
  uSay: { value: 0 },                                         // 1: somebody puts the picture together from several frames, and wants to be told
};

/** The four sizes of rings: how large the square is that one drop has to itself, how many drops a
 *  second, where the squares begin, and how they are turned (so that no row of them is ever seen).
 *  splash.js throws a crown up in the middle of the larger ones, by the same sum. */
export const LAYERS = [[1.13, 0.72, 0.0, 1, 0], [0.78, 0.95, 11.3, 0.80, 0.60], [0.55, 1.20, 23.9, 0.28, 0.96], [0.39, 1.50, 37.1, -0.60, 0.80]];
/** How far from the middle of its square a drop may land, both ways together. */
export const STRAY = 0.34;
const n2 = (v) => v.toFixed(2);
const layer = ([size, pace, off, c, s]) => `s += dropRings( mat2( ${n2(c)}, ${n2(s)}, ${n2(-s)}, ${n2(c)} ) * p, ${n2(size)}, ${n2(pace)}, ${n2(off)}, mat2( ${n2(c)}, ${n2(-s)}, ${n2(s)}, ${n2(c)} ), foot, lost );`;
export const HASH3 = /* glsl */`
vec3 hash3( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * vec3( 0.1031, 0.1030, 0.0973 ) ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.xxy + q.yzz ) * q.zyx ); }
`;

/** Share of it left each second once it has stopped raining: gone after about ten. */
const CALM = 1 / 9;

export const FACE_PARS = /* glsl */`
uniform float uDrops;
uniform vec4 uRings[ ${RINGS} ];
uniform vec4 uRingsB[ ${RINGS} ];
uniform int uRingN;
uniform vec4 uTrack[ ${TRACKS} ];
uniform int uTrackN;
uniform float uSay;
${HASH3}
// One drop to a square of this size, and when its ring has died another one, somewhere else
// in the square. foot is how many metres a pixel covers: see lost.
vec2 dropRings( vec2 p, float size, float pace, float off, mat2 back, float foot, inout float lost ) {
	vec2 g = p / size + off, c = floor( g );
	float T = uTime * pace + hash2( c + off ) * 13.0, n = floor( T ), t = T - n;
	vec3 r = hash3( c + mod( n, 89.0 ) * vec2( 3.71, 7.13 ) );
	float there = clamp( ( uDrops * 1.1 - r.z ) * 9.0, 0.0, 1.0 );
	float len = size * 0.118, seen = 1.0 - smoothstep( 0.28, 0.75, foot / len );
	lost += there * ( 1.0 - seen );
	if ( there * seen <= 0.0 ) return vec2( 0.0 );
	vec2 d = ( fract( g ) - 0.5 - ( r.xy - 0.5 ) * ${n2(STRAY)} ) * size;
	float q = length( d ), big = 0.55 + 0.7 * fract( r.z * 7.31 );
	// Two crests and a half. The outer one is the steepest, and it gets lower as it gets longer.
	float x = ( q - size * ( 0.015 + 0.30 * t ) ) / len;
	float a = ( 1.0 - t ) * sqrt( 1.0 - t ) * smoothstep( 0.0, 0.06, t ) * big;
	return back * d / max( q, 0.004 ) * sin( x * 6.2832 ) * exp( - x * x * ( x > 0.0 ? 3.0 : 1.1 ) ) * a * there * seen;
}
// xy: which way the water slopes here, and how steeply. z: how far it has been swept away.
// w: how rough it is besides, in ways a pixel cannot show.
// stand is how far the water stands over the ground: where it is shallow it cannot heave.
vec4 puddleFace( vec2 p, float stand, float foot ) {
	vec2 s = vec2( 0.0 );
	float lost = 0.0, hole = 0.0;
	float free = 0.25 + 0.75 * smoothstep( 0.0, 0.07, stand );
	if ( uDrops > 0.004 ) {
		${layer(LAYERS[0])}
		${layer(LAYERS[1])}
		#ifndef LEAN
		${layer(LAYERS[2])}
		if ( uMatter.x > 1.5 ) ${layer(LAYERS[3])}
		#endif
		s *= 0.31;
		lost *= 0.25;
	}
	#ifndef LEAN
	// The wind. Two sheets of fine ripples, one slower than the other, and both go its way.
	float gust = smoothstep( 0.42, 0.95, textureLod( tNoise, p * ${(1 / 74).toFixed(6)} - uWind.xy, 0.0 ).a ) * uWind.z;
	vec2 go = vec2( 0.932, 0.361 ) * uTime;
	float fine = 1.0 - smoothstep( 0.03, 0.09, foot );
	// No finer than three pixels: waves as small as a pixel do not bend what lies in the water, they grind it to sand.
	if ( uWind.z > 0.0 ) s += ( textureLod( tNoise, p * 0.31 - go * 0.085, max( 1.6, log2( foot * 79.0 ) + 1.6 ) ).rg
		+ textureLod( tNoise, p.yx * 0.19 - go.yx * 0.040, max( 1.3, log2( foot * 49.0 ) + 1.6 ) ).gr - 1.0 ) * ( 0.030 + 0.12 * gust ) * fine;
	lost += gust * ( 1.0 - fine ) * 0.3;
	#endif
	s *= free;
	for ( int i = 0; i < ${RINGS}; i ++ ) {
		if ( i >= uRingN ) break;
		vec4 a = uRings[ i ], b = uRingsB[ i ];
		float age = uTime - a.z;
		vec2 d = p - a.xy;
		float q = length( d );
		if ( a.w <= 0.0 || age < 0.0 || age > ${RING_LIFE.toFixed(1)} || q > b.x ) continue;
		// What stood there has been pushed aside, and comes back.
		float gap = b.z * ( 1.0 - age / ( 0.16 + b.z * 0.9 ) );
		if ( gap > 0.0 ) hole = max( hole, 1.0 - smoothstep( gap * 0.55, gap, q * ( 0.86 + 0.28 * noise2( p * 9.0 + a.z ) ) ) );
		float x = ( q - b.z * 0.7 - b.w * age ) / b.y;
		if ( x > 1.2 ) continue;
		float w = sin( x * 6.2832 ) * ( x > 0.0 ? exp( - x * x * 4.0 ) : exp( x * 0.75 ) );
		s += d / max( q, 0.01 ) * w * a.w * exp( - age * 1.7 ) * ( 1.0 - smoothstep( 0.72, 1.0, q / b.x ) ) * ( 1.0 - smoothstep( 0.24, 0.60, foot / b.y ) );
	}
	#ifndef LEAN
	for ( int i = 1; i < ${TRACKS}; i ++ ) {
		if ( i >= uTrackN ) break;
		vec4 a = uTrack[ i - 1 ], b = uTrack[ i ];
		vec2 ab = b.xy - a.xy, d = p - a.xy;
		float l = length( ab );
		if ( a.w * b.w <= 0.0 || l < 0.01 ) continue;
		ab /= l;
		float t = dot( d, ab ) / l, side = ab.x * d.y - ab.y * d.x;
		float off = abs( side ) - ${TYRE.toFixed(3)}, e = abs( off );
		if ( t < 0.0 || t >= 1.0 || e > 1.3 ) continue;
		float age = uTime - mix( a.z, b.z, t );
		if ( age < 0.0 || age > ${TRACK_LIFE.toFixed(1)} ) continue;
		float str = mix( a.w, b.w, t ), left = str * exp( - age * 1.5 );
		float rag = noise2( p * 7.0 ) - 0.5;
		float gap = 0.17 * ( 1.0 - age / ( 0.35 + 0.5 * str ) ) + 0.05 * rag;
		hole = max( hole, smoothstep( gap + 0.03, gap - 0.03, e ) * step( 0.0, gap ) );
		// Two low banks run away from it on either side, and in between it is all stirred up.
		float x = ( e - 0.10 - 0.42 * age ) / 0.17;
		vec2 out_ = vec2( - ab.y, ab.x ) * sign( side ) * sign( off );
		s += out_ * sin( x * 6.2832 ) * ( x > 0.0 ? exp( - x * x * 4.0 ) : exp( x * 0.8 ) ) * 0.30 * left;
		s += ( textureLod( tNoise, p * 0.9 + age * 0.05, 0.0 ).rg - 0.5 ) * 1.5 * left * smoothstep( 0.5, 0.0, e - 0.3 * age );
	}
	#endif
	return vec4( s, hole, clamp( lost, 0.0, 1.0 ) );
}
`;

/** Reads the mirror along the ray that leaves the water, and not straight up from it: so a wave
 *  pulls a lamp out into a long broken streak, as it does, and does not just shake it. `far` is
 *  how many metres off the houses are, roughly. */
export const MIRROR_RAY_PARS = /* glsl */`
vec4 mirrorRay( vec3 w, vec3 r, float far, float lod ) {
	if ( ! MIRROR_ON ) return vec4( 0.0 );
	vec4 q = uMirror * vec4( w.x + r.x * far, max( r.y, 0.02 ) * far, w.z + r.z * far, 1.0 );
	// Where the face of the water turns fast, one pixel sees a wide piece of it all at once.
	vec2 u = q.xy / q.w, z = vec2( textureSize( tMirror, 0 ) ), a = dFdx( u ) * z, b = dFdy( u ) * z;
	lod = max( lod, clamp( 0.5 * log2( max( dot( a, a ), dot( b, b ) ) + 1e-4 ) - 0.5, 0.0, 3.0 ) );
	return textureLod( tMirror, u, lod ) * uMirrorOn;
}
`;

/* ------------------------------------------------------------- the memory */

let at = 0, spot = 0;
let lastRing = -99, lastTrack = -99;

/** A ring from something that came down at (x, z). `reach` is how far the water goes from there. */
export function ringAt(now, x, z, strong, len, hole, reach, pace) {
  const a = FACE.uRings.value, b = FACE.uRingsB.value, i = at * 4;
  at = (at + 1) % RINGS;
  a[i] = x; a[i + 1] = z; a[i + 2] = now; a[i + 3] = strong;
  b[i] = reach; b[i + 1] = len; b[i + 2] = hole; b[i + 3] = pace;
  lastRing = now;
}

/** One more spot on the way of the car; strong 0 breaks the line. The newest is always the last. */
export function trackAt(now, x, z, strong, move) {
  const a = FACE.uTrack.value;
  if (move || spot === 0) {
    if (spot === TRACKS) { a.copyWithin(0, 4); spot--; }
    spot++;
  }
  const i = (spot - 1) * 4;
  a[i] = x; a[i + 1] = z; a[i + 2] = now; a[i + 3] = strong;
  lastTrack = now;
}

/** @param {number} rain how hard it rains here and now, 0..1 */
export function tickFace(dt, now, rain) {
  const d = FACE.uDrops;
  d.value = rain > d.value ? Math.min(rain, d.value + dt * 0.8) : Math.max(rain, d.value - dt * CALM);
  // The clock has gone round: nothing it remembers means anything now.
  if (now < lastRing || now < lastTrack) clearFace(true);
  FACE.uRingN.value = now - lastRing < RING_LIFE ? RINGS : 0;
  if (now - lastTrack >= TRACK_LIFE) spot = 0;
  FACE.uTrackN.value = spot > 1 ? spot : 0;
}

/** A new run: nobody has been here, and the rain has been falling for as long as you like. */
export function clearFace(keep) {
  FACE.uRings.value.fill(0);
  FACE.uTrack.value.fill(0);
  FACE.uRingN.value = FACE.uTrackN.value = 0;
  at = spot = 0;
  lastRing = lastTrack = -99;
  if (!keep) FACE.uDrops.value = 0;
}

/** For the suites. */
export const faceInfo = () => ({ drops: FACE.uDrops.value, rings: FACE.uRingN.value, tracks: FACE.uTrackN.value });
