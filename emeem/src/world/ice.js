import * as THREE from 'three';
import { LAKE_HALF_X, LAKE_HALF_Z, SHORE_WARP_MAX, lakeCentreX, lakeCentreZ, shoreWarp } from './biome.js';
import { CONFIG } from '../core/config.js';
import { lakeFrozen } from '../core/seasons.js';
import { giveMatter } from '../engine/matter.js';
import { FIELD, FIELD_PARS, MIRROR_PARS } from './ground.js';
import { SNOW_PARS, SNOW_GLOBALS, SNOW_IS, SNOW_SUN, SNOW_GLINT } from './snow.js';

/**
 * world/ice.js - A LAKE FROZEN OVER.
 *
 * Black ice is not a white floor. It is a window, a forearm thick, with the dark of
 * the lake behind it; what you see are the things caught IN it. So this draws what is
 * down there, at the depth it lies: the eye's ray is bent the way ice bends it and
 * followed down, and cracks become pale walls that lean away under your feet, bubbles
 * hang in stacks, and a leaf lies under the one you are about to step on.
 *
 * On top there is frost at the edges, and the same snow as everywhere (snow.js), in
 * drifts along the shore and blown out across the middle in long streaks. And over all
 * of it, where nothing lies, the sky and the trees.
 *
 * It is ground to everybody: world.js answers "how wet is it here" with nothing at all,
 * and "how much ice" with core/seasons.js iceAt(). This file only draws.
 */

const f = (v) => { const s = String(v); return s.includes('.') || s.includes('e') ? s : `${s}.0`; };

/* ------------------------------------------------------------ the cracks */

const SIZE = 512;
/** How far from a crack the picture still knows its distance, in its own pixels. */
const KNOWS = 22;

/**
 * A tile of cracks, drawn here at start-up so that it is no download. Not their
 * picture but HOW FAR the nearest one is, which stays sharp however close you come:
 *   r  to a long crack    g  to a hair crack    b  how deep that long one goes, 0..1
 * Ice breaks in long runs that bend a little, turn sharply now and then, and send a
 * branch off where they turn.
 */
export function buildCracks() {
  const N = SIZE;
  let s = 90017;
  const rnd = () => { s = (Math.imul(s, 48271) >>> 0) % 2147483647; return s / 2147483647; };
  const far = new Float32Array(N * N).fill(KNOWS);
  const hair = new Float32Array(N * N).fill(KNOWS);
  const deep = new Float32Array(N * N);
  const line = (out, x0, y0, x1, y1, d0, d1) => {
    const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy || 1;
    for (let y = Math.floor(Math.min(y0, y1) - KNOWS); y <= Math.max(y0, y1) + KNOWS; y++) {
      for (let x = Math.floor(Math.min(x0, x1) - KNOWS); x <= Math.max(x0, x1) + KNOWS; x++) {
        const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / l2));
        const d = Math.hypot(x - x0 - dx * t, y - y0 - dy * t);
        if (d >= KNOWS) continue;
        const i = ((y % N) + N) % N * N + ((x % N) + N) % N;
        if (d < out[i]) { out[i] = d; if (out === far) deep[i] = d0 + (d1 - d0) * t; }
      }
    }
  };
  const run = (x, y, a, length, depth, branch) => {
    let bend = (rnd() - 0.5) * 0.02;
    for (let went = 0; went < length;) {
      const step = 9 + rnd() * 16;
      a += bend * step * 0.35 + (rnd() - 0.5) * 0.16;
      const turn = rnd() < 0.10;
      if (turn) { a += (rnd() < 0.5 ? -1 : 1) * (0.35 + rnd() * 0.5); bend = (rnd() - 0.5) * 0.02; }
      const nx = x + Math.cos(a) * step, ny = y + Math.sin(a) * step;
      const k = 1 - went / length;
      const d = depth * (branch ? 0.35 + 0.65 * k : 0.65 + 0.35 * rnd());
      line(far, x, y, nx, ny, d, d);
      if (!branch && (turn || rnd() < 0.05)) run(nx, ny, a + (rnd() < 0.5 ? -1 : 1) * (0.6 + rnd() * 0.7), N * (0.10 + rnd() * 0.30), depth * 0.7, true);
      if (rnd() < 0.5) {
        // Hair cracks come off the side of a long one, a hand long, like a comb.
        let hx = nx, hy = ny, ha = a + (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.9);
        for (let i = 0; i < 2 + rnd() * 4; i++) { const ex = hx + Math.cos(ha) * 7, ey = hy + Math.sin(ha) * 7; line(hair, hx, hy, ex, ey); hx = ex; hy = ey; ha += (rnd() - 0.5) * 0.6; }
      }
      x = nx; y = ny; went += step;
    }
  };
  for (let i = 0; i < 6; i++) run(rnd() * N, rnd() * N, rnd() * 6.283, N * (0.8 + rnd() * 0.9), 0.45 + 0.55 * rnd(), false);
  const d = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    d[i * 4] = Math.round(Math.sqrt(far[i] / KNOWS) * 255);
    d[i * 4 + 1] = Math.round(Math.sqrt(hair[i] / KNOWS) * 255);
    d[i * 4 + 2] = Math.round(deep[i] * 255);
    d[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  t.name = 'cracks';
  return t;
}

