import * as THREE from 'three';
import {
  BIOME_LEAD, BIOME_BAND, BIOME_BLEND, BIOME_WARP_A, BIOME_WARP_K,
  LAKE_HALF_X, LAKE_HALF_Z,
} from './biome.js';
import { giveMatter, noiseAt } from '../engine/matter.js';
import { PUDDLE_PARS, PUDDLES } from '../engine/mirror.js';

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
  uTime: { value: 0 },
  uWet: { value: 0 },
  uSnow: { value: 0 },
};

export const FIELD_PARS = /* glsl */`
uniform vec4 uLake;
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
// Metres inside the waterline: positive in the lake, negative on the shore.
float lakeField( vec2 p ) {
	float ox = p.x - uLake.x;
	float hz = ${f(LAKE_HALF_Z)} + sin( ox / 19.0 ) * 4.0 + sin( ox / 7.0 + 1.7 ) * 2.0;
	return min( hz - abs( p.y - uLake.y ), ${f(LAKE_HALF_X)} - abs( ox ) );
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
 * THE NINE GROUNDS. Each place has one that is everywhere (0 to 3) and one or two
 * that lie on it in drifts (4 to 8). `tile` is how many metres of real ground the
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
];

/** One slow noise says where the drifts are. Litter and grass ask it too: see lieAt(). */
const LIE = { size: 0.0131, off: 0.21, broad: 0.45 };
/**
 * Which second ground a place has where that noise is high and where it is low,
 * and how high or low it has to be: from nothing to all of it.
 */
export const DRIFTS = [
  { high: 4, from: 0.50, to: 0.66, low: 5, under: 0.30, all: 0.16 },   // forest: moss, and bare mud
  { high: 6, from: 0.56, to: 0.74, low: 4, under: 0.42, all: 0.26 },   // mountain: scree, and turf
  { high: 7, from: 0.76, to: 0.92, low: 2, under: -1, all: -2 },       // beach: shingle
  { high: 8, from: 0.80, to: 0.84, low: 3, under: -1, all: -2 },       // city: the old street under this one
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

/** 0 a phone .. 1 a desktop computer: how finely the relief is traced. Set by setGroundDetail(). */
const uFine = { value: 0 };
export const setGroundDetail = (d) => { uFine.value = d; };

const floats = (list) => `float[ ${list.length} ]( ${list.map((v) => f(+v.toFixed(5))).join(', ')} )`;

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
    tGD: { value: assets.tex.groundD },
    tGN: { value: assets.tex.groundN },
    uFine,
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
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('directionalLightShadow.shadowBias', '( vWPos.y < 0.01 ? 0.0 : directionalLightShadow.shadowBias )'))
      // What one stone takes from the next, on top of what a tree or a cloud does.
      .replace('vec3 irradiance = dotNL * directLight.color;', 'vec3 irradiance = dotNL * gSun * directLight.color;')
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec3 vWPos;
        varying vec3 vWNor;
        uniform highp sampler2DArray tGD;
        uniform highp sampler2DArray tGN;
        uniform float uFine;
        ${FIELD_PARS}
        vec3 gBump;
        vec2 gPool;             // how deep a puddle is here, and its damp rim
        float gR, gO;           // roughness and occlusion, from the same picture as the bumps
        float gSun = 1.0;       // and whether the next stone is in the light
        const float gScale[ 9 ] = ${floats(GROUNDS.map((g) => 1 / g.tile))};
        const float gDeep[ 9 ] = ${floats(GROUNDS.map((g) => g.deep / g.tile))};
        const float gLast = ${f(layers - 1)};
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
          vec4 a = texture( tGD, vec3( u + gOff.xy, float( l ) ) );
          vec4 b = texture( tGD, vec3( u + gOff.zw, float( l ) ) );
          float q = ( b.a - a.a ) * 2.0 + ( gTurn * 2.0 - 1.0 ) * 1.15;
          at = u + ( q > 0.0 ? gOff.zw : gOff.xy );
          a = mix( a, b, smoothstep( - 0.14, 0.14, q ) );
          return vec4( a.rgb, a.a * 2.0 - 1.0 );
        }
        // What lies in drifts on this ground, and how much of it. m is the slow noise.
        float gDrift( float b, float m, out int l ) {
          ${DRIFTS.map((d, i) => `${i ? 'else ' : ''}${i < 3 ? `if ( b < ${f(i + 0.5)} ) ` : ''}{ l = m > 0.5 ? ${d.high} : ${d.low}; return m > 0.5 ? smoothstep( ${f(d.from)}, ${f(d.to)}, m ) : ${d.under > 0 ? `1.0 - smoothstep( ${f(d.all)}, ${f(d.under)}, m )` : '0.0'}; }`).join('\n          ')}
        }`)
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${PUDDLE_PARS}\n${MIRROR_PARS}\n${RAIN_PARS}`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        {
          vec2 p = vWPos.xz;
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
          gSlide( st.b );
          vec3 bf = biomeField( p );
          // The blend is ragged: leaves blow onto sand, sand drifts onto rock.
          // The noise fades out at both ends, so the crossing still takes the whole
          // width biome.js gives it instead of happening within a few paces.
          float w = clamp( bf.z + ( ( n1 - 0.5 ) * 0.7 + ( n2 - 0.5 ) * 0.35 ) * 4.0 * bf.z * ( 1.0 - bf.z ), 0.0, 1.0 );
          // A lake lies where the beach does, and its shore is beach whatever is behind it.
          float f = lake + ( n1 - 0.5 ) * 2.4;
          float shore = smoothstep( - 7.0, - 1.5, f );
          if ( abs( bf.x - 2.0 ) < 0.5 ) w = min( w, 1.0 - shore );
          else { if ( shore > 0.0 && abs( bf.y - 2.0 ) > 0.5 ) { bf.x = bf.y; bf.y = 2.0; w = 0.0; } w = max( w, shore ); }

          // The ground that is mostly here first. Within reach of the lens it has DEPTH:
          // the eye's ray is followed down between the stones until it meets one.
          bool two = w > 0.5;
          int la = int( ( two ? bf.y : bf.x ) + 0.5 );
          vec2 ua = p * gScale[ la ];
          vec3 pv = ( cameraPosition - vWPos ) / eye;
          vec2 slip = vec2( 0.0 );
          #ifndef LEAN
          float reach = 1.0 - smoothstep( 9.0, 17.0, eye );
          if ( uMatter.x > 1.5 && reach > 0.0 && vWPos.y < 0.01 ) {
            vec2 dir = - pv.xz / max( pv.y, 0.30 ) * gDeep[ la ] * reach;
            vec2 o = ua + ( gTurn > 0.5 ? gOff.zw : gOff.xy );
            float lod = max( 0.0, log2( eye * gScale[ la ] * 1.1 ) );
            int steps = 3 + int( uFine * 7.0 );
            float dt = 1.0 / float( steps ), t = 0.0, over = 0.0, was = 0.0;
            for ( int i = 0; i < 10; i ++ ) {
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
          float k = gDrift( float( la ), lie, lb );
          // The line of shells and pebbles the water leaves, a stride above where it stops.
          if ( la == 2 ) { k = max( k, smoothstep( - 3.4, - 2.3, f ) * smoothstep( 0.9, - 0.6, f ) * 0.66 ); lb = 7; }
          // On a border the smaller half keeps to its plain ground: two reads there are enough.
          k *= smoothstep( 0.5, 0.62, abs( w - 0.5 ) + 0.5 );
          #ifdef LEAN
            if ( float( lb ) > gLast ) k = 0.0;
          #endif
          float edge = 0.0;
          if ( k > 0.003 ) {
            // Stones lie on what is there; moss and mud fill the gaps between it.
            vec2 ub = p * gScale[ lb ] + gOff.yz;
            vec4 b4 = texture( tGD, vec3( ub, float( lb ) ) );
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
          vec4 t = texture( tGN, vec3( at, float( top ) ) );
          gBump = vec3( ( t.xy * 2.0 - 1.0 ) * 1.15, 0.0 );
          gBump.z = sqrt( max( 1.0 - dot( gBump.xy, gBump.xy ), 0.04 ) );
          gR = t.b;
          gO = 0.45 + 0.55 * smoothstep( 0.0, 0.55, high );
          gSun = ( t.a - 0.4 ) / 0.6;
          // Where one ground lies over another it casts a little shade on it.
          c *= 1.0 - 0.35 * edge * ( 1.0 - high );

          float wood = ( bf.x < 0.5 ? 1.0 - w : 0.0 ) + ( bf.y < 0.5 ? w : 0.0 );
          float sand = top == 2 ? 1.0 : 0.0;
          float beach = ( abs( bf.x - 2.0 ) < 0.5 ? 1.0 - w : 0.0 ) + ( abs( bf.y - 2.0 ) < 0.5 ? w : 0.0 );
          float street = ( bf.x > 2.5 ? 1.0 - w : 0.0 ) + ( bf.y > 2.5 ? w : 0.0 );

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
          float holds = smoothstep( 0.3, 0.9, street );
          if ( street < 0.3 ) { open = ${PUDDLES.wild.toFixed(2)}; holds = uWet > 0.5 ? smoothstep( 0.5, 0.1, street + beach ) * smoothstep( - 2.0, - 9.0, f ) : 0.0; }
          gPool = vec2( 0.0 );
          if ( MATTER_ON && holds > 0.0 && vWPos.y < 0.01 ) {
            // Water stands in the hollows, and what is high stands out of the water.
            gPool = puddleAt( p - slip, open - ( high - 0.45 ) * 0.075 ) * holds * ( 1.0 - uSnow );
            c *= mix( 1.0, 0.50, gPool.y ) * mix( 1.0, 0.55, gPool.x );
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
          float sn = uSnow * smoothstep( 0.18, 0.52, n1 * 0.45 + n2 * 0.25 + 0.42 - high * 0.34 ) * smoothstep( 0.6, - 1.2, f );
          c = mix( c, vec3( 0.60, 0.64, 0.70 ) * ( 0.86 + 0.28 * n2 ), sn );
          gBump = mix( gBump, vec3( ( st.rg - 0.5 ) * vec2( - 1.0, 1.0 ), 1.0 ), max( sn * 0.8, gPool.x ) );
          if ( gPool.x > 0.0 ) gBump.xy *= 1.0 - gPool.x;
          gRough = mix( gRough, 0.55, sn );
          gSun = mix( gSun, 1.0, max( sn * 0.7, gPool.x ) );
          // Fine relief turns to shimmer far away; let it go, and let the surface
          // grow rougher by as much as it grows smoother: that is what it looks like.
          float near = 1.0 - smoothstep( 20.0, 70.0, eye );
          gBump.xy *= near;
          gRough = mix( gRough, max( gRough, 0.62 ), ( 1.0 - near ) * ( 1.0 - film ) );
          gOcc = mix( 1.0, gOcc, near );
          // Close to, the photograph runs out of detail and this takes over.
          if ( MATTER_ON && eye < 9.0 ) {
            vec2 gr = textureLod( tNoise, p * 2.7, max( 0.0, log2( eye * 0.9 ) ) ).rg - 0.5;
            float fine = ( 1.0 - smoothstep( 4.0, 9.0, eye ) ) * ( 1.0 - gPool.x ) * ( 1.0 - sn );
            gBump.xy += gr * mix( 1.0, 0.55, sand ) * fine;
            c *= 1.0 + ( gr.x - gr.y ) * 0.5 * fine;
            gRough = clamp( gRough + ( gr.x + gr.y ) * 0.4 * fine, 0.05, 1.0 );
          }
          if ( gPool.x > 0.0 && uWet > 0.5 ) gBump.xy += rainRings( p - slip ) * 0.16 * gPool.x * ( 1.0 - smoothstep( 8.0, 26.0, eye ) );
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
          float hold = max( gPool.x, uWet * 0.75 * step( vWPos.y, 0.01 ) * ( 1.0 - uSnow ) );
          if ( MATTER_ON && hold > 0.01 ) {
            vec3 wn = normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz );
            vec3 pv = normalize( cameraPosition - vWPos );
            float deep = gPool.x;
            float fr = 0.03 + 0.97 * pow( 1.0 - max( dot( mix( wn, vec3( 0.0, 1.0, 0.0 ), 0.5 ), pv ), 0.0 ), 5.0 );
            // A film of water on rough ground shows only a long smear of what is there.
            vec4 mi = mirrorAt( vWPos, wn.xz * mix( 0.10, 0.05, deep ), mix( 3.6, 0.0, deep ) );
            float amt = clamp( fr * mix( 0.55, 1.55, deep ), 0.0, 0.9 ) * hold;
            vec3 see = mi.rgb;
            float have = mi.a;
            if ( deep > 0.01 ) {
              vec3 rd = reflect( - pv, normalize( vec3( wn.x * 0.35, 1.0, wn.z * 0.35 ) ) );
              rd.y = abs( rd.y ) + 0.02;
              see += skyAt( normalize( rd ), 1.0 ) * ( 1.0 - mi.a );
              have = 1.0;
            }
            // Light adds up as light, not as the numbers a screen is sent.
            amt *= have > 0.0 ? 1.0 : 0.0;
            see /= max( have, 0.001 );
            gl_FragColor.rgb = sqrt( mix( gl_FragColor.rgb * gl_FragColor.rgb, see * see, amt * have ) );
          }
        }
        #endif
        #include <fog_fragment>`);
  };
  m.customProgramCacheKey = () => 'emeem-ground-photo';
  return m;
}
