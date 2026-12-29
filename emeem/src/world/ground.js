import * as THREE from 'three';
import {
  BIOME_LEAD, BIOME_BAND, BIOME_BLEND, BIOME_WARP_A, BIOME_WARP_K,
  LAKE_HALF_X, LAKE_HALF_Z,
} from './biome.js';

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

/**
 * Lambert, but its colour and its bumps come from four photographs blended by
 * where in the world the fragment is. Used by the ground plane AND the dunes,
 * so a dune is the beach rising up rather than a thing sitting on it.
 */
export function createGroundMaterial(assets) {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, dithering: true });
  const uniforms = {
    ...FIELD,
    tGD: { value: assets.tex.groundD },
    tGN: { value: assets.tex.groundN },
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
        vWNor = normalize( mat3( modelMatrix ) * gn );`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec3 vWPos;
        varying vec3 vWNor;
        uniform highp sampler2DArray tGD;
        uniform highp sampler2DArray tGN;
        ${FIELD_PARS}
        vec3 gBump;
        const float gScale[ 4 ] = float[ 4 ]( 0.36, 0.30, 0.26, 0.22 );
        // Two looks at each photograph, turned and scaled against each other and
        // mixed by a slow noise: that is what hides the tile.
        vec3 gLayer( int l, vec2 p, float n, out vec3 b ) {
          float s = gScale[ l ];
          vec2 u = p * s;
          vec2 v = mat2( 0.788, 0.616, - 0.616, 0.788 ) * p * s * 0.43 + 0.37;
          float k = smoothstep( 0.34, 0.66, n );
          vec3 c = mix( texture( tGD, vec3( u, float( l ) ) ).rgb, texture( tGD, vec3( v, float( l ) ) ).rgb, k );
          b = texture( tGN, vec3( u, float( l ) ) ).xyz * 2.0 - 1.0;
          return c;
        }`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        {
          vec2 p = vWPos.xz;
          float n1 = noise2( p * 0.21 );
          float n2 = noise2( p * 1.3 + 17.0 );
          float n3 = noise2( p * 0.045 + 5.0 );
          vec3 bf = biomeField( p );
          // The blend is ragged: leaves blow onto sand, sand drifts onto rock.
          // The noise fades out at both ends, so the crossing still takes the whole
          // width biome.js gives it instead of happening within a few paces.
          float w = clamp( bf.z + ( ( n1 - 0.5 ) * 0.7 + ( n2 - 0.5 ) * 0.35 ) * 4.0 * bf.z * ( 1.0 - bf.z ), 0.0, 1.0 );
          vec3 ba = vec3( 0.0, 0.0, 1.0 ), bb = ba;
          vec3 c = vec3( 0.0 );
          if ( w < 0.996 ) c += gLayer( int( bf.x + 0.5 ), p, n1, ba ) * ( 1.0 - w );
          if ( w > 0.004 ) c += gLayer( int( bf.y + 0.5 ), p, n1, bb ) * w;
          gBump = mix( ba, bb, w );
          c *= 0.80 + 0.42 * n3;
          // Moss and thatch where the grass grows (the same patches grass.js
          // plants), so the floor does not change colour where the tufts stop.
          float wood = ( bf.x < 0.5 ? 1.0 - w : 0.0 ) + ( bf.y < 0.5 ? w : 0.0 );
          float peak = ( abs( bf.x - 1.0 ) < 0.5 ? 1.0 - w : 0.0 ) + ( abs( bf.y - 1.0 ) < 0.5 ? w : 0.0 );
          float moss = smoothstep( 0.28, 0.66, noise2( p * 0.16 + 3.0 ) + ( n2 - 0.5 ) * 0.42 );
          float lumi = dot( c, vec3( 0.3, 0.6, 0.1 ) );
          c = mix( c, c * vec3( 0.66, 0.62, 0.55 ), wood );
          c = mix( c, lumi * vec3( 0.56, 0.72, 0.27 ), moss * ( 0.62 * wood + 0.40 * peak ) );

          // The shore: gravel and wet sand, darkest where the water just was.
          float f = lakeField( p ) + ( n1 - 0.5 ) * 2.4;
          float shore = smoothstep( - 7.0, - 1.5, f );
          if ( shore > 0.0 ) {
            vec3 sb;
            vec3 sc = gLayer( 2, p, n1, sb ) * vec3( 0.80, 0.78, 0.74 );
            c = mix( c, sc, shore );
            gBump = mix( gBump, sb, shore );
          }
          float damp = max( smoothstep( - 1.7, - 0.1, f ), uWet * ( 0.55 + 0.45 * n1 ) );
          c *= mix( 1.0, 0.46, damp );

          float sn = uSnow * smoothstep( 0.18, 0.52, n1 * 0.55 + n2 * 0.25 + 0.30 ) * smoothstep( 0.6, - 1.2, f );
          c = mix( c, vec3( 0.60, 0.64, 0.70 ) * ( 0.86 + 0.28 * n2 ), sn );
          gBump = mix( gBump, vec3( 0.0, 0.0, 1.0 ), sn * 0.75 );
          // Fine relief turns to shimmer far away; let it go.
          float near = 1.0 - smoothstep( 18.0, 60.0, distance( vWPos, cameraPosition ) );
          gBump.xy *= near;
          diffuseColor.rgb *= c;
        }`)
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        {
          // uv ran along world x and z, and the picture's "up" is -z.
          vec3 wn = normalize( normalize( vWNor ) * max( gBump.z, 0.35 ) + vec3( gBump.x, 0.0, - gBump.y ) );
          normal = normalize( ( viewMatrix * vec4( wn, 0.0 ) ).xyz );
        }`);
  };
  m.customProgramCacheKey = () => 'emeem-ground-photo';
  return m;
}
