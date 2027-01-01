import * as THREE from 'three';
import { SKY, SKY_PARS } from '../engine/atmosphere.js';
import { MATTER, WIND_PARS } from '../engine/matter.js';
import { FIELD, FIELD_PARS, MIRROR_PARS, RAIN_PARS } from './ground.js';
import { LAKE_HALF_X } from './biome.js';
import { createRipples, RIPPLE_TIME } from './ripples.js';
import { CUT, RUN, SEA, SHORE, SURFACE, WAVE_PARS } from './waves.js';
import { LIFT } from './wakes.js';

/**
 * world/water.js - the lake surface: what the waves of waves.js look like.
 *
 * Real water is three things at once: a mirror at a glancing angle, a window
 * when you look straight down, and a colour that deepens with depth. The world
 * is flat, so there is no lake bed to give a depth; distance from the shore
 * stands in for it, which is what a gently shelving lake looks like anyway.
 *
 * The mirror is two things. Whatever STANDS over the water - trees, the canoe,
 * him, you - was drawn a moment ago from under the surface (engine/mirror.js).
 * Where nothing stands it is the sky photograph itself, looked up along the
 * reflected ray: one read, and it always matches the sky, because it IS it.
 *
 * THE MESH stands still on the lake in name only: it is a fan that opens in front
 * of the lens, fine at your feet and coarse at the far side, and it goes where
 * the camera goes. It moves in whole steps of its own finest squares, so a corner
 * lands where another corner just was and the surface does not swim under you; and
 * no wave is ever asked of it that is too short for the squares it has there.
 */

/** How far up the sand a wave may run, metres. The surface is drawn that much past its edge. */
export const RUNUP = 3.2;
/** columns, rows, first step, share of a metre it grows by each metre, by quality tier */
const FANS = [
  { cols: 38, rows: 32, step: 0.42, grow: 0.118 },
  { cols: 54, rows: 46, step: 0.30, grow: 0.080 },
  { cols: 78, rows: 88, step: 0.20, grow: 0.053 },
  { cols: 78, rows: 88, step: 0.20, grow: 0.053 },
];
/** Half the width of the fan for each metre ahead, and how far its fine part goes. */
const SPREAD = 1.72;
const FINE = 6;
/** Where it starts, in front of the lens: nearer than that the picture never looks down. */
const FIRST = 1.4;

function fan({ cols, rows, step, grow }) {
  const ahead = [-9, FIRST];
  let d = FIRST;
  while (ahead.length <= rows) { d += d < FINE ? step : step + grow * (d - FINE); ahead.push(d); }
  // Whatever is left to the far shore is one last long row: nobody can see its squares.
  ahead[rows] = Math.max(d, 190);
  const pos = new Float32Array((cols + 1) * (rows + 1) * 3);
  let o = 0;
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) { pos[o++] = (c / cols) * 2 - 1; pos[o++] = ahead[r]; pos[o++] = 0; }
  const at = new Uint16Array(cols * rows * 6);
  o = 0;
  const w = cols + 1;
  // Nearest first, so that what a near crest hides is never coloured in.
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const a = r * w + c;
    at[o++] = a; at[o++] = a + 1; at[o++] = a + w;
    at[o++] = a + 1; at[o++] = a + w + 1; at[o++] = a + w;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(at, 1));
  const half = Math.max(cols * step * 0.5, FINE * SPREAD);
  return { geometry: g, half, dx: (half * 2) / cols, dz: step, grow: Math.max(grow, (SPREAD * 2) / cols), step: Math.max(step, (half * 2) / cols) };
}

/** Where the surface is, for the picture and for whoever has to know how it moved. */
export const PLACE_PARS = /* glsl */`
uniform vec4 uSeaEye;
uniform vec3 uFan;
// The corner of the fan that lands at this spot, kept inside the lake and its beach.
vec3 fanAt( vec2 at, out float ahead ) {
	ahead = at.y;
	vec2 to = uSeaEye.zw, side = vec2( - to.y, to.x );
	vec2 q = uSeaEye.xy + side * at.x * max( uFan.x, at.y * uFan.y ) + to * at.y - uLake.xy;
	q.x = clamp( q.x, - ${(LAKE_HALF_X + RUNUP).toFixed(2)}, ${(LAKE_HALF_X + RUNUP).toFixed(2)} );
	float hz = 36.0 + sin( q.x / 19.0 ) * 4.0 + sin( q.x / 7.0 + 1.7 ) * 2.0;
	q.y = clamp( q.y, - hz - ${RUNUP.toFixed(2)} * ( 1.0 - uLake.z ), hz + ${RUNUP.toFixed(2)} );
	return vec3( q + uLake.xy, 0.0 );
}
`;