/* --------------------------------------------------------------- the ice */

/** How much of each there is: cracks, what is caught in it, mirror, frost. A check takes one away and looks. */
export const ICE_IS = { uIceIs: { value: new THREE.Vector4(1, 1, 1, 1) } };
const TILE = 15.5;           // metres of ice one tile of cracks covers
const WIDE = 67;             // and the same tile again as the few great cracks that cross the lake
const DEEP = 0.42;           // how far down a crack goes at most

const ICE_PARS = /* glsl */`
uniform sampler2D tCrack;
uniform vec4 uIceIs;
float gClear = 0.0;          // how much of this pixel is bare ice: that much of it is a mirror
// One look at the cracks: how near the next one is in metres, hair cracks too, and how deep it goes.
vec3 crackAt( vec2 p, float tile, float foot ) {
	vec3 k = textureLod( tCrack, p / tile, max( 0.0, log2( foot * ${f(SIZE)} / tile ) ) ).rgb;
	return vec3( k.rg * k.rg * ( ${f(KNOWS)} / ${f(SIZE)} ) * tile, k.b );
}
// A stack of bubbles: gas that came up and was caught, one flat pocket over the other.
float bubblesAt( vec2 p, float layer, float foot, float some ) {
	vec2 g = p * 3.1, c = floor( g );
	float h = hash2( c + 0.37 );
	if ( h > some * 0.50 ) return 0.0;
	float h2 = hash2( c + 5.1 ), h3 = hash2( c + 9.7 + layer );
	float r = ( 0.035 + 0.25 * pow( fract( h * 31.7 ), 3.0 ) ) * ( 0.45 + 0.75 * h3 );      // many small ones, and a large one here and there
	vec2 q = fract( g ) - 0.5 - ( vec2( h2, fract( h2 * 17.3 ) ) - 0.5 ) * ( 0.94 - 2.2 * r );
	float e = clamp( foot * 3.1 / r, 0.05, 1.0 ), far = length( q );
	// No pocket is round: each is pulled out of shape in a way of its own.
	vec2 u = q / max( far, 1e-4 );
	float turn = h3 * 40.0, x = far / r * ( 1.0 + 0.17 * ( cos( turn ) * ( u.x * u.x - u.y * u.y ) + sin( turn ) * 2.0 * u.x * u.y ) + 0.11 * sin( turn * 1.7 + 3.0 * u.x + 5.0 * u.y * u.x ) );
	// Milky right through, and a little brighter at the rim, where you look through most of it.
	return ( 1.0 - smoothstep( 1.0 - e, 1.0 + e, x ) ) * ( 0.60 + 0.40 * smoothstep( 0.45, 0.95, x ) ) * ( 1.0 - 0.6 * e );
}
// A leaf that fell on the water the day before it froze. rgb and how much.
vec4 leafAt( vec2 p, float foot ) {
	vec2 g = p * 0.46, c = floor( g );
	float h = hash2( c + 2.9 );
	if ( h > 0.42 ) return vec4( 0.0 );
	float h2 = hash2( c + 11.3 ), a = h * 97.0;
	vec2 q = ( fract( g ) - 0.5 - ( vec2( h2, fract( h2 * 23.1 ) ) - 0.5 ) * 0.7 ) / 0.46;
	q = vec2( q.x * cos( a ) - q.y * sin( a ), q.x * sin( a ) + q.y * cos( a ) ) / ( 0.055 + 0.050 * h2 );
	q.x += q.y * q.y * 0.18;
	float w = max( 0.0, 1.0 - q.y * q.y );
	w = w * ( 0.62 + 0.10 * sin( q.y * 21.0 ) * ( 1.0 - abs( q.y ) ) ) * ( 0.75 + 0.25 * q.y );
	float e = clamp( foot * 9.0, 0.03, 0.5 );
	float in_ = 1.0 - smoothstep( w - e, w + e, abs( q.x ) );
	float rib = 1.0 - smoothstep( 0.0, 0.07 + e, abs( q.x ) ) * smoothstep( 0.0, 0.09 + e, abs( fract( q.y * 3.0 - abs( q.x ) * 1.6 ) - 0.5 ) + 0.03 );
	in_ = max( in_, ( 1.0 - smoothstep( 0.03, 0.06 + e, abs( q.x ) ) ) * step( - 1.45, q.y ) * step( q.y, 0.0 ) );
	return vec4( mix( vec3( 0.30, 0.105, 0.022 ), vec3( 0.34, 0.235, 0.060 ), fract( h * 7.7 ) ) * ( 0.62 + 0.55 * rib ), in_ );
}
`;

