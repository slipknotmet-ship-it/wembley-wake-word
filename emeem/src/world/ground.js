import * as THREE from 'three';
import {
  BIOME_LEAD, BIOME_BAND, BIOME_BLEND, BIOME_WARP_A, BIOME_WARP_K,
  LAKE_HALF_X, LAKE_HALF_Z,
} from './biome.js';
import { giveMatter } from '../engine/matter.js';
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
        vWNor = normalize( mat3( modelMatrix ) * gn );`)
      // The flat ground throws no shadow, so nothing has to keep it from shading
      // itself, and without that nudge a shadow starts exactly at the foot.
      .replace('#include <shadowmap_vertex>', /* glsl */`#include <shadowmap_vertex>
        #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0 && ! defined( USE_INSTANCING )
          vDirectionalShadowCoord[ 0 ] = directionalShadowMatrix[ 0 ] * worldPosition;
        #endif`);
    shader.fragmentShader = giveMatter(shader.fragmentShader)
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('directionalLightShadow.shadowBias', '( vWPos.y < 0.01 ? 0.0 : directionalLightShadow.shadowBias )'))
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec3 vWPos;
        varying vec3 vWNor;
        uniform highp sampler2DArray tGD;
        uniform highp sampler2DArray tGN;
        ${FIELD_PARS}
        vec3 gBump;
        vec2 gPool;             // how deep a puddle is here, and its damp rim
        float gR, gO;           // roughness and occlusion, from the same picture as the bumps
        const float gScale[ 4 ] = float[ 4 ]( 0.36, 0.30, 0.26, 0.22 );
        // Two looks at each photograph, turned and scaled against each other and
        // mixed by a slow noise: that is what hides the tile.
        vec3 gLayer( int l, vec2 p, float n, out vec3 b ) {
          float s = gScale[ l ];
          vec2 u = p * s;
          vec2 v = mat2( 0.788, 0.616, - 0.616, 0.788 ) * p * s * 0.43 + 0.37;
          float k = smoothstep( 0.34, 0.66, n );
          vec3 c = mix( texture( tGD, vec3( u, float( l ) ) ).rgb, texture( tGD, vec3( v, float( l ) ) ).rgb, k );
          #ifdef LEAN
            b = texture( tGN, vec3( u, float( l ) ) ).xyz * 2.0 - 1.0;
            b.z = 1.0; gR = 1.0; gO = 1.0;
          #else
          // The bumps follow whichever look is on top, or the light would fall on
          // stones that are not the ones you see. One read, not two, so the
          // relief dips for an instant where they change over. Sand is all ripples and
          // no stones: there one look will do, and a change of size would show.
          // On the line itself the chip reads the picture from the wrong distance,
          // and gets its average. Everything has faded to that by then, so nobody
          // sees it - and being exact about it would double the cost of the ground.
          bool far = k > 0.5 && l != 2;
          vec4 t = texture( tGN, vec3( far ? v : u, float( l ) ) );
          float sure = l == 2 ? 1.0 : min( abs( k - 0.5 ) * 3.4, 1.0 );
          b = vec3( t.xy * 2.0 - 1.0, 0.0 );
          if ( far ) b.xy = b.xy * mat2( 0.788, - 0.616, 0.616, 0.788 );
          b.xy *= l == 2 ? 1.45 : sure * 1.25;
          b.z = sqrt( max( 1.0 - dot( b.xy, b.xy ), 0.01 ) );
          gR = mix( 0.82, t.b, sure ); gO = mix( 0.85, t.a, sure );
          #endif
          return c;
        }`)
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${PUDDLE_PARS}\n${MIRROR_PARS}\n${RAIN_PARS}`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        {
          vec2 p = vWPos.xz;
          // Out where the lake is deep the water lets one part in seventy through.
          // That is half the screen on a crossing, and not worth four photographs.
          if ( vWPos.y < 0.01 && lakeField( p ) > 9.0 ) {
            gBump = vec3( 0.0, 0.0, 1.0 ); gPool = vec2( 0.0 ); gShine = 0.0;
            diffuseColor.rgb *= vec3( 0.06, 0.10, 0.09 );
          } else {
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
          float ro = 0.0, oc = 0.0;
          if ( w < 0.996 ) c += gLayer( int( bf.x + 0.5 ), p, n1, ba ) * ( 1.0 - w ), ro += gR * ( 1.0 - w ), oc += gO * ( 1.0 - w );
          if ( w > 0.004 ) c += gLayer( int( bf.y + 0.5 ), p, n1, bb ) * w, ro += gR * w, oc += gO * w;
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
            ro = mix( ro, gR, shore ); oc = mix( oc, gO, shore );
          }
          float damp = max( smoothstep( - 1.7, - 0.1, f ), uWet * ( 0.55 + 0.45 * n1 ) );
          float sand = ( abs( bf.x - 2.0 ) < 0.5 ? 1.0 - w : 0.0 ) + ( abs( bf.y - 2.0 ) < 0.5 ? w : 0.0 );
          // Stone and earth go darker in the wet than sand does, and wherever
          // there is a highlight to set against it, darker still: that is the
          // whole difference between wet stone and grey stone.
          c *= mix( 1.0, sand > 0.5 || ! MATTER_ON ? 0.46 : 0.37, damp );

          // Stains and sun-bleaching, tens of metres across. No tile survives it.
          float broad = 0.5;
          if ( MATTER_ON ) {
            vec2 st = textureLod( tNoise, p * 0.0131 + 0.21, 0.0 ).ba;
            broad = st.x;
            c *= mix( vec3( 0.84, 0.85, 0.87 ), vec3( 1.18, 1.13, 1.03 ), st.x * 0.7 + st.y * 0.3 );
          }

          // The street holds water: a little when it is dry, a lot in the rain.
          // Stones and leaf mould hold some while it rains. Sand never does.
          float street = ( bf.x > 2.5 ? 1.0 - w : 0.0 ) + ( bf.y > 2.5 ? w : 0.0 );
          float open = mix( ${PUDDLES.dry.toFixed(2)}, ${PUDDLES.wet.toFixed(2)}, uWet );
          float holds = smoothstep( 0.3, 0.9, street );
          if ( street < 0.3 ) { open = ${PUDDLES.wild.toFixed(2)}; holds = uWet > 0.5 ? smoothstep( 0.5, 0.1, street + sand ) * smoothstep( - 2.0, - 9.0, f ) : 0.0; }
          gPool = vec2( 0.0 );
          if ( MATTER_ON && holds > 0.0 && vWPos.y < 0.01 ) {
            gPool = puddleAt( p, open ) * holds * ( 1.0 - uSnow );
            c *= mix( 1.0, 0.50, gPool.y ) * mix( 1.0, 0.55, gPool.x );
          }
          // Wet things are dark because light gets lost in them, and shiny
          // because the water has filled in what made them rough.
          float film = max( damp, gPool.y );
          gRough = mix( ro, mix( 0.15, 0.42, sand ) + ro * 0.15, film );
          gOcc = mix( oc, 1.0, film * 0.5 );
          gRough = mix( gRough, 0.05, gPool.x );
          // Loose dry stuff swallows its own shine; only what is wet or set has one.
          gShine = mix( mix( 0.75, 0.30, sand ), 1.0, film );
          float sn = uSnow * smoothstep( 0.18, 0.52, n1 * 0.55 + n2 * 0.25 + 0.30 ) * smoothstep( 0.6, - 1.2, f );
          c = mix( c, vec3( 0.60, 0.64, 0.70 ) * ( 0.86 + 0.28 * n2 ), sn );
          gBump = mix( gBump, vec3( 0.0, 0.0, 1.0 ), max( sn * 0.75, gPool.x ) );
          gRough = mix( gRough, 0.55, sn );
          // Fine relief turns to shimmer far away; let it go.
          float eye = distance( vWPos, cameraPosition );
          float near = 1.0 - smoothstep( 18.0, 60.0, eye );
          gBump.xy *= near;
          gOcc = mix( 1.0, gOcc, near );
          // Close to, the photograph runs out of detail and this takes over.
          if ( MATTER_ON && eye < 12.0 ) {
            vec2 gr = textureLod( tNoise, p * 1.9, max( 0.0, log2( eye * 0.62 ) ) ).rg - 0.5;
            gBump.xy += gr * mix( 1.1, 0.55, sand ) * ( 1.0 - smoothstep( 6.0, 12.0, eye ) ) * ( 1.0 - gPool.x ) * ( 1.0 - sn );
            gRough = clamp( gRough + ( gr.x + gr.y ) * 0.4 * ( 1.0 - gPool.x ), 0.05, 1.0 );
          }
          if ( gPool.x > 0.0 && uWet > 0.5 ) gBump.xy += rainRings( p ) * 0.16 * gPool.x * ( 1.0 - smoothstep( 8.0, 26.0, eye ) );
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
