import * as THREE from 'three';
import { WIND_DIR, WIND_PARS } from '../engine/matter.js';
import { LYING_PARS } from '../engine/field.js';

/**
 * world/snow.js - SNOW THAT LIES.
 *
 * How much there is at a place is uSnow, 0 to 1 (engine/field.js); this is what that
 * looks like. On the ground it is a depth: it fills the hollows first, then the gaps
 * between the stones, and at last there is nothing but snow with the shape the wind
 * has given it. On things it settles on what faces the sky, more of it and further
 * round the more has fallen.
 *
 * Snow is not white paint. Light goes in and comes out again a hand's breadth away,
 * so its shadows are soft and its hollows blue; the wind combs it into ripples; and
 * close to, here and there a crystal happens to face you and the sun.
 *
 * BLOWN SNOW runs along the ground when it gusts, and may never look like a light
 * crossing it. So it is made of shade: low streaks of it in the air take a little of
 * the sun from the snow beneath and blur what the wind has combed. Nothing in here
 * can make the ground brighter than the snow already is, except the crystals, and
 * those stand still.
 */
/** What fresh snow sends back of the light. Blue, because a day's snow is lit by the sky. */
export const SNOW = [0.582, 0.617, 0.677];
const v3 = (c) => `vec3( ${c.map((v) => v.toFixed(3)).join(', ')} )`;

/** For the pixel stage of the ground, before the lights... */
export const SNOW_GLOBALS = /* glsl */`
float gSnowy = 0.0;      // how much of this pixel is snow: its shadows are soft
float gGlint = 0.0;      // a crystal that faces you
uniform vec4 uSnowIs;`;
/**
 * How much of each there is: light that goes into it, crystals, snow on the wind, the
 * shape the wind gave it. All of them, always - a check takes one away and looks.
 */
