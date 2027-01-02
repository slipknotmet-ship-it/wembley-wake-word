import * as THREE from 'three';
import {
  BIOME_LEAD, BIOME_BAND, BIOME_BLEND, BIOME_WARP_A, BIOME_WARP_K, SAND_STOPS,
  LAKE_HALF_X, LAKE_HALF_Z,
} from './biome.js';
import { COVE_HALF, SWING } from './coast.js';
import { WAY_PARS, PAVING_PARS, FRONT } from './way.js';
import { BUILD, giveMatter, noiseAt } from '../engine/matter.js';
import { PUDDLE_PARS, PUDDLES } from '../engine/mirror.js';
import { LYING } from '../engine/field.js';
import { SNOW_PARS, SNOW_GLOBALS, SNOW_IS, SNOW_SUN, SNOW_GLINT } from './snow.js';
import { MIST, VEILED, LIP } from './brim.js';
import { FACE, FACE_PARS, MIRROR_RAY_PARS } from './puddleFace.js';
import { STREETS, STREET_PLAN_PARS, STREET_FACE_PARS, GRANITE, ALLEY } from './streets.js';

/**
 * world/ground.js - the photographed ground, and the GLSL twins of the biome
 * and lake fields that the ground, grass and water all share.
 *
 * GROUND_PARS has to agree exactly with biomeMix() and waterAt() in biome.js:
 * those decide where you slow down, this decides where it LOOKS as if you
 * should. tools/biome-node.mjs checks the JS side.
 */
const HALF = (BIOME_BLEND / (2 * BIOME_BAND)).toFixed(6);
const f = (v) => { const s = String(v); return s.includes('.') || s.includes('e') ? s : `${s}.0`; };

export const FIELD = {
  uLake: { value: new THREE.Vector4(0, 1e6, 0, 0) },   // centre x, centre z, 1 if it ends in the falls
  uCove: { value: 0 },                                 // 1 if it is the sea, on the right of the road, -1 on the left: coast.js
  uRoad: { value: 0 },                                 // 1 on the road through endless, where the borders have a wall and a park: way.js
  uTime: { value: 0 },
  ...LYING,                                            // uWet and uSnow, place by place
};

export const FIELD_PARS = /* glsl */`
uniform vec4 uLake;
uniform float uCove;
uniform float uRoad;
uniform float uTime;
uniform float uWet;
uniform float uSnow;
float hash2( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
float noise2( vec2 p ) {
	vec2 i = floor( p ), w = fract( p ); w = w * w * ( 3.0 - 2.0 * w );
	return mix( mix( hash2( i ), hash2( i + vec2( 1.0, 0.0 ) ), w.x ), mix( hash2( i + vec2( 0.0, 1.0 ) ), hash2( i + vec2( 1.0, 1.0 ) ), w.x ), w.y );
}
// x: biome being left, y: biome being entered, z: weight of the second.
vec3 biomeField( vec2 p ) {
	float u = max( ( - p.y - ${f(BIOME_LEAD)} + sin( p.x * ${f(BIOME_WARP_K)} ) * ${f(BIOME_WARP_A)} ) / ${f(BIOME_BAND)}, 0.0 );
	float i = floor( u + ${HALF} );
	float w = clamp( ( u - i + ${HALF} ) / ( 2.0 * ${HALF} ), 0.0, 1.0 );
	w = i < 1.0 ? 1.0 : w;
	return vec3( mod( i - 1.0 + 4.0, 4.0 ), mod( i, 4.0 ), w );
}
// Everything about the water is said in the lake's own measure: x along its near shore, y
// toward it. The sea beside the road is a lake turned by a quarter, and that is all it is.
vec2 lakeTurn( vec2 v ) { return uCove == 0.0 ? v : vec2( uCove * v.y, - uCove * v.x ); }
vec2 lakeBack( vec2 g ) { return uCove == 0.0 ? g : vec2( - uCove * g.y, uCove * g.x ); }
// Where the land begins at x: on the near side, on the far side, and how much nearer than
// that it really is, because the shore runs off at a slant there. The twin of coveField().
vec3 lakeEdge( float x ) {
	float w = sin( x / 19.0 ) * 4.0 + sin( x / 7.0 + 1.7 ) * 2.0;
	if ( uCove == 0.0 ) return vec3( ${f(LAKE_HALF_Z)} + w, ${f(LAKE_HALF_Z)} + w, 1.0 );
	float a = max( 0.0, - uCove * x - ${f(SWING.on)} ), b = max( 0.0, uCove * x - ${f(SWING.back)} ), k = 2.0 * ( a * ${f(SWING.onBy)} + b * ${f(SWING.backBy)} );
	return vec3( ${f(COVE_HALF)} + w - a * a * ${f(SWING.onBy)} - b * b * ${f(SWING.backBy)}, ${f(COVE_HALF)}, 1.0 / sqrt( 1.0 + k * k ) );
}
// Metres inside the waterline: positive in the lake, negative on the shore.
float lakeField( vec2 p ) {
	vec2 q = lakeTurn( p - uLake.xy );
	vec3 e = lakeEdge( q.x );
	return min( min( ( e.x - q.y ) * e.z, e.y + q.y ), uCove == 0.0 ? ${f(LAKE_HALF_X)} - abs( q.x ) : 1e3 );
}
`;

/** Reads the mirror (engine/mirror.js) from a point on the water or on the street. */
export const MIRROR_PARS = /* glsl */`
uniform sampler2D tMirror;
uniform mat4 uMirror;
uniform float uMirrorOn;
// What stands over this point, seen along the ray that leaves it. rgb is already
// multiplied by a: what is missing is sky, for the caller to fill in.
vec4 mirrorAt( vec3 w, vec2 bend, float lod ) {
	if ( ! MIRROR_ON ) return vec4( 0.0 );
	vec4 q = uMirror * vec4( w.x, 0.0, w.z, 1.0 );
	// Only a wave can bend this past the edge of the picture, and then the edge
	// itself is a better answer than sky.
	return textureLod( tMirror, q.xy / q.w + bend, lod ) * uMirrorOn;
}
`;

/** Rings where drops land: a slope, from one drop per cell per second or so. */
export const RAIN_PARS = /* glsl */`
vec2 rainRings( vec2 p ) {
	vec2 s = vec2( 0.0 );
	for ( int i = 0; i < 2; i ++ ) {
		vec2 g = p * ( i == 0 ? 2.1 : 3.3 ) + float( i ) * 7.7;
		vec2 c = floor( g );
		float h = hash2( c );
		float t = fract( uTime * 0.9 + h * 7.0 );
		vec2 d = fract( g ) - 0.5 - ( vec2( hash2( c + 3.1 ), hash2( c + 9.7 ) ) - 0.5 ) * 0.4;
		float r = length( d );
		float k = ( r - t * 0.45 ) * 38.0;
		s += d / max( r, 0.01 ) * sin( k ) * exp( - k * k * 0.10 ) * ( 1.0 - t ) * step( 0.25, h );
	}
	return s;
}
`;

