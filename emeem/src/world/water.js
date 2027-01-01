import * as THREE from 'three';
import { SKY, SKY_PARS } from '../engine/atmosphere.js';
import { MATTER, WIND_PARS } from '../engine/matter.js';
import { FIELD, FIELD_PARS, MIRROR_PARS, RAIN_PARS } from './ground.js';
import { LAKE_HALF_X } from './biome.js';
import { createRipples, RIPPLE_TIME } from './ripples.js';
import { CUT, SEA, SHORE, SURFACE, WAVE_PARS } from './waves.js';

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
  };
  const material = new THREE.ShaderMaterial({
    name: 'water',
    uniforms,
    fog: true,
    transparent: true,
    // A wave hides what is behind it, and the upscaler asks the depth how far off it is.
    depthWrite: true,
    toneMapped: false,
    vertexShader: /* glsl */`
      varying vec3 vW;
      varying vec4 vS;      // slope x and z, height, how finely it is cut here
      varying vec4 vT;      // the turns of the four long waves
      varying float vE;     // and how strong they are here
      #include <fog_pars_vertex>
      ${FIELD_PARS}
      ${WIND_PARS}
      ${WAVE_PARS}
      ${PLACE_PARS}
      void main() {
        float ahead;
        vec3 at = fanAt( position.xy, ahead );
        float cut = cutAt( ahead );
        Sea o = seaAt( at.xy, cut );
        vW = vec3( at.x, ${SURFACE.toFixed(3)} + o.h, at.y );
        vS = vec4( o.s, o.h, cut );
        vT = o.pA;
        vE = o.E;
        vec4 mvPosition = viewMatrix * vec4( vW, 1.0 );
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vW;
      varying vec4 vS, vT;
      varying float vE;
      uniform highp sampler2DArray tRip;
      uniform sampler2D tFoam;
      uniform vec3 uRip, uRip2, uSun, uSunC;
      uniform float uLight;
      uniform mat4 uHull;
      uniform float uHullOn;
      #include <fog_pars_fragment>
      #ifdef texture
        // Half as much sharper as a photograph would be read: this one MOVES, and what
        // the memory has not seen sixteen times it cannot smooth.
        #undef texture
        vec4 film( vec3 p ) { return texture( tRip, p, uMip * 0.5 ); }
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
      float foamAt( vec2 p, float k ) { return smoothstep( 1.0 - k, 1.0 - k + 0.22, lace( p ).x ) ; }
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
        float ruffle = gustAt( p );

        // ---- the small waves, on the backs of the big ones
        float far = smoothstep( 10.0, 70.0, dist );
        vec2 r1 = rip( vec2( 0.956 * p.x - 0.292 * p.y, 0.292 * p.x + 0.956 * p.y ) * 0.25, uRip );
        vec2 r2 = rip( p * 0.083, uRip2 );
        float calm = smoothstep( - 0.2, 5.0, f );
        float chop = ( GUSTS_ON ? 0.055 + 0.060 * ruffle : 0.075 ) * ( 1.0 + 0.7 * uWet ) * ( 0.35 + 0.65 * calm );
        vec2 small = ( vec2( 0.956 * r1.x + 0.292 * r1.y, - 0.292 * r1.x + 0.956 * r1.y ) * ( 1.0 - 0.5 * far ) + r2 * ( 0.75 + 0.45 * far ) ) * chop;
        if ( GUSTS_ON && uWet > 0.5 && dist < 26.0 ) small += rainRings( p ) * 0.14 * ( 1.0 - smoothstep( 9.0, 26.0, dist ) );
        vec2 sl = vS.xy + small;
        vec3 nw = normalize( vec3( - sl.x, 1.0, - sl.y ) );

        // ---- mirror
        float c = max( dot( nw, v ), 0.0 );
        float fr = 0.02 + 0.98 * pow( 1.0 - c, 5.0 );
        // Seen low, every slope that faces away is hidden behind one that faces you. So
        // far water shows you more of the sky overhead than a flat mirror would.
        vec2 away = normalize( v.xz + 1e-4 );
        vec3 nr = normalize( vec3( - sl.x, 1.0, - sl.y ) + vec3( away.x, 0.0, away.y ) * ( 0.05 + 0.10 * far ) );
        vec3 rd = reflect( - v, nr );
        rd.y = abs( rd.y ) + 0.02;
        rd = normalize( rd );
        vec3 mirror = skyAt( rd, 1.0 );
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
        body *= 0.62 + 0.56 * lit;
        // Light that came in through the far side of a crest: thin water is green.
        float crest = smoothstep( 0.10, 0.46, vS.z ) * deep;
        body += vec3( 0.020, 0.155, 0.118 ) * crest * ( 0.45 + 1.5 * clamp( dot( sl, - away ), 0.0, 0.6 ) );
        body *= tint;
        float fk = clamp( fr + stands.a * 0.25 * ( 1.0 - c ), 0.0, 0.94 );
        vec3 col = mix( body, mirror, fk );

        // ---- glints. Each is a ripple that happens to lean the right way for an instant.
        vec3 gs = normalize( vec3( - 0.42, 0.42, - 0.80 ) );
        float g = max( dot( normalize( vec3( - sl.x * 1.5, 1.0, - sl.y * 1.5 ) ), normalize( gs + v ) ), 0.0 );
        col += uSunC * ( smoothstep( 0.9952, 0.9990, g ) * 1.5 * ( 1.0 - 0.55 * far ) + pow( g, 90.0 ) * 0.10 );

        // ---- white water
        vec2 cap = capAt( vT, vE, 0.10 * ruffle * uWind.z + 0.10 * uWet );
        vec2 fp = p * 0.21 + vec2( uSeaD.w * 0.013, 0.0 );
        float foam = foamAt( fp, cap.x * 0.85 ) * smoothstep( 0.0, 0.25, cap.x );
        vec3 white = vec3( 0.86, 0.91, 0.92 ) * mix( 0.55, 1.0, clamp( 0.35 + 0.75 * lit, 0.0, 1.0 ) ) * mix( vec3( 1.0 ), skyTint, 0.5 ) * mix( 0.62, 1.0, uLight );
        col = mix( col, white, clamp( foam, 0.0, 0.94 ) );

        float a = smoothstep( 0.0, 0.5, f ) * mix( 0.42, 0.985, smoothstep( 0.0, 7.0, f ) );
        a = clamp( max( a, max( foam, fr * step( 0.0, f ) ) ), 0.0, 1.0 );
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