export const SNOW_IS = { uSnowIs: { value: new THREE.Vector4(1, 1, 1, 1) } };
/** ...and once tNoise is known. */
export const SNOW_PARS = /* glsl */`
${WIND_PARS.replace(/uniform [^;]+;/g, '')}
// The slope of the noise at one size, in the ground's own axes, and its height.
vec3 snowWave( vec2 q, vec2 size, float foot ) {
	vec3 s = textureLod( tNoise, q * size, max( 0.0, log2( foot * max( size.x, size.y ) * float( textureSize( tNoise, 0 ).x ) ) ) ).rga;
	return vec3( s.xy - 0.5, s.z );
}
// How much of the ground here has gone under. st: the slow noise, n2: one a stride wide,
// high: how far the stone at this very spot stands up.
float snowOver( float much, vec4 st, float n2, float high ) {
	float low = st.a * 0.55 + st.b * 0.20 + n2 * 0.30 - 0.52;
	float deep = much * 1.50 - 0.58 + low * 1.15 * ( 1.0 - 0.55 * much ) - ( high - 0.3 ) * 0.34 * ( 1.0 - 0.6 * much );
	return smoothstep( 0.0, 0.20, deep );
}
// The snow itself: its colour, its shape (as the ground keeps it: x to the left, y away) and its shine.
void snowLie( float sn, float much, vec2 p, vec4 st, float n2, float foot, float eye, vec3 pv, inout vec3 c, inout vec3 bump, inout float rough ) {
	vec2 W = vec2( ${WIND_DIR.x.toFixed(4)}, ${WIND_DIR.y.toFixed(4)} ), X = vec2( - W.y, W.x );
	vec2 q = vec2( dot( p, W ), dot( p, X ) );
	// Drifts a few strides long, and across the wind the ripples it has combed into them.
	vec3 big = snowWave( p, vec2( 0.085 ), foot );
	// They wander, by a wave that is worked out: pushed about by the noise itself they show its
	// 256 steps, as the swirls of marbled paper.
	vec2 stray = 0.34 * sin( q.yx * vec2( 0.83, 0.61 ) + q.xy * vec2( 0.23, -0.31 ) + vec2( 0.0, 1.3 ) );
	vec3 rip = MATTER_ON ? snowWave( q + stray, vec2( 0.42, 0.13 ), foot ) : vec3( 0.0, 0.0, 0.5 );
	float combed = smoothstep( 0.38, 0.66, st.b * 0.5 + big.z * 0.5 );
	vec2 tip = ( st.rg - 0.5 ) * 1.1 + big.xy * 2.4;
	tip = ( tip + ( W * rip.x + X * rip.y * 0.3 ) * mix( 0.5, 2.3, combed ) ) * uSnowIs.w;
	float fine = MATTER_ON ? 1.0 - smoothstep( 5.0, 13.0, eye ) : 0.0;
	if ( fine > 0.0 ) tip += ( textureLod( tNoise, p * 1.9, max( 0.0, log2( foot * 480.0 ) ) ).rg - 0.5 ) * 0.42 * fine;
	// Where there is little of it, the stones show through as bumps.
	vec3 b = vec3( tip * vec2( - 1.0, 1.0 ), 1.0 );
	bump = mix( bump, b, clamp( sn * ( 0.35 + 0.65 * much ), 0.0, 1.0 ) );
	float hollow = clamp( ( 0.52 - big.z ) * 1.3 + ( 0.5 - rip.z ) * 0.9 * combed, 0.0, 1.0 );
	vec3 s = ${v3(SNOW)} * ( 0.93 + 0.12 * n2 ) * mix( vec3( 1.01 ), vec3( 0.72, 0.85, 1.0 ), hollow );
	// Falling snow hides the sun, and a white field in that light has no shape at all. But
	// even then it is a little brighter on the one side: where the sun would stand.
	s *= 1.0 - clamp( dot( tip, vec2( -0.766, 0.643 ) ), - 0.5, 0.5 ) * 0.34;
	#ifndef LEAN
	// What the wind has picked up. It only ever takes light away: see above.
	float air = gustAt( p );
	if ( MATTER_ON && air > 0.01 && much > 0.3 ) {
		float t = uWind.w;
		float run = textureLod( tNoise, vec2( q.x * 0.045 - t * 0.27, q.y * 0.36 + sin( q.x * 0.5 - t * 0.9 ) * 0.03 ), 1.0 ).a;
		float veil = smoothstep( 0.52, 0.80, run ) * clamp( air, 0.0, 1.0 ) * ( 1.0 - smoothstep( 24.0, 46.0, eye ) ) * smoothstep( 0.3, 0.7, much ) * uSnowIs.z;
		s *= 1.0 - vec3( 0.13, 0.10, 0.07 ) * veil;
		bump.xy *= 1.0 - 0.55 * veil * sn;
	}
	// A crystal here and there. Each is a fixed spot with a tilt of its own, never finer
	// than a pixel, and it comes and goes as you walk past it and not by itself.
	if ( MATTER_ON && eye < 17.0 ) {
		float cell = 0.011 * exp2( ceil( log2( max( foot * 1.25 / 0.011, 1.0 ) ) ) );
		vec2 g = mod( floor( p / cell ), 2048.0 );
		float h = hash2( g );
		if ( h > 0.972 ) gGlint = smoothstep( 0.972, 0.995, h ) * pow( 0.5 + 0.5 * sin( h * 9173.0 + dot( pv, vec3( 23.0, 11.0, 17.0 ) ) ), 9.0 ) * sn * ( 1.0 - smoothstep( 8.0, 17.0, eye ) ) * uSnowIs.y;
	}
	#endif
	c = mix( c, s, sn );
	rough = mix( rough, 0.62, sn );
	gSnowy = sn;
}
`;
/** Light that has gone into the snow comes out round the corner: the dark side of a ripple is not dark. */
export const SNOW_SUN = 'vec3 irradiance = mix( dotNL * gSun, saturate( dot( geometryNormal, directLight.direction ) * 0.82 + 0.13 ), gSnowy * uSnowIs.x ) * directLight.color;';
/** After the lights: a crystal sends on the sun it gets, so there is none in the shade. */
export const SNOW_GLINT = 'reflectedLight.directDiffuse *= 1.0 + 4.0 * gGlint;';