export function createWater(assets, sunDir, tier) {
  const lean = tier === 0;
  const made = createRipples(lean);
  const fans = FANS.map(() => null);
  const uniforms = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    ...SKY,
    ...FIELD,
    ...MATTER,
    ...SEA,
    uFan: { value: new THREE.Vector3(8, SPREAD, 0) },
    tRip: { value: made.film },
    tFoam: { value: made.foam },
    uRip: { value: new THREE.Vector3() },
    uRip2: { value: new THREE.Vector3() },
    uSun: { value: new THREE.Vector3().copy(sunDir) },
    uSunC: { value: new THREE.Color(1, 1, 1) },
    uLight: { value: 1 },
    uHull: { value: new THREE.Matrix4() },                 // into the nearest canoe
    uHullOn: { value: 0 },
    tTrail: { value: null },
    uTrail: { value: new THREE.Vector4() },                // the map of wakes: see wakes.js
  };
  const material = new THREE.ShaderMaterial({
    name: 'water',
    uniforms,
    fog: true,
    transparent: true,
    // A wave hides what is behind it, and the upscaler asks the depth how far off it is.
    depthWrite: true,
    toneMapped: false,
    // Where frames are added together the surface leaves nought in the alpha nobody
    // uses, and upscale.js knows it for water. Anywhere else it is the usual blend.
    ...(THREE.ShaderChunk.common.includes('mipRead') ? { blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.ZeroFactor } : {}),
    vertexShader: /* glsl */`
      varying vec3 vW;
      varying vec4 vS;      // slope x and z, height, how finely it is cut here
      varying vec4 vT;      // the turns of the four long waves
      varying float vE;     // and how strong they are here
      varying float vG;     // the gust that is passing
      #include <fog_pars_vertex>
      ${FIELD_PARS}
      ${WIND_PARS}
      ${WAVE_PARS}
      ${PLACE_PARS}
      uniform sampler2D tTrail;
      uniform vec4 uTrail;
      void main() {
        float ahead;
        vec3 at = fanAt( position.xy, ahead );
        float cut = cutAt( ahead );
        Sea o = seaAt( at.xy, cut );
        vW = vec3( at.x, ${SURFACE.toFixed(3)} + o.h, at.y );
        if ( uTrail.w > 0.0 ) {
          vec2 t = ( at.xy - uTrail.xy ) * uTrail.z + 0.5;
          vec2 e = abs( t - 0.5 );
          // A corner every two hands cannot hold a wave as narrow as these: it gets the soft half
          // of it from a smaller copy of the map, and the pixels below do the sharp half.
          vec2 up = textureLod( tTrail, t, ${lean ? '0.6' : '1.6'} ).xy;
          vW.y += ( up.x - up.y ) * ${LIFT.toFixed(2)} * smoothstep( 0.5, 0.45, max( e.x, e.y ) ) * smoothstep( 0.0, 1.5, o.f );
        }
        vS = vec4( o.s, o.h, cut );
        vT = o.pA;
        vE = o.E;
        vG = gustAt( at.xy );
        vec4 mvPosition = viewMatrix * vec4( vW, 1.0 );
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vW;
      varying vec4 vS, vT;
      varying float vE, vG;
      uniform highp sampler2DArray tRip;
      uniform sampler2D tFoam;
      uniform vec3 uRip, uRip2, uSun, uSunC;
      uniform float uLight;
      uniform mat4 uHull;
      uniform float uHullOn;
      uniform sampler2D tTrail;
      uniform vec4 uTrail;
      #include <fog_pars_fragment>
      #ifdef texture
        // Half as much sharper as a photograph would be read: this one MOVES, and what
        // the memory has not seen sixteen times it cannot smooth.
        #undef texture
        vec4 film( vec3 p ) { return texture( tRip, p, uMip * 0.35 ); }
        vec4 lace( vec2 p ) { return texture( tFoam, p, uMip * 0.5 ); }
        #define texture mipRead
      #else
        vec4 film( vec3 p ) { return texture( tRip, p ); }
        vec4 lace( vec2 p ) { return texture( tFoam, p ); }
      #endif
      ${FIELD_PARS}
      ${MIRROR_PARS}
      ${RAIN_PARS}
      ${WIND_PARS}
      ${WAVE_PARS}
      vec2 rip( vec2 p, vec3 when ) { return ( mix( film( vec3( p, when.x ) ).xy, film( vec3( p, when.y ) ).xy, when.z ) - 0.5 ) * 8.0; }
      // Foam: k is how much of the ground it covers, and it wears from thick to lace to nothing.
      float foamAt( vec2 p, float k ) { float t = lace( p ).x; return smoothstep( 1.0 - k, 1.05 - k * 0.55, t ) * ( 0.55 + 0.45 * smoothstep( 1.0 - k, 1.45 - k, t ) ); }
      void main() {
        vec2 p = vW.xz;
        vec2 q = p - uLake.xy;
        // No water in the canoe. What you would see of the lake through her side is not there.
        float hull = 9.0;
        if ( uHullOn > 0.0 ) {
          vec3 b = ( uHull * vec4( vW, 1.0 ) ).xyz;
          float t = b.z / 2.2, t2 = min( t * t, 1.0 );
          float r = clamp( ( b.y - 0.17 * t2 ) / ( 0.44 + 0.15 * t2 ), 0.0, 1.0 );
          hull = abs( b.x ) - 0.56 * pow( 1.0 - t2, 0.62 ) * pow( r * ( 2.0 - r ), 0.39 );
          if ( t2 < 1.0 && r > 0.0 && hull < 0.0 ) discard;
        }
        float f = lakeField( p );
        vec3 v = cameraPosition - vW;
        float dist = length( v );
        v /= dist;
        float lip = 36.0 + sin( q.x / 19.0 ) * 4.0 + sin( q.x / 7.0 + 1.7 ) * 2.0 + q.y;
        float near = lip - 2.0 * q.y;
        float flow = uLake.z * smoothstep( 30.0, 2.0, lip );
        if ( uLake.z > 0.5 ) f = min( near, ${LAKE_HALF_X.toFixed(1)} - abs( q.x ) );
        float ruffle = vG;

        // ---- the small waves, on the backs of the big ones
        float far = smoothstep( 10.0, 70.0, dist );
        vec2 r1 = rip( vec2( 0.956 * p.x - 0.292 * p.y, 0.292 * p.x + 0.956 * p.y ) * 0.25, uRip );
        vec2 r2 = rip( p * 0.083, uRip2 );
        float calm = smoothstep( - 0.2, 5.0, f );
        float chop = ( GUSTS_ON ? 0.072 + 0.060 * ruffle : 0.080 ) * ( 1.0 + 0.7 * uWet ) * ( 0.35 + 0.65 * calm );
        vec2 small = ( vec2( 0.956 * r1.x + 0.292 * r1.y, - 0.292 * r1.x + 0.956 * r1.y ) * ( 1.0 - 0.5 * far ) + r2 * ( 0.75 + 0.45 * far ) ) * chop;
        vec2 fine = small;
        #ifndef LEAN
          // And under your nose smaller ones still, which is where the sun catches.
          float close = 1.0 - smoothstep( 7.0, 20.0, dist );
          if ( close > 0.0 ) {
// (One picture of it, not two blended: nothing this small lasts long enough to be seen to step.)
            vec2 r3 = ( film( vec3( vec2( 0.64 * p.x + 0.768 * p.y, - 0.768 * p.x + 0.64 * p.y ) * 0.83, uRip.y ) ).xy - 0.5 ) * 8.0;
            r3 = vec2( 0.64 * r3.x - 0.768 * r3.y, 0.768 * r3.x + 0.64 * r3.y ) * chop * close;
            small += r3 * 0.60;
            fine += r3 * 1.5;
          }
        #endif
        if ( GUSTS_ON && uWet > 0.5 && dist < 26.0 ) small += rainRings( p ) * 0.30 * ( 1.0 - smoothstep( 9.0, 26.0, dist ) );
        // ---- what somebody has just done to it
        vec4 mark = vec4( 0.0 );
        vec2 wake = vec2( 0.0 );
        if ( uTrail.w > 0.0 ) {
          vec2 t = ( p - uTrail.xy ) * uTrail.z + 0.5;
          vec2 e = abs( t - 0.5 );
          float in_ = smoothstep( 0.5, 0.45, max( e.x, e.y ) );
          if ( in_ > 0.0 ) {
            // Most of the map is empty water. A small copy of it says where, in one look.
            vec4 any_ = textureLod( tTrail, t, 3.0 );
            if ( any_.x + any_.y + any_.z + any_.w > 0.004 ) {
            float one = 1.0 / float( textureSize( tTrail, 0 ).x );
            mark = textureLod( tTrail, t, 0.0 ) * in_;
            vec2 a = textureLod( tTrail, t + vec2( one, 0.0 ), 0.0 ).xy, b = textureLod( tTrail, t + vec2( 0.0, one ), 0.0 ).xy;
            #ifdef LEAN
              // Two looks and not four: measured from here, and not from the other side of here.
              vec2 c0 = mark.xy, d = c0;
              const float half_ = ${LIFT.toFixed(3)};
            #else
              vec2 c0 = textureLod( tTrail, t - vec2( one, 0.0 ), 0.0 ).xy, d = textureLod( tTrail, t - vec2( 0.0, one ), 0.0 ).xy;
              const float half_ = ${(LIFT / 2).toFixed(3)};
            #endif
            wake = ( vec2( a.x - a.y, b.x - b.y ) - vec2( c0.x - c0.y, d.x - d.y ) ) * in_ * half_ * uTrail.z / one;
            wake /= 1.0 + 1.1 * length( wake );
            // Water that has been churned has no small waves of its own: it boils.
            small *= 1.0 + 0.8 * mark.a;
            }
          }
        }
        vec2 sl = vS.xy + small + wake;
        vec3 nw = normalize( vec3( - sl.x, 1.0, - sl.y ) );

        // ---- mirror
        // A slope that has turned away from you would be hidden by its own crest. Painted on, it
        // would be a perfect mirror instead: a flat blue line along every wave. So it stops short.
        float c = max( dot( nw, v ), 0.55 * v.y );
        float fr = 0.02 + 0.98 * pow( 1.0 - c, 5.0 );
        // Seen low, every slope that faces away is hidden behind one that faces you. So
        // far water shows you more of the sky overhead than a flat mirror would.
        vec2 away = normalize( v.xz + 1e-4 );
        vec3 nr = normalize( vec3( - sl.x, 1.0, - sl.y ) + vec3( away.x, 0.0, away.y ) * ( 0.05 + 0.10 * far ) );
        vec3 rd = reflect( - v, nr );
        rd.y = abs( rd.y ) + 0.02;
        rd = normalize( rd );
        vec3 mirror = skyAt( rd, 1.0 + 2.0 * far );
        vec4 stands = vec4( 0.0 );
        if ( MIRROR_ON ) {
          vec4 m = uMirror * vec4( vW, 1.0 );
          stands = textureLod( tMirror, m.xy / m.w + vec2( sl.x * 0.05, sl.y * 0.10 ), clamp( length( small ) * 7.0, 0.0, 2.0 ) ) * uMirrorOn;
          mirror = mirror * ( 1.0 - stands.a ) + stands.rgb;
        }

        // ---- window
        float deep = smoothstep( 0.0, 12.0, f );
        vec3 tint = mix( vec3( 1.0 ), skyTint, 0.6 ) * uLight;
        vec3 body = mix( vec3( 0.26, 0.42, 0.34 ), vec3( 0.030, 0.118, 0.140 ), deep );
        float lit = dot( nw, uSun );
        // The small waves are seen by their shading too, or the dark water under you is glass.
        body *= ( 0.62 + 0.56 * lit ) * ( 1.0 - 1.7 * dot( fine, normalize( uSun.xz ) ) * ( 1.0 - far ) );
        // Light that came in through the far side of a crest: thin water is green.
        float crest = smoothstep( 0.10, 0.46, vS.z ) * deep;
        body += vec3( 0.020, 0.155, 0.118 ) * crest * ( 0.45 + 1.5 * clamp( dot( sl, - away ), 0.0, 0.6 ) );
        body = mix( body, vec3( 0.16, 0.36, 0.35 ), 0.55 * mark.a * ( 0.4 + 0.6 * deep ) );
        // Under a wet sky it is the colour of the sky.
        body = mix( body, vec3( dot( body, vec3( 0.3, 0.5, 0.2 ) ) ) * vec3( 0.92, 1.02, 1.06 ), 0.55 * uWet );
        body *= tint;
        float fk = clamp( fr + stands.a * 0.25 * ( 1.0 - c ), 0.0, 0.94 );
        vec3 col = mix( body, mirror, fk );

        // ---- glints. Each is a ripple that happens to lean the right way for an instant.
        vec2 gl2 = ( vS.xy * 0.9 + wake * 0.7 + fine * 1.7 );
        float g = max( dot( normalize( vec3( - gl2.x, 1.0, - gl2.y ) ), normalize( vec3( - 0.40, 0.46, - 0.79 ) + v ) ), 0.0 );
        col += uSunC * ( smoothstep( 0.9962, 0.9993, g ) * 1.3 * ( 1.0 - 0.5 * far ) + pow( g, 70.0 ) * 0.07 ) * smoothstep( 0.5, 6.0, f ) * ( 1.0 - 0.9 * uWet )
        #ifdef LEAN
          * smoothstep( 2.0, 11.0, dist )
        #endif
        ;

        // ---- white water
        vec2 cap = vE > 0.06 ? capAt( vT, vE, 0.09 * ruffle * uWind.z + 0.10 * uWet ) : vec2( 0.0 );
        vec2 fp = p * 0.17 + vec2( uSeaD.w * 0.0129395, 0.0 );
        // A breaking crest has no straight front: it tumbles over itself in lumps.
        float k = cap.x > 0.01 ? cap.x * 0.92 * smoothstep( 0.0, 0.10, cap.y - 0.34 * lace( p * 0.11 ).x ) : 0.0;
        float foam = k > 0.01 ? foamAt( fp, k ) * smoothstep( 0.0, 0.2, k ) : 0.0;
        float milk = k * 0.35;                       // air still under the surface: pale, and never white
        if ( mark.b > 0.01 ) {
          // Not a painted stripe: thick here, open there, and worn away at the sides.
          float m = clamp( mark.b * 1.35 - 0.62 * ( 1.0 - lace( p * 0.12 ).x ) * ( 1.25 - mark.b ) * smoothstep( 0.02, 0.30, mark.a ) - 0.03, 0.0, 0.88 );
          foam = max( foam, foamAt( p * 0.31, m ) * smoothstep( 0.0, 0.15, m ) );
          milk = max( milk, m * 0.45 );
        }

        // ---- the land
        float a = smoothstep( 0.0, 0.5, f ) * mix( 0.42, 0.985, smoothstep( 0.0, 7.0, f ) );
        a = max( a, fr * step( 0.0, f ) );
        if ( f < 9.0 && ( uLake.z < 0.5 || q.y > 0.0 ) ) {
          // It breaks when it is as tall as the water under it, the tall ones farther out.
          vec2 w = brokeAt( q, max( f, 0.0 ) );
          float out_ = mix( 1.4, 5.2, smoothstep( 0.40, 0.95, w.y ) );
          float kb = step( 0.0, f ) * smoothstep( out_ + 1.6, out_ - 0.6, f ) * smoothstep( 0.0, 0.12, w.x ) * exp( - w.x * mix( 0.95, 0.55, smoothstep( 3.0, 0.0, f ) ) ) * ( 0.55 + 0.5 * w.y );
          // and what is left of it runs up the sand, thin, with a torn edge
          vec2 r = f > 0.4 ? vec2( 9.0, 0.5 ) : brokeAt( q, 0.0 );
          float reach = ( 0.35 + 2.45 * smoothstep( 0.36, 1.0, r.y ) ) * ( 0.78 + 0.16 * sin( q.x * 0.83 + r.y * 23.0 ) + 0.10 * sin( q.x * 2.1 + r.y * 41.0 ) + 0.05 * sin( q.x * 5.3 + r.y * 67.0 ) );
          float e = pow( clamp( r.x / ${(SHORE.T * 0.97).toFixed(3)}, 0.0, 1.0 ), 0.72 );
          float run = reach * 4.0 * e * ( 1.0 - e );
          float deepness = f + run;                  // how far behind its front edge this spot is
          float torn = lace( p * 0.45 ).x - 0.5;
          float sheet = smoothstep( 0.0, 0.10, deepness + torn * 0.10 );
          float fresh = 1.0 - smoothstep( 0.35, 1.0, e );
          float ke = sheet * step( f, 0.6 ) * ( exp( - max( deepness, 0.0 ) * 5.5 ) * 1.1 + exp( - max( deepness, 0.0 ) * 0.9 ) * 0.62 * fresh );
          kb = max( kb, ke );
          if ( f < 0.0 ) {
            // Where it has been is dark and shines, and dries slowly.
            float back = pow( 0.5 + 0.5 * sqrt( max( 0.0, 1.0 - min( - f / max( reach, 0.01 ), 1.0 ) ) ), 1.39 ) * ${(SHORE.T * 0.97).toFixed(3)};
            float dry = r.x - back;
            float wet = step( - f, reach ) * step( 0.0, dry ) * exp( - dry * 0.25 );
            float was = ( 0.35 + 2.45 * smoothstep( 0.36, 1.0, 0.68 + 0.32 * sin( asin( clamp( ( r.y - 0.68 ) / 0.32, - 1.0, 1.0 ) ) - 2.32 ) ) ) * 0.85;
            wet = max( wet, 0.75 * smoothstep( was + 0.35, was - 0.35, - f ) );
            wet *= 1.0 - sheet;
            vec3 sand = mix( vec3( 0.16, 0.135, 0.105 ) * uLight, mirror, clamp( fr * 0.8 + 0.06, 0.0, 0.7 ) );
            float thin = 0.34 + 0.5 * fr;
            a = mix( wet * 0.46, thin, sheet );
            col = mix( sand, mix( vec3( 0.34, 0.42, 0.38 ) * tint, mirror, clamp( fr + 0.05, 0.0, 0.8 ) ), sheet );
            // The line of bubbles it leaves at the top of its reach.
            kb = max( kb, 0.55 * smoothstep( 0.09, 0.0, abs( - f - reach + 0.06 ) ) * step( 0.5, e ) * ( 1.0 - 0.6 * smoothstep( 0.5, 1.0, e ) ) );
          } else a = max( a, sheet * 0.30 * ( 1.0 - smoothstep( 0.0, 0.5, f ) ) );
          kb = clamp( kb, 0.0, 1.0 );
          foam = max( foam, foamAt( p * 0.36, kb ) * smoothstep( 0.0, 0.18, kb ) );
          milk = max( milk, kb * 0.30 * step( 0.0, f ) );
        }

        // ---- the water that runs for the falls: drawn out toward the edge, faster and faster
        if ( flow > 0.0 ) {
          float v = ${RUN.v0.toFixed(3)} + ${((RUN.v1 - RUN.v0) / RUN.from).toFixed(6)} * max( 0.0, ${RUN.from.toFixed(1)} - lip );
          float t = log( v / ${RUN.v0.toFixed(3)} ) * ${(RUN.from / (RUN.v1 - RUN.v0)).toFixed(6)};
          vec2 uv = vec2( q.x * 0.23 + 0.10 * sin( q.x * 0.31 + lip * 0.12 ), t * 0.16015625 - uSeaD.w * 0.16015625 );
          float s1 = lace( uv ).x, s2 = lace( vec2( uv.x * 2.1 + 0.37 + 0.06 * sin( uv.y * 25.0 ), uv.y * 4.0 + 0.2 ) ).x;
          float kf = flow * flow * 0.42 + 0.62 * smoothstep( 9.0, 0.5, lip );
          float fl = smoothstep( 1.0 - kf, 1.24 - kf, s1 * 0.45 + s2 * 0.55 );
          foam = max( foam * ( 1.0 - 0.7 * flow ), fl * smoothstep( 0.02, 0.25, kf ) );
          milk = max( milk, kf * 0.5 );
          // Smooth tongues between the white: darker and glassier than the lake.
          col *= 1.0 - 0.22 * flow * ( 1.0 - s2 );
          a = max( a, 0.985 );
        }

        col = mix( col, vec3( 0.20, 0.42, 0.40 ) * tint, clamp( milk, 0.0, 0.6 ) * 0.55 * ( 1.0 - fk ) );
        vec3 white = vec3( 0.88, 0.92, 0.93 ) * mix( 0.60, 1.0, clamp( 0.30 + 0.80 * lit, 0.0, 1.0 ) ) * mix( vec3( 1.0 ), skyTint, 0.5 ) * mix( 0.62, 1.0, min( uLight, 1.0 ) );
        // It is a heap of bubbles: full of small shadows, thin at its edges.
        if ( foam > 0.01 ) white *= 0.80 + 0.22 * lace( p * 0.9 ).y;
        foam = clamp( foam, 0.0, 0.95 );
        col = mix( col, white, foam );
        a = max( a, foam );

        // ---- the far edge has no edge: it goes up into the spray that hangs over the falls
        if ( uLake.z > 0.5 && lip < 39.0 && dist > 12.0 ) {
          float drift = 9.0 * ( noise2( vec2( q.x * 0.10 + uTime * 0.05, uTime * 0.09 ) ) - 0.5 );
          float veil = smoothstep( mix( 16.0, 34.0, far ), 2.0, lip + drift ) * smoothstep( 12.0, 40.0, dist );
          col = mix( col, skyGrade( vec3( 0.70, 0.74, 0.79 ) ), veil * veil * 0.92 );
        }
        a = clamp( a, 0.0, 1.0 );
        if ( a < 0.004 ) discard;
        gl_FragColor = vec4( col, a );
        #include <fog_fragment>
      }`,
  });

  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  mesh.name = 'water';
  mesh.renderOrder = 1;
  mesh.visible = false;
  // It is always in front of the lens, and the shader puts it there, not its box.
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = false;

  let shape = null;
  function setTier(t) {
    const i = Math.max(0, Math.min(3, t));
    shape = fans[i] || (fans[i] = fan(FANS[i]));
    mesh.geometry = shape.geometry;
    uniforms.uFan.value.set(shape.half, SPREAD, 0);
    CUT.value.set(shape.step, FINE, shape.grow, 0);
  }
  setTier(tier);

  const film = (v, rate) => {
    const t = ((SEA.uSeaD.value.w * rate) / RIPPLE_TIME) * made.frames;
    const i = Math.floor(t);
    v.set(i % made.frames, (i + 1) % made.frames, t - i);
  };
  const _to = new THREE.Vector3();
  return {
    /** @param {THREE.Object3D|null} boat  the one whose inside must stay dry */
    hull(boat) {
      uniforms.uHullOn.value = boat ? 1 : 0;
      if (boat) { boat.updateMatrixWorld(); uniforms.uHull.value.copy(boat.matrixWorld).invert(); }
    },
    mesh,
    material,
    uniforms,
    film,
    setTier,
    /** Once a frame, when everything has moved: where the fan stands and what the film shows. */
    update(camera) {
      film(uniforms.uRip.value, 1);
      film(uniforms.uRip2.value, 0.5);
      if (!camera || !mesh.visible) return;
      const e = SEA.uSeaEye.value;
      camera.getWorldDirection(_to);
      const n = Math.hypot(_to.x, _to.z);
      // While you play the lens looks straight up the map. Only a scene turns it.
      if (n < 1e-3 || Math.abs(_to.x) < 0.06 * n && _to.z < 0) { e.z = 0; e.w = -1; } else { e.z = _to.x / n; e.w = _to.z / n; }
      const p = camera.position;
      const s = Math.round((-p.x * e.w + p.z * e.z) / shape.dx) * shape.dx;
      const a = Math.round((p.x * e.z + p.z * e.w) / shape.dz) * shape.dz;
      e.x = -e.w * s + e.z * a;
      e.y = e.z * s + e.w * a;
    },
  };
}