/* ------------------------------------------------- what lies on top of what */

/**
 * THE GROUNDS. Each place has one that is everywhere (0 to 3) and one or two
 * that lie on it in drifts (4 to 8); the last three are what sidewalks and lanes
 * are laid with (streets.js, tools/bake-streets.py). `tile` is how many metres of real ground the
 * scan shows, `deep` how far its highest stone stands over its deepest gap.
 *
 *   diff.webp   colour, and in its alpha the HEIGHT (0.5 to 1: see bake notes below)
 *   nor.webp    slope x and y, roughness, and in its alpha THE SUN: 0.4 where one
 *               stone stands in another's shadow, 1 where it does not
 *
 * The sun never moves in this game - only its colour does - so the shadow every
 * pebble throws was worked out once, from the height, and costs nothing here.
 * That is also why a tile may be slid about but never turned.
 */
export const GROUNDS = [
  { name: 'forest', tile: 2.3, deep: 0.085 },
  { name: 'mountain', tile: 3.2, deep: 0.060 },
  { name: 'beach', tile: 3.4, deep: 0.034 },
  { name: 'city', tile: 3.6, deep: 0.018 },
  { name: 'moss', tile: 3.2, deep: 0.120 },
  { name: 'mud', tile: 2.6, deep: 0.050 },
  { name: 'scree', tile: 2.8, deep: 0.130 },
  { name: 'shingle', tile: 2.6, deep: 0.100 },
  { name: 'setts', tile: 2.3, deep: 0.045 },
  { name: 'brick', tile: 2.4, deep: 0.011 },
  { name: 'herring', tile: 2.4, deep: 0.011 },
  { name: 'cobble', tile: 1.9, deep: 0.050 },
];

/** One slow noise says where the drifts are. Litter and grass ask it too: see lieAt(). */
export const LIE = { size: 0.0131, off: 0.21, broad: 0.45 };
/**
 * Which second ground a place has where that noise is high and where it is low,
 * and how high or low it has to be: from nothing to all of it.
 */
export const DRIFTS = [
  { high: 4, from: 0.45, to: 0.62, low: 5, under: 0.28, all: 0.14 },   // forest: moss, and bare mud
  { high: 6, from: 0.54, to: 0.70, low: 4, under: 0.46, all: 0.30 },   // mountain: scree, and turf
  { high: 7, from: 0.76, to: 0.92, low: 2, under: -1, all: -2 },       // beach: shingle
  { high: 8, from: 0.655, to: 0.70, low: 3, under: -1, all: -2 },       // city: the old street under this one
];
/** The same noise for the CPU, 0..1: what lies at (x, z). */
export function lieAt(x, z) {
  const u = x * LIE.size + LIE.off;
  const v = z * LIE.size + LIE.off;
  return noiseAt(u, v, 2) * LIE.broad + noiseAt(u, v, 3) * (1 - LIE.broad);
}
/** How much of the second ground there is: positive for the high one, negative for the low one. */
export function driftAt(biome, x, z) {
  const d = DRIFTS[biome];
  const m = lieAt(x, z);
  const step = (a, b) => { const t = Math.min(1, Math.max(0, (m - a) / (b - a))); return t * t * (3 - 2 * t); };
  return step(d.from, d.to) - step(d.under, d.all);
}

/** 0 a phone .. 1 a desktop computer, 3 studio: how finely the relief is traced. Set by setGroundDetail(). */
const uFine = { value: 0 };
export const setGroundDetail = (d) => { uFine.value = d; };

const floats = (list) => `float[ ${list.length} ]( ${list.map((v) => f(+v.toFixed(5))).join(', ')} )`;

/**
 * What a street collects: cracks that were run full of tar, squares where the
 * road was dug up and closed again, oil under where things were parked, rubber,
 * and iron lids. Drawn here rather than laid on top, so that water stands in it,
 * snow covers it and it costs nothing anywhere else. Nothing on it can be read.
 * `px` is how many metres of road a pixel covers: an edge is never finer than that.
 */