/**
 * Snow on a thing that stands up: `sn`, how much of this pixel it covers. It lies on
 * what faces the sky, and it has drifted up against the foot of whatever it is, which
 * is what makes a rock stand IN the snow. Not under an overhang, though.
 * @param {string} w world position  @param {string} n world normal, one long
 * @param {number} from  how far it has to face up to hold any, on the worst of days
 * @param {boolean|string} leaf  a crown holds it in tufts, and not in sheets; 'far': a crown that is one
 *   picture and does not know which way its needles face. There only the noise makes the tufts, and
 *   taken fine it repeats across every crown like print: so it is two, wide ones, that never meet again.
 */
export const settle = (w, n, from, leaf = false) => /* glsl */`
	vec2 sq = ${leaf ? `vec2( ( ${w}.x + ${w}.z * 0.7 ) * 0.85, ${w}.y * 1.90 + ${w}.z * 0.11 )` : `${w}.xz * 0.37 + ${w}.y * vec2( 0.21, 0.13 )`};
	float sr = textureLod( tNoise, sq, max( 0.0, log2( distance( ${w}, cameraPosition ) * ${leaf ? '0.60' : '0.17'} ) ) ).a - 0.5;
	${leaf === 'far' ? `sq = vec2( dot( ${w}, vec3( 0.193, 0.047, 0.131 ) ), dot( ${w}, vec3( -0.061, 0.431, 0.037 ) ) );
	{ float l = max( 0.0, log2( distance( ${w}, cameraPosition ) * 0.17 ) ); sr = ( textureLod( tNoise, sq, l ).a + textureLod( tNoise, sq.yx * vec2( 0.63, 1.37 ) + 0.31, l ).a - 1.0 ) * 0.85; }` : ''}
	float sAt = mix( 1.12, ${from.toFixed(2)}, sqrt( clamp( uSnow, 0.0, 1.0 ) ) );
	float sn = smoothstep( 0.0, 0.10, uSnow ) * smoothstep( sAt, sAt + ${leaf ? '0.34' : '0.24'}, ${n}.y + sr * ${leaf ? '1.0' : '0.62'} + ( vHash - 0.5 ) * 0.18 );
	${leaf ? 'sn *= 0.90;' : `sn = max( sn, smoothstep( 0.0, 0.05, uSnow * 0.20 - 0.04 + sr * 0.16 * uSnow - ${w}.y ) * smoothstep( 0.25, 0.6, uSnow ) * smoothstep( -0.35, 0.05, ${n}.y ) );`}`;
export const SNOW_ON = v3(SNOW.map((c) => c * 0.96));

/**
 * For the vertex stage of whatever grows or lies on the ground: how much is left of it
 * above the snow. Small things go under altogether; of a tall one the top looks out,
 * and now and then a dry stem stands there all winter.
 * at: where it stands, size: how big it is.
 */
export const BURY_PARS = /* glsl */`
${LYING_PARS}
float buried( vec2 at, float size ) {
	float luck = fract( at.x * 7.31 + at.y * 3.17 );
	float under = clamp( lyingAt( at ).x * 2.3 - 0.20 - 0.55 * luck, 0.0, 1.0 );
	return 1.0 - under * ( luck > 0.985 ? 0.25 : mix( 1.0, 0.75, smoothstep( 0.45, 1.0, size ) ) );
}
// What something takes from the light around it is less on snow, which lights it from below.
float shadeLeft( vec2 at ) { return 1.0 - 0.62 * smoothstep( 0.1, 0.6, lyingAt( at ).x ); }
`;
