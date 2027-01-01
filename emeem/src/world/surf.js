import * as THREE from 'three';
import { SKY } from '../engine/atmosphere.js';
import { BUILD } from '../engine/matter.js';

/**
 * world/surf.js - the sea that puts you down, and goes on coming after it has.
 *
 * You wake up at the edge of it. A wave runs up the sand past you and the broken
 * boat, slows, stops at a ragged line, and slides back; before it has gone the next
 * one comes over the top of it. No two reach the same line, and what they leave
 * behind is dark and shines and dries.
 *
 * The sea itself is behind the camera, which never turns round there. So this is the
 * last thirty metres of it: one sheet of squares lying on the sand. Two waves are
 * enough, the one that is coming and the one that is going, and the same few sums
 * (`edge` and `deepAt`) say where they are to the picture and to the planks that float.
 *
 * `s` is metres up the beach from where you lie. It only decides what is seen: it
 * slows nobody down, and waterAt() in biome.js knows nothing of it.
 */
const BACK = -20, FRONT = 12, HALF = 46;
/** Seconds from one wave to the next, and how long one takes to run up. */
const EVERY = 6.2, UP = 3.1;
/** Where a wave is when it is born, and where there is always water. */
const BORN = -13, STAYS = -4.4;
/** The first one reached this far, which is how you come to be lying where you are. */
const FIRST_REACH = 6.4;
const MAX = 5;                                // things that stand in its way

const reachOf = (i) => { const v = Math.sin(i * 91.7 + 3.1) * 43758.5453; return 0.6 + (v - Math.floor(v)) * 4.2; };

const EDGE = /* glsl */`
// The torn outline of a wave's front edge: another for every wave.
float scallop( float x, float seed ) { return 0.85 * sin( x * 0.29 + seed * 5.3 ) + 0.50 * sin( x * 0.71 + seed * 11.1 ) + 0.20 * sin( x * 1.9 + seed * 17.7 ); }
// w: seconds since it was born, how far it gets, its number.
float edge( vec3 w, float x ) {
	float far_ = w.y + scallop( x, w.z ) * 0.75;
	float up = clamp( 1.0 - w.x / ${UP.toFixed(2)}, 0.0, 1.0 ), down = max( 0.0, w.x - ${UP.toFixed(2)} );
	return far_ - ( far_ + ${(-BORN).toFixed(1)} ) * up * sqrt( up ) - 0.52 * down * down;
}
// How deep the water of one wave is, s metres up the beach: a thin sheet, and while it
// still has way on it a low step of white water at the front.
float deepAt( vec3 w, float e, float s ) {
	float in_ = e - s;
	float go = clamp( 1.0 - w.x / ${UP.toFixed(2)}, 0.0, 1.0 );
	return in_ <= 0.0 ? 0.0 : 0.075 * ( 1.0 - exp( - in_ * 0.9 ) ) + 0.24 * go * ( 1.0 - exp( - in_ * 5.0 ) ) * exp( - in_ * 0.75 );
}
`;

const scallop = (x, seed) => 0.85 * Math.sin(x * 0.29 + seed * 5.3) + 0.50 * Math.sin(x * 0.71 + seed * 11.1) + 0.20 * Math.sin(x * 1.9 + seed * 17.7);
function edge(w, x) {
  const far = w.y + scallop(x, w.z) * 0.75;
  const up = Math.max(0, Math.min(1, 1 - w.x / UP)), down = Math.max(0, w.x - UP);
  return far - (far - BORN) * up * Math.sqrt(up) - 0.52 * down * down;
}
function deepAt(w, e, s) {
  const n = e - s;
  if (n <= 0) return 0;
  const go = Math.max(0, Math.min(1, 1 - w.x / UP));
  return 0.075 * (1 - Math.exp(-n * 0.9)) + 0.24 * go * (1 - Math.exp(-n * 5)) * Math.exp(-n * 0.75);
}