export function createIceMaterial(cracks) {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, dithering: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -16 });      // the ground under it is two triangles half a kilometre across, and a card is not that exact about them
  m.name = 'ice';
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, FIELD, SNOW_IS, ICE_IS, { tCrack: { value: cracks } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;')
      // Like the ground: it throws no shadow, so a shadow may start exactly at the foot.
      .replace('#include <shadowmap_vertex>', /* glsl */`#include <shadowmap_vertex>
        #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
          vDirectionalShadowCoord[ 0 ] = directionalShadowMatrix[ 0 ] * worldPosition;
        #endif`);
    shader.fragmentShader = giveMatter(shader.fragmentShader)
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('directionalLightShadow.shadowBias', '0.0'))
      .replace('vec3 irradiance = dotNL * directLight.color;', SNOW_SUN)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${SNOW_GLINT}`)
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec3 vWPos;
        ${FIELD_PARS}
        vec3 gBump = vec3( 0.0, 0.0, 1.0 );
        float gSun = 1.0;
        ${SNOW_GLOBALS}`)
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${MIRROR_PARS}\n${SNOW_PARS}\n${ICE_PARS}`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        {
          vec2 p = vWPos.xz;
          float foot = sqrt( length( dFdx( p ) ) * length( dFdy( p ) ) );
          float eye = distance( vWPos, cameraPosition );
          vec3 pv = ( cameraPosition - vWPos ) / eye;
          // The same slow noise the ground reads, so that its snow and this snow are one.
          vec4 st = textureLod( tNoise, p * 0.0131 + 0.21, 0.0 );
          float n2 = noise2( p * 1.3 + 17.0 );
          float lake = lakeField( p );
          float shore = lake + ( st.a - 0.5 ) * 2.4;
          diffuseColor.a = smoothstep( - 3.3, - 2.3, shore );
          if ( diffuseColor.a < 0.004 ) discard;

          // Where snow lies on it. Along the shore in drifts, tongues of it reaching out...
          vec2 W = vec2( dot( p, WIND ), dot( p, vec2( - WIND.y, WIND.x ) ) );
          float long_ = textureLod( tNoise, W * vec2( 0.0105, 0.052 ) + 0.3, 0.0 ).a;
          float mid = textureLod( tNoise, W * vec2( 0.05, 0.21 ), max( 0.0, log2( foot * 54.0 ) ) ).b;
          float lie = 1.15 - smoothstep( 0.5, 9.5, shore - long_ * 3.5 ) * 1.15;
          // ...and the wind has drawn the rest out across the lake.
          lie = max( lie, smoothstep( 0.60, 1.02, long_ * 0.80 + st.b * 0.20 ) * 1.05 );
          lie += ( mid - 0.5 ) * 0.46 + ( n2 - 0.5 ) * 0.12;
          if ( foot < 0.12 ) lie += ( noise2( W * vec2( 2.6, 7.5 ) ) - 0.5 ) * 0.17 * smoothstep( 0.12, 0.03, foot );
          float sn = smoothstep( 0.44, 0.66, lie ) * smoothstep( 0.0, 0.25, uSnow );
          // Thinner than snow: a breath of frost round every drift, and grains that were blown along and stuck.
          float dust = smoothstep( 0.10, 0.55, lie );
          float rime = ( dust * 0.55 + 0.05 + 0.50 * smoothstep( 7.0, 1.0, shore ) ) * uIceIs.w;

          vec3 c = vec3( 0.0 );
          gOcc = 1.0;
          if ( sn < 0.995 ) {
            // The dark behind the window: blue-black out where it is deep, and greener
            // near the shore, where the bottom is not far down.
            c = mix( vec3( 0.030, 0.060, 0.056 ), vec3( 0.0075, 0.0190, 0.0265 ), smoothstep( 2.0, 15.0, lake ) ) * ( 0.75 + 0.5 * st.b );
            // How far the ray runs sideways for every metre it goes down: ice bends it in.
            vec2 o = - pv.xz / sqrt( 1.716 - dot( pv.xz, pv.xz ) );
            float seen = 1.0 / ( 1.0 + foot * 9.0 );
            // CRACKS. No crack stands quite upright, and each goes as deep as it goes.
            vec2 go = o + ( st.rg - 0.5 ) * 1.5;
            float wall = 0.0, top = 0.0;
            // Not everywhere alike: whole fields of it here, and there ice without a flaw. And
            // no crack is the same from end to end: it opens and closes, and now and then it is gone.
            float field = mix( 0.22, 1.0, smoothstep( 0.40, 0.60, textureLod( tNoise, p * 0.021 + 0.43, 0.0 ).b ) );
            float run = smoothstep( 0.18, 0.72, noise2( p * 0.9 + 31.0 ) * 0.62 + n2 * 0.38 );
            #ifdef LEAN
              { vec3 k = crackAt( p, ${f(TILE)}, foot ); wall = 0.26 * ( 1.0 - smoothstep( 0.0, 0.035 + foot, k.x ) ) * ( 0.5 + 0.5 * seen ); top = 0.62 * ( 1.0 - smoothstep( 0.004, 0.013 + foot, k.x ) ) * 0.03 / ( 0.03 + foot ); }
            #else
            int n = uMatter.x > 1.5 ? 7 : 4;
            float each = 1.0 / float( n ), was = 0.0;
            for ( int i = 0; i < 7; i ++ ) {
              if ( i >= n ) break;
              float t = ( float( i ) + 0.1 ) * each, d = t * sqrt( t ) * ${f(DEEP)};
              vec3 k = crackAt( p + go * d, ${f(TILE)}, foot );
              // As wide as the step it stands for, so that seven lines make one wall.
              float w = 0.003 + 0.72 * length( go ) * ( d - was ) + foot * 0.7;
              float h = ( 1.0 - smoothstep( 0.0, w, k.x ) ) * ( i == 0 ? 1.0 : 0.006 / ( 0.006 + foot * 0.4 ) ) * ( 1.0 - smoothstep( k.z * 0.45, k.z + 0.02, d / ${f(DEEP)} ) );
              if ( i == 0 ) top = ( 1.0 - smoothstep( 0.002, 0.004 + 0.008 * run + foot, k.x ) ) * 0.016 / ( 0.016 + foot );
              // A wall of it is torn, not smooth: streaks of white that run down it, and less of them the deeper.
              wall = max( wall, h * ( i == 0 ? 0.50 * 0.016 / ( 0.016 + foot ) : 0.40 * exp( - d * 7.5 ) * ( 0.25 + 1.15 * noise2( p * 7.0 + go * d * 1.2 ) ) ) );
              if ( i == 1 && foot < 0.05 ) top = max( top, 0.40 * ( 1.0 - smoothstep( 0.001, 0.005 + foot, k.y ) ) );
              was = d;
            }
            #endif
            wall *= field * ( 0.25 + 0.75 * run ); top *= field * ( 0.35 + 0.65 * run );
            // The few great ones that run from shore to shore: open once, and frozen again.
            vec3 k = crackAt( p + vec2( 11.0, 4.0 ), ${f(WIDE)}, foot );
            // It opened here and stayed shut there, it is rough at both sides, and what froze in it
            // is slush: cloudy here and clear there.
            float gap = 0.10 * smoothstep( 0.34, 0.80, noise2( p * 0.31 + 5.0 ) * 0.65 + noise2( p * 1.3 + 2.0 ) * 0.35 );
            float at = k.x + ( noise2( p * 5.0 ) - 0.5 ) * 0.045 + ( noise2( p * 19.0 ) - 0.5 ) * 0.016 * ( 1.0 - smoothstep( 0.02, 0.05, foot ) );
            float ref = ( 1.0 - smoothstep( gap * 0.45, gap + 0.004 + foot, at ) ) * ( 0.14 + 1.25 * noise2( p * 2.7 + 9.0 ) * noise2( p * 7.0 ) + 0.16 * smoothstep( gap * 0.30, gap * 0.90, at ) );
            ref *= 0.10 / ( 0.10 + foot ) * smoothstep( 0.0, 0.012, gap );
            float white = clamp( max( wall, top * 0.95 ) + ref * 0.62, 0.0, 1.0 ) * uIceIs.x;
            #ifndef LEAN
            if ( foot < 0.09 ) {
              // BUBBLES, in patches where the bottom gives off gas, and leaves near the shore.
              float some = smoothstep( 0.44, 0.74, textureLod( tNoise, p * 0.031 + 0.7, 0.0 ).a );
              float b = 0.0;
              if ( some > 0.0 && uMatter.x > 0.5 ) {
                b = bubblesAt( p + o * 0.03, 0.0, foot, some ) * 0.58;
                b = max( b, bubblesAt( p + o * 0.09, 1.0, foot, some ) * 0.42 );
                if ( uMatter.x > 1.5 ) { b = max( b, bubblesAt( p + o * 0.17, 2.0, foot, some ) * 0.30 ); b = max( b, bubblesAt( p + o * 0.28, 3.0, foot, some ) * 0.20 ); }
              }
              white = max( white, b * uIceIs.y * smoothstep( 0.09, 0.04, foot ) );
              vec4 l = leafAt( p + o * 0.09, foot );
              c = mix( c, l.rgb * 0.62, l.a * uIceIs.y * smoothstep( 0.09, 0.05, foot ) * smoothstep( 30.0, 12.0, lake ) );
            }
            #endif
            c = mix( c, vec3( 0.50, 0.60, 0.655 ), white );
            // Frost: grains of white on the top of it, more of them the nearer to the snow.
            float grit = foot < 0.05 ? noise2( p * 3.1 ) * 0.45 + noise2( p * 11.0 + 3.0 ) * 0.35 + noise2( p * 31.0 ) * 0.20 : 0.5;
            float fr = clamp( rime * mix( 1.0, smoothstep( 0.30, 0.80, grit ) * 1.9, smoothstep( 0.05, 0.02, foot ) ), 0.0, 0.85 );
            c = mix( c, vec3( 0.42, 0.475, 0.53 ), fr );
            gRough = mix( 0.055, 0.42, clamp( fr * 1.4, 0.0, 1.0 ) ) + 0.10 * top;
            gShine = 1.0;
            // It froze on a day with a little wind: nowhere is it quite flat.
            vec2 tip = ( st.rg - 0.5 ) * 0.055 + ( textureLod( tNoise, p * 0.09, max( 0.0, log2( foot * 23.0 ) ) ).rg - 0.5 ) * 0.085;
            tip += ( textureLod( tNoise, p * 0.9, max( 0.0, log2( foot * 230.0 ) ) ).rg - 0.5 ) * ( 0.05 + 0.25 * fr ) * ( 1.0 - smoothstep( 8.0, 22.0, eye ) );
            gBump = vec3( tip * vec2( - 1.0, 1.0 ), 1.0 );
            gClear = ( 1.0 - sn ) * ( 1.0 - 0.75 * fr ) * ( 1.0 - 0.35 * white );
          }
          if ( sn > 0.0 ) {
            vec3 b = gBump;
            // A drift has an edge: it stands a finger high over the ice.
            snowLie( sn, 1.0, p, st, n2, foot, eye, pv, c, b, gRough );
            gBump = b;
            // Against the ice it thins out, and there it is blue.
            c = mix( c, c * vec3( 0.80, 0.90, 1.0 ), ( 1.0 - sn ) * 0.8 );
          }
          float near = 1.0 - smoothstep( 20.0, 70.0, eye );
          gBump.xy *= mix( gClear * 0.6, 1.0, near );
          diffuseColor.rgb *= c;
        }`)
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        normal = normalize( ( viewMatrix * vec4( normalize( vec3( gBump.x, max( gBump.z, 0.35 ), - gBump.y ) ), 0.0 ) ).xyz );`)
      // Mirrored in display space, like the lake: that is where the sky lives.
      .replace('#include <fog_fragment>', /* glsl */`
        #ifdef USE_FOG
        if ( gClear > 0.01 ) {
          vec3 pv = normalize( cameraPosition - vWPos );
          vec3 wn = normalize( vec3( gBump.x, 1.0, - gBump.y ) );
          float fr = 0.022 + 0.978 * pow( 1.0 - max( dot( mix( wn, vec3( 0.0, 1.0, 0.0 ), 0.6 ), pv ), 0.0 ), 5.0 );
          // Ice is a soft mirror: the further off a thing stands the less of its edge is left.
          vec4 mi = mirrorAt( vWPos, wn.xz * 0.16, 1.2 + 3.0 * gRough );
          vec3 rd = reflect( - pv, normalize( vec3( wn.x * 0.5, 1.0, wn.z * 0.5 ) ) );
          rd.y = abs( rd.y ) + 0.015;
          vec3 see = mi.rgb + skyAt( normalize( rd ), 1.5 + 3.0 * gRough ) * ( 1.0 - mi.a );
          float amt = clamp( fr * 1.05 + 0.035, 0.0, 0.88 ) * gClear * uIceIs.z;
          gl_FragColor.rgb = sqrt( mix( gl_FragColor.rgb * gl_FragColor.rgb, see * see, amt ) );
        }
        #endif
        #include <fog_fragment>`);
  };
  m.customProgramCacheKey = () => 'emeem-ice';
  return m;
}