const STREET_PARS = /* glsl */`
// The same noise with its slope, so that a line along it has one width all the way.
vec3 noiseD( vec2 p ) {
	vec2 i = floor( p ), f = fract( p ), w = f * f * ( 3.0 - 2.0 * f ), d = 6.0 * f * ( 1.0 - f );
	float a = hash2( i ), b = hash2( i + vec2( 1.0, 0.0 ) ), c = hash2( i + vec2( 0.0, 1.0 ) ), e = hash2( i + vec2( 1.0, 1.0 ) );
	return vec3( mix( mix( a, b, w.x ), mix( c, e, w.x ), w.y ), d.x * mix( b - a, e - c, w.y ), d.y * mix( c - a, e - b, w.x ) );
}
void streetMarks( vec2 p, float px, inout vec3 c, inout float high ) {
	// Where this noise passes one value is a line that wanders: a sealed crack.
	vec3 w1 = noiseD( p * vec2( 0.21, 0.12 ) ), w2 = noiseD( p * 0.83 + 5.0 ), w3 = noiseD( p * 4.1 );
	float off = abs( w1.x + 0.16 * w2.x + 0.03 * w3.x - 0.60 ) / max( length( w1.yz * vec2( 0.21, 0.12 ) + w2.yz * 0.133 + w3.yz * 0.123 ), 0.08 );
	float some = smoothstep( 0.46, 0.58, noise2( p * 0.09 + 3.0 ) );
	float tar = ( 1.0 - smoothstep( 0.024, 0.032 + px, off ) ) * 0.05 / ( 0.05 + px ) * some;
	// And one that nobody has sealed yet: thin, deep, and with its edge broken away.
	w1 = noiseD( p * 0.47 + 31.0 ); w2 = noiseD( p * 2.1 + 9.0 ); w3 = noiseD( p * 8.1 );
	float split = abs( w1.x + 0.30 * w2.x + 0.07 * w3.x - 0.68 ) / max( length( w1.yz * 0.47 + w2.yz * 0.63 + w3.yz * 0.567 ), 0.2 );
	float gap = ( 1.0 - smoothstep( 0.005, 0.012 + px, split ) ) * 0.024 / ( 0.024 + px ) * ( 1.0 - some );
	c *= 1.0 - 0.26 * ( 1.0 - smoothstep( 0.0, 0.10, split ) ) * ( 1.0 - some );

	// The big shapes, which are what you see first. Roads are laid in lanes, one year
	// this one and another year that; and every so often somebody digs a trench for a
	// pipe the length of a block and fills it in with whatever they have.
	float ax = p.x - floor( p.x / 32.0 + 0.5 ) * 32.0, lane = floor( ax / 6.0 ) + 8.0 * floor( p.x / 32.0 + 0.5 ), age = hash2( vec2( lane, floor( ( p.y + 40.0 * hash2( vec2( lane, 3.0 ) ) ) / 34.0 ) ) );
	c *= 0.80 + 0.52 * age;
	float run = floor( ( p.y + 23.0 * lane ) / 46.0 ), dug = hash2( vec2( lane + 0.5, run ) );
	if ( dug < 0.55 ) {
		float bx = abs( ax - 6.0 * floor( ax / 6.0 ) - 1.3 - 5.6 * dug - 0.05 * noise2( p * 1.7 ) ) - 0.62, az = abs( fract( ( p.y + 23.0 * lane ) / 46.0 ) - 0.5 ) * 46.0 - 17.0 - 5.0 * dug;
		float d = max( bx, az ), in_ = 1.0 - smoothstep( - px, px, d );
		c *= mix( vec3( 1.0 ), dug > 0.16 ? vec3( 0.42, 0.42, 0.45 ) : vec3( 1.38, 1.30, 1.18 ), in_ );
		high = mix( high, high * 0.5 + 0.18, in_ );
		tar = max( tar, ( 1.0 - smoothstep( 0.030, 0.050 + px, abs( d ) ) ) * 0.08 / ( 0.08 + px ) );
	}

	vec2 cell = floor( p / 5.5 );
	float h = hash2( cell + 0.5 ), h2 = hash2( cell + 17.3 ), h3 = hash2( cell + 41.9 );
	vec2 q = ( fract( p / 5.5 ) - 0.5 ) * 5.5 - ( vec2( h2, h3 ) - 0.5 ) * 2.2;
	float grit = noise2( p * 9.0 );
	if ( h < 0.30 ) {
		// Dug up and closed: newer and blacker, or older and paler, and a little lower.
		vec2 e = abs( q + ( grit - 0.5 ) * 0.05 ) - vec2( 0.55 + 0.95 * h3, 0.40 + 0.60 * h2 );
		float d = length( max( e, 0.0 ) ) + min( max( e.x, e.y ), 0.0 );
		float in_ = 1.0 - smoothstep( - px, px, d );
		c *= mix( vec3( 1.0 ), h3 > 0.45 ? vec3( 0.50, 0.50, 0.53 ) : vec3( 1.42, 1.36, 1.26 ), in_ );
		high = mix( high, high * 0.5 + 0.22, in_ );
		tar = max( tar, ( 1.0 - smoothstep( 0.035, 0.050 + px, abs( d + 0.01 ) ) ) * 0.08 / ( 0.08 + px ) );
	} else if ( h < 0.50 ) {
		float r = length( q * vec2( 1.0, 0.72 ) ) + ( noise2( p * 2.6 ) - 0.5 ) * 0.55;
		float oil = smoothstep( 0.85, 0.05, r ) * 0.75 + smoothstep( 0.20, 0.10, length( q - vec2( 0.5, 0.35 ) ) ) * 0.4;
		c *= mix( vec3( 1.0 ), vec3( 0.26, 0.25, 0.27 ), clamp( oil, 0.0, 1.0 ) );
		gR *= 1.0 - 0.45 * oil;
	} else if ( h < 0.64 ) {
		// An iron lid in its ring, studded so that nothing slips on it.
		float r = length( q );
		float in_ = 1.0 - smoothstep( 0.37 - px, 0.37 + px, r );
		float collar = 1.0 - smoothstep( 0.50, 0.53 + px, r + grit * 0.03 );
		c = mix( c, vec3( 0.155, 0.145, 0.130 ) * ( 0.75 + 0.5 * grit ), collar * 0.8 );
		vec2 s = mat2( 0.7071, 0.7071, - 0.7071, 0.7071 ) * q * 11.0;
		float fine = clamp( 1.0 - px * 26.0, 0.0, 1.0 ) * in_;
		float ring = smoothstep( 0.030, 0.012, abs( r - 0.315 ) );
		float stud = mix( smoothstep( 0.1, 0.5, sin( s.x * 3.1416 ) * sin( s.y * 3.1416 ) ), 1.0, ring );
		c = mix( c, mix( vec3( 0.034, 0.030, 0.027 ), vec3( 0.135, 0.125, 0.115 ), mix( 0.45, stud, fine ) ) * ( 0.7 + 0.5 * grit ), in_ );
		gBump.xy = mix( gBump.xy, - vec2( cos( s.x * 3.1416 ) * sin( s.y * 3.1416 ) - sin( s.x * 3.1416 ) * cos( s.y * 3.1416 ), - cos( s.x * 3.1416 ) * sin( s.y * 3.1416 ) - sin( s.x * 3.1416 ) * cos( s.y * 3.1416 ) ) * 0.34 * fine * ( 1.0 - ring ), in_ );
		gR = mix( gR, 0.36, in_ );
		high = mix( high, 0.62, in_ );
		c *= 1.0 - 0.85 * ( 1.0 - smoothstep( 0.010, 0.020 + px, abs( r - 0.385 ) ) ) * 0.03 / ( 0.03 + px );
		gSun = mix( gSun, 1.0, collar );
	} else if ( h < 0.74 ) {
		// A grating.
		vec2 e = abs( q ) - vec2( 0.24, 0.40 );
		float d = max( e.x, e.y );
		float in_ = 1.0 - smoothstep( - px, px, d );
		float slot = smoothstep( 0.16, 0.26, abs( fract( q.y * 11.0 ) - 0.5 ) ) * step( abs( q.x ), 0.185 ) * step( abs( q.y ), 0.345 );
		slot = mix( 0.45, slot, clamp( 1.0 - px * 24.0, 0.0, 1.0 ) );
		c = mix( c, mix( vec3( 0.105, 0.095, 0.085 ) * ( 0.7 + 0.6 * grit ), vec3( 0.004 ), slot ), in_ );
		gR = mix( gR, 0.42, in_ ); high = mix( high, 0.5, in_ ); gSun = mix( gSun, 1.0, in_ );
		gBump.xy *= 1.0 - 0.8 * in_;
		c *= 1.0 - 0.7 * ( 1.0 - smoothstep( 0.012, 0.024 + px, abs( d - 0.012 ) ) ) * 0.04 / ( 0.04 + px );
	} else if ( h < 0.93 ) {
		// Somebody left in a hurry.
		float a = ( h3 - 0.5 ) * 1.3;
		q = vec2( q.x * cos( a ) - q.y * sin( a ), q.x * sin( a ) + q.y * cos( a ) );
		q.x += q.y * q.y * ( h2 - 0.5 ) * 0.22;
		float two = abs( abs( q.x ) - 0.72 );
		float worn = smoothstep( 0.15, 0.75, noise2( vec2( q.x * 30.0, p.y * 1.6 ) ) * 0.6 + grit * 0.5 );
		c *= 1.0 - 0.62 * ( 1.0 - smoothstep( 0.075, 0.105 + px, two ) ) * smoothstep( 2.3, 1.2, abs( q.y ) ) * worn;
	}
	c = mix( c, vec3( 0.016, 0.016, 0.018 ), tar * 0.88 );
	gR = mix( gR, 0.34, tar );
	gBump.xy *= 1.0 - 0.7 * tar;
	c *= 1.0 - 0.88 * gap;
	high = mix( high, 0.05, max( gap, tar * 0.3 ) );
}
`;