export function createSurf(ctx) {
  const water = ctx.world.water, lake = water.uniforms;
  const lean = BUILD.lean;
  const u = {
    uA: { value: new THREE.Vector3(0, 0, 0) },            // the wave that is coming
    uB: { value: new THREE.Vector3(99, 0, 1) },           // and the one before it
    uWas: { value: new THREE.Vector4() },                 // the two before that: how far, which, how long ago
    uIn: { value: Array.from({ length: MAX }, () => new THREE.Vector4(0, 0, 0, 0)) },   // x, s, how wide, 1 if there
    uLight: { value: 1 },
    uGo: { value: 0 },                                    // which way the water under your hand is going
    uRip: { value: new THREE.Vector3() },
    tFoam: lake.tFoam,
    tRip: lake.tRip,
  };
  const geo = new THREE.PlaneGeometry(HALF * 2, FRONT - BACK, lean ? 30 : 56, lean ? 26 : 56);
  // Laid flat, and y turned into s.
  const P = geo.attributes.position;
  for (let i = 0; i < P.count; i++) P.setXYZ(i, P.getX(i), 0, -(P.getY(i) + (FRONT + BACK) / 2));
  const upscaled = THREE.ShaderChunk.common.includes('mipRead');
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    name: 'surf',
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...SKY, ...u },
    vertexShader: /* glsl */`
      varying vec3 vW; varying vec2 vP;
      uniform vec3 uA, uB;
      #include <fog_pars_vertex>
      ${EDGE}
      void main() {
        vP = vec2( position.x, - position.z );
        float h = max( deepAt( uA, edge( uA, vP.x ), vP.y ), deepAt( uB, edge( uB, vP.x ), vP.y ) );
        vec4 w = modelMatrix * vec4( position + vec3( 0.0, max( h, 0.075 * smoothstep( ${STAYS.toFixed(1)}, ${(STAYS - 1.5).toFixed(1)}, vP.y ) ), 0.0 ), 1.0 );
        vW = w.xyz;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vW; varying vec2 vP;
      uniform vec3 uA, uB, uRip; uniform vec4 uWas; uniform vec4 uIn[ ${MAX} ]; uniform float uLight, uGo;
      uniform sampler2D tFoam; uniform highp sampler2DArray tRip;
      #include <fog_pars_fragment>
      #ifdef texture
        #undef texture
        vec4 film( vec3 p ) { return texture( tRip, p, uMip * 0.35 ); }
        vec4 lace( vec2 p ) { return texture( tFoam, p, uMip * 0.5 ); }
        #define texture mipRead
      #else
        vec4 film( vec3 p ) { return texture( tRip, p ); }
        vec4 lace( vec2 p ) { return texture( tFoam, p ); }
      #endif
      ${EDGE}
      float foamAt( vec2 p, float k ) { float t = lace( p ).x; return smoothstep( 1.0 - k, 1.05 - k * 0.55, t ) * ( 0.55 + 0.45 * smoothstep( 1.0 - k, 1.45 - k, t ) ); }
      // The white of one wave. It belongs to the wave and goes where that goes: thick where it
      // is still tumbling, a torn line along the edge, and lace that opens as it slides back.
      float white( vec3 w, float e, vec2 p ) {
        float in_ = e - p.y;
        if ( in_ < - 0.3 ) return 0.0;
        float age = w.x / ${UP.toFixed(2)};
        vec2 q = vec2( p.x + w.z * 3.7, in_ * mix( 1.0, 0.62, clamp( age - 1.0, 0.0, 1.0 ) ) );
        in_ += ( lace( q * 0.47 ).x - 0.5 ) * 0.32;
        float roll = 1.15 * exp( - max( in_, 0.0 ) * mix( 0.38, 1.1, clamp( age, 0.0, 1.0 ) ) ) * clamp( 1.5 - age, 0.0, 1.0 );
        float line = exp( - max( in_, 0.0 ) * 4.2 ) * 0.98;
        float rest = 0.68 * exp( - max( in_, 0.0 ) * 0.16 ) * clamp( 1.55 - age * 0.55, 0.0, 1.0 );
        float k = clamp( max( roll, max( line, rest ) ), 0.0, 1.0 ) * smoothstep( 0.0, 0.06, in_ );
        return k > 0.01 ? foamAt( q * 0.34, k ) * smoothstep( 0.0, 0.16, k ) : 0.0;
      }
      void main() {
        vec2 p = vP;
        float a0 = edge( uA, p.x ), b0 = edge( uB, p.x );
        float torn = ( lace( p * 0.53 ).x - 0.5 ) * 0.22;
        float in_ = max( max( a0, b0 ), ${STAYS.toFixed(1)} + scallop( p.x, 0.4 ) * 0.4 ) - p.y + torn;
        float sheet = smoothstep( 0.0, 0.12, in_ );
        // What it has left: the sand is dark up to the highest line of the last few.
        float back = max( uA.x > ${UP.toFixed(2)} ? uA.y + scallop( p.x, uA.z ) * 0.75 : a0, uB.y + scallop( p.x, uB.z ) * 0.75 );
        float wet = smoothstep( - 0.05, 0.35, back - p.y + torn );
        wet = max( wet, smoothstep( 0.0, 1.0, uWas.x + scallop( p.x, uWas.y ) * 0.75 - p.y ) * exp( - uWas.z * 0.16 ) );
        if ( max( sheet, wet ) < 0.01 ) discard;

        float hx = max( deepAt( uA, a0, p.y ), deepAt( uB, b0, p.y ) );
        float hy = max( deepAt( uA, a0, p.y + 0.12 ), deepAt( uB, b0, p.y + 0.12 ) );
        vec3 v = cameraPosition - vW; float dist = length( v ); v /= dist;
        vec2 run = vec2( p.x, p.y - max( a0, b0 ) * 0.8 );
        vec2 rip = ( mix( film( vec3( run * 0.31, uRip.x ) ).xy, film( vec3( run * 0.31, uRip.y ) ).xy, uRip.z ) - 0.5 ) * 8.0;
        vec2 sl = rip * mix( 0.075, 0.13, smoothstep( 0.03, 0.12, hx ) ) * ( 1.0 - 0.6 * smoothstep( 8.0, 30.0, dist ) );
        float foam = max( white( uA, a0, p ), white( uB, b0, p ) );

        // Whatever lies in its way parts it: white piled up against the side it comes from,
        // and two white threads drawn out behind.
        #ifndef LEAN
        for ( int i = 0; i < ${MAX}; i ++ ) {
          vec4 o = uIn[ i ];
          if ( o.w < 0.5 ) continue;
          vec2 d = p - o.xy; float r = length( d ) - o.z;
          if ( r > 2.6 || in_ < 0.0 ) continue;
          float along = d.y * sign( uGo ), go = min( abs( uGo ), 1.0 );
          float ring = exp( - max( r, 0.0 ) * 7.0 ) * ( 0.35 + 0.65 * smoothstep( o.z * 0.6, - o.z, along ) );
          float trail = exp( - abs( abs( d.x ) - o.z * 0.85 - 0.16 * max( along, 0.0 ) ) * 7.0 ) * smoothstep( - 0.1, 0.3, along ) * exp( - max( along, 0.0 ) * 0.9 );
          float k = clamp( max( ring * ( 0.35 + 0.65 * go ), trail * go * 0.9 ), 0.0, 1.0 ) * sheet;
          if ( k > 0.02 ) foam = max( foam, foamAt( vec2( p.x, p.y - uGo * uRip.z * 0.01 ) * 0.9, k ) * smoothstep( 0.0, 0.2, k ) );
          sl += normalize( d + 1e-4 ) * 0.16 * go * exp( - abs( r - 0.1 ) * 6.0 );
        }
        #endif

        vec3 nw = normalize( vec3( - sl.x, 1.0, - sl.y + ( hy - hx ) / 0.12 * 0.8 ) );
        float c = max( dot( nw, v ), 0.0 ), fr = 0.02 + 0.98 * pow( 1.0 - c, 5.0 );
        vec3 rd = reflect( - v, nw ); rd.y = abs( rd.y ) + 0.03;
        vec3 sky = skyAt( normalize( rd ), 1.5 );
        vec3 tint = mix( vec3( 1.0 ), skyTint, 0.6 ) * uLight;
        // Thin water takes a little of the sand's light and gives it some green.
        float thick = smoothstep( 0.02, 0.30, hx + 0.05 * smoothstep( 0.0, 3.0, in_ ) );
        vec3 sea = mix( mix( vec3( 0.25, 0.38, 0.32 ), vec3( 0.17, 0.40, 0.36 ), thick ) * tint, sky, clamp( fr * 1.5 + 0.10, 0.0, 0.88 ) );
        vec3 damp = mix( vec3( 0.16, 0.125, 0.085 ) * uLight, sky, clamp( fr * 1.3 + 0.06, 0.0, 0.7 ) );
        float aw = wet * 0.52, as_ = mix( 0.36, 0.80, thick ) + 0.7 * fr;
        vec3 col = mix( damp, sea, sheet );
        float a = mix( aw, clamp( as_, 0.0, 0.94 ), sheet );
        vec3 pale = vec3( 0.88, 0.92, 0.93 ) * mix( vec3( 1.0 ), skyTint, 0.5 ) * mix( 0.62, 1.0, min( uLight, 1.0 ) ) * ( 0.90 + 0.22 * lace( p * 0.9 ).y ) * clamp( 1.06 - ( hy - hx ) * 3.0, 0.7, 1.2 );
        foam = clamp( foam, 0.0, 0.95 );
        col = mix( col, pale, foam );
        a = max( a, foam );
        // Nobody sees the far ends of it, unless a scene turns the lens: they fade.
        a *= smoothstep( ${BACK.toFixed(1)}, ${(BACK + 5).toFixed(1)}, p.y ) * smoothstep( ${HALF.toFixed(1)}, ${(HALF - 12).toFixed(1)}, abs( p.x ) );
        if ( a < 0.004 ) discard;
        gl_FragColor = vec4( col, a );
        #include <fog_fragment>
      }`,
    fog: true, toneMapped: false, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    // Nought in the alpha nobody uses tells upscale.js that this moves like water.
    ...(upscaled ? { blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.ZeroFactor } : {}),
  }));
  mesh.name = 'surf';
  mesh.visible = false;
  mesh.renderOrder = 1;
  mesh.castShadow = mesh.receiveShadow = false;

  const A = u.uA.value, B = u.uB.value, was = u.uWas.value, at = mesh.position;
  let on = false, n = 0;

  return {
    mesh,
    /** It brings you here. @param {Array<{x:number,z:number,r:number}>} things  what stands in its way */
    come(x, y, z, light, things = []) {
      n = 0;
      // You open your eyes as it stops, and it goes back from under you.
      A.set(UP * 0.72, FIRST_REACH, 0);
      B.set(99, -9, 1);
      was.set(-9, 0, 0, 0);
      u.uLight.value = light;
      at.set(x, y + 0.03, z);
      u.uIn.value.forEach((v, i) => { const t = things[i]; if (t) v.set(t.x - x, z - t.z, t.r, 1); else v.set(0, 0, 0, 0); });
      on = mesh.visible = true;
    },
    run(dt, L, cam) {
      if (!on) return;
      A.x += dt; B.x += dt; was.z += dt;
      if (A.x > EVERY) {
        was.set(B.y, B.z, B.x - UP, 0);
        B.copy(A);
        n++;
        A.set(A.x - EVERY, reachOf(n), n);
      }
      water.film(u.uRip.value, 1);
      u.uGo.value = this.flow(0, 0);
      if (L) u.uLight.value = Math.min(1.15, 0.26 + (0.2126 * L.sun.r + 0.7152 * L.sun.g + 0.0722 * L.sun.b) * 0.70);
      // Out of sight is out of the picture, and out of mind a little later.
      if (cam) { mesh.visible = cam.position.z > at.z - FRONT; if (cam.position.z < at.z - 60) this.off(); }
    },
    off() { on = mesh.visible = false; },
    on: () => on,
    /** How deep it is at this spot just now, metres. */
    depth(x, z) {
      if (!on) return 0;
      const s = at.z - z, dx = x - at.x;
      return Math.max(deepAt(A, edge(A, dx), s), deepAt(B, edge(B, dx), s));
    },
    /** And how fast it is going up the beach, metres a second: less than nothing when it slides back. */
    flow(dx, s) {
      const w = edge(A, dx) > s ? A : B, e = edge(w, dx);
      if (e < s) return 0;
      if (w.x < UP) return 1.5 * (w.y - BORN) / UP * Math.sqrt(1 - w.x / UP);
      return -1.04 * (w.x - UP);
    },
    at,
  };
}