/* -------------------------------------------------------------- the reeds */

/** Dead reeds standing in the ice, in beds along both shores. One shape for the whole lake. */
function buildReeds() {
  let s = 33391;
  const rnd = () => { s = (Math.imul(s, 48271) >>> 0) % 2147483647; return s / 2147483647; };
  const pos = [], nor = [], col = [];
  const tri = (a, b, c, n, ca, cb, cc) => { pos.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) nor.push(...n); col.push(...ca, ...cb, ...cc); };
  const STRAW = [0.46, 0.34, 0.17], PALE = [0.66, 0.53, 0.32], HEAD = [0.15, 0.075, 0.035], ROOT = [0.20, 0.15, 0.09], WHITE = [0.62, 0.66, 0.72];
  const blade = (x, z, h, a, lean, wide, head) => {
    const sx = Math.cos(a), sz = Math.sin(a), px = -sz, pz = sx;
    const n = [px * 0.8, 0.6, pz * 0.8];
    const at = (t) => { const b = lean * t * t; return [x + sx * b * h, h * (t - 0.28 * lean * t * t), z + sz * b * h]; };
    const S = head ? 3 : 4;
    for (let i = 0; i < S; i++) {
      const t0 = i / S, t1 = (i + 1) / S, p = at(t0), q = at(t1);
      const w0 = wide * (1 - t0 * (head ? 0.3 : 0.9)), w1 = wide * (1 - t1 * (head ? 0.3 : 0.9));
      const c0 = t0 === 0 ? ROOT : t0 < 0.5 ? STRAW : PALE, c1 = t1 < 0.5 ? STRAW : PALE;
      const L = [p[0] - sx * w0, p[1], p[2] - sz * w0], R = [p[0] + sx * w0, p[1], p[2] + sz * w0], l = [q[0] - sx * w1, q[1], q[2] - sz * w1], r = [q[0] + sx * w1, q[1], q[2] + sz * w1];
      tri(L, R, r, n, c0, c0, c1); tri(L, r, l, n, c0, c1, c1);
    }
    if (!head) return;
    // The brown club at the top, with a cap of snow.
    const q = at(1), r = 0.026, len = 0.17;
    for (let i = 0; i < 5; i++) {
      const b = i / 5 * 6.283, d = (i + 1) / 5 * 6.283, m = (b + d) / 2, nn = [Math.cos(m), 0.2, Math.sin(m)];
      const A = [q[0] + Math.cos(b) * r, q[1], q[2] + Math.sin(b) * r], B = [q[0] + Math.cos(d) * r, q[1], q[2] + Math.sin(d) * r];
      const C = [B[0], B[1] + len, B[2]], D = [A[0], A[1] + len, A[2]];
      tri(A, C, B, nn, HEAD, HEAD, HEAD); tri(A, D, C, nn, HEAD, HEAD, HEAD);
      tri(D, [q[0], q[1] + len + 0.035, q[2]], C, [0, 1, 0], WHITE, WHITE, WHITE);
    }
  };
  for (const side of [1, -1]) {
    for (let bed = 0; bed < 9; bed++) {
      const bx = -104 + bed * 26 + (rnd() - 0.5) * 14;
      // Not where the skates lie, nor in the middle of everybody's way.
      const many = 7 + Math.floor(rnd() * 8);
      for (let k = 0; k < many; k++) {
        const x = bx + (rnd() - 0.5) * 9;
        if (Math.abs(x) > LAKE_HALF_X - 6) continue;
        const z = side * (LAKE_HALF_Z + shoreWarp(x) - 0.2 - rnd() * 2.6);
        for (let i = 0; i < 7; i++) blade(x + (rnd() - 0.5) * 0.5, z + (rnd() - 0.5) * 0.5, 0.75 + rnd() * 0.95, rnd() * 6.283, 0.05 + rnd() * rnd() * 0.75, 0.010 + rnd() * 0.008, rnd() < 0.24);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

export function createIce(ctx) {
  const group = new THREE.Group();
  group.name = 'frozen';
  const cracks = buildCracks();
  const DEEP_Z = LAKE_HALF_Z + SHORE_WARP_MAX + 5;
  const geo = new THREE.PlaneGeometry(LAKE_HALF_X * 2 + 8, DEEP_Z * 2, 16, 6).rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, createIceMaterial(cracks));
  mesh.name = 'ice';                     // engine/mirror.js asks whether it is in the picture
  mesh.userData.noMirror = true;
  mesh.position.y = CONFIG.world.groundY + 0.012;
  mesh.receiveShadow = true;
  mesh.renderOrder = 0.5;                // under the shade of whoever stands on it
  const reeds = new THREE.Mesh(buildReeds(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, shadowSide: THREE.BackSide }));
  reeds.name = 'reeds';
  reeds.castShadow = true;
  reeds.receiveShadow = true;
  group.add(mesh, reeds);
  group.visible = false;
  // A megabyte of cracks goes to the card now, not when the lake comes into sight.
  if (ctx.engine && ctx.engine.renderer) ctx.engine.renderer.initTexture(cracks);

  let lake = -1;
  return {
    group,
    mesh,
    get lake() { return group.visible ? lake : -1; },
    /** The nearest lake is the n-th. True if it is frozen, and then there is no water. */
    place(n, px, pz) {
      const hard = n >= 0 && lakeFrozen(n, ctx.state.env);
      lake = hard ? n : -1;
      group.visible = hard && Math.abs(pz - lakeCentreZ(n)) < CONFIG.world.fogFar + LAKE_HALF_Z + SHORE_WARP_MAX;
      if (hard) group.position.set(lakeCentreX(n), 0, lakeCentreZ(n));
      return hard;
    },
    update() {},
  };
}