/**
 * Lambert, but its colour and its bumps come from nine photographs, chosen by
 * where in the world the fragment is and laid over each other by their height.
 * Used by the ground plane AND the dunes, so a dune is the beach rising up
 * rather than a thing sitting on it.
 */
export function createGroundMaterial(assets) {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, dithering: true });
  const layers = assets.tex.groundD.image.depth;
  const uniforms = {
    ...FIELD,
    ...SNOW_IS,
    tGD: { value: assets.tex.groundD },
    tGN: { value: assets.tex.groundN },
    uMistC: MIST, uVeiled: VEILED,
    uFine,
    ...FACE,
    ...STREETS,
  };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNor;')
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        vec4 gw = vec4( transformed, 1.0 );
        vec3 gn = objectNormal;
        #ifdef USE_INSTANCING
          gw = instanceMatrix * gw;
          gn = inverse( transpose( mat3( instanceMatrix ) ) ) * gn;
        #endif
        vWPos = ( modelMatrix * gw ).xyz;
        vWNor = normalize( mat3( modelMatrix ) * gn );`)
      // The flat ground throws no shadow, so nothing has to keep it from shading
      // itself, and without that nudge a shadow starts exactly at the foot.
      .replace('#include <shadowmap_vertex>', /* glsl */`#include <shadowmap_vertex>
        #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0 && ! defined( USE_INSTANCING )
          vDirectionalShadowCoord[ 0 ] = directionalShadowMatrix[ 0 ] * worldPosition;
        #endif`);
    shader.fragmentShader = giveMatter(shader.fragmentShader)
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('directionalLightShadow.shadowBias', '( vWPos.y < 0.01 || gWalk > 0 ? 0.0 : directionalLightShadow.shadowBias )'))
      // What one stone takes from the next, on top of what a tree or a cloud does.
      .replace('vec3 irradiance = dotNL * directLight.color;', SNOW_SUN)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${SNOW_GLINT}`)
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec3 vWPos;
        varying vec3 vWNor;
        uniform highp sampler2DArray tGD;
        uniform highp sampler2DArray tGN;
        uniform float uFine;
        uniform vec3 uMistC; uniform float uVeiled;
        ${FIELD_PARS}
        ${LIP}
        vec3 gBump;
        vec2 gPool;             // how deep a puddle is here, and its damp rim
        vec4 gFace = vec4( 0.0 );        // and what moves its face: puddleFace.js
        float gTown = 0.0;      // whether that is a street
        int gWalk = 0;          // [streets] 1 the kerb, 2 the sidewalk, 3 a yard or an alley
        float gR, gO;           // roughness and occlusion, from the same picture as the bumps
        float gSun = 1.0;       // and whether the next stone is in the light
        ${SNOW_GLOBALS}
        ${WAY_PARS}
        ${PAVING_PARS}
        ${STREET_PLAN_PARS}
        const float gScale[ ${GROUNDS.length} ] = ${floats(GROUNDS.map((g) => 1 / g.tile))};
        const float gDeep[ ${GROUNDS.length} ] = ${floats(GROUNDS.map((g) => g.deep / g.tile))};
        const float gLast = ${f(layers - 1)};
        // upscale.js has every photograph read a good deal sharper than the small picture
        // can show, and sixteen frames put it together. Gravel is nothing but detail of
        // that size, and came out woven like cloth. It gets less than half of that.
        #ifdef texture                       // only where there is an upscaler: see upscale.js
        #undef texture
        vec4 gRead( highp sampler2DArray s, vec3 p ) { return texture( s, p, uMip * 0.6 ); }
        #define texture mipRead
        #else
        vec4 gRead( highp sampler2DArray s, vec3 p ) { return texture( s, p ); }
        #endif
        vec4 gOff; float gTurn;
        // The tile is slid somewhere else every few metres. There are two slots, and
        // a slot only ever moves while the other one is showing, so there is no seam.
        void gSlide( float n ) {
          float i = n * 7.0;
          float e = floor( i * 0.5 + 0.5 ) * 2.0, o = floor( i * 0.5 ) * 2.0 + 1.0;
          gTurn = abs( i - e );
          gOff = fract( vec4( e, e, o, o ) * vec4( 0.7549, 0.5698, 0.7549, 0.5698 ) + 0.13 );
        }
        // Colour and height (0..1) of one ground. Where two lots meet, whichever
        // stands higher wins: a stone is never cut in half or seen through.
        vec4 gLayer( int l, vec2 u, out vec2 at ) {
          vec4 a = gRead( tGD, vec3( u + gOff.xy, float( l ) ) );
          vec4 b = gRead( tGD, vec3( u + gOff.zw, float( l ) ) );
          float q = ( b.a - a.a ) * 2.0 + ( gTurn * 2.0 - 1.0 ) * 1.15;
          at = u + ( q > 0.0 ? gOff.zw : gOff.xy );
          a = mix( a, b, smoothstep( - 0.14, 0.14, q ) );
          return vec4( a.rgb, a.a * 2.0 - 1.0 );
        }
        // What lies in drifts on this ground, and how much of it. m is the slow noise.
        float gDrift( float b, float m, out int l ) {
          ${DRIFTS.map((d, i) => `${i ? 'else ' : ''}${i < 3 ? `if ( b < ${f(i + 0.5)} ) ` : ''}{ l = m > 0.5 ? ${d.high} : ${d.low}; return m > 0.5 ? smoothstep( ${f(d.from)}, ${f(d.to)}, m ) : ${d.under > 0 ? `1.0 - smoothstep( ${f(d.all)}, ${f(d.under)}, m )` : '0.0'}; }`).join('\n          ')}
        }`)
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${STREET_PARS}\n${STREET_FACE_PARS}\n${PUDDLE_PARS}\n${MIRROR_PARS}\n${MIRROR_RAY_PARS}\n${FACE_PARS}\n${SNOW_PARS}`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        {
          vec2 p = vWPos.xz;
          // How many metres of ground a pixel covers, along it and across it taken together.
          float foot = sqrt( length( dFdx( p ) ) * length( dFdy( p ) ) );
          gWide = abs( dFdx( p ) ) + abs( dFdy( p ) );       // [streets]
          // Out where the lake is deep the water lets one part in seventy through.
          // That is half the screen on a crossing, and not worth four photographs.
          float lake = lakeField( p );
          if ( vWPos.y < 0.01 && lake > 9.0 ) {
            gBump = vec3( 0.0, 0.0, 1.0 ); gPool = vec2( 0.0 ); gShine = 0.0;
            diffuseColor.rgb *= vec3( 0.06, 0.10, 0.09 );
          } else {
          float eye = distance( vWPos, cameraPosition );
          // One read says everything slow about this spot: where the drifts lie, which
          // way the ground tips, where it is bleached and where it is stained.
          vec4 st = textureLod( tNoise, p * ${f(LIE.size)} + ${f(LIE.off)}, 0.0 );
          float lie = mix( st.a, st.b, ${f(LIE.broad)} );
          float n1 = st.a, n2 = noise2( p * 1.3 + 17.0 );
          lie += ( n2 - 0.5 ) * 0.10;        // ragged, at the scale of a footstep
          gSlide( st.b );
          vec3 bf = biomeField( p );
          if ( abs( bf.x - 2.0 ) < 0.5 ) bf.z = min( 1.0, bf.z * ${f(SAND_STOPS)} );        // groundMix() in biome.js
          // The blend is ragged: leaves blow onto sand, sand drifts onto rock.
          // The noise fades out at both ends, so the crossing still takes the whole
          // width biome.js gives it instead of happening within a few paces.
          float w = clamp( bf.z + ( ( n1 - 0.5 ) * 0.7 + ( n2 - 0.5 ) * 0.35 ) * 4.0 * bf.z * ( 1.0 - bf.z ), 0.0, 1.0 );
          // A lake lies where the beach does, and its shore is beach whatever is behind it.
          float f = lake + ( n1 - 0.5 ) * 2.4;
          float shore = smoothstep( - 7.0, - 1.5, f );
          if ( abs( bf.x - 2.0 ) < 0.5 ) w = min( w, 1.0 - shore );
          else { if ( shore > 0.0 && abs( bf.y - 2.0 ) > 0.5 ) { bf.x = bf.y; bf.y = 2.0; w = 0.0; } w = max( w, shore ); }
          // Where the road has a wall, a kerb or a lawn, the ground changes on that line.
          vec3 way = wayField( p, lake );
          float front = 0.0, lawn = 0.0;
          if ( way.z > - 20.0 && way.y < 0.0 ) {
            // The sand stops at the wall, and the wind carries some of it over.
            float blown = max( 0.0, n1 * 7.0 - 4.4 + ( n2 - 0.5 ) * 2.0 );
            bf = vec3( 2.0, 3.0, 0.0 );
            w = smoothstep( blown - 0.1, blown + 0.1 + 0.25 * blown + foot, way.x );
            front = step( 0.0, way.x ) * step( way.x, ${f(FRONT + 0.3)} );
          } else if ( way.y >= 0.0 && way.y < 70.0 ) {
            bf = vec3( 3.0, 0.0, 1.0 );
            w = 1.0 - smoothstep( - 0.10 - foot, 0.10 + foot, wayPath( p.x, way.y ) + ( n2 - 0.5 ) * 0.35 - smoothstep( 20.0, 46.0, way.y ) * max( 0.0, n1 * 3.0 + n2 * 2.2 - 1.6 ) );
            lawn = 1.0 - smoothstep( 18.0, 42.0, way.y + ( n1 - 0.5 ) * 24.0 );
          }

          // [streets] Sidewalks, kerbs, and streets that were never asphalted: streets.js says where.
          vec4 kerb = vec4( - 99.0, 0.0, 0.0, 1.0 );
          int laid = 3;
          if ( ( bf.x > 2.5 || bf.y > 2.5 ) && way.y < 0.0 ) kerb = kerbAt( p );
          if ( kerb.x > - 14.0 ) {
            if ( vWPos.y > 0.0035 ) {
              float mid = abs( kerb.y - 16.0 ), alley = float( ( gPlan.x >> 16u ) & 255u ) * 0.25;
              gWalk = kerb.x < ${f(GRANITE)} ? 1 : ( alley > 0.0 && abs( kerb.z - alley ) < ${f(ALLEY)} ) || ( mid < 6.6 && abs( kerb.z - 16.0 ) < 12.0 ) ? 3 : 2;
              if ( gWalk == 1 ) p += vWNor.xz * vWPos.y;        // down the face of it
              else laid = gWalk == 3 ? 11 : 9 + int( gPlan.y & 1u );
              bf = vec3( 3.0, 3.0, 0.0 ); w = 0.0;
            } else {
              kerb.x = min( kerb.x, 0.0 );
              uint of = gPlan.y >> ( abs( kerb.y - 16.0 ) < 10.0 ? ( kerb.z > 16.0 ? 3u : 1u ) : kerb.y < 16.0 ? 5u : 7u );
              laid = ( of & 3u ) == 1u ? 11 : ( of & 3u ) == 2u ? 8 : 3;
              // Where the town ends its paving does, a stone at a time.
              if ( laid != 3 && min( gEnd.x, gEnd.y ) < 4.0 && min( gEnd.x, gEnd.y ) < 0.4 + 3.4 * noise2( p * 0.9 ) ) laid = 3;
            }
          }

          // The ground that is mostly here first. Within reach of the lens it has DEPTH:
          // the eye's ray is followed down between the stones until it meets one.
          bool two = w > 0.5;
          int la = int( ( two ? bf.y : bf.x ) + 0.5 );
          if ( la == 3 && laid != 3 && float( laid ) <= gLast ) la = laid;
          // Bricks slide along their own bond, and no seam is ever seen: see bake-streets.py.
          if ( la == 9 || la == 10 ) { vec4 s = floor( gOff * vec4( 6.0, 24.0, 6.0, 24.0 ) ); gOff = vec4( 4.0 * s.x + s.y, s.y, 4.0 * s.z + s.w, s.w ) / 24.0; }
          vec2 ua = p * gScale[ la ];
          vec3 pv = ( cameraPosition - vWPos ) / eye;
          vec2 slip = vec2( 0.0 );
          #ifndef LEAN
          float reach = 1.0 - smoothstep( ${BUILD.studio ? '18.0, 34.0' : '9.0, 17.0'}, eye );
          if ( uMatter.x > 1.5 && reach > 0.0 && ( vWPos.y < 0.01 || gWalk == 3 ) && uSnow < 0.85 ) {      // and under a foot of snow there is nothing to see
            vec2 dir = - pv.xz / max( pv.y, 0.30 ) * gDeep[ la ] * reach${BUILD.studio ? ' * 1.45' : ''};
            vec2 o = ua + ( gTurn > 0.5 ? gOff.zw : gOff.xy );
            float lod = max( 0.0, log2( foot * gScale[ la ] * float( textureSize( tGD, 0 ).x ) ) );
            int steps = 3 + int( uFine * 7.0 );
            float dt = 1.0 / float( steps ), t = 0.0, over = 0.0, was = 0.0;
            for ( int i = 0; i < ${BUILD.studio ? 24 : 10}; i ++ ) {
              if ( i >= steps ) break;
              // How far the ray still is above the ground, having come down t of the way.
              over = ( 1.0 - t ) - ( textureLod( tGD, vec3( o + dir * t, float( la ) ), lod ).a * 2.0 - 1.0 );
              if ( over < 0.0 ) break;
              was = over;
              t += dt;
            }
            if ( over < 0.0 ) t -= dt * ( - over / max( was - over, 0.001 ) );
            slip = dir * t / gScale[ la ];
          }
          #endif
          p += slip;
          ua = p * gScale[ la ];
          vec2 at; int lb = 2;
          vec4 c4 = gLayer( la, ua, at );
          int top = la;
          // Turf between the last trees and the first rocks, and scree and shingle down to the sand.
          float turf = 1.0 - smoothstep( 8.0, 30.0, abs( way.z - 192.0 ) ), loose = 1.0 - smoothstep( 4.0, 20.0, min( abs( way.z - 288.0 ), abs( way.z + 96.0 ) ) );
          if ( la < 3 ) lie += la == 0 ? 0.20 * turf : la == 1 ? 0.24 * loose - 0.26 * turf : 0.36 * loose;
          float k = gDrift( float( la ), lie, lb );
          if ( gWalk > 0 || la > 7 ) k = 0.0;
          if ( front > 0.5 && lb == 8 ) k = 0.0;      // the bricks of the front are laid whole: no old street comes up through them
          if ( lawn > 0.0 && la == 0 ) { k = max( lb == 4 ? k : 0.0, lawn ); lb = 4; }
          // The line of shells and pebbles the water leaves, a stride above where it stops.
          if ( la == 2 ) { k = max( k, smoothstep( - 3.4, - 2.3, f ) * smoothstep( 0.9, - 0.6, f ) * 0.66 ); lb = 7; }
          // On a border the smaller half keeps to its plain ground: two reads there are enough.
          k *= smoothstep( 0.5, 0.62, abs( w - 0.5 ) + 0.5 ) * ( uSnow < 0.85 ? 1.0 : 0.0 );
          #ifdef LEAN
            if ( float( lb ) > gLast ) k = 0.0;
          #endif
          float edge = 0.0;
          if ( k > 0.003 ) {
            // Stones lie on what is there; moss and mud fill the gaps between it.
            vec2 ub = p * gScale[ lb ] + gOff.yz;
            vec4 b4 = gRead( tGD, vec3( ub, float( lb ) ) );
            b4.a = b4.a * 2.0 - 1.0;
            float q = b4.a - c4.a + ( k * 2.0 - 1.0 ) * 1.2;
            edge = smoothstep( 0.5, 0.0, abs( q + 0.1 ) );
            if ( q > 0.0 ) { top = lb; at = ub; }
            c4 = mix( c4, b4, smoothstep( - 0.12, 0.12, q ) );
          }
          if ( w > 0.004 && w < 0.996 ) {
            int lc = int( ( two ? bf.x : bf.y ) + 0.5 );
            vec2 uc;
            vec4 b4 = gLayer( lc, p * gScale[ lc ], uc );
            float q = b4.a - c4.a + ( ( two ? 1.0 - w : w ) * 2.0 - 1.0 ) * 1.15;
            if ( q > 0.0 ) { top = lc; at = uc; edge = 0.0; }
            c4 = mix( c4, b4, smoothstep( - 0.16, 0.16, q ) );
          }
          vec3 c = c4.rgb;
          float high = clamp( c4.a, 0.0, 1.0 );
          // One read for the bumps, of whichever ground came out on top. On the line
          // itself the chip reads it from the wrong distance and gets its average, which
          // is flat, lit and a pixel wide. Being exact would double the cost of the ground.
          vec4 t = gRead( tGN, vec3( at, float( top ) ) );
          gBump = vec3( ( t.xy * 2.0 - 1.0 ) * 1.15, 0.0 );
          gBump.z = sqrt( max( 1.0 - dot( gBump.xy, gBump.xy ), 0.04 ) );
          gR = t.b;
          gO = 0.45 + 0.55 * smoothstep( 0.0, 0.55, high );
          gSun = ( t.a - 0.4 ) / 0.6;
          // Where one ground lies over another it casts a little shade on it.
          c *= 1.0 - 0.35 * edge * ( 1.0 - high );

          float sand = top == 2 ? 1.0 : 0.0;
          float beach = ( abs( bf.x - 2.0 ) < 0.5 ? 1.0 - w : 0.0 ) + ( abs( bf.y - 2.0 ) < 0.5 ? w : 0.0 );
          float street = ( bf.x > 2.5 ? 1.0 - w : 0.0 ) + ( bf.y > 2.5 ? w : 0.0 );
          gTown = street;

          #ifndef LEAN
          if ( top == 3 && front > 0.5 ) wayPaving( p - slip, way.x, foot * 0.75, c, high );
          else if ( top == 3 && gWalk == 0 && eye < 44.0 && way.y < 0.0 ) streetMarks( p, foot * 0.75, c, high );
          // The old paving was photographed in the sun. Under this sky, and with a street's dirt on it:
          if ( top == 8 ) c = mix( vec3( dot( c, vec3( 0.3, 0.6, 0.1 ) ) ), c, 0.62 ) * ( 0.66 + 0.30 * n2 );
          #endif

          // [streets]
          if ( gWalk > 0 ) {
            if ( gWalk > 1 && float( laid ) > gLast ) c = laidPlain( gWalk == 2, p, c, high );
            sidewalk( gWalk, kerb, p - slip, foot * 0.75, st, n2, c, high );
          } else if ( kerb.x > - 14.0 && top != 0 ) {
            if ( laid != 3 && float( laid ) > gLast ) c = laidPlain( false, p, c, high );
            roadside( laid != 3 || top == 8, kerb, p - slip, foot * 0.75, n2, c, high );      // where the asphalt is gone, its paint is too
          }

          // Stains and sun-bleaching, tens of metres across. No tile survives it.
          c *= mix( vec3( 0.72, 0.74, 0.78 ), vec3( 1.28, 1.20, 1.04 ), clamp( st.b * 0.75 + n2 * 0.25, 0.0, 1.0 ) );
          // The ground is not a table top. This tips it a few degrees this way and that.
          gBump.xy += ( st.rg - 0.5 ) * vec2( - 1.0, 1.0 ) * mix( 0.9, 0.25, street );

          // The shore: darkest where the water just was.
          float damp = max( smoothstep( - 1.7, - 0.1, f ), uWet * ( 0.55 + 0.45 * n1 ) );
          // Stone and earth go darker in the wet than sand does, and wherever
          // there is a highlight to set against it, darker still: that is the
          // whole difference between wet stone and grey stone.
          c *= mix( 1.0, sand > 0.5 || ! MATTER_ON ? 0.46 : 0.37, damp );

          // The street holds water: a little when it is dry, a lot in the rain.
          // Stones and leaf mould hold some while it rains. Sand never does.
          float open = mix( ${PUDDLES.dry.toFixed(2)}, ${PUDDLES.wet.toFixed(2)}, uWet );
          open += gDraw;      // [streets] most of it along the kerb
          float holds = smoothstep( 0.3, 0.9, street );
          if ( street < 0.3 ) {
            open = ${PUDDLES.wild.toFixed(2)};
            // They fill as the ground gets wet, and dry out from the edge.
            float full = smoothstep( 0.3, 0.9, uWet );
            open -= 0.10 * ( 1.0 - full );
            holds = full > 0.0 ? smoothstep( 0.5, 0.1, street + beach ) * smoothstep( - 2.0, - 9.0, f ) * smoothstep( 0.0, 0.3, full ) : 0.0; }
          gPool = vec2( 0.0 );
          // The lowest phones have them as well while the ground is wet, and only close by.
          if ( holds > 0.0 && vWPos.y < 0.01 && ( MATTER_ON || ( uWet > 0.3 && eye < 30.0 ) ) ) {
            // Water stands in the hollows, and what is high stands out of the water.
            gPool = puddleAt( p - slip, open - ( high - 0.45 ) * ( street < 0.3 ? 0.045 : 0.075 ) ) * holds * ( 1.0 - uSnow );
            if ( ! MATTER_ON ) gPool *= smoothstep( 0.3, 0.6, uWet ) * ( 1.0 - smoothstep( 20.0, 30.0, eye ) );
            if ( gPool.x > 0.0 ) { gFace = puddleFace( p - slip, gStand, foot ); gPool.x *= 1.0 - gFace.z; }
            // You see the bottom of it, darker and a little browner, and not a hole.
            c *= mix( 1.0, 0.50, gPool.y ) * mix( vec3( 1.0 ), mix( vec3( 0.92, 0.82, 0.66 ), vec3( 0.55 ), holds * step( 0.3, street ) ), gPool.x );
          }
          // Wet things are dark because light gets lost in them, and shiny
          // because the water has filled in what made them rough.
          float film = max( damp, gPool.y );
          gRough = mix( gR, mix( 0.15, 0.42, sand ) + gR * 0.15, film );
          gOcc = mix( gO, 1.0, film * 0.5 );
          gRough = mix( gRough, 0.05, gPool.x );
          // Loose dry stuff swallows its own shine; only what is wet or set has one.
          gShine = mix( mix( 0.75, 0.30, sand ), 1.0, film );
          // Snow fills the gaps first and lies thinnest on what stands up out of it.
          float sn = uSnow > 0.0 ? snowOver( uSnow, st, n2, high ) * smoothstep( 0.6, - 1.2, f ) * ( 1.0 - gPool.x ) : 0.0;
          if ( gLane > 0.0 ) sn *= 1.0 - 0.60 * gLane;       // [streets] wheels have been here
          if ( sn > 0.0 ) snowLie( sn, uSnow, p - slip, st, n2, foot, eye, pv, c, gBump, gRough );
          if ( gLane > 0.0 && uSnow > 0.0 ) c = mix( c, vec3( 0.185, 0.158, 0.130 ) * ( 0.65 + 0.7 * n2 ), gLane * smoothstep( 0.15, 0.55, uSnow ) * 0.78 );       // and left it brown
          gBump = mix( gBump, vec3( ( st.rg - 0.5 ) * vec2( - 1.0, 1.0 ), 1.0 ), gPool.x );
          if ( gPool.x > 0.0 ) gBump.xy *= 1.0 - gPool.x;
          gSun = mix( gSun, 1.0, max( sn * 0.7, gPool.x ) );
          // Fine relief turns to shimmer far away; let it go, and let the surface
          // grow rougher by as much as it grows smoother: that is what it looks like.
          float near = 1.0 - smoothstep( 20.0, 70.0, eye );
          gBump.xy *= near;
          gRough = mix( gRough, max( gRough, 0.62 ), ( 1.0 - near ) * ( 1.0 - film ) );
          gOcc = mix( 1.0, gOcc, near );
          // Close to, the photograph runs out of detail. The same ground at a quarter of its
          // size takes over: there is smaller grit between the grit, and it has shadows too.
          if ( MATTER_ON && eye < 9.0 ) {
            int grain = top > 8 ? 3 : top;       // [streets] a brick is not made of little bricks
            vec2 g = ( top > 8 ? p * gScale[ 3 ] : at ) * 4.3 + 0.37;
            vec4 d = textureLod( tGN, vec3( g, float( grain ) ), max( 0.0, log2( foot * gScale[ grain ] * 4.3 * float( textureSize( tGN, 0 ).x ) ) ) );
            float fine = ( 1.0 - smoothstep( 4.5, 9.0, eye ) ) * ( 1.0 - gPool.x ) * ( 1.0 - sn ) * mix( 1.0, 0.45, sand );
            gBump.xy += ( d.xy * 2.0 - 1.0 ) * 0.55 * fine;
            gSun *= mix( 1.0, 0.55 + ( d.a - 0.4 ) * 0.9, fine );
            c *= 1.0 + ( ( d.a - 0.4 ) * 0.8 - 0.26 + ( d.x - d.y ) * 0.4 ) * 0.8 * fine;
          }
          gBump.xy += vec2( - gFace.x, gFace.y ) * gPool.x;
          gRough = mix( gRough, 0.28, gFace.w * gPool.x );
          diffuseColor.rgb *= c;
          }
        }`)
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        {
          // uv ran along world x and z, and the picture's "up" is -z.
          vec3 wn = normalize( normalize( vWNor ) * max( gBump.z, 0.35 ) + vec3( gBump.x, 0.0, - gBump.y ) );
          normal = normalize( ( viewMatrix * vec4( wn, 0.0 ) ).xyz );
        }`)
      // Mirrored in display space, like the lake: that is where the sky lives.
      .replace('#include <fog_fragment>', /* glsl */`
        #ifdef USE_FOG
        {
          float deep = gPool.x;
          // [streets] No water stands on a sidewalk: it drinks it, or sheds it over the kerb. What is left is a thin
          // film, and a little more of it where the bricks have sunk. As wet as the road it would be a pond.
          float gFilm = gWalk == 1 ? 0.45 : gWalk > 1 ? 0.10 + 0.34 * smoothstep( 0.50, 0.78, noise2( vWPos.xz * 0.43 + 2.0 ) ) : 1.0;
          float hold = max( deep, MATTER_ON ? uWet * 0.75 * ( gWalk > 0 ? gFilm : vWPos.y < 0.01 ? 1.0 : 0.0 ) * ( 1.0 - uSnow ) : 0.0 );
          if ( hold > 0.01 ) {
            vec3 wn = normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz );
            vec3 pv = normalize( cameraPosition - vWPos );
            float fr = 0.03 + 0.97 * pow( 1.0 - max( dot( mix( wn, vec3( 0.0, 1.0, 0.0 ), 0.5 ), pv ), 0.0 ), ${BUILD.studio ? '3.2' : '5.0'} );
            // A film of water on rough ground shows only a long smear of what is there.
            ${BUILD.text ? BUILD.text.SHEEN : `vec4 mi = deep < 0.99 ? mirrorAt( vWPos, wn.xz * 0.10, 3.6 ) : vec4( 0.0 );
            float amt = clamp( fr * mix( 0.55, 1.55, deep ), 0.0, 0.9 ) * hold;`}
            vec3 rd = vec3( 0.0, 1.0, 0.0 );
            if ( deep > 0.01 ) {
              // Standing water. Where its face leans toward you, you look into it, and where it
              // leans away it is all sky: that is what makes a ring on it, and nothing is added.
              vec3 n = normalize( vec3( - gFace.x, 1.0, - gFace.y ) );
              rd = reflect( - pv, n );
              mi = mix( mi, mirrorRay( vWPos, rd, 6.0, gFace.w * 1.5 ), deep );
              fr += ( pow( 1.0 - clamp( dot( n, pv ), 0.06, 1.0 ), 5.0 ) - pow( 1.0 - max( pv.y, 0.06 ), 5.0 ) ) * 0.97 * deep;
              fr = clamp( fr, 0.02, 1.0 );
              amt = mix( amt, clamp( fr * ${BUILD.studio ? '1.7' : '1.55'}, 0.0, 0.9 ) * hold, deep );
            }
            // Out of town a pool has nothing standing over it, and what you see in it is
            // sky. Less than a third of it and it reads as a stain on the ground.
            amt = max( amt, ( 0.30 + 0.25 * fr ) * smoothstep( 0.35, 1.0, deep ) );
            vec3 see = mi.rgb;
            float have = mi.a;
            if ( deep > 0.01 ) {
              // Low down out there stand dark hills. What makes a pool a pool is the sky in it.
              rd.y = gTown > 0.3 ? abs( rd.y ) + 0.02 : abs( rd.y ) * 0.5 + 0.55;
              see += skyAt( normalize( rd ), 1.0 + gFace.w * 2.0 ) * ( 1.0 - mi.a );
              have = 1.0;
            }
            // Light adds up as light, not as the numbers a screen is sent.
            amt *= have > 0.0 ? 1.0 : 0.0;
            see /= max( have, 0.001 );
            // Without a mirror there is only sky in it, and a whole street of that is wet cement.
            if ( ! MATTER_ON ) amt *= 0.45;
            // The wet ground has shone with the whole sky (matter.js). Where a house stands in the water
            // there is no sky: left in, its blue lies over the lit windows and makes them pale paper.
            gl_FragColor.rgb *= 1.0 - 0.7 * deep * mi.a;
            gl_FragColor.rgb = sqrt( mix( gl_FragColor.rgb * gl_FragColor.rgb, see * see, amt * have ) );
          }
        }
        #endif
        #include <fog_fragment>
        // Beside the falls the sand runs out into the same mist as the water, and what lies past the edge, which
        // is a street, is mist altogether.
        if ( uVeiled > 0.5 && vWPos.z < - 296.0 ) {
          float d = vWPos.z - lipAt( vWPos.x ) + 7.0 * ( noise2( vWPos.xz * 0.16 + vec2( uTime * 0.06, 0.0 ) ) - 0.5 );
          gl_FragColor.rgb = mix( gl_FragColor.rgb, uMistC, max( smoothstep( 9.0, 1.0, d ), step( vWPos.z, lipAt( vWPos.x ) ) ) );
        }
        // Word for upscale.js: this is water on the move, as on the lake, and what it looked like
        // a few frames ago is no help. A puddle nobody and nothing stirs is left as sharp as it was.
        // Only when there is an upscaler to read it: straight on the screen it would be a hole,
        // and the dark violet of the page behind the game shows through.
        if ( uSay > 0.5 && gPool.x > 0.5 && ( uDrops > 0.03 || uRingN > 0 || uTrackN > 0 ) ) gl_FragColor.a = 0.0;`);
  };
  m.userData.snow = SNOW_IS.uSnowIs;       // for tools/seasons.mjs, which takes things away
  m.customProgramCacheKey = () => 'emeem-ground-photo';
  return m;
}
